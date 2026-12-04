/**
 * C2 environment: ground, street hierarchy, public pocket, side lane and
 * service court, planting, trees and street furniture.
 *
 * Built to `/home/rikuu/nocity-morning-review/feasibility/C2/plan.md`. The plan
 * anchors are mirrored here as local constants because the contract revision
 * that carries them is landing in parallel; `LAYOUT.groundY` is shared.
 *
 * Levels: pedestrian paving is y 0.16 (sidewalk, pocket, south plaza); Café
 * Street, the lane and the court are the sunken setts level y 0.02, reached by
 * stone kerbs and short ramps. A huge stone base at y 0 runs under everything
 * to the horizon, and one very large gradient plane at z -95 is the only sky.
 *
 * It owns no buildings and no point lights. CC0 GLB props replace the
 * procedural tree/lamp/table/chair when `ctx.assets` loads; the procedural
 * versions remain a complete fallback.
 */
import type { Entity } from 'playcanvas';
import { mulberry32 } from '../../../core/prng';
import { placeOnGround } from '../bAssets';
import type { MaterialKey, P3, SliceBuilder } from '../cAssets';
import type { C2Context } from './contract';
import { LAYOUT } from './contract';

const GROUND = LAYOUT.groundY;
/** Street/lane/court level from the plan; the contract adds `streetY` shortly. */
const STREET_Y = 0.02;

type Rect = { x0: number; x1: number; z0: number; z1: number };

/** Plan anchors (plan.md §1–4), mirrored while the contract catches up. */
const STREET: Rect = { x0: -22, x1: 7.0, z0: 2.6, z1: 6.8 };
const SIDEWALK: Rect = { x0: -22, x1: 18, z0: 0, z1: 2.6 };
const LANE: Rect = { x0: 4.2, x1: 6.8, z0: -7.5, z1: 6.8 };
const COURT: Rect = { x0: 4.2, x1: 9.5, z0: -7.5, z1: -4.5 };
const POCKET: Rect = { x0: 7.0, x1: 12.5, z0: 1.6, z1: 6.8 };
const TERRACE: Rect = { x0: -3.2, x1: 3.2, z0: 0.4, z1: 2.5 };
const FOCUS = { x: 9.8, z: 3.8, radius: 1.5 } as const;
/** Ground trees (height m, yaw deg, seed); the fifth plan tree is the potted court tree. */
const TREE_PLAN = [
  [-6.4, 1.9, 5.4, 205, 611],
  [-14.8, 1.2, 7.2, 15, 612],
  [9.5, 5.0, 5.2, 110, 613],
  [11.6, 3.2, 4.8, 250, 614],
] as const;
const COURT_TREE = [7.8, -6.0] as const;
const LAMP_PLAN = [
  [-8.6, 2.2],
  [7.6, 2.0],
] as const;
/** The ring bench's near arc passes through this plan anchor. */
const BENCH = [9.0, 4.2] as const;

const UV4 = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

// ---------------------------------------------------------------------------
// Helpers

function slab(
  b: SliceBuilder,
  key: MaterialKey,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
): void {
  b.box(key, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [x1 - x0, y1 - y0, z1 - z0]);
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
    const s = 0.04 + ((i * 19) % 30) / 900;
    b.ellipsoid(
      i % 3 === 0 ? 'flowerWhite' : 'blossom',
      [cx + Math.cos(a) * r, cy + (i % 4) * 0.035, cz + Math.sin(a) * r * 0.7],
      [s, s * 0.75, s],
      6,
      2,
      seed + i,
    );
  }
}

function yawFrame(x: number, z: number, yaw: number): (lx: number, ly: number, lz: number) => P3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
}

/** Tree grate, soil ring and low kerb, at a chosen surface height. */
function treeBase(b: SliceBuilder, x: number, z: number, base: number, radius: number): void {
  b.cylinder('metal', x, z, base + 0.003, base + 0.02, radius, radius, 20);
  b.torus('metal', [x, base + 0.026, z], radius - 0.07, 0.02, 22, 5);
  b.torus('stone', [x, base + 0.03, z], radius + 0.03, 0.055, 26, 6);
  b.cylinder('soil', x, z, base + 0.015, base + 0.05, radius * 0.72, radius * 0.72, 16);
}

/** Stone kerb from the base up to the pavement level, on the sunken side. */
function kerb(b: SliceBuilder, x0: number, x1: number, z0: number, z1: number): void {
  slab(b, 'stone', x0, x1, z0, z1, 0, GROUND);
}

/** Ramp sloping along z from `y0` at z0 to `y1` at z1, with closed sides. */
function wedgeZ(
  b: SliceBuilder,
  key: MaterialKey,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
): void {
  b.quad(key, [x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]);
  b.quad(key, [x0, y0, z0], [x0, y1, z1], [x0, 0, z1], [x0, 0, z0], [-1, 0, 0]);
  b.quad(key, [x1, y0, z0], [x1, 0, z0], [x1, 0, z1], [x1, y1, z1], [1, 0, 0]);
  b.quad(key, [x0, y0, z0], [x0, 0, z0], [x1, 0, z0], [x1, y0, z0], [0, 0, -1]);
  b.quad(key, [x0, y1, z1], [x1, y1, z1], [x1, 0, z1], [x0, 0, z1], [0, 0, 1]);
}

/** Ramp sloping along x from `y0` at x0 to `y1` at x1, with closed sides. */
function wedgeX(
  b: SliceBuilder,
  key: MaterialKey,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
): void {
  b.quad(key, [x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  b.quad(key, [x0, y0, z0], [x1, y1, z0], [x1, 0, z0], [x0, 0, z0], [0, 0, -1]);
  b.quad(key, [x0, y0, z1], [x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [0, 0, 1]);
  b.quad(key, [x0, y0, z0], [x0, 0, z0], [x0, 0, z1], [x0, y0, z1], [-1, 0, 0]);
  b.quad(key, [x1, y1, z0], [x1, y1, z1], [x1, 0, z1], [x1, 0, z0], [1, 0, 0]);
}

// ---------------------------------------------------------------------------
// 1. Ground and street hierarchy

function ground(b: SliceBuilder): void {
  // Dark neutral base plane to the horizon. It is the surround in the top-down
  // plan (light street/pocket stay on top of it), and it stops the horizon
  // washing out behind the gameplay frame.
  b.box('asphalt', [0, -0.6, 0], [800, 1.2, 800]); // top y 0

  // Café Street (extended west off-frame), the side lane and the service court
  // all share the sunken setts level.
  slab(b, 'stone', -40, STREET.x1, STREET.z0, STREET.z1, 0, STREET_Y);
  slab(b, 'stone', LANE.x0, LANE.x1, COURT.z1, STREET.z0, 0, STREET_Y);
  slab(b, 'stone', COURT.x0, COURT.x1, COURT.z0, COURT.z1, 0, STREET_Y);

  // Raised pedestrian paving: sidewalk segments, pocket and south plaza.
  slab(b, 'paving', -40, 4.2, -0.8, SIDEWALK.z1, 0, GROUND); // west sidewalk incl. café frontage
  slab(b, 'paving', 6.8, SIDEWALK.x1, -0.8, 1.6, 0, GROUND); // east sidewalk, north of pocket
  slab(b, 'paving', 12.5, SIDEWALK.x1, 1.6, SIDEWALK.z1, 0, GROUND); // east sidewalk, east of pocket
  slab(b, 'paving', 6.8, 7.0, 1.6, SIDEWALK.z1, 0, GROUND); // 0.2 m curb strip beside the lane
  slab(b, 'paving', POCKET.x0, POCKET.x1, POCKET.z0, POCKET.z1, 0, GROUND);
  // South plaza runs to the bottom of the gameplay frame and past the camera.
  slab(b, 'paving', -40, 40, 6.8, 60, 0, GROUND);
}

function streetHierarchy(b: SliceBuilder): void {
  // Sidewalk-side kerbs (street side), split at the café door ramp.
  kerb(b, -40, 1.0, 2.6, 2.74);
  kerb(b, 2.6, 4.2, 2.6, 2.74);
  // South-plaza-side kerbs (street side), split at the café door ramp.
  kerb(b, -40, 1.0, 6.66, 6.8);
  kerb(b, 2.6, 7.0, 6.66, 6.8);
  // Lane flanks.
  kerb(b, 4.2, 4.34, -0.8, 2.6);
  kerb(b, 6.66, 6.8, -0.8, 2.6);
  // Pocket's street edge, split at its access ramp.
  kerb(b, 6.86, 7.0, 2.6, 5.0);
  kerb(b, 6.86, 7.0, 6.4, 6.8);
  // Street cap at the west site edge; the street visually continues off-frame.
  kerb(b, -22.0, -21.86, 2.6, 6.8);

  // Kerb cuts / ramps: café door path, south-plaza path, pocket access.
  wedgeZ(b, 'stone', 1.0, 2.6, 2.6, 3.2, GROUND, STREET_Y);
  wedgeZ(b, 'stone', 1.0, 2.6, 6.2, 6.8, STREET_Y, GROUND);
  wedgeX(b, 'stone', 6.4, 7.0, 5.0, 6.4, STREET_Y, GROUND);

  // Lane mouth threshold: two shallow steps into the service lane.
  slab(b, 'stone', LANE.x0, LANE.x1, 2.48, 2.6, 0, 0.05);
  slab(b, 'stone', LANE.x0, LANE.x1, 2.6, 2.7, 0, 0.035);

  // Thin setts drainage lines, not a road.
  slab(b, 'asphalt', -40, 6.9, 4.66, 4.8, STREET_Y, STREET_Y + 0.006);
  slab(b, 'asphalt', 5.4, 5.52, COURT.z1, STREET.z0, STREET_Y, STREET_Y + 0.006);
}

function pocketGround(b: SliceBuilder): void {
  // Stone border inlay around the pocket and a ring marking the feature.
  slab(b, 'stone', POCKET.x0, POCKET.x0 + 0.18, 2.6, POCKET.z1, GROUND, GROUND + 0.008);
  slab(b, 'stone', POCKET.x0, POCKET.x1, POCKET.z0, POCKET.z0 + 0.18, GROUND, GROUND + 0.008);
  slab(b, 'stone', POCKET.x1 - 0.18, POCKET.x1, POCKET.z0, POCKET.z1, GROUND, GROUND + 0.008);
  b.torus('stone', [FOCUS.x, GROUND + 0.006, FOCUS.z], FOCUS.radius, 0.075, 40, 6);
}

// ---------------------------------------------------------------------------
// 2. Public pocket

function floweringShrub(b: SliceBuilder, x: number, z: number, base: number): void {
  const rng = mulberry32(701);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4;
    b.tube(
      'bark',
      [
        [x + Math.cos(a) * 0.08, base, z + Math.sin(a) * 0.06],
        [x + Math.cos(a) * 0.2, base + 0.45, z + Math.sin(a) * 0.15],
      ],
      [0.045, 0.028],
      6,
    );
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + rng() * 0.4;
    const r = 0.18 + rng() * 0.28;
    foliage(
      b,
      i % 4 === 0 ? 'canopyLight' : 'canopyDeep',
      x + Math.cos(a) * r,
      base + 0.5 + rng() * 0.4,
      z + Math.sin(a) * r,
      0.3 + rng() * 0.16,
      0.24 + rng() * 0.12,
      0.3 + rng() * 0.14,
      710 + i,
      9,
      3,
    );
  }
  flowers(b, x, base + 0.7, z, 0.5, 16, 730);
}

function ringBench(
  b: SliceBuilder,
  cx: number,
  cz: number,
  inner: number,
  outer: number,
  seatY: number,
  startDeg: number,
  endDeg: number,
): void {
  const segments = 10;
  const a0 = (startDeg * Math.PI) / 180;
  const span = ((endDeg - startDeg) * Math.PI) / 180;
  const radii = [inner + 0.04, (inner + outer) / 2, outer - 0.04];
  for (let i = 0; i < segments; i++) {
    const t0 = a0 + (span * i) / segments;
    const t1 = a0 + (span * (i + 1)) / segments;
    for (const r of radii) {
      b.tube(
        'timber',
        [
          [cx + Math.cos(t0) * r, seatY, cz + Math.sin(t0) * r],
          [cx + Math.cos(t1) * r, seatY, cz + Math.sin(t1) * r],
        ],
        [0.04, 0.04],
        5,
      );
    }
    if (i % 2 === 0) {
      const tm = (t0 + t1) / 2;
      for (const r of [inner + 0.08, outer - 0.08]) {
        b.tube(
          'metal',
          [
            [cx + Math.cos(tm) * r, GROUND, cz + Math.sin(tm) * r],
            [cx + Math.cos(tm) * r, seatY - 0.02, cz + Math.sin(tm) * r],
          ],
          [0.022, 0.018],
          6,
        );
      }
    }
  }
}

function pocket(b: SliceBuilder): void {
  const { x, z } = FOCUS;
  // Circular stone planter, not a fountain.
  b.cylinder('stone', x, z, GROUND, GROUND + 0.44, 0.62, 0.7, 24);
  b.torus('stone', [x, GROUND + 0.46, z], 0.64, 0.06, 28, 6);
  b.cylinder('soil', x, z, GROUND + 0.42, GROUND + 0.47, 0.6, 0.6, 20);
  floweringShrub(b, x, z, GROUND + 0.46);

  // Ring bench around the planter; the plan anchor (9.0, 4.2) sets the arc's
  // near side, so the seat passes through it instead of being a second bench.
  const benchAngle = (Math.atan2(BENCH[1] - z, BENCH[0] - x) * 180) / Math.PI;
  ringBench(b, x, z, 0.8, 1.05, GROUND + 0.42, benchAngle - 53, benchAngle + 147);
}

// ---------------------------------------------------------------------------
// 3. Side lane and service court

function wallLamp(b: SliceBuilder, x: number, y: number, z: number, dir: number): void {
  b.box('metal', [x + dir * 0.03, y, z], [0.06, 0.3, 0.18]);
  const armX = x + dir * 0.28;
  b.tube('metal', [[x + dir * 0.04, y, z], [armX, y, z]], [0.022, 0.018], 6);
  b.cylinder('metal', armX, z, y - 0.14, y + 0.02, 0.09, 0.12, 8);
  b.cylinder('bulb', armX, z, y - 0.18, y - 0.02, 0.075, 0.07, 8);
  b.cylinder('metal', armX, z, y + 0.02, y + 0.08, 0.12, 0.02, 8);
}

function serviceGate(b: SliceBuilder, x0: number, z: number): void {
  const x1 = x0 + 1.7;
  const y = STREET_Y;
  b.box('stone', [x0 - 0.12, y + 1.15, z], [0.24, 2.3, 0.3]);
  b.box('stone', [x1 + 0.12, y + 1.15, z], [0.24, 2.3, 0.3]);
  b.box('stone', [(x0 + x1) / 2, y + 2.36, z], [x1 - x0 + 0.48, 0.18, 0.3]);
  for (let i = 0; i < 7; i++) {
    b.box('timber', [x0 + 0.12 + i * 0.235, y + 1.12, z], [0.18, 2.08, 0.06]);
  }
  for (const crossY of [0.45, 1.35, 2.05]) {
    b.box('timber', [(x0 + x1) / 2, y + crossY, z + 0.01], [x1 - x0 - 0.1, 0.1, 0.05]);
  }
  b.box('metal', [x0 + 0.14, y + 1.2, z + 0.06], [0.07, 0.2, 0.03]);
}

function bin(b: SliceBuilder, x: number, z: number, base: number): void {
  b.cylinder('metal', x, z, base, base + 0.76, 0.24, 0.22, 12);
  b.torus('metal', [x, base + 0.78, z], 0.23, 0.025, 14, 5);
  b.cylinder('metal', x, z, base + 0.76, base + 0.82, 0.24, 0.2, 12);
  b.cylinder('metal', x, z, base + 0.82, base + 0.85, 0.1, 0.1, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box('metal', [x + Math.cos(a) * 0.235, base + 0.4, z + Math.sin(a) * 0.235], [0.03, 0.6, 0.03]);
  }
}

function pottedTree(b: SliceBuilder, ctx: C2Context, x: number, z: number, base: number, height: number): void {
  const potTop = base + 0.46;
  b.cylinder('stone', x, z, base, potTop, 0.3, 0.24, 14);
  b.cylinder('soil', x, z, potTop - 0.04, potTop + 0.01, 0.24, 0.24, 12);
  if (ctx.assets) {
    const tree = ctx.assets.clone('tree');
    ctx.root.addChild(tree);
    placeOnGround(tree, x, z, potTop - 0.01, 150, height);
  } else {
    proceduralTree(b, x, z, height, 615, 0.72);
  }
}

function service(b: SliceBuilder, ctx: C2Context): void {
  // Wall lanterns: one on the café's east flank, one on the right neighbour's
  // west wall facing the court.
  wallLamp(b, 3.5, 2.35, -0.5, 1);
  wallLamp(b, 7.0, 2.65, -5.6, -1);

  serviceGate(b, 5.0, COURT.z0 + 0.15);
  bin(b, 5.1, -6.4, STREET_Y);
  bin(b, 6.3, -4.95, STREET_Y);
  bin(b, 6.25, 1.2, STREET_Y); // lane mouth

  const [courtX, courtZ] = COURT_TREE;
  pottedTree(b, ctx, courtX, courtZ, STREET_Y, 2.4);
}

// ---------------------------------------------------------------------------
// 4. Trees, lamps and café terrace

function proceduralTree(b: SliceBuilder, x: number, z: number, height: number, seed: number, spread = 1): void {
  const y = GROUND;
  const rng = mulberry32(seed);
  const canopyR = (1.0 + height * 0.125) * spread;
  const rBase = (0.1 + height * 0.018) * spread;
  const leanX = (rng() - 0.5) * 0.6 * spread;
  const leanZ = (rng() - 0.5) * 0.6 * spread;

  b.cylinder('bark', x, z, y - 0.02, y + 0.2, rBase * 1.35, rBase, 12);
  const trunk: P3[] = [
    [x, y - 0.02, z],
    [x + leanX * 0.25, y + height * 0.17, z + leanZ * 0.25],
    [x + leanX * 0.6, y + height * 0.36, z + leanZ * 0.6],
    [x + leanX, y + height * 0.52, z + leanZ],
    [x + leanX * 1.15, y + height * 0.64, z + leanZ * 1.15],
  ];
  b.tube('bark', trunk, [rBase, rBase * 0.8, rBase * 0.64, rBase * 0.48, rBase * 0.34], 14);

  const branchEnds: P3[] = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.399 + rng() * 0.5;
    const startY = y + height * (0.46 + rng() * 0.1);
    const start: P3 = [x + leanX * 0.95, startY, z + leanZ * 0.95];
    const reach = canopyR * (0.45 + rng() * 0.4);
    const rise = height * (0.12 + rng() * 0.1);
    const mid: P3 = [start[0] + Math.cos(a) * reach * 0.5, startY + rise * 0.45, start[2] + Math.sin(a) * reach * 0.45];
    const end: P3 = [start[0] + Math.cos(a) * reach, startY + rise, start[2] + Math.sin(a) * reach * 0.9];
    b.tube('bark', [start, mid, end], [rBase * 0.42, rBase * 0.26, rBase * 0.1], 9);
    branchEnds.push(end);
  }
  for (const end of branchEnds) {
    for (let j = 0; j < 2; j++) {
      const a = rng() * Math.PI * 2;
      const tip: P3 = [
        end[0] + Math.cos(a) * canopyR * 0.28,
        end[1] + height * (0.06 + rng() * 0.08),
        end[2] + Math.sin(a) * canopyR * 0.24,
      ];
      b.tube('bark', [end, tip], [rBase * 0.09, rBase * 0.03], 6);
    }
  }

  const cy = y + height * 0.8;
  const lobes = 5 + Math.floor(rng() * 2);
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rng() * 0.6;
    const radial = canopyR * (0.12 + rng() * 0.5);
    const dy = (rng() - 0.45) * height * 0.24;
    const r = canopyR * (0.4 + rng() * 0.24);
    foliage(
      b,
      i % 3 === 0 ? 'canopyDeep' : 'canopy',
      x + Math.cos(a) * radial,
      cy + dy,
      z + Math.sin(a) * radial * 0.92,
      r,
      r * (0.62 + rng() * 0.22),
      r * (0.82 + rng() * 0.2),
      seed * 31 + i,
      14,
      4,
    );
  }
  for (let i = 0; i < 24; i++) {
    const a = rng() * Math.PI * 2;
    const v = rng();
    const radial = Math.sqrt(rng()) * canopyR * (1.0 - v * 0.3);
    const cyy = y + height * (0.62 + v * 0.35);
    const r = canopyR * (0.18 + rng() * 0.22);
    let key: MaterialKey = rng() < 0.6 ? 'canopy' : 'canopyDeep';
    if (v > 0.62 && rng() < 0.55) key = 'canopyLight';
    else if (v < 0.2) key = 'canopyDeep';
    foliage(
      b,
      key,
      x + Math.cos(a) * radial,
      cyy,
      z + Math.sin(a) * radial * 0.9,
      r,
      r * (0.7 + rng() * 0.3),
      r * (0.85 + rng() * 0.2),
      seed * 71 + i * 3,
      9 + Math.floor(rng() * 4),
      3,
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const radial = canopyR * (0.8 + rng() * 0.25);
    foliage(
      b,
      i % 2 === 0 ? 'canopyDeep' : 'canopy',
      x + Math.cos(a) * radial,
      y + height * (0.56 + rng() * 0.08),
      z + Math.sin(a) * radial * 0.9,
      canopyR * (0.2 + rng() * 0.14),
      canopyR * (0.16 + rng() * 0.08),
      canopyR * (0.2 + rng() * 0.12),
      seed * 13 + i,
      8,
      3,
    );
  }
}

function trees(b: SliceBuilder, ctx: C2Context): void {
  const assets = ctx.assets;
  for (const [x, z, height, yaw, seed] of TREE_PLAN) {
    treeBase(b, x, z, GROUND, Math.max(0.44, height * 0.075));
    if (assets) {
      const tree = assets.clone('tree');
      ctx.root.addChild(tree);
      placeOnGround(tree, x, z, GROUND, yaw, height);
    } else {
      proceduralTree(b, x, z, height, seed);
    }
  }
}

function proceduralLamp(b: SliceBuilder, x: number, z: number): void {
  const y = GROUND;
  b.cylinder('stone', x, z, y, y + 0.1, 0.24, 0.21, 12);
  b.cylinder('metal', x, z, y + 0.1, y + 0.3, 0.15, 0.11, 10);
  b.tube('metal', [[x, y + 0.28, z], [x, y + 2.95, z]], [0.07, 0.045], 10);
  b.cylinder('metal', x, z, y + 2.9, y + 3.0, 0.12, 0.17, 8);
  b.cylinder('bulb', x, z, y + 3.0, y + 3.26, 0.16, 0.12, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = x + Math.cos(a) * 0.17;
    const pz = z + Math.sin(a) * 0.17;
    b.tube('metal', [[px, y + 3.0, pz], [x + Math.cos(a) * 0.13, y + 3.27, z + Math.sin(a) * 0.13]], [0.012, 0.01], 5);
  }
  b.cylinder('metal', x, z, y + 3.26, y + 3.36, 0.19, 0.03, 8);
  b.ellipsoid('metal', [x, y + 3.39, z], [0.03, 0.05, 0.03], 6, 2, 7);
}

/** Centre of the asset lamp's "Light" lens primitive, so the bulb sits in the head. */
function lampLensCenter(lamp: Entity): { x: number; y: number; z: number } | null {
  lamp.syncHierarchy();
  for (const render of lamp.findComponents('render')) {
    for (const instance of render.meshInstances) {
      const name = String(instance.material?.name ?? '').toLowerCase();
      if (!name.includes('light')) continue;
      const aabb = instance.aabb;
      return { x: aabb.center.x, y: aabb.center.y, z: aabb.center.z };
    }
  }
  return null;
}

function streetLamps(b: SliceBuilder, ctx: C2Context): void {
  const assets = ctx.assets;
  LAMP_PLAN.forEach(([x, z], index) => {
    if (assets) {
      const lamp = assets.clone('lamp');
      ctx.root.addChild(lamp);
      placeOnGround(lamp, x, z, GROUND, 90, 3.3);
      const lens = lampLensCenter(lamp);
      const bx = lens?.x ?? x;
      const by = lens?.y ?? GROUND + 3.05;
      const bz = lens?.z ?? z;
      b.ellipsoid('bulb', [bx, by, bz], [0.075, 0.085, 0.075], 10, 4, 520 + index);
      b.ellipsoid('metal', [bx, by + 0.11, bz], [0.05, 0.025, 0.05], 8, 2, 530 + index);
    } else {
      proceduralLamp(b, x, z);
    }
  });
}

function candleCup(b: SliceBuilder, x: number, z: number, y: number): void {
  b.cylinder('metal', x, z, y, y + 0.035, 0.04, 0.032, 8);
  b.ellipsoid('bulb', [x, y + 0.065, z], [0.025, 0.036, 0.025], 7, 2, 11);
}

function proceduralTable(b: SliceBuilder, x: number, z: number, base: number): void {
  const top = base + 0.74;
  b.cylinder('metal', x, z, base + 0.02, top - 0.05, 0.05, 0.055, 12);
  b.cylinder('metal', x, z, base, base + 0.03, 0.25, 0.29, 18);
  b.cylinder('timber', x, z, top - 0.05, top, 0.42, 0.42, 24);
  b.torus('metal', [x, top - 0.005, z], 0.41, 0.014, 28, 6);
}

function proceduralChair(b: SliceBuilder, x: number, z: number, yaw: number, base: number): void {
  const at = yawFrame(x, z, yaw);
  const seatY = base + 0.44;
  b.cylinder('timber', x, z, seatY - 0.03, seatY, 0.22, 0.22, 16);
  for (const [lx, lz] of [
    [-0.15, -0.13],
    [0.15, -0.13],
    [-0.15, 0.14],
    [0.15, 0.14],
  ] as const) {
    b.tube('chairMetal', [at(lx * 1.2, base, lz * 1.2), at(lx, seatY - 0.04, lz)], [0.018, 0.017], 6);
  }
  for (const lx of [-0.17, 0.17]) {
    b.tube('chairMetal', [at(lx, seatY - 0.02, -0.2), at(lx, seatY + 0.43, -0.26)], [0.016, 0.014], 6);
  }
  for (let i = 0; i < 3; i++) {
    const y = seatY + 0.12 + i * 0.11;
    b.tube('timber', [at(-0.16, y, -0.255), at(0.16, y, -0.255)], [0.018, 0.018], 5);
  }
}

function planterProp(b: SliceBuilder, x: number, z: number, base: number): void {
  b.box('timber', [x, base + 0.22, z], [0.62, 0.44, 0.48]);
  b.box('timber', [x, base + 0.44, z], [0.68, 0.045, 0.54]);
  b.box('soil', [x, base + 0.455, z], [0.54, 0.03, 0.4]);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.3;
    foliage(b, 'canopyDeep', x + Math.cos(a) * 0.17, base + 0.56, z + Math.sin(a) * 0.13, 0.18, 0.15, 0.17, 80 + i, 8, 2);
  }
  flowers(b, x, base + 0.62, z, 0.2, 7, 90);
}

function menuBoard(b: SliceBuilder, x: number, z: number, base: number): void {
  const bottomY = base + 0.02;
  const topY = base + 0.98;
  const zBottom = z + 0.19;
  const zTop = z + 0.04;
  const nY = 0.158;
  const nZ = 0.987;
  const zAt = (y: number): number => zBottom + (zTop - zBottom) * ((y - bottomY) / (topY - bottomY));
  const face = (y0: number, y1: number, half: number, offset: number, key: MaterialKey): void => {
    b.quad(
      key,
      [x - half, y0, zAt(y0) + nZ * offset],
      [x + half, y0, zAt(y0) + nZ * offset],
      [x + half, y1, zAt(y1) + nZ * offset],
      [x - half, y1, zAt(y1) + nZ * offset],
      [0, nY, nZ],
    );
  };
  face(bottomY, topY, 0.34, 0, 'paintedWood');
  face(bottomY + 0.09, topY - 0.09, 0.28, 0.01, 'flowerWhite');
  for (let i = 0; i < 3; i++) {
    const ly = base + 0.72 - i * 0.13;
    face(ly - 0.014, ly + 0.014, 0.2 - i * 0.03, 0.016, 'paintedWood');
  }
  b.ellipsoid('blossom', [x + 0.06, base + 0.3, zAt(base + 0.3) + 0.02], [0.07, 0.05, 0.02], 8, 3, 77);
  b.quad(
    'paintedWood',
    [x - 0.34, bottomY, z - 0.19],
    [x - 0.34, topY, z - 0.04],
    [x + 0.34, topY, z - 0.04],
    [x + 0.34, bottomY, z - 0.19],
    [0, nY, -nZ],
  );
  for (const sx of [-1, 1]) {
    const lx = x + sx * 0.34;
    b.tube('timber', [[lx, bottomY, z + 0.19], [lx, topY, z + 0.04]], [0.022, 0.02], 5);
    b.tube('timber', [[lx, bottomY, z - 0.19], [lx, topY, z - 0.04]], [0.022, 0.02], 5);
  }
  b.tube('timber', [[x - 0.34, topY, z + 0.04], [x + 0.34, topY, z + 0.04]], [0.022, 0.022], 5);
}

function terrace(b: SliceBuilder, ctx: C2Context): void {
  const t = TERRACE;
  // Flush stone border rather than a raised deck; furniture sits at 0.16.
  slab(b, 'stone', t.x0, t.x1, t.z0, t.z0 + 0.08, GROUND, GROUND + 0.008);
  slab(b, 'stone', t.x0, t.x1, t.z1 - 0.08, t.z1, GROUND, GROUND + 0.008);
  slab(b, 'stone', t.x0, t.x0 + 0.08, t.z0, t.z1, GROUND, GROUND + 0.008);
  slab(b, 'stone', t.x1 - 0.08, t.x1, t.z0, t.z1, GROUND, GROUND + 0.008);

  // Two tables west of the 1.2 m door path at x 1.0…2.6.
  const tables = [
    [-2.25, 1.0],
    [-0.1, 1.95],
  ] as const;
  const chairOffsets = [
    [-0.65, -0.28],
    [0.68, 0.32],
  ] as const;
  const assets = ctx.assets;
  for (const [tx, tz] of tables) {
    if (assets) {
      const table = assets.clone('table');
      ctx.root.addChild(table);
      placeOnGround(table, tx, tz, GROUND, 24, 0.74);
      for (const [dx, dz] of chairOffsets) {
        const cx = tx + dx;
        const cz = tz + dz;
        const yaw = (Math.atan2(tx - cx, tz - cz) * 180) / Math.PI;
        const chair = assets.clone('chair');
        ctx.root.addChild(chair);
        placeOnGround(chair, cx, cz, GROUND, yaw, 0.92);
      }
    } else {
      proceduralTable(b, tx, tz, GROUND);
      for (const [dx, dz] of chairOffsets) {
        const cx = tx + dx;
        const cz = tz + dz;
        proceduralChair(b, cx, cz, Math.atan2(tx - cx, tz - cz), GROUND);
      }
    }
    candleCup(b, tx, tz, GROUND + 0.74);
  }
  planterProp(b, -2.85, 2.15, GROUND);
  menuBoard(b, 0.45, 0.55, GROUND);
}

// ---------------------------------------------------------------------------
// 5. Backdrop and entry point

function backdropEnclosure(b: SliceBuilder): void {
  // A single north plane at z -95 lies past the 200 m far clip on the oblique
  // left-hand rays, which is what exposed the clear-colour seam. Enclose the
  // site in four tall gradient walls instead; every gameplay ray hits one of
  // them within ~145 m, and the top-down view only ever sees ground.
  const x0 = -85;
  const x1 = 95;
  const z0 = -70;
  const z1 = 75;
  const y0 = -20;
  const y1 = 85;
  b.quadUv('backdrop', [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], UV4, [0, 0, 1]);
  b.quadUv('backdrop', [x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], UV4, [0, 0, -1]);
  b.quadUv('backdrop', [x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], UV4, [1, 0, 0]);
  b.quadUv('backdrop', [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], UV4, [-1, 0, 0]);
}

export function build(ctx: C2Context): void {
  const b = ctx.builder();
  ground(b);
  streetHierarchy(b);
  pocketGround(b);
  pocket(b);
  service(b, ctx);
  terrace(b, ctx);
  trees(b, ctx);
  streetLamps(b, ctx);
  backdropEnclosure(b);
  ctx.add(b.build(ctx.stage, ctx.materials, 'c2-environment'), 'c2-environment');
}
