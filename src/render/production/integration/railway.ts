/**
 * Elevated north railway for the integrated flagged district.
 *
 * Built from the pinned `PlaceRailwayPlan`: a supported deck whose top is at
 * `deckY` with a pale stone plate over a darker girder band and open air
 * beneath it, weighted running rails, stone piers on the nominal cadence that
 * bear the deck underside and reach the ground, and one static two-carriage
 * train centred at `trainAt` with continuous lit-window bands on both long
 * sides and a lit end window plus door panel at each carriage end.
 *
 * Geometry is emitted in world space at **plate y 0**: the scene applies the
 * plate lift once, exactly like the other integration meshes. Nothing here is
 * allowed above 6.1 m over the plate, and every vertex stays inside the plan
 * corridor (the path span ± half width), so the raised rail never widens the
 * district footprint.
 *
 * Protection splits the rendered solids: one raised volume for the deck/train
 * whose bottom is the deck underside (never a ground-to-roof block over the
 * pedestrian gap) and one ground-standing volume per pier.
 *
 * Pure `BuiltMesh[]` / `ProtectedVolume[]`: no PlayCanvas, no randomness, no
 * clock.
 */
import type { ProtectedVolume } from '../../cameraClearance';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';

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

/** Whole train length including the gap between carriages. */
const TRAIN_LENGTH = 6;
/** Inter-carriage gap, split around the `trainAt` centre. */
const TRAIN_GAP = 0.22;
const TRAIN_CARRIAGE_LENGTH = (TRAIN_LENGTH - TRAIN_GAP) / 2;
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
 * The deck/rail/parapet extents: the plan polyline extended by a small abutment
 * at both ends so the end piers stay inside the rendered deck band.
 */
function deckSegments(points: readonly PathPoint[]): Segment[] {
  if (points.length < 2) return [];
  const first = points[0]!;
  const second = points[1]!;
  const last = points[points.length - 1]!;
  const penultimate = points[points.length - 2]!;
  const startDirection = unit(second.x - first.x, second.z - first.z);
  const endDirection = unit(last.x - penultimate.x, last.z - penultimate.z);
  const extended: PathPoint[] = [
    {
      x: first.x - startDirection.x * DECK_END_EXTENSION,
      z: first.z - startDirection.z * DECK_END_EXTENSION,
    },
    ...points.slice(1, -1).map((point) => ({ x: point.x, z: point.z })),
    {
      x: last.x + endDirection.x * DECK_END_EXTENSION,
      z: last.z + endDirection.z * DECK_END_EXTENSION,
    },
  ];
  return segments(extended);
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

function emitPiers(builder: MeshBuilder, plan: PlacePlan, stations: readonly RailwayPierStation[]): void {
  const bottom = deckBottom(plan);
  const capBottom = bottom - PIER_CAP_HEIGHT;
  for (const station of stations) {
    const right: Vec3 = [station.tx, 0, station.tz];
    const normal: Vec3 = [-station.tz, 0, station.tx];
    // Cap spreads across the deck and meets the slab underside exactly.
    builder.orientedBox(
      'stone',
      [station.x, capBottom + PIER_CAP_HEIGHT / 2, station.z],
      [PIER_HALF_WIDTH * 2, PIER_CAP_HEIGHT, PIER_CAP_HALF_DEPTH * 2],
      right,
      [0, 1, 0],
      normal,
    );
    // Column reaches the ground plane and carries the cap.
    builder.orientedBox(
      'stone',
      [station.x, capBottom / 2, station.z],
      [PIER_HALF_WIDTH * 2, capBottom, PIER_HALF_DEPTH * 2],
      right,
      [0, 1, 0],
      normal,
    );
  }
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
  const carriageCentre = TRAIN_GAP / 2 + carriageHalf;

  /** World point from along-track, height and lateral offsets. */
  const at = (u: number, y: number, lateral: number): Vec3 => [
    frame.x + right[0] * u + normal[0] * lateral,
    y,
    frame.z + right[2] * u + normal[2] * lateral,
  ];

  // Lit window band on both long sides of each carriage.
  const windowY0 = bodyBottom + TRAIN_WINDOW_BOTTOM;
  const windowY1 = windowY0 + TRAIN_WINDOW_HEIGHT;
  const endWindowY0 = bodyBottom + TRAIN_END_WINDOW_BOTTOM;
  const endWindowY1 = endWindowY0 + TRAIN_END_WINDOW_HEIGHT;

  for (const carriage of [-1, 1] as const) {
    const carriageU = carriage * carriageCentre;
    const u0 = carriageU - carriageHalf;
    const u1 = carriageU + carriageHalf;

    // Underframe rails and a lighter body shell split into two carriages.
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
    }

    // Each carriage end carries a dark door panel and a lit end window.
    for (const end of [-1, 1] as const) {
      const faceU = end > 0 ? u1 : u0;
      const expected: Vec3 = [right[0] * end, 0, right[2] * end];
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
        at(faceU, endWindowY0, -TRAIN_END_WINDOW_HALF),
        at(faceU, endWindowY0, TRAIN_END_WINDOW_HALF),
        at(faceU, endWindowY1, TRAIN_END_WINDOW_HALF),
        at(faceU, endWindowY1, -TRAIN_END_WINDOW_HALF),
        expected,
      );
      // Painted door panels fill the end face around the lit window.
      panel(-halfWidth, halfWidth, bodyBottom, endWindowY0);
      panel(-halfWidth, halfWidth, endWindowY1, bodyTop);
      panel(-halfWidth, -TRAIN_END_WINDOW_HALF, endWindowY0, endWindowY1);
      panel(TRAIN_END_WINDOW_HALF, halfWidth, endWindowY0, endWindowY1);
    }

    // Dark roof slab over each carriage, inset from the body ends.
    builder.orientedBox(
      'roof',
      at(carriageU, bodyTop + TRAIN_ROOF_HEIGHT / 2, 0),
      [TRAIN_CARRIAGE_LENGTH - 0.2, TRAIN_ROOF_HEIGHT, TRAIN_ROOF_HALF_WIDTH * 2],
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
  const spans = deckSegments(railway.points);
  if (spans.length === 0) return [];

  const builder = new MeshBuilder();
  emitDeckAndRails(builder, plan, spans);
  emitPiers(builder, plan, railwayPierStations(plan));
  emitTrain(builder, plan);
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
  const spans = deckSegments(railway.points);
  if (spans.length === 0) return [];

  const bounds = deckPlanBounds(spans, railway.width);
  const bottom = deckBottom(plan);
  const parapetTop = railway.deckY + PARAPET_HEIGHT + PARAPET_CAP_HEIGHT - PARAPET_SINK;
  const top = Math.max(parapetTop, trainTop(railway.deckY));
  const volumes: ProtectedVolume[] = [
    {
      id: 'railway-deck',
      min: { x: bounds.minX, y: bottom, z: bounds.minZ },
      max: { x: bounds.maxX, y: top, z: bounds.maxZ },
    },
  ];

  for (const station of railwayPierStations(plan)) {
    const dx = Math.abs(station.tx) * PIER_HALF_WIDTH + Math.abs(station.tz) * PIER_CAP_HALF_DEPTH;
    const dz = Math.abs(station.tz) * PIER_HALF_WIDTH + Math.abs(station.tx) * PIER_CAP_HALF_DEPTH;
    volumes.push({
      id: `railway-pier-${station.index}`,
      min: { x: station.x - dx, y: 0, z: station.z - dz },
      max: { x: station.x + dx, y: bottom, z: station.z + dz },
    });
  }
  return volumes;
}
