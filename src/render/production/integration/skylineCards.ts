/**
 * Distant skyline cards for the integrated blue-hour candidate.
 *
 * The 3D skyline only covers the near district, so the horizon beyond it stays
 * a bare gradient. Two tall, inward-facing cards close that gap: a city strip
 * with staggered roofs and sparse warm windows, and a hazier hill strip with a
 * few far towers behind it. Both strips are authored here as deterministic
 * pixels and as four quads each inside the existing `SKY_ENCLOSURE`, so the
 * integrator only has to bind a material and spawn the entities.
 *
 * The painter is pure: no `Math.random`, no clock, no canvas, no PlayCanvas
 * types. `createSkylineCardMaterial` is the only impure seam and follows the
 * production warm backdrop material (unlit emissive, no fog, no culling), with
 * one addition: the alpha channel gates the silhouette (`alphaTest`) while the
 * strip repeats horizontally and clamps vertically.
 */
import { ADDRESS_CLAMP_TO_EDGE, ADDRESS_REPEAT, CULLFACE_NONE, Color, StandardMaterial } from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import type { SliceLight } from '../../slice/c2/contract';
import { mulberry32 } from '../../../core/prng';
import { canvasTexture } from '../../pixelTextures';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { BuiltMesh } from '../contract';
import { SKY_ENCLOSURE } from './sky';

export type SkylineCardLayer = 'city' | 'hills';

/** Fixed strip size; the card UVs repeat this width across every wall. */
export const SKYLINE_CARD_WIDTH = 2048;
export const SKYLINE_CARD_HEIGHT = 256;

/** Deterministic seeds, one per layer. */
export const SKYLINE_CARD_SEEDS = { city: 0x5c17, hills: 0x41ee } as const;

/** Pixels per metre along a wall; keeps the strip's window rhythm consistent. */
export const SKYLINE_CARD_PIXELS_PER_METRE = 11;

/** Distance from each wall to each card layer. */
export const SKYLINE_CARD_INSET = { city: 4, hills: 1.5 } as const;

/** Bottom edge shared by every card quad. */
export const SKYLINE_CARD_BOTTOM = -0.5;

/**
 * Top edge per wall and layer. North stays low so, from the overview, the cards
 * sit below the Nocity Tower crown on screen; the hills sit further out and may
 * rise a little above the city strip.
 */
export const SKYLINE_CARD_TOPS = {
  city: { north: 9, west: 12, south: 11, east: 10 },
  hills: { north: 12, west: 16, south: 14, east: 13 },
} as const;

/**
 * Distinct horizontal texture offsets per wall so adjacent walls do not repeat
 * the same column at their corners.
 */
const WALL_U_OFFSET = { north: 0, east: 0.21, south: 0.48, west: 0.76 } as const;

type Rgb = readonly [number, number, number];

const TAU = Math.PI * 2;
const CITY_BODY: Rgb = [40, 38, 60];
const HILL_BODY: Rgb = [44, 46, 64];
const WARM_WINDOW: Rgb = [255, 196, 120];
const STREET_GLOW: Rgb = [255, 170, 100];
const WARM_BODY_HAZE = 0.45;
const HILL_BODY_HAZE = 0.6;
const NEUTRAL_BODY_HAZE = 0.55;
const LIT_WINDOW_HAZE = 0.2;
const LIT_WINDOW_SHARE = 0.34;
/** Share of lit windows drawn at the dimmer of the two practical levels. */
const DIM_WINDOW_SHARE = 0.45;
const HILL_LIT_WINDOW_SHARE = 0.16;
const STREET_GLOW_ROWS = 8;
const WINDOW_PITCH_X = 6;
const WINDOW_PITCH_Y = 6;
const WINDOW_CELL = 2;
const WINDOW_BASE = 10;
const CITY_BODY_JITTER = 10;

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function shadeDown(rgb: Rgb, amount: number): Rgb {
  return [Math.max(0, rgb[0] - amount), Math.max(0, rgb[1] - amount), Math.max(0, rgb[2] - amount)];
}

function put(data: Uint8ClampedArray<ArrayBuffer>, x: number, y: number, rgb: Rgb, alpha = 255): void {
  if (x < 0 || y < 0 || x >= SKYLINE_CARD_WIDTH || y >= SKYLINE_CARD_HEIGHT) return;
  const index = (y * SKYLINE_CARD_WIDTH + x) * 4;
  data[index] = rgb[0];
  data[index + 1] = rgb[1];
  data[index + 2] = rgb[2];
  data[index + 3] = alpha;
}

function fillRect(
  data: Uint8ClampedArray<ArrayBuffer>,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  rgb: Rgb,
): void {
  const left = Math.max(0, Math.floor(x0));
  const right = Math.min(SKYLINE_CARD_WIDTH, Math.ceil(x1));
  const bottom = Math.max(0, Math.floor(y0));
  const top = Math.min(SKYLINE_CARD_HEIGHT, Math.ceil(y1));
  for (let y = bottom; y < top; y++) {
    for (let x = left; x < right; x++) put(data, x, y, rgb);
  }
}

function fillGable(
  data: Uint8ClampedArray<ArrayBuffer>,
  x0: number,
  width: number,
  baseY: number,
  apexY: number,
  rgb: Rgb,
): void {
  const height = apexY - baseY;
  if (height <= 0) return;
  for (let y = Math.floor(baseY); y < Math.ceil(apexY); y++) {
    const t = Math.min(1, Math.max(0, (y + 0.5 - baseY) / height));
    const half = (width / 2) * (1 - t);
    fillRect(data, x0 + width / 2 - half, x0 + width / 2 + half, y, y + 1, rgb);
  }
}

/** One building's windows on the shared 9 x 7 grid with 3 x 3 cells. */
function paintCityWindows(
  data: Uint8ClampedArray<ArrayBuffer>,
  rng: () => number,
  x: number,
  width: number,
  bodyTop: number,
  body: Rgb,
  light: SliceLight,
  haze: Rgb,
): void {
  const columns = Math.floor((width - 6) / WINDOW_PITCH_X);
  const rows = Math.floor((bodyTop - WINDOW_BASE) / WINDOW_PITCH_Y);
  if (columns <= 0 || rows <= 0) return;
  const startX = x + Math.floor((width - columns * WINDOW_PITCH_X) / 2) + WINDOW_CELL;
  const unlit = shadeDown(body, 8);
  const lit = mix(WARM_WINDOW, haze, LIT_WINDOW_HAZE);
  const dim = mix(lit, body, 0.4);
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const windowsX = startX + column * WINDOW_PITCH_X;
      const windowsY = WINDOW_BASE + row * WINDOW_PITCH_Y + 2;
      if (windowsY + WINDOW_CELL > bodyTop) continue;
      // Always consume the roll so warm and neutral keep the same rhythm.
      const isLit = rng() < LIT_WINDOW_SHARE;
      const isDim = rng() < DIM_WINDOW_SHARE;
      const color = light === 'warm' && isLit ? (isDim ? dim : lit) : unlit;
      fillRect(data, windowsX, windowsX + WINDOW_CELL, windowsY, windowsY + WINDOW_CELL, color);
    }
  }
}

function paintCity(haze: Rgb, light: SliceLight): Uint8ClampedArray<ArrayBuffer> {
  const rng = mulberry32(SKYLINE_CARD_SEEDS.city);
  const data = new Uint8ClampedArray(new ArrayBuffer(SKYLINE_CARD_WIDTH * SKYLINE_CARD_HEIGHT * 4));
  const bodyMix = light === 'neutral' ? NEUTRAL_BODY_HAZE : WARM_BODY_HAZE;

  let x = 0;
  while (x < SKYLINE_CARD_WIDTH) {
    // 5.56: no slim towers. At card scale they read as flat posters that
    // compete with the Nocity Tower; the strip is low, fine-grained fabric.
    const width = 24 + Math.floor(rng() * 87);
    const drawWidth = Math.min(width, SKYLINE_CARD_WIDTH - x);
    const topFraction = 0.35 + rng() * 0.55;
    const top = Math.max(1, Math.min(SKYLINE_CARD_HEIGHT, Math.round(SKYLINE_CARD_HEIGHT * topFraction)));
    const rawBody: Rgb = [
      CITY_BODY[0] + (rng() * 2 - 1) * CITY_BODY_JITTER,
      CITY_BODY[1] + (rng() * 2 - 1) * CITY_BODY_JITTER,
      CITY_BODY[2] + (rng() * 2 - 1) * CITY_BODY_JITTER,
    ];
    const body = mix(rawBody, haze, bodyMix);

    let bodyTop = top;
    {
      const roofRoll = rng();
      if (roofRoll < 0.34) {
        // Flat roof with a water tank / stair box above the parapet.
        const tankHeight = 6 + Math.floor(rng() * 5);
        const tankWidth = 14 + Math.floor(rng() * 15);
        bodyTop = Math.max(1, top - tankHeight);
        fillRect(data, x, x + drawWidth, 0, bodyTop, body);
        const tankLeft = x + (drawWidth - Math.min(tankWidth, drawWidth)) / 2;
        fillRect(data, tankLeft, tankLeft + Math.min(tankWidth, drawWidth), bodyTop, top, body);
      } else if (roofRoll < 0.67) {
        // Gable roof: a centred triangle above the facade.
        const roofHeight = 10 + Math.floor(rng() * 5);
        bodyTop = Math.max(1, top - roofHeight);
        fillRect(data, x, x + drawWidth, 0, bodyTop, body);
        fillGable(data, x, drawWidth, bodyTop, top, body);
      } else {
        // Two-tier setback: a narrower upper storey above the body.
        const upperHeight = 12 + Math.floor(rng() * 5);
        bodyTop = Math.max(1, top - upperHeight);
        fillRect(data, x, x + drawWidth, 0, bodyTop, body);
        const upperWidth = Math.max(12, Math.min(drawWidth, Math.floor(drawWidth * 0.55)));
        const upperLeft = x + (drawWidth - upperWidth) / 2;
        fillRect(data, upperLeft, upperLeft + upperWidth, bodyTop, top, body);
      }
    }

    paintCityWindows(data, rng, x, drawWidth, bodyTop, body, light, haze);

    // Street-level glow: the bottom rows stay opaque so the horizon never shows
    // the sky gradient underneath the silhouettes.
    fillRect(data, x, x + drawWidth, 0, STREET_GLOW_ROWS, mix(body, STREET_GLOW, 0.25));

    const gap = 1 + Math.floor(rng() * 4);
    x += width + gap;
  }
  return data;
}

interface HillWindow {
  readonly x: number;
  readonly y: number;
  readonly lit: boolean;
  readonly body: Rgb;
}

function paintHills(haze: Rgb, light: SliceLight): Uint8ClampedArray<ArrayBuffer> {
  const rng = mulberry32(SKYLINE_CARD_SEEDS.hills);
  const data = new Uint8ClampedArray(new ArrayBuffer(SKYLINE_CARD_WIDTH * SKYLINE_CARD_HEIGHT * 4));
  const bodyMix = light === 'neutral' ? NEUTRAL_BODY_HAZE : HILL_BODY_HAZE;
  const unlitOffset = 8;
  const phase0 = rng() * TAU;
  const phase1 = rng() * TAU;
  const phase2 = rng() * TAU;

  // Sum of three sines, mapped into 0.15..0.35 of the strip height.
  const hillTop = new Array<number>(SKYLINE_CARD_WIDTH);
  for (let x = 0; x < SKYLINE_CARD_WIDTH; x++) {
    const u = x / SKYLINE_CARD_WIDTH;
    const wave =
      Math.sin(u * TAU + phase0) * 0.55 + Math.sin(u * TAU * 2 + phase1) * 0.3 + Math.sin(u * TAU * 3 + phase2) * 0.15;
    hillTop[x] = Math.max(1, Math.round(SKYLINE_CARD_HEIGHT * (0.25 + wave * 0.1)));
  }

  // Far towers are painted first so the hills can occlude their bases. Their
  // windows are collected and painted last, above the hill line.
  const windows: HillWindow[] = [];
  const towerCount = 10 + Math.floor(rng() * 5);
  for (let tower = 0; tower < towerCount; tower++) {
    const towerWidth = 26 + Math.floor(rng() * 35);
    const towerLeft = Math.floor(rng() * (SKYLINE_CARD_WIDTH - towerWidth));
    const towerTop = Math.round(SKYLINE_CARD_HEIGHT * (0.36 + rng() * 0.18));
    const rawBody: Rgb = [
      HILL_BODY[0] + (rng() * 2 - 1) * 5,
      HILL_BODY[1] + (rng() * 2 - 1) * 5,
      HILL_BODY[2] + (rng() * 2 - 1) * 5,
    ];
    const body = mix(rawBody, haze, bodyMix);
    fillRect(data, towerLeft, towerLeft + towerWidth, 0, towerTop, body);
    for (let wy = 12; wy + 2 < towerTop; wy += 5) {
      for (let wx = towerLeft + 2; wx + 2 < towerLeft + towerWidth; wx += 5) {
        windows.push({ x: wx, y: wy, lit: rng() < HILL_LIT_WINDOW_SHARE, body });
      }
    }
  }

  // Hill body.
  const rawHill: Rgb = HILL_BODY;
  const hillBody = mix(rawHill, haze, bodyMix);
  for (let x = 0; x < SKYLINE_CARD_WIDTH; x++) {
    fillRect(data, x, x + 1, 0, hillTop[x]!, hillBody);
  }

  const lit = mix(WARM_WINDOW, haze, LIT_WINDOW_HAZE);
  for (const window of windows) {
    const hill = hillTop[Math.min(SKYLINE_CARD_WIDTH - 1, Math.max(0, window.x))]!;
    if (window.y < hill) continue;
    const color = light === 'warm' && window.lit ? lit : shadeDown(window.body, unlitOffset);
    fillRect(data, window.x, window.x + 2, window.y, window.y + 2, color);
  }
  return data;
}

/**
 * The exact RGBA strip uploaded for one skyline card layer.
 *
 * Pixel row 0 is the bottom of the strip (`v = 0`), matching `flipY = false`
 * and the card UVs. Alpha is 255 inside a silhouette and 0 outside, so the
 * material can alpha-test the sky away.
 */
export function skylineCardPixels(
  layer: SkylineCardLayer,
  light: SliceLight,
  haze: readonly [number, number, number],
): Uint8ClampedArray<ArrayBuffer> {
  return layer === 'city' ? paintCity(haze, light) : paintHills(haze, light);
}

/** Inward-facing wall quads for one card layer. */
function buildLayer(layer: SkylineCardLayer): BuiltMesh[] {
  const builder = new MeshBuilder();
  const { x0, x1, z0, z1 } = SKY_ENCLOSURE;
  const inset = SKYLINE_CARD_INSET[layer];
  const tops = SKYLINE_CARD_TOPS[layer];
  const northZ = z0 + inset;
  const southZ = z1 - inset;
  const westX = x0 + inset;
  const eastX = x1 - inset;
  const lengthX = x1 - x0;
  const lengthZ = z1 - z0;
  const repeatX = (lengthX * SKYLINE_CARD_PIXELS_PER_METRE) / SKYLINE_CARD_WIDTH;
  const repeatZ = (lengthZ * SKYLINE_CARD_PIXELS_PER_METRE) / SKYLINE_CARD_WIDTH;
  const northU = [WALL_U_OFFSET.north, WALL_U_OFFSET.north + repeatX] as const;

  const wallUv = (
    u0: number,
    u1: number,
  ): readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ] => [
    [u0, 0],
    [u1, 0],
    [u1, 1],
    [u0, 1],
  ];

  builder.quadUv(
    'backdrop',
    [x0, SKYLINE_CARD_BOTTOM, northZ],
    [x1, SKYLINE_CARD_BOTTOM, northZ],
    [x1, tops.north, northZ],
    [x0, tops.north, northZ],
    wallUv(northU[0], northU[1]),
    [0, 0, 1],
  );

  const southU = [WALL_U_OFFSET.south, WALL_U_OFFSET.south + repeatX] as const;
  builder.quadUv(
    'backdrop',
    [x1, SKYLINE_CARD_BOTTOM, southZ],
    [x0, SKYLINE_CARD_BOTTOM, southZ],
    [x0, tops.south, southZ],
    [x1, tops.south, southZ],
    wallUv(southU[0], southU[1]),
    [0, 0, -1],
  );

  const westU = [WALL_U_OFFSET.west, WALL_U_OFFSET.west + repeatZ] as const;
  builder.quadUv(
    'backdrop',
    [westX, SKYLINE_CARD_BOTTOM, z1],
    [westX, SKYLINE_CARD_BOTTOM, z0],
    [westX, tops.west, z0],
    [westX, tops.west, z1],
    wallUv(westU[0], westU[1]),
    [1, 0, 0],
  );

  const eastU = [WALL_U_OFFSET.east, WALL_U_OFFSET.east + repeatZ] as const;
  builder.quadUv(
    'backdrop',
    [eastX, SKYLINE_CARD_BOTTOM, z0],
    [eastX, SKYLINE_CARD_BOTTOM, z1],
    [eastX, tops.east, z1],
    [eastX, tops.east, z0],
    wallUv(eastU[0], eastU[1]),
    [-1, 0, 0],
  );

  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/**
 * Four inward-facing quads per layer, 4 m (city) and 1.5 m (hills) inside each
 * enclosure wall. No scene entity is created here; the integrator binds one
 * material per layer and spawns the entities with shadows disabled. Both layers
 * use the `backdrop` material key, so the integrator must supply the card
 * material with a custom resolver rather than the shared material table.
 */
export function buildSkylineCardMeshes(): { city: BuiltMesh[]; hills: BuiltMesh[] } {
  return { city: buildLayer('city'), hills: buildLayer('hills') };
}

function stripCanvas(pixels: Uint8ClampedArray<ArrayBuffer>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SKYLINE_CARD_WIDTH;
  canvas.height = SKYLINE_CARD_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is not available');
  context.putImageData(new ImageData(pixels, SKYLINE_CARD_WIDTH, SKYLINE_CARD_HEIGHT), 0, 0);
  return canvas;
}

/**
 * Scene-owned unlit card material with an alpha-tested silhouette.
 *
 * Mirrors `createProductionWarmSkyMaterial` (black diffuse, emissive-only, no
 * fog, no culling, depth write on) but samples the strip as both the emissive
 * and opacity map. The texture repeats horizontally and clamps vertically so a
 * wall never smears the top or bottom row.
 */
export function createSkylineCardMaterial(
  device: GraphicsDevice,
  pixels: Uint8ClampedArray<ArrayBuffer>,
  name: string,
): StandardMaterial {
  const texture = canvasTexture(device, stripCanvas(pixels), name, {
    repeat: true,
    smooth: true,
  });
  // Row 0 is the strip bottom, matching the quad UVs.
  texture.flipY = false;
  texture.addressU = ADDRESS_REPEAT;
  texture.addressV = ADDRESS_CLAMP_TO_EDGE;

  const material = new StandardMaterial();
  material.name = name;
  material.useLighting = false;
  material.diffuse = new Color(0, 0, 0);
  material.emissive = new Color(1, 1, 1);
  material.emissiveMap = texture;
  material.emissiveIntensity = 1;
  material.opacityMap = texture;
  material.opacityMapChannel = 'a';
  material.alphaTest = 0.5;
  material.useFog = false;
  material.cull = CULLFACE_NONE;
  material.depthWrite = true;
  material.update();
  return material;
}
