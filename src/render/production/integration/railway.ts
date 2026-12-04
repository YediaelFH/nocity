/**
 * Elevated north railway for the integrated flagged district.
 *
 * Built from the pinned `PlaceRailwayPlan`: a supported deck whose top is at
 * `deckY` with a pale stone plate over a darker girder band and open air
 * beneath it, weighted running rails, stone piers on the nominal cadence that
 * bear the deck underside and reach the ground, and one static three-carriage
 * train centred at `trainAt` with continuous lit-window bands on both long
 * sides and a lit end window plus door panel at each carriage end.
 *
 * Catenary masts stand on the parapet line at every bearing station, carry a
 * cross-arm over the deck and a contact wire along each span, and a lit quad on
 * every pier cap gives the viaduct a dusk rhythm. Their mast top (`deckY + 2.4`)
 * is the tallest solid here and bounds the raised protection volume.
 *
 * Geometry is emitted in world space at **plate y 0**: the scene applies the
 * plate lift once, exactly like the other integration meshes. Every vertex
 * stays inside the plan corridor (the path span ± half width), so the raised
 * rail never widens the district footprint.
 *
 * Protection splits the rendered solids: one raised volume for the deck/train
 * whose bottom is the deck underside (never a ground-to-roof block over the
 * pedestrian gap) and one ground-standing volume per pier or abutment.
 *
 * Continuation. A plan may ask for the rendered deck to continue past either
 * path end (`approaches`), so an elevated line leaves the frame instead of
 * stopping as a short platform. The extension reuses the same long deck span,
 * carries piers on the same cadence where the ground is clear, and ends in a
 * grounded stone abutment. Plans without `approaches` render exactly as before.
 *
 * Pure `BuiltMesh[]` / `ProtectedVolume[]`: no PlayCanvas, no randomness, no
 * clock.
 */
import type { ProtectedVolume } from '../../cameraClearance';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import type { BuiltMesh, MaterialKey, PlacePlan, PlaceRailwayPlan } from '../contract';

/**
 * Optional rendered continuation past each path end, in metres.
 *
 * This is a local widening of the shared `PlaceRailwayPlan` shape consumed by
 * this builder: the composition adds it to the ambient railway only. It is not
 * part of the persisted plan vocabulary, so all other consumers still see the
 * pinned fields.
 */
export interface RailwayApproaches {
  /** Rendered deck extension west of the first path point. */
  west: number;
  /** Rendered deck extension east of the last path point. */
  east: number;
}

/** The ambient railway plan with the optional rendered-continuation request. */
export type RailwayPlanWithApproaches = PlaceRailwayPlan & {
  approaches?: Partial<RailwayApproaches>;
};

/** A pier emitted on the continuation, outside the pinned path stations. */
export interface RailwayApproachStation {
  side: 'west' | 'east';
  /** Cadence step from the corresponding path end. */
  step: number;
  x: number;
  z: number;
  /** Unit path tangent at the station. */
  tx: number;
  tz: number;
}

/** Deck slab thickness; the deck top is the plan's `deckY`. */
const DECK_THICKNESS = 0.38;
/**
 * Dark girder band occupying the lower part of the deck side. The stone slab
 * above it keeps the riding surface pale while the side reads as structure.
 */
const DECK_GIRDER_HEIGHT = 0.12;
/** Stone plate thickness; the girder takes the rest of `DECK_THICKNESS`. */
const DECK_STONE_HEIGHT = DECK_THICKNESS - DECK_GIRDER_HEIGHT;
/** Small end extension so the end piers sit inside the rendered deck band. */
const DECK_END_EXTENSION = 0.3;

/** Grounded stone abutment that swallows each rendered deck end. */
const ABUTMENT_LENGTH = 0.9;
const ABUTMENT_HALF_DEPTH_EXTRA = 0.55;
/** Rises above the deck top so the end reads as a portal/embankment face. */
const ABUTMENT_RISE = 0.85;
const ABUTMENT_CAP_HEIGHT = 0.12;
const ABUTMENT_CAP_OVERHANG = 0.08;
/** Keeps a continuation pier clear of its abutment. */
const ABUTMENT_PIER_CLEARANCE = 0.85;
/** Extra clearance from pedestrian/street surfaces and the canal corridor. */
const APPROACH_PIER_MARGIN = 0.35;

/** Pier column/half-cap along the path, the 0.25 m clearance figure in the plan. */
const PIER_HALF_WIDTH = 0.25;
/** Pier column half-depth across the deck. */
const PIER_HALF_DEPTH = 0.25;
/** Pier cap half-depth across the deck, still inside the deck band. */
const PIER_CAP_HALF_DEPTH = 0.65;
const PIER_CAP_HEIGHT = 0.2;

/** Half the distance between the two running rails. */
const RAIL_GAUGE = 0.36;
/** Rail head width, the visible running surface. */
const RAIL_WIDTH = 0.09;
/** Rail top stands this far above the deck top. */
const RAIL_HEIGHT = 0.1;
/** Rails sink this far into the deck so their base face is never coplanar. */
const RAIL_SINK = 0.01;
/** Wider sole plate under the head, so a rail reads as track up close. */
const RAIL_BASE_WIDTH = 0.16;
const RAIL_BASE_HEIGHT = 0.04;
/** Head sinks into the sole plate so the two metal boxes never share a face. */
const RAIL_HEAD_SINK = 0.01;

const PARAPET_HEIGHT = 0.38;
const PARAPET_THICKNESS = 0.12;
/** Keeps the parapet inner face clear of the train body and the deck edge lip. */
const PARAPET_INSET = 0.04;
const PARAPET_SINK = 0.02;
/** Thin metal coping along the top of each parapet. */
const PARAPET_CAP_HEIGHT = 0.05;
const PARAPET_CAP_OVERHANG = 0.02;

/** Catenary mast top above the deck; the raised protection volume follows it. */
const MAST_HEIGHT = 2.4;
/** Square pole section standing on the parapet line. */
const MAST_POLE = 0.1;
/** Cross-arm height above the deck and its square section. */
const MAST_CROSS_ARM_Y = 2.2;
const MAST_CROSS_ARM = 0.06;
/** Contact wire height above the deck and its square section. */
const CONTACT_WIRE_Y = 2.1;
const CONTACT_WIRE = 0.03;
/** Lit deck-lamp quad on the south (+normal) face of every pier cap. */
const PIER_GLOW_WIDTH = 0.5;
const PIER_GLOW_HEIGHT = 0.2;
const PIER_GLOW_PROUD = 0.008;

/** Whole train length including the gaps between carriages. */
const TRAIN_LENGTH = 9;
/** Number of carriages; the leading one is the locomotive. */
const TRAIN_CARRIAGE_COUNT = 3;
/** Inter-carriage gap, one between each adjacent pair. */
const TRAIN_GAP = 0.22;
const TRAIN_CARRIAGE_LENGTH = (TRAIN_LENGTH - (TRAIN_CARRIAGE_COUNT - 1) * TRAIN_GAP) / TRAIN_CARRIAGE_COUNT;
/** Along-track spacing from one carriage centre to the next. */
const TRAIN_CARRIAGE_STEP = TRAIN_CARRIAGE_LENGTH + TRAIN_GAP;
/** Centre of the first (leading/locomotive) carriage from the train centre. */
const TRAIN_FIRST_CARRIAGE_OFFSET = -TRAIN_LENGTH / 2 + TRAIN_CARRIAGE_LENGTH / 2;
const TRAIN_UNDERFRAME_HEIGHT = 0.2;
const TRAIN_UNDERFRAME_HALF_WIDTH = 0.72;
const TRAIN_BODY_HEIGHT = 1.2;
const TRAIN_BODY_HALF_WIDTH = 0.75;
const TRAIN_ROOF_HEIGHT = 0.14;
const TRAIN_ROOF_HALF_WIDTH = 0.65;
/** Continuous lit-window band on both long sides of every carriage. */
const TRAIN_WINDOW_BOTTOM = 0.26;
const TRAIN_WINDOW_HEIGHT = 0.46;
/** Band inset from each carriage end. */
const TRAIN_WINDOW_MARGIN = 0.3;
/** Lit end window on each carriage end, flush with the end panel. */
const TRAIN_END_WINDOW_HALF = 0.5;
const TRAIN_END_WINDOW_BOTTOM = 0.3;
const TRAIN_END_WINDOW_HEIGHT = 0.42;
/** Window planes sit a hair proud of the body so they never z-fight. */
const TRAIN_WINDOW_PROUD = 0.011;

/**
 * Locomotive cues on the leading carriage: a low metal nose protruding ahead of
 * the body, a larger wrap windscreen and a roof that overhangs the cab. They
 * keep the train roof at the pinned stack height while breaking the two
 * identical boxes into a recognisable cab and passenger car.
 */
const LOCO_NOSE_LENGTH = 0.34;
const LOCO_NOSE_HEIGHT = 0.46;
const LOCO_NOSE_HALF_WIDTH = 0.6;
const LOCO_WINDSCREEN_HALF = 0.58;
const LOCO_WINDSCREEN_BOTTOM = 0.5;
const LOCO_WINDSCREEN_TOP = 1.12;
const LOCO_ROOF_OVERHANG = 0.15;
const LOCO_ROOF_EXTRA_LENGTH = 0.1;
/** Dark door panel that splits the locomotive side window band. */
const LOCO_DOOR_WIDTH = 0.42;
const LOCO_DOOR_FROM_FRONT = 1.05;

const EPS = 1e-9;
const DEGENERATE = 1e-9;
/** Guard against an accidental infinite cadence loop. */
const MAX_PIERS = 1000;

export interface RailwayPierStation {
  /** Cadence index from the path start. */
  index: number;
  /** Distance from the path's first point, clamped to the path length. */
  distance: number;
  /** Normalized distance along the whole path, 0..1. */
  fraction: number;
  x: number;
  z: number;
  /** Unit path tangent at the station. */
  tx: number;
  tz: number;
}

interface PathPoint {
  x: number;
  z: number;
}

interface PathSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  tx: number;
  tz: number;
  /** Unit right normal, `(-tz, tx)`, so `cross(tangent, up) = normal`. */
  nx: number;
  nz: number;
  length: number;
}

function unit(x: number, z: number): { x: number; z: number } {
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

function pathLength(points: readonly PathPoint[]): number {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

/** Sample a polyline by arc length; `undefined` for a degenerate path. */
function samplePath(points: readonly PathPoint[], distance: number): PathSample | undefined {
  if (points.length < 2) return undefined;
  const total = pathLength(points);
  if (!(total > DEGENERATE)) return undefined;
  let walked = Math.min(Math.max(distance, 0), total);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length <= DEGENERATE) continue;
    if (walked <= length + EPS || i === points.length - 2) {
      const t = Math.min(1, Math.max(0, walked / length));
      const tangent = unit(b.x - a.x, b.z - a.z);
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        tx: tangent.x,
        tz: tangent.z,
      };
    }
    walked -= length;
  }
  return undefined;
}

function segment(a: PathPoint, b: PathPoint): Segment | undefined {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length <= DEGENERATE) return undefined;
  const tangent = unit(b.x - a.x, b.z - a.z);
  return {
    ax: a.x,
    az: a.z,
    bx: b.x,
    bz: b.z,
    tx: tangent.x,
    tz: tangent.z,
    nx: -tangent.z,
    nz: tangent.x,
    length,
  };
}

function segments(points: readonly PathPoint[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const item = segment(points[i]!, points[i + 1]!);
    if (item) out.push(item);
  }
  return out;
}

/**
 * The rendered continuation past each path end. `approaches` is optional plan
 * data added by the outer composition; absent or non-finite values keep the
 * small pinned end extension so the before-state geometry is unchanged.
 */
function approachesOf(plan: PlacePlan): RailwayApproaches {
  const raw = (plan.railway as RailwayPlanWithApproaches).approaches;
  const read = (value: number | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  return { west: read(raw?.west), east: read(raw?.east) };
}

/** Rendered deck extension at one end; never less than the pinned small lip. */
function endExtension(requested: number): number {
  return Math.max(DECK_END_EXTENSION, requested);
}

/**
 * The deck/rail/parapet extents: the plan polyline extended so the end piers
 * stay inside the rendered deck band, and by any requested continuation.
 */
function deckSegments(points: readonly PathPoint[], approaches: RailwayApproaches): Segment[] {
  if (points.length < 2) return [];
  const first = points[0]!;
  const second = points[1]!;
  const last = points[points.length - 1]!;
  const penultimate = points[points.length - 2]!;
  const startDirection = unit(second.x - first.x, second.z - first.z);
  const endDirection = unit(last.x - penultimate.x, last.z - penultimate.z);
  const startExtension = endExtension(approaches.west);
  const endExtensionLength = endExtension(approaches.east);
  const extended: PathPoint[] = [
    {
      x: first.x - startDirection.x * startExtension,
      z: first.z - startDirection.z * startExtension,
    },
    ...points.slice(1, -1).map((point) => ({ x: point.x, z: point.z })),
    {
      x: last.x + endDirection.x * endExtensionLength,
      z: last.z + endDirection.z * endExtensionLength,
    },
  ];
  return segments(extended);
}

/** Axis-aligned plan rectangle used by the pier clearance checks. */
interface PlanRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function rectsOverlap(a: PlanRect, b: PlanRect, margin = 0): boolean {
  return a.x0 < b.x1 + margin && a.x1 > b.x0 - margin && a.z0 < b.z1 + margin && a.z1 > b.z0 - margin;
}

/** Conservative canal envelope: water, banks and the towpath corridor. */
function canalEnvelope(plan: PlacePlan): PlanRect | null {
  const points = plan.canal.points;
  if (points.length === 0) return null;
  const half = Math.max(...plan.canal.widths, 0) / 2;
  const edge = half + Math.max(0, plan.canal.bankWidth) + APPROACH_PIER_MARGIN;
  return {
    x0: Math.min(...points.map((point) => point.x)) - edge,
    x1: Math.max(...points.map((point) => point.x)) + edge,
    z0: Math.min(...points.map((point) => point.z)) - 1,
    z1: Math.max(...points.map((point) => point.z)) + 1,
  };
}

/**
 * A continuation pier may only stand on open ground: not in a pedestrian or
 * street patch, a reserved site, or the canal corridor.
 */
function approachPierClear(plan: PlacePlan, x: number, z: number, tx: number, tz: number): boolean {
  const dx = Math.abs(tx) * PIER_HALF_WIDTH + Math.abs(tz) * PIER_CAP_HALF_DEPTH;
  const dz = Math.abs(tz) * PIER_HALF_WIDTH + Math.abs(tx) * PIER_CAP_HALF_DEPTH;
  const footprint: PlanRect = { x0: x - dx, x1: x + dx, z0: z - dz, z1: z + dz };
  for (const patch of plan.ground.patches) {
    if (rectsOverlap(footprint, patch, APPROACH_PIER_MARGIN)) return false;
  }
  for (const site of plan.sites) {
    if (rectsOverlap(footprint, site, APPROACH_PIER_MARGIN)) return false;
  }
  const canal = canalEnvelope(plan);
  if (canal && rectsOverlap(footprint, canal, APPROACH_PIER_MARGIN)) return false;
  return true;
}

/** The nominal pier cadence from the path start, in arc-length order. */
export function railwayPierStations(plan: PlacePlan): RailwayPierStation[] {
  const points = plan.railway.points;
  const cadence = plan.railway.pierEvery;
  if (points.length < 2 || !(cadence > 0)) return [];
  const total = pathLength(points);
  if (!(total > DEGENERATE)) return [];
  const out: RailwayPierStation[] = [];
  for (let index = 0; index < MAX_PIERS; index++) {
    const raw = index * cadence;
    if (raw > total + EPS) break;
    const distance = Math.min(raw, total);
    const sample = samplePath(points, distance);
    if (!sample) break;
    out.push({
      index,
      distance,
      fraction: total > 0 ? distance / total : 0,
      x: sample.x,
      z: sample.z,
      tx: sample.tx,
      tz: sample.tz,
    });
  }
  return out;
}

/**
 * Continuation piers on the same global cadence grid as the pinned stations,
 * skipping any footprint that would land in a street, sidewalk, site or the
 * canal corridor. Empty when the plan does not request a continuation.
 */
export function railwayApproachPierStations(plan: PlacePlan): RailwayApproachStation[] {
  const points = plan.railway.points;
  const cadence = plan.railway.pierEvery;
  if (points.length < 2 || !(cadence > 0)) return [];
  const approaches = approachesOf(plan);
  if (!(approaches.west > 0) && !(approaches.east > 0)) return [];
  const total = pathLength(points);
  if (!(total > DEGENERATE)) return [];
  const first = points[0]!;
  const second = points[1]!;
  const last = points[points.length - 1]!;
  const penultimate = points[points.length - 2]!;
  const start = unit(second.x - first.x, second.z - first.z);
  const end = unit(last.x - penultimate.x, last.z - penultimate.z);
  const out: RailwayApproachStation[] = [];

  if (approaches.west > 0) {
    const limit = -approaches.west + ABUTMENT_PIER_CLEARANCE;
    for (let step = 1; step < MAX_PIERS; step++) {
      const distance = -step * cadence;
      if (distance < limit) break;
      const x = first.x + start.x * distance;
      const z = first.z + start.z * distance;
      if (!approachPierClear(plan, x, z, start.x, start.z)) continue;
      out.push({ side: 'west', step, x, z, tx: start.x, tz: start.z });
    }
  }

  if (approaches.east > 0) {
    const limit = total + approaches.east - ABUTMENT_PIER_CLEARANCE;
    const firstIndex = railwayPierStations(plan).length;
    for (let index = firstIndex; index < MAX_PIERS; index++) {
      const distance = index * cadence;
      if (distance > limit) break;
      const over = distance - total;
      const x = last.x + end.x * over;
      const z = last.z + end.z * over;
      if (!approachPierClear(plan, x, z, end.x, end.z)) continue;
      out.push({ side: 'east', step: index - firstIndex + 1, x, z, tx: end.x, tz: end.z });
    }
  }

  return out;
}

function deckBottom(plan: PlacePlan): number {
  return plan.railway.deckY - DECK_THICKNESS;
}

/** Train roof height above the plate, used by the protection envelope. */
function trainTop(deckY: number): number {
  return deckY + RAIL_HEIGHT + TRAIN_UNDERFRAME_HEIGHT + TRAIN_BODY_HEIGHT + TRAIN_ROOF_HEIGHT;
}

function facingQuad(
  builder: MeshBuilder,
  key: MaterialKey,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  expected: Vec3,
): void {
  const face: Vec3 = [
    (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]),
    (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]),
    (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]),
  ];
  const alignment = face[0] * expected[0] + face[1] * expected[1] + face[2] * expected[2];
  if (alignment < 0) builder.quad(key, p0, p3, p2, p1, expected);
  else builder.quad(key, p0, p1, p2, p3, expected);
}

function emitDeckAndRails(builder: MeshBuilder, plan: PlacePlan, spans: readonly Segment[]): void {
  const deckY = plan.railway.deckY;
  const width = plan.railway.width;
  for (const span of spans) {
    const right: Vec3 = [span.tx, 0, span.tz];
    const normal: Vec3 = [span.nx, 0, span.nz];
    const cx = (span.ax + span.bx) / 2;
    const cz = (span.az + span.bz) / 2;

    // Pale stone riding plate: its top is exactly the plan's deck height.
    builder.orientedBox(
      'stone',
      [cx, deckY - DECK_STONE_HEIGHT / 2, cz],
      [span.length, DECK_STONE_HEIGHT, width],
      right,
      [0, 1, 0],
      normal,
    );

    // Dark girder band takes the lower thickness along both outer edges, so a
    // close side view reads stone plate over a shadowed structural beam. The
    // girder bottom is still the deck underside, so no ground-to-deck slab.
    builder.orientedBox(
      'paintedWood',
      [cx, deckY - DECK_STONE_HEIGHT - DECK_GIRDER_HEIGHT / 2, cz],
      [span.length, DECK_GIRDER_HEIGHT, width],
      right,
      [0, 1, 0],
      normal,
    );

    for (const side of [-1, 1] as const) {
      // Each rail is a wider sole plate under a narrower running head.
      const railOffset = side * RAIL_GAUGE;
      const railX = cx + span.nx * railOffset;
      const railZ = cz + span.nz * railOffset;
      builder.orientedBox(
        'metal',
        [railX, deckY + RAIL_BASE_HEIGHT / 2 - RAIL_SINK / 2, railZ],
        [span.length, RAIL_BASE_HEIGHT + RAIL_SINK, RAIL_BASE_WIDTH],
        right,
        [0, 1, 0],
        normal,
      );
      const headBottom = deckY + RAIL_BASE_HEIGHT - RAIL_HEAD_SINK;
      builder.orientedBox(
        'metal',
        [railX, (headBottom + deckY + RAIL_HEIGHT) / 2, railZ],
        [span.length, deckY + RAIL_HEIGHT - headBottom, RAIL_WIDTH],
        right,
        [0, 1, 0],
        normal,
      );

      // A dark parapet edge frames the pale deck top, with a metal coping.
      const parapetOffset = side * (width / 2 - PARAPET_INSET - PARAPET_THICKNESS / 2);
      const parapetX = cx + span.nx * parapetOffset;
      const parapetZ = cz + span.nz * parapetOffset;
      builder.orientedBox(
        'paintedWood',
        [parapetX, deckY + PARAPET_HEIGHT / 2 - PARAPET_SINK, parapetZ],
        [span.length, PARAPET_HEIGHT, PARAPET_THICKNESS],
        right,
        [0, 1, 0],
        normal,
      );
      builder.orientedBox(
        'metal',
        [parapetX, deckY + PARAPET_HEIGHT + PARAPET_CAP_HEIGHT / 2 - PARAPET_SINK, parapetZ],
        [span.length, PARAPET_CAP_HEIGHT, PARAPET_THICKNESS + PARAPET_CAP_OVERHANG * 2],
        right,
        [0, 1, 0],
        normal,
      );
    }
  }
}

function emitPier(builder: MeshBuilder, capBottom: number, x: number, z: number, tx: number, tz: number): void {
  const right: Vec3 = [tx, 0, tz];
  const normal: Vec3 = [-tz, 0, tx];
  // Cap spreads across the deck and meets the slab underside exactly.
  builder.orientedBox(
    'stone',
    [x, capBottom + PIER_CAP_HEIGHT / 2, z],
    [PIER_HALF_WIDTH * 2, PIER_CAP_HEIGHT, PIER_CAP_HALF_DEPTH * 2],
    right,
    [0, 1, 0],
    normal,
  );
  // Column reaches the ground plane and carries the cap.
  builder.orientedBox(
    'stone',
    [x, capBottom / 2, z],
    [PIER_HALF_WIDTH * 2, capBottom, PIER_HALF_DEPTH * 2],
    right,
    [0, 1, 0],
    normal,
  );

  // A lit quad on the south (+normal) face of the cap gives the viaduct a
  // dusk rhythm. It sits a hair proud of the stone so it never z-fights.
  const glowHalf = PIER_GLOW_WIDTH / 2;
  const glowBottom = capBottom + (PIER_CAP_HEIGHT - PIER_GLOW_HEIGHT) / 2;
  const glowTop = glowBottom + PIER_GLOW_HEIGHT;
  const lateral = PIER_CAP_HALF_DEPTH + PIER_GLOW_PROUD;
  const glowPoint = (u: number, y: number): Vec3 => [
    x + right[0] * u + normal[0] * lateral,
    y,
    z + right[2] * u + normal[2] * lateral,
  ];
  facingQuad(
    builder,
    'windowGlow',
    glowPoint(-glowHalf, glowBottom),
    glowPoint(glowHalf, glowBottom),
    glowPoint(glowHalf, glowTop),
    glowPoint(-glowHalf, glowTop),
    [normal[0], 0, normal[2]],
  );
}

function emitPiers(builder: MeshBuilder, plan: PlacePlan, stations: readonly RailwayPierStation[]): void {
  const capBottom = deckBottom(plan) - PIER_CAP_HEIGHT;
  for (const station of stations) emitPier(builder, capBottom, station.x, station.z, station.tx, station.tz);
  for (const station of railwayApproachPierStations(plan)) {
    emitPier(builder, capBottom, station.x, station.z, station.tx, station.tz);
  }
}

/** Catenary mast: a pole on the parapet line plus a cross-arm over the deck. */
function emitCatenaryMast(builder: MeshBuilder, plan: PlacePlan, x: number, z: number, tx: number, tz: number): void {
  const deckY = plan.railway.deckY;
  const width = plan.railway.width;
  const right: Vec3 = [tx, 0, tz];
  const normal: Vec3 = [-tz, 0, tx];
  const parapetOffset = width / 2 - PARAPET_INSET - PARAPET_THICKNESS / 2;
  builder.orientedBox(
    'metal',
    [x + normal[0] * parapetOffset, deckY + MAST_HEIGHT / 2, z + normal[2] * parapetOffset],
    [MAST_POLE, MAST_HEIGHT, MAST_POLE],
    right,
    [0, 1, 0],
    normal,
  );
  // The arm spans between the parapets, just inside the deck edge so it never
  // shares the deck slab's side plane.
  const armSpan = Math.max(0, width - PARAPET_INSET * 2);
  builder.orientedBox(
    'metal',
    [x, deckY + MAST_CROSS_ARM_Y, z],
    [MAST_CROSS_ARM, MAST_CROSS_ARM, armSpan],
    right,
    [0, 1, 0],
    normal,
  );
}

/** Contact wire running the length of one deck span above the track centre. */
function emitContactWire(builder: MeshBuilder, plan: PlacePlan, span: Segment): void {
  const right: Vec3 = [span.tx, 0, span.tz];
  const normal: Vec3 = [span.nx, 0, span.nz];
  builder.orientedBox(
    'metal',
    [(span.ax + span.bx) / 2, plan.railway.deckY + CONTACT_WIRE_Y, (span.az + span.bz) / 2],
    [span.length, CONTACT_WIRE, CONTACT_WIRE],
    right,
    [0, 1, 0],
    normal,
  );
}

/** Masts at every bearing station, one contact wire per rendered span. */
function emitCatenary(builder: MeshBuilder, plan: PlacePlan, spans: readonly Segment[]): void {
  for (const station of railwayPierStations(plan)) {
    emitCatenaryMast(builder, plan, station.x, station.z, station.tx, station.tz);
  }
  for (const station of railwayApproachPierStations(plan)) {
    emitCatenaryMast(builder, plan, station.x, station.z, station.tx, station.tz);
  }
  for (const span of spans) emitContactWire(builder, plan, span);
}

/**
 * A grounded stone abutment that the deck/rails run into, capped with a coping.
 * Its top rises above the parapet so a player reads the end as a portal or
 * embankment face rather than an open slab cross-section.
 */
function emitAbutment(builder: MeshBuilder, plan: PlacePlan, x: number, z: number, tx: number, tz: number): void {
  const right: Vec3 = [tx, 0, tz];
  const normal: Vec3 = [-tz, 0, tx];
  const deckY = plan.railway.deckY;
  const halfDepth = plan.railway.width / 2 + ABUTMENT_HALF_DEPTH_EXTRA;
  const top = deckY + ABUTMENT_RISE;
  builder.orientedBox('stone', [x, top / 2, z], [ABUTMENT_LENGTH, top, halfDepth * 2], right, [0, 1, 0], normal);
  builder.orientedBox(
    'stone',
    [x, top + ABUTMENT_CAP_HEIGHT / 2, z],
    [ABUTMENT_LENGTH + ABUTMENT_CAP_OVERHANG * 2, ABUTMENT_CAP_HEIGHT, halfDepth * 2 + ABUTMENT_CAP_OVERHANG * 2],
    right,
    [0, 1, 0],
    normal,
  );
}

function emitTrain(builder: MeshBuilder, plan: PlacePlan): void {
  const railway = plan.railway;
  const total = pathLength(railway.points);
  const frame = samplePath(railway.points, Math.min(1, Math.max(0, railway.trainAt)) * total);
  if (!frame) return;
  const right: Vec3 = [frame.tx, 0, frame.tz];
  const normal: Vec3 = [-frame.tz, 0, frame.tx];
  const deckY = railway.deckY;

  const railTop = deckY + RAIL_HEIGHT;
  const underframeTop = railTop + TRAIN_UNDERFRAME_HEIGHT;
  const bodyBottom = underframeTop;
  const bodyTop = bodyBottom + TRAIN_BODY_HEIGHT;
  const halfWidth = TRAIN_BODY_HALF_WIDTH;
  const carriageHalf = TRAIN_CARRIAGE_LENGTH / 2;

  /** World point from along-track, height and lateral offsets. */
  const at = (u: number, y: number, lateral: number): Vec3 => [
    frame.x + right[0] * u + normal[0] * lateral,
    y,
    frame.z + right[2] * u + normal[2] * lateral,
  ];

  // Lit window band on both long sides of each carriage.
  const windowY0 = bodyBottom + TRAIN_WINDOW_BOTTOM;
  const windowY1 = windowY0 + TRAIN_WINDOW_HEIGHT;

  for (let index = 0; index < TRAIN_CARRIAGE_COUNT; index++) {
    const carriageU = TRAIN_FIRST_CARRIAGE_OFFSET + index * TRAIN_CARRIAGE_STEP;
    const u0 = carriageU - carriageHalf;
    const u1 = carriageU + carriageHalf;
    /** The leading carriage is the cab/locomotive; the rest are saloons. */
    const loco = index === 0;

    // Underframe rails and a lighter body shell split into three carriages.
    builder.orientedBox(
      'metal',
      at(carriageU, railTop + TRAIN_UNDERFRAME_HEIGHT / 2, 0),
      [TRAIN_CARRIAGE_LENGTH - 0.12, TRAIN_UNDERFRAME_HEIGHT, TRAIN_UNDERFRAME_HALF_WIDTH * 2],
      right,
      [0, 1, 0],
      normal,
    );

    // Body shell with open ends, closed by the end window and door panels.
    for (const side of [-1, 1] as const) {
      const lateral = side * halfWidth;
      builder.quad(
        'plaster',
        at(u0, bodyBottom, lateral),
        at(u1, bodyBottom, lateral),
        at(u1, bodyTop, lateral),
        at(u0, bodyTop, lateral),
        [normal[0] * side, 0, normal[2] * side],
      );
    }
    builder.quad(
      'plaster',
      at(u0, bodyTop, -halfWidth),
      at(u1, bodyTop, -halfWidth),
      at(u1, bodyTop, halfWidth),
      at(u0, bodyTop, halfWidth),
      [0, 1, 0],
    );
    builder.quad(
      'plaster',
      at(u0, bodyBottom, -halfWidth),
      at(u1, bodyBottom, -halfWidth),
      at(u1, bodyBottom, halfWidth),
      at(u0, bodyBottom, halfWidth),
      [0, -1, 0],
    );

    // Continuous saloon band on both long sides. The locomotive sticks a dark
    // door panel over it, splitting the band into cab and saloon glazing.
    for (const side of [-1, 1] as const) {
      const lateral = side * (halfWidth + TRAIN_WINDOW_PROUD);
      const expected: Vec3 = [normal[0] * side, 0, normal[2] * side];
      facingQuad(
        builder,
        'windowGlow',
        at(u0 + TRAIN_WINDOW_MARGIN, windowY0, lateral),
        at(u1 - TRAIN_WINDOW_MARGIN, windowY0, lateral),
        at(u1 - TRAIN_WINDOW_MARGIN, windowY1, lateral),
        at(u0 + TRAIN_WINDOW_MARGIN, windowY1, lateral),
        expected,
      );
      if (!loco) continue;
      const doorU = u0 + LOCO_DOOR_FROM_FRONT;
      const doorLateral = side * (halfWidth + TRAIN_WINDOW_PROUD + 0.004);
      facingQuad(
        builder,
        'paintedWood',
        at(doorU - LOCO_DOOR_WIDTH / 2, bodyBottom + 0.05, doorLateral),
        at(doorU + LOCO_DOOR_WIDTH / 2, bodyBottom + 0.05, doorLateral),
        at(doorU + LOCO_DOOR_WIDTH / 2, bodyTop - 0.05, doorLateral),
        at(doorU - LOCO_DOOR_WIDTH / 2, bodyTop - 0.05, doorLateral),
        expected,
      );
    }

    // Locomotive cab: a low metal nose ahead of the leading body end.
    if (loco) {
      const noseU = u0 - LOCO_NOSE_LENGTH / 2 + 0.03;
      builder.orientedBox(
        'metal',
        at(noseU, bodyBottom + LOCO_NOSE_HEIGHT / 2, 0),
        [LOCO_NOSE_LENGTH, LOCO_NOSE_HEIGHT, LOCO_NOSE_HALF_WIDTH * 2],
        right,
        [0, 1, 0],
        normal,
      );
    }

    // Each carriage end carries a dark door panel and a lit end window. The
    // locomotive's leading end gets the larger wrap windscreen.
    for (const end of [-1, 1] as const) {
      const faceU = end > 0 ? u1 : u0;
      const expected: Vec3 = [right[0] * end, 0, right[2] * end];
      const cabEnd = loco && end === -1;
      const winHalf = cabEnd ? LOCO_WINDSCREEN_HALF : TRAIN_END_WINDOW_HALF;
      const winBottom = bodyBottom + (cabEnd ? LOCO_WINDSCREEN_BOTTOM : TRAIN_END_WINDOW_BOTTOM);
      const winTop = bodyBottom + (cabEnd ? LOCO_WINDSCREEN_TOP : TRAIN_END_WINDOW_BOTTOM + TRAIN_END_WINDOW_HEIGHT);
      const panel = (l0: number, l1: number, y0: number, y1: number): void =>
        builder.quad(
          'paintedWood',
          at(faceU, y0, l0),
          at(faceU, y0, l1),
          at(faceU, y1, l1),
          at(faceU, y1, l0),
          expected,
        );
      facingQuad(
        builder,
        'windowGlow',
        at(faceU, winBottom, -winHalf),
        at(faceU, winBottom, winHalf),
        at(faceU, winTop, winHalf),
        at(faceU, winTop, -winHalf),
        expected,
      );
      // Painted door panels fill the end face around the lit window.
      panel(-halfWidth, halfWidth, bodyBottom, winBottom);
      panel(-halfWidth, halfWidth, winTop, bodyTop);
      panel(-halfWidth, -winHalf, winBottom, winTop);
      panel(winHalf, halfWidth, winBottom, winTop);
    }

    // Dark roof slab. The locomotive roof overhangs the cab; the passenger
    // roof stays inset from both body ends.
    const roofLength = loco ? TRAIN_CARRIAGE_LENGTH + LOCO_ROOF_EXTRA_LENGTH : TRAIN_CARRIAGE_LENGTH - 0.2;
    const roofU = loco ? u0 - LOCO_ROOF_OVERHANG + roofLength / 2 : carriageU;
    builder.orientedBox(
      'roof',
      at(roofU, bodyTop + TRAIN_ROOF_HEIGHT / 2, 0),
      [roofLength, TRAIN_ROOF_HEIGHT, TRAIN_ROOF_HALF_WIDTH * 2],
      right,
      [0, 1, 0],
      normal,
    );
  }
}

/**
 * Deck, rails, piers and the static train, grouped one `BuiltMesh` per material
 * in the shared deterministic bucket order. Empty or degenerate plans emit
 * nothing.
 */
export function buildRailwayMeshes(plan: PlacePlan): BuiltMesh[] {
  const railway = plan.railway;
  if (railway.points.length < 2) return [];
  if (!(railway.width > 0) || !Number.isFinite(railway.deckY)) return [];
  const approaches = approachesOf(plan);
  const spans = deckSegments(railway.points, approaches);
  if (spans.length === 0) return [];

  const builder = new MeshBuilder();
  emitDeckAndRails(builder, plan, spans);
  emitCatenary(builder, plan, spans);
  emitPiers(builder, plan, railwayPierStations(plan));
  emitTrain(builder, plan);
  for (const side of ['west', 'east'] as const) {
    if (!(approaches[side] > 0)) continue;
    const span = side === 'west' ? spans[0] : spans[spans.length - 1];
    if (!span) continue;
    const x = side === 'west' ? span.ax : span.bx;
    const z = side === 'west' ? span.az : span.bz;
    emitAbutment(builder, plan, x, z, span.tx, span.tz);
  }
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/** Plan AABB of the rendered deck band, from the same extended spans. */
function deckPlanBounds(
  spans: readonly Segment[],
  width: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const half = width / 2;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    for (const [x, z] of [
      [span.ax, span.az],
      [span.bx, span.bz],
    ] as const) {
      for (const side of [-1, 1] as const) {
        const px = x + span.nx * side * half;
        const pz = z + span.nz * side * half;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minZ = Math.min(minZ, pz);
        maxZ = Math.max(maxZ, pz);
      }
    }
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * One raised deck/train volume whose bottom is the deck underside, plus one
 * ground-standing solid per pier. The raised volume spans the pedestrian gap in
 * plan but never from the ground, so the approach stays walkable beneath it.
 */
export function railwayProtection(plan: PlacePlan): ProtectedVolume[] {
  const railway = plan.railway;
  if (railway.points.length < 2) return [];
  if (!(railway.width > 0) || !Number.isFinite(railway.deckY)) return [];
  const approaches = approachesOf(plan);
  const spans = deckSegments(railway.points, approaches);
  if (spans.length === 0) return [];

  const bounds = deckPlanBounds(spans, railway.width);
  const bottom = deckBottom(plan);
  const parapetTop = railway.deckY + PARAPET_HEIGHT + PARAPET_CAP_HEIGHT - PARAPET_SINK;
  const top = Math.max(parapetTop, trainTop(railway.deckY), railway.deckY + MAST_HEIGHT);
  const volumes: ProtectedVolume[] = [
    {
      id: 'railway-deck',
      min: { x: bounds.minX, y: bottom, z: bounds.minZ },
      max: { x: bounds.maxX, y: top, z: bounds.maxZ },
    },
  ];

  const pushPier = (id: string, x: number, z: number, tx: number, tz: number): void => {
    // The lit cap quad sits a hair proud of the cap face, so the ground volume
    // carries that sliver of width as well.
    const capHalf = PIER_CAP_HALF_DEPTH + PIER_GLOW_PROUD;
    const dx = Math.abs(tx) * PIER_HALF_WIDTH + Math.abs(tz) * capHalf;
    const dz = Math.abs(tz) * PIER_HALF_WIDTH + Math.abs(tx) * capHalf;
    volumes.push({
      id,
      min: { x: x - dx, y: 0, z: z - dz },
      max: { x: x + dx, y: bottom, z: z + dz },
    });
  };

  for (const station of railwayPierStations(plan)) {
    pushPier(`railway-pier-${station.index}`, station.x, station.z, station.tx, station.tz);
  }
  for (const station of railwayApproachPierStations(plan)) {
    pushPier(`railway-pier-${station.side}-${station.step}`, station.x, station.z, station.tx, station.tz);
  }

  // Grounded abutments occupy their own full-height volume at each continuation
  // end; their tops sit above the deck underside, so they are not folded into
  // the raised deck volume.
  for (const side of ['west', 'east'] as const) {
    if (!(approaches[side] > 0)) continue;
    const span = side === 'west' ? spans[0] : spans[spans.length - 1];
    if (!span) continue;
    const x = side === 'west' ? span.ax : span.bx;
    const z = side === 'west' ? span.az : span.bz;
    const dx =
      Math.abs(span.tx) * (ABUTMENT_LENGTH / 2 + ABUTMENT_CAP_OVERHANG) +
      Math.abs(span.tz) * (railway.width / 2 + ABUTMENT_HALF_DEPTH_EXTRA + ABUTMENT_CAP_OVERHANG);
    const dz =
      Math.abs(span.tz) * (ABUTMENT_LENGTH / 2 + ABUTMENT_CAP_OVERHANG) +
      Math.abs(span.tx) * (railway.width / 2 + ABUTMENT_HALF_DEPTH_EXTRA + ABUTMENT_CAP_OVERHANG);
    volumes.push({
      id: `railway-abutment-${side}`,
      min: { x: x - dx, y: 0, z: z - dz },
      max: { x: x + dx, y: railway.deckY + ABUTMENT_RISE + ABUTMENT_CAP_HEIGHT, z: z + dz },
    });
  }
  return volumes;
}
