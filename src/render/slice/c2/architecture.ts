/**
 * C2 architecture: the café (hero), its two neighbours, the side-lane walls and
 * the background fabric that closes the view.
 *
 * Built to the approved place plan while `LAYOUT` catches up: the plan massing
 * lives in `PLAN` below, so this file cannot drift with a stale contract. Only
 * the shared ground height and the material family come from outside.
 *
 * Geometry goes through the shared `SliceBuilder` (merged mesh, one draw call
 * per material) and the C2 material keys. Nothing here sets lighting, the
 * camera, the ground or props: environment.ts owns those.
 */
import { Color } from 'playcanvas';
import type { StandardMaterial } from 'playcanvas';
import { canvasTexture } from '../../pixelTextures';
import type { Stage } from '../../stage';
import type { C2Context, MaterialTints, SliceLight } from './contract';
import { LAYOUT } from './contract';
import { NEIGHBOUR_VARIANTS } from './growth';
import type { NeighbourSpec } from './growth';

type Builder = ReturnType<C2Context['builder']>;
type Key = Parameters<Builder['box']>[0];
type P3 = readonly [number, number, number];
type UV = readonly [number, number];
type Uv4 = readonly [UV, UV, UV, UV];

const G = LAYOUT.groundY;
const UV_LR: Uv4 = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Canvas textures are V-flipped on the +z quad path: bind the sign canvas with
// v inverted so the lettering reads upright. This is the C slice's technique
// (`signUv` in `c.ts`); it keeps the correction on the sign mesh's UVs instead
// of mirroring the material map, which rotated the canvas 180 degrees.
const SIGN_UV: Uv4 = [[0, 1], [1, 1], [1, 0], [0, 0]];

/** Approved place plan massing (C2 plan.md, section 2), metres. */
const PLAN = {
  cafe: { x0: -3.5, x1: 3.5, z0: -4.5, z1: 0, eave: 6.4, ridge: 7.8 },
  lane: { x0: 4.2, x1: 6.8, z0: -7.5, z1: 6.8 },
  court: { x0: 3.5, x1: 9.5, z0: -7.5, z1: -4.5 },
  fabric: [
    { x0: -17, x1: -6, z0: -12, z1: -6.2, eave: 8.5, ridge: 10.5, bays: 4 },
    { x0: -2, x1: 4.6, z0: -12, z1: -8.0, eave: 7.0, ridge: 8.6, bays: 3 },
    { x0: 9.5, x1: 17, z0: -12, z1: -6.5, eave: 6.5, ridge: 8.0, bays: 4 },
  ],
} as const;

interface Basis {
  readonly right: P3;
  readonly up: P3;
  readonly normal: P3;
}

const FRONT: Basis = { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] };
const EAST: Basis = { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] };
const WEST: Basis = { right: [0, 0, 1], up: [0, 1, 0], normal: [-1, 0, 0] };

// ---------------------------------------------------------------------------
// Small geometry helpers

function place(center: P3, basis: Basis, x: number, y: number, z: number): P3 {
  return [
    center[0] + basis.right[0] * x + basis.up[0] * y + basis.normal[0] * z,
    center[1] + basis.right[1] * x + basis.up[1] * y + basis.normal[1] * z,
    center[2] + basis.right[2] * x + basis.up[2] * y + basis.normal[2] * z,
  ];
}

function box(b: Builder, key: Key, cx: number, cy: number, cz: number, w: number, h: number, d: number): void {
  b.box(key, [cx, cy, cz], [w, h, d]);
}

function obox(b: Builder, key: Key, center: P3, basis: Basis, w: number, h: number, d: number): void {
  b.orientedBox(key, center, [w, h, d], basis.right, basis.up, basis.normal);
}

function oquad(b: Builder, key: Key, center: P3, basis: Basis, w: number, h: number, offset: number): void {
  const a = place(center, basis, -w / 2, -h / 2, offset);
  const bb = place(center, basis, w / 2, -h / 2, offset);
  const c = place(center, basis, w / 2, h / 2, offset);
  const d = place(center, basis, -w / 2, h / 2, offset);
  b.quadUv(key, a, bb, c, d, UV_LR, basis.normal);
}

function chamferRect(width: number, depth: number, chamfer: number, cx: number, cz: number): [number, number][] {
  const x = width / 2;
  const z = depth / 2;
  const c = Math.min(chamfer, x * 0.5, z * 0.5);
  return [
    [cx - x + c, cz - z],
    [cx + x - c, cz - z],
    [cx + x, cz - z + c],
    [cx + x, cz + z - c],
    [cx + x - c, cz + z],
    [cx - x + c, cz + z],
    [cx - x, cz + z - c],
    [cx - x, cz - z + c],
  ];
}

/** A chamfered primary mass, the base silhouette of every building here. */
function mass(
  b: Builder,
  key: Key,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  chamfer: number,
  y0: number,
  y1: number,
  caps = true,
): void {
  b.prism(key, chamferRect(x1 - x0, z1 - z0, chamfer, (x0 + x1) / 2, (z0 + z1) / 2), y0, y1, caps);
}

// ---------------------------------------------------------------------------
// Sign: generated crisp, high contrast; orientation is fixed by SIGN_UV

function leafMark(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(-0.55);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, -size * 0.5);
  c.bezierCurveTo(size * 0.46, -size * 0.26, size * 0.4, size * 0.3, 0, size * 0.5);
  c.bezierCurveTo(-size * 0.4, size * 0.3, -size * 0.46, -size * 0.26, 0, -size * 0.5);
  c.fill();
  c.strokeStyle = 'rgba(48,16,28,0.6)';
  c.lineWidth = Math.max(2, size * 0.035);
  c.beginPath();
  c.moveTo(0, -size * 0.42);
  c.lineTo(0, size * 0.44);
  c.stroke();
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    c.beginPath();
    c.moveTo(0, -size * 0.42 + size * 0.86 * t);
    c.lineTo(size * 0.2 * (1 - t * 0.4), -size * 0.42 + size * 0.86 * t + size * 0.12);
    c.stroke();
  }
  c.restore();
}

function signCanvases(): { diffuse: HTMLCanvasElement; emissive: HTMLCanvasElement } {
  const width = 2048;
  const height = 332;
  const make = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is not available for the C2 sign');
    return [canvas, context];
  };
  const title = 'Nocity Café';
  const font = "bold 226px Georgia, 'Times New Roman', serif";

  const [diffuse, d] = make();
  const gradient = d.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, '#4a1a2b');
  gradient.addColorStop(0.5, '#3a1020');
  gradient.addColorStop(1, '#2c0b17');
  d.fillStyle = gradient;
  d.fillRect(0, 0, width, height);
  d.strokeStyle = 'rgba(244,226,190,0.55)';
  d.lineWidth = 8;
  d.strokeRect(18, 18, width - 36, height - 36);
  leafMark(d, 250, height / 2, 128, '#e9c98f');
  d.textAlign = 'center';
  d.textBaseline = 'middle';
  d.font = font;
  d.fillStyle = '#f7e7c3';
  d.shadowColor = 'rgba(20,4,10,0.65)';
  d.shadowOffsetY = 6;
  d.fillText(title, 1120, height / 2 + 6);

  const [emissive, e] = make();
  e.fillStyle = '#000000';
  e.fillRect(0, 0, width, height);
  leafMark(e, 250, height / 2, 128, '#e6c084');
  e.textAlign = 'center';
  e.textBaseline = 'middle';
  e.font = font;
  e.fillStyle = '#ffe9c6';
  e.shadowColor = 'rgba(255,196,120,0.55)';
  e.shadowBlur = 18;
  e.fillText(title, 1120, height / 2 + 6);
  return { diffuse, emissive };
}

function paintSign(stage: Stage, material: StandardMaterial, light: SliceLight): void {
  const { diffuse, emissive } = signCanvases();
  const tex = (canvas: HTMLCanvasElement, name: string) =>
    canvasTexture(stage.device, canvas, name, { repeat: false, smooth: true });
  material.diffuseMap = tex(diffuse, 'c2-sign-diffuse');
  material.emissiveMap = tex(emissive, 'c2-sign-emissive');
  // Keep the map transform at its default 1:1. The canvas's V flip is handled
  // by the sign quad's SIGN_UV, so a material-side mirror would double-correct
  // and rotate the lettering.
  material.diffuse = new Color(1, 1, 1);
  material.emissive = new Color(1, 0.92, 0.78);
  material.emissiveIntensity = light === 'warm' ? 0.95 : 0.55;
  material.update();
}

// ---------------------------------------------------------------------------
// Windows

/** A recessed café window: 0.15 m reveal, proud sill, stone hood, muntins. */
function cafeWindow(b: Builder, center: P3, basis: Basis, w: number, h: number): void {
  const glassW = w - 0.14;
  const glassH = h - 0.14;
  oquad(b, 'windowGlow', place(center, basis, 0, 0, -0.145), basis, glassW + 0.04, glassH + 0.04, 0);
  oquad(b, 'glass', place(center, basis, 0, 0, -0.13), basis, glassW, glassH, 0);
  for (const sx of [-1, 1]) {
    obox(b, 'paintedWood', place(center, basis, sx * (w / 2 - 0.04), 0, -0.065), basis, 0.08, h, 0.13);
  }
  for (const sy of [-1, 1]) {
    obox(b, 'paintedWood', place(center, basis, 0, sy * (h / 2 - 0.04), -0.065), basis, w - 0.16, 0.08, 0.13);
  }
  obox(b, 'paintedWood', place(center, basis, 0, 0, -0.09), basis, 0.045, glassH, 0.06);
  obox(b, 'paintedWood', place(center, basis, 0, h * 0.16, -0.09), basis, glassW, 0.045, 0.06);
  // Reveal linings make the 0.15 m depth read in raking light.
  for (const sx of [-1, 1]) {
    obox(b, 'paintedWood', place(center, basis, sx * (w / 2 + 0.005), 0, -0.075), basis, 0.03, h + 0.04, 0.15);
  }
  obox(b, 'paintedWood', place(center, basis, 0, h / 2 + 0.015, -0.075), basis, w + 0.04, 0.03, 0.15);
  // Proud stone sill and a hood with a drip.
  obox(b, 'stone', place(center, basis, 0, -h / 2 - 0.075, 0.04), basis, w + 0.32, 0.13, 0.4);
  obox(b, 'stone', place(center, basis, 0, -h / 2 - 0.155, 0.0), basis, w + 0.12, 0.06, 0.28);
  obox(b, 'stone', place(center, basis, 0, h / 2 + 0.09, 0.04), basis, w + 0.36, 0.1, 0.42);
  obox(b, 'stone', place(center, basis, 0, h / 2 + 0.17, 0.0), basis, w + 0.2, 0.07, 0.3);
}

/** A framed neighbour/background window; shallower because it is not the hero. */
function plainWindow(b: Builder, center: P3, basis: Basis, w: number, h: number): void {
  oquad(b, 'windowGlow', place(center, basis, 0, 0, 0.005), basis, w - 0.1, h - 0.1, 0);
  oquad(b, 'glass', place(center, basis, 0, 0, 0.02), basis, w - 0.14, h - 0.14, 0);
  for (const sx of [-1, 1]) {
    obox(b, 'paintedWood', place(center, basis, sx * (w / 2 - 0.03), 0, 0.045), basis, 0.07, h, 0.09);
  }
  for (const sy of [-1, 1]) {
    obox(b, 'paintedWood', place(center, basis, 0, sy * (h / 2 - 0.03), 0.045), basis, w - 0.1, 0.07, 0.09);
  }
  obox(b, 'paintedWood', place(center, basis, 0, 0, 0.06), basis, 0.04, h - 0.14, 0.05);
  obox(b, 'stone', place(center, basis, 0, -h / 2 - 0.06, 0.06), basis, w + 0.26, 0.12, 0.28);
  obox(b, 'stone', place(center, basis, 0, h / 2 + 0.06, 0.05), basis, w + 0.26, 0.1, 0.24);
}

// ---------------------------------------------------------------------------
// Cloth awning (geometry adapted from A's validated addAwning)

interface AwningOptions {
  centerX: number;
  halfWidth: number;
  wallZ: number;
  frontZ: number;
  wallY: number;
  frontY: number;
  sag: number;
  wave: number;
  valanceDrop: number;
  valanceScallop: number;
  cols: number;
  rows: number;
  bulbs: number;
}

function clothAwning(b: Builder, o: AwningOptions): void {
  const point = (u: number, t: number): P3 => {
    const x = o.centerX + (u * 2 - 1) * o.halfWidth;
    const z = o.wallZ + (o.frontZ - o.wallZ) * t;
    const base = o.wallY + (o.frontY - o.wallY) * t;
    const droop = o.sag * Math.sin(Math.PI * u) * t * t;
    const ripple = o.wave * Math.sin(u * Math.PI * 6 + 0.4) * t * t;
    return [x, base - droop + ripple, z];
  };
  for (let i = 0; i < o.cols; i++) {
    const u0 = i / o.cols;
    const u1 = (i + 1) / o.cols;
    for (let j = 0; j < o.rows; j++) {
      const t0 = j / o.rows;
      const t1 = (j + 1) / o.rows;
      b.quad('cloth', point(u0, t0), point(u1, t0), point(u1, t1), point(u0, t1), [0, 1, 0]);
    }
  }
  // Scalloped front valance.
  const seam = Math.max(12, o.cols * 2);
  for (let i = 0; i < seam; i++) {
    const u0 = i / seam;
    const u1 = (i + 1) / seam;
    const top0 = point(u0, 1);
    const top1 = point(u1, 1);
    const scallop0 = Math.sin(Math.PI * ((u0 * 12) % 1));
    const scallop1 = Math.sin(Math.PI * ((u1 * 12) % 1));
    const bottom0: P3 = [top0[0], top0[1] - o.valanceDrop - o.valanceScallop * scallop0, top0[2]];
    const bottom1: P3 = [top1[0], top1[1] - o.valanceDrop - o.valanceScallop * scallop1, top1[2]];
    b.quadUv('cloth', top0, top1, bottom1, bottom0, UV_LR, [0, 0, 1]);
  }
  // Side falls so the open ends are not floating cards.
  for (const u of [0, 1]) {
    const wall = point(u, 0);
    const front = point(u, 1);
    const low: P3 = [front[0], front[1] - o.valanceDrop * 0.65, front[2]];
    b.flat('cloth', wall, front, low, [u === 0 ? -1 : 1, 0, 0]);
  }
  const x0 = o.centerX - o.halfWidth;
  const x1 = o.centerX + o.halfWidth;
  b.tube('metal', [[x0, o.frontY + 0.02, o.frontZ + 0.01], [x1, o.frontY + 0.02, o.frontZ + 0.01]], [0.018, 0.018], 6);
  for (const s of [-1, 1]) {
    const x = o.centerX + s * o.halfWidth * 0.92;
    b.tube('metal', [[x, o.wallY - 0.12, o.wallZ + 0.01], [x, o.frontY + 0.01, o.frontZ - 0.02]], [0.022, 0.018], 6);
  }
  for (let i = 0; i < o.bulbs; i++) {
    const x = x0 + 0.22 + (i * (x1 - x0 - 0.44)) / Math.max(1, o.bulbs - 1);
    b.ellipsoid('bulb', [x, o.frontY - 0.015, o.frontZ + 0.06], [0.04, 0.05, 0.04], 7, 2, 210 + i);
  }
}

// ---------------------------------------------------------------------------
// Roof (clean planes, fascia, ridge, rakes; adapted from A's addGableRoof)

const ROOF_DROP = 0.14;

interface RoofOptions {
  x0: number;
  x1: number;
  zFront: number;
  zBack: number;
  ridgeZ: number;
  eaveY: number;
  ridgeY: number;
  gutter: boolean;
  rafters: number;
}

function roofUnderY(z: number, o: RoofOptions): number {
  const eave = o.eaveY - ROOF_DROP;
  const ridge = o.ridgeY - ROOF_DROP;
  if (z >= o.ridgeZ) {
    return eave + ((o.zFront - z) / (o.zFront - o.ridgeZ)) * (ridge - eave);
  }
  return eave + ((z - o.zBack) / (o.ridgeZ - o.zBack)) * (ridge - eave);
}

function gableRoof(b: Builder, o: RoofOptions): void {
  // Two top planes.
  b.quad('roof', [o.x0, o.eaveY, o.zFront], [o.x1, o.eaveY, o.zFront], [o.x1, o.ridgeY, o.ridgeZ], [o.x0, o.ridgeY, o.ridgeZ], [0, 1, 1]);
  b.quad('roof', [o.x1, o.eaveY, o.zBack], [o.x0, o.eaveY, o.zBack], [o.x0, o.ridgeY, o.ridgeZ], [o.x1, o.ridgeY, o.ridgeZ], [0, 1, -1]);
  // Undersides, so the overhang has a real soffit.
  const eave = o.eaveY - ROOF_DROP;
  const ridge = o.ridgeY - ROOF_DROP;
  b.quad('roof', [o.x0, eave, o.zFront], [o.x1, eave, o.zFront], [o.x1, ridge, o.ridgeZ], [o.x0, ridge, o.ridgeZ], [0, -1, 0]);
  b.quad('roof', [o.x1, eave, o.zBack], [o.x0, eave, o.zBack], [o.x0, ridge, o.ridgeZ], [o.x1, ridge, o.ridgeZ], [0, -1, 0]);
  // Fascia boards.
  box(b, 'paintedWood', (o.x0 + o.x1) / 2, o.eaveY - 0.09, o.zFront + 0.03, o.x1 - o.x0, 0.18, 0.08);
  box(b, 'paintedWood', (o.x0 + o.x1) / 2, o.eaveY - 0.09, o.zBack - 0.03, o.x1 - o.x0, 0.18, 0.08);
  // Ridge cap and rake boards.
  b.tube('roof', [[o.x0, o.ridgeY + 0.02, o.ridgeZ], [o.x1, o.ridgeY + 0.02, o.ridgeZ]], [0.07, 0.07], 7);
  for (const x of [o.x0, o.x1]) {
    b.tube('paintedWood', [[x, o.eaveY, o.zFront], [x, o.ridgeY, o.ridgeZ]], [0.055, 0.05], 5);
    b.tube('paintedWood', [[x, o.eaveY, o.zBack], [x, o.ridgeY, o.ridgeZ]], [0.055, 0.05], 5);
  }
  if (o.gutter) {
    b.tube('metal', [[o.x0, o.eaveY - 0.24, o.zFront + 0.12], [o.x1, o.eaveY - 0.24, o.zFront + 0.12]], [0.075, 0.075], 8);
  }
  for (let i = 0; i < o.rafters; i++) {
    const x = o.x0 + 0.25 + ((i + 0.5) * (o.x1 - o.x0 - 0.5)) / o.rafters;
    box(b, 'timber', x, o.eaveY - 0.3, o.zFront - 0.15, 0.1, 0.13, 0.32);
  }
}

/** The plaster gable wall between the two roof planes at one end of the ridge. */
function gableEnd(
  b: Builder,
  x: number,
  zWallFront: number,
  zWallBack: number,
  o: RoofOptions,
  outward: 1 | -1,
): void {
  const topFront = roofUnderY(zWallFront, o);
  const topRidge = o.ridgeY - ROOF_DROP;
  const topBack = roofUnderY(zWallBack, o);
  const a: P3 = [x, o.eaveY, zWallFront];
  const b1: P3 = [x, topFront, zWallFront];
  const c: P3 = [x, topRidge, o.ridgeZ];
  const d: P3 = [x, topBack, zWallBack];
  const e: P3 = [x, o.eaveY, zWallBack];
  const expected: P3 = [outward, 0, 0];
  b.flat('plaster', a, b1, c, expected);
  b.flat('plaster', a, c, d, expected);
  b.flat('plaster', a, d, e, expected);
}

function chimney(b: Builder, key: Key, x: number, z: number, y0: number, y1: number): void {
  box(b, key, x, (y0 + y1) / 2, z, 0.66, y1 - y0, 0.66);
  box(b, key, x, y1, z, 0.8, 0.12, 0.8);
  box(b, 'metal', x - 0.15, y1 + 0.17, z, 0.13, 0.24, 0.13);
  box(b, 'metal', x + 0.15, y1 + 0.17, z, 0.13, 0.24, 0.13);
}

function downpipe(b: Builder, x: number, z: number, top: number, bottom: number): void {
  b.tube('metal', [[x, top, z], [x, top - 0.12, z + 0.04], [x, bottom, z + 0.04]], [0.047, 0.047, 0.04], 7);
  for (const y of [bottom + 1.2, (bottom + top) / 2, top - 0.9]) {
    box(b, 'metal', x, y, z + 0.04, 0.1, 0.08, 0.1);
  }
}

// ---------------------------------------------------------------------------
// Café

function buildCafe(b: Builder): void {
  const { x0, x1, z0, z1, eave, ridge } = PLAN.cafe;
  const plinthTop = G + 0.3;
  const shopTop = 2.95;
  const bandTop = 3.46;
  const glassZ = -0.85;
  const interiorZ = -1.86;
  const openL = -2.55;
  const openR = 2.55;

  // Stone plinth, side piers, header, back mass: the storefront is a real niche.
  mass(b, 'stone', x0 - 0.08, x1 + 0.08, z0 - 0.08, z1 + 0.08, 0.2, G, plinthTop);
  mass(b, 'plaster', x0, openL, z0, z1, 0.12, plinthTop, bandTop);
  mass(b, 'plaster', openR, x1, z0, z1, 0.12, plinthTop, bandTop);
  mass(b, 'plaster', x0, x1, z0, interiorZ - 0.04, 0.12, plinthTop, bandTop);
  box(b, 'plaster', 0, (shopTop + bandTop) / 2, (glassZ + z1) / 2, x1 - x0, bandTop - shopTop, z1 - glassZ + 0.02);

  // Storefront: floor, soffit, jambs, glazing, bulkhead, door.
  box(b, 'timber', 0, plinthTop + 0.025, (glassZ + z1) / 2, openR - openL, 0.05, z1 - glassZ);
  box(b, 'plaster', 0, shopTop - 0.04, (glassZ + z1) / 2, openR - openL, 0.08, z1 - glassZ);
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', sx * 2.56, (plinthTop + shopTop) / 2, (glassZ + z1) / 2, 0.06, shopTop - plinthTop, z1 - glassZ);
  }
  // Interior box behind the glass.
  box(b, 'plaster', 0, (plinthTop + shopTop) / 2, interiorZ - 0.04, 5.24, shopTop - plinthTop, 0.08);
  for (const sx of [-1, 1]) {
    box(b, 'plaster', sx * 2.6, (plinthTop + shopTop) / 2, (glassZ + interiorZ) / 2, 0.08, shopTop - plinthTop, interiorZ - glassZ);
  }
  box(b, 'plaster', 0, shopTop - 0.04, (glassZ + interiorZ) / 2, 5.3, 0.08, interiorZ - glassZ);
  b.quadUv(
    'interior',
    [-2.54, 0.56, interiorZ + 0.008],
    [2.54, 0.56, interiorZ + 0.0],
    [2.54, 2.86, interiorZ + 0.0],
    [-2.54, 2.86, interiorZ + 0.0],
    UV_LR,
    [0, 0, 1],
  );
  // Counter, shelf and pendant bulbs, seen through the glazing.
  box(b, 'timber', -0.5, 1.02, -1.56, 2.4, 0.9, 0.4);
  box(b, 'timber', -0.5, 0.62, -1.58, 2.44, 0.06, 0.46);
  box(b, 'metal', 0.45, 1.55, -1.56, 0.5, 0.34, 0.34);
  box(b, 'timber', -0.5, 1.95, -1.82, 3.2, 0.08, 0.2);
  for (const x of [-1.5, -0.5, 0.5]) {
    b.tube('metal', [[x, 2.9, -1.3], [x, 2.42, -1.3]], [0.012, 0.012], 5);
    b.ellipsoid('bulb', [x, 2.36, -1.3], [0.075, 0.095, 0.075], 8, 3, 230 + x);
  }

  // Glazing with a timber grid and a solid bulkhead under the shop windows.
  b.quad('glass', [-2.5, 0.93, glassZ], [1.05, 0.93, glassZ], [1.05, 2.86, glassZ], [-2.5, 2.86, glassZ], [0, 0, 1]);
  box(b, 'timber', -0.72, 0.69, glassZ + 0.02, 3.55, 0.46, 0.1);
  for (const x of [-2.5, -1.3, -0.1, 1.05]) {
    box(b, 'paintedWood', x, 1.895, glassZ + 0.06, 0.08, 1.97, 0.13);
  }
  box(b, 'paintedWood', -0.72, 2.82, glassZ + 0.06, 3.63, 0.09, 0.13);
  box(b, 'paintedWood', -0.72, 2.3, glassZ + 0.06, 3.55, 0.045, 0.09);
  box(b, 'paintedWood', -0.72, 0.96, glassZ + 0.06, 3.55, 0.07, 0.1);

  // Door: frame, leaf, transom, pull.
  const doorL = 1.35;
  const doorR = 2.35;
  for (const x of [doorL - 0.04, doorR + 0.04]) {
    box(b, 'paintedWood', x, (plinthTop + 2.45) / 2, glassZ + 0.04, 0.1, 2.45 - plinthTop, 0.14);
  }
  box(b, 'paintedWood', (doorL + doorR) / 2, 2.42, glassZ + 0.04, doorR - doorL + 0.18, 0.1, 0.14);
  box(b, 'paintedWood', (doorL + doorR) / 2, (plinthTop + 2.37) / 2, glassZ + 0.02, doorR - doorL, 2.37 - plinthTop, 0.07);
  box(b, 'timber', (doorL + doorR) / 2, 1.55, glassZ + 0.07, 0.84, 0.9, 0.03);
  box(b, 'timber', (doorL + doorR) / 2, 0.85, glassZ + 0.07, 0.84, 0.4, 0.03);
  box(b, 'glass', doorL, 2.44, glassZ + 0.01, doorR - doorL, 0.42, 0.02);
  box(b, 'metal', doorR - 0.22, 1.32, glassZ + 0.13, 0.05, 0.34, 0.05);
  box(b, 'metal', doorR - 0.27, 1.42, glassZ + 0.15, 0.16, 0.04, 0.04);
  box(b, 'stone', (doorL + doorR) / 2, G + 0.15, 0.16, 1.24, 0.3, 0.5);

  // Upper mass with a 0.15 m front skin: genuine window reveals.
  const upperBottom = bandTop;
  const upperTop = eave;
  mass(b, 'plaster', x0, x1 - 0.15, z0, z1 - 0.15, 0.15, upperBottom, upperTop);
  const frontCenter: P3 = [0, (upperBottom + upperTop) / 2, 0];
  const faceHeight = upperTop - upperBottom;
  const holeBand = 4.67;
  const holeTop = 5.97;
  const hole = 1.34;
  skinRow(b, frontCenter, FRONT, x1 - x0, -faceHeight / 2, faceHeight / 2, [-2.15, 0, 2.15], hole, holeBand - frontCenter[1], holeTop - frontCenter[1], 0.15);
  for (const cx of [-2.15, 0, 2.15]) {
    const center: P3 = [cx, 5.32, 0];
    cafeWindow(b, center, FRONT, 1.3, 1.24);
    for (const sx of [-1, 1]) {
      box(b, 'paintedWood', cx + sx * 0.815, 5.31, 0.025, 0.26, 1.24, 0.05);
      for (let i = 0; i < 4; i++) {
        box(b, 'paintedWood', cx + sx * 0.815, 4.85 + i * 0.3, 0.056, 0.22, 0.025, 0.025);
      }
    }
  }
  // Centre Juliet balcony + flower box.
  box(b, 'stone', 0, 4.61, 0.2, 1.98, 0.12, 0.8);
  for (const sx of [-1, 1]) {
    box(b, 'stone', sx * 0.72, 4.44, 0.05, 0.16, 0.3, 0.44);
    box(b, 'metal', sx * 0.94, 5.1, 0.57, 0.05, 1.0, 0.05);
  }
  for (let i = 0; i <= 8; i++) {
    const x = -0.8 + i * 0.2;
    box(b, 'metal', x, 5.12, 0.57, 0.022, 0.92, 0.022);
  }
  box(b, 'metal', 0, 5.56, 0.57, 1.96, 0.06, 0.06);
  box(b, 'metal', 0, 4.72, 0.57, 1.9, 0.04, 0.04);
  box(b, 'timber', 0, 4.84, 0.4, 1.24, 0.24, 0.24);
  for (let i = 0; i < 7; i++) {
    b.ellipsoid('canopyDeep', [-0.54 + i * 0.18, 4.97, 0.4], [0.16, 0.12, 0.15], 7, 2, 260 + i);
  }
  for (let i = 0; i < 10; i++) {
    const x = -0.5 + (i * 1.0) / 9;
    b.ellipsoid(i % 3 === 0 ? 'flowerWhite' : 'blossom', [x, 5.04 + (i % 3) * 0.03, 0.42], [0.035, 0.03, 0.035], 6, 2, 280 + i);
  }

  // Belt course and sign band. The quad's vertex order runs left→right on a
  // +z face, so U maps the canvas left edge to world left; SIGN_UV flips only V
  // to undo the canvas-texture V flip.
  box(b, 'stone', 0, upperBottom + 0.09, 0.13, 7.24, 0.18, 0.3);
  box(b, 'stone', 0, upperBottom + 0.21, 0.08, 7.1, 0.08, 0.2);
  box(b, 'timber', 0, 4.08, 0.075, 5.34, 0.94, 0.1);
  b.quadUv(
    'sign',
    [-2.6, 3.66, 0.145],
    [2.6, 3.66, 0.145],
    [2.6, 4.5, 0.145],
    [-2.6, 4.5, 0.145],
    SIGN_UV,
    [0, 0, 1],
  );
  box(b, 'timber', 0, 4.52, 0.155, 5.3, 0.05, 0.03);
  box(b, 'timber', 0, 3.64, 0.155, 5.3, 0.05, 0.03);
  for (const sx of [-1, 1]) {
    box(b, 'timber', sx * 2.62, 4.08, 0.155, 0.05, 0.9, 0.03);
  }

  // Sagging cloth awning with scalloped valance and warm hem bulbs.
  clothAwning(b, {
    centerX: 0,
    halfWidth: 2.7,
    wallZ: 0.04,
    frontZ: 1.55,
    wallY: 3.4,
    frontY: 2.85,
    sag: 0.16,
    wave: 0.03,
    valanceDrop: 0.22,
    valanceScallop: 0.06,
    cols: 22,
    rows: 6,
    bulbs: 7,
  });

  // Eave: dentils, fascia, soffit and exposed rafter tails.
  for (let i = 0; i < 15; i++) {
    box(b, 'stone', -3.36 + i * 0.48, 6.12, 0.24, 0.12, 0.12, 0.14);
  }
  const roof: RoofOptions = { x0, x1, zFront: z1 + 0.35, zBack: z0 - 0.35, ridgeZ: (z1 + z0) / 2, eaveY: eave, ridgeY: ridge, gutter: true, rafters: 14 };
  roof.ridgeZ = (roof.zFront + roof.zBack) / 2;
  gableRoof(b, roof);
  gableEnd(b, x0, z1, z0, roof, -1);
  gableEnd(b, x1, z1, z0, roof, 1);
  box(b, 'stone', 0, eave - 0.16, 0.12, 7.3, 0.16, 0.3);
  box(b, 'paintedWood', 0, eave - 0.05, 0.14, 7.4, 0.1, 0.24);
  chimney(b, 'stone', 1.9, roof.ridgeZ, 7.3, 8.5);

  // Front corner boards and quoins.
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', sx * 3.4, (upperBottom + upperTop) / 2, 0.03, 0.2, faceHeight, 0.1);
    for (let i = 0; i < 6; i++) {
      box(b, 'stone', sx * 3.36, upperBottom + 0.3 + i * 0.36, 0.06, i % 2 === 0 ? 0.32 : 0.2, 0.22, 0.13);
    }
    box(b, 'paintedWood', sx * 2.64, (plinthTop + shopTop) / 2, 0.05, 0.14, shopTop - plinthTop, 0.11);
    box(b, 'stone', sx * 2.64, plinthTop + 0.1, 0.12, 0.24, 0.2, 0.2);
  }

  // East wall on the lane: recessed side windows, door, sconce, blade sign, pipes.
  const sideCenter: P3 = [x1, (upperBottom + upperTop) / 2, (z0 + z1) / 2];
  const sideHeight = upperTop - upperBottom;
  skinRow(b, sideCenter, EAST, z1 - z0, -sideHeight / 2, sideHeight / 2, [0.7, -1.2], 1.02, 4.62 - sideCenter[1], 5.78 - sideCenter[1], 0.15, true);
  for (const local of [0.7, -1.2]) {
    cafeWindow(b, [x1, 5.2, (z0 + z1) / 2 + local], EAST, 0.96, 1.12);
  }
  box(b, 'stone', x1 - 0.05, G + 0.24, z1 + 0.02, 0.14, 0.4, z1 - z0 + 0.14);
  box(b, 'stone', x1 - 0.03, 1.38, z1 + 0.02, 0.1, 0.12, z1 - z0 + 0.08);
  // Service door.
  const doorZ = -3.25;
  box(b, 'paintedWood', x1 + 0.03, 1.52, doorZ, 0.08, 2.12, 1.06);
  box(b, 'paintedWood', x1 + 0.07, 1.5, doorZ, 0.06, 2.02, 0.92);
  box(b, 'stone', x1 + 0.05, 2.62, doorZ, 0.16, 0.14, 1.24);
  box(b, 'metal', x1 + 0.11, 1.22, doorZ + 0.32, 0.04, 0.28, 0.05);
  // Sconce, blade sign, menu board.
  box(b, 'metal', x1 + 0.06, 2.92, -1.85, 0.12, 0.2, 0.16);
  b.ellipsoid('bulb', [x1 + 0.14, 2.88, -1.85], [0.08, 0.11, 0.08], 8, 3, 320);
  box(b, 'metal', x1 + 0.06, 2.86, -0.95, 0.08, 0.5, 0.08);
  box(b, 'metal', x1 + 0.32, 3.08, -0.95, 0.56, 0.05, 0.05);
  box(b, 'timber', x1 + 0.34, 2.86, -0.95, 0.06, 0.42, 0.62);
  box(b, 'paintedWood', x1 + 0.38, 2.86, -0.95, 0.02, 0.32, 0.5);
  box(b, 'paintedWood', x1 + 0.05, 2.05, -2.2, 0.06, 0.42, 0.56);
  box(b, 'metal', x1 + 0.09, 2.05, -2.2, 0.03, 0.5, 0.64);
  downpipe(b, x1 + 0.1, 0.28, eave - 0.18, 0.3);
  downpipe(b, x1 + 0.1, z0 + 0.12, eave - 0.18, 0.3);
}

/**
 * A skin of wall panels around rectangular openings. The panels sit in front of
 * the mass face, so the opening sides are real reveal returns; used on the café
 * front and east wall.
 */
function skinRow(
  b: Builder,
  center: P3,
  basis: Basis,
  width: number,
  bottom: number,
  top: number,
  holeXs: readonly number[],
  holeWidth: number,
  bandY0: number,
  bandY1: number,
  thickness: number,
  underside = false,
): void {
  const panel = (x: number, y: number, w: number, h: number): void => {
    if (w <= 0.01 || h <= 0.01) return;
    obox(b, 'plaster', place(center, basis, x, y, -thickness / 2), basis, w, h, thickness);
  };
  panel(0, (bottom + bandY0) / 2, width, bandY0 - bottom);
  panel(0, (bandY1 + top) / 2, width, top - bandY1);
  if (underside) {
    // The café side wall already has the mass; only glazing holes need reveals.
    panel(0, (bottom + bandY0) / 2, width, Math.max(0, bandY0 - bottom));
  }
  const sorted = [...holeXs].sort((p, q) => p - q);
  let edge = -width / 2;
  for (const x of sorted) {
    const left = x - holeWidth / 2;
    const right = x + holeWidth / 2;
    panel((edge + left) / 2, (bandY0 + bandY1) / 2, left - edge, bandY1 - bandY0);
    edge = right;
  }
  panel((edge + width / 2) / 2, (bandY0 + bandY1) / 2, width / 2 - edge, bandY1 - bandY0);
}

// ---------------------------------------------------------------------------
// Neighbours: one parameterized façade, two specs

function buildNeighbourGeometry(b: Builder, spec: NeighbourSpec): void {
  const { x0, x1, z0, z1, eave, ridge, groundTop } = spec;
  const cx = (x0 + x1) / 2;
  const width = x1 - x0;
  const depth = z1 - z0;
  const shopBottom = G + 0.5;
  const openTop = groundTop - 0.5;
  const glassZ = z1 - spec.shopRecess;
  const openL = x0 + 0.55;
  const openR = x1 - 0.55;
  const doorL = spec.shopDoorX - 0.5;
  const doorR = spec.shopDoorX + 0.5;
  const winL = openL + 0.1;
  const winR = doorL - 0.18;

  mass(b, 'stone', x0 - 0.08, x1 + 0.08, z0 - 0.06, z1 + 0.08, 0.2, G, shopBottom);
  mass(b, 'plaster', x0, openL, z0, z1, 0.12, shopBottom, groundTop, false);
  mass(b, 'plaster', openR, x1, z0, z1, 0.12, shopBottom, groundTop, false);
  mass(b, 'plaster', x0, x1, z0, glassZ - 0.1, 0.12, shopBottom, groundTop);
  box(b, 'plaster', cx, groundTop - 0.25, (glassZ + z1) / 2, width, 0.5, z1 - glassZ + 0.02);
  box(b, 'stone', cx, shopBottom + 0.02, (glassZ + z1) / 2, openR - openL, 0.06, z1 - glassZ);
  box(b, 'plaster', cx, openTop - 0.04, (glassZ + z1) / 2, openR - openL, 0.08, z1 - glassZ);
  for (const x of [openL, openR]) {
    box(b, 'paintedWood', x, (shopBottom + openTop) / 2, (glassZ + z1) / 2, 0.07, openTop - shopBottom, z1 - glassZ);
  }
  // Interior volume and warm plane.
  box(b, 'plaster', cx, (shopBottom + openTop) / 2, glassZ - 0.82, openR - openL, openTop - shopBottom, 0.08);
  for (const x of [openL, openR]) {
    box(b, 'plaster', x, (shopBottom + openTop) / 2, glassZ - 0.42, 0.08, openTop - shopBottom, 0.8);
  }
  b.quadUv(
    'interior',
    [openL + 0.12, shopBottom + 0.1, glassZ - 0.78],
    [openR - 0.12, shopBottom + 0.1, glassZ - 0.78],
    [openR - 0.12, openTop - 0.1, glassZ - 0.78],
    [openL + 0.12, openTop - 0.1, glassZ - 0.78],
    UV_LR,
    [0, 0, 1],
  );
  // Glazing, bulkhead, mullions.
  b.quad('glass', [winL, shopBottom + 0.44, glassZ], [winR, shopBottom + 0.44, glassZ], [winR, openTop - 0.05, glassZ], [winL, openTop - 0.05, glassZ], [0, 0, 1]);
  // Warm shopfront plane just behind the glazing: stops the opening reading as a
  // black hole at review distance.
  b.quadUv(
    'windowGlow',
    [winL + 0.04, shopBottom + 0.5, glassZ - 0.03],
    [winR - 0.04, shopBottom + 0.5, glassZ - 0.03],
    [winR - 0.04, openTop - 0.1, glassZ - 0.03],
    [winL + 0.04, openTop - 0.1, glassZ - 0.03],
    UV_LR,
    [0, 0, 1],
  );
  box(b, 'timber', (winL + winR) / 2, shopBottom + 0.22, glassZ + 0.02, winR - winL, 0.44, 0.1);
  const panes = Math.max(2, Math.round((winR - winL) / 1.15));
  for (let i = 0; i <= panes; i++) {
    const x = winL + ((winR - winL) * i) / panes;
    box(b, 'paintedWood', x, (shopBottom + openTop) / 2, glassZ + 0.06, 0.075, openTop - shopBottom - 0.06, 0.12);
  }
  box(b, 'paintedWood', (winL + winR) / 2, openTop - 0.08, glassZ + 0.06, winR - winL, 0.08, 0.12);
  box(b, 'paintedWood', (winL + winR) / 2, shopBottom + 0.47, glassZ + 0.06, winR - winL, 0.06, 0.1);
  // Door.
  for (const x of [doorL - 0.04, doorR + 0.04]) {
    box(b, 'paintedWood', x, (shopBottom + openTop) / 2, glassZ + 0.04, 0.1, openTop - shopBottom, 0.14);
  }
  box(b, 'paintedWood', spec.shopDoorX, shopBottom + 1.05, glassZ + 0.03, doorR - doorL, 2.1, 0.07);
  box(b, 'glass', doorL, shopBottom + 2.1, glassZ + 0.01, doorR - doorL, openTop - shopBottom - 2.16, 0.02);
  box(b, 'metal', doorR - 0.18, shopBottom + 1.1, glassZ + 0.1, 0.05, 0.3, 0.05);
  box(b, 'stone', spec.shopDoorX, G + 0.15, z1 + 0.16, 1.2, 0.3, 0.44);

  // Awning and painted sign band over the shopfront.
  const awningCx = (winL + winR) / 2;
  clothAwning(b, {
    centerX: awningCx,
    halfWidth: spec.awning.halfWidth,
    wallZ: z1 + 0.02,
    frontZ: z1 + spec.awning.projection,
    wallY: openTop - 0.1,
    frontY: openTop - 0.1 - spec.awning.projection * 0.42,
    sag: 0.1,
    wave: 0.02,
    valanceDrop: 0.16,
    valanceScallop: 0.045,
    cols: 16,
    rows: 4,
    bulbs: 0,
  });
  const signW = Math.min(spec.signWidth, width - 1.3);
  box(b, 'timber', cx, groundTop - 0.25, z1 + 0.07, signW, 0.4, 0.1);
  box(b, 'paintedWood', cx, groundTop - 0.25, z1 + 0.13, signW - 0.16, 0.26, 0.03);
  box(b, 'metal', cx, groundTop - 0.06, z1 + 0.08, signW, 0.03, 0.03);
  box(b, 'metal', cx, groundTop - 0.44, z1 + 0.08, signW, 0.03, 0.03);
  // Ground pilasters at the shop opening.
  for (const x of [openL - 0.08, openR + 0.08]) {
    box(b, 'paintedWood', x, (shopBottom + openTop) / 2, z1 + 0.03, 0.15, openTop - shopBottom, 0.12);
    box(b, 'stone', x, openTop - 0.05, z1 + 0.1, 0.25, 0.12, 0.2);
  }

  // Upper mass and window rows.
  mass(b, 'plaster', x0, x1, z0, z1, 0.16, groundTop, eave);
  for (const row of spec.windowRows) {
    const y = row.bottom + row.height / 2;
    for (let i = 0; i < spec.bays; i++) {
      const x = cx + (i - (spec.bays - 1) / 2) * spec.bayPitch;
      plainWindow(b, [x, y, z1 + 0.02], FRONT, spec.windowWidth, row.height);
    }
  }
  // String course and cornice.
  box(b, 'stone', cx, groundTop + 0.09, z1 + 0.1, width + 0.1, 0.18, 0.24);
  box(b, 'stone', cx, eave - 0.22, z1 + 0.09, width + 0.06, 0.2, 0.22);
  box(b, 'paintedWood', cx, eave - 0.06, z1 + 0.11, width + 0.12, 0.12, 0.2);
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', cx + sx * (width / 2 - 0.12), (groundTop + eave) / 2, z1 + 0.03, 0.2, eave - groundTop, 0.1);
    for (let i = 0; i < 4; i++) {
      box(b, 'stone', cx + sx * (width / 2 - 0.16), groundTop + 0.5 + i * 0.72, z1 + 0.06, i % 2 === 0 ? 0.3 : 0.2, 0.22, 0.13);
    }
  }
  downpipe(b, x0 + 0.18, z1 + 0.14, eave - 0.2, 0.3);

  // Pitched roof, gables, chimney.
  const roof: RoofOptions = {
    x0,
    x1,
    zFront: z1 + 0.35,
    zBack: z0 - 0.35,
    ridgeZ: (z1 + z0) / 2,
    eaveY: eave,
    ridgeY: ridge,
    gutter: true,
    rafters: 10,
  };
  roof.ridgeZ = (roof.zFront + roof.zBack) / 2;
  gableRoof(b, roof);
  gableEnd(b, x0, z1, z0, roof, -1);
  gableEnd(b, x1, z1, z0, roof, 1);
  chimney(b, 'stone', cx + 1.5, roof.ridgeZ, ridge - 0.45, ridge + 0.8);

  // Visible lane (west, -x) side wall for the right neighbour: frames, door,
  // pipe. The lane sits at x0, so this is the wall the review camera sees.
  if (spec.side) {
    const sx = x0 - 0.02;
    box(b, 'stone', x0, 1.36, (z0 + z1) / 2, 0.1, 0.12, depth);
    for (const z of spec.side.windows) {
      plainWindow(b, [sx, 4.02, z], WEST, 0.9, 0.76);
    }
    box(b, 'paintedWood', sx - 0.01, 1.52, spec.side.doorZ, 0.08, 2.1, 0.96);
    box(b, 'stone', sx - 0.02, 2.62, spec.side.doorZ, 0.14, 0.14, 1.16);
    box(b, 'metal', sx - 0.08, 1.22, spec.side.doorZ + 0.3, 0.04, 0.28, 0.05);
    downpipe(b, sx - 0.06, z1 - 0.2, eave - 0.2, 0.3);
  }
}

function buildNeighbour(ctx: C2Context, spec: NeighbourSpec): void {
  const b = ctx.builder();
  buildNeighbourGeometry(b, spec);
  const tints: MaterialTints = {
    plaster: { diffuse: spec.plaster },
    stone: { diffuse: spec.stone },
    // The corner neighbour's timberwork was reading near-black at review
    // distance; lift it into the sage family instead of a dark blue-green.
    paintedWood: { diffuse: spec.id === 'right' ? [0.46, 0.54, 0.49] : spec.trim },
  };
  ctx.add(b.build(ctx.stage, ctx.variant(tints), `c2-architecture-${spec.id}`), `c2-architecture-${spec.id}`);
}

// ---------------------------------------------------------------------------
// Party wall, side lane walls and gate, service court

function buildLaneWalls(b: Builder): void {
  const court = PLAN.court;
  const cafe = PLAN.cafe;

  // Party wall between the café and the left terrace.
  mass(b, 'stone', -3.9, -3.5, cafe.z0, -0.3, 0.12, G, G + 0.6);
  mass(b, 'plaster', -3.9, -3.5, cafe.z0, -0.3, 0.12, G + 0.6, 6.9, false);
  box(b, 'stone', -3.7, 6.98, (cafe.z0 - 0.3) / 2, 0.5, 0.16, Math.abs(cafe.z0 + 0.3));

  // Courtyard wall continuing the café east wall behind the building.
  box(b, 'stone', 3.56, G + 0.3, (cafe.z0 + court.z0) / 2, 0.14, 0.6, cafezLength(cafe.z0, court.z0));
  box(b, 'plaster', 3.56, (G + 0.6 + 2.8) / 2, (cafe.z0 + court.z0) / 2, 0.12, 2.2, Math.abs(cafe.z0 - court.z0));
  box(b, 'stone', 3.56, 2.86, (cafe.z0 + court.z0) / 2, 0.22, 0.12, Math.abs(cafe.z0 - court.z0));
  // Service door in the courtyard wall.
  box(b, 'timber', 3.63, 1.4, -6.2, 0.06, 2.1, 0.96);
  box(b, 'paintedWood', 3.66, 1.4, -6.2, 0.03, 1.9, 0.8);
  box(b, 'stone', 3.62, 2.52, -6.2, 0.16, 0.14, 1.16);
  box(b, 'metal', 3.69, 1.2, -5.85, 0.04, 0.26, 0.05);

  // Back wall and gate at z = -7.5.
  box(b, 'stone', (court.x0 + court.x1) / 2, G + 0.4, court.z0 - 0.07, court.x1 - court.x0, 0.8, 0.14);
  box(b, 'plaster', (court.x0 + court.x1) / 2, (G + 0.8 + 3.8) / 2, court.z0 - 0.07, court.x1 - court.x0, 3.8 - G - 0.8, 0.14);
  box(b, 'stone', (court.x0 + court.x1) / 2, 3.86, court.z0 - 0.08, court.x1 - court.x0 + 0.12, 0.16, 0.22);
  box(b, 'stone', (court.x0 + court.x1) / 2, 2.96, court.z0 + 0.02, court.x1 - court.x0, 0.12, 0.1);
  // Gate: timber planks, rails, hinges, ring pull.
  const gateL = 4.9;
  const gateR = 6.5;
  for (let i = 0; i < 6; i++) {
    const x = gateL + 0.16 + i * 0.26;
    box(b, 'timber', x, 1.42, court.z0 + 0.02, 0.24, 2.44, 0.07);
  }
  box(b, 'timber', (gateL + gateR) / 2, 0.62, court.z0 + 0.06, gateR - gateL, 0.14, 0.06);
  box(b, 'timber', (gateL + gateR) / 2, 2.28, court.z0 + 0.06, gateR - gateL, 0.14, 0.06);
  box(b, 'stone', (gateL + gateR) / 2, 2.72, court.z0 - 0.02, gateR - gateL + 0.34, 0.18, 0.3);
  for (const x of [gateL - 0.06, gateR + 0.06]) {
    box(b, 'timber', x, 1.42, court.z0 - 0.02, 0.14, 2.6, 0.16);
  }
  box(b, 'metal', gateR - 0.22, 1.42, court.z0 + 0.1, 0.05, 0.3, 0.03);
  box(b, 'metal', gateL + 0.2, 2.12, court.z0 + 0.1, 0.8, 0.05, 0.03);
  box(b, 'metal', gateL + 0.2, 0.58, court.z0 + 0.1, 0.8, 0.05, 0.03);

  // Court east wall closes the space behind the right neighbour.
  box(b, 'plaster', court.x1 - 0.06, (G + 3.1) / 2, (court.z0 + -6.0) / 2, 0.12, 3.1 - G, Math.abs(court.z0 + 6.0));
  box(b, 'stone', court.x1 - 0.06, G + 0.34, (court.z0 + -6.0) / 2, 0.16, 0.56, Math.abs(court.z0 + 6.0));
  box(b, 'stone', court.x1 - 0.06, 3.1, (court.z0 + -6.0) / 2, 0.22, 0.12, Math.abs(court.z0 + 6.0));
  downpipe(b, court.x1 - 0.16, court.z0 + 0.15, 3.4, 0.3);

  // Wall lamp bracket over the gate.
  b.tube('metal', [[5.7, 2.86, court.z0 + 0.02], [5.7, 3.1, court.z0 + 0.02], [5.7, 3.1, court.z0 + 0.34]], [0.03, 0.03, 0.025], 5);
  box(b, 'metal', 5.7, 3.02, court.z0 + 0.34, 0.24, 0.06, 0.24);
  b.ellipsoid('bulb', [5.7, 2.94, court.z0 + 0.34], [0.08, 0.11, 0.08], 8, 3, 340);
}

function cafezLength(a: number, b: number): number {
  return Math.abs(a - b);
}

// ---------------------------------------------------------------------------
// Background fabric A/B/C: muted masses that close the view, no hero detail

function buildBackground(b: Builder): void {
  for (const fabric of PLAN.fabric) {
    const { x0, x1, z0, z1, eave, ridge, bays } = fabric;
    const cx = (x0 + x1) / 2;
    const width = x1 - x0;
    mass(b, 'stone', x0 - 0.08, x1 + 0.08, z0 - 0.06, z1 + 0.08, 0.24, G, G + 0.7);
    mass(b, 'plaster', x0, x1, z0, z1, 0.3, G + 0.7, eave);
    for (let row = 0; row < 2; row++) {
      const y = eave - 1.1 - row * 1.5;
      for (let i = 0; i < bays; i++) {
        const x = cx + (i - (bays - 1) / 2) * (width / (bays + 0.4));
        plainWindow(b, [x, y, z1 + 0.02], FRONT, 0.82, 1.05);
      }
    }
    box(b, 'stone', cx, eave - 0.2, z1 + 0.06, width + 0.06, 0.16, 0.2);
    const roof: RoofOptions = {
      x0,
      x1,
      zFront: z1 + 0.3,
      zBack: z0 - 0.3,
      ridgeZ: (z1 + z0) / 2,
      eaveY: eave,
      ridgeY: ridge,
      gutter: false,
      rafters: 0,
    };
    roof.ridgeZ = (roof.zFront + roof.zBack) / 2;
    gableRoof(b, roof);
    gableEnd(b, x0, z1, z0, roof, -1);
    gableEnd(b, x1, z1, z0, roof, 1);
  }
}

// ---------------------------------------------------------------------------
// Entry point

export function build(ctx: C2Context): void {
  // Café: the only variant with the generated sign texture.
  const cafeBuilder = ctx.builder();
  buildCafe(cafeBuilder);
  const cafeMaterials = ctx.variant({
    plaster: { diffuse: [0.95, 0.9, 0.8] },
    stone: { diffuse: [0.8, 0.77, 0.72] },
  });
  paintSign(ctx.stage, cafeMaterials.sign, ctx.light);
  ctx.add(cafeBuilder.build(ctx.stage, cafeMaterials, 'c2-architecture-cafe'), 'c2-architecture-cafe');

  // Lane walls and gate share the café plaster/stone family.
  const laneBuilder = ctx.builder();
  buildLaneWalls(laneBuilder);
  ctx.add(
    laneBuilder.build(
      ctx.stage,
      ctx.variant({ plaster: { diffuse: [0.9, 0.86, 0.79] }, stone: { diffuse: [0.8, 0.77, 0.72] } }),
      'c2-architecture-landscape',
    ),
    'c2-architecture-landscape',
  );

  buildNeighbour(ctx, NEIGHBOUR_VARIANTS.left);
  buildNeighbour(ctx, NEIGHBOUR_VARIANTS.right);

  const backgroundBuilder = ctx.builder();
  buildBackground(backgroundBuilder);
  ctx.add(
    backgroundBuilder.build(
      ctx.stage,
      ctx.variant({
        plaster: { diffuse: [0.6, 0.58, 0.55] },
        stone: { diffuse: [0.56, 0.54, 0.51] },
        paintedWood: { diffuse: [0.32, 0.34, 0.33] },
        roof: { diffuse: [0.6, 0.62, 0.66] },
      }),
      'c2-architecture-background',
    ),
    'c2-architecture-background',
  );
}
