/**
 * Elevated north railway for the integrated flagged district.
 *
 * Built from the pinned `PlaceRailwayPlan`: a supported deck whose top is at
 * `deckY` with a real slab thickness and open air beneath it, two running rails,
 * stone piers on the nominal cadence that bear the deck underside and reach the
 * ground, and one static train silhouette centred at `trainAt` with a restrained
 * lit-window band.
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
import type { BuiltMesh, PlacePlan } from '../contract';

/** Deck slab thickness; the deck top is the plan's `deckY`. */
const DECK_THICKNESS = 0.38;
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
const RAIL_WIDTH = 0.09;
/** Rail top stands this far above the deck top. */
const RAIL_HEIGHT = 0.1;
/** Rails sink this far into the deck so their base face is never coplanar. */
const RAIL_SINK = 0.01;

const PARAPET_HEIGHT = 0.38;
const PARAPET_THICKNESS = 0.12;
/** Keeps the parapet inner face clear of the train body and the deck edge lip. */
const PARAPET_INSET = 0.04;
const PARAPET_SINK = 0.02;

const TRAIN_LENGTH = 6;
const TRAIN_UNDERFRAME_HEIGHT = 0.2;
const TRAIN_UNDERFRAME_HALF_WIDTH = 0.72;
const TRAIN_BODY_HEIGHT = 1.2;
const TRAIN_BODY_HALF_WIDTH = 0.75;
const TRAIN_ROOF_HEIGHT = 0.14;
const TRAIN_ROOF_HALF_WIDTH = 0.65;
/** Lit-window band on both long sides. */
const TRAIN_WINDOWS = 5;
const TRAIN_WINDOW_WIDTH = 0.62;
const TRAIN_WINDOW_GAP = 0.45;
const TRAIN_WINDOW_BOTTOM = 0.26;
const TRAIN_WINDOW_HEIGHT = 0.46;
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
  return (
    deckY +
    RAIL_HEIGHT +
    TRAIN_UNDERFRAME_HEIGHT +
    TRAIN_BODY_HEIGHT +
    TRAIN_ROOF_HEIGHT
  );
}

function facingQuad(
  builder: MeshBuilder,
  key: 'windowGlow',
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

    // One continuous slab segment with a real underside; air stays beneath it.
    builder.orientedBox(
      'stone',
      [cx, deckY - DECK_THICKNESS / 2, cz],
      [span.length, DECK_THICKNESS, width],
      right,
      [0, 1, 0],
      normal,
    );

    for (const side of [-1, 1] as const) {
      // Two running rails, sunk a hair into the deck and standing proud on top.
      const railOffset = side * RAIL_GAUGE;
      builder.orientedBox(
        'metal',
        [
          cx + span.nx * railOffset,
          deckY + RAIL_HEIGHT / 2 - RAIL_SINK / 2,
          cz + span.nz * railOffset,
        ],
        [span.length, RAIL_HEIGHT + RAIL_SINK, RAIL_WIDTH],
        right,
        [0, 1, 0],
        normal,
      );

      // A low parapet reads as a viaduct edge without closing the deck view.
      const parapetOffset = side * (width / 2 - PARAPET_INSET - PARAPET_THICKNESS / 2);
      builder.orientedBox(
        'stone',
        [
          cx + span.nx * parapetOffset,
          deckY + PARAPET_HEIGHT / 2 - PARAPET_SINK,
          cz + span.nz * parapetOffset,
        ],
        [span.length, PARAPET_HEIGHT, PARAPET_THICKNESS],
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

  builder.orientedBox(
    'metal',
    [frame.x, railTop + TRAIN_UNDERFRAME_HEIGHT / 2, frame.z],
    [TRAIN_LENGTH - 0.2, TRAIN_UNDERFRAME_HEIGHT, TRAIN_UNDERFRAME_HALF_WIDTH * 2],
    right,
    [0, 1, 0],
    normal,
  );
  builder.orientedBox(
    'roof',
    [frame.x, bodyBottom + TRAIN_BODY_HEIGHT / 2, frame.z],
    [TRAIN_LENGTH, TRAIN_BODY_HEIGHT, TRAIN_BODY_HALF_WIDTH * 2],
    right,
    [0, 1, 0],
    normal,
  );
  builder.orientedBox(
    'metal',
    [frame.x, bodyTop + TRAIN_ROOF_HEIGHT / 2, frame.z],
    [TRAIN_LENGTH - 0.3, TRAIN_ROOF_HEIGHT, TRAIN_ROOF_HALF_WIDTH * 2],
    right,
    [0, 1, 0],
    normal,
  );

  // Restrained lit window band on both long sides, centred on the body.
  const band = TRAIN_WINDOWS * TRAIN_WINDOW_WIDTH + (TRAIN_WINDOWS - 1) * TRAIN_WINDOW_GAP;
  const bandStart = -band / 2;
  const windowY0 = bodyBottom + TRAIN_WINDOW_BOTTOM;
  const windowY1 = windowY0 + TRAIN_WINDOW_HEIGHT;
  for (const side of [-1, 1] as const) {
    const lateral = side * (TRAIN_BODY_HALF_WIDTH + TRAIN_WINDOW_PROUD);
    for (let i = 0; i < TRAIN_WINDOWS; i++) {
      const along = bandStart + TRAIN_WINDOW_WIDTH / 2 + i * (TRAIN_WINDOW_WIDTH + TRAIN_WINDOW_GAP);
      const u0 = along - TRAIN_WINDOW_WIDTH / 2;
      const u1 = along + TRAIN_WINDOW_WIDTH / 2;
      const at = (u: number, y: number): Vec3 => [
        frame.x + frame.tx * u + normal[0] * lateral,
        y,
        frame.z + frame.tz * u + normal[2] * lateral,
      ];
      facingQuad(
        builder,
        'windowGlow',
        at(u0, windowY0),
        at(u1, windowY0),
        at(u1, windowY1),
        at(u0, windowY1),
        [normal[0] * side, 0, normal[2] * side],
      );
    }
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
  const top = Math.max(railway.deckY + PARAPET_HEIGHT, trainTop(railway.deckY));
  const volumes: ProtectedVolume[] = [
    {
      id: 'railway-deck',
      min: { x: bounds.minX, y: bottom, z: bounds.minZ },
      max: { x: bounds.maxX, y: top, z: bounds.maxZ },
    },
  ];

  for (const station of railwayPierStations(plan)) {
    const dx =
      Math.abs(station.tx) * PIER_HALF_WIDTH + Math.abs(station.tz) * PIER_CAP_HALF_DEPTH;
    const dz =
      Math.abs(station.tz) * PIER_HALF_WIDTH + Math.abs(station.tx) * PIER_CAP_HALF_DEPTH;
    volumes.push({
      id: `railway-pier-${station.index}`,
      min: { x: station.x - dx, y: 0, z: station.z - dz },
      max: { x: station.x + dx, y: bottom, z: station.z + dz },
    });
  }
  return volumes;
}
