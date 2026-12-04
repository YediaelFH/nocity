/**
 * Temporary local WebGL2 review scene for the C2-hybrid district plan.
 *
 * Not the production scene and not imported by the app: it exists so the
 * composition lead can export a top-down plan render and matched gameplay
 * renders from `review.html`. It replays the proven `place/ground.ts` `Box[]`
 * builders through the C2 material family, then builds credible non-voxel
 * masses from the contract-shaped `PlacePlan`.
 */
import { BoundingBox, Color, Entity, Vec3 } from 'playcanvas';
import { fnv1a32 } from '../../../core/hash';
import { mulberry32 } from '../../../core/prng';
import { PLATE } from '../../layout';
import { canalWaterQuads } from '../../place/ground';
import { SliceBuilder } from '../../slice/cAssets';
import type { BuiltSlice, MaterialKey, SliceMaterials } from '../../slice/cAssets';
import { cloneMaterials, createC2Materials } from '../../slice/c2/materials';
import { Stage } from '../../stage';
import { ACCENT_TINTS, PALETTE_TINTS } from '../contract';
import type { BuildingSpec, PlacePlan } from '../contract';
import { designSurface } from '../integration/materials';
import { meshesToEntity } from '../integration/meshes';
import { buildPlacePlan } from './district';
import { buildProductionGround, buildProductionKerbs } from './ground';

export type ReviewLight = 'neutral' | 'warm';

/** Literal review poses. These are review-only and never enter `PlacePlan`. */
const POSES = {
  overview: { eye: [36, 40, 62], target: [-4, 2, -6], fov: 40, near: 0.1, far: 300 },
  street: { eye: [12.5, 4.6, 15.2], target: [0, 2.6, 0], fov: 42, near: 0.1, far: 200 },
  route: { eye: [14, 4.2, 4.7], target: [-20, 2.2, 4.7], fov: 44, near: 0.1, far: 300 },
  plaza: { eye: [14.5, 3.4, 10.8], target: [9.6, 1.2, 3.6], fov: 44, near: 0.1, far: 300 },
  pocket: { eye: [11.5, 3.0, 9.4], target: [9.8, 1.1, 3.8], fov: 45, near: 0.1, far: 300 },
  cafe: { eye: [5.2, 3.2, 8.2], target: [0, 2.4, 0.2], fov: 40, near: 0.1, far: 300 },
  apartment: { eye: [-27.5, 4.4, 9.8], target: [-33.3, 3.6, -2.5], fov: 40, near: 0.1, far: 300 },
  canal: { eye: [12.8, 3.4, 9.4], target: [16.8, 1.2, 5.4], fov: 44, near: 0.1, far: 300 },
  // Deliberate low-angle tower pose: the eye is below the target.
  landmark: { eye: [10, 5.5, 24], target: [20, 9, -32], fov: 42, near: 0.1, far: 300 },
  plan: { eye: [0, 84, 2], target: [0, 0, -2], fov: 38, near: 0.1, far: 300 },
  topdown: { eye: [0, 40, 1.5], target: [0, 0, -1.5], fov: 35, near: 0.1, far: 200 },
} as const;

type AnchorName = keyof typeof POSES;
const ANCHOR_NAMES = Object.keys(POSES) as AnchorName[];

export interface ReviewSceneOptions {
  light: ReviewLight;
  anchor: string;
}

export interface ReviewSceneHandle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
  anchors: string[];
  showAnchor(id: string): void;
}

type P3 = readonly [number, number, number];
type Key = MaterialKey;

const GROUND = PLATE;
const UV4 = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;
// Canvas textures are V-flipped on the +z quad path; the café sign flips V.
const SIGN_UV = [
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
] as const;

// ---------------------------------------------------------------------------
// Small geometry helpers
// ---------------------------------------------------------------------------

function slab(b: SliceBuilder, key: Key, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void {
  b.box(key, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [x1 - x0, y1 - y0, z1 - z0]);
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

function mass(
  b: SliceBuilder,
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

function mix(a: readonly [number, number, number], c: readonly [number, number, number], t: number): [number, number, number] {
  return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
}

function hashSeed(id: string): number {
  return fnv1a32(id);
}

// ---------------------------------------------------------------------------
// Ground replay from the proven pure builders
// ---------------------------------------------------------------------------

function addWater(b: SliceBuilder, plan: PlacePlan): void {
  const canal = plan.canal;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < canal.points.length; i++) {
    const point = canal.points[i]!;
    const width = canal.widths[Math.min(i, canal.widths.length - 1)] ?? 3.2;
    minX = Math.min(minX, point.x - width / 2);
    maxX = Math.max(maxX, point.x + width / 2);
    minZ = Math.min(minZ, point.z);
    maxZ = Math.max(maxZ, point.z);
  }
  slab(b, 'water', minX, maxX, minZ, maxZ, canal.waterY - 1.4, canal.waterY);
  // Surface quads also carry the material into any future curved segment.
  for (const quad of canalWaterQuads(canal)) {
    if (quad.length < 4) continue;
    const p = quad.map((q) => [q.x, canal.waterY + 0.005, q.z] as P3);
    b.flat('water', p[0]!, p[1]!, p[2]!, [0, 1, 0]);
    b.flat('water', p[0]!, p[2]!, p[3]!, [0, 1, 0]);
  }
}

function waterBounds(plan: PlacePlan): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < plan.canal.points.length; i++) {
    const point = plan.canal.points[i]!;
    const width = plan.canal.widths[Math.min(i, plan.canal.widths.length - 1)] ?? 3.2;
    minX = Math.min(minX, point.x - width / 2);
    maxX = Math.max(maxX, point.x + width / 2);
    minZ = Math.min(minZ, point.z);
    maxZ = Math.max(maxZ, point.z);
  }
  return { minX, maxX, minZ, maxZ };
}

/** Stone banks, water-edge railings and the primary-street arch bridge. */
function addCanalWorks(b: SliceBuilder, plan: PlacePlan): void {
  const water = waterBounds(plan);
  const bank = plan.canal.bankWidth;
  const bankTop = PLATE + 0.24;
  const base = plan.canal.waterY - 1.4;
  for (const [x0, x1] of [
    [water.minX - bank, water.minX],
    [water.maxX, water.maxX + bank],
  ] as const) {
    slab(b, 'stone', x0, x1, water.minZ, water.maxZ, base, bankTop);
    slab(b, 'stone', x0 - 0.04, x1 + 0.04, water.minZ, water.maxZ, bankTop, bankTop + 0.06);
  }
  // Railings on the promenade and towpath edges.
  for (const x of [water.minX - 0.1, water.maxX + 0.1]) {
    for (let z = -12; z <= 12; z += 2.5) {
      b.box('metal', [x, bankTop + 0.5, z], [0.06, 1.0, 0.06]);
    }
    b.tube('metal', [[x, bankTop + 1.0, -12], [x, bankTop + 1.0, 12]], [0.04, 0.04], 6);
  }
  // Arch bridge at the primary street.
  const crossing = plan.ground.crossings.find((item) => item.kind === 'bridge');
  if (!crossing) return;
  const deckBottom = crossing.deckY - 0.16;
  slab(b, 'stone', crossing.x0, crossing.x1, crossing.z0, crossing.z1, deckBottom, crossing.deckY);
  for (const z of [crossing.z0, crossing.z1 - 0.24]) {
    slab(b, 'stone', crossing.x0, crossing.x1, z, z + 0.24, crossing.deckY, crossing.deckY + 1.0);
  }
  for (const x of [crossing.x0 + 0.45, crossing.x1 - 0.45]) {
    slab(b, 'stone', x - 0.25, x + 0.25, crossing.z0 + 0.2, crossing.z1 - 0.2, base, deckBottom);
  }
  // Shallow arch ring on both faces so the bridge has a profile.
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const x = crossing.x0 + 0.45 + (crossing.x1 - crossing.x0 - 0.9) * t;
    const drop = Math.sin(t * Math.PI) * 0.5;
    for (const z of [crossing.z0 - 0.02, crossing.z1 - 0.14]) {
      slab(b, 'stone', x - 0.4, x + 0.4, z, z + 0.12, deckBottom - 0.55 - drop, deckBottom - 0.1);
    }
  }
}

// ---------------------------------------------------------------------------
// Building masses
// ---------------------------------------------------------------------------

interface Tints {
  plaster: [number, number, number];
  stone: [number, number, number];
  paintedWood: [number, number, number];
  roof: [number, number, number];
}

function tintsFor(spec: BuildingSpec): Tints {
  const palette = PALETTE_TINTS[spec.palette] ?? PALETTE_TINTS[4]!;
  const accent = ACCENT_TINTS[spec.accent] ?? ACCENT_TINTS[0]!;
  return {
    plaster: [palette[0], palette[1], palette[2]] as [number, number, number],
    stone: mix([0.74, 0.71, 0.66], palette, 0.22),
    paintedWood: [accent[0] * 0.8, accent[1] * 0.8, accent[2] * 0.8],
    roof: mix([0.34, 0.37, 0.42], palette, 0.1),
  };
}

function frontWindow(b: SliceBuilder, cx: number, cy: number, z: number, w: number, h: number): void {
  b.box('windowGlow', [cx, cy, z - 0.02], [w - 0.02, h - 0.02, 0.03]);
  b.box('glass', [cx, cy, z + 0.02], [w - 0.08, h - 0.08, 0.04]);
  for (const sx of [-1, 1]) b.box('paintedWood', [cx + sx * (w / 2 - 0.03), cy, z + 0.05], [0.07, h, 0.08]);
  for (const sy of [-1, 1]) b.box('paintedWood', [cx, cy + sy * (h / 2 - 0.03), z + 0.05], [w - 0.02, 0.07, 0.08]);
  b.box('paintedWood', [cx, cy, z + 0.06], [0.04, h - 0.08, 0.05]);
  b.box('stone', [cx, cy - h / 2 - 0.07, z + 0.07], [w + 0.26, 0.11, 0.22]);
  b.box('stone', [cx, cy + h / 2 + 0.06, z + 0.04], [w + 0.26, 0.09, 0.18]);
}

function sideWindow(b: SliceBuilder, x: number, cy: number, cz: number, w: number, h: number, dir: 1 | -1): void {
  const dx = x + dir * 0.02;
  b.box('windowGlow', [dx, cy, cz], [0.03, h - 0.02, w - 0.02]);
  b.box('glass', [dx + dir * 0.02, cy, cz], [0.04, h - 0.08, w - 0.08]);
  for (const sz of [-1, 1]) b.box('paintedWood', [dx + dir * 0.05, cy, cz + sz * (w / 2 - 0.03)], [0.08, h, 0.07]);
  b.box('stone', [dx + dir * 0.07, cy - h / 2 - 0.07, cz], [0.22, 0.11, w + 0.26]);
}

function addStorefront(b: SliceBuilder, spec: BuildingSpec, x0: number, x1: number, z1: number, plinthTop: number, groundTop: number): void {
  const cx = (x0 + x1) / 2;
  const openW = Math.min(x1 - x0 - 1.8, 4.4);
  const bottom = plinthTop + 0.04;
  const top = groundTop - 0.62;
  const cy = (bottom + top) / 2;
  const half = openW / 2;
  // Recess: warm interior, glow, then glazing.
  b.box('interior', [cx, cy, z1 - 0.5], [openW, top - bottom, 0.05]);
  b.box('windowGlow', [cx, cy, z1 - 0.28], [openW - 0.1, top - bottom - 0.06, 0.04]);
  b.box('windowGlow', [cx, cy, z1 - 0.06], [openW - 0.12, top - bottom - 0.1, 0.04]);
  // Mullions, bulkhead and jambs.
  b.box('timber', [cx, bottom + 0.24, z1 - 0.02], [openW, 0.48, 0.09]);
  for (let i = 0; i <= 3; i++) {
    b.box('paintedWood', [cx - half + (openW * i) / 3, cy, z1 + 0.02], [0.07, top - bottom, 0.11]);
  }
  b.box('paintedWood', [cx, top + 0.01, z1 + 0.02], [openW, 0.09, 0.11]);
  for (const sx of [-1, 1]) {
    b.box('paintedWood', [cx + sx * (half + 0.05), cy, z1 + 0.02], [0.12, top - bottom, 0.13]);
  }
  // Door on the right third.
  const doorX = cx + half * 0.55;
  b.box('paintedWood', [doorX, (bottom + top) / 2, z1 + 0.04], [0.94, top - bottom, 0.1]);
  b.box('glass', [doorX, (bottom + top) / 2, z1 + 0.1], [0.74, top - bottom - 0.2, 0.03]);
  b.box('metal', [doorX + 0.32, cy, z1 + 0.14], [0.05, 0.28, 0.05]);
  // Sign band. The café keeps the generated sign texture.
  const signY = groundTop - 0.38;
  b.box('timber', [cx, signY, z1 + 0.06], [openW + 0.8, 0.46, 0.1]);
  if (spec.style === 'cafe') {
    b.quadUv(
      'sign',
      [cx - openW / 2 - 0.25, signY - 0.17, z1 + 0.13],
      [cx + openW / 2 + 0.25, signY - 0.17, z1 + 0.13],
      [cx + openW / 2 + 0.25, signY + 0.17, z1 + 0.13],
      [cx - openW / 2 - 0.25, signY + 0.17, z1 + 0.13],
      SIGN_UV,
      [0, 0, 1],
    );
  } else {
    b.box('paintedWood', [cx, signY, z1 + 0.12], [openW + 0.5, 0.28, 0.04]);
  }
  // Cloth awning.
  if (spec.features.includes('awning')) {
    const wallZ = z1 + 0.06;
    const frontZ = z1 + 0.95;
    const wallY = groundTop - 0.62;
    const frontY = wallY - 0.42;
    const cols = 6;
    for (let i = 0; i < cols; i++) {
      const u0 = i / cols;
      const u1 = (i + 1) / cols;
      const xA = cx - half - 0.2 + (openW + 0.4) * u0;
      const xB = cx - half - 0.2 + (openW + 0.4) * u1;
      b.quad('cloth', [xA, wallY, wallZ], [xB, wallY, wallZ], [xB, frontY, frontZ], [xA, frontY, frontZ], [0, 1, 1]);
      b.quad('cloth', [xA, frontY, frontZ], [xB, frontY, frontZ], [xB, frontY - 0.2, frontZ], [xA, frontY - 0.2, frontZ], [0, 0, 1]);
    }
    b.tube('metal', [[cx - half, frontY, frontZ], [cx + half, frontY, frontZ]], [0.02, 0.02], 6);
    for (let i = 0; i < 5; i++) {
      const x = cx - half + (openW * i) / 4;
      b.ellipsoid('bulb', [x, frontY - 0.06, frontZ + 0.04], [0.04, 0.05, 0.04], 6, 2, 210 + i);
    }
  }
}

function addBalcony(b: SliceBuilder, cx: number, y: number, z: number, width: number): void {
  b.box('stone', [cx, y, z + 0.35], [width, 0.12, 0.72]);
  b.box('stone', [cx, y - 0.16, z + 0.12], [width - 0.2, 0.2, 0.24]);
  for (const sx of [-1, 1]) b.box('metal', [cx + sx * (width / 2 - 0.06), y + 0.48, z + 0.68], [0.05, 0.9, 0.05]);
  for (let i = 0; i <= 8; i++) {
    b.box('metal', [cx - width / 2 + (width * i) / 8, y + 0.46, z + 0.68], [0.025, 0.86, 0.025]);
  }
  b.box('metal', [cx, y + 0.9, z + 0.68], [width, 0.06, 0.06]);
  b.box('timber', [cx, y + 0.24, z + 0.5], [width * 0.65, 0.24, 0.26]);
  for (let i = 0; i < 6; i++) {
    b.ellipsoid('blossom', [cx - width * 0.3 + (width * 0.6 * i) / 5, y + 0.38, z + 0.5], [0.09, 0.07, 0.09], 7, 2, 270 + i);
  }
}

function addFlowerBox(b: SliceBuilder, cx: number, y: number, z: number, width: number): void {
  b.box('timber', [cx, y, z], [width, 0.2, 0.24]);
  for (let i = 0; i < 5; i++) {
    b.ellipsoid('blossom', [cx - width / 2 + (width * i) / 4, y + 0.14, z], [0.09, 0.07, 0.09], 7, 2, 300 + i);
  }
}

function addRoof(b: SliceBuilder, spec: BuildingSpec, x0: number, x1: number, z0: number, z1: number): void {
  const eave = spec.height;
  const ridge = spec.ridge;
  const ov = 0.38;
  const rf = z1 + ov;
  const rb = z0 - ov;
  switch (spec.roof) {
    case 'hip': {
      const inset = Math.min((x1 - x0) * 0.26, 2.2);
      const rz = (rf + rb) / 2;
      b.quad('roof', [x0 - ov, eave, rf], [x1 + ov, eave, rf], [x1 - inset, ridge, rz], [x0 + inset, ridge, rz], [0, 1, 1]);
      b.quad('roof', [x1 + ov, eave, rb], [x0 - ov, eave, rb], [x0 + inset, ridge, rz], [x1 - inset, ridge, rz], [0, 1, -1]);
      b.flat('roof', [x0 - ov, eave, rf], [x0 + inset, ridge, rz], [x0 - ov, eave, rb], [-1, 0.2, 0]);
      b.flat('roof', [x1 + ov, eave, rb], [x1 - inset, ridge, rz], [x1 + ov, eave, rf], [1, 0.2, 0]);
      b.tube('roof', [[x0 + inset, ridge + 0.02, rz], [x1 - inset, ridge + 0.02, rz]], [0.06, 0.06], 6);
      break;
    }
    case 'mansard': {
      const rise = Math.min(1.5, Math.max(0.6, ridge - eave));
      const inset = Math.min(0.7, (z1 - z0) * 0.2);
      b.extrudeX(
        'roof',
        [
          [rf, eave],
          [rf - inset, eave + rise],
          [rb + inset, eave + rise],
          [rb, eave],
        ] as const,
        x0 - ov,
        x1 + ov,
      );
      slab(b, 'roof', x0 - ov, x1 + ov, rb + inset, rf - inset, eave + rise, eave + rise + 0.08);
      b.box('stone', [(x0 + x1) / 2, eave + rise + 0.14, rf - inset], [x1 - x0 + ov * 2, 0.12, 0.16]);
      break;
    }
    case 'flat':
    case 'terrace': {
      slab(b, 'roof', x0 - 0.05, x1 + 0.05, z0 - 0.05, z1 + 0.05, eave, eave + 0.1);
      const ph = 0.62;
      slab(b, 'stone', x0 - 0.1, x1 + 0.1, z1 - 0.16, z1 + 0.1, eave, eave + ph);
      slab(b, 'stone', x0 - 0.1, x1 + 0.1, z0 - 0.1, z0 + 0.16, eave, eave + ph);
      slab(b, 'stone', x0 - 0.1, x0 + 0.16, z0, z1, eave, eave + ph);
      slab(b, 'stone', x1 - 0.16, x1 + 0.1, z0, z1, eave, eave + ph);
      if (spec.features.includes('roof-terrace')) {
        for (let i = 0; i < 4; i++) {
          const x = x0 + 0.7 + ((x1 - x0 - 1.4) * i) / 3;
          b.cylinder('timber', x, z0 + 0.8, eave + 0.1, eave + 0.34, 0.18, 0.2, 10);
          b.ellipsoid('canopyDeep', [x, eave + 0.55, z0 + 0.8], [0.3, 0.26, 0.3], 8, 3, 400 + i);
        }
      }
      break;
    }
    default: {
      const rz = (rf + rb) / 2;
      b.quad('roof', [x0 - ov, eave, rf], [x1 + ov, eave, rf], [x1 + ov, ridge, rz], [x0 - ov, ridge, rz], [0, 1, 1]);
      b.quad('roof', [x1 + ov, eave, rb], [x0 - ov, eave, rb], [x0 - ov, ridge, rz], [x1 + ov, ridge, rz], [0, 1, -1]);
      b.flat('plaster', [x0 - ov, eave, rf], [x0 - ov, ridge, rz], [x0 - ov, eave, rb], [-1, 0, 0]);
      b.flat('plaster', [x1 + ov, eave, rb], [x1 + ov, ridge, rz], [x1 + ov, eave, rf], [1, 0, 0]);
      b.tube('roof', [[x0 - ov, ridge + 0.02, rz], [x1 + ov, ridge + 0.02, rz]], [0.07, 0.07], 6);
      b.box('paintedWood', [(x0 + x1) / 2, eave - 0.08, rf + 0.02], [x1 - x0 + ov * 2, 0.16, 0.08]);
      break;
    }
  }
  // Chimneys on taller roofs.
  if (spec.height > 5.5 && spec.roof !== 'flat' && spec.roof !== 'terrace') {
    const cx = x0 + (x1 - x0) * (0.28 + (hashSeed(spec.id) % 30) / 100);
    const cz = (z0 + z1) / 2 + (hashSeed(spec.id) % 2 === 0 ? 0.5 : -0.5);
    const top = ridge + 0.5;
    b.box('stone', [cx, ridge - 0.15, cz], [0.6, 1.2, 0.6]);
    b.box('stone', [cx, top, cz], [0.72, 0.12, 0.72]);
  }
}

const SIDE_FACING: Record<string, 1 | -1> = {
  cafe: 1,
  'right-neighbour': -1,
  'apartment-west': -1,
  'north-terrace-east': -1,
};

function buildBuilding(b: SliceBuilder, spec: BuildingSpec): void {
  const x0 = spec.x - spec.width / 2;
  const x1 = spec.x + spec.width / 2;
  const z0 = spec.z - spec.depth / 2;
  const z1 = spec.z + spec.depth / 2;
  const plinthTop = GROUND + 0.55;
  const groundTop = GROUND + 3.0;
  const upperFront = z1 - spec.setback;

  mass(b, 'stone', x0 - 0.06, x1 + 0.06, z0 - 0.06, z1 + 0.06, 0.2, GROUND, plinthTop);
  mass(b, 'plaster', x0, x1, z0, z1, 0.13, plinthTop, groundTop);
  if (spec.setback > 0.02) {
    slab(b, 'stone', x0, x1, upperFront, z1, groundTop, groundTop + 0.12);
  }
  mass(b, 'plaster', x0, x1, z0, upperFront, 0.13, groundTop, spec.height);
  b.box('stone', [(x0 + x1) / 2, groundTop + 0.06, upperFront + 0.04], [x1 - x0 + 0.08, 0.16, 0.22]);

  const storefront = spec.features.includes('storefront');
  if (storefront) {
    addStorefront(b, spec, x0, x1, z1, plinthTop, groundTop);
  } else {
    // A plain door and two ground-floor windows.
    const doorX = x0 + 1.1;
    b.box('paintedWood', [doorX, plinthTop + 1.1, z1 + 0.03], [1.0, 2.2, 0.1]);
    b.box('timber', [doorX, plinthTop + 1.05, z1 + 0.1], [0.8, 2.0, 0.04]);
    b.box('stone', [doorX, plinthTop + 2.28, z1 + 0.08], [1.24, 0.14, 0.2]);
    for (const dx of [2.2, 3.7]) {
      if (x0 + dx + 0.6 > x1) continue;
      frontWindow(b, x0 + dx, plinthTop + 1.55, z1 + 0.02, 1.0, 1.3);
    }
  }

  const upperH = spec.height - groundTop;
  const upperFloors = Math.max(1, spec.floors - 1);
  const cols = Math.max(2, Math.round((x1 - x0) / 2.5));
  const storeyH = upperH / upperFloors;
  for (let row = 0; row < upperFloors; row++) {
    const cy = groundTop + storeyH * (row + 0.55);
    const h = Math.min(1.35, storeyH * 0.56);
    for (let col = 0; col < cols; col++) {
      const cx = x0 + ((col + 0.5) * (x1 - x0)) / cols;
      const w = Math.min(1.15, ((x1 - x0) / cols) * 0.62);
      frontWindow(b, cx, cy, upperFront + 0.02, w, h);
      if (spec.features.includes('shutters') && (col + row) % 2 === 0) {
        b.box('paintedWood', [cx - w / 2 - 0.12, cy, upperFront + 0.08], [0.22, h, 0.06]);
        b.box('paintedWood', [cx + w / 2 + 0.12, cy, upperFront + 0.08], [0.22, h, 0.06]);
      }
      if (spec.features.includes('flower-box') && row === upperFloors - 1 && col % 2 === 0) {
        addFlowerBox(b, cx, cy - h / 2 - 0.2, upperFront + 0.18, w + 0.15);
      }
    }
    if (spec.features.includes('balcony') && row === Math.floor(upperFloors / 2)) {
      addBalcony(b, (x0 + x1) / 2, cy - h / 2 - 0.08, upperFront, Math.min(2.2, (x1 - x0) * 0.5));
    }
    if (spec.features.includes('bay') && row === 0) {
      const cx = (x0 + x1) / 2;
      b.box('plaster', [cx, cy, upperFront + 0.3], [1.6, h + 0.5, 0.6]);
      b.box('glass', [cx, cy, upperFront + 0.62], [1.2, h, 0.04]);
      b.box('stone', [cx, cy + h / 2 + 0.34, upperFront + 0.36], [1.8, 0.1, 0.7]);
    }
  }

  // Cornice.
  b.box('stone', [(x0 + x1) / 2, spec.height - 0.2, upperFront + 0.02], [x1 - x0 + 0.24, 0.2, 0.32]);
  b.box('paintedWood', [(x0 + x1) / 2, spec.height - 0.04, upperFront + 0.06], [x1 - x0 + 0.3, 0.1, 0.26]);

  // Lane-facing side windows.
  const side = SIDE_FACING[spec.id];
  if (side) {
    const sx = side === 1 ? x1 : x0;
    for (let row = 0; row < Math.max(1, spec.floors - 1); row++) {
      const cy = groundTop + ((row + 0.55) * upperH) / Math.max(1, spec.floors - 1);
      sideWindow(b, sx, cy, z0 + spec.depth * 0.35, 0.9, 1.1, side);
      sideWindow(b, sx, cy, z0 + spec.depth * 0.68, 0.9, 1.1, side);
    }
  }

  addRoof(b, spec, x0, x1, z0, z1);
}

function buildFabric(b: SliceBuilder, spec: BuildingSpec): void {
  const x0 = spec.x - spec.width / 2;
  const x1 = spec.x + spec.width / 2;
  const z0 = spec.z - spec.depth / 2;
  const z1 = spec.z + spec.depth / 2;
  const plinthTop = GROUND + 0.45;
  mass(b, 'stone', x0 - 0.05, x1 + 0.05, z0 - 0.05, z1 + 0.05, 0.18, GROUND, plinthTop);
  mass(b, 'plaster', x0, x1, z0, z1, 0.22, plinthTop, spec.height);
  const cols = Math.max(2, Math.round((x1 - x0) / 3));
  for (let row = 0; row < 2; row++) {
    const cy = plinthTop + (spec.height - plinthTop) * (0.36 + row * 0.3);
    for (let col = 0; col < cols; col++) {
      const cx = x0 + ((col + 0.5) * (x1 - x0)) / cols;
      b.box('windowGlow', [cx, cy, z1 + 0.01], [0.62, 0.86, 0.03]);
      b.box('glass', [cx, cy, z1 + 0.04], [0.52, 0.76, 0.04]);
      b.box('stone', [cx, cy - 0.5, z1 + 0.06], [0.78, 0.09, 0.16]);
    }
  }
  b.box('stone', [(x0 + x1) / 2, spec.height - 0.14, z1 + 0.03], [x1 - x0 + 0.12, 0.14, 0.18]);
  // Simple gable, shared with the building roof helper.
  addRoof(b, { ...spec, roof: 'gable' }, x0, x1, z0, z1);
}

function buildLandmark(b: SliceBuilder, x0: number, x1: number, z0: number, z1: number, height: number): void {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const tiers = [
    { y0: 0, y1: height * 0.34, half: 0.5 },
    { y0: height * 0.34, y1: height * 0.62, half: 0.42 },
    { y0: height * 0.62, y1: height * 0.86, half: 0.34 },
    { y0: height * 0.86, y1: height, half: 0.26 },
  ];
  for (const tier of tiers) {
    const w = (x1 - x0) * tier.half;
    const d = (z1 - z0) * tier.half;
    slab(b, 'plaster', cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, tier.y0, tier.y1);
    for (let y = tier.y0 + 2; y < tier.y1 - 1; y += 3.2) {
      b.box('glass', [cx, y, cz + d / 2 + 0.01], [w * 0.72, 0.5, 0.05]);
    }
  }
  b.cylinder('metal', cx, cz, height, height + 3.2, 0.12, 0.06, 6);
  b.ellipsoid('bulb', [cx, height + 3.4, cz], [0.28, 0.42, 0.28], 8, 3, 501);
  b.ellipsoid('bulb', [cx, height + 3.9, cz], [0.12, 0.2, 0.12], 6, 2, 502);
}

// ---------------------------------------------------------------------------
// Prop and vegetation builders
// ---------------------------------------------------------------------------

function proceduralTree(b: SliceBuilder, x: number, z: number, height: number, seed: number, blossom = false): void {
  const rng = mulberry32(seed);
  const y = GROUND;
  const canopyR = 1.0 + height * 0.13;
  const rBase = 0.1 + height * 0.018;
  b.cylinder('bark', x, z, y - 0.02, y + 0.18, rBase * 1.3, rBase, 10);
  b.tube(
    'bark',
    [
      [x, y - 0.02, z],
      [x + (rng() - 0.5) * 0.35, y + height * 0.32, z + (rng() - 0.5) * 0.35],
      [x + (rng() - 0.5) * 0.5, y + height * 0.6, z + (rng() - 0.5) * 0.5],
    ],
    [rBase, rBase * 0.62, rBase * 0.3],
    10,
  );
  const lobes = 5 + Math.floor(rng() * 4);
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rng() * 0.5;
    const radial = canopyR * (0.1 + rng() * 0.42);
    const r = canopyR * (0.38 + rng() * 0.22);
    const key: Key = blossom
      ? i % 2 === 0
        ? 'blossom'
        : 'canopyLight'
      : i % 5 === 0
        ? 'canopyLight'
        : i % 3 === 0
          ? 'canopyDeep'
          : 'canopy';
    b.ellipsoid(
      key,
      [x + Math.cos(a) * radial, y + height * (0.72 + rng() * 0.18), z + Math.sin(a) * radial * 0.9],
      [r, r * (0.7 + rng() * 0.2), r * 0.9],
      10,
      3,
      seed * 31 + i,
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.tube(
      'bark',
      [
        [x, y + height * 0.55, z],
        [x + Math.cos(a) * canopyR * 0.45, y + height * 0.72, z + Math.sin(a) * canopyR * 0.42],
      ],
      [rBase * 0.32, rBase * 0.08],
      6,
    );
  }
}

function proceduralLamp(b: SliceBuilder, x: number, z: number, scale: number): void {
  const y = GROUND;
  b.cylinder('stone', x, z, y, y + 0.12 * scale, 0.26, 0.22, 12);
  b.tube('metal', [[x, y + 0.1, z], [x, y + 3.0 * scale, z]], [0.075, 0.045], 9);
  b.cylinder('metal', x, z, y + 2.95 * scale, y + 3.05 * scale, 0.12, 0.17, 8);
  b.cylinder('bulb', x, z, y + 3.02 * scale, y + 3.3 * scale, 0.16, 0.1, 8);
  b.cylinder('metal', x, z, y + 3.3 * scale, y + 3.38 * scale, 0.19, 0.03, 8);
}

function bench(b: SliceBuilder, x: number, z: number, yaw: number, scale: number): void {
  const c = Math.cos((yaw * Math.PI) / 180);
  const s = Math.sin((yaw * Math.PI) / 180);
  const at = (lx: number, lz: number): P3 => [x + lx * c + lz * s, GROUND, z - lx * s + lz * c];
  const w = 1.6 * scale;
  const seatY = GROUND + 0.44 * scale;
  for (let i = 0; i < 3; i++) {
    const p = at(0, -0.12 + i * 0.12);
    b.box('timber', [p[0], seatY, p[2]], [w, 0.055, 0.1]);
  }
  for (let i = 0; i < 2; i++) {
    const p = at(0, 0.2 + i * 0.11);
    b.box('timber', [p[0], seatY + 0.18 + i * 0.11, p[2]], [w, 0.08, 0.045]);
  }
  for (const sx of [-1, 1]) {
    const p = at(sx * (w / 2 - 0.12), 0);
    b.tube('metal', [[p[0], GROUND, p[2]], [p[0], seatY + 0.4, p[2]]], [0.035, 0.03], 6);
    const back = at(sx * (w / 2 - 0.12), 0.3);
    b.tube('metal', [[p[0], seatY, p[2]], [back[0], seatY + 0.4, back[2]]], [0.03, 0.025], 6);
  }
}

function planterRing(b: SliceBuilder, x: number, z: number, radius: number): void {
  const y = GROUND;
  b.cylinder('stone', x, z, y, y + 0.46, radius * 0.52, radius * 0.6, 20);
  b.torus('stone', [x, y + 0.48, z], radius * 0.54, 0.06, 24, 5);
  b.cylinder('soil', x, z, y + 0.42, y + 0.5, radius * 0.5, radius * 0.5, 18);
  const rng = mulberry32(hashSeed(`planter-${x}-${z}`));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rng() * 0.4;
    b.ellipsoid(
      i % 3 === 0 ? 'canopyLight' : 'canopyDeep',
      [x + Math.cos(a) * radius * 0.24, y + 0.66 + rng() * 0.3, z + Math.sin(a) * radius * 0.2],
      [0.26, 0.2, 0.26],
      9,
      3,
      720 + i,
    );
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.ellipsoid('blossom', [x + Math.cos(a) * radius * 0.36, y + 0.62, z + Math.sin(a) * radius * 0.3], [0.045, 0.04, 0.045], 6, 2, 730 + i);
  }
  // Ring bench: short arc on the camera side.
  const segments = 8;
  for (let i = 0; i < segments; i++) {
    const a0 = -0.6 + (i / segments) * 2.6;
    const a1 = -0.6 + ((i + 1) / segments) * 2.6;
    for (const r of [radius * 0.78, radius * 0.9]) {
      b.tube(
        'timber',
        [
          [x + Math.cos(a0) * r, y + 0.44, z + Math.sin(a0) * r],
          [x + Math.cos(a1) * r, y + 0.44, z + Math.sin(a1) * r],
        ],
        [0.04, 0.04],
        5,
      );
    }
  }
}

function well(b: SliceBuilder, x: number, z: number, radius: number): void {
  const y = GROUND;
  b.cylinder('stone', x, z, y, y + 0.62, radius * 0.8, radius * 0.72, 18);
  b.cylinder('soil', x, z, y + 0.34, y + 0.58, radius * 0.52, radius * 0.52, 16);
  b.cylinder('water', x, z, y + 0.56, y + 0.59, radius * 0.5, radius * 0.5, 16);
  b.torus('stone', [x, y + 0.66, z], radius * 0.78, 0.07, 20, 5);
  for (const sx of [-1, 1]) {
    b.box('timber', [x + sx * radius * 0.8, y + 1.25, z], [0.1, 1.5, 0.1]);
  }
  b.box('roof', [x, y + 1.98, z], [radius * 2.0, 0.1, radius * 1.1]);
  b.tube('metal', [[x - radius * 0.9, y + 2.0, z], [x + radius * 0.9, y + 2.0, z]], [0.03, 0.03], 6);
}

function kiosk(b: SliceBuilder, x: number, z: number, radius: number): void {
  const y = GROUND;
  const w = radius * 1.7;
  const d = radius * 1.3;
  b.box('timber', [x, y + 0.62, z], [w, 1.0, d]);
  b.box('stone', [x, y + 0.05, z], [w + 0.2, 0.1, d + 0.2]);
  b.box('windowGlow', [x, y + 1.02, z + d / 2 + 0.01], [w * 0.72, 0.5, 0.03]);
  b.box('timber', [x, y + 1.55, z], [w + 0.5, 0.12, d + 0.5]);
  b.box('cloth', [x, y + 1.78, z], [w + 0.9, 0.1, d + 0.8]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.tube('timber', [[x + sx * w * 0.4, y, z + sz * d * 0.4], [x + sx * w * 0.4, y + 2.0, z + sz * d * 0.4]], [0.05, 0.04], 6);
  }
  b.box('timber', [x, y + 1.18, z + d / 2 + 0.16], [w * 0.8, 0.07, 0.32]);
}

function bin(b: SliceBuilder, x: number, z: number): void {
  const y = GROUND;
  b.cylinder('metal', x, z, y, y + 0.76, 0.24, 0.22, 10);
  b.torus('metal', [x, y + 0.78, z], 0.23, 0.025, 12, 4);
  b.cylinder('metal', x, z, y + 0.78, y + 0.84, 0.22, 0.1, 8);
}

function cafeTable(b: SliceBuilder, x: number, z: number): void {
  const y = GROUND;
  b.cylinder('metal', x, z, y + 0.02, y + 0.7, 0.05, 0.06, 10);
  b.cylinder('metal', x, z, y, y + 0.04, 0.26, 0.3, 14);
  b.cylinder('timber', x, z, y + 0.7, y + 0.76, 0.44, 0.44, 18);
}

function cafeChair(b: SliceBuilder, x: number, z: number, yaw: number): void {
  const c = Math.cos((yaw * Math.PI) / 180);
  const s = Math.sin((yaw * Math.PI) / 180);
  const at = (lx: number, lz: number): P3 => [x + lx * c + lz * s, GROUND, z - lx * s + lz * c];
  const seatY = GROUND + 0.45;
  b.cylinder('timber', x, z, seatY - 0.03, seatY, 0.22, 0.22, 12);
  for (const [lx, lz] of [
    [-0.15, -0.13],
    [0.15, -0.13],
    [-0.15, 0.14],
  ] as const) {
    const p = at(lx * 1.2, lz * 1.2);
    b.tube('metal', [[p[0], GROUND, p[2]], [p[0], seatY, p[2]]], [0.018, 0.017], 5);
  }
  for (const lx of [-0.17, 0.17]) {
    const p = at(lx, -0.2);
    b.tube('metal', [[p[0], seatY, p[2]], [p[0], seatY + 0.42, p[2]]], [0.016, 0.014], 5);
  }
}

function laundryLine(b: SliceBuilder, x: number, z: number, to: { x: number; z: number }): void {
  const y = GROUND + 2.2;
  b.tube('metal', [[x, y, z], [to.x, y, to.z]], [0.018, 0.018], 5);
  const length = Math.hypot(to.x - x, to.z - z);
  const count = Math.max(3, Math.round(length / 1.4));
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const px = x + (to.x - x) * t;
    const pz = z + (to.z - z) * t;
    b.quad('cloth', [px - 0.3, y, pz], [px + 0.3, y, pz], [px + 0.3, y - 0.7, pz], [px - 0.3, y - 0.7, pz], [0, 0, 1]);
  }
}

function stringLights(b: SliceBuilder, x: number, z: number, to: { x: number; z: number }): void {
  const y = GROUND + 4.4;
  const sag = 0.45;
  const segments = 8;
  const points: P3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    points.push([x + (to.x - x) * t, y - Math.sin(t * Math.PI) * sag, z + (to.z - z) * t]);
  }
  b.tube('metal', points, points.map(() => 0.014), 4);
  for (let i = 1; i < segments; i++) {
    const p = points[i]!;
    b.ellipsoid('bulb', [p[0], p[1] - 0.08, p[2]], [0.05, 0.07, 0.05], 6, 2, 800 + i);
  }
}

function flowerBed(b: SliceBuilder, x: number, z: number, seed: number): void {
  const rng = mulberry32(seed);
  b.box('soil', [x, GROUND + 0.08, z], [1.6, 0.14, 0.9]);
  b.box('stone', [x, GROUND + 0.02, z], [1.8, 0.06, 1.1]);
  for (let i = 0; i < 12; i++) {
    const px = x - 0.7 + rng() * 1.4;
    const pz = z - 0.35 + rng() * 0.7;
    b.ellipsoid(i % 3 === 0 ? 'flowerWhite' : 'blossom', [px, GROUND + 0.22 + rng() * 0.1, pz], [0.06, 0.05, 0.06], 6, 2, seed + i);
  }
}

function buildProps(b: SliceBuilder, plan: PlacePlan): void {
  for (const prop of plan.props) {
    switch (prop.kind) {
      case 'lamp-post':
        proceduralLamp(b, prop.x, prop.z, prop.scale);
        break;
      case 'bench':
        bench(b, prop.x, prop.z, prop.yaw, prop.scale);
        break;
      case 'planter':
        planterRing(b, prop.x, prop.z, 1.4 * prop.scale);
        break;
      case 'bollard':
        if (prop.id.includes('bin')) bin(b, prop.x, prop.z);
        else b.cylinder('metal', prop.x, prop.z, GROUND, GROUND + 0.7, 0.09, 0.08, 8);
        break;
      case 'cafe-table':
        cafeTable(b, prop.x, prop.z);
        break;
      case 'cafe-chair':
        cafeChair(b, prop.x, prop.z, prop.yaw);
        break;
      case 'laundry-line':
        if (prop.to) laundryLine(b, prop.x, prop.z, prop.to);
        break;
      case 'lamp-string':
        if (prop.to) stringLights(b, prop.x, prop.z, prop.to);
        break;
      default:
        break;
    }
  }
  // Ground features that are real furniture in this composition.
  for (const feature of plan.ground.features) {
    if (feature.kind === 'well') well(b, feature.x, feature.z, feature.radius);
    if (feature.kind === 'kiosk') kiosk(b, feature.x, feature.z, feature.radius);
  }
  // Service-court gate and mews back walls.
  const gateY = GROUND;
  b.box('stone', [5.05, gateY + 1.1, -7.34], [0.18, 2.2, 0.24]);
  b.box('stone', [6.35, gateY + 1.1, -7.34], [0.18, 2.2, 0.24]);
  for (let i = 0; i < 6; i++) b.box('timber', [5.32 + i * 0.14, gateY + 1.05, -7.34], [0.13, 2.0, 0.06]);
  for (const wall of [
    { x0: -21, x1: -9, z0: -10.72, z1: -10.6, h: 3 },
    { x0: -9, x1: -8.9, z0: -10.6, z1: -6, h: 3 },
    { x0: -13.2, x1: -9, z0: -6, z1: -5.2, h: 0.8 },
  ]) {
    slab(b, 'plaster', wall.x0, wall.x1, wall.z0, wall.z1, GROUND, GROUND + wall.h);
    slab(b, 'stone', wall.x0, wall.x1, wall.z0, wall.z1, GROUND + wall.h, GROUND + wall.h + 0.08);
  }
}

function buildVegetation(b: SliceBuilder, plan: PlacePlan): void {
  for (const seed of plan.vegetation) {
    const height = 5.5 * seed.scale;
    switch (seed.kind) {
      case 'tree':
        if (seed.id.includes('potted')) {
          b.cylinder('stone', seed.x, seed.z, GROUND, GROUND + 0.46, 0.3, 0.24, 12);
          b.cylinder('soil', seed.x, seed.z, GROUND + 0.4, GROUND + 0.46, 0.24, 0.24, 12);
          proceduralTree(b, seed.x, seed.z, 2.4, hashSeed(seed.id));
        } else {
          proceduralTree(b, seed.x, seed.z, height, hashSeed(seed.id));
        }
        break;
      case 'blossom':
        proceduralTree(b, seed.x, seed.z, height, hashSeed(seed.id), true);
        break;
      case 'shrub':
        for (let i = 0; i < 5; i++) {
          b.ellipsoid('canopyDeep', [seed.x + (i - 2) * 0.22, GROUND + 0.36 + (i % 2) * 0.12, seed.z], [0.3, 0.24, 0.3], 8, 3, hashSeed(seed.id) + i);
        }
        break;
      case 'flower-bed':
        flowerBed(b, seed.x, seed.z, hashSeed(seed.id));
        break;
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// Scene assembly
// ---------------------------------------------------------------------------

function tuneMaterials(base: SliceMaterials, light: ReviewLight): void {
  base.interior.emissiveIntensity = light === 'warm' ? 0.95 : 0.72;
  base.interior.update();
  base.windowGlow.emissiveIntensity = light === 'warm' ? 0.7 : 0.42;
  base.windowGlow.update();
  base.bulb.emissiveIntensity = light === 'warm' ? 3.4 : 1.2;
  base.bulb.update();
  base.sign.emissiveIntensity = light === 'warm' ? 0.8 : 0.5;
  base.sign.update();
  base.paving.diffuse = new Color(0.6, 0.58, 0.55);
  base.paving.update();
}

function clearColor(light: ReviewLight): Color {
  return light === 'warm' ? new Color(0.47, 0.42, 0.55) : new Color(0.6, 0.68, 0.76);
}

function applyPose(stage: Stage, id: string): AnchorName {
  const name = (id in POSES ? id : 'street') as AnchorName;
  const pose = POSES[name];
  const eye = new Vec3(pose.eye[0], pose.eye[1], pose.eye[2]);
  const target = new Vec3(pose.target[0], pose.target[1], pose.target[2]);
  stage.camera.setPosition(eye);
  stage.camera.lookAt(target);
  const camera = stage.camera.camera;
  if (camera) {
    camera.fov = pose.fov;
    camera.nearClip = pose.near;
    camera.farClip = pose.far;
  }
  stage.setFocus(target, eye.distance(target));
  stage.markViewChanged();
  return name;
}

export async function createReviewScene(
  canvas: HTMLCanvasElement,
  options: ReviewSceneOptions,
): Promise<ReviewSceneHandle> {
  const light = options.light;
  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });

  const plan = buildPlacePlan();
  stage.camera.camera!.clearColor = clearColor(light);
  const sharedSky = stage.app.root.findByName('sky');
  if (sharedSky) sharedSky.enabled = false;
  const skyLayer = stage.app.scene.layers.getLayerByName('Skybox');
  if (skyLayer) skyLayer.enabled = false;
  applyPose(stage, options.anchor);
  stage.setShadowCasterBounds(new BoundingBox(new Vec3(-50, 0, -38), new Vec3(46, 18, 17)));

  const base = createC2Materials(stage, light);
  tuneMaterials(base, light);
  stage.app.scene.exposure = light === 'warm' ? 0.86 : 0.92;

  const root = new Entity('review-district');
  stage.app.root.addChild(root);

  let drawCalls = 0;
  let triangles = 0;
  const add = (built: BuiltSlice, name: string): void => {
    built.entity.name = name;
    root.addChild(built.entity);
    drawCalls += built.drawCalls;
    triangles += built.triangles;
  };

  // Ground: the same C2-material export the integration calls.
  const ground = meshesToEntity(stage.device, buildProductionGround(plan), (key) => base[key], 'review-ground');
  ground.entity.name = 'review-ground-paving';
  root.addChild(ground.entity);
  drawCalls += ground.drawCalls;
  triangles += ground.triangles;

  // Kerbs follow the ground, exactly as the production scene consumes them.
  // The production scene binds this separate builder to the mid-tone
  // `warmJoints` surface, so the review edge matches the production edge rather
  // than reusing the dark sett family.
  const kerbs = meshesToEntity(
    stage.device,
    buildProductionKerbs(plan),
    () => designSurface('warmJoints', base),
    'review-ground-kerbs',
  );
  kerbs.entity.name = 'review-ground-kerbs';
  root.addChild(kerbs.entity);
  drawCalls += kerbs.drawCalls;
  triangles += kerbs.triangles;

  // Review-only base plate (the integration owns its own dark asphalt base).
  const basePlate = new SliceBuilder();
  basePlate.box('asphalt', [0, -0.6, 0], [800, 1.2, 800]);
  add(basePlate.build(stage, base, 'review-base'), 'review-base');

  // Canal water, banks, bridge and the gradient backdrop.
  const extras = new SliceBuilder();
  addWater(extras, plan);
  addCanalWorks(extras, plan);
  const bx0 = -110;
  const bx1 = 120;
  const bz0 = -110;
  const bz1 = 95;
  extras.quadUv('backdrop', [bx0, -20, bz0], [bx1, -20, bz0], [bx1, 95, bz0], [bx0, 95, bz0], UV4, [0, 0, 1]);
  extras.quadUv('backdrop', [bx1, -20, bz1], [bx0, -20, bz1], [bx0, 95, bz1], [bx1, 95, bz1], UV4, [0, 0, -1]);
  extras.quadUv('backdrop', [bx0, -20, bz1], [bx0, -20, bz0], [bx0, 95, bz0], [bx0, 95, bz1], UV4, [1, 0, 0]);
  extras.quadUv('backdrop', [bx1, -20, bz0], [bx1, -20, bz1], [bx1, 95, bz1], [bx1, 95, bz0], UV4, [-1, 0, 0]);
  add(extras.build(stage, base, 'review-canal-backdrop'), 'review-canal-backdrop');

  // Buildings: one builder + one material clone per site so palettes vary.
  for (const spec of plan.buildings) {
    const builder = new SliceBuilder();
    buildBuilding(builder, spec);
    const tints = tintsFor(spec);
    const materials = cloneMaterials(base, {
      plaster: { diffuse: tints.plaster },
      stone: { diffuse: tints.stone },
      paintedWood: { diffuse: tints.paintedWood },
      roof: { diffuse: tints.roof },
    });
    add(builder.build(stage, materials, `review-building-${spec.id}`), `review-building-${spec.id}`);
  }

  // Background fabric: one muted builder for the whole second row.
  const fabric = new SliceBuilder();
  for (const spec of plan.background) buildFabric(fabric, spec);
  const backgroundMaterials = cloneMaterials(base, {
    plaster: { diffuse: [0.58, 0.57, 0.54] },
    stone: { diffuse: [0.52, 0.51, 0.49] },
    paintedWood: { diffuse: [0.36, 0.37, 0.35] },
    roof: { diffuse: [0.35, 0.37, 0.41] },
  });
  add(fabric.build(stage, backgroundMaterials, 'review-background'), 'review-background');

  // Distant Nocity landmark, review-only, outside the plan bounds.
  const landmark = new SliceBuilder();
  buildLandmark(landmark, 30, 38, -46, -38, 34);
  const landmarkMaterials = cloneMaterials(base, {
    plaster: { diffuse: [0.46, 0.47, 0.5] },
    stone: { diffuse: [0.4, 0.41, 0.44] },
    roof: { diffuse: [0.32, 0.34, 0.4] },
  });
  add(landmark.build(stage, landmarkMaterials, 'review-landmark'), 'review-landmark');

  const props = new SliceBuilder();
  buildProps(props, plan);
  add(props.build(stage, base, 'review-props'), 'review-props');

  const planting = new SliceBuilder();
  buildVegetation(planting, plan);
  const plantingMaterials = cloneMaterials(base, {
    canopyDeep: { diffuse: [0.8, 0.92, 0.74] },
    bark: { diffuse: [0.52, 0.4, 0.31] },
  });
  add(planting.build(stage, plantingMaterials, 'review-vegetation'), 'review-vegetation');

  // Warm lamp pools + a café fill + one cool sky fill (7 dynamic lights).
  const warm = light === 'warm';
  const lampPositions: [number, number, number][] = [
    [-8.6, 3.05, 2.2],
    [7.6, 3.05, 2.0],
    [7.8, 2.85, -7.0],
    [16.5, 3.05, 3.2],
    [15.95, 3.05, -4.0],
    [0, 2.4, 0.8],
  ];
  lampPositions.forEach(([x, y, z], index) => {
    const entity = new Entity(`review-light-${index}`);
    entity.addComponent('light', {
      type: 'point',
      color: index === 5 ? new Color(1, 0.76, 0.5) : new Color(1, 0.66, 0.38),
      intensity: index === 5 ? (warm ? 2.4 : 0.85) : warm ? 3.4 : 1.0,
      range: index === 5 ? 9 : 8,
      castShadows: false,
    });
    entity.setPosition(new Vec3(x, y, z));
    root.addChild(entity);
  });
  const sky = new Entity('review-sky-fill');
  sky.addComponent('light', {
    type: 'point',
    color: new Color(0.52, 0.66, 0.9),
    intensity: warm ? 1.2 : 1.4,
    range: 45,
    castShadows: false,
  });
  sky.setPosition(new Vec3(8, 12, 12));
  root.addChild(sky);

  const lights = root.findComponents('light').length;
  canvas.dataset.nocityCompositionStats = JSON.stringify({ drawCalls, triangles, lights });

  const ready = new Promise<void>((resolve) => {
    stage.app.once('frameend', () => resolve());
  });

  let disposed = false;
  return {
    ready,
    deviceType: stage.deviceType,
    anchors: [...ANCHOR_NAMES],
    showAnchor(id: string): void {
      applyPose(stage, id);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.destroy();
      stage.app.destroy();
    },
  };
}
