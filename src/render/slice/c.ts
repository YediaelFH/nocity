/**
 * Approach C — hybrid café-frontage feasibility slice.
 *
 * A procedural, non-voxel café shell and material family (chamfered extrusions,
 * a sloped roof slab, a sagging cloth awning, recessed glazing, painted trim)
 * with natural-form props (a tapered branching tree, a lantern post, a round
 * bistro table and chairs). No external assets are loaded.
 *
 * The camera, sky, and lighting come from the shared Stage so the slice can be
 * compared with A and B at the exact same pose and light state.
 */
import { BoundingBox, Color, Entity, Vec3 } from 'playcanvas';
import { mulberry32 } from '../../core/prng';
import { Stage } from '../stage';
import { SliceBuilder, createSliceMaterials } from './cAssets';
import type { MaterialKey, P3, SliceLight, UV } from './cAssets';

export interface SliceHandle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
}

const EYE = new Vec3(16, 6.5, 21.5);
const TARGET = new Vec3(0, 2.8, 0);
const GROUND_Y = 0.16;
const FRONT_Z = 0;

const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: P3, s: number): P3 => [a[0] * s, a[1] * s, a[2] * s];
const uv4: readonly [UV, UV, UV, UV] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
// Canvas textures are V-flipped on this quad path; flip V on the sign face so
// the lettering reads upright. The procedural surfaces do not care.
const signUv: readonly [UV, UV, UV, UV] = [
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
];



function chamferRect(width: number, depth: number, chamfer: number, cx = 0, cz = 0): [number, number][] {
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

function box(b: SliceBuilder, key: MaterialKey, cx: number, cy: number, cz: number, w: number, h: number, d: number): void {
  b.box(key, [cx, cy, cz], [w, h, d]);
}

/** A front-facing quad with explicit image UVs (signs, glow planes, glass). */
function imageQuad(
  b: SliceBuilder,
  key: MaterialKey,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  normal: P3 = [0, 0, 1],
): void {
  b.quadUv(
    key,
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
    uv4,
    normal,
  );
}

function foliage(
  b: SliceBuilder,
  key: MaterialKey,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  sides = 12,
  rings = 4,
): void {
  b.ellipsoid(key, [cx, cy, cz], [rx, ry, rz], sides, rings, seed);
}

function flowers(
  b: SliceBuilder,
  cx: number,
  cy: number,
  cz: number,
  spread: number,
  count: number,
  seed: number,
): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + seed * 0.7;
    const r = spread * (0.25 + ((i * 37) % 100) / 160);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r * 0.7;
    const s = 0.035 + ((i * 19) % 30) / 900;
    b.ellipsoid(i % 3 === 0 ? 'flowerWhite' : 'blossom', [x, cy + (i % 4) * 0.035, z], [s, s * 0.75, s], 6, 2, seed + i);
  }
  for (let i = 0; i < count / 2; i++) {
    const a = (i / Math.max(1, count / 2)) * Math.PI * 2 + seed;
    const x = cx + Math.cos(a) * spread * 0.55;
    const z = cz + Math.sin(a) * spread * 0.4;
    b.ellipsoid('canopyDeep', [x, cy - 0.03, z], [0.11, 0.08, 0.1], 7, 2, seed + 40 + i);
  }
}

// ---------------------------------------------------------------------------
// Windows

interface WindowBasis {
  right: P3;
  up: P3;
  normal: P3;
}

function orientedPoint(center: P3, basis: WindowBasis, x: number, y: number, z: number): P3 {
  return add(add(add(center, mul(basis.right, x)), mul(basis.up, y)), mul(basis.normal, z));
}

function orientedQuad(
  b: SliceBuilder,
  key: MaterialKey,
  center: P3,
  basis: WindowBasis,
  width: number,
  height: number,
  offset: number,
): void {
  const a = orientedPoint(center, basis, -width / 2, -height / 2, offset);
  const bPt = orientedPoint(center, basis, width / 2, -height / 2, offset);
  const c = orientedPoint(center, basis, width / 2, height / 2, offset);
  const d = orientedPoint(center, basis, -width / 2, height / 2, offset);
  b.quadUv(key, a, bPt, c, d, uv4, basis.normal);
}

function windowUnit(
  b: SliceBuilder,
  center: P3,
  basis: WindowBasis,
  width: number,
  height: number,
  frameKey: MaterialKey = 'paintedWood',
): void {
  orientedQuad(b, 'windowGlow', center, basis, width - 0.13, height - 0.13, 0.02);
  orientedQuad(b, 'glass', center, basis, width - 0.13, height - 0.13, 0.035);
  const f = 0.085;
  const depth = 0.15;
  const offset = 0.105;
  const jamb = (sx: number) =>
    b.orientedBox(
      frameKey,
      orientedPoint(center, basis, sx * (width / 2 + f / 2), 0, offset),
      [f, height + 2 * f, depth],
      basis.right,
      basis.up,
      basis.normal,
    );
  jamb(-1);
  jamb(1);
  for (const sy of [-1, 1]) {
    b.orientedBox(
      frameKey,
      orientedPoint(center, basis, 0, sy * (height / 2 + f / 2), offset),
      [width, f, depth],
      basis.right,
      basis.up,
      basis.normal,
    );
  }
  // Mullion and transom: small painted members in front of the glass.
  b.orientedBox(
    frameKey,
    orientedPoint(center, basis, 0, 0, offset + 0.04),
    [0.045, height, 0.055],
    basis.right,
    basis.up,
    basis.normal,
  );
  b.orientedBox(
    frameKey,
    orientedPoint(center, basis, 0, height * 0.18, offset + 0.04),
    [width, 0.04, 0.055],
    basis.right,
    basis.up,
    basis.normal,
  );
  // Stone sill, deeper than the casing so the window casts its own little shadow.
  b.orientedBox(
    'stone',
    orientedPoint(center, basis, 0, -height / 2 - 0.12, 0.16),
    [width + 0.32, 0.09, 0.32],
    basis.right,
    basis.up,
    basis.normal,
  );
}

function frontWindow(b: SliceBuilder, cx: number, y0: number, y1: number, z = FRONT_Z + 0.02): void {
  windowUnit(
    b,
    [cx, (y0 + y1) / 2, z],
    { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] },
    y1 - y0 > 1.3 ? 1.22 : 1.16,
    y1 - y0,
  );
}

function sideWindow(b: SliceBuilder, z: number, y0: number, y1: number): void {
  windowUnit(
    b,
    [3.5, (y0 + y1) / 2, z],
    { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] },
    0.98,
    y1 - y0,
  );
}

// ---------------------------------------------------------------------------
// Props

function cafeTable(b: SliceBuilder, x: number, z: number): void {
  const top = GROUND_Y + 0.74;
  b.cylinder('metal', x, z, GROUND_Y + 0.04, top - 0.05, 0.055, 0.06, 12);
  b.cylinder('metal', x, z, GROUND_Y, GROUND_Y + 0.05, 0.25, 0.3, 16);
  b.cylinder('timber', x, z, top - 0.045, top, 0.42, 0.42, 24);
  b.torus('metal', [x, top, z], 0.4, 0.018, 28, 6);
  // A little candle cup: warm point of life on the table.
  b.cylinder('metal', x, z, top, top + 0.045, 0.035, 0.03, 8);
  b.ellipsoid('bulb', [x, top + 0.075, z], [0.028, 0.04, 0.028], 7, 2, 4);
}

function chair(b: SliceBuilder, x: number, z: number, yaw: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const rot = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const seatY = 0.45;
  b.cylinder('timber', x, z, seatY - 0.035, seatY, 0.225, 0.225, 16);
  for (const [lx, lz] of [
    [-0.15, -0.14],
    [0.15, -0.14],
    [-0.15, 0.14],
    [0.15, 0.14],
  ] as const) {
    const [wx, wz] = rot(lx, lz);
    const [bx, bz] = rot(lx * 1.15, lz * 1.15);
    b.tube('metal', [[bx, GROUND_Y, bz], [wx, seatY - 0.04, wz]], [0.021, 0.018], 7);
  }
  const backZ = -0.19;
  const topY = 0.93;
  const [lx0, lz0] = rot(-0.17, backZ);
  const [lx1, lz1] = rot(0.17, backZ);
  b.tube('metal', [[lx0, seatY - 0.02, lz0], [lx0, topY, lz0]], [0.018, 0.015], 7);
  b.tube('metal', [[lx1, seatY - 0.02, lz1], [lx1, topY, lz1]], [0.018, 0.015], 7);
  for (let i = 0; i < 3; i++) {
    const y = 0.63 + i * 0.12;
    const [ax, az] = rot(-0.18, backZ - 0.015);
    const [bx, bz] = rot(0.18, backZ - 0.015);
    b.tube('metal', [[ax, y, az], [bx, y, bz]], [0.012, 0.012], 6);
  }
}

function streetLamp(b: SliceBuilder, x: number, z: number): void {
  const y = GROUND_Y;
  b.cylinder('metal', x, z, y, y + 0.12, 0.27, 0.25, 12);
  b.cylinder('metal', x, z, y + 0.12, y + 0.4, 0.17, 0.12, 10);
  b.tube('metal', [[x, y + 0.4, z], [x, y + 2.93, z]], [0.075, 0.052], 10);
  b.cylinder('metal', x, z, y + 2.86, y + 2.96, 0.16, 0.12, 8);
  b.cylinder('bulb', x, z, y + 2.96, y + 3.22, 0.205, 0.205, 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = x + Math.cos(a) * 0.22;
    const pz = z + Math.sin(a) * 0.22;
    b.tube('metal', [[px, y + 2.93, pz], [px, y + 3.27, pz]], [0.018, 0.015], 5);
  }
  b.cylinder('metal', x, z, y + 3.22, y + 3.43, 0.32, 0.035, 6);
  b.cylinder('metal', x, z, y + 3.42, y + 3.47, 0.045, 0.045, 6);
  b.ellipsoid('metal', [x, y + 3.5, z], [0.06, 0.075, 0.06], 8, 3, 12);
}

function tree(b: SliceBuilder): void {
  const bx = -3.3;
  const bz = 3.3;
  const y = GROUND_Y;
  // Round metal tree grate and a low stone kerb ring.
  b.cylinder('metal', bx, bz, y + 0.005, y + 0.025, 0.55, 0.55, 20);
  b.torus('stone', [bx, y + 0.04, bz], 0.54, 0.055, 28, 6);
  b.cylinder('soil', bx, bz, y + 0.02, y + 0.045, 0.48, 0.48, 16);

  b.cylinder('bark', bx, bz, y, y + 0.26, 0.34, 0.24, 14);
  const trunk: P3[] = [
    [bx, y + 0.2, bz],
    [bx - 0.07, y + 1.1, bz + 0.03],
    [bx + 0.06, y + 2.05, bz - 0.04],
    [bx + 0.02, y + 2.9, bz + 0.02],
  ];
  b.tube('bark', trunk, [0.25, 0.18, 0.125, 0.072], 16);
  // A branched structure with visible fork and taper, not one straight stick.
  b.tube('bark', [[bx + 0.02, y + 2.35, bz + 0.02], [bx + 0.52, y + 2.9, bz + 0.18], [bx + 0.95, y + 3.5, bz + 0.25]], [0.105, 0.062, 0.026], 10);
  b.tube('bark', [[bx - 0.03, y + 2.1, bz - 0.02], [bx - 0.55, y + 2.75, bz + 0.22], [bx - 1.05, y + 3.35, bz + 0.4]], [0.1, 0.055, 0.024], 10);
  b.tube('bark', [[bx + 0.03, y + 2.5, bz], [bx + 0.12, y + 3.15, bz - 0.55], [bx - 0.12, y + 3.75, bz - 1.0]], [0.09, 0.05, 0.022], 10);
  b.tube('bark', [[bx + 0.04, y + 2.65, bz], [bx + 0.7, y + 3.35, bz - 0.4], [bx + 1.15, y + 3.95, bz - 0.6]], [0.075, 0.045, 0.02], 9);
  b.tube('bark', [[bx - 0.02, y + 2.45, bz], [bx - 0.15, y + 3.2, bz + 0.75], [bx + 0.2, y + 3.8, bz + 1.25]], [0.08, 0.048, 0.022], 9);
  // Twig tips make the canopy feel grown rather than assembled.
  for (let i = 0; i < 7; i++) {
    const a = i * 0.93 + 0.2;
    const start: P3 = [bx + Math.cos(a) * 0.45, y + 2.95 + (i % 3) * 0.25, bz + Math.sin(a) * 0.35];
    const end: P3 = [bx + Math.cos(a) * 1.15, y + 3.45 + (i % 4) * 0.3, bz + Math.sin(a) * 1.0];
    b.tube('bark', [start, end], [0.032, 0.012], 6);
  }

  // Canopy: many overlapping, irregular smooth clusters. The large masses are
  // deliberately off-centre and the edge clusters droop lower than the crown.
  const rng = mulberry32(771);
  const pickCanopy = (): MaterialKey => {
    const r = rng();
    return r < 0.58 ? 'canopy' : r < 0.82 ? 'canopyDeep' : 'canopyLight';
  };
  const mainLobes: readonly [number, number, number, number, number, number][] = [
    [-0.08, 4.15, 0.02, 1.22, 1.05, 1.15],
    [0.65, 4.35, -0.2, 0.92, 0.82, 0.9],
    [-0.75, 4.3, 0.25, 0.9, 0.78, 0.85],
    [0.05, 4.72, -0.1, 0.92, 0.76, 0.86],
    [0.18, 3.82, 0.7, 0.82, 0.66, 0.76],
    [-0.45, 3.72, -0.55, 0.8, 0.62, 0.72],
  ];
  for (const [dx, dy, dz, rx, ry, rz] of mainLobes) {
    foliage(b, pickCanopy(), bx + dx, y + dy, bz + dz, rx, ry, rz, 11 + Math.floor(rng() * 1000), 15, 5);
  }
  for (let i = 0; i < 30; i++) {
    const theta = rng() * Math.PI * 2;
    const radial = Math.sqrt(rng()) * 1.42;
    const dy = 3.45 + rng() * 1.55;
    const x = bx + Math.cos(theta) * radial;
    const z = bz + Math.sin(theta) * radial * 0.86;
    const r = 0.24 + rng() * 0.58;
    const key = dy > 4.85 && Math.cos(theta) > -0.2 ? 'canopyLight' : pickCanopy();
    foliage(b, key, x, y + dy, z, r, r * (0.7 + rng() * 0.25), r * (0.82 + rng() * 0.2), 100 + i * 7, 10 + Math.floor(rng() * 5), 3 + Math.floor(rng() * 2));
  }
  // A handful of low, trailing clusters break the round silhouette.
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.5;
    foliage(
      b,
      i % 2 === 0 ? 'canopyDeep' : 'canopy',
      bx + Math.cos(a) * (1.15 + (i % 3) * 0.15),
      y + 3.2 + (i % 3) * 0.18,
      bz + Math.sin(a) * (1.02 + (i % 4) * 0.12),
      0.34 + (i % 3) * 0.09,
      0.24 + (i % 4) * 0.05,
      0.3,
      240 + i,
      9,
      3,
    );
  }
  // Ferns and a few tiny flowers at the base.
  for (let i = 0; i < 5; i++) {
    const a = 0.8 + i * 1.2;
    foliage(b, 'canopyDeep', bx + Math.cos(a) * 0.62, y + 0.13, bz + Math.sin(a) * 0.45, 0.22, 0.13, 0.2, 70 + i, 8, 2);
  }
}

function planter(b: SliceBuilder, x: number, z: number): void {
  b.box('timber', [x, GROUND_Y + 0.21, z], [0.58, 0.42, 0.46]);
  b.box('soil', [x, GROUND_Y + 0.43, z], [0.5, 0.04, 0.38]);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.3;
    foliage(b, 'canopyDeep', x + Math.cos(a) * 0.17, GROUND_Y + 0.53, z + Math.sin(a) * 0.13, 0.18, 0.15, 0.17, 80 + i, 8, 2);
  }
  flowers(b, x, GROUND_Y + 0.62, z, 0.2, 7, 90);
}

// ---------------------------------------------------------------------------
// Café

function cafeShell(b: SliceBuilder): void {
  const ground = GROUND_Y;
  // Stone foundation and chamfered upper mass: the primary silhouette is an
  // octagonal extrusion, not a stack of cubes.
  const base = chamferRect(7.1, 4.1, 0.18, 0, -2.0);
  b.prism('stone', base, ground, ground + 0.32, false);
  const upper = chamferRect(7, 4, 0.16, 0, -2.0);
  b.prism('plaster', upper, 3.45, 6.2);

  // Ground floor side piers keep the storefront deeply recessed.
  b.prism('plaster', chamferRect(0.98, 4, 0.1, -3.02, -2.0), ground + 0.3, 3.45, false);
  b.prism('plaster', chamferRect(0.98, 4, 0.1, 3.02, -2.0), ground + 0.3, 3.45, false);
  // Header over the shop opening, under the jettied upper floor.
  box(b, 'plaster', 0, 3.18, -0.26, 5.2, 0.54, 0.52);

  // Depth layer: belt course, corner boards, quoin blocks, storefront pilasters.
  box(b, 'stone', 0, 3.43, 0.07, 7.18, 0.16, 0.26);
  box(b, 'stone', 0, 3.55, 0.1, 7.05, 0.08, 0.18);
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', sx * 3.38, 4.82, 0.05, 0.2, 2.46, 0.14);
    box(b, 'stone', sx * 3.4, 5.94, 0.08, 0.3, 0.16, 0.2);
    for (let i = 0; i < 6; i++) {
      const wide = i % 2 === 0;
      box(b, 'stone', sx * 3.36, 3.68 + i * 0.38, 0.07, wide ? 0.34 : 0.22, 0.24, 0.14);
    }
    box(b, 'paintedWood', sx * 2.64, 1.84, 0.06, 0.13, 3.1, 0.12);
    box(b, 'stone', sx * 2.64, 0.34, 0.08, 0.22, 0.22, 0.2);
  }

  // Storefront reveal: floor, ceiling, side walls, back wall.
  box(b, 'timber', 0, ground + 0.025, -0.92, 5.2, 0.05, 1.8);
  box(b, 'plaster', 0, 2.92, -0.94, 5.2, 0.1, 1.9);
  box(b, 'plaster', -2.58, 1.56, -0.92, 0.1, 2.76, 1.84);
  box(b, 'plaster', 2.58, 1.56, -0.92, 0.1, 2.76, 1.84);
  box(b, 'plaster', 0, 1.56, -1.86, 5.22, 2.72, 0.1);
  imageQuad(b, 'interior', -2.5, 2.5, ground + 0.08, 2.86, -1.79, [0, 0, 1]);

  // Counter, coffee machine, and pendant lamps inside the warm interior.
  box(b, 'timber', 0.1, ground + 0.6, -1.18, 2.75, 0.78, 0.4);
  box(b, 'timber', 0.1, ground + 1.0, -1.18, 2.85, 0.06, 0.46);
  box(b, 'metal', 0.95, ground + 1.18, -1.15, 0.48, 0.3, 0.3);
  for (const x of [-1.5, 0, 1.5]) {
    b.tube('metal', [[x, 2.9, -1.05], [x, 2.43, -1.02]], [0.012, 0.012], 5);
    b.ellipsoid('bulb', [x, 2.38, -1.02], [0.08, 0.1, 0.08], 9, 3, 100 + x);
  }

  // Storefront glazing and its painted timber grid. The glass sits a full
  // metre behind the piers so the reveal reads as depth, not a decal.
  imageQuad(b, 'glass', -2.5, 2.45, ground + 0.2, 2.82, -0.9, [0, 0, 1]);
  for (const x of [-2.5, -1.25, 0, 1.25, 2.45]) {
    box(b, 'paintedWood', x, 1.56, -0.83, 0.075, 2.6, 0.13);
  }
  box(b, 'paintedWood', 0, 2.82, -0.83, 5.03, 0.09, 0.14);
  box(b, 'paintedWood', 0, 2.34, -0.8, 5.0, 0.045, 0.08);
  box(b, 'paintedWood', 0, ground + 0.22, -0.82, 5.05, 0.15, 0.16);
  // Deep dark reveal behind the mullions, so the opening has a soffit and jambs.
  box(b, 'paintedWood', -2.53, 1.56, -0.62, 0.05, 2.72, 0.6);
  box(b, 'paintedWood', 2.53, 1.56, -0.62, 0.05, 2.72, 0.6);
  box(b, 'paintedWood', 0, 2.86, -0.62, 5.0, 0.05, 0.6);
  // Door leaf: slightly heavier stiles, a transom, and a metal pull.
  box(b, 'paintedWood', 1.25, 1.56, -0.78, 0.1, 2.5, 0.16);
  box(b, 'paintedWood', 2.45, 1.56, -0.78, 0.1, 2.5, 0.16);
  box(b, 'metal', 1.39, 1.1, -0.71, 0.06, 0.32, 0.06);
  box(b, 'metal', 1.39, 1.25, -0.71, 0.2, 0.035, 0.04);
  box(b, 'stone', 0, ground + 0.28, 0.05, 5.25, 0.12, 0.3);

  // Sign board above the awning, with a painted timber border.
  box(b, 'timber', 0, 3.92, 0.1, 5.6, 0.9, 0.08);
  b.quadUv(
    'sign',
    [-2.66, 3.53, 0.145],
    [2.66, 3.53, 0.145],
    [2.66, 4.31, 0.145],
    [-2.66, 4.31, 0.145],
    signUv,
    [0, 0, 1],
  );

  // Three upper windows, a Juliet balcony and a flower box. Stone hoods and
  // painted shutters break the flat upper wall into separate bays.
  frontWindow(b, -2.16, 4.5, 5.68);
  frontWindow(b, 0, 4.5, 5.68);
  frontWindow(b, 2.16, 4.5, 5.68);
  for (const cx of [-2.16, 0, 2.16]) {
    box(b, 'stone', cx, 5.81, 0.15, 1.48, 0.12, 0.32);
    box(b, 'stone', cx, 5.73, 0.27, 1.2, 0.08, 0.16);
    for (const sx of [-1, 1]) {
      const shutX = cx + sx * 0.8;
      box(b, 'paintedWood', shutX, 5.09, 0.055, 0.24, 1.16, 0.055);
      for (let i = 0; i < 4; i++) {
        box(b, 'paintedWood', shutX, 4.62 + i * 0.3, 0.092, 0.2, 0.026, 0.03);
      }
    }
  }
  box(b, 'stone', 0, 4.37, 0.31, 2.05, 0.11, 0.62);
  for (const x of [-1.01, 1.01]) {
    b.tube('metal', [[x, 4.42, 0.6], [x, 4.94, 0.6]], [0.022, 0.018], 6);
  }
  for (const y of [4.54, 4.74, 4.92]) {
    b.tube('metal', [[-1.03, y, 0.6], [1.03, y, 0.6]], [0.018, 0.018], 6);
  }
  for (let i = 0; i < 12; i++) {
    const x = -0.95 + i * 0.173;
    b.tube('metal', [[x, 4.43, 0.6], [x, 4.9, 0.6]], [0.009, 0.009], 5);
  }
  box(b, 'timber', 0, 4.59, 0.5, 1.62, 0.28, 0.26);
  for (let i = 0; i < 7; i++) {
    const x = -0.7 + i * 0.235;
    foliage(b, 'canopyDeep', x, 4.74, 0.5, 0.18, 0.14, 0.16, 120 + i, 8, 2);
  }
  flowers(b, 0, 4.86, 0.5, 0.7, 16, 130);

  // Eave zone: stacked cornice, dentils and exposed rafter tails. The roof
  // overhang gets a real shadow line instead of a single painted fascia.
  box(b, 'stone', 0, 6.0, 0.09, 7.26, 0.15, 0.26);
  box(b, 'stone', 0, 6.12, 0.12, 7.38, 0.12, 0.2);
  box(b, 'paintedWood', 0, 6.23, 0.1, 7.45, 0.1, 0.16);
  for (let i = 0; i < 15; i++) {
    const x = -3.36 + i * 0.48;
    box(b, 'stone', x, 5.88, 0.25, 0.12, 0.12, 0.14);
  }
  for (let i = 0; i < 14; i++) {
    const x = -3.3 + i * 0.508;
    box(b, 'timber', x, 5.98, 0.92, 0.1, 0.13, 0.34);
  }
  for (let i = 0; i < 8; i++) {
    const z = -4.35 + i * 0.58;
    box(b, 'timber', 3.79, 6.03, z, 0.12, 0.12, 0.32);
  }

  // Awnings: a sagging cloth surface plus a scalloped valance and side skirts.
  const wallY = 3.4;
  const frontY = 2.9;
  const wallZ = 0.04;
  const frontZ = 1.58;
  const half = 2.72;
  const across = 20;
  const along = 6;
  const at = (u: number, v: number): P3 => {
    const x = -half + 2 * half * u;
    const z = wallZ + (frontZ - wallZ) * v;
    let y = wallY + (frontY - wallY) * v;
    y -= 0.11 * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 0.95));
    y += 0.035 * Math.sin(u * Math.PI * 7) * v;
    return [x, y, z];
  };
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < along; j++) {
      const u0 = i / across;
      const u1 = (i + 1) / across;
      const v0 = j / along;
      const v1 = (j + 1) / along;
      const a = at(u0, v0);
      const bPt = at(u1, v0);
      const c = at(u1, v1);
      const d = at(u0, v1);
      b.quad('cloth', a, bPt, c, d, [0, 1, 0]);
    }
  }
  // Valance: a hanging band with a soft scalloped hem.
  for (let i = 0; i < across; i++) {
    const u0 = i / across;
    const u1 = (i + 1) / across;
    const x0 = -half + 2 * half * u0;
    const x1 = -half + 2 * half * u1;
    const y0 = at(u0, 1)[1];
    const y1 = at(u1, 1)[1];
    const hem0 = y0 - 0.2 - 0.035 * Math.sin(u0 * Math.PI * 7);
    const hem1 = y1 - 0.2 - 0.035 * Math.sin(u1 * Math.PI * 7);
    b.quadUv(
      'cloth',
      [x0, hem0, frontZ],
      [x1, hem1, frontZ],
      [x1, y1, frontZ],
      [x0, y0, frontZ],
      [[0, 0], [1, 0], [1, 1], [0, 1]],
      [0, 0, 1],
    );
  }
  for (const s of [-1, 1]) {
    const x = s * half;
    b.flat('cloth', [x, wallY, wallZ], [x, frontY, frontZ], [x, frontY - 0.18, frontZ], [0, 0, s]);
    b.flat('cloth', [x, wallY, wallZ], [x, frontY - 0.18, frontZ], [x, wallY - 0.42, wallZ], [0, 0, s]);
    b.tube('metal', [[x * 0.94, 3.3, 0.1], [x * 0.94, frontY + 0.02, frontZ - 0.03]], [0.024, 0.02], 6);
  }
  // Taut front rail and little café bulbs along the hem.
  b.tube('metal', [[-half - 0.02, frontY + 0.02, frontZ + 0.02], [half + 0.02, frontY + 0.02, frontZ + 0.02]], [0.018, 0.018], 6);
  for (let i = 0; i < 7; i++) {
    const x = -2.25 + i * 0.75;
    b.ellipsoid('bulb', [x, frontY - 0.025, frontZ + 0.035], [0.04, 0.05, 0.04], 7, 2, 150 + i);
  }

  // Roof: one thick chamfered/extruded slab, a ridge cap, a gutter and a pipe.
  const profile: [number, number][] = [
    [0.82, 6.16],
    [-2.0, 7.44],
    [-4.82, 6.16],
    [-4.82, 6.04],
    [-2.0, 7.32],
    [0.82, 6.04],
  ];
  b.extrudeX('roof', profile, -3.76, 3.76);
  box(b, 'paintedWood', 0, 6.09, 0.85, 7.58, 0.2, 0.09);
  b.tube('metal', [[-3.76, 6.02, 0.96], [3.76, 6.02, 0.96]], [0.075, 0.075], 8);
  for (let i = 0; i < 9; i++) {
    box(b, 'metal', -3.4 + i * 0.85, 6.0, 0.92, 0.06, 0.1, 0.14);
  }
  b.tube('roof', [[-3.76, 7.48, -2.0], [3.76, 7.48, -2.0]], [0.07, 0.07], 7);
  b.tube('metal', [[3.58, 6.02, 0.93], [3.58, 5.92, 0.19], [3.58, 0.26, 0.19]], [0.047, 0.047, 0.04], 7);
  for (const y of [1.4, 3.0, 4.6]) box(b, 'metal', 3.61, y, 0.19, 0.1, 0.08, 0.1);
  box(b, 'stone', 2.0, 7.48, -2.9, 0.72, 1.3, 0.72);
  box(b, 'stone', 2.0, 8.18, -2.9, 0.86, 0.12, 0.84);
  box(b, 'stone', 2.0, 8.09, -2.9, 0.78, 0.08, 0.76);
  b.cylinder('metal', 1.82, -2.9, 8.22, 8.46, 0.085, 0.09, 8);
  b.cylinder('metal', 2.18, -2.9, 8.22, 8.42, 0.075, 0.08, 8);

  // Right side detail: two windows, a sconce and a service box.
  sideWindow(b, -1.2, 4.55, 5.48);
  sideWindow(b, -2.85, 4.55, 5.48);
  for (const z of [-1.2, -2.85]) box(b, 'stone', 3.6, 5.6, z, 0.32, 0.12, 1.2);
  box(b, 'metal', 3.56, 3.18, -0.45, 0.12, 0.22, 0.18);
  b.ellipsoid('bulb', [3.64, 3.18, -0.45], [0.08, 0.11, 0.08], 8, 3, 170);
  box(b, 'metal', 3.56, 1.35, -3.45, 0.16, 0.42, 0.3);
}

function neighbourLeft(b: SliceBuilder): void {
  const ground = GROUND_Y;
  const cx = -6.25;
  const w = 5.5;
  const front = 0;
  b.prism('stone', chamferRect(w + 0.12, 4.12, 0.16, cx, -2.0), ground, ground + 0.34, false);
  b.prism('plaster', chamferRect(w, 4, 0.14, cx, -2.0), 3.0, 6.72);
  b.prism('plaster', chamferRect(0.52, 4, 0.08, cx - w / 2 + 0.26, -2.0), ground + 0.3, 3.0, false);
  b.prism('plaster', chamferRect(0.52, 4, 0.08, cx + w / 2 - 0.26, -2.0), ground + 0.3, 3.0, false);
  box(b, 'plaster', cx, 2.92, -0.24, w - 0.55, 0.42, 0.48);

  // A deep bakery shop window, a door and a plain painted fascia.
  const shopL = cx - 1.9;
  const shopR = cx + 1.85;
  imageQuad(b, 'windowGlow', shopL + 0.08, shopR - 0.08, ground + 0.28, 2.68, -1.35, [0, 0, 1]);
  imageQuad(b, 'glass', shopL, shopR, ground + 0.24, 2.74, -0.62, [0, 0, 1]);
  for (const x of [shopL, cx - 0.55, cx + 0.55, shopR]) {
    box(b, 'paintedWood', x, 1.5, -0.55, 0.08, 2.62, 0.14);
  }
  box(b, 'paintedWood', cx, 2.74, -0.55, shopR - shopL + 0.08, 0.08, 0.15);
  box(b, 'paintedWood', cx, 1.92, -0.55, shopR - shopL, 0.045, 0.1);
  box(b, 'paintedWood', cx, ground + 0.22, -0.56, shopR - shopL, 0.14, 0.16);
  box(b, 'metal', shopR - 0.42, 1.08, -0.47, 0.16, 0.035, 0.04);
  box(b, 'paintedWood', cx, 3.2, 0.06, 4.45, 0.42, 0.1);
  box(b, 'metal', cx, 3.2, 0.12, 4.2, 0.025, 0.02);
  // A shallow metal canopy projects over the bakery window.
  box(b, 'roof', cx, 2.98, 0.4, 4.55, 0.08, 0.86);
  for (const sx of [-1, 1]) {
    b.tube('metal', [[cx + sx * 2.1, 2.95, 0.08], [cx + sx * 2.1, 2.95, 0.78]], [0.025, 0.02], 6);
    b.tube('metal', [[cx + sx * 2.1, 2.95, 0.78], [cx + sx * 2.1, 2.55, 0.82]], [0.02, 0.018], 5);
  }
  // Door stiles and pull.
  box(b, 'paintedWood', cx + 1.02, 1.5, -0.5, 0.09, 2.45, 0.15);
  box(b, 'paintedWood', cx + 1.82, 1.5, -0.5, 0.09, 2.45, 0.15);
  box(b, 'metal', cx + 1.12, 1.1, -0.42, 0.18, 0.035, 0.04);

  // Two bays of sash windows, kept simple but with sills and lintels.
  for (const x of [cx - 1.3, cx + 1.3]) {
    frontWindow(b, x, 3.72, 4.72, front + 0.02);
    frontWindow(b, x, 5.02, 6.02, front + 0.02);
    box(b, 'stone', x, 4.78, 0.15, 1.42, 0.1, 0.3);
    box(b, 'stone', x, 6.08, 0.15, 1.42, 0.1, 0.3);
  }
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', cx + sx * (w / 2 - 0.02), 4.9, 0.06, 0.2, 3.2, 0.14);
    for (let i = 0; i < 5; i++) {
      box(b, 'stone', cx + sx * (w / 2 - 0.02), 3.55 + i * 0.58, 0.09, i % 2 === 0 ? 0.3 : 0.2, 0.24, 0.14);
    }
  }
  box(b, 'stone', cx, 6.55, 0.07, w + 0.08, 0.16, 0.24);
  box(b, 'stone', cx, 6.66, 0.1, w + 0.16, 0.1, 0.18);

  // A lower gable, set slightly behind the café roof line.
  const roofProfile: [number, number][] = [
    [0.52, 6.72],
    [-2.0, 7.82],
    [-4.45, 6.72],
    [-4.45, 6.6],
    [-2.0, 7.7],
    [0.52, 6.6],
  ];
  b.extrudeX('roof', roofProfile, cx - w / 2 - 0.2, cx + w / 2 + 0.2);
  box(b, 'paintedWood', cx, 6.66, 0.55, w + 0.35, 0.16, 0.08);
  b.tube('metal', [[cx - w / 2 - 0.2, 6.6, 0.64], [cx + w / 2 + 0.2, 6.6, 0.64]], [0.06, 0.06], 7);
  b.tube('roof', [[cx - w / 2 - 0.2, 7.85, -2.0], [cx + w / 2 + 0.2, 7.85, -2.0]], [0.06, 0.06], 7);
  box(b, 'stone', cx - 1.35, 7.35, -2.7, 0.55, 1.35, 0.55);
  box(b, 'stone', cx - 1.35, 8.04, -2.7, 0.72, 0.1, 0.72);
}

function neighbourRight(b: SliceBuilder): void {
  const ground = GROUND_Y;
  const cx = 6.45;
  const w = 5.6;
  const front = -0.08;
  b.prism('stone', chamferRect(w + 0.12, 3.92, 0.14, cx, -2.05), ground, ground + 0.32, false);
  b.prism('plaster', chamferRect(w, 3.8, 0.12, cx, -2.05), 2.95, 5.3);
  b.prism('plaster', chamferRect(0.5, 3.8, 0.08, cx - w / 2 + 0.25, -2.05), ground + 0.28, 2.95, false);
  b.prism('plaster', chamferRect(0.5, 3.8, 0.08, cx + w / 2 - 0.25, -2.05), ground + 0.28, 2.95, false);
  box(b, 'plaster', cx, 2.87, -0.3, w - 0.5, 0.4, 0.46);

  // Ground-floor shop: a wide recessed window with a green-painted grid.
  const shopL = cx - 2.05;
  const shopR = cx + 1.9;
  imageQuad(b, 'windowGlow', shopL + 0.1, shopR - 0.1, ground + 0.26, 2.62, -1.2, [0, 0, 1]);
  imageQuad(b, 'glass', shopL, shopR, ground + 0.22, 2.68, -0.62, [0, 0, 1]);
  for (const x of [shopL, cx - 0.72, cx + 0.62, shopR]) {
    box(b, 'paintedWood', x, 1.46, -0.55, 0.08, 2.55, 0.14);
  }
  box(b, 'paintedWood', cx, 2.68, -0.55, shopR - shopL + 0.08, 0.08, 0.15);
  box(b, 'paintedWood', cx, 1.9, -0.55, shopR - shopL, 0.045, 0.1);
  box(b, 'paintedWood', cx, ground + 0.2, -0.56, shopR - shopL, 0.14, 0.16);
  box(b, 'paintedWood', cx, 3.13, 0.02, 4.35, 0.38, 0.1);
  box(b, 'metal', cx, 3.13, 0.08, 4.1, 0.022, 0.02);
  // A dark steel canopy gives the wide shopfront a real soffit.
  box(b, 'roof', cx, 2.9, 0.42, 4.5, 0.08, 0.88);
  for (const sx of [-1, 1]) {
    b.tube('metal', [[cx + sx * 2.15, 2.86, 0.06], [cx + sx * 2.15, 2.86, 0.82]], [0.024, 0.02], 6);
    b.tube('metal', [[cx + sx * 2.15, 2.86, 0.82], [cx + sx * 2.15, 2.48, 0.86]], [0.02, 0.018], 5);
  }

  // Two upper windows, deep sills and a stone band.
  for (const x of [cx - 1.28, cx, cx + 1.28]) {
    frontWindow(b, x, 3.48, 4.7, front + 0.02);
    box(b, 'stone', x, 4.77, 0.11, 1.44, 0.1, 0.3);
  }
  for (const x of [cx - 1.28, cx + 1.28]) {
    box(b, 'timber', x, 3.28, 0.2, 1.04, 0.22, 0.26);
    for (let i = 0; i < 4; i++) {
      foliage(b, 'canopyDeep', x - 0.32 + i * 0.21, 3.45, 0.2, 0.13, 0.11, 0.12, 410 + i, 7, 2);
    }
    flowers(b, x, 3.52, 0.22, 0.45, 8, 420 + Math.round(x));
  }
  for (const sx of [-1, 1]) {
    box(b, 'paintedWood', cx + sx * (w / 2 - 0.02), 4.1, 0.05, 0.22, 2.3, 0.13);
    for (let i = 0; i < 4; i++) {
      box(b, 'stone', cx + sx * (w / 2 - 0.02), 3.2 + i * 0.5, 0.08, i % 2 === 0 ? 0.3 : 0.2, 0.22, 0.13);
    }
  }
  // A shallow projecting oriel on the café side gives the lower neighbour
  // massing of its own instead of another flat wall.
  b.prism('stone', chamferRect(1.22, 0.62, 0.07, cx - 1.9, front + 0.3), 3.0, 5.02);
  box(b, 'paintedWood', cx - 1.9, 5.04, front + 0.3, 1.34, 0.1, 0.72);
  windowUnit(
    b,
    [cx - 1.9, 3.98, front + 0.63],
    { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] },
    0.82,
    1.42,
  );
  for (const sx of [-1, 1]) {
    windowUnit(
      b,
      [cx - 1.9 + sx * 0.68, 3.98, front + 0.3],
      { right: [0, 0, -1], up: [0, 1, 0], normal: [sx, 0, 0] },
      0.62,
      1.3,
    );
  }

  // Flat roof with a stone parapet and a small rooftop water tank.
  box(b, 'roof', cx, 5.28, -2.0, w - 0.25, 0.12, 3.55);
  box(b, 'stone', cx, 5.38, front - 0.02, w + 0.05, 0.3, 0.22);
  for (const sx of [-1, 1]) box(b, 'stone', cx + sx * (w / 2 - 0.1), 5.38, -2.0, 0.22, 0.3, 3.8);
  box(b, 'metal', cx + 1.35, 5.85, -1.25, 0.9, 1.1, 0.9);
  for (const [dx, dz] of [
    [-0.34, -0.34],
    [0.34, -0.34],
    [-0.34, 0.34],
    [0.34, 0.34],
  ] as const) {
    b.tube('metal', [[cx + 1.35 + dx, 5.38, -1.25 + dz], [cx + 1.35 + dx, 5.62, -1.25 + dz]], [0.035, 0.03], 5);
  }
  box(b, 'timber', cx - 0.85, 5.48, -1.4, 1.15, 0.32, 0.55);
  foliage(b, 'canopy', cx - 0.85, 5.72, -1.4, 0.48, 0.32, 0.4, 401, 10, 3);
  foliage(b, 'canopyLight', cx - 1.15, 5.75, -1.3, 0.3, 0.25, 0.28, 402, 8, 2);

  // The right flank is fully visible from the review camera: articulate it with
  // side windows, a side door, a sconce and a rainwater pipe.
  const sideX = cx + w / 2 + 0.02;
  for (const z of [-1.15, -2.85]) {
    windowUnit(
      b,
      [sideX, 4.05, z],
      { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] },
      0.9,
      1.05,
    );
    box(b, 'stone', sideX + 0.14, 4.64, z, 0.3, 0.1, 1.04);
  }
  box(b, 'paintedWood', sideX + 0.02, 1.35, -2.05, 0.08, 2.2, 0.92);
  box(b, 'metal', sideX + 0.06, 1.15, -1.7, 0.05, 0.28, 0.05);
  box(b, 'metal', sideX + 0.06, 2.62, -2.05, 0.1, 0.12, 1.02);
  box(b, 'metal', sideX + 0.02, 3.1, -0.35, 0.12, 0.22, 0.18);
  b.ellipsoid('bulb', [sideX + 0.1, 3.1, -0.35], [0.075, 0.11, 0.075], 8, 3, 403);
  b.tube('metal', [[sideX + 0.03, 5.28, -0.1], [sideX + 0.03, 0.35, -0.1]], [0.04, 0.04], 6);
  for (const y of [1.5, 3.1, 4.5]) box(b, 'metal', sideX + 0.06, y, -0.1, 0.12, 0.08, 0.1);
}

function bench(b: SliceBuilder, x: number, z: number, yaw: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const p = (lx: number, ly: number, lz: number): P3 => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
  for (let i = 0; i < 3; i++) {
    const a = p(0, GROUND_Y + 0.47, -0.15 + i * 0.14);
    const bPt = p(1.45, GROUND_Y + 0.47, -0.15 + i * 0.14);
    b.tube('timber', [a, bPt], [0.045, 0.045], 5);
  }
  for (let i = 0; i < 3; i++) {
    const a = p(0, GROUND_Y + 0.64 + i * 0.13, -0.3);
    const bPt = p(1.45, GROUND_Y + 0.64 + i * 0.13, -0.3);
    b.tube('timber', [a, bPt], [0.04, 0.04], 5);
  }
  for (const lx of [0.1, 1.35]) {
    b.tube('metal', [p(lx, GROUND_Y, -0.22), p(lx, GROUND_Y + 0.48, -0.22)], [0.025, 0.02], 6);
    b.tube('metal', [p(lx, GROUND_Y, 0.2), p(lx, GROUND_Y + 0.48, 0.2)], [0.025, 0.02], 6);
    b.tube('metal', [p(lx, GROUND_Y + 0.48, -0.22), p(lx, GROUND_Y + 0.98, -0.3)], [0.022, 0.018], 6);
  }
}

function fountain(b: SliceBuilder, x: number, z: number): void {
  b.cylinder('stone', x, z, GROUND_Y, GROUND_Y + 0.36, 0.95, 0.9, 26);
  b.torus('stone', [x, GROUND_Y + 0.4, z], 0.86, 0.075, 30, 7);
  b.cylinder('water', x, z, GROUND_Y + 0.35, GROUND_Y + 0.39, 0.78, 0.78, 26);
  b.cylinder('stone', x, z, GROUND_Y + 0.36, GROUND_Y + 0.94, 0.14, 0.11, 12);
  b.cylinder('stone', x, z, GROUND_Y + 0.92, GROUND_Y + 1.02, 0.36, 0.42, 18);
  b.cylinder('water', x, z, GROUND_Y + 0.99, GROUND_Y + 1.015, 0.37, 0.37, 18);
  b.tube('metal', [[x, GROUND_Y + 1.0, z], [x, GROUND_Y + 1.2, z]], [0.028, 0.018], 6);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.ellipsoid('water', [x + Math.cos(a) * 0.05, GROUND_Y + 1.22, z + Math.sin(a) * 0.05], [0.025, 0.07, 0.025], 6, 2, 500 + i);
  }
}

function publicSpace(b: SliceBuilder): void {
  bench(b, -7.75, 3.0, 0);
  planter(b, -6.55, 3.2);
  // A small pocket square at the right end of the frontage.
  fountain(b, 10.6, 2.65);
  bench(b, 12.55, 2.95, -Math.PI / 2);
  planter(b, 11.75, 3.35);
}

function backdrop(b: SliceBuilder): void {
  // The shared sky dome is currently broken (it renders its magenta debug
  // material). The slice owns a simple gradient plane behind the scene so the
  // frame is readable without touching the shared Stage.
  b.quadUv(
    'backdrop',
    [-170, -12, -35],
    [170, -12, -35],
    [170, 80, -35],
    [-170, 80, -35],
    uv4,
    [0, 0, 1],
  );
}

function ground(b: SliceBuilder): void {
  // Base ground behind everything, then a raised paved walk, curb and street.
  box(b, 'asphalt', 0, -0.1, -20, 100, 0.2, 220);
  box(b, 'paving', 0, GROUND_Y / 2, 1.95, 30, GROUND_Y, 3.9);
  box(b, 'stone', 0, GROUND_Y + 0.005, 1.7, 30, 0.012, 0.22);
  box(b, 'tactile', 0, GROUND_Y + 0.006, 3.52, 30, 0.012, 0.34);
  box(b, 'stone', 0, 0.13, 4.05, 30, 0.26, 0.34);
  box(b, 'asphalt', 0, 0.005, 12, 54, 0.02, 20);
  // Continuous stone shop plinth across the whole micro-frontage.
  box(b, 'stone', 0, GROUND_Y + 0.2, 0.03, 18.9, 0.4, 0.14);
}

// ---------------------------------------------------------------------------
// Scene assembly

function pointLight(
  root: Entity,
  name: string,
  position: Vec3,
  color: Color,
  intensity: number,
  range: number,
): Entity {
  const entity = new Entity(name);
  entity.addComponent('light', {
    type: 'point',
    color,
    intensity,
    range,
    castShadows: false,
  });
  entity.setPosition(position);
  root.addChild(entity);
  return entity;
}

export async function createSlice(canvas: HTMLCanvasElement, light: SliceLight): Promise<SliceHandle> {
  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });

  stage.camera.setPosition(EYE);
  stage.camera.lookAt(TARGET);
  const camera = stage.camera.camera;
  if (camera) {
    camera.fov = 38;
    camera.nearClip = 0.1;
    camera.farClip = 200;
    camera.clearColor = light === 'warm' ? new Color(0.47, 0.42, 0.55) : new Color(0.6, 0.68, 0.76);
  }
  // Work around the shared sky dome defect without editing the Stage: the
  // slice supplies its own gradient backdrop instead.
  const sharedSky = stage.app.root.findByName('sky');
  if (sharedSky) sharedSky.enabled = false;
  const skyLayer = stage.app.scene.layers.getLayerByName('Skybox');
  if (skyLayer) skyLayer.enabled = false;
  stage.setFocus(TARGET, EYE.distance(TARGET));
  stage.markViewChanged();

  const root = new Entity('slice-c');
  stage.app.root.addChild(root);

  const materials = createSliceMaterials(stage, light);
  // Paving modules at 0.6 m instead of 1 m, and a quieter stone tone so the
  // walk does not blow out under the warm key.
  materials.paving.diffuseMapTiling.set(1 / 2.4, 1 / 2.4);
  materials.paving.diffuse = new Color(0.7, 0.69, 0.66);
  materials.paving.update();
  materials.tactile.diffuse = new Color(0.58, 0.48, 0.3);
  materials.tactile.update();
  materials.canopy.diffuse = new Color(0.68, 0.8, 0.64);
  materials.canopyDeep.diffuse = new Color(0.5, 0.64, 0.49);
  materials.canopyLight.diffuse = new Color(0.92, 0.94, 0.7);
  for (const key of ['canopy', 'canopyDeep', 'canopyLight'] as const) materials[key].update();
  materials.interior.emissiveIntensity = light === 'warm' ? 1.22 : 0.86;
  materials.interior.update();
  materials.windowGlow.emissiveIntensity = light === 'warm' ? 1.03 : 0.63;
  materials.windowGlow.update();
  materials.sign.emissiveIntensity = light === 'warm' ? 1.15 : 0.55;
  materials.sign.update();

  const builder = new SliceBuilder();
  backdrop(builder);
  ground(builder);
  neighbourLeft(builder);
  cafeShell(builder);
  neighbourRight(builder);
  tree(builder);
  streetLamp(builder, 3.3, 3.0);
  cafeTable(builder, -1.4, 2.7);
  chair(builder, -2.14, 2.32, 0.9);
  chair(builder, -0.8, 3.15, -2.2);
  planter(builder, -2.95, 0.62);
  planter(builder, 2.95, 0.62);
  publicSpace(builder);

  const built = builder.build(stage, materials, 'cafe-frontage');
  root.addChild(built.entity);

  pointLight(
    root,
    'cafe-warm',
    new Vec3(0, 2.5, 1.15),
    new Color(1, 0.8, 0.58),
    light === 'warm' ? 3.6 : 1.2,
    8,
  );
  pointLight(
    root,
    'lamp-warm',
    new Vec3(3.3, 3.1, 3.0),
    new Color(1, 0.72, 0.46),
    light === 'warm' ? 5.0 : 1.0,
    7.5,
  );
  // Cool sky/bounce fill from the camera side. It keeps the warm state from
  // turning monochrome amber and gives the plaster its blue shadow separation.
  pointLight(
    root,
    'sky-fill',
    new Vec3(8, 8, 12),
    new Color(0.55, 0.68, 0.9),
    light === 'warm' ? 3.1 : 1.8,
    30,
  );
  pointLight(
    root,
    'cool-rim',
    new Vec3(-7, 5, 8),
    new Color(0.46, 0.58, 0.82),
    light === 'warm' ? 1.3 : 0.9,
    22,
  );
  pointLight(
    root,
    'left-shop-warm',
    new Vec3(-6.2, 2.15, 1.0),
    new Color(1, 0.78, 0.54),
    light === 'warm' ? 1.8 : 0.6,
    5.5,
  );
  pointLight(
    root,
    'right-shop-warm',
    new Vec3(6.5, 2.15, 1.1),
    new Color(1, 0.76, 0.5),
    light === 'warm' ? 1.6 : 0.5,
    5.5,
  );

  // Fit the single shadow map to the micro-frontage, not to a moving camera view.
  const casters = new BoundingBox(new Vec3(0, 4.0, 0.5), new Vec3(14, 7, 11));
  stage.setShadowCasterBounds(casters);

  canvas.dataset.sliceStats = JSON.stringify({ drawCalls: built.drawCalls, triangles: built.triangles });

  const ready = new Promise<void>((resolve) => {
    stage.app.once('frameend', () => resolve());
  });

  let disposed = false;
  return {
    ready,
    deviceType: stage.deviceType,
    dispose() {
      if (disposed) return;
      disposed = true;
      root.destroy();
      stage.app.destroy();
    },
  };
}
