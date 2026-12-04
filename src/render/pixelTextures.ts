/**
 * Pixel-art textures drawn in code onto canvas. No image files, no generated
 * art. Every texture is seeded, so the city looks the same on every load.
 *
 * Texel density: 16 texels per world unit (`TEXELS_PER_UNIT`). Tiling
 * textures are 128 or 256 texels wide and cover 8 or 16 world units, so the
 * density stays even. Atlas textures (window interiors, shopfronts, signs)
 * are mapped once per box face instead.
 */
import {
  ADDRESS_CLAMP_TO_EDGE,
  ADDRESS_REPEAT,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  FILTER_NEAREST,
  PIXELFORMAT_RGBA8,
  Texture,
} from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import { mulberry32 } from '../core/prng';
import { forEachTextPixel, GLYPH_ADVANCE, GLYPH_HEIGHT, textWidth, truncateSignText } from './pixelFont';

export const TEXELS_PER_UNIT = 16;

type Rgb = [number, number, number];
type Rng = () => number;

/** A small RGBA pixel buffer that becomes a canvas. */
class Pixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  }
  set(x: number, y: number, c: Rgb, a = 255): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = a;
  }
  get(x: number, y: number): Rgb {
    const i = (((y + this.height) % this.height) * this.width + ((x + this.width) % this.width)) * 4;
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!];
  }
  fill(x0: number, y0: number, w: number, h: number, c: Rgb): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, c);
  }
  toCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    ctx.putImageData(new ImageData(this.data, this.width, this.height), 0, 0);
    return canvas;
  }
}

const shade = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const grey = (v: number): Rgb => [v, v, v];
const jitter = (rng: Rng, c: Rgb, amount: number): Rgb => shade(c, 1 + (rng() - 0.5) * amount);
const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;

/**
 * Soft dark damp patches baked into a ground texture. They repeat with the
 * texture but stay broad and low-contrast, so streets read wet without puddle
 * geometry or a render target.
 */
function bakeDamp(p: Pixels, rng: Rng, count: number, darken = 0.13): void {
  const size = p.width;
  for (let i = 0; i < count; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = size * (0.08 + rng() * 0.16);
    const ry = size * (0.05 + rng() * 0.11);
    const f = 1 - darken * (0.55 + rng() * 0.45);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let dx = Math.abs(x - cx);
        let dy = Math.abs(y - cy);
        if (dx > size / 2) dx = size - dx;
        if (dy > size / 2) dy = size - dy;
        const d = (dx / rx) ** 2 + (dy / ry) ** 2;
        if (d < 1) {
          const edge = 1 - d;
          p.set(x, y, shade(p.get(x, y), 1 - (1 - f) * edge));
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Tiling surface textures. Greyscale ones are tinted by the material color.

export function plaster(seed = 1): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 128;
  const p = new Pixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = (rng() - 0.5) * 10 + (rng() < 0.04 ? -8 : 0);
      p.set(x, y, grey(228 + grain));
    }
  }
  // Broad, very soft tonal blotches so large walls breathe.
  for (let i = 0; i < 18; i++) {
    const cx = Math.floor(rng() * size);
    const cy = Math.floor(rng() * size);
    const r = 5 + Math.floor(rng() * 9);
    const f = rng() < 0.5 ? 0.955 : 1.025;
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r && rng() < 0.7) {
          const px = (cx + x + size) % size;
          const py = (cy + y + size) % size;
          p.set(px, py, shade(p.get(px, py), f));
        }
      }
    }
  }
  // Hairline cracks, subtle darker weathering near the bottom edge.
  for (let i = 0; i < 5; i++) {
    let x = Math.floor(rng() * size);
    let y = Math.floor(rng() * size);
    for (let s = 0; s < 10; s++) {
      p.set(x, y, grey(196 + (rng() - 0.5) * 8));
      x = (x + (rng() < 0.55 ? 1 : 0) + size) % size;
      y = (y + 1) % size;
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = size - 6; y < size; y++) {
      if (rng() < 0.35) p.set(x, y, shade(p.get(x, y), 0.96));
    }
  }
  return p.toCanvas();
}

export function brick(seed = 2): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 128;
  const p = new Pixels(size, size);
  p.fill(0, 0, size, size, grey(212));
  const bay = 8;
  const course = 4;
  for (let row = 0; row < size / course; row++) {
    const offset = row % 2 === 0 ? 0 : bay / 2;
    for (let col = -1; col <= size / bay; col++) {
      const tone = 158 + (rng() - 0.5) * 46 - (rng() < 0.08 ? 26 : 0);
      for (let y = 0; y < course; y++) {
        for (let x = 0; x < bay; x++) {
          const px = col * bay + offset + x;
          if (px < 0 || px >= size) continue;
          const edge = y === 0 ? 1.1 : y === course - 1 ? 0.84 : x === 0 ? 1.04 : 1;
          const burn = rng() < 0.06 ? 0.88 : 1;
          p.set(px, row * course + y, grey(tone * edge * burn + (rng() - 0.5) * 7));
        }
      }
    }
  }
  // Uneven mortar joints.
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (y % course === 0 && rng() < 0.4) p.set(x, y, shade(p.get(x, y), 0.8));
    }
  }
  return p.toCanvas();
}

export function roofTiles(seed = 3): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 128;
  const p = new Pixels(size, size);
  const base: Rgb = [150, 92, 78];
  const tile = 8;
  const course = 4;
  for (let row = 0; row < size / course; row++) {
    const offset = row % 2 === 0 ? 0 : tile / 2;
    for (let col = -1; col <= size / tile; col++) {
      const c = jitter(rng, base, 0.24);
      for (let y = 0; y < course; y++) {
        for (let x = 0; x < tile; x++) {
          const px = (col * tile + offset + x + size) % size;
          const f = y === 0 ? 1.18 : y === course - 1 ? 0.66 : x === 0 ? 1.08 : x === tile - 1 ? 0.78 : 1;
          p.set(px, row * course + y, shade(c, f));
        }
      }
    }
  }
  // Soft moss/weathering in the troughs.
  for (let i = 0; i < 24; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    p.set(x, y, mix(p.get(x, y), [92, 104, 74], 0.22));
  }
  return p.toCanvas();
}

/** Small paving stones for sidewalks and plazas, with dark joints and damp patches. */
export function paving(seed = 4): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  p.fill(0, 0, size, size, [58, 62, 60]);
  const stone = 8;
  for (let ty = 0; ty < size / stone; ty++) {
    for (let tx = 0; tx < size / stone; tx++) {
      const c = jitter(rng, [150, 143, 135], 0.18);
      for (let y = 0; y < stone - 2; y++) {
        for (let x = 0; x < stone - 2; x++) {
          const f = y === 0 || x === 0 ? 1.07 : y === stone - 3 || x === stone - 3 ? 0.88 : 1;
          p.set(tx * stone + x, ty * stone + y, jitter(rng, shade(c, f), 0.05));
        }
      }
    }
  }
  bakeDamp(p, rng, 5, 0.16);
  return p.toCanvas();
}

/** Staggered cobbles for the central lane, damp between the stones. */
export function cobbles(seed = 5): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  p.fill(0, 0, size, size, [48, 48, 50]);
  const bay = 16;
  const course = 8;
  for (let row = 0; row < size / course; row++) {
    const offset = row % 2 === 0 ? 0 : bay / 4;
    for (let col = -1; col <= size / bay; col++) {
      const c = jitter(rng, [128, 118, 108], 0.32);
      for (let y = 0; y < course - 1; y++) {
        for (let x = 0; x < bay - 1; x++) {
          const px = (col * bay + offset + x + size) % size;
          const corner = (x === 0 || x === bay - 2) && (y === 0 || y === course - 2);
          if (corner) continue;
          p.set(px, row * course + y, shade(c, y === 0 ? 1.12 : y === course - 2 ? 0.82 : 1));
        }
      }
    }
  }
  bakeDamp(p, rng, 4, 0.18);
  return p.toCanvas();
}

export function asphalt(seed = 6): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = 76 + (rng() - 0.5) * 16 + (rng() < 0.025 ? 20 : 0);
      p.set(x, y, [v * 0.94, v * 0.97, v * 1.08]);
    }
  }
  // Tar seams and a few fine cracks.
  for (let i = 0; i < 5; i++) {
    let x = Math.floor(rng() * size);
    let y = Math.floor(rng() * size);
    for (let s = 0; s < 28; s++) {
      p.set(x, y, grey(42 + (rng() - 0.5) * 8));
      x = (x + (rng() < 0.62 ? 1 : 0) + size) % size;
      y = (y + (rng() < 0.45 ? 1 : 0) + size) % size;
    }
  }
  bakeDamp(p, rng, 5, 0.22);
  // Faint cool sheen inside the damp areas, so streets read wet at a glance.
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    p.set(x, y, mix(p.get(x, y), [96, 104, 120], 0.35));
  }
  return p.toCanvas();
}

export function grass(seed = 7): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const c = pick(rng, [
        [74, 122, 64],
        [86, 138, 70],
        [64, 108, 58],
        [96, 146, 76],
      ] as Rgb[]);
      p.set(x, y, c);
    }
  }
  for (let i = 0; i < 10; i++) {
    p.set(
      Math.floor(rng() * 32),
      Math.floor(rng() * 32),
      pick(rng, [
        [240, 220, 120],
        [240, 170, 190],
        [250, 250, 240],
      ] as Rgb[]),
    );
  }
  return p.toCanvas();
}

/** Vertical planks with grain and knots. */
export function wood(seed = 8, base: Rgb = [140, 98, 66]): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 128;
  const p = new Pixels(size, size);
  const plank = size / 8;
  for (let i = 0; i < 8; i++) {
    const c = jitter(rng, base, 0.22);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < plank; x++) {
        const grain = rng() < 0.1 ? 0.84 : rng() < 0.05 ? 1.12 : 1;
        const seam = x === plank - 1 ? 0.66 : x === 0 ? 1.05 : 1;
        p.set(i * plank + x, y, shade(c, grain * seam));
      }
    }
    // A knot and a board joint.
    const kx = i * plank + Math.floor(plank / 2);
    const ky = Math.floor(rng() * size);
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
    ] as const) {
      p.set(kx + dx, ky + dy, shade(c, 0.72));
    }
    const joint = Math.floor(rng() * size);
    for (let x = 0; x < plank; x++) p.set(i * plank + x, joint, shade(c, 0.56));
  }
  return p.toCanvas();
}

/**
 * Coursed ashlar for warm stone walls and canal banks. Cool joints keep the
 * blocks readable as stone rather than plaster.
 */
/**
 * Coursed ashlar for warm stone walls, canal banks, and the composed paving.
 * Small blocks, dark 2 px joints, and strong per-block variation keep it from
 * reading as big pale slabs.
 */
export function stoneBlock(seed = 13): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  // Dark mortar, clearly darker than every block.
  p.fill(0, 0, size, size, [56, 58, 58]);
  const course = 8;
  const bay = 16;
  for (let row = 0; row < size / course; row++) {
    const offset = row % 2 === 0 ? 0 : bay / 2;
    for (let col = -1; col <= size / bay; col++) {
      let c = jitter(rng, [138, 132, 122], 0.4);
      if (rng() < 0.22) c = mix(c, [146, 132, 112], 0.35);
      else if (rng() < 0.18) c = mix(c, [124, 128, 126], 0.3);
      const chipped = rng() < 0.14;
      for (let y = 0; y < course - 2; y++) {
        for (let x = 0; x < bay - 2; x++) {
          const px = (col * bay + offset + x + size) % size;
          const edge = y === 0 ? 1.1 : y === course - 3 ? 0.8 : x === 0 ? 1.04 : x === bay - 3 ? 0.86 : 1;
          if (chipped && rng() < 0.1) continue;
          p.set(px, row * course + y, jitter(rng, shade(c, edge), 0.06));
        }
      }
    }
  }
  // Dark tooling marks and a whisper of damp, never pale blotches.
  for (let i = 0; i < 80; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    p.set(x, y, mix(p.get(x, y), [96, 98, 94], 0.25));
  }
  bakeDamp(p, rng, 3, 0.09);
  return p.toCanvas();
}

/** Overlapping slate courses: dark blue-grey with a low, streaky sheen. */
export function slate(seed = 14): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 128;
  const p = new Pixels(size, size);
  p.fill(0, 0, size, size, [54, 62, 74]);
  const tile = 16;
  const course = 8;
  for (let row = 0; row < size / course; row++) {
    const offset = row % 2 === 0 ? 0 : tile / 2;
    for (let col = -1; col <= size / tile; col++) {
      const c = jitter(rng, [86, 98, 114], 0.16);
      for (let y = 0; y < course; y++) {
        for (let x = 0; x < tile; x++) {
          const px = (col * tile + offset + x + size) % size;
          const f = y === 0 ? 1.22 : y === course - 1 ? 0.64 : x === 0 ? 1.06 : x === tile - 1 ? 0.82 : 1;
          p.set(px, row * course + y, shade(c, f));
        }
      }
    }
  }
  for (let i = 0; i < 30; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    for (let s = 0; s < 5; s++) p.set((x + s) % size, y, shade(p.get((x + s) % size, y), 1.12));
  }
  return p.toCanvas();
}

/** Cool, near-neutral ripple bands for canal water; the material tints them teal. */
export function waterRipples(seed = 15): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  for (let y = 0; y < size; y++) {
    const band = Math.sin(y * 0.22) * 16 + Math.sin(y * 0.07 + 1.7) * 10;
    for (let x = 0; x < size; x++) {
      const cross = Math.sin(x * 0.05 + y * 0.13) * 6;
      const v = 176 + band + cross + (rng() - 0.5) * 14;
      p.set(x, y, [v * 0.9, v * 0.98, v]);
    }
  }
  // A few brighter crests and dark troughs, so ripples read at a grazing angle.
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const crest = rng() < 0.55;
    for (let s = 0; s < 6 + Math.floor(rng() * 10); s++) {
      p.set((x + s) % size, y, shade(p.get((x + s) % size, y), crest ? 1.18 : 0.78));
    }
  }
  return p.toCanvas();
}

/** Warm lamp reflections and cool sky glints on the canal, as an emissive mask. */
export function waterGlow(seed = 16): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const size = 256;
  const p = new Pixels(size, size);
  // A dim warm wash so the canal still catches light between the brightest streaks.
  p.fill(0, 0, size, size, [10, 7, 4]);
  for (let i = 0; i < 20; i++) {
    const y = Math.floor(rng() * size);
    const length = 60 + Math.floor(rng() * 160);
    const x0 = Math.floor(rng() * size);
    const warm = rng() < 0.74;
    const color: Rgb = warm
      ? [220 + Math.floor(rng() * 35), 140 + Math.floor(rng() * 50), 52 + Math.floor(rng() * 42)]
      : [76, 98, 138];
    const wobble = rng() * 2;
    const thickness = rng() < 0.35 ? 2 : 1;
    for (let s = 0; s < length; s++) {
      const x = (x0 + s) % size;
      const yy = (y + Math.round(Math.sin(s * 0.32 + wobble) * 1.6) + size) % size;
      for (let t = 0; t < thickness; t++) {
        p.set(x, (yy + t) % size, mix(p.get(x, (yy + t) % size), color, warm ? 0.78 : 0.5));
      }
    }
  }
  for (let i = 0; i < 160; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    p.set(x, y, mix(p.get(x, y), [255, 178, 92], 0.3 + rng() * 0.45));
  }
  return p.toCanvas();
}

/**
 * Soft sky gradient for the Stage dome, drawn from the environment colors.
 * `v` runs from a dark ground-haze skirt (0) through the eye-level warm horizon
 * (0.285) to the zenith (1); three soft cloud bands sit above the horizon.
 */
export function skyGradient(
  horizon: readonly [number, number, number],
  zenith: readonly [number, number, number],
  sun: readonly [number, number, number],
  seed = 20,
): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const w = 256;
  const h = 128;
  const p = new Pixels(w, h);
  const hz: Rgb = [horizon[0] * 255, horizon[1] * 255, horizon[2] * 255];
  const zn: Rgb = [zenith[0] * 255, zenith[1] * 255, zenith[2] * 255];
  const sn: Rgb = [sun[0] * 255, sun[1] * 255, sun[2] * 255];
  const horizonGlow = mix(hz, sn, 0.42);
  const rose = mix(hz, sn, 0.45);
  // Below eye level is still atmosphere, not a black void: a muted rose haze
  // that brightens toward the horizon. The narrow overview camera looks below
  // the horizon, so this is the band that fills the background behind the city.
  const groundHaze = mix(rose, [36, 32, 48], 0.35);
  const eye = 0.285;
  const smooth = (x: number): number => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const clouds = [
    { center: 0.2, width: 0.05, freq: 1, phase: rng() * Math.PI * 2 },
    { center: 0.38, width: 0.07, freq: 2, phase: rng() * Math.PI * 2 },
    { center: 0.62, width: 0.09, freq: 1, phase: rng() * Math.PI * 2 },
  ];
  const cloudColor = mix(sn, [255, 238, 224], 0.5);
  for (let y = 0; y < h; y++) {
    const t = 1 - y / (h - 1);
    let base: Rgb;
    let u = 0;
    if (t < eye) {
      const below = t / eye;
      base = mix(groundHaze, horizonGlow, smooth(Math.pow(below, 0.75)));
    } else {
      u = (t - eye) / (1 - eye);
      base = mix(horizonGlow, zn, smooth(u));
      base = mix(base, rose, 0.2 * Math.exp(-(((u - 0.16) / 0.16) ** 2)));
      base = mix(base, sn, 0.12 * Math.exp(-((u / 0.07) ** 2)));
    }
    for (let x = 0; x < w; x++) {
      let c = base;
      if (t >= eye) {
        const nx = x / w;
        let cover = 0;
        for (const cloud of clouds) {
          const band = Math.exp(-(((u - cloud.center) / cloud.width) ** 2));
          const wave = 0.6 + 0.4 * Math.sin(nx * Math.PI * 2 * cloud.freq + cloud.phase);
          const streak = Math.max(0, Math.sin(nx * Math.PI * 2 * (cloud.freq + 1) + cloud.phase * 0.7));
          cover += band * wave * (0.5 + 0.5 * streak);
        }
        c = mix(c, cloudColor, Math.min(0.55, cover) * 0.16);
      }
      p.set(x, y, jitter(rng, c, 0.03));
    }
  }
  return p.toCanvas();
}

/** Horizontal ribs for rolling shutters. */
export function shutterRibs(): HTMLCanvasElement {
  const p = new Pixels(32, 32);
  for (let y = 0; y < 32; y++) {
    const v = y % 3 === 0 ? 150 : y % 3 === 1 ? 196 : 176;
    p.fill(0, y, 32, 1, grey(v));
  }
  return p.toCanvas();
}

export function leaves(seed = 9): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(32, 32);
  p.fill(0, 0, 32, 32, [44, 84, 50]);
  for (let i = 0; i < 90; i++) {
    const cx = Math.floor(rng() * 32);
    const cy = Math.floor(rng() * 32);
    const c = pick(rng, [
      [66, 118, 62],
      [86, 142, 70],
      [110, 162, 84],
      [56, 100, 58],
    ] as Rgb[]);
    p.set(cx, cy, c);
    p.set(cx + 1, cy, shade(c, 0.9));
    p.set(cx, cy + 1, shade(c, 0.8));
  }
  for (let i = 0; i < 6; i++) {
    p.set(
      Math.floor(rng() * 32),
      Math.floor(rng() * 32),
      pick(rng, [
        [244, 170, 196],
        [250, 226, 120],
        [250, 250, 240],
      ] as Rgb[]),
    );
  }
  return p.toCanvas();
}

export function noise(seed: number, base: Rgb, amount: number): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(32, 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, jitter(rng, base, amount));
  return p.toCanvas();
}

/** Accent and cream stripes for awnings, umbrellas, and fabric. */
export function stripes(accent: Rgb): HTMLCanvasElement {
  const p = new Pixels(32, 32);
  const cream: Rgb = [238, 228, 208];
  const a: Rgb = shade(accent, 0.85);
  for (let x = 0; x < 32; x++) {
    const c = Math.floor(x / 4) % 2 === 0 ? a : cream;
    for (let y = 0; y < 32; y++) p.set(x, y, shade(c, y % 8 === 7 ? 0.9 : 1));
  }
  return p.toCanvas();
}

/** Paper lantern: warm paper with darker ribs. */
export function lanternPaper(color: Rgb): HTMLCanvasElement {
  const p = new Pixels(8, 8);
  for (let y = 0; y < 8; y++) {
    const rib = y === 0 || y === 7 ? 0.35 : y % 2 === 0 ? 0.8 : 1;
    p.fill(0, y, 8, 1, shade(color, rib));
  }
  return p.toCanvas();
}

/** Soft radial falloff, white in the middle and black at the edge. */
export function radialGlow(size = 32): HTMLCanvasElement {
  const p = new Pixels(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / c;
      const v = Math.max(0, 1 - d);
      p.set(x, y, grey(255 * v * v));
    }
  }
  return p.toCanvas();
}

// ---------------------------------------------------------------------------
// Atlases: one picture per box face, chosen by variant.

export const INTERIOR_VARIANTS = 8;
const INTERIOR_W = 16;
const INTERIOR_H = 12;

interface Cell {
  color: Rgb;
  /** 0 = no light, 1 = room light, 2 = lamp. */
  light: number;
}

function drawRoom(rng: Rng, w: number, h: number): Cell[][] {
  const wallTones: Rgb[] = [
    [232, 186, 140],
    [224, 200, 160],
    [196, 186, 150],
    [214, 164, 150],
    [180, 176, 190],
  ];
  const wall = pick(rng, wallTones);
  const frame: Rgb = rng() < 0.5 ? [70, 48, 40] : [214, 206, 192];
  const cells: Cell[][] = [];
  for (let y = 0; y < h; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < w; x++) row.push({ color: wall, light: 1 });
    cells.push(row);
  }
  const put = (x: number, y: number, color: Rgb, light = 1) => {
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1) cells[y]![x] = { color, light };
  };
  // Floor.
  for (let x = 1; x < w - 1; x++) {
    put(x, h - 2, shade(wall, 0.55));
    put(x, h - 3, shade(wall, 0.7));
  }
  const curtain: Rgb = pick(rng, [
    [196, 96, 96],
    [110, 140, 120],
    [220, 200, 150],
    [120, 110, 170],
  ] as Rgb[]);
  const furniture: Rgb[] = [];
  if (rng() < 0.8) {
    // Bookshelf with colored spines.
    const sx = 3 + Math.floor(rng() * 3);
    for (let x = sx; x < sx + 6; x++) {
      put(x, 5, [110, 74, 50]);
      if (rng() < 0.85) {
        const book = pick(rng, [
          [180, 70, 60],
          [70, 110, 160],
          [220, 180, 80],
          [90, 140, 90],
          [230, 220, 200],
        ] as Rgb[]);
        put(x, 4, book);
        if (rng() < 0.6) put(x, 3, book);
      }
    }
    furniture.push([110, 74, 50]);
  }
  if (rng() < 0.7) {
    // Table lamp: shade, bright bulb, stand.
    const lx = w - 6 + Math.floor(rng() * 2);
    put(lx - 1, 5, [250, 230, 180], 2);
    put(lx, 5, [250, 230, 180], 2);
    put(lx + 1, 5, [250, 230, 180], 2);
    put(lx, 6, [255, 244, 210], 2);
    put(lx, 7, [90, 70, 60]);
    for (let x = lx - 2; x <= lx + 2; x++) put(x, 8, [120, 84, 60]);
  } else {
    // Hanging lamp.
    const lx = 5 + Math.floor(rng() * 6);
    put(lx, 1, [60, 50, 50]);
    put(lx, 2, [60, 50, 50]);
    put(lx - 1, 3, [240, 200, 140], 2);
    put(lx, 3, [240, 200, 140], 2);
    put(lx + 1, 3, [240, 200, 140], 2);
    put(lx, 4, [255, 244, 210], 2);
  }
  if (rng() < 0.6) {
    // Potted plant.
    const px = 3 + Math.floor(rng() * 2);
    put(px, h - 4, [170, 90, 60]);
    put(px + 1, h - 4, [170, 90, 60]);
    for (const [dx, dy] of [
      [0, -1],
      [1, -1],
      [-1, -2],
      [0, -2],
      [1, -2],
      [2, -2],
      [0, -3],
      [1, -3],
    ] as const) {
      put(px + dx, h - 4 + dy, rng() < 0.5 ? [70, 130, 70] : [96, 156, 84]);
    }
  }
  if (rng() < 0.4) {
    // Framed picture.
    const fx = 6 + Math.floor(rng() * 3);
    for (let y = 2; y <= 3; y++)
      for (let x = fx; x < fx + 3; x++) put(x, y, rng() < 0.5 ? [120, 160, 190] : [230, 200, 120]);
  }
  if (rng() < 0.5) {
    // Sofa or bed.
    const color = pick(rng, [
      [150, 90, 80],
      [90, 110, 150],
      [200, 180, 150],
    ] as Rgb[]);
    const bx = 5 + Math.floor(rng() * 2);
    for (let x = bx; x < bx + 5; x++) {
      put(x, h - 4, color);
      put(x, h - 5, shade(color, 1.1));
    }
  }
  // Curtains on one or both sides, with folds.
  const sides = rng() < 0.5 ? [1, w - 3] : rng() < 0.5 ? [1] : [w - 3];
  for (const cx of sides) {
    for (let y = 1; y < h - 1; y++) {
      put(cx, y, shade(curtain, 0.85));
      put(cx + 1, y, y % 3 === 0 ? shade(curtain, 0.75) : curtain);
    }
  }
  // Mullion on some windows.
  if (rng() < 0.4) {
    const mx = Math.floor(w / 2);
    for (let y = 1; y < h - 1; y++) put(mx, y, frame, 0);
    for (let x = 1; x < w - 1; x++) put(x, Math.floor(h / 2) - 1, frame, 0);
  }
  // Frame, with a darker inner edge at the top and left to fake the recess.
  for (let x = 0; x < w; x++) {
    cells[0]![x] = { color: frame, light: 0 };
    cells[h - 1]![x] = { color: shade(frame, 1.15), light: 0 };
  }
  for (let y = 0; y < h; y++) {
    cells[y]![0] = { color: frame, light: 0 };
    cells[y]![w - 1] = { color: shade(frame, 0.9), light: 0 };
  }
  for (let x = 1; x < w - 1; x++) {
    const c = cells[1]![x]!;
    cells[1]![x] = { color: shade(c.color, 0.55), light: c.light * 0.5 };
  }
  for (let y = 1; y < h - 1; y++) {
    const c = cells[y]![1]!;
    cells[y]![1] = { color: shade(c.color, 0.7), light: c.light * 0.7 };
  }
  return cells;
}

export interface AtlasCanvases {
  diffuse: HTMLCanvasElement;
  emissive: HTMLCanvasElement;
  variants: number;
}

/**
 * Two canvases from the same rooms: `diffuse` is the room seen through dark
 * glass by day, `emissive` is the room's own light at night.
 */
function roomAtlas(seed: number, variants: number, w: number, h: number, draw: (rng: Rng) => Cell[][]): AtlasCanvases {
  const rng = mulberry32(seed);
  const diffuse = new Pixels(w * variants, h);
  const emissive = new Pixels(w * variants, h);
  const glass: Rgb = [58, 70, 86];
  for (let v = 0; v < variants; v++) {
    const cells = draw(rng);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cell = cells[y]![x]!;
        const ox = v * w + x;
        if (cell.light === 0) {
          diffuse.set(ox, y, cell.color);
          emissive.set(ox, y, [0, 0, 0]);
          continue;
        }
        // Glass reflection: a soft diagonal sheen, with the room still visible.
        const streak = (x + y) % 13 === 0 ? 1.12 : 1;
        diffuse.set(ox, y, shade(mix(shade(cell.color, 0.74), glass, 0.2), streak));
        const warm = mix(cell.color, [255, 206, 142], 0.38);
        emissive.set(ox, y, cell.light >= 2 ? [255, 242, 208] : shade(warm, 0.76));
      }
    }
  }
  return { diffuse: diffuse.toCanvas(), emissive: emissive.toCanvas(), variants };
}

export function windowInteriors(seed = 11): AtlasCanvases {
  return roomAtlas(seed, INTERIOR_VARIANTS, INTERIOR_W, INTERIOR_H, (rng) => drawRoom(rng, INTERIOR_W, INTERIOR_H));
}

export const SHOP_VARIANTS = 4;

function drawShop(rng: Rng, kind: number, w: number, h: number): Cell[][] {
  const walls: Rgb[] = [
    [236, 206, 160],
    [210, 196, 170],
    [200, 220, 200],
    [230, 190, 170],
  ];
  const wall = walls[kind % walls.length]!;
  const cells: Cell[][] = [];
  for (let y = 0; y < h; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < w; x++) row.push({ color: wall, light: 1 });
    cells.push(row);
  }
  const put = (x: number, y: number, color: Rgb, light = 1) => {
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1) cells[y]![x] = { color, light };
  };
  const goods: Rgb[][] = [
    [
      [200, 140, 70],
      [220, 170, 100],
      [170, 110, 60],
    ], // bakery
    [
      [180, 70, 60],
      [70, 110, 160],
      [220, 180, 80],
      [90, 140, 90],
    ], // books
    [
      [70, 130, 70],
      [96, 156, 84],
      [240, 170, 190],
    ], // plants
    [
      [230, 230, 220],
      [200, 80, 60],
      [240, 200, 120],
    ], // noodle bar
  ];
  const palette = goods[kind % goods.length]!;
  // Back wall shelving, three courses of goods with visible depth.
  for (const sy of [3, 6, 9]) {
    for (let x = 2; x < w - 2; x++) {
      put(x, sy + 1, [104, 70, 48]);
      if (rng() < 0.86) put(x, sy, pick(rng, palette));
      if (rng() < 0.5) put(x, sy - 1, pick(rng, palette));
    }
    // Shelf uprights read as depth.
    for (const ux of [2, Math.floor(w / 2) - 1, w - 3]) put(ux, sy + 1, [78, 52, 38]);
  }
  // Floor behind the counter, darker to give interior depth.
  for (let x = 1; x < w - 1; x++) {
    put(x, h - 4, [96, 74, 58]);
    put(x, h - 5, [118, 92, 70]);
  }
  // Counter with a lighter top, register, and a gap so the shop reads open.
  for (let x = 3; x < w - 4; x++) {
    put(x, h - 6, [156, 108, 72]);
    put(x, h - 5, [126, 86, 58]);
    put(x, h - 4, [104, 70, 48]);
  }
  for (let x = w - 10; x < w - 7; x++) for (let y = h - 8; y < h - 6; y++) put(x, y, [92, 104, 110]);
  // Stools in front of the counter.
  for (const sx of [6, 12, 18, 24]) {
    put(sx, h - 3, [120, 84, 58]);
    put(sx, h - 2, [88, 60, 42]);
  }
  // Door opening on one side, bright with warm spill.
  const doorX = rng() < 0.5 ? 2 : w - 5;
  for (let y = 2; y < h - 1; y++) {
    put(doorX, y, [122, 96, 78], 0);
    put(doorX + 1, y, [255, 226, 178], 2);
    put(doorX + 2, y, [242, 206, 158], 1);
  }
  // Hanging pendant lamps over the counter.
  for (const lx of [6, Math.floor(w / 2), w - 7]) {
    put(lx, 1, [54, 46, 44]);
    for (let x = lx - 1; x <= lx + 1; x++) put(x, 2, [255, 232, 168], 2);
  }
  for (let x = 0; x < w; x++) {
    cells[0]![x] = { color: shade(wall, 0.55), light: 0 };
    cells[h - 1]![x] = { color: [80, 70, 64], light: 0 };
  }
  for (let y = 0; y < h; y++) {
    cells[y]![0] = { color: [60, 50, 48], light: 0 };
    cells[y]![w - 1] = { color: [60, 50, 48], light: 0 };
  }
  return cells;
}

export function shopfronts(seed = 12): AtlasCanvases {
  let kind = 0;
  return roomAtlas(seed, SHOP_VARIANTS, 32, 16, (rng) => drawShop(rng, kind++, 32, 16));
}

// ---------------------------------------------------------------------------
// Title signs.

export interface SignCanvases {
  diffuse: HTMLCanvasElement;
  emissive: HTMLCanvasElement;
  text: string;
}

/**
 * A title sign `widthUnits` × `heightUnits` in world units. The font pixel
 * size is chosen so the 5-pixel glyphs fit the sign height with one pixel of
 * margin, and the title is truncated to fit the width.
 */
export function signCanvases(title: string, widthUnits: number, heightUnits: number): SignCanvases {
  const h = GLYPH_HEIGHT + 2;
  const w = Math.max(GLYPH_ADVANCE + 2, Math.round((widthUnits / heightUnits) * h));
  const maxChars = Math.floor((w - 2 + 1) / GLYPH_ADVANCE);
  const text = truncateSignText(title, maxChars);
  const diffuse = new Pixels(w, h);
  const emissive = new Pixels(w, h);
  diffuse.fill(0, 0, w, h, [28, 26, 40]);
  emissive.fill(0, 0, w, h, [0, 0, 0]);
  const x0 = Math.floor((w - textWidth(text)) / 2);
  forEachTextPixel(text, (x, y) => {
    diffuse.set(x0 + x, 1 + y, [230, 230, 230]);
    emissive.set(x0 + x, 1 + y, [255, 255, 255]);
  });
  return { diffuse: diffuse.toCanvas(), emissive: emissive.toCanvas(), text };
}

// ---------------------------------------------------------------------------

export interface TextureOptions {
  /** Repeat (tiling surfaces) or clamp (atlases and decals). */
  repeat?: boolean;
  /** Linear magnification, for soft decals; pixel textures use nearest. */
  smooth?: boolean;
}

/** Uploads a canvas as an sRGB texture with nearest magnification and mipmaps. */
export function canvasTexture(
  device: GraphicsDevice,
  canvas: HTMLCanvasElement,
  name: string,
  options: TextureOptions = {},
): Texture {
  const address = options.repeat === false ? ADDRESS_CLAMP_TO_EDGE : ADDRESS_REPEAT;
  return new Texture(device, {
    name,
    width: canvas.width,
    height: canvas.height,
    format: PIXELFORMAT_RGBA8,
    srgb: true,
    mipmaps: true,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: options.smooth ? FILTER_LINEAR : FILTER_NEAREST,
    addressU: address,
    addressV: address,
    levels: [canvas],
  });
}
