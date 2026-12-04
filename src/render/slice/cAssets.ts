/**
 * Approach C asset layer: smooth procedural textures, one coherent material
 * family, and a small merged-mesh builder for the café-frontage slice.
 *
 * Everything here is generated at load time. No downloaded mesh or image is
 * used, so the approach is reproducible and needs no attribution file. The
 * geometry is deliberately non-voxel: chamfered extrusions, tapered tubes,
 * ellipsoids, tori, a sagging cloth grid, and sloped roof profiles.
 */
import {
  BLEND_NORMAL,
  CULLFACE_NONE,
  Color,
  Entity,
  Mesh,
  MeshInstance,
  StandardMaterial,
  Vec2,
} from 'playcanvas';
import type { Texture } from 'playcanvas';
import { mulberry32 } from '../../core/prng';
import { canvasTexture } from '../pixelTextures';
import type { Stage } from '../stage';

export type SliceLight = 'neutral' | 'warm';

export type MaterialKey =
  | 'plaster'
  | 'stone'
  | 'paving'
  | 'asphalt'
  | 'tactile'
  | 'paintedWood'
  | 'timber'
  | 'roof'
  | 'metal'
  | 'chairMetal'
  | 'cloth'
  | 'glass'
  | 'interior'
  | 'windowGlow'
  | 'bulb'
  | 'sign'
  | 'bark'
  | 'canopy'
  | 'canopyLight'
  | 'canopyDeep'
  | 'blossom'
  | 'flowerWhite'
  | 'soil'
  | 'water'
  | 'backdrop';

export type SliceMaterials = Record<MaterialKey, StandardMaterial>;

type Rgb = readonly [number, number, number];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const rgb = (c: Rgb, f = 1): string =>
  `rgb(${clamp255(c[0] * f)},${clamp255(c[1] * f)},${clamp255(c[2] * f)})`;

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

/** Soft, low-contrast grain: the base of every surface in the slice. */
function mottled(seed: number, base: Rgb, amount: number, size = 256): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const n1 = makeNoise(seed, 6);
  const n2 = makeNoise(seed + 37, 24);
  const rng = mulberry32(seed + 91);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const broad = (n1(nx, ny) + n2(nx, ny) * 0.55) / 1.55 - 0.5;
      const grain = (rng() - 0.5) * 0.012;
      const f = 1 + broad * amount + grain;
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

function pavingTexture(seed: number): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const n = makeNoise(seed, 10);
  const rng = mulberry32(seed + 5);
  const image = ctx.createImageData(size, size);
  const tones: number[] = [];
  const toneRng = mulberry32(seed + 12);
  for (let i = 0; i < 64; i++) tones.push(0.88 + toneRng() * 0.2);
  const cell = 128;
  const grout = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      const tone = tones[(cy * 4 + cx) % tones.length]!;
      const mx = x % cell;
      const my = y % cell;
      const seam = mx < grout || my < grout ? 0.5 : 1;
      const bevel = mx < grout + 3 || my < grout + 3 ? 0.93 : 1;
      const f = tone * seam * bevel + (n(x / size, y / size) - 0.5) * 0.09 + (rng() - 0.5) * 0.02;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(181 * f);
      image.data[i + 1] = clamp255(174 * f);
      image.data[i + 2] = clamp255(163 * f);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function stoneTexture(seed: number): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const n = makeNoise(seed, 14);
  const rng = mulberry32(seed + 3);
  const image = ctx.createImageData(size, size);
  const blockW = 110;
  const blockH = 58;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / blockH);
      const offset = (row % 2) * (blockW / 2);
      const column = Math.floor((x + offset) / blockW);
      const lx = (x + offset) % blockW;
      const ly = y % blockH;
      const tone = 0.9 + ((Math.sin(column * 12.9898 + row * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.16;
      const seam = lx < 4 || ly < 3 ? 0.62 : 1;
      const bevel = lx < 8 || ly < 6 ? 0.94 : 1;
      const f = tone * seam * bevel + (n(x / size, y / size) - 0.5) * 0.1 + (rng() - 0.5) * 0.02;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(158 * f);
      image.data[i + 1] = clamp255(150 * f);
      image.data[i + 2] = clamp255(138 * f);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function asphaltTexture(seed: number): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const n = makeNoise(seed, 18);
  const rng = mulberry32(seed + 8);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const speck = rng() < 0.045 ? 18 : rng() < 0.03 ? -10 : 0;
      const f = 0.86 + (n(x / size, y / size) - 0.5) * 0.18 + (rng() - 0.5) * 0.03;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(54 * f + speck);
      image.data[i + 1] = clamp255(56 * f + speck);
      image.data[i + 2] = clamp255(60 * f + speck);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function roofTexture(seed: number): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const n = makeNoise(seed, 10);
  const rng = mulberry32(seed + 4);
  ctx.fillStyle = 'rgb(57,63,71)';
  ctx.fillRect(0, 0, size, size);
  const tileW = 64;
  const rowH = 64;
  for (let row = 0; row < size / rowH; row++) {
    const offset = row % 2 === 0 ? 0 : tileW / 2;
    for (let col = -1; col <= size / tileW; col++) {
      const tone = 0.86 + rng() * 0.3;
      const x = col * tileW + offset;
      const y = row * rowH;
      ctx.fillStyle = rgb([66, 74, 84], tone);
      ctx.fillRect(x + 2, y + 2, tileW - 4, rowH - 4);
      ctx.strokeStyle = 'rgba(28,31,36,0.75)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1, y + 1, tileW - 2, rowH - 2);
      ctx.fillStyle = 'rgba(170,178,184,0.12)';
      ctx.fillRect(x + 4, y + 4, tileW - 8, 3);
      ctx.fillStyle = 'rgba(20,22,26,0.2)';
      ctx.fillRect(x + 4, y + rowH - 8, tileW - 8, 4);
    }
  }
  const image = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const f = 1 + (n(x / size, y / size) - 0.5) * 0.07 + (rng() - 0.5) * 0.02;
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(image.data[i]! * f);
      image.data[i + 1] = clamp255(image.data[i + 1]! * f);
      image.data[i + 2] = clamp255(image.data[i + 2]! * f);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function woodTexture(seed: number, base: Rgb, painted: boolean): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = rgb(base);
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < 130; i++) {
    const x = rng() * size;
    const w = 0.7 + rng() * 2.2;
    const f = 0.82 + rng() * 0.34;
    ctx.fillStyle = `rgba(${clamp255(base[0] * f)},${clamp255(base[1] * f)},${clamp255(base[2] * f)},${painted ? 0.16 : 0.24})`;
    ctx.fillRect(x, 0, w, size);
  }
  for (let i = 0; i < (painted ? 3 : 7); i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.strokeStyle = `rgba(${clamp255(base[0] * 0.6)},${clamp255(base[1] * 0.6)},${clamp255(base[2] * 0.6)},0.35)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rng() * 7, 1.2 + rng() * 2.5, rng() * Math.PI, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 12; i++) ctx.fillRect(0, rng() * size, size, 0.7);
  return canvas;
}

function clothTexture(seed: number): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const n = makeNoise(seed, 8);
  ctx.fillStyle = 'rgb(126,45,42)';
  ctx.fillRect(0, 0, size, size);
  const image = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = (x % 3 === 0 ? 1.035 : x % 3 === 1 ? 0.975 : 1) * (y % 3 === 0 ? 1.03 : 1);
      const f = weave * (0.95 + (n(x / size, y / size) - 0.5) * 0.1);
      const i = (y * size + x) * 4;
      image.data[i] = clamp255(126 * f);
      image.data[i + 1] = clamp255(45 * f);
      image.data[i + 2] = clamp255(42 * f);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function barkTexture(seed: number): HTMLCanvasElement {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(72,54,42)';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < 58; i++) {
    const x = rng() * size;
    const w = 1 + rng() * 3;
    const f = 0.55 + rng() * 0.8;
    ctx.fillStyle = `rgba(${clamp255(72 * f)},${clamp255(54 * f)},${clamp255(42 * f)},0.65)`;
    ctx.fillRect(x, 0, w, size);
  }
  for (let i = 0; i < 18; i++) {
    ctx.strokeStyle = 'rgba(28,20,16,0.45)';
    ctx.lineWidth = 1;
    const x = rng() * size;
    const y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4 + rng() * 8, y + 2 + rng() * 8);
    ctx.stroke();
  }
  return canvas;
}

function leafTexture(seed: number): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(36,58,29)';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(seed);
  for (let i = 0; i < 1100; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1.4 + rng() * 4.2;
    const f = 0.55 + rng() * 0.9;
    const g = rng();
    const c: Rgb = g < 0.5 ? [54, 84, 38] : g < 0.8 ? [78, 106, 45] : [110, 130, 57];
    ctx.fillStyle = `rgba(${clamp255(c[0] * f)},${clamp255(c[1] * f)},${clamp255(c[2] * f)},0.85)`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.6 + rng() * 0.9), r * 0.55, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(${150 + Math.floor(rng() * 60)},${160 + Math.floor(rng() * 50)},90,0.35)`;
    ctx.beginPath();
    ctx.ellipse(rng() * size, rng() * size, 1 + rng() * 2, 0.7 + rng() * 1.2, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

function interiorTexture(): HTMLCanvasElement {
  const width = 512;
  const height = 256;
  const [canvas, ctx] = makeCanvas(width, height);
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, 'rgb(48,34,28)');
  bg.addColorStop(0.3, 'rgb(138,82,45)');
  bg.addColorStop(0.62, 'rgb(198,126,64)');
  bg.addColorStop(1, 'rgb(92,52,34)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Shelves and bottle silhouettes: enough structure to read as a café back wall.
  for (let shelf = 0; shelf < 3; shelf++) {
    const y = 92 + shelf * 43;
    ctx.fillStyle = 'rgba(54,32,22,0.85)';
    ctx.fillRect(30, y, width - 60, 5);
    for (let i = 0; i < 18; i++) {
      const x = 42 + i * 24 + ((i * 7) % 5);
      const h = 12 + ((i * 13) % 17);
      ctx.fillStyle = `rgba(${160 + ((i * 29) % 70)},${70 + ((i * 17) % 60)},${38 + ((i * 11) % 35)},0.9)`;
      ctx.fillRect(x, y - h, 6, h);
    }
  }

  // Hanging lamps.
  for (const x of [94, 256, 418]) {
    ctx.strokeStyle = 'rgba(32,22,18,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 28);
    ctx.stroke();
    const glow = ctx.createRadialGradient(x, 34, 2, x, 34, 54);
    glow.addColorStop(0, 'rgba(255,232,174,0.95)');
    glow.addColorStop(0.3, 'rgba(255,178,92,0.55)');
    glow.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 60, 0, 120, 110);
    ctx.fillStyle = 'rgb(255,223,158)';
    ctx.beginPath();
    ctx.arc(x, 34, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Counter and a coffee machine silhouette.
  ctx.fillStyle = 'rgba(44,28,22,0.92)';
  ctx.fillRect(0, 205, width, 51);
  ctx.fillStyle = 'rgba(104,68,45,0.95)';
  ctx.fillRect(58, 168, 148, 40);
  ctx.fillStyle = 'rgba(38,38,38,0.95)';
  ctx.fillRect(78, 148, 58, 22);
  const vignette = ctx.createRadialGradient(width / 2, height / 2, 60, width / 2, height / 2, width * 0.66);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(20,10,6,0.5)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

function windowGlowTexture(): HTMLCanvasElement {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, 'rgb(255,206,132)');
  bg.addColorStop(0.55, 'rgb(255,176,99)');
  bg.addColorStop(1, 'rgb(190,108,58)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  // Curtain folds and a soft lamp bloom.
  ctx.fillStyle = 'rgba(255,230,178,0.55)';
  ctx.beginPath();
  ctx.arc(size * 0.62, size * 0.28, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,190,110,0.25)';
  ctx.beginPath();
  ctx.arc(size * 0.62, size * 0.28, 68, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 6; i++) {
    const x = 12 + i * 12;
    ctx.fillStyle = 'rgba(116,64,38,0.22)';
    ctx.fillRect(x, 0, 7, size);
  }
  ctx.fillStyle = 'rgba(72,42,28,0.35)';
  ctx.fillRect(0, size - 24, size, 24);
  return canvas;
}

interface SignCanvases {
  diffuse: HTMLCanvasElement;
  emissive: HTMLCanvasElement;
}

function signCanvases(): SignCanvases {
  const width = 1024;
  const height = 128;
  const [diffuse, dctx] = makeCanvas(width, height);
  const [emissive, ectx] = makeCanvas(width, height);
  dctx.fillStyle = 'rgb(91,30,30)';
  dctx.fillRect(0, 0, width, height);
  const sheen = dctx.createLinearGradient(0, 0, 0, height);
  sheen.addColorStop(0, 'rgba(255,210,170,0.12)');
  sheen.addColorStop(1, 'rgba(20,8,8,0.22)');
  dctx.fillStyle = sheen;
  dctx.fillRect(0, 0, width, height);
  dctx.strokeStyle = 'rgba(236,205,153,0.7)';
  dctx.lineWidth = 4;
  dctx.strokeRect(14, 14, width - 28, height - 28);
  dctx.fillStyle = 'rgb(244,224,184)';
  dctx.font = '700 84px Georgia, "Times New Roman", serif';
  dctx.textAlign = 'center';
  dctx.textBaseline = 'middle';
  dctx.fillText('Nocity Café', 512, 60);
  dctx.font = '16px Georgia, serif';
  dctx.fillStyle = 'rgba(244,224,184,0.72)';
  dctx.fillText('COFFEE  ·  BREAD  ·  GOOD MORNING', 512, 106);
  ectx.fillStyle = 'rgb(0,0,0)';
  ectx.fillRect(0, 0, width, height);
  ectx.fillStyle = 'rgb(255,236,194)';
  ectx.font = '700 84px Georgia, "Times New Roman", serif';
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.fillText('Nocity Café', 512, 60);
  return { diffuse, emissive };
}

function backdropTexture(light: SliceLight): HTMLCanvasElement {
  const width = 1024;
  const height = 512;
  const [canvas, ctx] = makeCanvas(width, height);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  if (light === 'warm') {
    sky.addColorStop(0, 'rgb(250,186,132)');
    sky.addColorStop(0.18, 'rgb(236,154,124)');
    sky.addColorStop(0.4, 'rgb(184,112,124)');
    sky.addColorStop(0.62, 'rgb(112,82,118)');
    sky.addColorStop(1, 'rgb(38,44,92)');
  } else {
    sky.addColorStop(0, 'rgb(234,226,206)');
    sky.addColorStop(0.2, 'rgb(196,208,212)');
    sky.addColorStop(0.42, 'rgb(146,174,202)');
    sky.addColorStop(0.68, 'rgb(102,142,190)');
    sky.addColorStop(1, 'rgb(82,124,176)');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Broad, soft dusk bands, not a flat two-colour fill.
  const rng = mulberry32(light === 'warm' ? 401 : 402);
  for (let i = 0; i < 7; i++) {
    const y = height * (0.22 + rng() * 0.5);
    const x = rng() * width;
    const rx = 160 + rng() * 340;
    const ry = 12 + rng() * 34;
    const cloud = ctx.createRadialGradient(x, y, 2, x, y, rx);
    const colour = light === 'warm' ? (i % 2 === 0 ? '244,196,168' : '92,86,135') : '255,253,244';
    cloud.addColorStop(0, `rgba(${colour},${0.1 + rng() * 0.12})`);
    cloud.addColorStop(1, `rgba(${colour},0)`);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.translate(-x, -y);
    ctx.fillStyle = cloud;
    ctx.fillRect(x - rx, y - rx, rx * 2, rx * 2);
    ctx.restore();
  }
  // A warm horizon haze so the café sits against light, not a wall.
  const horizon = ctx.createLinearGradient(0, height * 0.7, 0, height);
  horizon.addColorStop(0, 'rgba(255,220,170,0)');
  horizon.addColorStop(1, light === 'warm' ? 'rgba(255,208,150,0.3)' : 'rgba(247,228,200,0.24)');
  ctx.fillStyle = horizon;
  ctx.fillRect(0, height * 0.7, width, height * 0.3);
  return canvas;
}

function tactileTexture(seed: number): HTMLCanvasElement {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const rng = mulberry32(seed);
  ctx.fillStyle = 'rgb(171,132,58)';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x = 16 + col * 32;
      const y = 16 + row * 32;
      ctx.fillStyle = 'rgba(214,176,94,0.8)';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(92,67,28,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(70,52,24,${0.03 + rng() * 0.05})`;
    ctx.fillRect(rng() * size, rng() * size, 2, 2);
  }
  return canvas;
}

/** One shared material family, tuned for the two slice light states. */
export function createSliceMaterials(stage: Stage, light: SliceLight): SliceMaterials {
  const device = stage.device;
  const tex = (canvas: HTMLCanvasElement, name: string, repeat = true): Texture =>
    canvasTexture(device, canvas, name, { repeat, smooth: true });
  const signImages = signCanvases();

  const textures = {
    plaster: tex(mottled(11, [228, 214, 190], 0.075), 'c-plaster'),
    stone: tex(stoneTexture(12), 'c-stone'),
    paving: tex(pavingTexture(13), 'c-paving'),
    asphalt: tex(asphaltTexture(14), 'c-asphalt'),
    tactile: tex(tactileTexture(15), 'c-tactile'),
    paintedWood: tex(woodTexture(16, [43, 67, 64], true), 'c-painted-wood'),
    timber: tex(woodTexture(17, [128, 87, 55], false), 'c-timber'),
    roof: tex(roofTexture(18), 'c-roof'),
    metal: tex(mottled(19, [76, 78, 78], 0.11), 'c-metal'),
    cloth: tex(clothTexture(20), 'c-cloth'),
    bark: tex(barkTexture(21), 'c-bark'),
    leaf: tex(leafTexture(22), 'c-leaf'),
    interior: tex(interiorTexture(), 'c-interior', false),
    windowGlow: tex(windowGlowTexture(), 'c-window-glow', false),
    tactileRough: tex(mottled(23, [150, 136, 118], 0.09), 'c-stone-worn'),
    sign: tex(signImages.diffuse, 'c-sign', false),
    signGlow: tex(signImages.emissive, 'c-sign-glow', false),
    backdrop: tex(backdropTexture(light), 'c-backdrop', false),
  };

  const color = (c: Rgb, f = 1): Color => new Color(c[0] * f, c[1] * f, c[2] * f);

  const tiled = (m: StandardMaterial, tile: number, emissive = false): StandardMaterial => {
    m.diffuseMapTiling = new Vec2(1 / tile, 1 / tile);
    if (emissive) m.emissiveMapTiling = new Vec2(1 / tile, 1 / tile);
    return m;
  };

  const gloss = (m: StandardMaterial, glossValue: number, metalness = 0): StandardMaterial => {
    m.useMetalness = true;
    m.metalness = metalness;
    m.gloss = glossValue;
    return m;
  };

  const diffuse = (map: Texture, tile: number, tint: Rgb = [1, 1, 1]): StandardMaterial => {
    const m = new StandardMaterial();
    m.diffuse = color(tint);
    m.diffuseMap = map;
    tiled(m, tile);
    m.update();
    return m;
  };

  const plaster = gloss(diffuse(textures.plaster, 2.7), 0.08);
  const stone = gloss(diffuse(textures.stone, 3.2, [1, 0.97, 0.92]), 0.14);
  const paving = gloss(diffuse(textures.paving, 4.2, [1, 0.98, 0.94]), 0.2);
  const asphalt = gloss(diffuse(textures.asphalt, 5.5, [0.9, 0.92, 0.96]), 0.32);
  const tactile = gloss(diffuse(textures.tactile, 1.1, [1, 0.91, 0.68]), 0.16);
  const paintedWood = gloss(diffuse(textures.paintedWood, 1.2, [0.93, 1, 0.98]), 0.28);
  const timber = gloss(diffuse(textures.timber, 1.4), 0.22);
  const roof = gloss(diffuse(textures.roof, 1.8, [0.9, 0.96, 1.03]), 0.18);
  const metal = gloss(diffuse(textures.metal, 0.9, [0.55, 0.55, 0.54]), 0.5, 0.7);
  const chairMetal = new StandardMaterial();
  chairMetal.diffuse = color([0.16, 0.27, 0.24]);
  gloss(chairMetal, 0.42, 0.45);
  const cloth = new StandardMaterial();
  cloth.diffuse = color([0.98, 0.87, 0.82]);
  cloth.diffuseMap = textures.cloth;
  tiled(cloth, 0.75);
  cloth.cull = CULLFACE_NONE;
  cloth.twoSidedLighting = true;
  gloss(cloth, 0.08);
  const bark = gloss(diffuse(textures.bark, 0.85), 0.1);
  const canopy = gloss(diffuse(textures.leaf, 1.6, [0.9, 1.02, 0.86]), 0.08);
  const canopyLight = gloss(diffuse(textures.leaf, 1.6, [1.18, 1.12, 0.78]), 0.1);
  const canopyDeep = gloss(diffuse(textures.leaf, 1.6, [0.68, 0.82, 0.66]), 0.06);
  const soil = gloss(diffuse(textures.tactileRough, 0.8, [0.42, 0.29, 0.2]), 0.04);
  const blossom = new StandardMaterial();
  blossom.diffuse = color([0.86, 0.44, 0.55]);
  gloss(blossom, 0.2);
  const flowerWhite = new StandardMaterial();
  flowerWhite.diffuse = color([0.95, 0.89, 0.75]);
  gloss(flowerWhite, 0.16);
  const water = new StandardMaterial();
  water.diffuse = color([0.12, 0.3, 0.34]);
  water.emissive = color([0.08, 0.22, 0.24]);
  water.emissiveIntensity = 0.35;
  gloss(water, 0.94, 0.12);
  water.update();

  const glass = new StandardMaterial();
  glass.diffuse = color([0.32, 0.43, 0.44]);
  glass.emissive = color([0.7, 0.47, 0.24]);
  glass.emissiveIntensity = 0.08;
  glass.opacity = 0.26;
  glass.blendType = BLEND_NORMAL;
  glass.depthWrite = false;
  glass.cull = CULLFACE_NONE;
  glass.twoSidedLighting = true;
  gloss(glass, 0.92, 0.1);
  glass.update();

  const interior = new StandardMaterial();
  interior.useLighting = false;
  interior.diffuse = color([0, 0, 0]);
  interior.emissive = color([1, 1, 1]);
  interior.emissiveMap = textures.interior;
  interior.emissiveIntensity = light === 'warm' ? 1.55 : 1.02;
  interior.useFog = true;
  interior.update();

  const windowGlow = new StandardMaterial();
  windowGlow.useLighting = false;
  windowGlow.diffuse = color([0, 0, 0]);
  windowGlow.emissive = color([1, 1, 1]);
  windowGlow.emissiveMap = textures.windowGlow;
  windowGlow.emissiveIntensity = light === 'warm' ? 1.25 : 0.74;
  windowGlow.update();

  const bulb = new StandardMaterial();
  bulb.useLighting = false;
  bulb.diffuse = color([0, 0, 0]);
  bulb.emissive = color([1, 0.77, 0.48]);
  bulb.emissiveIntensity = light === 'warm' ? 5.5 : 1.7;
  bulb.update();

  const sign = new StandardMaterial();
  sign.diffuse = color([0.8, 0.62, 0.48]);
  sign.diffuseMap = textures.sign;
  sign.emissive = color([1, 0.93, 0.8]);
  sign.emissiveMap = textures.signGlow;
  sign.emissiveIntensity = light === 'warm' ? 0.9 : 0.35;
  gloss(sign, 0.4);
  sign.update();

  const backdrop = new StandardMaterial();
  backdrop.useLighting = false;
  backdrop.diffuse = color([0, 0, 0]);
  backdrop.emissive = color([1, 1, 1]);
  backdrop.emissiveMap = textures.backdrop;
  backdrop.emissiveIntensity = 1;
  backdrop.useFog = false;
  backdrop.cull = CULLFACE_NONE;
  backdrop.depthWrite = true;
  backdrop.update();

  const all: SliceMaterials = {
    plaster,
    stone,
    paving,
    asphalt,
    tactile,
    paintedWood,
    timber,
    roof,
    metal,
    chairMetal,
    cloth,
    glass,
    interior,
    windowGlow,
    bulb,
    sign,
    bark,
    canopy,
    canopyLight,
    canopyDeep,
    blossom,
    flowerWhite,
    soil,
    water,
    backdrop,
  };
  for (const material of Object.values(all)) material.update();
  return all;
}

export type P3 = readonly [number, number, number];
export type UV = readonly [number, number];

interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export interface BuiltSlice {
  entity: Entity;
  drawCalls: number;
  triangles: number;
}

function add(a: P3, b: P3): P3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function sub(a: P3, b: P3): P3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function mul(a: P3, s: number): P3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a: P3, b: P3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: P3, b: P3): P3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: P3): P3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function planarUv(p: P3, normal: P3): UV {
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  if (ay >= ax && ay >= az) return [p[0], p[2]];
  if (ax >= az) return [p[2], p[1]];
  return [p[0], p[1]];
}

/**
 * Accumulates triangles per material and emits one mesh per material. The
 * whole scene therefore costs one draw call per material bucket, not per part.
 */
export class SliceBuilder {
  private readonly buckets = new Map<MaterialKey, Buffers>();

  private data(key: MaterialKey): Buffers {
    let b = this.buckets.get(key);
    if (!b) {
      b = { positions: [], normals: [], uvs: [], indices: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  private emit(
    key: MaterialKey,
    points: readonly [P3, P3, P3],
    normals: readonly [P3, P3, P3],
    uvs: readonly [UV, UV, UV],
    expected?: P3,
  ): void {
    let a = points[0];
    let b = points[1];
    let c = points[2];
    let na = normals[0];
    let nb = normals[1];
    let nc = normals[2];
    let ua = uvs[0];
    let ub = uvs[1];
    let uc = uvs[2];
    const face = cross(sub(b, a), sub(c, a));
    if (expected && dot(face, expected) < 0) {
      [b, c] = [c, b];
      [nb, nc] = [nc, nb];
      [ub, uc] = [uc, ub];
    }
    const target = this.data(key);
    const base = target.positions.length / 3;
    for (const [p, n, uv] of [
      [a, na, ua],
      [b, nb, ub],
      [c, nc, uc],
    ] as const) {
      target.positions.push(p[0], p[1], p[2]);
      target.normals.push(n[0], n[1], n[2]);
      target.uvs.push(uv[0], uv[1]);
    }
    target.indices.push(base, base + 1, base + 2);
  }

  flat(key: MaterialKey, a: P3, b: P3, c: P3, expected?: P3): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.emit(
      key,
      [a, b, c],
      [n, n, n],
      [planarUv(a, n), planarUv(b, n), planarUv(c, n)],
      expected,
    );
  }

  quad(key: MaterialKey, a: P3, b: P3, c: P3, d: P3, expected?: P3): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const uvs: [UV, UV, UV, UV] = [planarUv(a, n), planarUv(b, n), planarUv(c, n), planarUv(d, n)];
    this.quadUv(key, a, b, c, d, uvs, expected);
  }

  quadUv(
    key: MaterialKey,
    a: P3,
    b: P3,
    c: P3,
    d: P3,
    uvs: readonly [UV, UV, UV, UV],
    expected?: P3,
  ): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.emit(key, [a, b, c], [n, n, n], [uvs[0], uvs[1], uvs[2]], expected);
    this.emit(key, [a, c, d], [n, n, n], [uvs[0], uvs[2], uvs[3]], expected);
  }

  quadSmooth(
    key: MaterialKey,
    points: readonly [P3, P3, P3, P3],
    normals: readonly [P3, P3, P3, P3],
    uvs: readonly [UV, UV, UV, UV],
    expected?: P3,
  ): void {
    this.emit(key, [points[0], points[1], points[2]], [normals[0], normals[1], normals[2]], [uvs[0], uvs[1], uvs[2]], expected);
    this.emit(key, [points[0], points[2], points[3]], [normals[0], normals[2], normals[3]], [uvs[0], uvs[2], uvs[3]], expected);
  }

  box(key: MaterialKey, center: P3, size: P3): void {
    const [cx, cy, cz] = center;
    const [w, h, d] = size;
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const p = (x: number, y: number, z: number): P3 => [x, y, z];
    const top = [p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0)] as const;
    const bottom = [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)] as const;
    const front = [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)] as const;
    const back = [p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)] as const;
    const right = [p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)] as const;
    const left = [p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)] as const;
    this.quad(key, top[0], top[1], top[2], top[3], [0, 1, 0]);
    this.quad(key, bottom[0], bottom[1], bottom[2], bottom[3], [0, -1, 0]);
    this.quad(key, front[0], front[1], front[2], front[3], [0, 0, 1]);
    this.quad(key, back[0], back[1], back[2], back[3], [0, 0, -1]);
    this.quad(key, right[0], right[1], right[2], right[3], [1, 0, 0]);
    this.quad(key, left[0], left[1], left[2], left[3], [-1, 0, 0]);
  }

  /** A box in an arbitrary right/up/forward basis. Used for windows and shutters. */
  orientedBox(key: MaterialKey, center: P3, size: P3, right: P3, up: P3, normal: P3): void {
    const r = norm(right);
    const u = norm(up);
    const f = norm(normal);
    const corner = (sx: number, sy: number, sz: number): P3 =>
      add(add(add(center, mul(r, (sx * size[0]) / 2)), mul(u, (sy * size[1]) / 2)), mul(f, (sz * size[2]) / 2));
    const p000 = corner(-1, -1, -1);
    const p100 = corner(1, -1, -1);
    const p110 = corner(1, 1, -1);
    const p010 = corner(-1, 1, -1);
    const p001 = corner(-1, -1, 1);
    const p101 = corner(1, -1, 1);
    const p111 = corner(1, 1, 1);
    const p011 = corner(-1, 1, 1);
    this.quad(key, p010, p011, p111, p110, u);
    this.quad(key, p000, p100, p101, p001, mul(u, -1));
    this.quad(key, p001, p101, p111, p011, f);
    this.quad(key, p100, p000, p010, p110, mul(f, -1));
    this.quad(key, p101, p100, p110, p111, r);
    this.quad(key, p000, p001, p011, p010, mul(r, -1));
  }

  /** Chamfered vertical extrusion from a convex footprint (x, z), in world space. */
  prism(
    key: MaterialKey,
    footprint: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
    caps = true,
  ): void {
    if (footprint.length < 3) return;
    let cx = 0;
    let cz = 0;
    for (const p of footprint) {
      cx += p[0];
      cz += p[1];
    }
    cx /= footprint.length;
    cz /= footprint.length;
    let perimeter = 0;
    for (let i = 0; i < footprint.length; i++) {
      const p0 = footprint[i]!;
      const p1 = footprint[(i + 1) % footprint.length]!;
      const mx = (p0[0] + p1[0]) / 2;
      const mz = (p0[1] + p1[1]) / 2;
      const expected: P3 = norm([mx - cx, 0, mz - cz]);
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const u0 = perimeter;
      const u1 = perimeter + len;
      perimeter = u1;
      const a: P3 = [p0[0], y0, p0[1]];
      const b: P3 = [p1[0], y0, p1[1]];
      const c: P3 = [p1[0], y1, p1[1]];
      const d: P3 = [p0[0], y1, p0[1]];
      this.quadUv(key, a, b, c, d, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], expected);
    }
    if (caps) {
      const up: P3 = [0, 1, 0];
      const top: P3 = [cx, y1, cz];
      const bottom: P3 = [cx, y0, cz];
      for (let i = 0; i < footprint.length; i++) {
        const p0 = footprint[i]!;
        const p1 = footprint[(i + 1) % footprint.length]!;
        this.flat(key, top, [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], up);
        this.flat(key, bottom, [p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [0, -1, 0]);
      }
    }
  }

  cylinder(
    key: MaterialKey,
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    sides: number,
    caps = true,
  ): void {
    const h = y1 - y0;
    const slope = h > 1e-5 ? (r0 - r1) / h : 0;
    const nAt = (theta: number): P3 => norm([Math.cos(theta), slope, Math.sin(theta)]);
    const vAt = (theta: number, y: number, r: number): P3 => [cx + Math.cos(theta) * r, y, cz + Math.sin(theta) * r];
    for (let i = 0; i < sides; i++) {
      const t0 = (i / sides) * Math.PI * 2;
      const t1 = ((i + 1) / sides) * Math.PI * 2;
      const n0 = nAt(t0);
      const n1 = nAt(t1);
      const u0 = t0 * ((r0 + r1) / 2);
      const u1 = t1 * ((r0 + r1) / 2);
      const a = vAt(t0, y0, r0);
      const b = vAt(t1, y0, r0);
      const c = vAt(t1, y1, r1);
      const d = vAt(t0, y1, r1);
      this.quadSmooth(key, [a, b, c, d], [n0, n1, n1, n0], [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], norm([Math.cos((t0 + t1) / 2), slope, Math.sin((t0 + t1) / 2)]));
    }
    if (caps) {
      const top: P3 = [cx, y1, cz];
      const bottom: P3 = [cx, y0, cz];
      for (let i = 0; i < sides; i++) {
        const t0 = (i / sides) * Math.PI * 2;
        const t1 = ((i + 1) / sides) * Math.PI * 2;
        this.flat(key, top, vAt(t0, y1, r1), vAt(t1, y1, r1), [0, 1, 0]);
        this.flat(key, bottom, vAt(t1, y0, r0), vAt(t0, y0, r0), [0, -1, 0]);
      }
    }
  }

  /** A tapered tube through a polyline; used for trunks, branches, posts, rails. */
  tube(key: MaterialKey, points: readonly P3[], radii: readonly number[], sides: number, caps = true): void {
    if (points.length < 2 || radii.length < 2) return;
    const rings: P3[][] = [];
    const normals: P3[][] = [];
    let distance = 0;
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)]!;
      const next = points[Math.min(points.length - 1, i + 1)]!;
      const tangent = norm(sub(next, prev));
      const reference: P3 = Math.abs(tangent[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
      const side = norm(cross(reference, tangent));
      const other = norm(cross(tangent, side));
      const r = radii[i] ?? radii[radii.length - 1]!;
      if (i > 0) distance += Math.hypot(...(sub(points[i]!, points[i - 1]!) as [number, number, number]));
      const ring: P3[] = [];
      const normalRing: P3[] = [];
      for (let s = 0; s < sides; s++) {
        const theta = (s / sides) * Math.PI * 2;
        const n = add(mul(side, Math.cos(theta)), mul(other, Math.sin(theta)));
        ring.push(add(points[i]!, mul(n, r)));
        normalRing.push(n);
      }
      rings.push(ring);
      normals.push(normalRing);
    }
    let along = 0;
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = radii[i]!;
      const r1 = radii[i + 1]!;
      const segment = Math.hypot(...(sub(points[i + 1]!, points[i]!) as [number, number, number]));
      const u0 = along;
      const u1 = along + segment;
      along = u1;
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        const a = rings[i]![s]!;
        const b = rings[i + 1]![s]!;
        const c = rings[i + 1]![s1]!;
        const d = rings[i]![s1]!;
        const na = normals[i]![s]!;
        const nb = normals[i + 1]![s]!;
        const nc = normals[i + 1]![s1]!;
        const nd = normals[i]![s1]!;
        const ua = (s / sides) * Math.PI * 2 * r0;
        const ub = (s / sides) * Math.PI * 2 * r1;
        const uc = ((s + 1) / sides) * Math.PI * 2 * r1;
        const ud = ((s + 1) / sides) * Math.PI * 2 * r0;
        this.quadSmooth(
          key,
          [a, b, c, d],
          [na, nb, nc, nd],
          [[ua, u0], [ub, u1], [uc, u1], [ud, u0]],
          norm(add(add(na, nb), add(nc, nd))),
        );
      }
    }
    if (caps) {
      const mid = norm(sub(points[points.length - 1]!, points[0]!));
      const end = rings[rings.length - 1]!;
      const start = rings[0]!;
      const endCenter = points[points.length - 1]!;
      const startCenter = points[0]!;
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        this.flat(key, endCenter, end[s]!, end[s1]!, mid);
        this.flat(key, startCenter, start[s1]!, start[s]!, mul(mid, -1));
      }
    }
  }

  ellipsoid(key: MaterialKey, center: P3, radii: P3, sides: number, rings: number, seed: number): void {
    const rng = mulberry32(seed);
    const phase = rng() * Math.PI * 2;
    const wobble = (theta: number, lat: number) =>
      1 + 0.055 * Math.sin(theta * 2.3 + phase) * Math.cos(lat * 2) + 0.035 * Math.sin(theta * 5.1 + 1.7) * Math.cos(lat);
    const pointAt = (theta: number, lat: number): P3 => {
      const w = wobble(theta, lat);
      const r = Math.cos(lat) * w;
      return [
        center[0] + Math.cos(theta) * radii[0] * r,
        center[1] + Math.sin(lat) * radii[1],
        center[2] + Math.sin(theta) * radii[2] * r,
      ];
    };
    const normalAt = (theta: number, lat: number): P3 => {
      const p = pointAt(theta, lat);
      return norm([
        (p[0] - center[0]) / (radii[0] * radii[0]),
        (p[1] - center[1]) / (radii[1] * radii[1]),
        (p[2] - center[2]) / (radii[2] * radii[2]),
      ]);
    };
    const uvAt = (theta: number, lat: number): UV => [
      theta * Math.max(radii[0], radii[2]),
      center[1] + Math.sin(lat) * radii[1],
    ];
    const ringPoints: P3[][] = [];
    const ringNormals: P3[][] = [];
    for (let r = 1; r <= rings; r++) {
      const lat = -Math.PI / 2 + (r * Math.PI) / (rings + 1);
      const pts: P3[] = [];
      const nrm: P3[] = [];
      for (let s = 0; s < sides; s++) {
        const theta = (s / sides) * Math.PI * 2;
        pts.push(pointAt(theta, lat));
        nrm.push(normalAt(theta, lat));
      }
      ringPoints.push(pts);
      ringNormals.push(nrm);
    }
    const bottom = pointAt(0, -Math.PI / 2);
    const top = pointAt(0, Math.PI / 2);
    const bottomN = normalAt(0, -Math.PI / 2);
    const topN = normalAt(0, Math.PI / 2);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const first = ringPoints[0]!;
      this.emit(
        key,
        [bottom, first[s1]!, first[s]!],
        [bottomN, ringNormals[0]![s1]!, ringNormals[0]![s]!],
        [[0, center[1] - radii[1]], uvAt(((s + 1) / sides) * Math.PI * 2, -Math.PI / 2 + Math.PI / (rings + 1)), uvAt((s / sides) * Math.PI * 2, -Math.PI / 2 + Math.PI / (rings + 1))],
        norm([0, -1, 0]),
      );
    }
    for (let r = 0; r < rings - 1; r++) {
      const lower = ringPoints[r]!;
      const upper = ringPoints[r + 1]!;
      const lowerN = ringNormals[r]!;
      const upperN = ringNormals[r + 1]!;
      const lat0 = -Math.PI / 2 + ((r + 1) * Math.PI) / (rings + 1);
      const lat1 = -Math.PI / 2 + ((r + 2) * Math.PI) / (rings + 1);
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        this.quadSmooth(
          key,
          [lower[s]!, lower[s1]!, upper[s1]!, upper[s]!],
          [lowerN[s]!, lowerN[s1]!, upperN[s1]!, upperN[s]!],
          [uvAt((s / sides) * Math.PI * 2, lat0), uvAt(((s + 1) / sides) * Math.PI * 2, lat0), uvAt(((s + 1) / sides) * Math.PI * 2, lat1), uvAt((s / sides) * Math.PI * 2, lat1)],
          norm(add(add(lowerN[s]!, upperN[s]!), add(lowerN[s1]!, upperN[s1]!))),
        );
      }
    }
    const last = ringPoints[ringPoints.length - 1]!;
    const lastN = ringNormals[ringNormals.length - 1]!;
    const lastLat = -Math.PI / 2 + (rings * Math.PI) / (rings + 1);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      this.emit(
        key,
        [top, last[s]!, last[s1]!],
        [topN, lastN[s]!, lastN[s1]!],
        [[0, center[1] + radii[1]], uvAt((s / sides) * Math.PI * 2, lastLat), uvAt(((s + 1) / sides) * Math.PI * 2, lastLat)],
        norm([0, 1, 0]),
      );
    }
  }

  torus(key: MaterialKey, center: P3, major: number, minor: number, segments: number, sides: number): void {
    const at = (u: number, v: number): { p: P3; n: P3; uv: UV } => {
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      return {
        p: [center[0] + (major + minor * cv) * cu, center[1] + minor * sv, center[2] + (major + minor * cv) * su],
        n: norm([cv * cu, sv, cv * su]),
        uv: [u * major, v * minor],
      };
    };
    for (let i = 0; i < segments; i++) {
      const u0 = (i / segments) * Math.PI * 2;
      const u1 = ((i + 1) / segments) * Math.PI * 2;
      for (let j = 0; j < sides; j++) {
        const v0 = (j / sides) * Math.PI * 2;
        const v1 = ((j + 1) / sides) * Math.PI * 2;
        const a = at(u0, v0);
        const b = at(u1, v0);
        const c = at(u1, v1);
        const d = at(u0, v1);
        this.quadSmooth(key, [a.p, b.p, c.p, d.p], [a.n, b.n, c.n, d.n], [a.uv, b.uv, c.uv, d.uv], a.n);
      }
    }
  }

  /** Extrude a closed (z, y) profile along x; used for the gabled roof slab. */
  extrudeX(key: MaterialKey, profile: readonly (readonly [number, number])[], x0: number, x1: number): void {
    let cz = 0;
    let cy = 0;
    for (const p of profile) {
      cz += p[0];
      cy += p[1];
    }
    cz /= profile.length;
    cy /= profile.length;
    for (let i = 0; i < profile.length; i++) {
      const p0 = profile[i]!;
      const p1 = profile[(i + 1) % profile.length]!;
      const mz = (p0[0] + p1[0]) / 2 - cz;
      const my = (p0[1] + p1[1]) / 2 - cy;
      const expected = norm([0, my, mz]);
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const a: P3 = [x0, p0[1], p0[0]];
      const b: P3 = [x1, p0[1], p0[0]];
      const c: P3 = [x1, p1[1], p1[0]];
      const d: P3 = [x0, p1[1], p1[0]];
      this.quadUv(key, a, b, c, d, [[0, 0], [x1 - x0, 0], [x1 - x0, len], [0, len]], expected);
    }
    const cap: P3[] = profile.map((p) => [x0, p[1], p[0]]);
    const cap2: P3[] = profile.map((p) => [x1, p[1], p[0]]);
    for (let i = 1; i < cap.length - 1; i++) {
      this.flat(key, cap[0]!, cap[i]!, cap[i + 1]!, [-1, 0, 0]);
      this.flat(key, cap2[0]!, cap2[i + 1]!, cap2[i]!, [1, 0, 0]);
    }
  }

  build(stage: Stage, materials: SliceMaterials, name: string): BuiltSlice {
    const entity = new Entity(name);
    const meshInstances: MeshInstance[] = [];
    let triangles = 0;
    for (const [key, data] of this.buckets) {
      if (data.indices.length === 0) continue;
      const mesh = new Mesh(stage.device);
      mesh.setPositions(data.positions);
      mesh.setNormals(data.normals);
      mesh.setUvs(0, data.uvs);
      mesh.setIndices(data.indices);
      mesh.update();
      const instance = new MeshInstance(mesh, materials[key]);
      instance.castShadows = key !== 'glass' && key !== 'interior' && key !== 'windowGlow' && key !== 'bulb';
      meshInstances.push(instance);
      triangles += data.indices.length / 3;
    }
    if (meshInstances.length > 0) {
      entity.addComponent('render', { meshInstances, castShadows: true, receiveShadows: true });
    }
    return { entity, drawCalls: meshInstances.length, triangles };
  }
}
