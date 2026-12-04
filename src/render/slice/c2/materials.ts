/**
 * C2 material family.
 *
 * Starts from the validated C family (`createSliceMaterials`) so the slice keeps
 * one coherent texture set, then fixes the two things that made C read as a
 * diorama on a giant checkerboard:
 *
 * - paving becomes small warm-grey stone slabs (0.75 m) with thin, low-contrast
 *   joints and no bevel highlight band;
 * - foliage becomes a finer, less saturated dappled leaf speckle across the
 *   three existing canopy tones.
 *
 * Plaster is flattened to a near-white carrier so `PALETTE` tints decide the
 * building colours, and glass is thinner and cooler. Sign, interior,
 * windowGlow and bulb textures are left untouched: `lighting.ts` tunes their
 * emissive intensities.
 */
import { Color, StandardMaterial, Vec2 } from 'playcanvas';
import { mulberry32 } from '../../../core/prng';
import { canvasTexture } from '../../pixelTextures';
import { createSliceMaterials } from '../cAssets';
import type { MaterialKey, SliceMaterials } from '../cAssets';
import type { Stage } from '../../stage';
import type { MaterialTints, SliceLight } from './contract';

type Rgb = readonly [number, number, number];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [canvas, ctx];
}

/** Tileable bilinear value noise on a `grid x grid` lattice. */
function makeNoise(seed: number, grid: number): (x: number, y: number) => number {
  const rng = mulberry32(seed);
  const values = new Float32Array(grid * grid);
  for (let i = 0; i < values.length; i++) values[i] = rng();
  const at = (x: number, y: number) => values[(y % grid) * grid + (x % grid)]!;
  return (x: number, y: number) => {
    const fx = x * grid;
    const fy = y * grid;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx;
    const b = at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx;
    return a * (1 - sy) + b * sy;
  };
}

/**
 * Warm-grey stone paving, four slabs across the texture.
 *
 * One repeat covers 3.0 m, so a slab reads ~0.75 m: human-scaled pavers instead
 * of the 1 m checker the C walk showed. Slabs run in a half-slab bond, joints
 * are 2-3 px and only slightly darker, and there is no bevel highlight band.
 */
function pavingTexture(seed: number, base: Rgb, slabs = 4): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const cell = size / slabs;
  const jointPx = 3;
  const broad = makeNoise(seed, 12);
  const fine = makeNoise(seed + 41, 48);
  const rng = mulberry32(seed + 7);

  // Deterministic per-slab tone, keyed on the wrapped column/row so the texture
  // tiles in both directions.
  const tone = (column: number, row: number): number => {
    const h = Math.sin((column % slabs) * 12.9898 + (row % slabs) * 78.233) * 43758.5453;
    return 0.972 + (h - Math.floor(h)) * 0.05;
  };

  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / cell);
    const offset = (row % 2) * (cell / 2);
    const localY = y - row * cell;
    for (let x = 0; x < size; x++) {
      const shifted = x + offset;
      const column = Math.floor(shifted / cell);
      const localX = shifted - column * cell;
      const joint = localX < jointPx || localY < jointPx ? 0.9 : 1;
      const grain = (broad(x / size, y / size) - 0.5) * 0.035 + (fine(x / size, y / size) - 0.5) * 0.02;
      const f = tone(column, row) * joint + grain + (rng() - 0.5) * 0.012;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(base[0] * f);
      image.data[i + 1] = clamp255(base[1] * f);
      image.data[i + 2] = clamp255(base[2] * f);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Near-white, low-contrast plaster so per-building tints stay in control. */
function plasterTexture(seed: number): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const broad = makeNoise(seed, 6);
  const fine = makeNoise(seed + 37, 24);
  const rng = mulberry32(seed + 91);
  const image = ctx.createImageData(size, size);
  const base: Rgb = [247, 243, 236];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const grain = (broad(nx, ny) - 0.5) * 0.042 + (fine(nx, ny) - 0.5) * 0.022 + (rng() - 0.5) * 0.01;
      const f = 1 + grain;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(base[0] * f);
      image.data[i + 1] = clamp255(base[1] * f);
      image.data[i + 2] = clamp255(base[2] * f);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Fine dappled leaf speckle, sampled small and warm-green.
 *
 * The C texture used 1.4-4.2 px leaves with a saturated green base; here the
 * speckle is tighter and desaturated, with a little ochre so a canopy in shade
 * still reads warm rather than blue-green.
 */
function leafTexture(seed: number): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(48,62,38)';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < 3200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.9 + rng() * 2.4;
    const f = 0.72 + rng() * 0.5;
    const g = rng();
    const c: Rgb = g < 0.55 ? [70, 92, 55] : g < 0.85 ? [94, 110, 62] : [126, 128, 74];
    ctx.fillStyle = `rgba(${clamp255(c[0] * f)},${clamp255(c[1] * f)},${clamp255(c[2] * f)},0.82)`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.7 + rng() * 0.7), r * 0.62, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // A little dappled darkness so the canopy mass does not look uniformly lit.
  for (let i = 0; i < 380; i++) {
    ctx.fillStyle = `rgba(22,32,20,${0.1 + rng() * 0.16})`;
    ctx.beginPath();
    ctx.ellipse(rng() * size, rng() * size, 2 + rng() * 5, 1.5 + rng() * 4, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

const PAVING_BASE: Rgb = [204, 199, 191];

/**
 * The C2 material family for one light state. Call once per slice.
 *
 * The returned materials are the shared base; per-building colour goes through
 * `cloneMaterials`/`variant()`, never by mutating these in place.
 */
export function createC2Materials(stage: Stage, light: SliceLight): SliceMaterials {
  const materials = createSliceMaterials(stage, light);
  const device = stage.device;
  const tex = (canvas: HTMLCanvasElement, name: string): ReturnType<typeof canvasTexture> =>
    canvasTexture(device, canvas, name, { repeat: true, smooth: true });

  // --- paving: small stone slabs, low gloss, restrained specular ------------
  // The base textures stay alive until the device is destroyed: the C2 family
  // owns its Stage, so there is nothing shared to leak into.
  const paving = materials.paving;
  paving.diffuseMap = tex(pavingTexture(31, PAVING_BASE), 'c2-paving');
  paving.diffuse = new Color(1, 1, 1);
  paving.diffuseMapTiling = new Vec2(1 / 3, 1 / 3);
  paving.useMetalness = true;
  paving.metalness = 0;
  paving.specular = new Color(0.32, 0.32, 0.32);
  paving.gloss = 0.08;
  paving.update();

  // --- foliage: finer, warmer, less saturated across the same three tones ---
  const leaf = tex(leafTexture(43), 'c2-leaf');
  const canopyTones: [MaterialKey, Rgb][] = [
    ['canopy', [0.88, 1.0, 0.82]],
    ['canopyLight', [1.1, 1.08, 0.8]],
    ['canopyDeep', [0.62, 0.78, 0.62]],
  ];
  for (const [key, tint] of canopyTones) {
    const material = materials[key];
    material.diffuseMap = leaf;
    material.diffuse = new Color(tint[0], tint[1], tint[2]);
    material.diffuseMapTiling = new Vec2(1 / 1.2, 1 / 1.2);
    material.gloss = 0.07;
    material.update();
  }

  // --- plaster: flat carrier for the palette tints --------------------------
  const plaster = materials.plaster;
  plaster.diffuseMap?.destroy();
  plaster.diffuseMap = tex(plasterTexture(53), 'c2-plaster');
  plaster.diffuseMapTiling = new Vec2(1 / 2.7, 1 / 2.7);
  plaster.diffuse = new Color(1, 1, 1);
  plaster.update();

  // --- glass: thinner, cooler, barely reflective ----------------------------
  const glass = materials.glass;
  glass.diffuse = new Color(0.35, 0.38, 0.4);
  glass.emissive = new Color(0.72, 0.5, 0.3);
  glass.emissiveIntensity = 0.05;
  glass.opacity = 0.18;
  glass.gloss = 0.4;
  glass.update();

  return materials;
}

/**
 * Fork the shared material family and apply per-material overrides.
 *
 * Every key is copied, so a variant never aliases the base: changing one
 * variant's façade cannot repaint another. `update()` runs once at the end.
 */
export function cloneMaterials(base: SliceMaterials, tints: MaterialTints): SliceMaterials {
  const out = {} as SliceMaterials;
  for (const key of Object.keys(base) as MaterialKey[]) {
    const copy = new StandardMaterial();
    copy.copy(base[key]);
    const tint = tints[key];
    if (tint) {
      if (tint.diffuse) copy.diffuse = new Color(tint.diffuse[0], tint.diffuse[1], tint.diffuse[2]);
      if (tint.emissive) copy.emissive = new Color(tint.emissive[0], tint.emissive[1], tint.emissive[2]);
      if (tint.gloss !== undefined) copy.gloss = tint.gloss;
      if (tint.emissiveIntensity !== undefined) copy.emissiveIntensity = tint.emissiveIntensity;
    }
    copy.update();
    out[key] = copy;
  }
  return out;
}
