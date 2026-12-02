/**
 * Pixel-art textures drawn in code onto canvas. No image files, no generated
 * art. Every texture is seeded, so the city looks the same on every load.
 *
 * Texel density: 16 texels per world unit (`TEXELS_PER_UNIT`). Tiling
 * textures are 64 texels wide and cover 4 world units, or 32 texels wide and
 * cover 2 world units. Atlas textures (window interiors, shopfronts, signs)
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

// ---------------------------------------------------------------------------
// Tiling surface textures. Greyscale ones are tinted by the material color.

export function plaster(seed = 1): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const n = 226 + (rng() - 0.5) * 14;
      p.set(x, y, grey(n));
    }
  }
  // Soft blotches and a few hairline cracks.
  for (let i = 0; i < 14; i++) {
    const cx = Math.floor(rng() * 64);
    const cy = Math.floor(rng() * 64);
    const r = 2 + Math.floor(rng() * 4);
    const f = rng() < 0.5 ? 0.95 : 1.03;
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r && rng() < 0.8) {
          const px = (cx + x + 64) % 64;
          const py = (cy + y + 64) % 64;
          p.set(px, py, shade(p.get(px, py), f));
        }
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    let x = Math.floor(rng() * 64);
    let y = Math.floor(rng() * 64);
    for (let s = 0; s < 6; s++) {
      p.set(x, y, grey(186));
      x += rng() < 0.5 ? 1 : 0;
      y += 1;
    }
  }
  return p.toCanvas();
}

export function brick(seed = 2): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(64, 64);
  p.fill(0, 0, 64, 64, grey(232));
  for (let row = 0; row < 16; row++) {
    const offset = row % 2 === 0 ? 0 : 4;
    for (let col = -1; col < 9; col++) {
      const tone = 168 + (rng() - 0.5) * 40 - (rng() < 0.1 ? 30 : 0);
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 7; x++) {
          const px = col * 8 + offset + x;
          if (px < 0 || px >= 64) continue;
          const edge = y === 0 ? 1.08 : y === 2 ? 0.9 : 1;
          p.set(px, row * 4 + y, grey(tone * edge + (rng() - 0.5) * 8));
        }
      }
    }
  }
  return p.toCanvas();
}

export function roofTiles(seed = 3): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(32, 32);
  const base: Rgb = [150, 92, 78];
  for (let row = 0; row < 8; row++) {
    const offset = row % 2 === 0 ? 0 : 2;
    for (let col = -1; col < 9; col++) {
      const c = jitter(rng, base, 0.22);
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const px = (col * 4 + offset + x + 32) % 32;
          const f = y === 0 ? 1.18 : y === 3 ? 0.62 : x === 3 ? 0.82 : 1;
          p.set(px, row * 4 + y, shade(c, f));
        }
      }
    }
  }
  return p.toCanvas();
}

/** Square paving stones for sidewalks and plazas. */
export function paving(seed = 4): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(64, 64);
  p.fill(0, 0, 64, 64, [92, 88, 92]);
  for (let ty = 0; ty < 8; ty++) {
    for (let tx = 0; tx < 8; tx++) {
      const c = jitter(rng, [178, 170, 164], 0.14);
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const f = y === 0 || x === 0 ? 1.06 : y === 6 || x === 6 ? 0.9 : 1;
          p.set(tx * 8 + x, ty * 8 + y, jitter(rng, shade(c, f), 0.05));
        }
      }
    }
  }
  return p.toCanvas();
}

/** Staggered cobbles for the central lane. */
export function cobbles(seed = 5): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(64, 64);
  p.fill(0, 0, 64, 64, [70, 64, 66]);
  for (let row = 0; row < 16; row++) {
    const offset = row % 2 === 0 ? 0 : 3;
    for (let col = -1; col < 12; col++) {
      const c = jitter(rng, [150, 138, 128], 0.24);
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 5; x++) {
          const px = (col * 6 + offset + x + 64) % 64;
          const corner = (x === 0 || x === 4) && (y === 0 || y === 2);
          if (corner) continue;
          p.set(px, row * 4 + y, shade(c, y === 0 ? 1.1 : y === 2 ? 0.85 : 1));
        }
      }
    }
  }
  return p.toCanvas();
}

export function asphalt(seed = 6): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const v = 70 + (rng() - 0.5) * 16 + (rng() < 0.03 ? 18 : 0);
      p.set(x, y, [v * 0.95, v * 0.95, v * 1.05]);
    }
  }
  for (let i = 0; i < 4; i++) {
    let x = Math.floor(rng() * 64);
    let y = Math.floor(rng() * 64);
    for (let s = 0; s < 9; s++) {
      p.set(x, y, grey(48));
      x = (x + (rng() < 0.6 ? 1 : 0)) % 64;
      y = (y + (rng() < 0.6 ? 1 : 0)) % 64;
    }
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

/** Vertical planks. */
export function wood(seed = 8, base: Rgb = [140, 98, 66]): HTMLCanvasElement {
  const rng = mulberry32(seed);
  const p = new Pixels(32, 32);
  for (let plank = 0; plank < 8; plank++) {
    const c = jitter(rng, base, 0.2);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 4; x++) {
        const grain = rng() < 0.12 ? 0.86 : 1;
        p.set(plank * 4 + x, y, shade(c, x === 3 ? 0.68 : grain));
      }
    }
    const joint = Math.floor(rng() * 32);
    for (let x = 0; x < 4; x++) p.set(plank * 4 + x, joint, shade(c, 0.6));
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
        // Glass reflection: two thin diagonal streaks.
        const streak = (x + y) % 11 === 0 || (x + y) % 11 === 1 ? 1.5 : 1;
        diffuse.set(ox, y, shade(mix(shade(cell.color, 0.32), glass, 0.55), streak));
        const warm = mix(cell.color, [255, 196, 120], 0.25);
        emissive.set(ox, y, cell.light >= 2 ? [255, 236, 190] : shade(warm, 0.55 * cell.light + 0.1));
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
  for (const sy of [3, 6]) {
    for (let x = 2; x < w - 2; x++) {
      put(x, sy, [110, 74, 50]);
      if (rng() < 0.8) put(x, sy - 1, pick(rng, palette));
      if (rng() < 0.4) put(x, sy - 2, pick(rng, palette));
    }
  }
  // Counter.
  for (let x = 4; x < w - 6; x++) {
    put(x, h - 3, [140, 96, 64]);
    put(x, h - 2, [110, 74, 50]);
  }
  // Hanging lamps.
  for (const lx of [6, Math.floor(w / 2), w - 7]) {
    put(lx, 1, [60, 50, 50]);
    put(lx - 1, 2, [250, 220, 150], 2);
    put(lx, 2, [250, 220, 150], 2);
    put(lx + 1, 2, [250, 220, 150], 2);
  }
  for (let x = 0; x < w; x++) {
    cells[0]![x] = { color: [60, 50, 48], light: 0 };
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
  return roomAtlas(seed, SHOP_VARIANTS, 32, 12, (rng) => drawShop(rng, kind++, 32, 12));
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
