/**
 * C2 backdrop enclosure for the production district.
 *
 * The four inward-facing walls, coordinates, UVs and winding mirror
 * `slice/c2/environment.ts` `backdropEnclosure` exactly, so the production
 * preview keeps the same enclosure the C2 slice uses. The walls are deliberately
 * authored around `SKY_ENCLOSURE` so the mesh, the gradient and the tests share
 * one height range.
 *
 * Neutral and the comparison sources keep the shared C2 backdrop material
 * (`materials.backdrop`). The production warm state gets one scene-owned
 * material instead: its texture is a vertically authored gradient with no
 * horizontal variation, so the west/north corner of the enclosure cannot show
 * the cloud band discontinuity the C2 texture produces. It also moves the warm
 * band down to the horizon and turns the overhead field cool, which is the
 * backdrop-only correction from the design.
 *
 * No render target, asset, or new dependency is added.
 */
import { CULLFACE_NONE, Color, StandardMaterial } from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import type { SliceLight } from '../../slice/c2/contract';
import { canvasTexture } from '../../pixelTextures';
import { PRODUCTION_SKY_HORIZON } from '../performance/presets';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { BuiltMesh } from '../contract';

/** Height range of the enclosure; the gradient is authored over the same range. */
export const SKY_ENCLOSURE = {
  x0: -85,
  x1: 95,
  z0: -70,
  z1: 75,
  y0: -20,
  y1: 85,
} as const;

const UV4 = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

/** Byte-equivalent to `slice/c2/environment.ts` `backdropEnclosure`. */
export function buildBackdropEnclosure(): BuiltMesh[] {
  const builder = new MeshBuilder();
  const { x0, x1, z0, z1, y0, y1 } = SKY_ENCLOSURE;
  builder.quadUv('backdrop', [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], UV4, [0, 0, 1]);
  builder.quadUv('backdrop', [x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], UV4, [0, 0, -1]);
  builder.quadUv('backdrop', [x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], UV4, [1, 0, 0]);
  builder.quadUv('backdrop', [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], UV4, [-1, 0, 0]);
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

// ---------------------------------------------------------------------------
// Production warm backdrop
// ---------------------------------------------------------------------------

export type BackdropSource = 'production' | 'place' | 'c2';

/**
 * Whether the scene should bind the production warm backdrop.
 *
 * Only the production source in warm light diverges. Neutral is the matched
 * midday state and `place`/`c2` are comparison sources, so all three keep the
 * C2 backdrop byte-for-byte.
 */
export function usesProductionWarmBackdrop(light: SliceLight, source: BackdropSource): boolean {
  return light === 'warm' && source === 'production';
}

type Rgb255 = readonly [number, number, number];

/** The authored sky color the preview fog matches, per light state. */
export function productionSkyHorizon(light: 'warm' | 'neutral'): Rgb255 {
  return PRODUCTION_SKY_HORIZON[light];
}

interface WarmSkyStop {
  /** Height in world units, matching `SKY_ENCLOSURE`. */
  readonly height: number;
  readonly rgb: Rgb255;
}

/**
 * Authored dusk gradient by enclosure height.
 *
 * The warm haze is confined to the skyline band (roughly y 0..8) and is a
 * muted, low-saturation peach rather than the C2 peach field. The overview's
 * top-of-frame ray hits the enclosure near y 18, so the field is already cool
 * there; the street view's higher rays continue into the deep blue-violet upper
 * enclosure. The lowest stop sits below grade and only avoids a dark band where
 * the enclosure meets the base.
 */
const WARM_SKY_STOPS: readonly WarmSkyStop[] = [
  { height: -20, rgb: [176, 146, 148] },
  { height: 0, rgb: PRODUCTION_SKY_HORIZON.warm },
  { height: 4, rgb: [220, 174, 152] },
  { height: 8, rgb: [200, 160, 154] },
  { height: 13, rgb: [158, 140, 158] },
  { height: 18, rgb: [112, 114, 150] },
  { height: 26, rgb: [82, 92, 134] },
  { height: 40, rgb: [62, 72, 114] },
  { height: 60, rgb: [50, 60, 100] },
  { height: 85, rgb: [42, 52, 90] },
];

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Linear interpolation of the warm dusk gradient at a world height. */
export function warmSkyRgbAtHeight(height: number): Rgb255 {
  const first = WARM_SKY_STOPS[0]!;
  if (!Number.isFinite(height) || height <= first.height) return first.rgb;
  const last = WARM_SKY_STOPS[WARM_SKY_STOPS.length - 1]!;
  if (height >= last.height) return last.rgb;
  for (let i = 1; i < WARM_SKY_STOPS.length; i++) {
    const hi = WARM_SKY_STOPS[i]!;
    if (height > hi.height) continue;
    const lo = WARM_SKY_STOPS[i - 1]!;
    const t = (height - lo.height) / (hi.height - lo.height);
    return [
      Math.round(lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * t),
      Math.round(lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * t),
      Math.round(lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * t),
    ];
  }
  return last.rgb;
}

/** Gradient at the enclosure's UV v (0 at `y0`, 1 at `y1`). */
export function warmSkyRgbAtV(v: number): Rgb255 {
  return warmSkyRgbAtHeight(SKY_ENCLOSURE.y0 + clamp01(v) * (SKY_ENCLOSURE.y1 - SKY_ENCLOSURE.y0));
}

export const WARM_SKY_TEXTURE_WIDTH = 8;
export const WARM_SKY_TEXTURE_HEIGHT = 512;

/**
 * The exact RGBA rows uploaded for the production warm backdrop.
 *
 * Every column in a row is identical, so a wall's horizontal UV span (and the
 * corner where two walls meet) cannot introduce a vertical join. Row 0 is UV
 * v=0, matching PlayCanvas' default `flipY = false` and the enclosure UVs.
 */
export function warmSkyTexturePixels(): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(new ArrayBuffer(WARM_SKY_TEXTURE_WIDTH * WARM_SKY_TEXTURE_HEIGHT * 4));
  for (let row = 0; row < WARM_SKY_TEXTURE_HEIGHT; row++) {
    const [r, g, b] = warmSkyRgbAtV(row / (WARM_SKY_TEXTURE_HEIGHT - 1));
    for (let column = 0; column < WARM_SKY_TEXTURE_WIDTH; column++) {
      const index = (row * WARM_SKY_TEXTURE_WIDTH + column) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = 255;
    }
  }
  return data;
}

function warmSkyCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WARM_SKY_TEXTURE_WIDTH;
  canvas.height = WARM_SKY_TEXTURE_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is not available');
  context.putImageData(new ImageData(warmSkyTexturePixels(), WARM_SKY_TEXTURE_WIDTH, WARM_SKY_TEXTURE_HEIGHT), 0, 0);
  return canvas;
}

export const WARM_SKY_MATERIAL_NAME = 'city2-production-warm-sky';

/**
 * Scene-owned warm backdrop material.
 *
 * Mirrors the C2 `backdrop` material (unlit emissive, no fog, no culling) but
 * uses the continuous gradient texture. The texture and material are owned by
 * the scene that creates them and follow the existing root/app lifetime; no
 * shared Stage or C2 material default is mutated.
 */
export function createProductionWarmSkyMaterial(device: GraphicsDevice): StandardMaterial {
  const texture = canvasTexture(device, warmSkyCanvas(), WARM_SKY_MATERIAL_NAME, {
    repeat: false,
    smooth: true,
  });
  // Keep the authored row order explicit: UV v=0 samples row 0 (the horizon).
  texture.flipY = false;

  const material = new StandardMaterial();
  material.name = WARM_SKY_MATERIAL_NAME;
  material.useLighting = false;
  material.diffuse = new Color(0, 0, 0);
  material.emissive = new Color(1, 1, 1);
  material.emissiveMap = texture;
  material.emissiveIntensity = 1;
  material.useFog = false;
  material.cull = CULLFACE_NONE;
  material.depthWrite = true;
  material.update();
  return material;
}
