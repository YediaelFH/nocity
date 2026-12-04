/**
 * Production facade kit: smooth local-space geometry for one building.
 *
 * Everything here appends triangles to a `KitBuilder`; nothing creates engine
 * objects, materials, or textures. The caller supplies materials already tinted
 * by `tintsFor(spec)` from the shared C2 material family.
 *
 * SIGN RULE: the sign band emits exactly one `sign`-bucket quad through
 * `signQuad`, using the c.ts V-flip and west-to-east U order. The kit never
 * repaints, clones, or mutates the `sign` material: one visible sign mesh, one
 * intended material, no material-side correction. The caller binds the shared
 * material produced by `createSliceMaterials` / `createC2Materials`.
 *
 * Every local `y` is shifted by `ctx.groundY` before it reaches the builder.
 */

import { mulberry32 } from '../../../core/prng';
import type {
  BuildingSpec,
  BuildingStyle,
  DerivedBuilding,
  FeatureSpec,
  KitBuilder,
  KitContext,
  MaterialKey,
  UV,
  Vec3,
} from './contract';
import { awningRuns, deriveBuilding, entranceLocal } from './contract';
import { buildRoof } from './roof';

type P2 = [number, number];
type Basis = { readonly right: Vec3; readonly up: Vec3; readonly normal: Vec3 };

const FRONT: Basis = { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] };
const EAST: Basis = { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] };
const WEST: Basis = { right: [0, 0, 1], up: [0, 1, 0], normal: [-1, 0, 0] };
const UV_LR: readonly [UV, UV, UV, UV] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const UP: Vec3 = [0, 1, 0];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function mul(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}
function place(center: Vec3, basis: Basis, x: number, y: number, z: number): Vec3 {
  return [
    center[0] + basis.right[0] * x + basis.up[0] * y + basis.normal[0] * z,
    center[1] + basis.right[1] * x + basis.up[1] * y + basis.normal[1] * z,
    center[2] + basis.right[2] * x + basis.up[2] * y + basis.normal[2] * z,
  ];
}
function oBox(b: KitBuilder, key: MaterialKey, center: Vec3, basis: Basis, w: number, h: number, d: number): void {
  b.orientedBox(key, center, [w, h, d], basis.right, basis.up, basis.normal);
}
function oQuad(
  b: KitBuilder,
  key: MaterialKey,
  center: Vec3,
  basis: Basis,
  w: number,
  h: number,
  offset: number,
  expected?: Vec3,
): void {
  const a = place(center, basis, -w / 2, -h / 2, offset);
  const bb = place(center, basis, w / 2, -h / 2, offset);
  const c = place(center, basis, w / 2, h / 2, offset);
  const d = place(center, basis, -w / 2, h / 2, offset);
  b.quadUv(key, a, bb, c, d, UV_LR, expected ?? basis.normal);
}

function chamferRect(x0: number, x1: number, z0: number, z1: number, chamfer: number): P2[] {
  const x = Math.max(0.001, x1 - x0);
  const z = Math.max(0.001, z1 - z0);
  const c = Math.max(0, Math.min(chamfer, x * 0.5, z * 0.5));
  return [
    [x0 + c, z0],
    [x1 - c, z0],
    [x1, z0 + c],
    [x1, z1 - c],
    [x1 - c, z1],
    [x0 + c, z1],
    [x0, z1 - c],
    [x0, z0 + c],
  ];
}

function floorBase(d: DerivedBuilding, floor: number): number {
  return floor === 0 ? 0 : d.groundFloorHeight + (floor - 1) * d.upperFloorHeight;
}
function floorHeight(d: DerivedBuilding, floor: number): number {
  return floor === 0 ? d.groundFloorHeight : d.upperFloorHeight;
}

/** Storefront/servicing depth from `z = 0` back to the solid body. */
function rearInset(d: DerivedBuilding): number {
  const shop = d.front.kind === 'cafe' || d.front.kind === 'shop';
  const wanted = shop ? d.front.recess + 1.35 : 0.4;
  return Math.min(d.footprint.depth - 0.6, Math.max(0.35, wanted));
}

// ---------------------------------------------------------------------------
// Façade grammar: structural identity per style, nudged by palette
//
// The row must read as different buildings, not one building recoloured. Style
// selects a bay pattern (window rhythm and proportion), a storey expression
// (plinth, string courses, first-floor band), a ground-floor read, and a
// cornice/eave profile. Palette only nudges trim so two masses of one style
// still differ in the silhouette. Every value stays inside the existing
// `specEnvelope` allowance (DETAIL_ALLOWANCE 0.32 on the front, roof overhangs
// unchanged) and uses the existing material vocabulary.

type FacadeBayPattern = 'narrow' | 'sash' | 'paired';

interface FacadeGrammar {
  readonly pattern: FacadeBayPattern;
  /** Windows inside one structural bay: one centred, or a pair split by a pier. */
  readonly windowsPerBay: 1 | 2;
  /** Window width in metres before the bay clamp. */
  readonly windowWidth: number;
  /** Window height in metres before the storey-band clamp. */
  readonly windowHeight: number;
  /** Stone pier between paired windows; 0 for single windows. */
  readonly pierWidth: number;
  readonly plinthHeight: number;
  readonly plinthProjection: number;
  readonly stringHeight: number;
  readonly stringDepth: number;
  readonly firstBandHeight: number;
  readonly firstBandDepth: number;
  readonly corniceDepth: number;
  readonly corniceOverhang: number;
}

type GrammarBase = Omit<FacadeGrammar, 'pattern'>;

/**
 * Three bay patterns across the ambient styles:
 * - `narrow`: mercantile buildings; one slender window per bay, heavy plinth.
 * - `sash`: street houses and the café; one tall evenly spaced sash per bay,
 *   deep cornice, light plinth.
 * - `paired`: arcades, inns and apartment masses; two casement windows per bay
 *   with a stone pier between, deeper first-floor band, shallower cornice.
 */
const PATTERN_BY_STYLE: Readonly<Record<BuildingStyle, FacadeBayPattern>> = {
  shophouse: 'narrow',
  workshop: 'narrow',
  warehouse: 'narrow',
  'market-hall': 'narrow',
  townhouse: 'sash',
  'corner-tower': 'sash',
  cafe: 'sash',
  arcade: 'paired',
  inn: 'paired',
  apartment: 'paired',
  'garden-house': 'paired',
  landmark: 'paired',
};

const GRAMMAR_PATTERNS: Readonly<Record<FacadeBayPattern, GrammarBase>> = {
  narrow: {
    windowsPerBay: 1,
    windowWidth: 0.44,
    windowHeight: 1.3,
    pierWidth: 0,
    plinthHeight: 0.64,
    plinthProjection: 0.14,
    stringHeight: 0.1,
    stringDepth: 0.07,
    firstBandHeight: 0.1,
    firstBandDepth: 0.07,
    corniceDepth: 0.18,
    corniceOverhang: 0.24,
  },
  sash: {
    windowsPerBay: 1,
    windowWidth: 0.86,
    windowHeight: 1.72,
    pierWidth: 0,
    plinthHeight: 0.46,
    plinthProjection: 0.09,
    stringHeight: 0.14,
    stringDepth: 0.09,
    firstBandHeight: 0.14,
    firstBandDepth: 0.09,
    corniceDepth: 0.28,
    corniceOverhang: 0.32,
  },
  paired: {
    windowsPerBay: 2,
    windowWidth: 0.62,
    windowHeight: 0.98,
    pierWidth: 0.22,
    plinthHeight: 0.56,
    plinthProjection: 0.12,
    stringHeight: 0.16,
    stringDepth: 0.1,
    firstBandHeight: 0.3,
    firstBandDepth: 0.24,
    corniceDepth: 0.22,
    corniceOverhang: 0.28,
  },
};

/** Resolve the structural grammar for one spec. Pure and deterministic. */
function facadeGrammar(spec: BuildingSpec): FacadeGrammar {
  const pattern = PATTERN_BY_STYLE[spec.style] ?? 'sash';
  const base = GRAMMAR_PATTERNS[pattern];
  const nudge = (spec.palette % 3) * 0.015;
  return {
    pattern,
    ...base,
    plinthHeight: base.plinthHeight + (spec.palette % 2) * 0.02,
    stringDepth: base.stringDepth + (spec.palette % 2) * 0.005,
    // Stay inside the 0.32 m front allowance the envelope reserves.
    corniceDepth: Math.min(0.3, base.corniceDepth + nudge),
    corniceOverhang: Math.min(0.32, base.corniceOverhang + nudge * 0.5),
  };
}

interface Hole {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** A thin wall skin panel band with real rectangular openings. */
function panelsAround(
  b: KitBuilder,
  key: MaterialKey,
  center: Vec3,
  basis: Basis,
  width: number,
  y0: number,
  y1: number,
  holes: readonly Hole[],
  thickness: number,
): void {
  const panel = (x: number, y: number, w: number, h: number): void => {
    if (w <= 0.01 || h <= 0.01) return;
    oBox(b, key, place(center, basis, x, y, -thickness / 2), basis, w, h, thickness);
  };
  const sorted = [...holes].filter((hole) => hole.x1 > -width / 2 && hole.x0 < width / 2).sort((a, bb) => a.x0 - bb.x0);
  let cursor = -width / 2;
  for (const hole of sorted) {
    const hx0 = Math.max(hole.x0, -width / 2);
    const hx1 = Math.min(hole.x1, width / 2);
    if (hx0 > cursor + 0.005) panel((cursor + hx0) / 2, (y0 + y1) / 2, hx0 - cursor, y1 - y0);
    const hy0 = clamp(hole.y0, y0, y1);
    const hy1 = clamp(hole.y1, y0, y1);
    if (hy0 > y0 + 0.005) panel((hx0 + hx1) / 2, (y0 + hy0) / 2, hx1 - hx0, hy0 - y0);
    if (hy1 < y1 - 0.005) panel((hx0 + hx1) / 2, (hy1 + y1) / 2, hx1 - hx0, y1 - hy1);
    cursor = Math.max(cursor, hx1);
  }
  if (cursor < width / 2 - 0.005) panel((cursor + width / 2) / 2, (y0 + y1) / 2, width / 2 - cursor, y1 - y0);
}

// ---------------------------------------------------------------------------
// Openings

interface OpeningOptions {
  readonly glow?: boolean;
  readonly sill?: boolean;
  readonly frame?: MaterialKey;
}

/** A recessed opening with reveal returns, inner frame, sill and lintel. */
function addOpening(
  b: KitBuilder,
  center: Vec3,
  basis: Basis,
  width: number,
  height: number,
  recess: number,
  options: OpeningOptions = {},
): void {
  const r = Math.max(0.14, Math.min(0.18, recess));
  const frame = options.frame ?? 'paintedWood';
  const glass = place(center, basis, 0, 0, -r * 0.5);

  if (options.glow !== false) {
    oQuad(b, 'windowGlow', place(center, basis, 0, 0, -r * 0.78), basis, width - 0.1, height - 0.1, 0);
  }
  oQuad(b, 'glass', glass, basis, width - 0.08, height - 0.08, 0);

  // Inner frame and muntins sit on the glass plane, leaving the reveal void.
  for (const sx of [-1, 1]) {
    oBox(b, frame, place(center, basis, sx * (width / 2 - 0.04), 0, -r * 0.5), basis, 0.08, height, 0.07);
  }
  for (const sy of [-1, 1]) {
    oBox(b, frame, place(center, basis, 0, sy * (height / 2 - 0.04), -r * 0.5), basis, width - 0.16, 0.08, 0.07);
  }
  oBox(b, frame, place(center, basis, 0, 0, -r * 0.5), basis, 0.035, height - 0.12, 0.05);
  oBox(b, frame, place(center, basis, 0, height * 0.15, -r * 0.5), basis, width - 0.12, 0.035, 0.05);

  // Reveal returns on both jambs, head and sill: real depth, not a decal.
  for (const sx of [-1, 1]) {
    oBox(b, 'paintedWood', place(center, basis, (sx * width) / 2, 0, -r / 2), basis, 0.06, height + 0.06, r);
  }
  oBox(b, 'paintedWood', place(center, basis, 0, height / 2 + 0.02, -r / 2), basis, width, 0.06, r);
  oBox(b, 'paintedWood', place(center, basis, 0, -height / 2 - 0.01, -r / 2), basis, width, 0.05, r);

  // Moulded surround.
  for (const sx of [-1, 1]) {
    oBox(b, 'paintedWood', place(center, basis, sx * (width / 2 + 0.05), 0, 0.02), basis, 0.1, height + 0.18, 0.07);
  }
  oBox(b, 'paintedWood', place(center, basis, 0, height / 2 + 0.06, 0.02), basis, width + 0.22, 0.1, 0.07);

  if (options.sill !== false) {
    // Stone sill (0.14 projection) with a drip line under it.
    oBox(b, 'stone', place(center, basis, 0, -height / 2 - 0.07, 0.02), basis, width + 0.28, 0.11, 0.24);
    oBox(b, 'stone', place(center, basis, 0, -height / 2 - 0.145, 0.0), basis, width + 0.16, 0.04, 0.2);
    // Hood/lintel above upper windows, plus its drip shadow line.
    oBox(b, 'paintedWood', place(center, basis, 0, height / 2 + 0.12, 0.02), basis, width + 0.32, 0.11, 0.22);
    oBox(b, 'stone', place(center, basis, 0, height / 2 + 0.05, 0.0), basis, width + 0.26, 0.04, 0.18);
  }
}

/** A cheap side window: real 0.14 reveal, frame and projecting sill. */
function addSideWindow(b: KitBuilder, center: Vec3, basis: Basis, width: number, height: number, recess: number): void {
  const r = Math.max(0.14, Math.min(0.18, recess));
  oQuad(b, 'windowGlow', place(center, basis, 0, 0, -r * 0.8), basis, width - 0.08, height - 0.08, 0);
  oQuad(b, 'glass', place(center, basis, 0, 0, -r * 0.5), basis, width - 0.06, height - 0.06, 0);
  for (const sx of [-1, 1]) {
    oBox(b, 'paintedWood', place(center, basis, sx * (width / 2 - 0.03), 0, -r * 0.5), basis, 0.06, height, 0.06);
    oBox(b, 'paintedWood', place(center, basis, (sx * width) / 2, 0, -r / 2), basis, 0.05, height + 0.05, r);
  }
  for (const sy of [-1, 1]) {
    oBox(b, 'paintedWood', place(center, basis, 0, sy * (height / 2 - 0.03), -r * 0.5), basis, width - 0.1, 0.06, 0.06);
  }
  oBox(b, 'paintedWood', place(center, basis, 0, height / 2, -r / 2), basis, width, 0.05, r);
  oBox(b, 'stone', place(center, basis, 0, -height / 2 - 0.06, 0.02), basis, width + 0.24, 0.1, 0.22);
}

function addDoor(
  b: KitBuilder,
  center: Vec3,
  basis: Basis,
  x: number,
  y0: number,
  height: number,
  width: number,
  recess: number,
): void {
  const r = Math.max(0.14, Math.min(0.18, recess));
  // 0.12 m frame, 0.18 m deep so the jamb returns read in shadow.
  for (const sx of [-1, 1]) {
    oBox(
      b,
      'paintedWood',
      place(center, basis, x + sx * (width / 2 + 0.06), y0 + height / 2, -0.03),
      basis,
      0.12,
      height + 0.12,
      0.18,
    );
    oBox(b, 'paintedWood', place(center, basis, x + (sx * width) / 2, y0 + height / 2, -r / 2), basis, 0.06, height, r);
  }
  oBox(b, 'paintedWood', place(center, basis, x, y0 + height + 0.07, -0.03), basis, width + 0.26, 0.12, 0.18);
  oBox(b, 'paintedWood', place(center, basis, x, y0 + height + 0.01, -r / 2), basis, width, 0.06, r);

  // Recessed leaf with a stepped panel and a hand-pulled reveal.
  oBox(b, 'paintedWood', place(center, basis, x, y0 + height / 2, -r * 0.45), basis, width - 0.08, height - 0.05, 0.08);
  oBox(
    b,
    'timber',
    place(center, basis, x, y0 + height * 0.68, -r * 0.45 + 0.05),
    basis,
    width - 0.3,
    height * 0.38,
    0.04,
  );
  oBox(
    b,
    'timber',
    place(center, basis, x, y0 + height * 0.24, -r * 0.45 + 0.05),
    basis,
    width - 0.3,
    height * 0.3,
    0.04,
  );
  oBox(
    b,
    'metal',
    place(center, basis, x + width * 0.34, y0 + height * 0.48, -r * 0.45 + 0.1),
    basis,
    0.05,
    0.25,
    0.05,
  );
  oBox(b, 'stone', place(center, basis, x, y0 + 0.05, 0.1), basis, width + 0.4, 0.16, 0.34);
}

// ---------------------------------------------------------------------------
// Cloth awning (parametric grid adapted from A's validated addAwning)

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

function clothAwning(b: KitBuilder, o: AwningOptions): void {
  const point = (u: number, t: number): Vec3 => {
    const x = o.centerX + (u * 2 - 1) * o.halfWidth;
    const z = o.wallZ + (o.frontZ - o.wallZ) * t;
    const base = o.wallY + (o.frontY - o.wallY) * t;
    const droop = o.sag * Math.sin(Math.PI * u) * t * t;
    const ripple = o.wave * Math.sin(u * Math.PI * 6 + 0.4) * t * t;
    return [x, base - droop + ripple, z];
  };
  const normalAt = (u: number, t: number): Vec3 => {
    const e = 0.01;
    const du = sub(point(Math.min(1, u + e), t), point(Math.max(0, u - e), t));
    const dt = sub(point(u, Math.min(1, t + e)), point(u, Math.max(0, t - e)));
    const n = norm(cross(dt, du));
    return n[1] < 0 ? mul(n, -1) : n;
  };

  for (let i = 0; i < o.cols; i++) {
    const u0 = i / o.cols;
    const u1 = (i + 1) / o.cols;
    for (let j = 0; j < o.rows; j++) {
      const t0 = j / o.rows;
      const t1 = (j + 1) / o.rows;
      b.quadSmooth(
        'cloth',
        [point(u0, t0), point(u1, t0), point(u1, t1), point(u0, t1)],
        [normalAt(u0, t0), normalAt(u1, t0), normalAt(u1, t1), normalAt(u0, t1)],
        [
          [u0, 1 - t0],
          [u1, 1 - t0],
          [u1, 1 - t1],
          [u0, 1 - t1],
        ],
        UP,
      );
    }
  }

  // Scalloped valance.
  const seam = Math.max(12, o.cols * 2);
  for (let i = 0; i < seam; i++) {
    const u0 = i / seam;
    const u1 = (i + 1) / seam;
    const top0 = point(u0, 1);
    const top1 = point(u1, 1);
    const scallop0 = Math.sin(Math.PI * ((u0 * 12) % 1));
    const scallop1 = Math.sin(Math.PI * ((u1 * 12) % 1));
    const bottom0: Vec3 = [top0[0], top0[1] - o.valanceDrop - o.valanceScallop * scallop0, top0[2]];
    const bottom1: Vec3 = [top1[0], top1[1] - o.valanceDrop - o.valanceScallop * scallop1, top1[2]];
    b.quadUv('cloth', top0, top1, bottom1, bottom0, UV_LR, [0, 0, 1]);
  }
  // Side falls close the open ends.
  for (const u of [0, 1]) {
    const wall = point(u, 0);
    const front = point(u, 1);
    const low: Vec3 = [front[0], front[1] - o.valanceDrop * 0.65, front[2]];
    b.flat('cloth', wall, front, low, [u === 0 ? -1 : 1, 0, 0]);
  }

  // Hem rod and brass arms (small radii keep them reading as metal).
  const x0 = o.centerX - o.halfWidth;
  const x1 = o.centerX + o.halfWidth;
  b.tube(
    'metal',
    [
      [x0, o.frontY + 0.02, o.frontZ + 0.01],
      [x1, o.frontY + 0.02, o.frontZ + 0.01],
    ],
    [0.018, 0.018],
    6,
  );
  for (const s of [-1, 1]) {
    const x = o.centerX + s * o.halfWidth * 0.92;
    b.tube(
      'metal',
      [
        [x, o.wallY - 0.12, o.wallZ + 0.01],
        [x, o.frontY + 0.01, o.frontZ - 0.02],
      ],
      [0.025, 0.02],
      6,
    );
  }
  for (let i = 0; i < o.bulbs; i++) {
    const x = x0 + 0.22 + (i * (x1 - x0 - 0.44)) / Math.max(1, o.bulbs - 1);
    b.ellipsoid('bulb', [x, o.frontY - 0.015, o.frontZ + 0.06], [0.04, 0.05, 0.04], 7, 2, 210 + i);
  }
}

// ---------------------------------------------------------------------------
// Sign: one visible mesh, one intended material, no material-side correction

/**
 * The single visible sign face. Vertices run west-to-east on the bottom edge
 * then east-to-west on top, with the c.ts V-flip UVs `[[0,1],[1,1],[1,0],[0,0]]`
 * and a `+z` normal. The `sign` material is never cloned, repainted, or given a
 * map transform: the caller binds the shared `createSliceMaterials` material.
 */
export function signQuad(
  builder: KitBuilder,
  centerX: number,
  centerY: number,
  z: number,
  width: number,
  height: number,
): void {
  const x0 = centerX - width / 2;
  const x1 = centerX + width / 2;
  const y0 = centerY - height / 2;
  const y1 = centerY + height / 2;
  const uvs: readonly [UV, UV, UV, UV] = [
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
  ];
  builder.quadUv('sign', [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], uvs, [0, 0, 1]);
}

// ---------------------------------------------------------------------------
// Shell

/** Primary mass, plinth, string courses, and the eave band. */
export function buildShell(spec: BuildingSpec, ctx: KitContext): void {
  const d = deriveBuilding(spec);
  const grammar = facadeGrammar(spec);
  const b = ctx.builder;
  const g = ctx.groundY;
  const halfWidth = d.footprint.width / 2;
  const depth = d.footprint.depth;
  const chamfer = clamp(Math.min(d.footprint.width, depth) * 0.035, 0.06, 0.22);
  const inset = rearInset(d);
  const sideInset = 0.18;

  // One chamfered prism carries the full wall height; the front and side skins
  // sit in front of it, never creating a bare box. The body is inset on both
  // sides so side openings are real holes with reveal returns.
  b.prism(
    'plaster',
    chamferRect(-halfWidth + sideInset, halfWidth - sideInset, -depth, -inset, chamfer),
    g,
    g + d.eave,
  );
  if (inset > 0.22) {
    b.prism(
      'plaster',
      chamferRect(-halfWidth + sideInset, halfWidth - sideInset, -inset, -0.18, chamfer),
      g + d.groundFloorHeight,
      g + d.eave,
    );
  }

  // Stepped stone plinth: height and projection come from the grammar, so a
  // mercantile base reads heavier than a street house or a paired-bay mass.
  b.prism(
    'stone',
    chamferRect(
      -halfWidth - grammar.plinthProjection,
      halfWidth + grammar.plinthProjection,
      -depth - grammar.plinthProjection,
      grammar.plinthProjection,
      chamfer + 0.02,
    ),
    g,
    g + grammar.plinthHeight,
  );
  b.prism(
    'stone',
    chamferRect(
      -halfWidth - grammar.plinthProjection * 0.8,
      halfWidth + grammar.plinthProjection * 0.8,
      -depth - grammar.plinthProjection * 0.8,
      grammar.plinthProjection * 0.8,
      chamfer,
    ),
    g + grammar.plinthHeight,
    g + grammar.plinthHeight + 0.09,
  );

  // String courses between floors. The first band is the storey break, so its
  // height/projection can differ from the regular upper bands per pattern.
  for (let floor = 1; floor < d.floors; floor++) {
    const y = g + d.groundFloorHeight + (floor - 1) * d.upperFloorHeight;
    const bandHeight = floor === 1 ? grammar.firstBandHeight : grammar.stringHeight;
    const bandDepth = floor === 1 ? grammar.firstBandDepth : grammar.stringDepth;
    b.prism(
      'stone',
      chamferRect(-halfWidth - bandDepth, halfWidth + bandDepth, -depth - bandDepth, bandDepth, chamfer),
      y - bandHeight / 2,
      y + bandHeight / 2,
    );
  }

  // Cornice/eave band: stone sub-band plus the painted main band. Depth and
  // eave projection vary per pattern so the skyline is not one repeated line.
  b.prism(
    'stone',
    chamferRect(
      -halfWidth - grammar.corniceDepth,
      halfWidth + grammar.corniceDepth,
      -depth - grammar.corniceDepth,
      grammar.corniceDepth,
      chamfer,
    ),
    g + d.eave - 0.46,
    g + d.eave - 0.36,
  );
  b.prism(
    'paintedWood',
    chamferRect(
      -halfWidth - grammar.corniceOverhang,
      halfWidth + grammar.corniceOverhang,
      -depth - grammar.corniceOverhang,
      grammar.corniceOverhang,
      chamfer,
    ),
    g + d.eave - 0.38,
    g + d.eave - 0.14,
  );

  // Stone quoin chain at all four corners on every storey: one wrapped block
  // per corner reads on both the front/rear and side faces.
  for (let floor = 0; floor < d.floors; floor++) {
    const base = floor === 0 ? 0 : d.groundFloorHeight + (floor - 1) * d.upperFloorHeight;
    const storey = floor === 0 ? d.groundFloorHeight : d.upperFloorHeight;
    const blocks = 5;
    const step = storey / blocks;
    for (let i = 0; i < blocks; i++) {
      const bh = clamp(step - 0.04, 0.3, 0.44);
      const y = g + base + (i + 0.5) * step;
      const bw = i % 2 === 0 ? 0.24 : 0.18;
      for (const sx of [-1, 1]) {
        for (const zCorner of [0, -depth]) {
          const cz = zCorner === 0 ? -0.04 : -depth + 0.04;
          b.box('stone', [sx * (halfWidth - 0.04), y, cz], [bw, bh, bw]);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Sides

export function buildSides(spec: BuildingSpec, ctx: KitContext): void {
  const d = deriveBuilding(spec);
  const grammar = facadeGrammar(spec);
  const b = ctx.builder;
  const g = ctx.groundY;
  const halfWidth = d.footprint.width / 2;
  const depth = d.footprint.depth;
  const zc = -depth / 2;
  const plinthTop = grammar.plinthHeight;
  const service = spec.style === 'workshop' || spec.style === 'warehouse';

  for (const side of ['left', 'right'] as const) {
    const sx = side === 'right' ? 1 : -1;
    const basis = sx > 0 ? EAST : WEST;
    const face: Vec3 = [sx * halfWidth, 0, zc];

    // Plinth/water-table return, matched to the front storey expression.
    b.box('stone', [sx * (halfWidth + 0.04), g + plinthTop / 2, zc], [0.12, plinthTop, Math.max(0.2, depth - 0.12)]);
    b.box('stone', [sx * (halfWidth + 0.03), g + plinthTop + 0.03, zc], [0.1, 0.06, Math.max(0.2, depth - 0.1)]);

    // Rear-corner downpipe with a hopper head.
    const pipeX = sx * (halfWidth - 0.02);
    const pipeZ = -depth + 0.15;
    b.tube(
      'metal',
      [
        [pipeX, g + d.eave - 0.24, pipeZ],
        [pipeX, g + d.eave - 0.38, pipeZ + 0.05],
        [pipeX, g + 0.28, pipeZ + 0.05],
      ],
      [0.05, 0.05, 0.045],
      7,
    );
    b.box('metal', [pipeX, g + d.eave - 0.48, pipeZ], [0.2, 0.26, 0.18]);
    b.box('metal', [pipeX, g + d.eave - 0.33, pipeZ], [0.24, 0.05, 0.22]);
    for (const y of [g + 1.4, g + d.eave * 0.55, g + d.eave - 0.85]) {
      b.box('metal', [pipeX, y, pipeZ + 0.05], [0.09, 0.07, 0.09]);
    }

    // Ground-floor side skin: a service door on utility styles; every inhabited
    // style gets a real recessed side opening instead of a blind panel, so a
    // wall exposed at a passage reads as a used building.
    const groundHoles: Hole[] = service
      ? [{ x0: -0.5, x1: 0.5, y0: g + plinthTop, y1: g + plinthTop + 2.04 }]
      : [{ x0: -0.55, x1: 0.55, y0: g + plinthTop + 0.42, y1: g + plinthTop + 1.86 }];
    panelsAround(b, 'plaster', face, basis, depth, g + plinthTop, g + d.groundFloorHeight, groundHoles, 0.18);
    if (service) {
      addDoor(b, face, basis, 0, g + plinthTop, 2.0, 0.95, 0.14);
    } else {
      addSideWindow(b, [sx * halfWidth, g + plinthTop + 1.14, zc], basis, 1.0, 1.28, 0.14);
    }

    // Upper side windows: one per floor on utility styles, and a second window
    // toward the street on inhabited styles, so an exposed side wall carries a
    // readable rhythm instead of one small hole on a blank panel.
    if (d.floors > 1) {
      const offset = Math.max(0, Math.min(depth * 0.26, depth / 2 - 0.6));
      const columns = service ? [0] : [0, sx > 0 ? offset : -offset];
      const holes: Hole[] = [];
      const centres: { y: number; z: number }[] = [];
      for (let floor = 1; floor < d.floors; floor++) {
        const base = d.groundFloorHeight + (floor - 1) * d.upperFloorHeight;
        const y = g + base + Math.min(d.upperFloorHeight * 0.56, 1.5);
        for (const column of columns) {
          centres.push({ y, z: zc - sx * column });
          holes.push({ x0: column - 0.36, x1: column + 0.36, y0: y - 0.45, y1: y + 0.45 });
        }
      }
      panelsAround(b, 'plaster', face, basis, depth, g + d.groundFloorHeight, g + d.eave, holes, 0.18);
      for (const centre of centres) {
        addSideWindow(b, [sx * halfWidth, centre.y, centre.z], basis, 0.72, 0.9, 0.14);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Front: ground storefronts and houses

function addShutterPanel(b: KitBuilder, x: number, y: number, width: number, height: number): void {
  const slats = 6;
  for (let i = 0; i < slats; i++) {
    const sy = y + height / 2 - 0.08 - (i * (height - 0.16)) / (slats - 1);
    b.orientedBox('paintedWood', [x, sy, i % 2 === 0 ? 0.055 : 0.075], [width, 0.05, 0.035], [1, 0, 0], UP, [0, 0, 1]);
  }
  for (const sx of [-1, 1]) {
    b.box('paintedWood', [x + (sx * width) / 2, y, 0.05], [0.06, height, 0.08]);
  }
  b.box('paintedWood', [x, y + height / 2 + 0.02, 0.05], [width, 0.05, 0.08]);
  b.box('paintedWood', [x, y - height / 2 - 0.02, 0.05], [width, 0.05, 0.08]);
}

function buildShopFront(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const halfWidth = width / 2;
  const floorH = d.groundFloorHeight;
  const plinthTop = facadeGrammar(spec).plinthHeight;
  const pier = clamp(width * 0.07, 0.28, 0.5);
  const openL = -halfWidth + pier;
  const openR = halfWidth - pier;
  const recess = Math.max(0.12, d.front.recess);
  const glassZ = -recess;
  const shopTop = Math.max(plinthTop + 1.05, Math.min(2.65, floorH - 0.95));
  const backZ = -(recess + 1.15);
  const glassBottom = g + plinthTop + 0.45;
  const glassTop = g + shopTop - 0.06;
  const doorX = d.front.doorAt * width;

  // Interior volume behind the glazing.
  b.box('plaster', [0, g + (plinthTop + shopTop) / 2, backZ - 0.04], [openR - openL, shopTop - plinthTop, 0.08]);
  for (const x of [openL, openR]) {
    b.box(
      'plaster',
      [x, g + (plinthTop + shopTop) / 2, (glassZ + backZ) / 2],
      [0.08, shopTop - plinthTop, glassZ - backZ],
    );
  }
  b.box('plaster', [0, g + shopTop - 0.04, (glassZ + backZ) / 2], [openR - openL, 0.08, glassZ - backZ]);
  b.box('timber', [0, g + plinthTop + 0.03, backZ / 2], [openR - openL, 0.06, -backZ]);
  b.quadUv(
    'interior',
    [openL + 0.1, g + plinthTop + 0.08, backZ + 0.012],
    [openR - 0.1, g + plinthTop + 0.08, backZ + 0.012],
    [openR - 0.1, g + shopTop - 0.08, backZ + 0.012],
    [openL + 0.1, g + shopTop - 0.08, backZ + 0.012],
    UV_LR,
    [0, 0, 1],
  );
  // Lit shelf plane 0.30 m behind the glass: ambient storefronts stay readable.
  b.quadUv(
    'interior',
    [openL + 0.08, g + plinthTop + 0.1, glassZ - 0.3],
    [openR - 0.08, g + plinthTop + 0.1, glassZ - 0.3],
    [openR - 0.08, g + shopTop - 0.12, glassZ - 0.3],
    [openL + 0.08, g + shopTop - 0.12, glassZ - 0.3],
    UV_LR,
    [0, 0, 1],
  );
  const counterW = Math.max(0.8, Math.min(2.0, openR - openL - 0.4));
  const counterX = clamp(doorX - 0.6, openL + counterW / 2 + 0.1, openR - counterW / 2 - 0.1);
  b.box('timber', [counterX, g + 1.0, backZ + 0.5], [counterW, 0.9, 0.4]);
  b.box('timber', [counterX, g + 0.58, backZ + 0.48], [counterW + 0.04, 0.06, 0.46]);
  for (const offset of [-0.4, 0.5]) {
    const x = clamp(counterX + offset, openL + 0.15, openR - 0.15);
    b.tube(
      'metal',
      [
        [x, g + shopTop - 0.25, backZ + 0.7],
        [x, g + shopTop - 0.62, backZ + 0.7],
      ],
      [0.012, 0.012],
      5,
    );
    b.ellipsoid('bulb', [x, g + shopTop - 0.68, backZ + 0.7], [0.07, 0.09, 0.07], 8, 3, 240 + Math.round(x * 10));
  }

  // Glazing, stall riser, mullions, rails.
  b.quadUv(
    'glass',
    [openL, glassBottom, glassZ],
    [openR, glassBottom, glassZ],
    [openR, glassTop, glassZ],
    [openL, glassTop, glassZ],
    UV_LR,
    [0, 0, 1],
  );
  b.box('timber', [0, g + plinthTop + 0.225, glassZ + 0.02], [openR - openL, 0.45, 0.1]);
  const bays = Math.max(1, d.front.bays);
  for (let i = 0; i <= bays; i++) {
    const x = openL + ((openR - openL) * i) / bays;
    b.box(
      'paintedWood',
      [x, g + (plinthTop + 0.45 + shopTop) / 2, glassZ + 0.04],
      [0.07, shopTop - plinthTop - 0.51, 0.14],
    );
  }
  b.box('paintedWood', [0, glassTop, glassZ + 0.04], [openR - openL, 0.08, 0.13]);
  b.box('paintedWood', [0, glassBottom, glassZ + 0.04], [openR - openL, 0.06, 0.12]);
  const transomY = glassBottom + (glassTop - glassBottom) * 0.64;
  b.box('paintedWood', [0, transomY, glassZ + 0.05], [openR - openL, 0.07, 0.15]);
  // Lit transom strip and two pendant bulbs in the recess.
  b.quadUv(
    'windowGlow',
    [openL + 0.06, glassTop - 0.38, glassZ + 0.008],
    [openR - 0.06, glassTop - 0.38, glassZ + 0.008],
    [openR - 0.06, glassTop - 0.14, glassZ + 0.008],
    [openL + 0.06, glassTop - 0.14, glassZ + 0.008],
    UV_LR,
    [0, 0, 1],
  );
  for (const px of [openL + 0.5, openR - 0.5]) {
    b.tube(
      'metal',
      [
        [px, transomY, glassZ + 0.18],
        [px, transomY - 0.34, glassZ + 0.18],
      ],
      [0.012, 0.012],
      5,
    );
    b.ellipsoid('bulb', [px, transomY - 0.42, glassZ + 0.18], [0.06, 0.08, 0.06], 7, 2, 600 + Math.round(px * 10));
  }

  // Niche jambs and ceiling between the front plane and the glazing.
  for (const x of [openL, openR]) {
    b.box('plaster', [x, g + (plinthTop + shopTop) / 2, glassZ / 2], [0.12, shopTop - plinthTop, -glassZ]);
  }
  b.box('plaster', [0, g + shopTop - 0.02, glassZ / 2], [openR - openL, 0.08, -glassZ]);

  // Door leaf, transom, and threshold.
  addDoor(b, [0, 0, 0], FRONT, doorX, g + plinthTop + 0.02, 2.16, 0.95, recess);

  // Brand gating: only the café anchor with the explicit `sign` feature emits
  // the shared café canvas. Every other sign request is a generic blank board.
  const branded = spec.style === 'cafe' && spec.features.includes('sign');
  const wantsSign = spec.features.includes('sign');
  const signWidth = wantsSign ? d.front.signWidth : 0;
  if (signWidth > 0) {
    // The board belongs to the entrance bay: keep the design width and clamp
    // its centre so it stays fully on the frontage.
    const anchor = entranceLocal(spec).x;
    const signW = Math.min(signWidth, width - 1.2);
    const limit = Math.max(0, halfWidth - 0.3 - signW / 2);
    const signCentre = clamp(anchor, -limit, limit);
    const signH = clamp(signW * 0.2, 0.75, 0.95);
    const signY = g + Math.min(floorH - 0.12 - signH / 2, shopTop + 0.24 + signH / 2);
    b.box('timber', [signCentre, signY, 0.02], [signW + 0.16, signH + 0.14, 0.08]);
    if (branded) {
      signQuad(b, signCentre, signY, 0.075, signW, signH);
    } else {
      // Generic shop board: painted inset panel and a thin border, no text and
      // no `sign` bucket, so the café canvas cannot leak onto other buildings.
      b.box('paintedWood', [signCentre, signY, 0.07], [signW - 0.14, signH - 0.14, 0.02]);
      for (const sy of [-1, 1]) {
        b.box('paintedWood', [signCentre, signY + sy * (signH / 2 - 0.04), 0.082], [signW - 0.14, 0.05, 0.02]);
      }
      for (const sx of [-1, 1]) {
        b.box('paintedWood', [signCentre + sx * (signW / 2 - 0.07), signY, 0.082], [0.05, signH - 0.14, 0.02]);
      }
    }
    for (const sy of [-1, 1]) {
      b.box('paintedWood', [signCentre, signY + sy * (signH / 2 + 0.09), 0.06], [signW + 0.24, 0.05, 0.1]);
    }
  }

  // Sagging cloth awning; runs derive from the bay growtn. The inn clears a
  // gap for its projecting entrance porch, so the shelter reads as a doorway
  // rather than a continuous shop band.
  const wallY = g + shopTop + 0.02;
  const awningRunsForSpec = spec.style === 'inn' ? innAwningRuns(d, doorX) : awningRuns(d);
  for (const run of awningRunsForSpec) {
    const half = Math.min(run.width / 2, halfWidth - Math.abs(run.x) - 0.08);
    if (half < 0.5) continue;
    const projection = d.front.awning?.projection ?? 1.4;
    clothAwning(b, {
      centerX: run.x,
      halfWidth: half,
      wallZ: 0.03,
      frontZ: projection,
      wallY,
      frontY: wallY - projection * 0.32,
      sag: d.front.awning?.sag ?? 0.07,
      wave: 0.02,
      valanceDrop: 0.16,
      valanceScallop: 0.06,
      cols: 24,
      rows: 5,
      bulbs: 5,
    });
  }

  // Ground wall skin with a real opening for the storefront.
  panelsAround(
    b,
    'plaster',
    [0, 0, 0],
    FRONT,
    width,
    g + plinthTop,
    g + floorH,
    [{ x0: openL, x1: openR, y0: g + plinthTop, y1: g + shopTop }],
    0.18,
  );

  // Arcade columns when the integration feature asks for them.
  if (spec.features.includes('arcade')) {
    for (let i = 0; i <= bays; i++) {
      const x = openL + ((openR - openL) * i) / bays;
      b.prism('plaster', chamferRect(x - 0.18, x + 0.18, -0.1, 0.32, 0.05), g + plinthTop, g + shopTop);
      b.box('stone', [x, g + shopTop + 0.06, 0.18], [0.5, 0.12, 0.5]);
    }
  }

  // The inn gets a different entrance form: a stone threshold, portal and a
  // projecting front-gabled porch at the pinned door, not a second shop band.
  if (spec.style === 'inn') buildInnEntrance(spec, d, ctx, doorX);
}

/**
 * Awning runs split around the inn entrance so the porch can project without
 * cutting through cloth. Short remnants below 0.7 m are dropped; the remaining
 * run still shelters the shop window beside the door.
 */
function innAwningRuns(d: DerivedBuilding, doorX: number): readonly { x: number; width: number }[] {
  const gapHalf = 1.1;
  const out: { x: number; width: number }[] = [];
  for (const run of awningRuns(d)) {
    const left = run.x - run.width / 2;
    const right = run.x + run.width / 2;
    const gapL = doorX - gapHalf;
    const gapR = doorX + gapHalf;
    if (right <= gapL || left >= gapR) {
      out.push(run);
      continue;
    }
    if (gapL - left >= 0.7) out.push({ x: (left + gapL) / 2, width: gapL - left });
    if (right - gapR >= 0.7) out.push({ x: (gapR + right) / 2, width: right - gapR });
  }
  return out;
}

/**
 * Inn entrance: a raised stone threshold, a framed portal, a front-gabled
 * porch on timber posts, wall lanterns and a hanging board. It changes the
 * depth and silhouette of the entrance rather than layering trim on the shop
 * front, and it stays inside the derived envelope at the pinned door.
 */
function buildInnEntrance(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext, doorX: number): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const halfWidth = d.footprint.width / 2;
  const plinthTop = facadeGrammar(spec).plinthHeight;
  const doorH = 2.12;
  const doorTop = g + plinthTop + doorH;
  const eaveY = doorTop + 0.66;
  const ridgeY = eaveY + 0.36;
  const frontZ = 1.12;
  const zBack = 0.03;
  const zFront = frontZ + 0.08;
  const postOffset = 0.7;
  const postL = clamp(doorX - postOffset, -halfWidth + 0.22, halfWidth - 0.22);
  const postR = clamp(doorX + postOffset, -halfWidth + 0.22, halfWidth - 0.22);
  const eaveL = clamp(postL - 0.3, -halfWidth + 0.12, halfWidth - 0.12);
  const eaveR = clamp(postR + 0.3, -halfWidth + 0.12, halfWidth - 0.12);

  // Projecting stone threshold steps, then the framed portal.
  b.box('stone', [doorX, g + 0.15, 0.52], [1.74, 0.16, 0.42]);
  b.box('stone', [doorX, g + 0.05, 0.72], [1.5, 0.1, 0.3]);
  for (const sx of [-1, 1]) {
    b.box('stone', [doorX + sx * 0.74, g + plinthTop + 1.02, 0.1], [0.2, 2.04, 0.24]);
    b.box('stone', [doorX + sx * 0.7, g + plinthTop + 0.16, 0.14], [0.32, 0.32, 0.34]);
  }
  b.box('stone', [doorX, doorTop + 0.14, 0.12], [1.72, 0.24, 0.3]);
  b.box('paintedWood', [doorX, doorTop + 0.02, 0.16], [1.58, 0.08, 0.32]);
  // Shallow carved pediment above the lintel.
  b.flat(
    'stone',
    [doorX - 0.7, doorTop + 0.28, 0.16],
    [doorX + 0.7, doorTop + 0.28, 0.16],
    [doorX, doorTop + 0.58, 0.12],
    [0, 0, 1],
  );

  // Porch posts and the front-gabled hood.
  for (const px of [postL, postR]) {
    b.box('stone', [px, g + 0.12, frontZ], [0.28, 0.24, 0.28]);
    b.box('timber', [px, g + (eaveY - g) / 2 + 0.04, frontZ], [0.17, eaveY - g - 0.08, 0.17]);
    b.box('timber', [px, eaveY - 0.14, frontZ], [0.34, 0.16, 0.34]);
  }
  b.box('timber', [doorX, eaveY - 0.1, frontZ], [eaveR - eaveL, 0.18, 0.2]);
  b.box('timber', [doorX, eaveY - 0.06, (zBack + frontZ) / 2], [eaveR - eaveL, 0.14, frontZ - zBack]);
  const uvZ = (zFront - zBack) / 1.4;
  const uvL = Math.hypot(Math.abs(doorX - eaveL), ridgeY - eaveY) / 1.4;
  const uvR = Math.hypot(Math.abs(doorX - eaveR), ridgeY - eaveY) / 1.4;
  b.quadUv(
    'roof',
    [doorX, ridgeY, zBack],
    [doorX, ridgeY, zFront],
    [eaveL, eaveY, zFront],
    [eaveL, eaveY, zBack],
    [
      [0, 0],
      [uvZ, 0],
      [uvZ, uvL],
      [0, uvL],
    ],
    [-0.6, 0.8, 0],
  );
  b.quadUv(
    'roof',
    [doorX, ridgeY, zBack],
    [eaveR, eaveY, zBack],
    [eaveR, eaveY, zFront],
    [doorX, ridgeY, zFront],
    [
      [0, 0],
      [uvR, 0],
      [uvR, uvZ],
      [0, uvZ],
    ],
    [0.6, 0.8, 0],
  );
  b.flat('plaster', [eaveL, eaveY, zFront], [eaveR, eaveY, zFront], [doorX, ridgeY, zFront], [0, 0, 1]);
  b.tube(
    'roof',
    [
      [doorX, ridgeY + 0.01, zBack],
      [doorX, ridgeY + 0.01, zFront],
    ],
    [0.05, 0.05],
    5,
  );
  for (const ex of [eaveL, eaveR]) {
    b.box('paintedWood', [ex, eaveY - 0.04, (zBack + zFront) / 2], [0.08, 0.1, zFront - zBack]);
  }

  // Two wall lanterns framing the door.
  for (const sx of [-1, 1]) {
    const lx = clamp(doorX + sx * 0.62, -halfWidth + 0.25, halfWidth - 0.25);
    b.box('metal', [lx, doorTop - 0.12, 0.16], [0.09, 0.09, 0.24]);
    b.box('metal', [lx, doorTop - 0.24, 0.27], [0.2, 0.24, 0.2]);
    b.ellipsoid('bulb', [lx, doorTop - 0.24, 0.28], [0.07, 0.09, 0.07], 7, 2, 710 + Math.round(lx * 10));
    b.box('metal', [lx, doorTop - 0.38, 0.27], [0.22, 0.04, 0.22]);
  }

  // A hanging board on a bracket, clear of the porch eaves.
  const side = doorX <= 0 ? 1 : -1;
  const signX = clamp(doorX + side * 1.3, -halfWidth + 0.35, halfWidth - 0.35);
  const signY = eaveY + 0.42;
  b.tube(
    'metal',
    [
      [signX, signY, 0.04],
      [signX, signY, 0.72],
    ],
    [0.024, 0.024],
    5,
  );
  b.tube(
    'metal',
    [
      [signX, signY, 0.66],
      [signX, signY - 0.14, 0.66],
    ],
    [0.016, 0.016],
    4,
  );
  b.box('timber', [signX, signY - 0.5, 0.64], [0.58, 0.72, 0.07]);
  b.box('paintedWood', [signX, signY - 0.5, 0.68], [0.46, 0.58, 0.02]);
}

/**
 * Open arcade frontage: a deep, pier-framed loggia with a timber soffit, a
 * raised threshold and the lit shop set back at the body face. The pinned door
 * keeps its x; the sheltered, open depth is the use cue rather than applied
 * trim on the same shallow storefront.
 */
function buildArcadeFront(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const halfWidth = width / 2;
  const floorH = d.groundFloorHeight;
  const plinthTop = facadeGrammar(spec).plinthHeight;
  const pierW = clamp(width * 0.07, 0.3, 0.52);
  const openL = -halfWidth + pierW;
  const openR = halfWidth - pierW;
  const bays = Math.max(2, d.front.bays);
  const shopTop = Math.max(plinthTop + 1.05, Math.min(2.65, floorH - 0.95));
  const doorX = d.front.doorAt * width;
  const outerZ = 0.3;
  const backZ = -Math.max(1.0, Math.min(rearInset(d) - 0.18, d.footprint.depth - 0.6));

  // Street-line skin: only the band over the opening and the two end returns.
  panelsAround(
    b,
    'plaster',
    [0, 0, 0],
    FRONT,
    width,
    g + plinthTop,
    g + floorH,
    [{ x0: openL, x1: openR, y0: g + plinthTop, y1: g + shopTop }],
    0.18,
  );

  // Bay piers, deep enough to shade the walk and framed by stone bases/caps.
  for (let i = 0; i <= bays; i++) {
    const px = openL + ((openR - openL) * i) / bays;
    b.prism(
      'stone',
      chamferRect(px - pierW / 2 - 0.04, px + pierW / 2 + 0.04, -0.54, outerZ + 0.02, 0.05),
      g,
      g + plinthTop + 0.08,
    );
    b.prism('plaster', chamferRect(px - pierW / 2, px + pierW / 2, -0.5, outerZ, 0.06), g + plinthTop, g + shopTop);
    b.box('stone', [px, g + shopTop - 0.05, (outerZ - 0.5) / 2], [pierW + 0.14, 0.16, outerZ + 0.5]);
  }

  // Soffit, cross beams and outer fascia: the cover that makes it an arcade.
  const soffitZ = (outerZ + backZ) / 2;
  b.box('timber', [0, g + shopTop + 0.08, soffitZ], [width, 0.14, outerZ - backZ + 0.08]);
  for (let i = 0; i <= bays; i++) {
    const px = openL + ((openR - openL) * i) / bays;
    b.box('timber', [px, g + shopTop - 0.02, soffitZ], [0.16, 0.18, outerZ - backZ]);
  }
  b.box('timber', [0, g + shopTop + 0.18, outerZ], [width, 0.24, 0.16]);

  // Side returns close the loggia against the neighbours.
  for (const sx of [-1, 1]) {
    b.box(
      'plaster',
      [sx * (halfWidth - 0.09), g + (plinthTop + shopTop) / 2, (outerZ + backZ) / 2],
      [0.18, shopTop - plinthTop, outerZ - backZ],
    );
  }

  // Continuous raised threshold.
  b.box('stone', [0, g + 0.09, outerZ + 0.16], [openR - openL + 0.4, 0.18, 0.38]);
  b.box('stone', [0, g + 0.03, outerZ + 0.38], [openR - openL + 0.2, 0.09, 0.24]);

  // The lit shop front sits back at the body face. The interior wash stays
  // behind the door leaf so it cannot cover the entrance.
  const glassZ = backZ + 0.06;
  const interiorZ = backZ - 0.12;
  const glassBottom = g + plinthTop + 0.5;
  const glassTop = g + shopTop - 0.22;
  const doorHalf = 0.55;
  const glassRuns: readonly (readonly [number, number])[] = [
    [openL + 0.12, doorX - doorHalf],
    [doorX + doorHalf, openR - 0.12],
  ];
  b.quadUv(
    'interior',
    [openL + 0.12, glassBottom, interiorZ],
    [openR - 0.12, glassBottom, interiorZ],
    [openR - 0.12, glassTop, interiorZ],
    [openL + 0.12, glassTop, interiorZ],
    UV_LR,
    [0, 0, 1],
  );
  for (const [x0, x1] of glassRuns) {
    if (x1 - x0 < 0.2) continue;
    b.quadUv(
      'glass',
      [x0, glassBottom, glassZ],
      [x1, glassBottom, glassZ],
      [x1, glassTop, glassZ],
      [x0, glassTop, glassZ],
      UV_LR,
      [0, 0, 1],
    );
    b.quadUv(
      'windowGlow',
      [x0 + 0.03, glassBottom + 0.04, glassZ - 0.02],
      [x1 - 0.03, glassBottom + 0.04, glassZ - 0.02],
      [x1 - 0.03, glassTop - 0.04, glassZ - 0.02],
      [x0 + 0.03, glassTop - 0.04, glassZ - 0.02],
      UV_LR,
      [0, 0, 1],
    );
  }
  const mullions = Math.max(2, Math.round((openR - openL) / 1.4));
  for (let i = 0; i <= mullions; i++) {
    const px = openL + 0.12 + ((openR - openL - 0.24) * i) / mullions;
    if (Math.abs(px - doorX) < doorHalf + 0.06) continue;
    b.box('paintedWood', [px, (glassBottom + glassTop) / 2, glassZ + 0.03], [0.07, glassTop - glassBottom, 0.1]);
  }
  const transomY = glassBottom + (glassTop - glassBottom) * 0.66;
  for (const [x0, x1] of glassRuns) {
    if (x1 - x0 < 0.2) continue;
    const xc = (x0 + x1) / 2;
    const w = x1 - x0;
    b.box('paintedWood', [xc, transomY, glassZ + 0.04], [w, 0.07, 0.12]);
    b.box('paintedWood', [xc, glassTop, glassZ + 0.04], [w, 0.08, 0.12]);
    b.box('timber', [xc, glassBottom - 0.05, glassZ + 0.02], [w, 0.42, 0.12]);
  }

  // Door at the pinned entrance position, set back inside the loggia.
  addDoor(b, [0, 0, backZ], FRONT, doorX, g + plinthTop, 2.12, 0.95, 0.16);

  // The shop's own awning stays inside the loggia: shelter, not a closed front.
  const awning = d.front.awning;
  if (awning) {
    const runHalf = Math.min((openR - openL) / 2 - 0.2, 2.4, awning.projection * 0.75 + 0.4);
    if (runHalf > 0.6) {
      const wallY = g + shopTop - 0.12;
      clothAwning(b, {
        centerX: 0,
        halfWidth: runHalf,
        wallZ: backZ + 0.04,
        frontZ: backZ + 0.86,
        wallY,
        frontY: wallY - 0.86 * 0.3,
        sag: 0.05,
        wave: 0.015,
        valanceDrop: 0.1,
        valanceScallop: 0.04,
        cols: 18,
        rows: 4,
        bulbs: 3,
      });
    }
  }

  // String lights across the loggia are the inhabited, sheltered cue.
  if (spec.features.includes('string-lights')) {
    const y = g + shopTop - 0.12;
    const z = outerZ - 0.35;
    const points: Vec3[] = [];
    const bulbs: Vec3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const px = openL + 0.25 + t * (openR - openL - 0.5);
      const sag = Math.sin(Math.PI * t) * 0.24;
      points.push([px, y - sag, z]);
      if (i > 0 && i < 10) bulbs.push([px, y - sag - 0.05, z]);
    }
    b.tube(
      'metal',
      points,
      points.map(() => 0.012),
      4,
    );
    for (const p of bulbs) b.ellipsoid('bulb', p, [0.04, 0.05, 0.04], 6, 2, d.seed + Math.round(p[0] * 10));
  }
}

/**
 * Style-driven arcade bay: a shallow, pier-framed open porch around the pinned
 * entrance, with the shop glazing set back at the body face. It is the ambient
 * arcade/market-hall ground read when no explicit `arcade` feature asks for the
 * deep loggia, and it stays inside the standard 0.32 m façade allowance.
 */
function buildArcadeBayFront(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const halfWidth = width / 2;
  const floorH = d.groundFloorHeight;
  const plinthTop = facadeGrammar(spec).plinthHeight;
  const pierW = clamp(width * 0.08, 0.34, 0.55);
  const openL = -halfWidth + pierW;
  const openR = halfWidth - pierW;
  const bays = Math.max(2, Math.min(3, d.front.bays));
  const shopTop = Math.max(plinthTop + 1.05, Math.min(2.65, floorH - 0.95));
  const doorX = d.front.doorAt * width;
  const doorH = Math.min(2.12, Math.max(1.6, shopTop - plinthTop - 0.06));
  const outerZ = 0.22;
  const backZ = -0.92;

  // Street-line skin: one open bay between the end piers.
  panelsAround(
    b,
    'plaster',
    [0, 0, 0],
    FRONT,
    width,
    g + plinthTop,
    g + floorH,
    [{ x0: openL, x1: openR, y0: g + plinthTop, y1: g + shopTop }],
    0.18,
  );

  // End piers plus one intermediate pier clear of the pinned door.
  const pierXs: number[] = [openL, openR];
  for (let i = 1; i < bays; i++) {
    const px = openL + ((openR - openL) * i) / bays;
    if (Math.abs(px - doorX) > pierW * 1.4) pierXs.push(px);
  }
  for (const px of pierXs) {
    b.prism(
      'stone',
      chamferRect(px - pierW / 2 - 0.03, px + pierW / 2 + 0.03, -0.42, outerZ - 0.02, 0.05),
      g,
      g + plinthTop + 0.08,
    );
    b.prism('plaster', chamferRect(px - pierW / 2, px + pierW / 2, -0.38, outerZ, 0.06), g + plinthTop, g + shopTop);
    b.box('stone', [px, g + shopTop - 0.04, (outerZ - 0.38) / 2], [pierW + 0.12, 0.14, outerZ + 0.38]);
  }

  // Soffit and outer fascia: the bay reads as covered, not as a glazed band.
  b.box('timber', [0, g + shopTop + 0.08, (outerZ + backZ) / 2], [width - 0.1, 0.14, outerZ - backZ + 0.04]);
  b.box('timber', [0, g + shopTop + 0.18, outerZ], [width - 0.1, 0.22, 0.14]);

  // Side returns close the shallow porch against the neighbours.
  for (const sx of [-1, 1]) {
    b.box(
      'plaster',
      [sx * (halfWidth - 0.09), g + (plinthTop + shopTop) / 2, (outerZ + backZ) / 2],
      [0.18, shopTop - plinthTop, outerZ - backZ],
    );
  }

  // Raised threshold, kept inside the standard façade projection allowance.
  b.box('stone', [0, g + 0.09, 0.16], [openR - openL + 0.3, 0.18, 0.22]);
  b.box('stone', [0, g + 0.03, 0.1], [openR - openL + 0.16, 0.09, 0.14]);

  // Back wall at the body face with the pinned door and two glazed runs.
  const glassBottom = g + plinthTop + 0.5;
  const glassTop = g + shopTop - 0.2;
  const doorHalf = 0.58;
  const runs: readonly (readonly [number, number])[] = [
    [openL + 0.14, doorX - doorHalf],
    [doorX + doorHalf, openR - 0.14],
  ];
  const backHoles: Hole[] = [{ x0: doorX - 0.5, x1: doorX + 0.5, y0: g + plinthTop, y1: g + plinthTop + doorH + 0.04 }];
  for (const [x0, x1] of runs) {
    if (x1 - x0 < 0.35) continue;
    backHoles.push({ x0, x1, y0: glassBottom, y1: glassTop });
  }
  panelsAround(b, 'plaster', [0, 0, backZ], FRONT, width, g + plinthTop, g + shopTop, backHoles, 0.14);

  for (const [x0, x1] of runs) {
    if (x1 - x0 < 0.35) continue;
    const mid = (x0 + x1) / 2;
    const runW = x1 - x0;
    b.quadUv(
      'glass',
      [x0, glassBottom, backZ + 0.02],
      [x1, glassBottom, backZ + 0.02],
      [x1, glassTop, backZ + 0.02],
      [x0, glassTop, backZ + 0.02],
      UV_LR,
      [0, 0, 1],
    );
    b.quadUv(
      'windowGlow',
      [x0 + 0.03, glassBottom + 0.04, backZ + 0.01],
      [x1 - 0.03, glassBottom + 0.04, backZ + 0.01],
      [x1 - 0.03, glassTop - 0.04, backZ + 0.01],
      [x0 + 0.03, glassTop - 0.04, backZ + 0.01],
      UV_LR,
      [0, 0, 1],
    );
    const mullions = Math.max(1, Math.round(runW / 1.3));
    for (let i = 0; i <= mullions; i++) {
      const px = x0 + (runW * i) / mullions;
      b.box('paintedWood', [px, (glassBottom + glassTop) / 2, backZ + 0.03], [0.07, glassTop - glassBottom, 0.1]);
    }
    const transomY = glassBottom + (glassTop - glassBottom) * 0.66;
    b.box('paintedWood', [mid, transomY, backZ + 0.04], [runW, 0.07, 0.12]);
    b.box('paintedWood', [mid, glassTop, backZ + 0.04], [runW, 0.08, 0.12]);
    b.box('timber', [mid, glassBottom - 0.05, backZ + 0.02], [runW, 0.4, 0.1]);
  }

  addDoor(b, [0, 0, backZ], FRONT, doorX, g + plinthTop, doorH, 0.95, 0.16);
}

function buildHouseFront(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const halfWidth = width / 2;
  const floorH = d.groundFloorHeight;
  const plinthTop = facadeGrammar(spec).plinthHeight;
  const identityResidential = d.front.kind === 'residential';
  const styleResidential = !identityResidential && (spec.style === 'townhouse' || spec.style === 'garden-house');
  const residential = identityResidential || styleResidential;
  // The apartment identity keeps its projecting canopy and deep steps (its
  // envelope reserves room for them). A style-driven house read stays inside
  // the standard 0.32 m allowance with a shallow hood and steps.
  const deepTrim = identityResidential;
  const doorX = clamp(d.front.doorAt * width, -halfWidth + 0.9, halfWidth - 0.9);
  const windowX = clamp(
    doorX > 0 ? -halfWidth + width * 0.24 : halfWidth - width * 0.24,
    -halfWidth + 0.7,
    halfWidth - 0.7,
  );
  const doorH = 2.14;
  const windowW = residential ? 1.0 : 0.8;
  const windowH = residential ? 1.15 : 0.7;
  const windowY = g + (residential ? 1.65 : 1.55);

  const holes: Hole[] = [
    { x0: doorX - 0.5, x1: doorX + 0.5, y0: g + plinthTop, y1: g + plinthTop + doorH },
    {
      x0: windowX - windowW / 2 - 0.06,
      x1: windowX + windowW / 2 + 0.06,
      y0: windowY - windowH / 2 - 0.1,
      y1: windowY + windowH / 2 + 0.1,
    },
  ];
  if (residential) {
    holes.unshift({ x0: doorX + 0.56, x1: doorX + 0.88, y0: g + plinthTop, y1: g + plinthTop + 2.06 });
  }
  panelsAround(b, 'plaster', [0, 0, 0], FRONT, width, g + plinthTop, g + floorH, holes, 0.18);

  addDoor(b, [0, 0, 0], FRONT, doorX, g + plinthTop, doorH, 0.95, Math.max(0.12, d.front.recess));
  addOpening(b, [windowX, windowY, 0], FRONT, windowW, windowH, Math.max(0.12, d.front.recess));

  if (residential) {
    addOpening(b, [doorX + 0.72, g + plinthTop + 1.03, 0], FRONT, 0.28, 1.98, 0.14, { sill: false });
    for (const sx of [-1, 1]) {
      addShutterPanel(b, windowX + sx * (windowW / 2 + 0.2), windowY, 0.34, windowH + 0.1);
    }
    // Three stone steps rising to the grammar plinth. The apartment identity
    // keeps its deep run; a style-driven house read stays inside the envelope.
    const stepRise = Math.max(0.11, plinthTop / 3);
    const stepProjection = deepTrim ? 0.52 : 0.12;
    const stepDepth = deepTrim ? 0.34 : 0.26;
    for (let step = 0; step < 3; step++) {
      b.box(
        'stone',
        [doorX, g + stepRise * (step + 0.5), stepProjection - step * (deepTrim ? 0.12 : 0.06)],
        [1.4 - step * 0.1, stepRise, stepDepth],
      );
    }
    // Canopy on two brackets: deep and projecting for the apartment identity,
    // a shallow hood for a style-driven house entrance.
    const doorTop = g + plinthTop + doorH;
    const canopyY = doorTop + (deepTrim ? 0.55 : 0.42);
    if (deepTrim) {
      b.box('timber', [doorX, canopyY, 0.35], [1.6, 0.12, 0.7]);
      b.box('paintedWood', [doorX, canopyY + 0.08, 0.35], [1.66, 0.05, 0.76]);
    } else {
      b.box('timber', [doorX, canopyY, 0.1], [1.5, 0.1, 0.28]);
      b.box('paintedWood', [doorX, canopyY + 0.06, 0.1], [1.56, 0.04, 0.32]);
    }
    for (const sx of [-1, 1]) {
      const bx = doorX + sx * 0.6;
      const bracketFront = deepTrim ? 0.62 : 0.24;
      const bracketBottom = deepTrim ? 0.62 : 0.4;
      b.tube(
        'metal',
        [
          [bx, canopyY - bracketBottom, 0.02],
          [bx, canopyY - 0.06, bracketFront],
        ],
        [0.03, 0.025],
        5,
      );
    }
    // Lit transom above the door.
    b.quadUv(
      'windowGlow',
      [doorX - 0.35, doorTop + 0.1, 0.035],
      [doorX + 0.35, doorTop + 0.1, 0.035],
      [doorX + 0.35, doorTop + 0.42, 0.035],
      [doorX - 0.35, doorTop + 0.42, 0.035],
      UV_LR,
      [0, 0, 1],
    );
    for (const sx of [-1, 1]) {
      b.box('paintedWood', [doorX + sx * 0.4, doorTop + 0.26, 0.03], [0.07, 0.42, 0.08]);
    }
    b.box('paintedWood', [doorX, doorTop + 0.48, 0.03], [0.86, 0.07, 0.08]);
  } else {
    b.box('metal', [clamp(doorX + 1.25, -halfWidth + 0.4, halfWidth - 0.4), g + 1.3, 0.06], [0.3, 0.42, 0.12]);
    b.box('paintedWood', [clamp(doorX + 1.25, -halfWidth + 0.4, halfWidth - 0.4), g + 1.3, 0.125], [0.22, 0.34, 0.01]);
  }
}

function buildUpperFacade(spec: BuildingSpec, d: DerivedBuilding, ctx: KitContext): void {
  if (d.floors < 2) return;
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const bayWidth = d.front.bayWidth;
  const grammar = facadeGrammar(spec);
  const windowW = clamp(grammar.windowWidth, 0.3, bayWidth * 0.5);

  for (let floor = 1; floor < d.floors; floor++) {
    const base = floorBase(d, floor);
    const top = floor === d.floors - 1 ? d.eave : base + d.upperFloorHeight;
    const band = Math.max(1.4, top - base);
    const windowH = clamp(Math.min(grammar.windowHeight, band - 0.9), 0.75, grammar.windowHeight);
    const centerY = g + base + Math.min(band * 0.55, band - windowH / 2 - 0.15);

    // One centred window per bay, or a pair split by a stone pier.
    const columns: number[] = [];
    const bayCentres: number[] = [];
    for (let bay = 0; bay < d.front.bays; bay++) {
      const cx = -width / 2 + (bay + 0.5) * bayWidth;
      bayCentres.push(cx);
      if (grammar.windowsPerBay === 2) {
        const offset = Math.min(grammar.pierWidth / 2 + windowW / 2, bayWidth / 2 - windowW / 2 - 0.06);
        columns.push(cx - offset, cx + offset);
      } else {
        columns.push(cx);
      }
    }

    const holes: Hole[] = columns.map((x) => ({
      x0: x - windowW / 2,
      x1: x + windowW / 2,
      y0: centerY - windowH / 2,
      y1: centerY + windowH / 2,
    }));
    panelsAround(b, 'plaster', [0, 0, 0], FRONT, width, g + base, g + top, holes, 0.18);
    for (const x of columns) {
      addOpening(b, [x, centerY, 0], FRONT, windowW, windowH, 0.18);
    }
    if (grammar.windowsPerBay === 2) {
      for (const cx of bayCentres) {
        // Stand the stone pier in front of the window hoods so the pair reads
        // as two openings separated by masonry, not one wide window.
        b.box('stone', [cx, centerY, 0.09], [grammar.pierWidth, windowH + 0.34, 0.16]);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Features

function featureX(d: DerivedBuilding, feature: FeatureSpec, width: number): number {
  const halfWidth = d.footprint.width / 2;
  return clamp(feature.at * d.footprint.width, -halfWidth + width / 2 + 0.08, halfWidth - width / 2 - 0.08);
}

function buildFeature(_spec: BuildingSpec, d: DerivedBuilding, feature: FeatureSpec, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const width = d.footprint.width;
  const halfWidth = width / 2;
  const base = floorBase(d, feature.floor);
  const fh = floorHeight(d, feature.floor);
  const fw = clamp(feature.width ?? 1.8, 0.5, width - 0.3);
  const x = featureX(d, feature, fw);

  switch (feature.kind) {
    case 'awning': {
      const runWidth = clamp(feature.width ?? Math.min(2.8, width - 1), 1.2, width - 0.4);
      const centerX = clamp(feature.at * width, -halfWidth + runWidth / 2, halfWidth - runWidth / 2);
      const wallY = g + base + fh * 0.72;
      clothAwning(b, {
        centerX,
        halfWidth: runWidth / 2,
        wallZ: 0.03,
        frontZ: 1.2,
        wallY,
        frontY: wallY - 0.38,
        sag: 0.09,
        wave: 0.02,
        valanceDrop: 0.13,
        valanceScallop: 0.045,
        cols: 22,
        rows: 5,
        bulbs: 0,
      });
      return;
    }
    case 'signBand': {
      const signW = clamp(feature.width ?? Math.min(3.2, width - 0.8), 1, width - 0.5);
      const signX = clamp(feature.at * width, -halfWidth + signW / 2 + 0.05, halfWidth - signW / 2 - 0.05);
      const signY = g + base + fh - 0.32;
      b.box('timber', [signX, signY, 0.03], [signW + 0.14, 0.46, 0.08]);
      b.box('paintedWood', [signX, signY, 0.075], [signW - 0.1, 0.32, 0.02]);
      for (const sy of [-1, 1]) {
        b.box('paintedWood', [signX, signY + sy * 0.23, 0.06], [signW + 0.2, 0.05, 0.1]);
      }
      return;
    }
    case 'shopRecess': {
      const w = clamp(feature.width ?? 1.8, 1.2, width - 0.6);
      const cx = featureX(d, feature, w);
      const h = 1.45;
      const cy = g + base + Math.min(fh - 0.9, 1.55);
      b.box('timber', [cx, cy, 0.03], [w + 0.16, h + 0.16, 0.1]);
      b.quadUv(
        'interior',
        [cx - w / 2, cy - h / 2, 0.085],
        [cx + w / 2, cy - h / 2, 0.085],
        [cx + w / 2, cy + h / 2, 0.085],
        [cx - w / 2, cy + h / 2, 0.085],
        UV_LR,
        [0, 0, 1],
      );
      b.quad(
        'glass',
        [cx - w / 2 + 0.04, cy - h / 2 + 0.04, 0.125],
        [cx + w / 2 - 0.04, cy - h / 2 + 0.04, 0.125],
        [cx + w / 2 - 0.04, cy + h / 2 - 0.04, 0.125],
        [cx - w / 2 + 0.04, cy + h / 2 - 0.04, 0.125],
        [0, 0, 1],
      );
      for (const sx of [-1, 1]) {
        b.box('paintedWood', [cx + sx * (w / 2 + 0.06), cy, 0.13], [0.09, h + 0.2, 0.08]);
      }
      b.box('paintedWood', [cx, cy + h / 2 + 0.08, 0.13], [w + 0.24, 0.1, 0.08]);
      b.box('stone', [cx, cy - h / 2 - 0.1, 0.14], [w + 0.26, 0.1, 0.18]);
      return;
    }
    case 'balcony': {
      const deckY = g + base + 0.12;
      const count = Math.max(3, Math.round(fw / 0.55));
      b.box('timber', [x, deckY, 0.42], [fw, 0.14, 0.86]);
      b.box('metal', [x, deckY - 0.02, 0.02], [fw, 0.16, 0.06]);
      for (const sx of [-1, 1]) {
        b.tube(
          'metal',
          [
            [x + sx * (fw / 2 - 0.16), g + base + 0.02, 0.02],
            [x + sx * (fw / 2 - 0.16), deckY - 0.04, 0.46],
            [x + sx * (fw / 2 - 0.16), deckY - 0.04, 0.8],
          ],
          [0.028, 0.026, 0.02],
          5,
        );
      }
      for (let i = 0; i <= count; i++) {
        const px = x - fw / 2 + 0.04 + (i * (fw - 0.08)) / count;
        b.cylinder('metal', px, 0.84, deckY + 0.08, deckY + 0.96, 0.018, 0.018, 6);
        if (i > 0 && i < count) b.cylinder('metal', px, 0.84, deckY + 0.1, deckY + 0.9, 0.008, 0.008, 5);
      }
      b.tube(
        'metal',
        [
          [x - fw / 2, deckY + 0.98, 0.84],
          [x + fw / 2, deckY + 0.98, 0.84],
        ],
        [0.024, 0.024],
        6,
      );
      for (const sx of [-1, 1]) {
        b.tube(
          'metal',
          [
            [x + (sx * fw) / 2, deckY + 0.98, 0.84],
            [x + (sx * fw) / 2, deckY + 0.98, 0.02],
          ],
          [0.022, 0.022],
          6,
        );
      }
      return;
    }
    case 'bayWindow': {
      const w = clamp(feature.width ?? 1.8, 1.2, width - 0.6);
      const cx = featureX(d, feature, w);
      const y0 = g + base + Math.min(0.55, fh * 0.18);
      const y1 = g + base + Math.min(fh - 0.35, 2.25);
      const projection = 0.55;
      const foot: P2[] = [
        [cx - w / 2, 0],
        [cx + w / 2, 0],
        [cx + w / 2, projection * 0.5],
        [cx + w / 2 - 0.2, projection],
        [cx - w / 2 + 0.2, projection],
        [cx - w / 2, projection * 0.5],
      ];
      b.prism('plaster', foot, y0, y1);
      b.prism(
        'stone',
        foot.map(([px, pz]): P2 => [px, pz - 0.02]),
        y0 - 0.12,
        y0 - 0.02,
      );
      b.prism(
        'paintedWood',
        foot.map(([px, pz]): P2 => [px, pz - 0.04]),
        y1,
        y1 + 0.12,
      );
      b.box('stone', [cx, y0 - 0.08, projection * 0.45], [w + 0.16, 0.09, projection + 0.12]);
      // Solid spandrel and a warm plane behind the glass: the bay reads as a
      // projected window, not a full-height grey slab.
      b.box('plaster', [cx, y0 + 0.25, projection + 0.006], [w - 0.44, 0.5, 0.03]);
      b.quadUv(
        'windowGlow',
        [cx - w / 2 + 0.26, y0 + 0.55, projection - 0.03],
        [cx + w / 2 - 0.26, y0 + 0.55, projection - 0.03],
        [cx + w / 2 - 0.26, y1 - 0.2, projection - 0.03],
        [cx - w / 2 + 0.26, y1 - 0.2, projection - 0.03],
        UV_LR,
        [0, 0, 1],
      );
      b.quadUv(
        'glass',
        [cx - w / 2 + 0.22, y0 + 0.52, projection + 0.012],
        [cx + w / 2 - 0.22, y0 + 0.52, projection + 0.012],
        [cx + w / 2 - 0.22, y1 - 0.16, projection + 0.012],
        [cx - w / 2 + 0.22, y1 - 0.16, projection + 0.012],
        UV_LR,
        [0, 0, 1],
      );
      for (const sx of [-1, 1]) {
        const innerX = cx + sx * (w / 2 - 0.22);
        const outerX = cx + sx * (w / 2 - 0.04);
        const n: Vec3 = sx > 0 ? [0.9, 0, 0.4] : [-0.9, 0, 0.4];
        b.quad(
          'glass',
          [outerX, y0 + 0.52, 0.04],
          [innerX, y0 + 0.52, projection - 0.03],
          [innerX, y1 - 0.16, projection - 0.03],
          [outerX, y1 - 0.16, 0.04],
          n,
        );
      }
      for (let i = 0; i <= 2; i++) {
        const px = cx - w / 2 + 0.22 + (i * (w - 0.44)) / 2;
        b.box('paintedWood', [px, (y0 + y1) / 2, projection + 0.03], [0.06, y1 - y0 - 0.24, 0.06]);
      }
      return;
    }
    case 'flowerBox': {
      const w = clamp(feature.width ?? 1.1, 0.6, Math.min(width - 0.4, 2.2));
      const cx = featureX(d, feature, w);
      const y = g + base + Math.min(fh * 0.48, 1.15);
      const profile: P2[] = [
        [0.02, y],
        [0.34, y],
        [0.34, y + 0.16],
        [0.28, y + 0.3],
        [0.06, y + 0.3],
        [0.02, y + 0.18],
      ];
      b.extrudeX('timber', profile, cx - w / 2, cx + w / 2);
      b.box('paintedWood', [cx, y + 0.31, 0.18], [w + 0.08, 0.06, 0.34]);
      const rng = mulberry32(d.seed + feature.floor * 7 + 3);
      for (let i = 0; i < 6; i++) {
        const ex = cx - w / 2 + 0.1 + (i * (w - 0.2)) / 5;
        b.ellipsoid(
          i % 2 === 0 ? 'canopy' : 'canopyDeep',
          [ex, y + 0.38 + rng() * 0.06, 0.18],
          [0.12, 0.1, 0.12],
          6,
          2,
          d.seed + i,
        );
        if (i % 2 === 0)
          b.ellipsoid('blossom', [ex + 0.03, y + 0.42, 0.22], [0.04, 0.035, 0.04], 5, 2, d.seed + 50 + i);
      }
      return;
    }
    case 'shutter': {
      const w = clamp(feature.width ?? 0.6, 0.4, 1.1);
      const y = g + base + Math.min(fh * 0.55, 1.7);
      const cx = featureX(d, feature, w);
      addShutterPanel(b, cx, y, w, Math.min(1.25, fh * 0.45));
      return;
    }
    case 'stringCourse': {
      const y = g + base;
      b.box('stone', [0, y, 0.06], [width, 0.12, 0.16]);
      b.box('paintedWood', [0, y - 0.09, 0.05], [width, 0.04, 0.12]);
      return;
    }
    case 'vine': {
      const cx = clamp(feature.at * width, -halfWidth + 0.3, halfWidth - 0.3);
      const y0 = g + 0.6;
      const y1 = g + Math.min(d.eave - 0.4, base + fh + 1.8);
      b.tube(
        'timber',
        [
          [cx, y0, 0.03],
          [cx + 0.14, (y0 + y1) / 2, 0.05],
          [cx - 0.1, y1, 0.03],
        ],
        [0.045, 0.032, 0.02],
        5,
      );
      for (let i = 0; i < 8; i++) {
        const t = (i + 1) / 9;
        b.ellipsoid(
          i % 3 === 0 ? 'canopyLight' : 'canopy',
          [cx + Math.sin(i * 1.7) * 0.28, y0 + (y1 - y0) * t, 0.12],
          [0.18, 0.14, 0.12],
          6,
          2,
          d.seed + 100 + i,
        );
      }
      return;
    }
    case 'arcade': {
      const bays = Math.max(2, d.front.bays);
      for (let i = 0; i <= bays; i++) {
        const px = -halfWidth + (i * width) / bays;
        b.prism('plaster', chamferRect(px - 0.2, px + 0.2, -0.1, 0.34, 0.05), g + 0.45, g + d.groundFloorHeight);
        b.box('stone', [px, g + d.groundFloorHeight + 0.02, 0.18], [0.56, 0.14, 0.52]);
      }
      b.box('timber', [0, g + d.groundFloorHeight - 0.18, 0.2], [width, 0.18, 0.44]);
      return;
    }
    case 'stringLights': {
      const y = g + base + fh * 0.92;
      const points: Vec3[] = [];
      const bulbs: Vec3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const px = -halfWidth + 0.2 + t * (width - 0.4);
        const sag = Math.sin(Math.PI * t) * 0.35;
        points.push([px, y - sag, 0.24]);
        if (i > 0 && i < 10) bulbs.push([px, y - sag - 0.04, 0.24]);
      }
      b.tube(
        'metal',
        points,
        points.map(() => 0.012),
        4,
      );
      for (const p of bulbs) b.ellipsoid('bulb', p, [0.04, 0.05, 0.04], 6, 2, d.seed + Math.round(p[0] * 10));
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Entry points

/** Style-driven ground-floor read: shopfront, arcade bay, or a housed entrance. */
function groundReadFor(spec: BuildingSpec, d: DerivedBuilding): 'shopfront' | 'arcade' | 'residential' {
  if (spec.style === 'cafe') return 'shopfront';
  if (d.front.kind === 'residential') return 'residential';
  if (spec.features.includes('arcade')) return 'arcade';
  if (spec.style === 'arcade' || spec.style === 'market-hall') return 'arcade';
  if ((spec.style === 'townhouse' || spec.style === 'garden-house') && !spec.features.includes('storefront')) {
    return 'residential';
  }
  return 'shopfront';
}

/** Primary mass, plinth, cornice, string courses, and the side walls. */
export function buildFront(spec: BuildingSpec, ctx: KitContext): void {
  const d = deriveBuilding(spec);
  const read = groundReadFor(spec, d);
  if (read === 'arcade') {
    // The explicit feature keeps the deep loggia; the style alone opens the
    // shallower bay so an ambient arcade still reads as arcade at the street.
    if (spec.features.includes('arcade')) buildArcadeFront(spec, d, ctx);
    else buildArcadeBayFront(spec, d, ctx);
  } else if (read === 'residential') {
    buildHouseFront(spec, d, ctx);
  } else if (d.front.kind === 'cafe' || d.front.kind === 'shop') {
    buildShopFront(spec, d, ctx);
  } else {
    buildHouseFront(spec, d, ctx);
  }
  buildUpperFacade(spec, d, ctx);
  for (const feature of d.features) buildFeature(spec, d, feature, ctx);
}

/** Shell + sides + front. Roof is separate (`roof.ts`). */
export function buildFacadeBuilding(spec: BuildingSpec, ctx: KitContext): void {
  buildShell(spec, ctx);
  buildSides(spec, ctx);
  buildFront(spec, ctx);
}

/**
 * The smooth production seam: full building geometry into the caller's builder.
 * This deliberately does NOT return `BuiltBuilding` boxes, because boxes cannot
 * carry chamfered prisms, sloped quads, cloth curvature, or cylinders.
 */
export function buildBuildingGeometry(spec: BuildingSpec, ctx: KitContext): void {
  buildFacadeBuilding(spec, ctx);
  buildRoof(spec, ctx);
}
