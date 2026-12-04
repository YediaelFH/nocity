/**
 * Distant skyline layer for the flagged production preview.
 *
 * The inner district, the north backdrop and the outer context rows already
 * close the frame at two depths. This module adds one *farther* layer: quiet,
 * grouped masses behind that fabric and behind the raised railway, read as the
 * continuation of the city rather than a stage edge. It stays economical — a
 * flat body block, one trim band, a simple roof, one window rhythm on the
 * district-facing face and a little rooftop furniture — because at this
 * distance silhouette, stepped rooflines and a sparse lit-window cadence carry
 * the read, not facade detail.
 *
 * Placement rules (all derived from the plan and the active sky enclosure):
 *
 * - authored zones sit outside the navigable plan bounds and clear of every
 *   building, backdrop mass, street/paving patch and the railway;
 * - the canal corridor keeps a full-width gap through the north zones, so the
 *   channel and its route connections are never narrowed;
 * - every footprint stays inside the C2 sky enclosure (`SKY_ENCLOSURE`, mirrored
 *   here as `SKYLINE_SKY_BOUNDS` so this module stays free of PlayCanvas);
 * - the tallest roofs stay at least one metre below the Nocity Tower crown when
 *   the plan carries the landmark, so the tower remains the orienting silhouette.
 *
 * Three authored groups give staggered depth without a wall of identical boxes:
 * a north-west terrace cluster (visible left of the opening), a low double row
 * across the far north (seen through and above the outer fabric), and an
 * east-bank continuation for the orbit. Each row varies eave height, ridge
 * height, roof type and muted body material block by block.
 *
 * Pure: no PlayCanvas, DOM, clock or randomness. It only appends triangles to
 * the supplied `MeshBuilder`, in the same local y-0 space as the outer context
 * fabric, so the integrator can lift/group it with the existing composition.
 */
import { MeshBuilder } from '../buildings/kit';
import type { MaterialKey, PlacePlan } from '../contract';

/**
 * Active sky enclosure in plan space. Mirrors `SKY_ENCLOSURE` in `sky.ts`;
 * the test asserts the two stay equal, so this module can remain free of the
 * PlayCanvas-backed sky module at runtime.
 */
export const SKYLINE_SKY_BOUNDS = {
  x0: -85,
  x1: 95,
  z0: -70,
  z1: 75,
} as const;

/** Keep the authored geometry just inside the painted enclosure walls. */
const SKY_MARGIN = 0.5;
/** Clearance kept between a skyline footprint and the canal's x-envelope. */
const CANAL_CLEARANCE = 2.5;
/** Roof overhang past the body face. */
const ROOF_OVERHANG = 0.22;
/** Cornice band and flat-roof slab thicknesses. */
const CORNICE_DEPTH = 0.24;
const CORNICE_HEIGHT = 0.16;
/** Ridge inset for a hipped roof. */
const HIP_INSET = 0.2;
/** Flat-roof slab thickness, shared with the upper-tier cap. */
const ROOF_SLAB = 0.24;
/** Upper-tier setback and height on flat roofs. */
const TIER_INSET = 1.2;
const TIER_HEIGHT = 2.4;
/**
 * Ceiling for this layer's roof furniture. The tower crown is at 17 m, so
 * 15.9 m keeps a strict margin below it and matches the composed guard.
 */
const SKYLINE_TOP_LIMIT = 15.9;
/** Rooftop tank/stack and pitched-roof chimney sizes. */
const TANK_SIZE: readonly [number, number, number] = [1.2, 1.4, 1.2];
const STACK_SIZE: readonly [number, number, number] = [0.6, 1.6, 0.6];
const CHIMNEY_SIZE: readonly [number, number, number] = [0.5, 1.0, 0.5];

/**
 * Window cadence and size, mirrored from the outer context frontage: a 2.8 m
 * storey, a 1.8 m column pitch, a 1.0 m window and a small gap below the eave.
 * Duplicated locally so this module stays independent of `context.ts`.
 */
const WINDOW_FLOOR = 2.8;
const WINDOW_HEIGHT = 1.0;
const WINDOW_EAVE_GAP = 0.6;
const WINDOW_PITCH = 1.8;
const WINDOW_MAX_ROWS = 32;
const WINDOW_MIN_EAVE = 5.4;
const WINDOW_MIN_FACE = 3.4;
const WINDOW_PROUD = 0.02;

type RoofKind = 'flat' | 'gable' | 'hip';

/** Muted body palette; roof and trim keep their own shared material groups. */
const BODY_MATERIALS: readonly MaterialKey[] = ['plaster', 'stone', 'paintedWood', 'plaster', 'stone'];

interface BlockDef {
  width: number;
  eave: number;
  ridge: number;
  roof: RoofKind;
  /** Index into `BODY_MATERIALS`; wraps. */
  palette: number;
  /** Space skipped before this block, used to hold the canal corridor open. */
  gap?: number;
}

interface RowDef {
  /** Running axis of the row. */
  axis: 'x' | 'z';
  /** First block coordinate along the running axis. */
  start: number;
  /** Face nearest the district (z for an x-run, x for a z-run). */
  front: number;
  /** Row depth, growing away from the district. */
  depth: number;
  /** -1 grows toward -z for x-runs; +1 grows toward +x for z-runs. */
  outward: -1 | 1;
  blocks: readonly BlockDef[];
}

interface Footprint {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface ResolvedBlock {
  rect: Footprint;
  def: BlockDef;
  axis: 'x' | 'z';
}

// ---------------------------------------------------------------------------
// Authored zones (offsets resolve against the plan bounds)
// ---------------------------------------------------------------------------

/**
 * North-west terrace cluster. It fills the empty far corner west of the outer
 * north row and north of the west flank, so the opening's left background gets
 * a stepped silhouette instead of a bare painted wall. Three depths.
 */
const NORTH_WEST_NEAR: readonly BlockDef[] = [
  { width: 6.5, eave: 9.2, ridge: 10.6, roof: 'gable', palette: 0 },
  { width: 5.0, eave: 11.4, ridge: 12.9, roof: 'flat', palette: 2 },
  { width: 4.5, eave: 10.1, ridge: 11.4, roof: 'hip', palette: 1 },
  { width: 5.5, eave: 12.6, ridge: 14.0, roof: 'gable', palette: 3 },
];

const NORTH_WEST_MID: readonly BlockDef[] = [
  { width: 5.5, eave: 12.0, ridge: 13.6, roof: 'flat', palette: 1 },
  { width: 6.5, eave: 14.2, ridge: 15.0, roof: 'gable', palette: 4 },
  { width: 4.0, eave: 11.0, ridge: 12.4, roof: 'hip', palette: 0 },
  { width: 3.0, eave: 13.0, ridge: 14.4, roof: 'gable', palette: 2 },
];

const NORTH_WEST_REAR: readonly BlockDef[] = [
  { width: 5.0, eave: 13.4, ridge: 14.8, roof: 'gable', palette: 3 },
  { width: 6.0, eave: 14.8, ridge: 15.2, roof: 'hip', palette: 1 },
  { width: 5.5, eave: 12.4, ridge: 13.6, roof: 'flat', palette: 4 },
  { width: 3.5, eave: 14.0, ridge: 15.0, roof: 'gable', palette: 0 },
];

/**
 * Far north front row, behind the outer north fabric. The 14 m gap before the
 * last two blocks holds the canal corridor open (x 13..27 in production).
 */
const NORTH_FRONT: readonly BlockDef[] = [
  { width: 12, eave: 9.0, ridge: 10.4, roof: 'flat', palette: 2 },
  { width: 9, eave: 10.6, ridge: 12.1, roof: 'gable', palette: 0 },
  { width: 14, eave: 8.6, ridge: 9.8, roof: 'hip', palette: 4 },
  { width: 10, eave: 12.0, ridge: 13.6, roof: 'gable', palette: 1 },
  { width: 13, eave: 9.8, ridge: 11.0, roof: 'flat', palette: 3 },
  { width: 11, eave: 11.4, ridge: 12.9, roof: 'hip', palette: 0 },
  { width: 4, eave: 8.9, ridge: 10.0, roof: 'gable', palette: 2 },
  { width: 13, eave: 12.6, ridge: 14.2, roof: 'gable', palette: 4, gap: 14 },
  { width: 12, eave: 9.4, ridge: 10.6, roof: 'flat', palette: 1 },
];

/** Far north rear row, offset from the front so the two never read as one slab. */
const NORTH_REAR: readonly BlockDef[] = [
  { width: 10, eave: 11.0, ridge: 12.4, roof: 'hip', palette: 1 },
  { width: 13, eave: 13.2, ridge: 14.8, roof: 'gable', palette: 3 },
  { width: 9, eave: 10.2, ridge: 11.6, roof: 'flat', palette: 0 },
  { width: 12, eave: 12.4, ridge: 14.0, roof: 'gable', palette: 4 },
  { width: 14, eave: 13.8, ridge: 15.2, roof: 'hip', palette: 2 },
  { width: 10, eave: 10.8, ridge: 12.0, roof: 'gable', palette: 0 },
  { width: 15, eave: 12.8, ridge: 14.4, roof: 'gable', palette: 1, gap: 17 },
  { width: 10, eave: 10.4, ridge: 11.8, roof: 'flat', palette: 3 },
];

/** North-east corner rows: the city continues past the far north fabric. */
const NORTH_EAST_NEAR: readonly BlockDef[] = [
  { width: 8, eave: 9.6, ridge: 10.9, roof: 'gable', palette: 0 },
  { width: 9, eave: 11.8, ridge: 13.2, roof: 'flat', palette: 2 },
  { width: 7, eave: 10.4, ridge: 11.6, roof: 'hip', palette: 4 },
  { width: 11, eave: 13.2, ridge: 14.4, roof: 'gable', palette: 1 },
];

const NORTH_EAST_REAR: readonly BlockDef[] = [
  { width: 7, eave: 12.2, ridge: 13.6, roof: 'flat', palette: 3 },
  { width: 8, eave: 10.6, ridge: 11.9, roof: 'gable', palette: 0 },
  { width: 6, eave: 13.4, ridge: 14.8, roof: 'hip', palette: 2 },
  { width: 9, eave: 11.2, ridge: 12.6, roof: 'gable', palette: 4 },
];

/**
 * East-bank continuation. Two staggered columns of quiet masses east of the
 * built east bank close the orbit behind the east fabric, so the street/seam
 * never ends against the painted wall.
 */
const EAST_BANK_NEAR: readonly BlockDef[] = [
  { width: 9, eave: 8.8, ridge: 10.0, roof: 'flat', palette: 2 },
  { width: 8, eave: 10.4, ridge: 11.7, roof: 'gable', palette: 0 },
  { width: 7, eave: 9.2, ridge: 10.5, roof: 'hip', palette: 4 },
  { width: 6, eave: 11.6, ridge: 12.8, roof: 'flat', palette: 1 },
  { width: 5, eave: 10.0, ridge: 11.3, roof: 'gable', palette: 3 },
];

const EAST_BANK_FAR: readonly BlockDef[] = [
  { width: 8, eave: 11.0, ridge: 12.3, roof: 'gable', palette: 4 },
  { width: 10, eave: 9.4, ridge: 10.7, roof: 'flat', palette: 1 },
  { width: 7, eave: 12.2, ridge: 13.5, roof: 'hip', palette: 3 },
  { width: 9, eave: 10.6, ridge: 11.9, roof: 'gable', palette: 0 },
  { width: 6, eave: 12.8, ridge: 14.0, roof: 'flat', palette: 2 },
];

/** Resolve the authored offsets against the plan bounds. */
function skylineRows(plan: PlacePlan): RowDef[] {
  const b = plan.bounds;
  return [
    // North-west terraces, west of the outer north row.
    { axis: 'x', start: b.x0 - 38.5, front: b.z0 - 6, depth: 6, outward: -1, blocks: NORTH_WEST_NEAR },
    { axis: 'x', start: b.x0 - 36, front: b.z0 - 14, depth: 7, outward: -1, blocks: NORTH_WEST_MID },
    { axis: 'x', start: b.x0 - 38, front: b.z0 - 23, depth: 7, outward: -1, blocks: NORTH_WEST_REAR },
    // Far north double row, behind the outer north fabric and the railway.
    { axis: 'x', start: b.x0 - 14, front: b.z0 - 28, depth: 4.5, outward: -1, blocks: NORTH_FRONT },
    { axis: 'x', start: b.x0 - 12, front: b.z0 - 33, depth: 2.5, outward: -1, blocks: NORTH_REAR },
    // North-east corner, east of the far north row.
    { axis: 'x', start: b.x1 + 11, front: b.z0 - 8, depth: 5, outward: -1, blocks: NORTH_EAST_NEAR },
    { axis: 'x', start: b.x1 + 13, front: b.z0 - 18, depth: 6, outward: -1, blocks: NORTH_EAST_REAR },
    // East-bank continuation, east of the built bank and east-city slab.
    { axis: 'z', start: b.z0 + 12, front: b.x1 + 11, depth: 5, outward: 1, blocks: EAST_BANK_NEAR },
    { axis: 'z', start: b.z0 + 18, front: b.x1 + 20, depth: 6, outward: 1, blocks: EAST_BANK_FAR },
  ];
}

// ---------------------------------------------------------------------------
// Plan guards
// ---------------------------------------------------------------------------

function specRect(spec: { x: number; z: number; width: number; depth: number }): Footprint {
  return {
    x0: spec.x - spec.width / 2,
    x1: spec.x + spec.width / 2,
    z0: spec.z - spec.depth / 2,
    z1: spec.z + spec.depth / 2,
  };
}

function overlaps(a: Footprint, b: Footprint): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}

/** The canal's widest x-envelope plus the same margin the outer fabric keeps. */
function canalExclusion(plan: PlacePlan): { min: number; max: number } | null {
  const points = plan.canal.points;
  if (points.length === 0) return null;
  const half = (Math.max(...plan.canal.widths, 0) || 0) / 2;
  const edge = half + Math.max(0, plan.canal.bankWidth) + CANAL_CLEARANCE;
  return {
    min: Math.min(...points.map((point) => point.x)) - edge,
    max: Math.max(...points.map((point) => point.x)) + edge,
  };
}

/** Railway envelope resolved from the plan's own path; null when absent. */
function railExclusion(plan: PlacePlan): Footprint | null {
  const points = plan.railway.points;
  if (points.length < 2 || plan.railway.width <= 0) return null;
  const half = plan.railway.width / 2;
  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  return {
    x0: Math.min(...xs) - half,
    x1: Math.max(...xs) + half,
    z0: Math.min(...zs) - half,
    z1: Math.max(...zs) + half,
  };
}

/** True when a footprint may not receive skyline geometry. */
function blocked(
  plan: PlacePlan,
  rect: Footprint,
  canal: { min: number; max: number } | null,
  rail: Footprint | null,
): boolean {
  const masses = [...plan.buildings, ...plan.background];
  if (masses.some((spec) => overlaps(rect, specRect(spec)))) return true;

  const routes = [...plan.streets, ...plan.ground.patches];
  if (routes.some((route) => overlaps(rect, route))) return true;
  if (plan.sites.some((site) => overlaps(rect, site))) return true;
  if (plan.publicSpaces.some((space) => overlaps(rect, space))) return true;

  // Conservative: no skyline footprint may share the canal's x-envelope at
  // any depth, so the channel and its continuation sight line stay open.
  if (canal && rect.x0 < canal.max && rect.x1 > canal.min) return true;
  if (rail && overlaps(rect, rail)) return true;
  return false;
}

/** Resolve one row into clamped, non-conflicting footprints. */
function resolveRow(
  plan: PlacePlan,
  row: RowDef,
  canal: { min: number; max: number } | null,
  rail: Footprint | null,
): ResolvedBlock[] {
  const alongX = row.axis === 'x';
  const span = row.blocks.reduce((sum, block) => sum + block.width + (block.gap ?? 0), 0);
  if (!(span > 0)) return [];

  const alongMin = (alongX ? SKYLINE_SKY_BOUNDS.x0 : SKYLINE_SKY_BOUNDS.z0) + SKY_MARGIN;
  const alongMax = (alongX ? SKYLINE_SKY_BOUNDS.x1 : SKYLINE_SKY_BOUNDS.z1) - SKY_MARGIN;
  const normalMin = (alongX ? SKYLINE_SKY_BOUNDS.z0 : SKYLINE_SKY_BOUNDS.x0) + SKY_MARGIN;
  const normalMax = (alongX ? SKYLINE_SKY_BOUNDS.z1 : SKYLINE_SKY_BOUNDS.x1) - SKY_MARGIN;

  let cursor = Math.max(alongMin, Math.min(row.start, alongMax - span));
  let front = row.front;
  if (row.outward < 0) {
    front = Math.max(normalMin + row.depth, Math.min(front, normalMax));
  } else {
    front = Math.max(normalMin, Math.min(front, normalMax - row.depth));
  }

  const out: ResolvedBlock[] = [];
  for (const block of row.blocks) {
    cursor += block.gap ?? 0;
    const rect: Footprint = alongX
      ? { x0: cursor, x1: cursor + block.width, z0: front - row.depth, z1: front }
      : { x0: front, x1: front + row.depth, z0: cursor, z1: cursor + block.width };
    cursor += block.width;

    const insideSky =
      rect.x0 >= SKYLINE_SKY_BOUNDS.x0 + SKY_MARGIN - 1e-9 &&
      rect.x1 <= SKYLINE_SKY_BOUNDS.x1 - SKY_MARGIN + 1e-9 &&
      rect.z0 >= SKYLINE_SKY_BOUNDS.z0 + SKY_MARGIN - 1e-9 &&
      rect.z1 <= SKYLINE_SKY_BOUNDS.z1 - SKY_MARGIN + 1e-9;
    if (!insideSky) continue;
    if (blocked(plan, rect, canal, rail)) continue;
    out.push({ rect, def: block, axis: row.axis });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/**
 * Volume with no underside.
 *
 * Skyline masses stand on the plate and are viewed from above, so the bottom
 * face can never be seen. Skipping it saves two triangles per box across a
 * layer that is deliberately budgeted as silhouette-only.
 */
function emitGroundedBox(
  builder: MeshBuilder,
  key: MaterialKey,
  center: [number, number, number],
  size: [number, number, number],
): void {
  const [cx, cy, cz] = center;
  const [w, h, d] = size;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;

  builder.quad(key, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  builder.quad(key, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  builder.quad(key, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
  builder.quad(key, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
  builder.quad(key, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
}

/**
 * Two long slopes, then a gable tympanum or hip ends. The ridge runs along the
 * row axis so every roof meets the massing instead of reading as a slab.
 */
function emitPitchedRoof(builder: MeshBuilder, rect: Footprint, def: BlockDef, axis: 'x' | 'z', hip: boolean): void {
  const eave = def.eave + 0.06;
  const ridge = Math.max(def.ridge, eave + 0.4);
  const up = 0.55;
  const strong = 0.84;

  if (axis === 'x') {
    const x0 = rect.x0 - ROOF_OVERHANG;
    const x1 = rect.x1 + ROOF_OVERHANG;
    const z0 = rect.z0 - ROOF_OVERHANG;
    const z1 = rect.z1 + ROOF_OVERHANG;
    const zm = (z0 + z1) / 2;
    const inset = hip ? Math.min(HIP_INSET * (x1 - x0), (x1 - x0) / 2 - 0.05) : 0;
    const rx0 = x0 + inset;
    const rx1 = x1 - inset;
    builder.quad('roof', [x0, eave, z0], [x1, eave, z0], [rx1, ridge, zm], [rx0, ridge, zm], [0, up, -strong]);
    builder.quad('roof', [x1, eave, z1], [x0, eave, z1], [rx0, ridge, zm], [rx1, ridge, zm], [0, up, strong]);
    if (hip) {
      builder.flat('roof', [x0, eave, z1], [x0, eave, z0], [rx0, ridge, zm], [-1, up, 0]);
      builder.flat('roof', [x1, eave, z0], [x1, eave, z1], [rx1, ridge, zm], [1, up, 0]);
    } else {
      builder.flat('plaster', [x0, eave, z0], [x0, eave, z1], [rx0, ridge, zm], [-1, 0, 0]);
      builder.flat('plaster', [x1, eave, z1], [x1, eave, z0], [rx1, ridge, zm], [1, 0, 0]);
    }
    return;
  }

  const z0 = rect.z0 - ROOF_OVERHANG;
  const z1 = rect.z1 + ROOF_OVERHANG;
  const x0 = rect.x0 - ROOF_OVERHANG;
  const x1 = rect.x1 + ROOF_OVERHANG;
  const xm = (x0 + x1) / 2;
  const inset = hip ? Math.min(HIP_INSET * (z1 - z0), (z1 - z0) / 2 - 0.05) : 0;
  const rz0 = z0 + inset;
  const rz1 = z1 - inset;
  builder.quad('roof', [x0, eave, z0], [x0, eave, z1], [xm, ridge, rz1], [xm, ridge, rz0], [-strong, up, 0]);
  builder.quad('roof', [x1, eave, z1], [x1, eave, z0], [xm, ridge, rz0], [xm, ridge, rz1], [strong, up, 0]);
  if (hip) {
    builder.flat('roof', [x1, eave, z0], [x0, eave, z0], [xm, ridge, rz0], [0, up, -1]);
    builder.flat('roof', [x0, eave, z1], [x1, eave, z1], [xm, ridge, rz1], [0, up, 1]);
  } else {
    builder.flat('plaster', [x0, eave, z0], [x1, eave, z0], [xm, ridge, rz0], [0, 0, -1]);
    builder.flat('plaster', [x1, eave, z1], [x0, eave, z1], [xm, ridge, rz1], [0, 0, 1]);
  }
}

/**
 * Deterministic 32-bit integer hash in [0, 1), copied from the outer context
 * so the skyline cadence matches that fabric's rhythm. Uses only `Math.imul`
 * and bit shifts: stable across builds and platforms, no clock or RNG.
 */
function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Seed from the footprint, not the authored index, so reordering never reshuffles. */
function footprintSeed(rect: Footprint): number {
  return Math.round(rect.x0 * 17 + rect.z0 * 31 + rect.x1 * 7 + rect.z1 * 13);
}

/**
 * One compact window grid on the face toward the district.
 *
 * `rect.z1` faces the district for an x-run (`outward -1`); `rect.x0` does so
 * for a z-run (`outward +1`). Rows climb to `eave - 0.6` on a 2.8 m cadence at
 * a ~1.8 m pitch with a per-footprint offset. A deterministic hash lights
 * 28–40% of them (`windowGlow`); the rest stay cool `glass` so the far layer
 * reads as a city rather than a dotted wall. The logic mirrors the compact
 * outer-context `emitWindows` and is duplicated here on purpose.
 */
function emitSkylineWindows(builder: MeshBuilder, rect: Footprint, axis: 'x' | 'z', eave: number): void {
  const alongX = axis === 'x';
  const face = (alongX ? rect.x1 - rect.x0 : rect.z1 - rect.z0);
  if (eave < WINDOW_MIN_EAVE || face < WINDOW_MIN_FACE) return;

  const seed = footprintSeed(rect);
  const margin = 0.8 + hash01(seed, 2, 5) * 0.25;
  const usable = face - margin * 2;
  if (usable <= 0.6) return;
  const columns = Math.max(1, Math.floor(usable / WINDOW_PITCH));
  const spacing = usable / columns;
  const windowWidth = Math.min(0.9, spacing * 0.55);
  const rowOffset = hash01(seed, 1, 1) * 0.5;
  const litThreshold = 0.28 + hash01(seed, 3, 7) * 0.12;

  // Lay rows from the top down so the highest storey is always dressed.
  const topY = eave - WINDOW_EAVE_GAP - WINDOW_HEIGHT - rowOffset;
  const rows: number[] = [];
  for (let row = 0; row < WINDOW_MAX_ROWS; row++) {
    const y0 = topY - row * WINDOW_FLOOR;
    if (y0 < 1) break;
    rows.push(y0);
  }

  for (let r = 0; r < rows.length; r++) {
    const y0 = rows[r]!;
    const y1 = y0 + WINDOW_HEIGHT;
    for (let c = 0; c < columns; c++) {
      const along = margin + spacing * (c + 0.5);
      const key: MaterialKey = hash01(seed, r + 1, c + 1) < litThreshold ? 'windowGlow' : 'glass';
      if (alongX) {
        const z = rect.z1 + WINDOW_PROUD;
        const x = rect.x0 + along - windowWidth / 2;
        builder.quad(key, [x, y0, z], [x + windowWidth, y0, z], [x + windowWidth, y1, z], [x, y1, z], [0, 0, 1]);
      } else {
        const x = rect.x0 - WINDOW_PROUD;
        const z = rect.z0 + along - windowWidth / 2;
        builder.quad(key, [x, y0, z], [x, y0, z + windowWidth], [x, y1, z + windowWidth], [x, y1, z], [-1, 0, 0]);
      }
    }
  }
}

/**
 * Flat-roof furniture: a setback upper tier on half the blocks, and one stone
 * tank or vent stack in the inset band of every flat roof. Both are clamped so
 * the layer never reaches the tower crown, and the inset band keeps the roof
 * vessel clear of the tier volume.
 */
function emitFlatRoofDetails(builder: MeshBuilder, rect: Footprint, def: BlockDef, body: MaterialKey): void {
  const seed = footprintSeed(rect);
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  const base = def.eave + ROOF_SLAB;

  if (hash01(seed, 4, 1) < 0.5) {
    const tw = w - TIER_INSET * 2;
    const td = d - TIER_INSET * 2;
    // Reserve the cap slab so the tier's own top stays under the limit.
    const th = Math.min(TIER_HEIGHT, SKYLINE_TOP_LIMIT - base - ROOF_SLAB);
    if (tw >= 1 && td >= 1 && th >= 0.6) {
      emitGroundedBox(builder, body, [cx, base + th / 2, cz], [tw, th, td]);
      emitGroundedBox(
        builder,
        'roof',
        [cx, base + th + ROOF_SLAB / 2, cz],
        [tw + ROOF_OVERHANG * 2, ROOF_SLAB, td + ROOF_OVERHANG * 2],
      );
    }
  }

  const [tw, th, td] = hash01(seed, 5, 2) < 0.55 ? TANK_SIZE : STACK_SIZE;
  // Inset band is 1.2 m deep; a 1.2 m tank touches the tier face without
  // intersecting it, and the smaller stack clears it outright.
  if (w >= tw && d >= td) {
    const height = Math.min(th, SKYLINE_TOP_LIMIT - base);
    if (height >= 0.3) {
      emitGroundedBox(
        builder,
        'stone',
        [rect.x0 + tw / 2, base + height / 2, rect.z1 - td / 2],
        [tw, height, td],
      );
    }
  }
}

/** One stone chimney near one end of the ridge on 60% of pitched roofs. */
function emitPitchedRoofDetails(builder: MeshBuilder, rect: Footprint, def: BlockDef, axis: 'x' | 'z'): void {
  const seed = footprintSeed(rect);
  if (hash01(seed, 6, 1) >= 0.6) return;

  // Matches `emitPitchedRoof`: eave sits 0.06 m above the body and the ridge
  // is floored at eave + 0.4, though the authored tables already exceed that.
  const eave = def.eave + 0.06;
  const ridge = Math.max(def.ridge, eave + 0.4);
  const base = ridge - 0.2;
  const [cw, ch, cd] = CHIMNEY_SIZE;
  const height = Math.min(ch, SKYLINE_TOP_LIMIT - base);
  if (height < 0.3) return;

  const cx = axis === 'x' ? rect.x0 + (rect.x1 - rect.x0) * 0.26 : (rect.x0 + rect.x1) / 2;
  const cz = axis === 'x' ? (rect.z0 + rect.z1) / 2 : rect.z0 + (rect.z1 - rect.z0) * 0.26;
  emitGroundedBox(builder, 'stone', [cx, base + height / 2, cz], [cw, height, cd]);
}

function emitBlock(builder: MeshBuilder, block: ResolvedBlock): void {
  const { rect, def, axis } = block;
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  if (!(w > 0 && d > 0 && def.eave > 0 && def.ridge > def.eave)) return;

  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  const body = BODY_MATERIALS[def.palette % BODY_MATERIALS.length]!;

  emitGroundedBox(builder, body, [cx, def.eave / 2, cz], [w, def.eave, d]);
  // One shared stone band reads as a cornice at distance and keeps the roof
  // from floating on a flat top.
  emitGroundedBox(
    builder,
    'stone',
    [cx, def.eave - CORNICE_HEIGHT / 2, cz],
    [w + CORNICE_DEPTH, CORNICE_HEIGHT, d + CORNICE_DEPTH],
  );

  if (def.roof === 'flat') {
    emitGroundedBox(builder, 'roof', [cx, def.eave + 0.12, cz], [w + ROOF_OVERHANG * 2, ROOF_SLAB, d + ROOF_OVERHANG * 2]);
    emitFlatRoofDetails(builder, rect, def, body);
  } else {
    emitPitchedRoof(builder, rect, def, axis, def.roof === 'hip');
    emitPitchedRoofDetails(builder, rect, def, axis);
  }

  emitSkylineWindows(builder, rect, axis, def.eave);
}

// ---------------------------------------------------------------------------
// Public emitter
// ---------------------------------------------------------------------------

/**
 * Append the distant skyline to `builder`.
 *
 * Deterministic and side-effect free: the plan is never mutated, no clock or
 * random source is read, and repeated calls produce byte-identical triangles.
 * The caller groups/bakes the result with the existing outer context meshes.
 */
export function emitProductionSkyline(builder: MeshBuilder, plan: PlacePlan): void {
  const bounds = plan.bounds;
  if (
    ![bounds.x0, bounds.x1, bounds.z0, bounds.z1].every(Number.isFinite) ||
    bounds.x0 >= bounds.x1 ||
    bounds.z0 >= bounds.z1
  ) {
    return;
  }

  const canal = canalExclusion(plan);
  const rail = railExclusion(plan);
  for (const row of skylineRows(plan)) {
    for (const block of resolveRow(plan, row, canal, rail)) emitBlock(builder, block);
  }
}
