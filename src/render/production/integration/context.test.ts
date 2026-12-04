/**
 * Contract tests for the outer district composition.
 *
 * These read the data the scene integration will actually consume: a revised
 * plan, the grouped `BuiltMesh[]`, the railway emitted from the revised plan and
 * its protection volumes. They are structural evidence (determinism, land
 * joins, non-overlap, budget, sightline clearance), not a substitute for the
 * integrated neutral/warm capture review.
 */
import { describe, expect, it } from 'vitest';
import { cameraPositionFor } from '../../cameraClearance';
import type { Vec3Like } from '../../cameraClearance';
import { PLATE } from '../../layout';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan } from '../place/district';
import { composeOuterDistrict, outerFootprints, outerRailwayPlan, westStreetJoin } from './context';
import { buildRailwayMeshes, railwayPierStations, railwayProtection } from './railway';

const SOURCE = buildIntegratedPlacePlan();
const COMPOSED = composeOuterDistrict(SOURCE);
/** Draft train roof height over the deck: the railway builder's fixed stack. */
const TRAIN_ROOF_OVER_DECK = 1.64;
/** The inner fields outer work must never touch. */
const INNER_FIELDS = [
  'id',
  'bounds',
  'buildings',
  'streets',
  'publicSpaces',
  'sites',
  'ground',
  'canal',
  'props',
  'vegetation',
  'anchors',
] as const;

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface TrianglePlan {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  material: MaterialKey;
}

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function vertices(meshes: readonly BuiltMesh[]): Point3[] {
  const out: Point3[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      out.push({ x: mesh.positions[i]!, y: mesh.positions[i + 1]!, z: mesh.positions[i + 2]! });
    }
  }
  return out;
}

function planTriangles(meshes: readonly BuiltMesh[]): TrianglePlan[] {
  const out: TrianglePlan[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]! * 3;
      const ib = mesh.indices[i + 1]! * 3;
      const ic = mesh.indices[i + 2]! * 3;
      out.push({
        ax: mesh.positions[ia]!,
        ay: mesh.positions[ia + 1]!,
        az: mesh.positions[ia + 2]!,
        bx: mesh.positions[ib]!,
        by: mesh.positions[ib + 1]!,
        bz: mesh.positions[ib + 2]!,
        cx: mesh.positions[ic]!,
        cy: mesh.positions[ic + 1]!,
        cz: mesh.positions[ic + 2]!,
        material: mesh.material,
      });
    }
  }
  return out;
}

function triangleRect(triangle: TrianglePlan): Rect {
  return {
    x0: Math.min(triangle.ax, triangle.bx, triangle.cx),
    x1: Math.max(triangle.ax, triangle.bx, triangle.cx),
    z0: Math.min(triangle.az, triangle.bz, triangle.cz),
    z1: Math.max(triangle.az, triangle.bz, triangle.cz),
  };
}

/** True when a triangle's whole horizontal extent lies inside `rect`. */
function triangleInRect(triangle: TrianglePlan, rect: Rect): boolean {
  const bounds = triangleRect(triangle);
  return (
    bounds.x0 >= rect.x0 - 1e-6 &&
    bounds.x1 <= rect.x1 + 1e-6 &&
    bounds.z0 >= rect.z0 - 1e-6 &&
    bounds.z1 <= rect.z1 + 1e-6
  );
}

function overlaps(a: Rect, b: Rect, epsilon = 0): boolean {
  return a.x0 < b.x1 - epsilon && a.x1 > b.x0 + epsilon && a.z0 < b.z1 - epsilon && a.z1 > b.z0 + epsilon;
}

function canalExclusion(plan: PlacePlan): Rect {
  const points = plan.canal.points;
  const half = Math.max(...plan.canal.widths, 0) / 2;
  const edge = half + plan.canal.bankWidth + 2.5;
  const min = Math.min(...points.map((p) => p.x)) - edge;
  const max = Math.max(...points.map((p) => p.x)) + edge;
  return { x0: min, x1: max, z0: -70, z1: 75 };
}

/** The actual reserved tower approach from the inner plan, not a copied rect. */
function approachRect(plan: PlacePlan): Rect {
  const patch = plan.ground.patches.find((item) => item.id === 'tower-approach');
  if (patch) return { x0: patch.x0, x1: patch.x1, z0: patch.z0, z1: patch.z1 };
  const tower = plan.background.find((spec) => spec.id === 'nocity-tower');
  const x = tower?.entrance?.x ?? tower?.x ?? 0;
  const z = tower?.entrance?.z ?? 0;
  return { x0: x - 1.15, x1: x + 1.15, z0: z, z1: z + 10.7 };
}

function eyeFor(plan: PlacePlan, id: 'gameplay' | 'overview'): Point3 {
  const anchor = plan.anchors[id];
  if (!anchor) throw new Error(`missing ${id} anchor`);
  return cameraPositionFor({
    target: { x: anchor.target[0], y: anchor.target[1], z: anchor.target[2] },
    yaw: anchor.yaw,
    pitch: anchor.pitch,
    distance: anchor.distance,
  });
}

/** Strict slab test; returns true when the segment enters a box before its end. */
function segmentHitsBox(a: Point3, b: Point3, min: Point3, max: Point3): boolean {
  const dir = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const start = a[axis];
    const delta = dir[axis];
    const low = min[axis];
    const high = max[axis];
    if (Math.abs(delta) < 1e-12) {
      if (start < low || start > high) return false;
      continue;
    }
    let t0 = (low - start) / delta;
    let t1 = (high - start) / delta;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return false;
  }
  return tMax > 1e-6 && tMin < 1 - 1e-6;
}

/** Conservative plan occluders: buildings and background fabric to their roofline. */
function occluders(plan: PlacePlan): { min: Point3; max: Point3 }[] {
  return [...plan.buildings, ...plan.background].map((spec) => ({
    min: { x: spec.x - spec.width / 2, y: 0, z: spec.z - spec.depth / 2 },
    max: { x: spec.x + spec.width / 2, y: Math.max(spec.height, spec.ridge), z: spec.z + spec.depth / 2 },
  }));
}

function trainPoints(plan: PlacePlan): Point3[] {
  const rail = plan.railway;
  const a = rail.points[0]!;
  const b = rail.points[1]!;
  const total = Math.hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / total;
  const dz = (b.z - a.z) / total;
  const centre = rail.trainAt * total;
  const y = rail.deckY + TRAIN_ROOF_OVER_DECK;
  return [-2.4, 0, 2.4].map((offset) => ({
    x: a.x + dx * (centre + offset),
    y,
    z: a.z + dz * (centre + offset),
  }));
}

function visibleFrom(eye: Point3, target: Point3, boxes: readonly { min: Point3; max: Point3 }[]): boolean {
  return !boxes.some((box) => segmentHitsBox(eye, target, box.min, box.max));
}

/** Normalised horizontal screen position for a point under the overview pose. */
function overviewNdcX(plan: PlacePlan, point: Vec3Like): number {
  const eye = eyeFor(plan, 'overview');
  const anchor = plan.anchors.overview!;
  const forward = {
    x: anchor.target[0] - eye.x,
    y: anchor.target[1] - eye.y,
    z: anchor.target[2] - eye.z,
  };
  const length = Math.hypot(forward.x, forward.y, forward.z);
  forward.x /= length;
  forward.y /= length;
  forward.z /= length;
  const right = { x: -forward.z, y: 0, z: forward.x };
  const rightLength = Math.hypot(right.x, right.z);
  right.x /= rightLength;
  right.z /= rightLength;
  const view = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z };
  const depth = view.x * forward.x + view.y * forward.y + view.z * forward.z;
  const lateral = view.x * right.x + view.z * right.z;
  const fov = (42 * Math.PI) / 180;
  const aspect = 16 / 9;
  return lateral / depth / (Math.tan(fov / 2) * aspect);
}

describe('composeOuterDistrict', () => {
  it('is deterministic, side-effect free and returns fresh rail data', () => {
    const sourceBefore = JSON.stringify(SOURCE);
    const first = composeOuterDistrict(SOURCE);
    const second = composeOuterDistrict(SOURCE);

    expect(JSON.stringify(SOURCE)).toBe(sourceBefore);
    expect(first).toEqual(second);
    expect(first.plan).not.toBe(second.plan);
    expect(first.plan.railway).not.toBe(second.plan.railway);
    expect(first.plan.railway.points[0]).not.toBe(second.plan.railway.points[0]);
    expect(first.meshes[0]).not.toBe(second.meshes[0]);
  });

  it('changes only the ambient railway and preserves the tower entrance and inner fields', () => {
    expect(COMPOSED.plan.railway).toEqual(outerRailwayPlan(SOURCE));
    for (const field of INNER_FIELDS) {
      expect(COMPOSED.plan[field]).toEqual(SOURCE[field]);
    }
    expect(COMPOSED.plan.background).toEqual(SOURCE.background);

    const tower = COMPOSED.plan.background.find((spec) => spec.id === 'nocity-tower');
    const sourceTower = SOURCE.background.find((spec) => spec.id === 'nocity-tower');
    expect(tower).toBeDefined();
    expect(tower!.entrance).toEqual(sourceTower!.entrance);
    expect(tower!.x).toBe(sourceTower!.x);
    expect(tower!.z).toBe(sourceTower!.z);
    expect(tower!.width).toBe(sourceTower!.width);
    expect(tower!.depth).toBe(sourceTower!.depth);

    const rail = COMPOSED.plan.railway;
    expect(rail.points[0]!.x).toBeLessThan(tower!.x);
    expect(rail.points[1]!.x).toBeGreaterThan(tower!.x);
    expect(rail.points[0]!.z).toBeCloseTo(tower!.entrance!.z + 3.7, 3);
    expect(rail.deckY).toBeGreaterThan(4);
    expect(rail.deckY).toBeLessThan(tower!.ridge);
  });

  it('emits valid, grounded, grouped geometry within the replaced-context budget', () => {
    expect(COMPOSED.meshes.length).toBeGreaterThan(0);
    for (const mesh of COMPOSED.meshes) {
      expect(builtMeshProblems(mesh)).toEqual([]);
    }

    const all = vertices(COMPOSED.meshes);
    expect(all.length).toBeGreaterThan(0);
    for (const point of all) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
      expect(Number.isFinite(point.z)).toBe(true);
      expect(point.y).toBeGreaterThanOrEqual(-PLATE - 1e-9);
    }

    // Fabric sits at local y 0. Only the west continuation dips a plate below
    // it so the integrator's +PLATE lift lands it flush with the approach.
    const join = westStreetJoin(COMPOSED.plan);
    expect(join).not.toBeNull();
    const below = all.filter((point) => point.y < -1e-9);
    expect(below.length).toBeGreaterThan(0);
    for (const point of below) {
      expect(point.x).toBeGreaterThanOrEqual(join!.footprint.x0 - 1e-6);
      expect(point.x).toBeLessThanOrEqual(join!.footprint.x1 + 1e-6);
      expect(point.z).toBeGreaterThanOrEqual(join!.footprint.z0 - 1e-6);
      expect(point.z).toBeLessThanOrEqual(join!.footprint.z1 + 1e-6);
    }
    expect(Math.min(...all.map((point) => point.y))).toBeCloseTo(-PLATE, 6);
    expect(Math.min(...all.filter((point) => point.y >= 0).map((point) => point.y))).toBeCloseTo(0, 6);

    const triangles = COMPOSED.meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);
    expect(triangles).toBeGreaterThan(500);
    // The removed scene context was 28 full-kit buildings; this stays a few
    // thousand triangles. The original 15000 ceiling is kept, not relaxed.
    expect(triangles).toBeLessThan(15000);

    // Draw budget: one group per material, as before. The fabric uses at most
    // six material groups; the west continuation adds exactly one `paving`
    // group (its carriageway reuses `stone`), so the total ceiling is 7.
    const materials = COMPOSED.meshes.map((mesh) => mesh.material);
    expect(new Set(materials).size).toBe(materials.length);
    expect(materials).toContain('paving');
    expect(materials.filter((material) => material !== 'paving').length).toBeLessThanOrEqual(6);
    expect(COMPOSED.meshes.length).toBeLessThanOrEqual(7);
  });

  it('carries the west street across the setback into the flank outlet', () => {
    const join = westStreetJoin(COMPOSED.plan);
    expect(join).not.toBeNull();
    const cross = COMPOSED.plan.ground.patches.find((patch) => patch.id === 'west-cross-street')!;
    const street = COMPOSED.plan.ground.patches.find((patch) => patch.id === 'west-seam-street')!;
    const walk = COMPOSED.plan.ground.patches.find((patch) => patch.id === 'west-seam-sidewalk')!;
    const bounds = COMPOSED.plan.bounds;

    // The continuation starts at the authored cross-street and inherits its
    // carriageway band from the authored west seam.
    expect(join!.street.x1).toBe(cross.x0);
    expect(join!.street.z0).toBe(street.z0);
    expect(join!.street.z1).toBe(street.z1);
    expect(join!.footprint.x1).toBeLessThan(bounds.x0);
    expect(join!.sidewalks[0]!.z0).toBe(walk.z0);
    expect(join!.sidewalks[0]!.z1).toBe(walk.z1);

    // It spans the full 22 m setback to the western flank front.
    expect(join!.footprint.x0).toBeLessThanOrEqual(bounds.x0 - 22);

    // No plan interior or authored outer mass sits under the paving.
    const blocks = outerFootprints(COMPOSED.plan);
    const insideBounds: Rect = { x0: bounds.x0, x1: bounds.x1, z0: bounds.z0, z1: bounds.z1 };
    for (const rect of [join!.street, ...join!.sidewalks]) {
      expect(overlaps(rect, insideBounds)).toBe(false);
      for (const block of blocks) expect(overlaps(rect, block)).toBe(false);
    }

    // The join exactly fills the opening between the near-block faces.
    const flanks = blocks.filter((block) => block.x1 > join!.footprint.x0 && block.x0 < join!.footprint.x1);
    expect(flanks.some((block) => Math.abs(block.z1 - join!.footprint.z0) < 1e-6)).toBe(true);
    expect(flanks.some((block) => Math.abs(block.z0 - join!.footprint.z1) < 1e-6)).toBe(true);
    expect(join!.sidewalks.some((rect) => rect.z1 === street.z0)).toBe(true);
    expect(join!.sidewalks.some((rect) => rect.z0 === street.z1)).toBe(true);

    // Emitted geometry: stone carriageway and paving footways actually occupy
    // the join, and after the production plate lift their tops match the
    // approach (walk `PLATE`, street `PLATE - 0.02`).
    const triangles = planTriangles(COMPOSED.meshes);
    const ys = (triangle: TrianglePlan): number[] => [triangle.ay, triangle.by, triangle.cy];
    const xs = (triangle: TrianglePlan): number[] => [triangle.ax, triangle.bx, triangle.cx];
    const zs = (triangle: TrianglePlan): number[] => [triangle.az, triangle.bz, triangle.cz];

    const streetTriangles = triangles.filter(
      (triangle) => triangle.material === 'stone' && triangleInRect(triangle, join!.street),
    );
    expect(streetTriangles.length).toBeGreaterThan(0);
    expect(Math.min(...streetTriangles.flatMap(xs))).toBeCloseTo(join!.street.x0, 6);
    expect(Math.max(...streetTriangles.flatMap(xs))).toBeCloseTo(join!.street.x1, 6);
    expect(Math.max(...streetTriangles.flatMap(ys)) + PLATE).toBeCloseTo(PLATE - 0.02, 6);
    expect(Math.min(...streetTriangles.flatMap(ys)) + PLATE).toBeCloseTo(0, 6);

    // Both footways are emitted, and each band is sampled inside its own rect
    // within the join rather than any paving anywhere in the mesh.
    expect(join!.sidewalks).toHaveLength(2);
    for (const band of join!.sidewalks) {
      const bandTriangles = triangles.filter(
        (triangle) => triangle.material === 'paving' && triangleInRect(triangle, band),
      );
      expect(bandTriangles.length).toBeGreaterThan(0);
      expect(Math.min(...bandTriangles.flatMap(xs))).toBeCloseTo(join!.footprint.x0, 6);
      expect(Math.max(...bandTriangles.flatMap(xs))).toBeCloseTo(join!.footprint.x1, 6);
      expect(Math.min(...bandTriangles.flatMap(zs))).toBeCloseTo(band.z0, 6);
      expect(Math.max(...bandTriangles.flatMap(zs))).toBeCloseTo(band.z1, 6);
      expect(Math.max(...bandTriangles.flatMap(ys)) + PLATE).toBeCloseTo(PLATE, 6);
      expect(Math.min(...bandTriangles.flatMap(ys)) + PLATE).toBeCloseTo(0, 6);
    }

    // Combined with the authored cross-street and seam, the street surface is
    // continuous from the flank face to the plan edge.
    const coverage = [
      { x0: join!.street.x0, x1: join!.street.x1 },
      { x0: cross.x0, x1: cross.x1 },
      { x0: street.x0, x1: street.x1 },
    ].sort((a, b) => a.x0 - b.x0);
    expect(cross.z0).toBeLessThanOrEqual(street.z0);
    expect(cross.z1).toBeGreaterThanOrEqual(street.z1);
    for (let index = 1; index < coverage.length; index++) {
      expect(coverage[index]!.x0).toBeLessThanOrEqual(coverage[index - 1]!.x1 + 1e-6);
    }
    expect(coverage[0]!.x0).toBeLessThanOrEqual(bounds.x0 - 22 + 1e-6);
    expect(coverage[coverage.length - 1]!.x1).toBeGreaterThanOrEqual(bounds.x0 - 1e-6);
  });

  it('leaves the west outlet plain when the authored seam cannot carry a join', () => {
    type Patch = (typeof COMPOSED.plan.ground.patches)[number];
    const withPatches = (transform: (patch: Patch) => Patch | null): PlacePlan => {
      const patches: Patch[] = [];
      for (const patch of COMPOSED.plan.ground.patches) {
        const next = transform(patch);
        if (next) patches.push(next);
      }
      return { ...COMPOSED.plan, ground: { ...COMPOSED.plan.ground, patches } };
    };

    // Absent authored cross-street: no join, no paving group and no sub-plate
    // slab, so the outlet falls back to the plain fabric edge.
    const withoutCross = withPatches((patch) => (patch.id === 'west-cross-street' ? null : patch));
    expect(westStreetJoin(withoutCross)).toBeNull();
    const noCross = composeOuterDistrict(withoutCross);
    expect(noCross.meshes.map((mesh) => mesh.material)).not.toContain('paving');
    for (const point of vertices(noCross.meshes)) {
      expect(point.y).toBeGreaterThanOrEqual(-1e-9);
    }

    // Absent authored seam street: the same null fallback.
    const withoutStreet = withPatches((patch) => (patch.id === 'west-seam-street' ? null : patch));
    expect(westStreetJoin(withoutStreet)).toBeNull();

    // No positive width: a cross-street whose west edge already reaches the far
    // flank terminus cannot bridge a gap, so the join is rejected.
    const flushCross = withPatches((patch) =>
      patch.id === 'west-cross-street' ? { ...patch, x0: COMPOSED.plan.bounds.x0 - 30 } : patch,
    );
    expect(westStreetJoin(flushCross)).toBeNull();

    // Degenerate footways: a seam street flush with both flank faces leaves no
    // positive-width sidewalk band, so only the carriageway is emitted.
    const flushStreet = withPatches((patch) => (patch.id === 'west-seam-street' ? { ...patch, z0: 0, z1: 8 } : patch));
    const degenerate = westStreetJoin(flushStreet);
    expect(degenerate).not.toBeNull();
    expect(degenerate!.sidewalks).toHaveLength(0);
    expect(degenerate!.street.z0).toBe(0);
    expect(degenerate!.street.z1).toBe(8);
    const degenerateMeshes = composeOuterDistrict(flushStreet).meshes;
    expect(degenerateMeshes.map((mesh) => mesh.material)).not.toContain('paving');
    const carriageway = planTriangles(degenerateMeshes).filter(
      (triangle) => triangle.material === 'stone' && triangleInRect(triangle, degenerate!.street),
    );
    expect(carriageway.length).toBeGreaterThan(0);
    const carriagewayXs = carriageway.flatMap((triangle) => [triangle.ax, triangle.bx, triangle.cx]);
    expect(Math.min(...carriagewayXs)).toBeCloseTo(degenerate!.street.x0, 6);
    expect(Math.max(...carriagewayXs)).toBeCloseTo(degenerate!.street.x1, 6);
  });

  it('keeps outer fabric outside the inner district, sites and the canal sight line', () => {
    const bounds = COMPOSED.plan.bounds;
    const canal = canalExclusion(COMPOSED.plan);
    for (const point of vertices(COMPOSED.meshes)) {
      const insideBounds = point.x > bounds.x0 && point.x < bounds.x1 && point.z > bounds.z0 && point.z < bounds.z1;
      expect(insideBounds).toBe(false);
    }

    for (const triangle of planTriangles(COMPOSED.meshes)) {
      const rect = triangleRect(triangle);
      expect(overlaps(rect, canal)).toBe(false);
      for (const site of COMPOSED.plan.sites) {
        expect(overlaps(rect, site)).toBe(false);
      }
    }
  });

  it('supports the elevated deck and keeps piers out of the tower approach and sites', () => {
    const rail = COMPOSED.plan.railway;
    const approach = approachRect(COMPOSED.plan);
    const stations = railwayPierStations(COMPOSED.plan);
    expect(stations.length).toBe(3);
    for (const station of stations) {
      const pier: Rect = { x0: station.x - 0.3, x1: station.x + 0.3, z0: station.z - 0.7, z1: station.z + 0.7 };
      expect(overlaps(pier, approach)).toBe(false);
      for (const site of COMPOSED.plan.sites) {
        expect(overlaps(pier, site)).toBe(false);
      }
    }

    const volumes = railwayProtection(COMPOSED.plan);
    const deck = volumes.find((volume) => volume.id === 'railway-deck');
    expect(deck).toBeDefined();
    expect(deck!.min.y).toBeCloseTo(rail.deckY - 0.38, 6);
    expect(deck!.min.y).toBeGreaterThan(6);
    expect(deck!.max.y).toBeCloseTo(rail.deckY + TRAIN_ROOF_OVER_DECK, 6);
    for (const volume of volumes) {
      if (!volume.id?.startsWith('railway-pier-')) continue;
      expect(volume.min.y).toBeCloseTo(0, 6);
      expect(volume.max.y).toBeLessThanOrEqual(deck!.min.y + 1e-9);
    }

    const meshes = buildRailwayMeshes(COMPOSED.plan);
    const all = vertices(meshes);
    expect(Math.min(...all.map((point) => point.y))).toBeCloseTo(0, 6);
    expect(Math.max(...all.map((point) => point.y))).toBeCloseTo(rail.deckY + TRAIN_ROOF_OVER_DECK, 2);

    // The whole static train sits on the supported path, not past either abutment.
    const total = Math.hypot(rail.points[1]!.x - rail.points[0]!.x, rail.points[1]!.z - rail.points[0]!.z);
    const centre = rail.trainAt * total;
    expect(centre - 3).toBeGreaterThanOrEqual(0);
    expect(centre + 3).toBeLessThanOrEqual(total);
  });

  it('keeps the train out of the overview central third and legible from the opening', () => {
    for (const point of trainPoints(COMPOSED.plan)) {
      expect(overviewNdcX(COMPOSED.plan, point)).toBeGreaterThan(1 / 3);
    }

    const boxes = occluders(COMPOSED.plan);
    for (const id of ['gameplay', 'overview'] as const) {
      const eye = eyeFor(COMPOSED.plan, id);
      const visible = trainPoints(COMPOSED.plan).filter((point) => visibleFrom(eye, point, boxes));
      expect(visible.length).toBeGreaterThanOrEqual(2);
    }
  });
});
