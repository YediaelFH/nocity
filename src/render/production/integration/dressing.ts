/**
 * Deterministic public-life and planting dressing for the flagged production
 * district.
 *
 * The composed plan. This module never moves a room, entrance, crossing or
 * building; it publishes two bounded, pure datasets that the scene can render.
 * The non-composed rendered baseline keeps its original cluster, figure and
 * canopy tables, while the composed preview plan opts into the inner-district
 * positions through the plan-local marker.
 *
 * - `dressingCanopies()` replaces the repeated street-tree rhythm with a small,
 *   varied canopy set at the overview frame edges, the plaza/canal accents and
 *   the south garden. Tall canopies stay out of the frontage sightline band,
 *   away from entrances, water/banks, crossings, reserved sites, building
 *   footprints and the tower approach; shrubs keep the important openings low.
 *   `CANOPY_SCENE_POLICY` mirrors the scene's actual height clamp and 12 m eye
 *   skip so authored planting is not silently hidden or rescaled.
 * - `buildDressingMeshes()` adds human-scale public-life clusters (café
 *   terrace, fountain pocket, canal promenade, south garden, and a market row
 *   along the primary street's south edge) using only the shared C2 material
 *   keys. The market row has three bounded silhouettes with distinct readable
 *   functions: a greengrocer's produce counter, a bakery with a raised ridge
 *   and bread trays, and a flower stall with tiered buckets and a scalloped
 *   valance. Their height spread stays inside 2.30..2.60 m, so the row gains
 *   foreground scale without becoming a row of oversized canopies. Geometry
 *   stays inside the plan bounds, clear of water, sites, crossings and the tower
 *   approach, and leaves a 1.6 m circulation strip in front of every frontage
 *   face and between the market stalls. In the composed plan a low planted edge
 *   closes the reserved café terrace's lane side, outside the café site, so the
 *   strip reads as a furnished room without ever blocking a grown café.
 * - The same builder adds the plaza's low planted edge (two hedge runs along
 *   z 14.35..14.75 with a fountain-approach gap and a canal-walk opening) and
 *   three low planting beds between the market row and the fountain, so the
 *   former bare apron reads as a room rather than a field. Every new run keeps
 *   the 1.6 m circulation clear and stays below 0.9 m.
 * - `dressingFigures()` adds a small table of static human silhouettes: three
 *   to five axis-aligned boxes each, reused C2 material keys only, placed
 *   beside the café terrace, market row, canal promenade, fountain pocket and
 *   primary-street sidewalk. Figures are ambience, never signs: muted cloth,
 *   timber, painted wood and stone, no faces, text, animation or new material.
 *   They stay out of footprints, sites, water/banks, the tower approach,
 *   crossings and the 1.6 m frontage circulation lanes.
 *
 * Everything is data-derived and table-explicit: no PlayCanvas, no DOM, no
 * clock and no randomness, so two calls always return deeply equal results.
 * `DRESSING_BUDGETS` records the numeric caps the module and its tests enforce.
 */
import { PLATE } from '../../layout';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import { GAMEPLAY } from '../contract';
import type { BuildingSpec, BuiltMesh, MaterialKey, PlacePlan } from '../contract';
import { isInnerDistrictPlan } from '../place/district';

export type CanopyKind = 'tree' | 'blossom' | 'shrub';

/** One canopy the scene can turn into trunk + crown geometry. */
export interface CanopyPlacement {
  id: string;
  x: number;
  z: number;
  /** Crown yaw in degrees; a stable value so the silhouette does not spin. */
  yaw: number;
  /** Total canopy height in metres, measured from the plate. */
  height: number;
  kind: CanopyKind;
}

export type DressingReason =
  | 'cafe-terrace'
  | 'fountain-pocket'
  | 'canal-promenade'
  | 'south-garden'
  | 'market-promenade'
  | 'street-sidewalk'
  | 'plaza-edge'
  | 'plaza-bed';

/**
 * The three market stalls read as different uses rather than three copies of
 * one silhouette. The function is published for review/tests; the scene still
 * renders only the shared C2 material groups.
 */
export type MarketStallFunction = 'produce' | 'flowers' | 'bakery';

/** Bounded awning silhouettes; all stay within the same stall plan envelope. */
export type MarketAwningForm = 'flat' | 'scalloped' | 'pitched';

/** Static figures are either standing or seated; nothing animates. */
export type FigurePose = 'standing' | 'seated';

/** One static human silhouette the scene can render as merged dressing boxes. */
export interface DressingFigure {
  id: string;
  reason: DressingReason;
  /** Centre in world space. */
  x: number;
  z: number;
  /** World yaw in degrees; kept to quarter-turns so every box stays axis-aligned. */
  yaw: number;
  /**
   * Standing stature in metres (1.62..1.82). A seated figure keeps a shorter
   * seated silhouette while this records the person's standing height.
   */
  height: number;
  pose: FigurePose;
  /** Plan-view footprint, used by clearance checks. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Number of box parts: legs, torso, head, and up to two optional parts. */
  boxCount: number;
  /** Actual top of the emitted box stack above the figure base, in metres. */
  silhouetteHeight: number;
  /** Unique C2 material keys used by this figure, all from the muted set. */
  materials: MaterialKey[];
  /** Cluster id whose furniture this figure is using, when it is seated at it. */
  host?: string;
}

/** One public-life cluster, with its plan-view footprint for clearance checks. */
export interface DressingCluster {
  id: string;
  reason: DressingReason;
  /** Cluster origin in world space. */
  x: number;
  z: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Tallest part in metres above the cluster floor; low planting stays ≤0.9. */
  height: number;
  /** Readable market use, set only for market stalls. */
  function?: MarketStallFunction;
  /** Bounded awning silhouette, set only for market stalls. */
  awning?: MarketAwningForm;
  /** Unique C2 material keys used by the cluster, in first-use order. */
  materials: MaterialKey[];
}

/**
 * Numeric caps enforced by this module and cited by the scene/review.
 *
 * - `canopyLimit` stops the canopy table growing without a review.
 * - `canopySpacing` is the minimum centre distance between any two canopies.
 * - tall canopies (`tree`/`blossom`) use `tallCanopyMin`..`tallCanopyMax`;
 *   shrubs stay at or below `lowCanopyMax`.
 * - entrance/approach/focus clearances are the same guards the tests assert.
 * - clusters and triangles bound the public-life geometry.
 * - `stallHeightMin`..`stallHeightMax` bound the three market-stall silhouettes
 *   so function variation never becomes a blanket size increase.
 * - `figureLimit` caps the static human silhouettes; their stature range,
 *   mutual spacing and furniture clearance are also fixed here.
 * - `plazaPlantMax` caps the plaza hedge runs and planting beds.
 * - `circulation` is the clear strip kept between furniture and a frontage.
 */
export const DRESSING_BUDGETS = {
  canopyLimit: 16,
  canopySpacing: 1.2,
  tallCanopyMin: 3.0,
  tallCanopyMax: 6.5,
  lowCanopyMax: 2.6,
  entranceClearance: 2.0,
  approachPad: 0.8,
  focusPad: 1.0,
  clusterLimit: 16,
  stallHeightMin: 2.3,
  stallHeightMax: 2.6,
  figureLimit: 12,
  figureMin: 9,
  figureHeightMin: 1.62,
  figureHeightMax: 1.82,
  figureSpacing: 0.6,
  figureFurnitureClearance: 0.7,
  triangleLimit: 20000,
  plazaPlantMax: 0.9,
  circulation: 1.6,
} as const;

/**
 * Mirror of the scene's actual canopy controls, used to keep authored height
 * and placement truthful. `scene.ts` clamps shrubs to 1..3 m and everything
 * else to 3..5.5 m, and skips a canopy within 12 m of the gameplay eye before
 * it ever reaches the shared `tree` asset. Any authoring outside that policy is
 * geometry the player cannot see, so tests pin this module to it.
 */
export const CANOPY_SCENE_POLICY = {
  eye: GAMEPLAY.eye,
  eyeKeepOut: 12,
  shrubMin: 1,
  shrubMax: 3,
  tallMin: 3,
  tallMax: 5.5,
} as const;

/** Height the scene will actually render for this canopy after its clamp. */
export function renderedCanopyHeight(canopy: Pick<CanopyPlacement, 'kind' | 'height'>): number {
  const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
  return canopy.kind === 'shrub'
    ? clamp(canopy.height, CANOPY_SCENE_POLICY.shrubMin, CANOPY_SCENE_POLICY.shrubMax)
    : clamp(canopy.height, CANOPY_SCENE_POLICY.tallMin, CANOPY_SCENE_POLICY.tallMax);
}

/** True when the scene will not skip the canopy as too close to the review eye. */
export function canopyRendersAtSceneEye(canopy: Pick<CanopyPlacement, 'x' | 'z'>): boolean {
  return (
    Math.hypot(canopy.x - CANOPY_SCENE_POLICY.eye[0], canopy.z - CANOPY_SCENE_POLICY.eye[2]) >=
    CANOPY_SCENE_POLICY.eyeKeepOut
  );
}

const EPS = 1e-9;

/** The frontage sightline band from the design: keep it low and open. */
const SIGHTLINE_BAND = { x0: -29, z0: 0, x1: 13, z1: 5.0 } as const;

/** Extra plan-view margin kept from water, crossings, sites and footprints. */
const STRUCTURE_MARGIN = 0.6;

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface Point {
  x: number;
  z: number;
}

interface CanalSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
}

function insideRect(rect: Rect, x: number, z: number, pad = 0): boolean {
  return x >= rect.x0 - pad && x <= rect.x1 + pad && z >= rect.z0 - pad && z <= rect.z1 + pad;
}

function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
}

function buildingRect(spec: BuildingSpec): Rect {
  return {
    x0: spec.x - spec.width / 2,
    z0: spec.z - spec.depth / 2,
    x1: spec.x + spec.width / 2,
    z1: spec.z + spec.depth / 2,
  };
}

/** Entrance anchor, else the centre of the front face for the building facing. */
function frontFaceCentre(spec: BuildingSpec): Point {
  if (spec.entrance) return { x: spec.entrance.x, z: spec.entrance.z };
  switch (spec.facing) {
    case 0:
      return { x: spec.x, z: spec.z - spec.depth / 2 };
    case 1:
      return { x: spec.x + spec.width / 2, z: spec.z };
    case 3:
      return { x: spec.x - spec.width / 2, z: spec.z };
    case 2:
    default:
      return { x: spec.x, z: spec.z + spec.depth / 2 };
  }
}

function approachRect(plan: PlacePlan): Rect | null {
  const patch = plan.ground.patches.find((candidate) => candidate.id === 'tower-approach');
  if (patch) return { x0: patch.x0, z0: patch.z0, x1: patch.x1, z1: patch.z1 };
  const street = plan.streets.find((candidate) => candidate.id === 'street-tower-approach');
  if (street) return { x0: street.x0, z0: street.z0, x1: street.x1, z1: street.z1 };
  return null;
}

function canalSegments(plan: PlacePlan): CanalSegment[] {
  const fallback = plan.canal.widths[0] ?? 3.2;
  const out: CanalSegment[] = [];
  for (let i = 0; i + 1 < plan.canal.points.length; i++) {
    const a = plan.canal.points[i]!;
    const b = plan.canal.points[i + 1]!;
    out.push({
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      half: (plan.canal.widths[i] ?? fallback) / 2,
    });
  }
  return out;
}

function pointSegmentDistance(px: number, pz: number, segment: CanalSegment): number {
  const vx = segment.bx - segment.ax;
  const vz = segment.bz - segment.az;
  const lengthSq = vx * vx + vz * vz;
  const t = lengthSq > 0 ? Math.min(1, Math.max(0, ((px - segment.ax) * vx + (pz - segment.az) * vz) / lengthSq)) : 0;
  return Math.hypot(px - (segment.ax + vx * t), pz - (segment.az + vz * t));
}

function pointRectDistance(px: number, pz: number, rect: Rect): number {
  const dx = Math.max(rect.x0 - px, 0, px - rect.x1);
  const dz = Math.max(rect.z0 - pz, 0, pz - rect.z1);
  return Math.hypot(dx, dz);
}

function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0);
  return Math.hypot(dx, dz);
}

/**
 * Liang–Barsky clip of a segment against an axis-aligned rect. True when any
 * part of the segment lies inside the rect, including an endpoint on an edge.
 */
function segmentHitsRect(segment: CanalSegment, rect: Rect): boolean {
  const dx = segment.bx - segment.ax;
  const dz = segment.bz - segment.az;
  let t0 = 0;
  let t1 = 1;
  const checks: readonly [number, number][] = [
    [-dx, segment.ax - rect.x0],
    [dx, rect.x1 - segment.ax],
    [-dz, segment.az - rect.z0],
    [dz, rect.z1 - segment.az],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return true;
}

/** Shortest plan-view distance between a canal segment and a rect. */
function segmentRectGap(segment: CanalSegment, rect: Rect): number {
  if (segmentHitsRect(segment, rect)) return 0;
  let best = Math.min(pointRectDistance(segment.ax, segment.az, rect), pointRectDistance(segment.bx, segment.bz, rect));
  const corners: readonly Point[] = [
    { x: rect.x0, z: rect.z0 },
    { x: rect.x1, z: rect.z0 },
    { x: rect.x1, z: rect.z1 },
    { x: rect.x0, z: rect.z1 },
  ];
  for (const corner of corners) {
    best = Math.min(best, pointSegmentDistance(corner.x, corner.z, segment));
  }
  return best;
}

/**
 * Explicit canopy table. Positions are grouped by the role the overview needs:
 * a west/south frame, plaza and canal accents, and a deterministic spread of
 * low shrubs along the frontage. The plan-derived guard below still runs on
 * every entry, so a future plan shift cannot silently plant a tree in a room.
 */
const CANOPY_TABLE: readonly CanopyPlacement[] = [
  // Overview frame: far-west edge and the south garden silhouette band.
  { id: 'canopy-west-frame', kind: 'tree', x: -38.5, z: 7.6, height: 5.4, yaw: 160 },
  { id: 'canopy-garden-west', kind: 'tree', x: -31.0, z: 12.6, height: 5.6, yaw: 20 },
  { id: 'canopy-garden-blossom', kind: 'blossom', x: -27.8, z: 14.5, height: 3.8, yaw: 300 },
  { id: 'canopy-garden-mid', kind: 'blossom', x: -22.4, z: 13.9, height: 4.6, yaw: 200 },
  { id: 'canopy-garden-east', kind: 'tree', x: -12.9, z: 14.4, height: 6.2, yaw: 130 },
  // Plaza and canal accents, clear of both crossings and the water edge.
  { id: 'canopy-plaza-east', kind: 'blossom', x: 12.9, z: 7.6, height: 4.4, yaw: 250 },
  { id: 'canopy-canal-terrace', kind: 'tree', x: 16.6, z: 9.0, height: 5.0, yaw: 90 },
  { id: 'canopy-canal-north', kind: 'tree', x: 16.8, z: -9.5, height: 4.0, yaw: 310 },
  // Low planting on the café/inn/arcade frontage: never a tall green wall.
  { id: 'shrub-cafe-east', kind: 'shrub', x: 4.6, z: 2.0, height: 1.4, yaw: 10 },
  { id: 'shrub-cafe-west', kind: 'shrub', x: -4.6, z: 2.1, height: 1.7, yaw: 95 },
  { id: 'shrub-inn', kind: 'shrub', x: -7.4, z: 2.45, height: 1.2, yaw: 170 },
  { id: 'shrub-arcade', kind: 'shrub', x: -18.4, z: 2.6, height: 1.6, yaw: 265 },
  // Small silhouette experiment: one taller, column-like low-canopy specimen
  // at the arcade/townhouse seam. The production scene shares one `tree` asset,
  // so the experiment is scale/placement within the existing controls, not a
  // new asset. It stays inside the 2.6 m frontage band, outside the scene's
  // 12 m eye keep-out, and clear of both entrances, so the street gains a
  // layered silhouette without a blanket height raise.
  { id: 'shrub-townhouse-column', kind: 'shrub', x: -14.6, z: 2.4, height: 2.45, yaw: 55 },
  { id: 'shrub-apartment', kind: 'shrub', x: -30.6, z: 2.3, height: 1.5, yaw: 35 },
  { id: 'shrub-pocket', kind: 'shrub', x: 11.9, z: 2.0, height: 1.6, yaw: 250 },
];

/** Composed-plan canopy deltas: the plaza accent moves off the new footway. */
const INNER_CANOPY_TABLE: readonly CanopyPlacement[] = CANOPY_TABLE.map((canopy) =>
  canopy.id === 'canopy-plaza-east' ? { ...canopy, x: 13.2, z: 13.6 } : { ...canopy },
);

interface CanopyGuards {
  sites: Rect[];
  footprints: Rect[];
  entries: Point[];
  focuses: { x: number; z: number; radius: number }[];
  water: CanalSegment[];
  bankWidth: number;
  crossings: Rect[];
  approach: Rect | null;
}

function canopyGuards(plan: PlacePlan): CanopyGuards {
  return {
    sites: plan.sites.map((site) => ({ x0: site.x0, z0: site.z0, x1: site.x1, z1: site.z1 })),
    footprints: [...plan.buildings, ...plan.background].map(buildingRect),
    entries: [...plan.buildings, ...plan.background].map(frontFaceCentre),
    focuses: plan.publicSpaces.filter((space) => space.focus !== undefined).map((space) => ({ ...space.focus! })),
    water: canalSegments(plan),
    bankWidth: plan.canal.bankWidth,
    crossings: plan.ground.crossings.map((crossing) => ({
      x0: crossing.x0,
      z0: crossing.z0,
      x1: crossing.x1,
      z1: crossing.z1,
    })),
    approach: approachRect(plan),
  };
}

function canopyFits(plan: PlacePlan, candidate: CanopyPlacement, guards: CanopyGuards): boolean {
  const { x, z, height } = candidate;
  if (!insideRect(plan.bounds, x, z)) return false;
  if (guards.approach && insideRect(guards.approach, x, z, DRESSING_BUDGETS.approachPad)) return false;

  // Water, banks and both crossings stay completely clear.
  for (const segment of guards.water) {
    if (pointSegmentDistance(x, z, segment) <= segment.half + guards.bankWidth + STRUCTURE_MARGIN) {
      return false;
    }
  }
  for (const crossing of guards.crossings) {
    if (insideRect(crossing, x, z, STRUCTURE_MARGIN)) return false;
  }

  // Reserved sites and building footprints are never planted.
  for (const site of guards.sites) {
    if (insideRect(site, x, z, STRUCTURE_MARGIN)) return false;
  }
  for (const footprint of guards.footprints) {
    if (insideRect(footprint, x, z, STRUCTURE_MARGIN)) return false;
  }

  // The frontage sightline band and every room focus only take low planting.
  if (insideRect(SIGHTLINE_BAND, x, z) && height > DRESSING_BUDGETS.lowCanopyMax + EPS) return false;
  for (const focus of guards.focuses) {
    if (
      Math.hypot(x - focus.x, z - focus.z) <= focus.radius + DRESSING_BUDGETS.focusPad + EPS &&
      height > DRESSING_BUDGETS.lowCanopyMax + EPS
    ) {
      return false;
    }
  }

  // No canopy crowds an entrance or a frontage face centre.
  for (const entry of guards.entries) {
    if (Math.hypot(x - entry.x, z - entry.z) < DRESSING_BUDGETS.entranceClearance - EPS) return false;
  }
  return true;
}

/**
 * Bounded, plan-filtered canopy list.
 *
 * Deterministic by construction: the table fixes order and values, and the
 * guards only remove entries. Spacing is checked against already-kept canopies,
 * so the result never has two crowns closer than 1.2 m.
 */
export function dressingCanopies(plan: PlacePlan): CanopyPlacement[] {
  const guards = canopyGuards(plan);
  const table = isInnerDistrictPlan(plan) ? INNER_CANOPY_TABLE : CANOPY_TABLE;
  const kept: CanopyPlacement[] = [];
  for (const candidate of table) {
    if (kept.length >= DRESSING_BUDGETS.canopyLimit) break;
    if (!canopyFits(plan, candidate, guards)) continue;
    const tooClose = kept.some(
      (other) => Math.hypot(candidate.x - other.x, candidate.z - other.z) < DRESSING_BUDGETS.canopySpacing - EPS,
    );
    if (tooClose) continue;
    kept.push({ ...candidate });
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Public-life clusters
// ---------------------------------------------------------------------------

/** Furniture base sits just above the paving plate, never inside it. */
const CLUSTER_FLOOR = PLATE + 0.02;

interface Part {
  key: MaterialKey;
  /** Local x/z relative to the cluster origin. */
  x: number;
  z: number;
  /** Local width (x), depth (z) and height. */
  w: number;
  d: number;
  h: number;
  /** Base height above the cluster floor. */
  y: number;
}

function benchParts(x: number, z: number): Part[] {
  return [
    { key: 'timber', x, z, w: 1.55, d: 0.46, h: 0.06, y: 0.42 },
    { key: 'timber', x, z: z - 0.2, w: 1.55, d: 0.06, h: 0.42, y: 0.47 },
    { key: 'metal', x: x - 0.62, z, w: 0.06, d: 0.4, h: 0.42, y: 0 },
    { key: 'metal', x: x + 0.62, z, w: 0.06, d: 0.4, h: 0.42, y: 0 },
  ];
}

/**
 * A slimmer café chair: thin seat plank, thin back plank and four slim steel
 * legs. There is deliberately no solid block under the seat, so the terrace
 * reads as furniture at gameplay distance instead of a stack of crates.
 */
function chairParts(x: number, z: number, back: 1 | -1): Part[] {
  const leg = 0.03;
  const legY = 0;
  const legH = 0.44;
  const legInset = 0.17;
  return [
    { key: 'timber', x, z, w: 0.4, d: 0.4, h: 0.04, y: 0.44 },
    { key: 'timber', x, z: z + back * 0.18, w: 0.4, d: 0.035, h: 0.38, y: 0.48 },
    { key: 'metal', x: x - legInset, z: z - legInset, w: leg, d: leg, h: legH, y: legY },
    { key: 'metal', x: x + legInset, z: z - legInset, w: leg, d: leg, h: legH, y: legY },
    { key: 'metal', x: x - legInset, z: z + legInset, w: leg, d: leg, h: legH, y: legY },
    { key: 'metal', x: x + legInset, z: z + legInset, w: leg, d: leg, h: legH, y: legY },
  ];
}

/** Thin table top on four slim legs: no central plinth or thick foot block. */
function cafeSetParts(x: number, z: number): Part[] {
  const leg = 0.04;
  const legInset = 0.32;
  return [
    { key: 'timber', x, z, w: 0.78, d: 0.78, h: 0.06, y: 0.72 },
    { key: 'metal', x: x - legInset, z: z - legInset, w: leg, d: leg, h: 0.72, y: 0 },
    { key: 'metal', x: x + legInset, z: z - legInset, w: leg, d: leg, h: 0.72, y: 0 },
    { key: 'metal', x: x - legInset, z: z + legInset, w: leg, d: leg, h: 0.72, y: 0 },
    { key: 'metal', x: x + legInset, z: z + legInset, w: leg, d: leg, h: 0.72, y: 0 },
    ...chairParts(x, z - 0.62, -1),
    ...chairParts(x, z + 0.62, 1),
  ];
}

/** Blank sandwich board: frame + two slate panels, no lettering or sign copy. */
function chalkboardParts(x: number, z: number): Part[] {
  return [
    { key: 'roof', x, z: z - 0.12, w: 0.62, d: 0.035, h: 0.8, y: 0.12 },
    { key: 'roof', x, z: z + 0.12, w: 0.62, d: 0.035, h: 0.8, y: 0.12 },
    { key: 'timber', x, z, w: 0.66, d: 0.26, h: 0.06, y: 0.94 },
    { key: 'timber', x, z, w: 0.7, d: 0.34, h: 0.05, y: 0 },
  ];
}

/**
 * Two stacked service crates and a small painted-wood water crock at the café
 * terrace's street corner. They are the human-scale clutter of a working
 * terrace, not a sign, and stay below the table top so the furniture reads
 * first.
 */
function cafeCrateParts(x: number, z: number): Part[] {
  return [
    { key: 'timber', x, z, w: 0.46, d: 0.4, h: 0.26, y: 0 },
    { key: 'timber', x: x - 0.02, z: z - 0.02, w: 0.4, d: 0.34, h: 0.24, y: 0.26 },
    { key: 'paintedWood', x: x + 0.04, z: z + 0.02, w: 0.24, d: 0.22, h: 0.2, y: 0.5 },
  ];
}

function picnicTableParts(x: number, z: number): Part[] {
  return [
    { key: 'timber', x, z, w: 1.5, d: 0.7, h: 0.06, y: 0.68 },
    { key: 'timber', x, z: z - 0.6, w: 1.5, d: 0.24, h: 0.05, y: 0.4 },
    { key: 'timber', x, z: z + 0.6, w: 1.5, d: 0.24, h: 0.05, y: 0.4 },
    { key: 'timber', x: x - 0.55, z, w: 0.08, d: 1.0, h: 0.68, y: 0 },
    { key: 'timber', x: x + 0.55, z, w: 0.08, d: 1.0, h: 0.68, y: 0 },
  ];
}

function planterParts(x: number, z: number, scale = 1): Part[] {
  const s = scale;
  return [
    { key: 'stone', x, z, w: 0.8 * s, d: 0.8 * s, h: 0.46 * s, y: 0 },
    { key: 'soil', x, z, w: 0.68 * s, d: 0.68 * s, h: 0.05, y: 0.46 * s },
    { key: 'canopyDeep', x, z, w: 0.72 * s, d: 0.72 * s, h: 0.3 * s, y: 0.5 * s },
    {
      key: 'flowerWhite',
      x: x - 0.18 * s,
      z: z + 0.12 * s,
      w: 0.12 * s,
      d: 0.12 * s,
      h: 0.1 * s,
      y: 0.72 * s,
    },
    {
      key: 'flowerWhite',
      x: x + 0.16 * s,
      z: z - 0.12 * s,
      w: 0.1 * s,
      d: 0.1 * s,
      h: 0.09 * s,
      y: 0.74 * s,
    },
  ];
}

/**
 * Produce table: a thin timber top on four slim legs, with two shallow crates
 * of produce. Used twice per stall in front of the counter.
 */
function produceTableParts(x: number, z: number): Part[] {
  const leg = 0.04;
  return [
    { key: 'timber', x, z, w: 0.95, d: 0.5, h: 0.06, y: 0.78 },
    { key: 'metal', x: x - 0.4, z: z - 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x + 0.4, z: z - 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x - 0.4, z: z + 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x + 0.4, z: z + 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'paintedWood', x: x - 0.24, z, w: 0.32, d: 0.38, h: 0.16, y: 0.81 },
    { key: 'paintedWood', x: x + 0.22, z, w: 0.3, d: 0.36, h: 0.14, y: 0.81 },
    { key: 'canopyDeep', x: x - 0.24, z, w: 0.24, d: 0.3, h: 0.07, y: 0.97 },
    { key: 'soil', x: x + 0.22, z, w: 0.22, d: 0.28, h: 0.06, y: 0.95 },
  ];
}

/**
 * Shared stall frame: thin timber counter on a painted-wood body, four steel
 * posts and a blank sign. Local +x is the planter side; local -z faces the
 * street kerb. Each variant keeps this frame so the row still reads as one
 * market, not three unrelated sheds.
 */
function marketStallFrameParts(): Part[] {
  const parts: Part[] = [];
  // Back wall, counter top and slim side cheeks: a stall, not a solid crate.
  parts.push({ key: 'paintedWood', x: 0, z: 0.68, w: 2.0, d: 0.06, h: 1.05, y: 0.02 });
  parts.push({ key: 'timber', x: 0, z: 0.35, w: 2.1, d: 0.55, h: 0.06, y: 0.92 });
  parts.push({ key: 'paintedWood', x: -0.97, z: 0.35, w: 0.06, d: 0.55, h: 0.9, y: 0.02 });
  parts.push({ key: 'paintedWood', x: 0.97, z: 0.35, w: 0.06, d: 0.55, h: 0.9, y: 0.02 });
  // Four slim posts carry the awning; no bulk under the canopy.
  for (const px of [-1.0, 1.0]) {
    for (const pz of [-0.7, 0.7]) {
      parts.push({ key: 'metal', x: px, z: pz, w: 0.05, d: 0.05, h: 2.33, y: 0.02 });
    }
  }
  return parts;
}

/** The original flat market awning, kept for the greengrocer. */
function flatAwningParts(): Part[] {
  return [
    { key: 'cloth', x: 0, z: 0, w: 2.2, d: 1.6, h: 0.08, y: 2.32 },
    { key: 'cloth', x: 0, z: -0.78, w: 2.2, d: 0.04, h: 0.3, y: 2.06 },
    { key: 'sign', x: 0, z: -0.66, w: 1.0, d: 0.03, h: 0.3, y: 1.92 },
  ];
}

/**
 * Flower-stall awning: a low cloth canopy with a raised centre and a row of
 * short scallops. The silhouette stays under the common post line but reads
 * softer than the flat greengrocer canopy.
 */
function scallopedAwningParts(): Part[] {
  const parts: Part[] = [
    { key: 'cloth', x: 0, z: 0, w: 2.2, d: 1.6, h: 0.06, y: 2.3 },
    { key: 'cloth', x: 0, z: 0, w: 1.3, d: 1.0, h: 0.06, y: 2.36 },
  ];
  for (let index = 0; index < 5; index++) {
    parts.push({
      key: 'cloth',
      x: -0.88 + index * 0.44,
      z: -0.78,
      w: 0.4,
      d: 0.04,
      h: 0.18,
      y: 2.13,
    });
  }
  // A small flower box on the awning edge makes the use readable from afar.
  parts.push({ key: 'paintedWood', x: -0.72, z: -0.72, w: 0.38, d: 0.14, h: 0.12, y: 1.78 });
  parts.push({ key: 'canopyDeep', x: -0.72, z: -0.72, w: 0.32, d: 0.12, h: 0.1, y: 1.9 });
  parts.push({ key: 'flowerWhite', x: -0.8, z: -0.76, w: 0.1, d: 0.08, h: 0.07, y: 2.0 });
  parts.push({ key: 'flowerWhite', x: -0.62, z: -0.76, w: 0.1, d: 0.08, h: 0.07, y: 2.0 });
  parts.push({ key: 'sign', x: 0.18, z: -0.66, w: 0.8, d: 0.03, h: 0.3, y: 1.92 });
  return parts;
}

/**
 * Bakery awning: the same cloth plane with a raised ridge and timber cap. It is
 * the tallest variant but stays inside the 2.60 m budget, so the row gains one
 * stronger foreground silhouette rather than a uniform height increase.
 */
function pitchedAwningParts(): Part[] {
  return [
    { key: 'cloth', x: 0, z: 0, w: 2.2, d: 1.6, h: 0.06, y: 2.32 },
    { key: 'cloth', x: 0, z: 0, w: 1.8, d: 0.8, h: 0.1, y: 2.38 },
    { key: 'timber', x: 0, z: 0, w: 1.9, d: 0.08, h: 0.06, y: 2.48 },
    { key: 'cloth', x: 0, z: -0.78, w: 2.2, d: 0.04, h: 0.24, y: 2.08 },
    { key: 'sign', x: 0, z: -0.66, w: 1.0, d: 0.03, h: 0.3, y: 1.92 },
  ];
}

/** A tiered flower table: stone pails, clipped green and white flower tips. */
function flowerTableParts(x: number, z: number): Part[] {
  const leg = 0.04;
  const parts: Part[] = [
    { key: 'timber', x, z, w: 0.95, d: 0.5, h: 0.06, y: 0.78 },
    { key: 'metal', x: x - 0.4, z: z - 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x + 0.4, z: z - 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x - 0.4, z: z + 0.2, w: leg, d: leg, h: 0.78, y: 0 },
    { key: 'metal', x: x + 0.4, z: z + 0.2, w: leg, d: leg, h: 0.78, y: 0 },
  ];
  for (const dx of [-0.27, 0, 0.27]) {
    parts.push({ key: 'stone', x: x + dx, z: z + (dx === 0 ? -0.08 : 0.08), w: 0.2, d: 0.2, h: 0.18, y: 0.84 });
    parts.push({ key: 'canopyDeep', x: x + dx, z: z + (dx === 0 ? -0.08 : 0.08), w: 0.18, d: 0.18, h: 0.12, y: 1.02 });
    parts.push({ key: 'flowerWhite', x: x + dx, z: z + (dx === 0 ? -0.08 : 0.08), w: 0.12, d: 0.12, h: 0.07, y: 1.14 });
  }
  return parts;
}

/** A shallow bakery tray with three warm loaves; no green produce. */
function bakeryTrayParts(x: number, z: number): Part[] {
  return [
    { key: 'timber', x, z, w: 0.9, d: 0.42, h: 0.04, y: 0.96 },
    { key: 'paintedWood', x: x - 0.26, z, w: 0.3, d: 0.24, h: 0.12, y: 1.0 },
    { key: 'paintedWood', x: x + 0.02, z: z + 0.05, w: 0.24, d: 0.2, h: 0.1, y: 1.0 },
    { key: 'timber', x: x + 0.3, z, w: 0.22, d: 0.2, h: 0.09, y: 1.0 },
  ];
}

/** A low bread rack behind the counter, with two shelves of trays. */
function bakeryRackParts(): Part[] {
  const parts: Part[] = [
    { key: 'timber', x: -0.76, z: 0.55, w: 0.06, d: 0.06, h: 1.66, y: 0.02 },
    { key: 'timber', x: 0.76, z: 0.55, w: 0.06, d: 0.06, h: 1.66, y: 0.02 },
    { key: 'timber', x: 0, z: 0.55, w: 1.58, d: 0.05, h: 0.05, y: 1.25 },
    { key: 'timber', x: 0, z: 0.55, w: 1.58, d: 0.05, h: 0.05, y: 1.55 },
  ];
  for (const y of [1.28, 1.58]) {
    parts.push({ key: 'timber', x: 0, z: 0.54, w: 1.2, d: 0.3, h: 0.03, y });
    for (const x of [-0.38, 0, 0.38]) {
      parts.push({ key: 'paintedWood', x, z: 0.54, w: 0.22, d: 0.18, h: 0.08, y: y + 0.03 });
    }
  }
  return parts;
}

/** Greengrocer: the original crate-and-soil produce display. */
function produceStallParts(): Part[] {
  return [
    ...marketStallFrameParts(),
    ...flatAwningParts(),
    ...produceTableParts(-0.5, -0.42),
    ...produceTableParts(0.5, -0.42),
    ...planterParts(1.55, 0.1, 0.7),
  ];
}

/** Flower stall: buckets, white blossom tips and a soft scalloped awning. */
function flowerStallParts(): Part[] {
  return [
    ...marketStallFrameParts(),
    ...scallopedAwningParts(),
    ...flowerTableParts(-0.52, -0.38),
    ...flowerTableParts(0.52, -0.38),
    ...planterParts(1.55, 0.1, 0.7),
  ];
}

/** Bakery: a ridge awning over a bread rack and warm trays. */
function bakeryStallParts(): Part[] {
  return [
    ...marketStallFrameParts(),
    ...pitchedAwningParts(),
    ...bakeryRackParts(),
    ...bakeryTrayParts(-0.45, -0.38),
    ...bakeryTrayParts(0.45, -0.38),
    ...planterParts(1.55, 0.1, 0.6),
  ];
}

/** Two benches facing the street, flanked by two planters: a short bench row. */
function marketBenchRowParts(): Part[] {
  return [
    ...benchParts(-1.15, 0),
    ...benchParts(1.15, 0),
    ...planterParts(-2.5, 0.1, 0.7),
    ...planterParts(2.5, 0.1, 0.7),
  ];
}

/** Plaza edge and planting-bed metrics, in metres. */
const PLAZA_EDGE_Z = 14.55;
const PLAZA_EDGE_PLINTH_DEPTH = 0.4;
/** The fountain axis through the south edge: a 2.6 m clear opening. */
const PLAZA_EDGE_GAP = { x0: 8.5, x1: 11.1 } as const;
/** Composed-plan gap, shifted with the inland pocket focus. */
const INNER_PLAZA_EDGE_GAP = { x0: 9.7, x1: 12.3 } as const;
const HEDGE_TOPS = [0.52, 0.46, 0.56, 0.48, 0.54] as const;

/**
 * One low planted balustrade run: stone plinth and posts, a soil strip, a
 * clipped hedge broken into modules, and sparse white flower tips. Local x
 * spans the run; local z is the depth axis. No part exceeds 0.9 m.
 */
function hedgeRunParts(length: number): Part[] {
  const parts: Part[] = [
    { key: 'stone', x: 0, z: 0, w: length, d: PLAZA_EDGE_PLINTH_DEPTH, h: 0.18, y: 0 },
    { key: 'soil', x: 0, z: 0, w: Math.max(0.3, length - 0.12), d: 0.32, h: 0.04, y: 0.18 },
  ];
  // Module count is derived from the run length, never from randomness.
  const modules = Math.max(1, Math.round(length / 1.9));
  const pitch = length / modules;
  for (let index = 0; index < modules; index++) {
    const localX = -length / 2 + pitch * (index + 0.5);
    const top = HEDGE_TOPS[index % HEDGE_TOPS.length]!;
    parts.push({
      key: 'canopyDeep',
      x: localX,
      z: 0,
      w: Math.max(0.4, pitch - 0.24),
      d: 0.34,
      h: top,
      y: 0.21,
    });
    if (index % 2 === 0) {
      parts.push({ key: 'flowerWhite', x: localX, z: 0, w: 0.2, d: 0.2, h: 0.08, y: 0.21 + top });
    }
  }
  const posts = Math.max(2, Math.round(length / 3.3) + 1);
  // Inset the end posts by half their width so the run footprint stays exact.
  const postSpan = Math.max(0, length - 0.22);
  const postPitch = posts > 1 ? postSpan / (posts - 1) : 0;
  for (let index = 0; index < posts; index++) {
    parts.push({
      key: 'stone',
      x: -postSpan / 2 + postPitch * index,
      z: 0,
      w: 0.22,
      d: 0.34,
      h: 0.68,
      y: 0.18,
    });
  }
  return parts;
}

/** A low rectangular planting bed: stone kerb, soil, planting, flower tips. */
function plantingBedParts(w: number, d: number): Part[] {
  const rim = 0.12;
  return [
    { key: 'stone', x: 0, z: -(d / 2 - rim / 2), w, d: rim, h: 0.3, y: 0 },
    { key: 'stone', x: 0, z: d / 2 - rim / 2, w, d: rim, h: 0.3, y: 0 },
    { key: 'stone', x: -(w / 2 - rim / 2), z: 0, w: rim, d: d - rim * 2, h: 0.3, y: 0 },
    { key: 'stone', x: w / 2 - rim / 2, z: 0, w: rim, d: d - rim * 2, h: 0.3, y: 0 },
    { key: 'soil', x: 0, z: 0, w: w - rim * 2, d: d - rim * 2, h: 0.05, y: 0.25 },
    { key: 'canopyDeep', x: 0, z: 0, w: w - 0.36, d: d - 0.36, h: 0.32, y: 0.3 },
    { key: 'flowerWhite', x: -w / 4, z: d / 5, w: 0.16, d: 0.16, h: 0.1, y: 0.62 },
    { key: 'flowerWhite', x: w / 6, z: -d / 5, w: 0.14, d: 0.14, h: 0.09, y: 0.63 },
    { key: 'flowerWhite', x: w / 4, z: d / 6, w: 0.13, d: 0.13, h: 0.08, y: 0.64 },
  ];
}

/**
 * A standing silhouette: one leg block, one torso block, one head block, plus
 * an optional coat flare and one optional carried arm or bag. Proportions sum
 * to the declared stature, so the published height is the real box height.
 */
function standingFigureParts(
  stature: number,
  torsoKey: 'cloth' | 'paintedWood',
  coat: boolean,
  carry: 'arm' | 'bag' | null,
): Part[] {
  const legH = stature * 0.45;
  const torsoH = stature * 0.42;
  const headH = stature - legH - torsoH;
  const parts: Part[] = [
    { key: 'timber', x: 0, z: 0, w: 0.26, d: 0.22, h: legH, y: 0 },
    { key: torsoKey, x: 0, z: 0, w: 0.42, d: 0.28, h: torsoH, y: legH },
    { key: 'stone', x: 0, z: 0, w: 0.18, d: 0.18, h: headH, y: legH + torsoH },
  ];
  if (coat) {
    parts.push({ key: torsoKey, x: 0, z: 0, w: 0.5, d: 0.34, h: torsoH * 0.6, y: legH });
  }
  if (carry === 'arm') {
    parts.push({ key: torsoKey, x: 0.26, z: 0, w: 0.1, d: 0.2, h: torsoH * 0.8, y: legH + torsoH * 0.1 });
  } else if (carry === 'bag') {
    parts.push({ key: 'timber', x: 0.3, z: 0.06, w: 0.18, d: 0.16, h: 0.28, y: legH * 0.55 });
  }
  return parts;
}

/**
 * A seated silhouette. The chair supplies the seat height, so the figure's own
 * leg block stops at the seat, the torso sits above it and the head tops out
 * near 1.25 m. The published `height` remains the standing stature.
 */
function seatedFigureParts(torsoKey: 'cloth' | 'paintedWood'): Part[] {
  const legH = 0.46;
  const torsoH = 0.58;
  const headH = 0.21;
  return [
    { key: 'timber', x: 0, z: 0, w: 0.28, d: 0.36, h: legH, y: 0 },
    { key: torsoKey, x: 0, z: 0, w: 0.44, d: 0.28, h: torsoH, y: legH },
    { key: 'stone', x: 0, z: 0, w: 0.18, d: 0.18, h: headH, y: legH + torsoH },
    { key: torsoKey, x: 0, z: 0, w: 0.5, d: 0.34, h: 0.26, y: legH - 0.08 },
  ];
}

interface FigureSource {
  id: string;
  reason: DressingReason;
  x: number;
  z: number;
  yaw: number;
  /** Standing stature in metres; seated parts are shorter but record this. */
  height: number;
  pose: FigurePose;
  host?: string;
  parts: readonly Part[];
}

/**
 * Static figure table. Every entry is a user of a real place: café table and
 * awning, market counter and produce frontage, promenade bench and planter,
 * fountain-pocket bench and rim, and the primary-street sidewalk mid-block.
 * Heights span 1.62..1.82 m, and quarter-turn yaws keep every box axis-aligned.
 */
const FIGURE_TABLE: readonly FigureSource[] = [
  {
    id: 'figure-cafe-seated',
    reason: 'cafe-terrace',
    x: 2.0,
    z: 2.08,
    yaw: 0,
    height: 1.66,
    pose: 'seated',
    host: 'dressing-cafe-terrace',
    parts: seatedFigureParts('cloth'),
  },
  {
    id: 'figure-cafe-awning',
    reason: 'cafe-terrace',
    x: 3.15,
    z: 1.9,
    yaw: 270,
    height: 1.74,
    pose: 'standing',
    host: 'dressing-cafe-terrace',
    parts: standingFigureParts(1.74, 'paintedWood', false, 'arm'),
  },
  {
    id: 'figure-market-vendor',
    reason: 'market-promenade',
    x: -21.5,
    z: 9.75,
    yaw: 180,
    height: 1.7,
    pose: 'standing',
    host: 'dressing-market-stall-mid',
    parts: standingFigureParts(1.7, 'cloth', true, null),
  },
  {
    id: 'figure-market-west',
    reason: 'market-promenade',
    x: -25.0,
    z: 8.55,
    yaw: 0,
    height: 1.64,
    pose: 'standing',
    host: 'dressing-market-stall-west',
    parts: standingFigureParts(1.64, 'paintedWood', false, 'bag'),
  },
  {
    id: 'figure-market-east',
    reason: 'market-promenade',
    x: -10.0,
    z: 8.55,
    yaw: 0,
    height: 1.76,
    pose: 'standing',
    host: 'dressing-market-stall-east',
    parts: standingFigureParts(1.76, 'cloth', false, 'bag'),
  },
  {
    id: 'figure-promenade-seated',
    reason: 'canal-promenade',
    x: 17.3,
    z: -4.5,
    yaw: 90,
    height: 1.68,
    pose: 'seated',
    host: 'dressing-canal-promenade',
    parts: seatedFigureParts('cloth'),
  },
  {
    id: 'figure-promenade-stand',
    reason: 'canal-promenade',
    x: 16.9,
    z: -2.4,
    yaw: 90,
    height: 1.72,
    pose: 'standing',
    host: 'dressing-canal-promenade',
    parts: standingFigureParts(1.72, 'paintedWood', true, null),
  },
  {
    id: 'figure-fountain-seated',
    reason: 'fountain-pocket',
    x: 7.8,
    z: 7.3,
    yaw: 0,
    height: 1.62,
    pose: 'seated',
    host: 'dressing-fountain-pocket',
    parts: seatedFigureParts('paintedWood'),
  },
  {
    id: 'figure-fountain-stand',
    reason: 'fountain-pocket',
    x: 9.7,
    z: 6.6,
    yaw: 180,
    height: 1.78,
    pose: 'standing',
    host: 'dressing-fountain-pocket',
    parts: standingFigureParts(1.78, 'cloth', false, 'arm'),
  },
  {
    id: 'figure-street-west',
    reason: 'street-sidewalk',
    x: -17.5,
    z: 2.15,
    yaw: 90,
    height: 1.8,
    pose: 'standing',
    parts: standingFigureParts(1.8, 'cloth', true, 'bag'),
  },
  {
    id: 'figure-street-east',
    reason: 'street-sidewalk',
    x: -12.5,
    z: 1.95,
    yaw: 270,
    height: 1.7,
    pose: 'standing',
    parts: standingFigureParts(1.7, 'paintedWood', false, null),
  },
];

/** Composed-plan figure deltas: market and fountain figures follow the room. */
const INNER_FIGURE_TABLE: readonly FigureSource[] = FIGURE_TABLE.map((figure) => {
  switch (figure.id) {
    case 'figure-market-vendor':
      return { ...figure, x: -0.2, z: 11.8 };
    case 'figure-market-west':
      return { ...figure, x: -4.8, z: 11.8 };
    case 'figure-market-east':
      return { ...figure, x: 4.4, z: 11.8 };
    case 'figure-fountain-seated':
      return { ...figure, x: 13.4, z: 12.5, yaw: 180 };
    case 'figure-fountain-stand':
      return { ...figure, x: 7.6, z: 12.9, yaw: 0 };
    default:
      return { ...figure };
  }
});

interface ClusterSource {
  id: string;
  reason: DressingReason;
  x: number;
  z: number;
  yaw: number;
  parts: readonly Part[];
  /** Market-stall function/silhouette metadata; absent on other clusters. */
  function?: MarketStallFunction;
  awning?: MarketAwningForm;
}

/**
 * Two hedge runs split by the fountain approach. The east run stops at x 14,
 * leaving the 1.65 m plaza-to-promenade opening that carries both canal walks.
 * Each run is shortened around any tall canopy base inside the hedge band, so
 * the canopy set is never moved or clipped.
 */
const HEDGE_TREE_CLEARANCE = 0.5;

/** Build hedge-run segments around any tall canopy base inside the band. */
function plazaHedgeRuns(
  gap: { readonly x0: number; readonly x1: number },
  canopies: readonly CanopyPlacement[],
): { id: string; x0: number; x1: number }[] {
  return [
    { id: 'dressing-plaza-hedge-west', x0: -32.0, x1: gap.x0 },
    { id: 'dressing-plaza-hedge-east', x0: gap.x1, x1: 14.0 },
  ].flatMap((run) => {
    const cuts = canopies
      .filter(
        (canopy) =>
          canopy.kind !== 'shrub' && canopy.z >= 14.2 && canopy.z <= 14.8 && canopy.x > run.x0 && canopy.x < run.x1,
      )
      .map((canopy) => canopy.x)
      .sort((a, b) => a - b);
    const segments: { id: string; x0: number; x1: number }[] = [];
    let cursor = run.x0;
    for (let index = 0; index < cuts.length; index++) {
      const gap0 = Math.max(cursor, cuts[index]! - HEDGE_TREE_CLEARANCE);
      const gap1 = Math.min(run.x1, cuts[index]! + HEDGE_TREE_CLEARANCE);
      if (gap0 - cursor > EPS) {
        segments.push({ id: `${run.id}-${index}`, x0: cursor, x1: gap0 });
      }
      cursor = gap1;
    }
    if (run.x1 - cursor > EPS) {
      segments.push({ id: `${run.id}-${cuts.length}`, x0: cursor, x1: run.x1 });
    }
    return segments;
  });
}

const PLAZA_HEDGE_RUNS = plazaHedgeRuns(PLAZA_EDGE_GAP, CANOPY_TABLE);
const INNER_PLAZA_HEDGE_RUNS = plazaHedgeRuns(INNER_PLAZA_EDGE_GAP, INNER_CANOPY_TABLE);

/**
 * Three low beds in the east plaza. Their 1.6 m gaps are explicit: the market
 * bed clears the last stall, the axis bed stays west of the fountain corridor,
 * and the south bed leaves 1.65 m to the hedge.
 */
const PLAZA_BED_TABLE = [
  { id: 'dressing-plaza-bed-market', x: 4.55, z: 9.3, w: 1.7, d: 1.2 },
  { id: 'dressing-plaza-bed-axis', x: 7.7, z: 9.8, w: 1.4, d: 1.2 },
  { id: 'dressing-plaza-bed-south', x: 4.55, z: 12.1, w: 1.7, d: 1.2 },
] as const;

/** The rendered baseline's south edge: hedge runs plus three low beds. */
const PLAZA_EDGE_CLUSTERS: readonly ClusterSource[] = [
  ...PLAZA_HEDGE_RUNS.map((run) => ({
    id: run.id,
    reason: 'plaza-edge' as const,
    x: (run.x0 + run.x1) / 2,
    z: PLAZA_EDGE_Z,
    yaw: 0,
    parts: hedgeRunParts(run.x1 - run.x0),
  })),
  ...PLAZA_BED_TABLE.map((bed) => ({
    id: bed.id,
    reason: 'plaza-bed' as const,
    x: bed.x,
    z: bed.z,
    yaw: 0,
    parts: plantingBedParts(bed.w, bed.d),
  })),
];

/**
 * The composed south edge hedge only. The former square planting beds between
 * the old street fountain and the market row are gone: the market/pocket room
 * now owns that band and needs a clear walking line, not isolated islands.
 */
const INNER_PLAZA_EDGE_CLUSTERS: readonly ClusterSource[] = INNER_PLAZA_HEDGE_RUNS.map((run) => ({
  id: run.id,
  reason: 'plaza-edge' as const,
  x: (run.x0 + run.x1) / 2,
  z: PLAZA_EDGE_Z,
  yaw: 0,
  parts: hedgeRunParts(run.x1 - run.x0),
}));

/**
 * Baseline clusters, each attached to a real place. Kept for non-composed
 * comparison plans; the composed table below carries the inner-district
 * market and pocket layout.
 *
 * - the café's east frontage gets a slim table, two slim chairs, a blank board,
 *   two planters and a crate stack, leaving the entrance approach on the west
 *   side open; the composed plan adds a low planted edge along the reserved
 *   terrace's lane side;
 * - the corner-pocket fountain gets a bench row facing the water and planters
 *   on the room's south edge;
 * - the promenade gets a bench facing the canal and a planter beside the
 *   existing promenade lamp;
 * - the south garden gets a picnic table, a bench and two planters;
 * - the primary street's south edge gets four market kiosks and a bench row,
 *   set back 1.6 m from the kerb so both sides of the street read as frontage;
 * - the plaza's south edge gets two low planted hedge runs, split at the
 *   fountain approach and stopping short of both canal walks, plus three low
 *   beds that break the open paving into a room.
 *
 * No cluster touches a building, site, crossing, water or the tower approach.
 */
const CLUSTER_TABLE: readonly ClusterSource[] = [
  {
    id: 'dressing-cafe-terrace',
    reason: 'cafe-terrace',
    x: 2.75,
    z: 2.7,
    yaw: 0,
    parts: [
      ...cafeSetParts(-0.75, 0),
      ...chalkboardParts(0.45, 0.1),
      ...planterParts(-1.3, -0.55, 0.9),
      ...planterParts(-1.35, 0.55, 0.75),
      ...cafeCrateParts(1.0, -0.3),
    ],
  },
  {
    id: 'dressing-fountain-pocket',
    reason: 'fountain-pocket',
    x: 9.7,
    z: 7.3,
    // Benches face north, toward the fountain.
    yaw: 180,
    parts: [
      ...benchParts(-1.9, 0),
      ...benchParts(1.9, 0),
      ...planterParts(-2.8, 0.9, 0.9),
      ...planterParts(2.8, 0.9, 0.9),
    ],
  },
  {
    id: 'dressing-canal-promenade',
    reason: 'canal-promenade',
    x: 17.3,
    z: -4.5,
    // The bench back sits west, so the seat faces the canal.
    yaw: 90,
    parts: [...benchParts(0, 0), ...planterParts(-1.2, -0.6, 0.9)],
  },
  {
    id: 'dressing-south-garden',
    reason: 'south-garden',
    x: -28.6,
    z: 11.9,
    yaw: 0,
    parts: [
      ...picnicTableParts(0, 0),
      ...benchParts(1.55, 0.3),
      ...planterParts(-1.05, -1.0, 0.9),
      ...planterParts(1.7, -1.05, 0.9),
    ],
  },
  {
    id: 'dressing-market-stall-west',
    reason: 'market-promenade',
    x: -26.8,
    // The awning/valance edge lands at z0 8.40: 1.60 m clear of the kerb.
    z: 9.2,
    yaw: 0,
    // The non-composed comparison route keeps the checkpoint's single stall
    // silhouette; only the flagged composition opts into function variation.
    function: 'produce',
    awning: 'flat',
    parts: produceStallParts(),
  },
  {
    id: 'dressing-market-stall-mid',
    reason: 'market-promenade',
    x: -21.5,
    z: 9.2,
    yaw: 0,
    function: 'produce',
    awning: 'flat',
    parts: produceStallParts(),
  },
  {
    id: 'dressing-market-stall-east',
    reason: 'market-promenade',
    x: -11.8,
    z: 9.2,
    yaw: 0,
    function: 'produce',
    awning: 'flat',
    parts: produceStallParts(),
  },
  {
    id: 'dressing-market-stall-pocket',
    reason: 'market-promenade',
    x: 0.2,
    z: 9.2,
    yaw: 0,
    function: 'produce',
    awning: 'flat',
    parts: produceStallParts(),
  },
  {
    id: 'dressing-market-bench-row',
    reason: 'market-promenade',
    x: -5.5,
    z: 8.85,
    yaw: 0,
    parts: marketBenchRowParts(),
  },
  ...PLAZA_EDGE_CLUSTERS,
];

/**
 * Composed-plan clusters. Same vocabulary and budget, repositioned into one
 * near-side market row and the inland pocket room.
 */
const INNER_CLUSTER_TABLE: readonly ClusterSource[] = [
  {
    id: 'dressing-cafe-terrace',
    reason: 'cafe-terrace',
    x: 2.75,
    z: 2.7,
    yaw: 0,
    parts: [
      ...cafeSetParts(-0.75, 0),
      ...chalkboardParts(0.45, 0.1),
      ...planterParts(-1.3, -0.55, 0.9),
      ...planterParts(-1.35, 0.55, 0.75),
      ...cafeCrateParts(1.0, -0.3),
    ],
  },
  {
    // A low planted edge in the 0.7 m sliver between the reserved terrace and
    // the side lane. It stands outside the café site (x > 3.50) and outside the
    // 1.6 m frontage band, so a grown café never intersects it and the frontage
    // walk stays clear. It turns the bare strip beside the café into a room.
    id: 'dressing-cafe-terrace-edge',
    reason: 'cafe-terrace',
    x: 3.72,
    z: -2.15,
    // Local +x runs north: the run closes the terrace's lane side.
    yaw: 90,
    parts: hedgeRunParts(4.5),
  },
  {
    id: 'dressing-fountain-pocket',
    reason: 'fountain-pocket',
    // A compact bench pair on the room's south edge, facing the fountain.
    x: 11,
    z: 12.5,
    yaw: 180,
    parts: [
      ...benchParts(-1.2, 0),
      ...benchParts(1.2, 0),
      ...planterParts(-2.6, 0, 0.45),
      ...planterParts(2.6, 0, 0.45),
    ],
  },
  {
    id: 'dressing-canal-promenade',
    reason: 'canal-promenade',
    x: 17.3,
    z: -4.5,
    // The bench back sits west, so the seat faces the canal.
    yaw: 90,
    parts: [...benchParts(0, 0), ...planterParts(-1.2, -0.6, 0.9)],
  },
  {
    id: 'dressing-south-garden',
    reason: 'south-garden',
    x: -28.6,
    z: 11.9,
    yaw: 0,
    parts: [
      ...picnicTableParts(0, 0),
      ...benchParts(1.55, 0.3),
      ...planterParts(-1.05, -1.0, 0.9),
      ...planterParts(1.7, -1.05, 0.9),
    ],
  },
  {
    id: 'dressing-market-stall-west',
    reason: 'market-promenade',
    // The stall front (z0 -0.8) lands 1.6 m behind the south footway edge.
    x: -4.8,
    z: 11.2,
    yaw: 0,
    // Greengrocer: the original crate/soil display and flat awning.
    function: 'produce',
    awning: 'flat',
    parts: produceStallParts(),
  },
  {
    id: 'dressing-market-stall-mid',
    reason: 'market-promenade',
    x: -0.2,
    z: 11.2,
    yaw: 0,
    // Bakery: one raised ridge gives the middle of the row a stronger
    // foreground silhouette without lifting the whole row.
    function: 'bakery',
    awning: 'pitched',
    parts: bakeryStallParts(),
  },
  {
    id: 'dressing-market-stall-east',
    reason: 'market-promenade',
    x: 4.4,
    z: 11.2,
    yaw: 0,
    // Flower stall: tiered buckets and a scalloped awning beside the pocket
    // room, still 1.6 m behind the footway.
    function: 'flowers',
    awning: 'scalloped',
    parts: flowerStallParts(),
  },
  {
    id: 'dressing-market-bench-row',
    reason: 'market-promenade',
    x: -10.4,
    z: 11.2,
    yaw: 0,
    parts: marketBenchRowParts(),
  },
  ...INNER_PLAZA_EDGE_CLUSTERS,
];

/** Plan-view footprint of a cluster or figure source, independent of the mesh builder. */
function clusterFootprint(source: Pick<ClusterSource, 'x' | 'z' | 'yaw' | 'parts'>): Rect {
  const rad = (source.yaw * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let x0 = Number.POSITIVE_INFINITY;
  let z0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let z1 = Number.NEGATIVE_INFINITY;
  for (const part of source.parts) {
    const cx = source.x + part.x * cos + part.z * sin;
    const cz = source.z - part.x * sin + part.z * cos;
    const hx = (Math.abs(part.w * cos) + Math.abs(part.d * sin)) / 2;
    const hz = (Math.abs(part.w * sin) + Math.abs(part.d * cos)) / 2;
    x0 = Math.min(x0, cx - hx);
    z0 = Math.min(z0, cz - hz);
    x1 = Math.max(x1, cx + hx);
    z1 = Math.max(z1, cz + hz);
  }
  return { x0, z0, x1, z1 };
}

/** Plan-derived guard: a cluster may not overlap water, sites, fabric or route. */
function clusterClear(plan: PlacePlan, rect: Rect): boolean {
  if (!insideRect(plan.bounds, rect.x0, rect.z0) || !insideRect(plan.bounds, rect.x1, rect.z1)) return false;
  for (const segment of canalSegments(plan)) {
    if (segmentRectGap(segment, rect) <= segment.half + plan.canal.bankWidth) return false;
  }
  for (const crossing of plan.ground.crossings) {
    if (rectsOverlap(rect, crossing)) return false;
  }
  for (const site of plan.sites) {
    if (rectsOverlap(rect, site)) return false;
  }
  for (const spec of [...plan.buildings, ...plan.background]) {
    if (rectsOverlap(rect, buildingRect(spec))) return false;
  }
  const approach = approachRect(plan);
  if (approach && rectsOverlap(rect, approach)) return false;
  return true;
}

/** A small extra margin on top of the canal bank, so a figure never toes it. */
const FIGURE_MARGIN = 0.3;

/** The 1.6 m clear strip outward from every frontage face the planner keeps. */
function frontageLanes(plan: PlacePlan): Rect[] {
  const clearance = DRESSING_BUDGETS.circulation;
  const lanes: Rect[] = [];
  for (const spec of [...plan.buildings, ...plan.background]) {
    const rect = buildingRect(spec);
    switch (spec.facing) {
      case 0:
        lanes.push({ x0: rect.x0, x1: rect.x1, z0: rect.z0 - clearance, z1: rect.z0 });
        break;
      case 1:
        lanes.push({ x0: rect.x1, x1: rect.x1 + clearance, z0: rect.z0, z1: rect.z1 });
        break;
      case 3:
        lanes.push({ x0: rect.x0 - clearance, x1: rect.x0, z0: rect.z0, z1: rect.z1 });
        break;
      case 2:
      default:
        lanes.push({ x0: rect.x0, x1: rect.x1, z0: rect.z1, z1: rect.z1 + clearance });
        break;
    }
  }
  return lanes;
}

/** Plan-derived guard: a figure is ambience, so it never blocks water, fabric or a route. */
function figureClear(plan: PlacePlan, source: FigureSource, rect: Rect, lanes: readonly Rect[]): boolean {
  if (
    source.height < DRESSING_BUDGETS.figureHeightMin - EPS ||
    source.height > DRESSING_BUDGETS.figureHeightMax + EPS
  ) {
    return false;
  }
  if (!insideRect(plan.bounds, rect.x0, rect.z0) || !insideRect(plan.bounds, rect.x1, rect.z1)) return false;
  for (const segment of canalSegments(plan)) {
    if (segmentRectGap(segment, rect) <= segment.half + plan.canal.bankWidth + FIGURE_MARGIN) return false;
  }
  for (const crossing of plan.ground.crossings) {
    if (rectsOverlap(rect, crossing, FIGURE_MARGIN)) return false;
  }
  for (const site of plan.sites) {
    if (rectsOverlap(rect, site, FIGURE_MARGIN)) return false;
  }
  for (const spec of [...plan.buildings, ...plan.background]) {
    if (rectsOverlap(rect, buildingRect(spec), FIGURE_MARGIN)) return false;
  }
  const approach = approachRect(plan);
  if (approach && rectsOverlap(rect, approach, DRESSING_BUDGETS.approachPad)) return false;
  for (const focus of plan.publicSpaces.flatMap((space) => (space.focus ? [space.focus] : []))) {
    if (pointRectDistance(focus.x, focus.z, rect) <= focus.radius + DRESSING_BUDGETS.focusPad + EPS) return false;
  }
  for (const lane of lanes) {
    if (rectsOverlap(rect, lane)) return false;
  }
  return true;
}

interface DressingData {
  clusters: DressingCluster[];
  figures: DressingFigure[];
  meshes: BuiltMesh[];
}

/**
 * Whether the static box figures are drawn. Off: three to five stacked boxes
 * read as blocky mannequins rather than people. The figure table, footprints
 * and clearance data are still published so a better figure can replace them.
 */
export const RENDER_FIGURES = false;

function buildDressing(plan: PlacePlan): DressingData {
  const builder = new MeshBuilder();
  const composed = isInnerDistrictPlan(plan);
  const clusterTable = composed ? INNER_CLUSTER_TABLE : CLUSTER_TABLE;
  const figureTable = composed ? INNER_FIGURE_TABLE : FIGURE_TABLE;
  const clusters: DressingCluster[] = [];
  for (const source of clusterTable.slice(0, DRESSING_BUDGETS.clusterLimit)) {
    const rect = clusterFootprint(source);
    if (!clusterClear(plan, rect)) continue;
    const rad = (source.yaw * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const right: Vec3 = [cos, 0, -sin];
    const forward: Vec3 = [sin, 0, cos];
    const materials: MaterialKey[] = [];
    let height = 0;
    for (const part of source.parts) {
      if (!materials.includes(part.key)) materials.push(part.key);
      const cx = source.x + part.x * cos + part.z * sin;
      const cz = source.z - part.x * sin + part.z * cos;
      const cy = CLUSTER_FLOOR + part.y + part.h / 2;
      builder.orientedBox(part.key, [cx, cy, cz], [part.w, part.h, part.d], right, [0, 1, 0], forward);
      height = Math.max(height, part.y + part.h);
    }
    clusters.push({
      id: source.id,
      reason: source.reason,
      x: source.x,
      z: source.z,
      x0: rect.x0,
      z0: rect.z0,
      x1: rect.x1,
      z1: rect.z1,
      height,
      materials,
      ...(source.function === undefined ? {} : { function: source.function }),
      ...(source.awning === undefined ? {} : { awning: source.awning }),
    });
  }

  const figures: DressingFigure[] = [];
  const lanes = frontageLanes(plan);
  for (const source of figureTable.slice(0, DRESSING_BUDGETS.figureLimit)) {
    const rect = clusterFootprint(source);
    if (!figureClear(plan, source, rect, lanes)) continue;
    // A figure may touch the furniture it is using, but keeps 0.7 m from every
    // other bench, planter or stall.
    const crowdsFurniture = clusters.some(
      (cluster) =>
        cluster.id !== source.host && rectGap(rect, cluster) < DRESSING_BUDGETS.figureFurnitureClearance - EPS,
    );
    if (crowdsFurniture) continue;
    const tooClose = figures.some(
      (other) => Math.hypot(source.x - other.x, source.z - other.z) < DRESSING_BUDGETS.figureSpacing - EPS,
    );
    if (tooClose) continue;

    const rad = (source.yaw * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const right: Vec3 = [cos, 0, -sin];
    const forward: Vec3 = [sin, 0, cos];
    const materials: MaterialKey[] = [];
    let silhouetteHeight = 0;
    for (const part of source.parts) {
      if (!materials.includes(part.key)) materials.push(part.key);
      silhouetteHeight = Math.max(silhouetteHeight, part.y + part.h);
      const cx = source.x + part.x * cos + part.z * sin;
      const cz = source.z - part.x * sin + part.z * cos;
      const cy = CLUSTER_FLOOR + part.y + part.h / 2;
      if (RENDER_FIGURES) {
        builder.orientedBox(part.key, [cx, cy, cz], [part.w, part.h, part.d], right, [0, 1, 0], forward);
      }
    }
    figures.push({
      id: source.id,
      reason: source.reason,
      x: source.x,
      z: source.z,
      yaw: source.yaw,
      height: source.height,
      pose: source.pose,
      x0: rect.x0,
      z0: rect.z0,
      x1: rect.x1,
      z1: rect.z1,
      boxCount: source.parts.length,
      silhouetteHeight,
      materials,
      ...(source.host === undefined ? {} : { host: source.host }),
    });
  }

  return { clusters, figures, meshes: bakeMeshes(builder, { x: 0, z: 0, yaw: 0 }) };
}

/** Public-life clusters with their footprints, for the scene and its tests. */
export function dressingClusters(plan: PlacePlan): DressingCluster[] {
  return buildDressing(plan).clusters;
}

/** Static human silhouettes with their footprints and material keys. */
export function dressingFigures(plan: PlacePlan): DressingFigure[] {
  return buildDressing(plan).figures;
}

/**
 * Cluster geometry, grouped per shared C2 material key. The scene can merge
 * these with its existing material entities; no new material is introduced.
 */
export function buildDressingMeshes(plan: PlacePlan): BuiltMesh[] {
  return buildDressing(plan).meshes;
}
