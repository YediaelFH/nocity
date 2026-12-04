/**
 * Production upper base with the canal corridor cut out.
 *
 * The scene apron used to be one full-footprint box whose top (`-0.05`) sat
 * above the sunken water (`-1.15`), so opaque ground overlaid the channel. This
 * module builds the complement of the actual bent canal footprint instead:
 * solid upper terrain on both banks, a continuous cut along the existing
 * `canalSections`, cut walls that continue past the water plane, and a bed below
 * the water. It is production-only; comparison sources keep their single base
 * box and the existing canal material/shape is untouched.
 *
 * Pure `BuiltMesh[]`, no PlayCanvas. Grouped into one material so the base stays
 * one draw group.
 */
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import type { BuiltMesh, PlacePlan } from '../contract';
import { canalSections } from './canal';

/** Top of the scene apron; matches the original base box exactly. */
export const BASE_TOP_Y = -0.05;
/**
 * Extra cut past the water edge. The cut wall then sits under the stone bank
 * instead of on the canal's inner-wall plane, so the two never z-fight.
 */
const CUT_PAST_WATER = 0.02;
/** How far the channel bed sits below the planned water plane. */
const BED_BELOW_WATER = 0.3;
/** The scene base is 80 m wider than the plan bounds on every side. */
const BASE_MARGIN = 80;

type CanalSection = ReturnType<typeof canalSections>[number];

interface Point2 {
  x: number;
  z: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/**
 * Emit a triangle whose corner order already agrees with `expected`.
 *
 * `MeshBuilder.flat` flips the stored winding when the input opposes the
 * expected normal but keeps the normal it derived from the original order. The
 * terrain therefore orients its own corners first, so winding and vertex
 * normal agree on every top, bed and cut face.
 */
function orientedTri(builder: MeshBuilder, a: Vec3, b: Vec3, c: Vec3, expected: Vec3): void {
  if (dot(cross(sub(b, a), sub(c, a)), expected) < 0) builder.flat('stone', a, c, b, expected);
  else builder.flat('stone', a, b, c, expected);
}

/** The quad equivalent of `orientedTri`. */
function orientedQuad(builder: MeshBuilder, a: Vec3, b: Vec3, c: Vec3, d: Vec3, expected: Vec3): void {
  if (dot(cross(sub(b, a), sub(c, a)), expected) < 0) builder.quad('stone', a, d, c, b, expected);
  else builder.quad('stone', a, b, c, d, expected);
}

/**
 * Extrude a convex footprint from `y0` to `y1`.
 *
 * The strip polygons are wide trapezoids with a gently bent inner edge, so the
 * vertex centroid is inside and a fan cap is safe. A generic triangulation would
 * add machinery (and a dependency) the base does not need.
 */
function extrudeConvex(builder: MeshBuilder, footprint: readonly Point2[], y0: number, y1: number): void {
  if (footprint.length < 3) return;
  let cx = 0;
  let cz = 0;
  for (const point of footprint) {
    cx += point.x;
    cz += point.z;
  }
  cx /= footprint.length;
  cz /= footprint.length;

  for (let i = 0; i < footprint.length; i++) {
    const p0 = footprint[i]!;
    const p1 = footprint[(i + 1) % footprint.length]!;
    const mx = (p0.x + p1.x) / 2 - cx;
    const mz = (p0.z + p1.z) / 2 - cz;
    const length = Math.hypot(mx, mz) || 1;
    const outward: Vec3 = [mx / length, 0, mz / length];
    orientedQuad(builder, [p0.x, y0, p0.z], [p1.x, y0, p1.z], [p1.x, y1, p1.z], [p0.x, y1, p0.z], outward);
  }

  for (let i = 0; i < footprint.length; i++) {
    const p0 = footprint[i]!;
    const p1 = footprint[(i + 1) % footprint.length]!;
    orientedTri(builder, [cx, y1, cz], [p0.x, y1, p0.z], [p1.x, y1, p1.z], [0, 1, 0]);
    orientedTri(builder, [cx, y0, cz], [p0.x, y0, p0.z], [p1.x, y0, p1.z], [0, -1, 0]);
  }
}

/** The canal offset point at a section, using the same mitered section maths. */
function offset(section: CanalSection, distance: number): Point2 {
  const scale = distance * section.miter;
  return {
    x: section.x + section.nx * scale,
    z: section.z + section.nz * scale,
  };
}

/**
 * World z where a section's cross-section line reaches a world x.
 *
 * The cross-section runs along the unit normal, so the slope is `nz / nx`.
 * The production centreline is z-monotonic (guarded above), which keeps `nx`
 * positive.
 */
function sectionZAtX(section: CanalSection, x: number): number {
  return section.z + ((x - section.x) * section.nz) / section.nx;
}

function solidBase(
  builder: MeshBuilder,
  left: number,
  right: number,
  north: number,
  south: number,
  top: number,
  bed: number,
): void {
  builder.box(
    'stone',
    [(left + right) / 2, (top + bed) / 2, (north + south) / 2],
    [right - left, top - bed, south - north],
  );
}

/**
 * The production upper base around the actual bent canal.
 *
 * `sections` defaults to the existing canal section contract; callers may pass
 * the same sections they already built so the cut and the rendered canal share
 * one definition. With no usable canal the base stays solid instead of opening
 * a hole.
 */
export function buildBaseTerrain(
  plan: PlacePlan,
  sections: readonly CanalSection[] = canalSections(plan),
): BuiltMesh[] {
  const builder = new MeshBuilder();
  const left = plan.bounds.x0 - BASE_MARGIN;
  const right = plan.bounds.x1 + BASE_MARGIN;
  const north = plan.bounds.z0 - BASE_MARGIN;
  const south = plan.bounds.z1 + BASE_MARGIN;
  const top = BASE_TOP_Y;
  const bed = Math.min(top - 0.6, plan.canal.waterY - BED_BELOW_WATER);

  if (sections.length < 2) {
    solidBase(builder, left, right, north, south, top, bed);
    return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
  }

  const first = sections[0]!;
  const last = sections[sections.length - 1]!;
  const startZ = first.z;
  const endZ = last.z;
  // The production centreline is z-monotonic and comfortably inside the apron.
  // If a future plan breaks that, keep the apron solid rather than emitting
  // self-intersecting strips.
  if (!(north < startZ && startZ < endZ && endZ < south)) {
    solidBase(builder, left, right, north, south, top, bed);
    return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
  }

  // The end cross-sections are oblique: `first`/`last` change z as they run
  // along their normal. Cap to that actual line, not to `startZ`/`endZ`, or the
  // solid landing overdraws the water sliver of an interior point that sits
  // just past the plan's z bound.
  const firstZLeft = sectionZAtX(first, left);
  const firstZRight = sectionZAtX(first, right);
  const lastZLeft = sectionZAtX(last, left);
  const lastZRight = sectionZAtX(last, right);
  if (![firstZLeft, firstZRight, lastZLeft, lastZRight].every((z) => north < z && z < south)) {
    // A near-horizontal cross-section would send the cap line off the apron;
    // keep the base solid instead of emitting a broken landing.
    solidBase(builder, left, right, north, south, top, bed);
    return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
  }

  // End landings stay solid across the full footprint, bounded by the actual
  // offset end edge. Their shared walls with the side strips close the trench
  // at the canal's two open ends.
  extrudeConvex(
    builder,
    [
      { x: left, z: north },
      { x: right, z: north },
      { x: right, z: firstZRight },
      { x: left, z: firstZLeft },
    ],
    bed,
    top,
  );
  extrudeConvex(
    builder,
    [
      { x: left, z: south },
      { x: right, z: south },
      { x: right, z: lastZRight },
      { x: left, z: lastZLeft },
    ],
    bed,
    top,
  );

  // West and east upper fill: each follows the canal's own mitered cut edge,
  // keeping the true offset z (not the centreline z), so a bend and the oblique
  // ends leave no wedge gap between the bank, the end cap and the channel.
  const west: Point2[] = [{ x: left, z: firstZLeft }];
  const east: Point2[] = [{ x: right, z: firstZRight }];
  for (const section of sections) {
    const cut = section.half + CUT_PAST_WATER;
    west.push(offset(section, -cut));
    east.push(offset(section, cut));
  }
  west.push({ x: left, z: lastZLeft });
  east.push({ x: right, z: lastZRight });
  extrudeConvex(builder, west, bed, top);
  extrudeConvex(builder, east, bed, top);

  // The bed below the water plane, joined at every mitered section so the floor
  // never breaks through a bend.
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i]!;
    const b = sections[i + 1]!;
    const cutA = a.half + CUT_PAST_WATER;
    const cutB = b.half + CUT_PAST_WATER;
    const aWest = offset(a, -cutA);
    const aEast = offset(a, cutA);
    const bWest = offset(b, -cutB);
    const bEast = offset(b, cutB);
    orientedQuad(
      builder,
      [aWest.x, bed, aWest.z],
      [aEast.x, bed, aEast.z],
      [bEast.x, bed, bEast.z],
      [bWest.x, bed, bWest.z],
      [0, 1, 0],
    );
  }

  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}
