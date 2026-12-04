/**
 * Production water surface for the sunken canal and the plaza fountain basin.
 *
 * The shared C2 `water` material is a near-black mirror: low diffuse, a high
 * gloss with partial metalness, and no environment reflection. Once the canal
 * was lowered to its real channel depth, that material had no value separation
 * left and both the canal and the fountain read as dry black trenches. This
 * module owns one production-only replacement instead of mutating the shared C2
 * family: a deep desaturated blue-green albedo, a small metalness that still
 * keeps the diffuse term, and a code-drawn ripple emissive map so the surface
 * picks up window and lamp light without a render target or reflection probe.
 *
 * The texture is deterministic, authored in code, and tiled with repeat
 * wrapping. The mesh UVs from the production kit are world-space units, so the
 * emissive map tiling below makes one ripple tile cover a couple of metres.
 *
 * No external asset, dependency, render target, or post effect is added, and no
 * shared C2 material or Stage resource is touched.
 */
import { Color, StandardMaterial, Vec2 } from 'playcanvas';
import type { GraphicsDevice, Mat4, Texture } from 'playcanvas';
import { mulberry32 } from '../../../core/prng';
import { canvasTexture } from '../../pixelTextures';
import type { SliceLight } from '../../slice/c2/contract';
import { PRODUCTION_EVALUATION_PRESET_ID } from '../performance/presets';

/** The resolved plan sources that can reach the scene. */
export type WaterSource = 'production' | 'place' | 'c2';

/**
 * Which water response the surface uses.
 *
 * `shipped` is the authored production material. `evaluation` is selected only
 * by the `production45` preview preset and is not a default: it lowers the
 * horizontal band contrast and the emissive intensity that made the canal read
 * as corrugated in the matched-pose review.
 */
export type WaterResponse = 'shipped' | 'evaluation';

/** Pure preset-id mapping, so the evaluation response is testable without a URL. */
export function waterResponseForPreset(presetId: string | null | undefined): WaterResponse {
  return presetId === PRODUCTION_EVALUATION_PRESET_ID ? 'evaluation' : 'shipped';
}

/** Reads the preview preset from a `location.search` string. */
export function waterResponseFromSearch(search: string): WaterResponse {
  return waterResponseForPreset(new URLSearchParams(search).get('preset'));
}

/**
 * Whether the scene should bind the production water material.
 *
 * Only the production source diverges. `place` and `c2` are comparison sources
 * and keep the shared C2 `water` material byte-for-byte.
 */
export function usesProductionWater(source: WaterSource): boolean {
  return source === 'production';
}

export const WATER_TEXTURE_SIZE = 128;
export const WATER_TEXTURE_NAME = 'city2-production-water-ripples';
export const WATER_MATERIAL_NAME = 'city2-production-water';

// ---------------------------------------------------------------------------
// Ripple texture
// ---------------------------------------------------------------------------

type Rgb = readonly [number, number, number];

/**
 * Deep teal base, bright enough to stay readable as water under both lights.
 *
 * Value-separation intent: the canal runs beside pale stone quay walls and the
 * fountain sits in a pale plaza, so the water must never read as a black trench
 * against them. This base plus the emissive floor below keeps the surface a
 * visible deep teal; do not darken it back toward the shared C2 near-black
 * mirror without re-checking the gameplay-distance contrast against the stone.
 */
const RIPPLE_BASE: Rgb = [60, 80, 86];
/** Two periodic band amplitudes; the frequencies tile exactly at the edge. */
const BAND_AMPLITUDE = 19;
const BAND_AMPLITUDE_FINE = 7;
const CROSS_AMPLITUDE = 3.5;
const SHEEN_AMPLITUDE = 1.5;
const GRAIN_AMPLITUDE = 5;

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

function blend(data: Uint8ClampedArray<ArrayBuffer>, x: number, y: number, color: Rgb, amount: number): void {
  const index = (y * WATER_TEXTURE_SIZE + x) * 4;
  data[index] = clampByte((data[index] ?? 0) + (color[0] - (data[index] ?? 0)) * amount);
  data[index + 1] = clampByte((data[index + 1] ?? 0) + (color[1] - (data[index + 1] ?? 0)) * amount);
  data[index + 2] = clampByte((data[index + 2] ?? 0) + (color[2] - (data[index + 2] ?? 0)) * amount);
}

/**
 * The exact RGBA pixels uploaded for the production ripple map.
 *
 * Horizontal bands are built from integer-frequency sines over the tile, so the
 * pattern repeats without a seam; a slow cross-swell and fine grain guarantee
 * every row and every column carries some variation. A handful of warmer
 * horizontal glints are then blended in, which is what lets the surface read as
 * catching lamp or window light. Row 0 is the top of the authored image.
 */
export function waterTexturePixels(response: WaterResponse = 'shipped'): Uint8ClampedArray<ArrayBuffer> {
  const evaluation = response === 'evaluation';
  const rng = mulberry32(0x5ea1);
  const size = WATER_TEXTURE_SIZE;
  const data = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const tau = Math.PI * 2;
  // The evaluation map keeps the same mean but flattens the authored horizontal
  // bands and breaks them with a stronger cross-swell and grain. At the canal's
  // overview distance those bands were the corrugation, not the specular term.
  const bandAmplitude = evaluation ? BAND_AMPLITUDE * 0.35 : BAND_AMPLITUDE;
  const bandAmplitudeFine = evaluation ? BAND_AMPLITUDE_FINE * 0.35 : BAND_AMPLITUDE_FINE;
  const crossAmplitude = evaluation ? CROSS_AMPLITUDE * 1.3 : CROSS_AMPLITUDE;
  const sheenAmplitude = evaluation ? SHEEN_AMPLITUDE * 1.2 : SHEEN_AMPLITUDE;
  const grainAmplitude = evaluation ? GRAIN_AMPLITUDE * 1.4 : GRAIN_AMPLITUDE;
  for (let y = 0; y < size; y++) {
    const unit = y / size;
    const band =
      Math.sin(unit * tau * 5) * bandAmplitude + Math.sin(unit * tau * 11 + 1.3) * bandAmplitudeFine;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cross = Math.sin(u * tau * 3 + unit * tau * 2) * crossAmplitude;
      const sheen = Math.sin(u * tau * 7 + 0.6) * sheenAmplitude;
      const grain = (rng() - 0.5) * grainAmplitude;
      const value = band + cross + sheen + grain;
      const index = (y * size + x) * 4;
      data[index] = clampByte(RIPPLE_BASE[0] + value * 0.55);
      data[index + 1] = clampByte(RIPPLE_BASE[1] + value * 0.95);
      data[index + 2] = clampByte(RIPPLE_BASE[2] + value);
      data[index + 3] = 255;
    }
  }

  // A few soft crest lines: still teal, slightly brighter, so the surface has
  // ripple structure even where no direct specular highlight falls on it.
  const crests = evaluation ? 4 : 6;
  for (let i = 0; i < crests; i++) {
    const y0 = Math.floor(rng() * size);
    const x0 = Math.floor(rng() * size);
    const length = 14 + Math.floor(rng() * 26);
    const amount = (0.14 + rng() * 0.12) * (evaluation ? 0.7 : 1);
    for (let s = 0; s < length; s++) {
      blend(data, (x0 + s) % size, y0, [92, 126, 136], amount);
    }
  }

  // Warmer glint streaks: short horizontal smears with a slow wobble, like
  // lamp/window reflections on moving water. They stay sparse (a few percent
  // of the tile) so only the brightest lamp/window catches sparkle, while the
  // emissive floor still carries the surface between them. The evaluation map
  // halves their count and softens them further, so they read as occasional
  // catches instead of a repeated bright row.
  const glints = evaluation ? 4 : 8;
  for (let i = 0; i < glints; i++) {
    const y0 = Math.floor(rng() * size);
    const x0 = Math.floor(rng() * size);
    const length = 16 + Math.floor(rng() * 34);
    const tone = rng();
    const color: Rgb = [205 + tone * 50, 175 + tone * 45, 125 + tone * 35];
    const amount = (0.55 + rng() * 0.3) * (evaluation ? 0.7 : 1);
    const thickness = rng() < 0.4 ? 2 : 1;
    const phase = rng() * tau;
    for (let s = 0; s < length; s++) {
      const x = (x0 + s) % size;
      const wobble = Math.round(Math.sin((s / size) * tau * 2 + phase) * 1.2);
      for (let t = 0; t < thickness; t++) {
        blend(data, x, (y0 + wobble + t + size) % size, color, amount);
      }
    }
  }

  return data;
}

function waterCanvas(response: WaterResponse): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WATER_TEXTURE_SIZE;
  canvas.height = WATER_TEXTURE_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is not available');
  context.putImageData(
    new ImageData(waterTexturePixels(response), WATER_TEXTURE_SIZE, WATER_TEXTURE_SIZE),
    0,
    0,
  );
  return canvas;
}

export interface WaterTexturePlan {
  readonly width: number;
  readonly height: number;
  readonly name: string;
  readonly repeat: boolean;
  readonly smooth: boolean;
  readonly flipY: boolean;
}

/**
 * Pure texture plan, shared by the material factory and its tests.
 *
 * `flipY` stays `false`: the canvas is authored top-down, `canvasTexture`
 * uploads row 0 as UV v=0, and that is the engine default every other tiling
 * surface texture in the project uses. The bands are periodic, so flipping
 * would only reverse the phase, not fix an upside-down pattern.
 */
export function waterTexturePlan(): WaterTexturePlan {
  return {
    width: WATER_TEXTURE_SIZE,
    height: WATER_TEXTURE_SIZE,
    name: WATER_TEXTURE_NAME,
    repeat: true,
    smooth: true,
    flipY: false,
  };
}

// ---------------------------------------------------------------------------
// Material
// ---------------------------------------------------------------------------

export interface ProductionWaterSpec {
  readonly albedo: readonly [number, number, number];
  readonly emissive: readonly [number, number, number];
  readonly emissiveIntensity: number;
  readonly gloss: number;
  readonly metalness: number;
  readonly useMetalness: boolean;
  readonly useLighting: boolean;
  readonly useFog: boolean;
  /** Emissive-map UV scale; production mesh UVs are world units. */
  readonly tiling: number;
}

/**
 * Pure material values, so tests can check the response without a device.
 *
 * The albedo is a deep but desaturated blue-green, never black, and every
 * channel stays above 0.08 so dusk light still produces a visible diffuse term
 * beside pale stone. Metalness is deliberately low (0.18): unlike the shared C2
 * water, the sun and lamps must still produce a diffuse-plus-specular sheen
 * without an environment map. Warm light gets the higher emissive intensity and
 * a slightly warm emissive tint; neutral keeps a cooler, softer glow. The
 * emissive map is lifted so its mean and darkest band hold a floor: the surface
 * must never fall back to a black trench at gameplay distance.
 */
export function productionWaterSpec(light: SliceLight, response: WaterResponse = 'shipped'): ProductionWaterSpec {
  const warm = light === 'warm';
  const evaluation = response === 'evaluation';
  return {
    // The evaluation response is dark natural water: the albedo carries almost
    // no self-colour, the emissive map sits at or below 0.2, and the higher gloss
    // lets warm lamps and windows provide the local catches instead of a glow.
    albedo: evaluation ? [0.035, 0.045, 0.05] : [0.1, 0.17, 0.2],
    emissive: evaluation ? (warm ? [1, 0.88, 0.72] : [0.82, 0.9, 1]) : warm ? [1, 0.94, 0.86] : [0.88, 0.94, 1],
    emissiveIntensity: evaluation ? (warm ? 0.18 : 0.14) : warm ? 1.05 : 0.8,
    gloss: evaluation ? 0.86 : 0.72,
    metalness: evaluation ? 0.22 : 0.18,
    useMetalness: true,
    useLighting: true,
    useFog: true,
    // A larger world-space tile makes the authored pattern repeat less often
    // along the canal; the evaluation preset is the only caller.
    tiling: evaluation ? 0.26 : 0.4,
  };
}

/**
 * Scene-owned production water material.
 *
 * The texture is created per scene and owned by the scene that binds it, like
 * the production warm sky material; no shared Stage or C2 material default is
 * mutated. Fog stays on so the surface fades with the rest of the canal.
 */
export function createProductionWaterMaterial(device: GraphicsDevice, light: SliceLight): StandardMaterial {
  // The evaluation response is selected by the preview preset id only. The
  // comparison sources never call this factory, and the unflagged route keeps
  // the shipped spec byte-for-byte.
  const response: WaterResponse =
    typeof window === 'undefined' ? 'shipped' : waterResponseFromSearch(window.location.search);
  const spec = productionWaterSpec(light, response);
  const plan = waterTexturePlan();
  const texture = canvasTexture(device, waterCanvas(response), plan.name, {
    repeat: plan.repeat,
    smooth: plan.smooth,
  });
  texture.flipY = plan.flipY;

  const material = new StandardMaterial();
  material.name = WATER_MATERIAL_NAME;
  material.useLighting = spec.useLighting;
  material.diffuse = new Color(spec.albedo[0], spec.albedo[1], spec.albedo[2]);
  material.useMetalness = spec.useMetalness;
  material.metalness = spec.metalness;
  material.gloss = spec.gloss;
  material.emissive = new Color(spec.emissive[0], spec.emissive[1], spec.emissive[2]);
  material.emissiveMap = texture;
  material.emissiveMapTiling = new Vec2(spec.tiling, spec.tiling);
  material.emissiveIntensity = spec.emissiveIntensity;
  material.useFog = spec.useFog;
  material.update();
  return material;
}

// ---------------------------------------------------------------------------
// Opt-in planar reflection binding
// ---------------------------------------------------------------------------

/**
 * Bind a planar reflection texture to a production water material.
 *
 * This is the only material change the reflection makes, and it is never called
 * when the `?water=` flag is absent, so the shipped material stays identical.
 * `StandardMaterial` selects its built-in `reflectionPlanar` chunk from the
 * non-null map; the matrix is written by `updateWaterReflectionMatrix` on every
 * fresh mirror pass.
 */
export function bindWaterReflection(material: StandardMaterial, texture: Texture): void {
  material.planarReflectionMap = texture;
  material.update();
}

/** Point the reflection chunk at the latest mirrored-camera projection. */
export function updateWaterReflectionMatrix(material: StandardMaterial, matrix: Mat4): void {
  material.planarReflectionMatrix = matrix;
  material.update();
}

/** Drop the reflection and fall back to the shipped material (idempotent). */
export function clearWaterReflection(material: StandardMaterial): void {
  if (material.planarReflectionMap === null) return;
  material.planarReflectionMap = null;
  material.update();
}
