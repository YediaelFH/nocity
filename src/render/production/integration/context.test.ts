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
import { builtMeshProblems } from '../contract';
import type { BuiltMesh, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan } from '../place/district';
import { composeOuterDistrict, outerRailwayPlan } from './context';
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
  az: number;
  bx: number;
  bz: number;
  cx: number;
  cz: number;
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
        az: mesh.positions[ia + 2]!,
        bx: mesh.positions[ib]!,
        bz: mesh.positions[ib + 2]!,
        cx: mesh.positions[ic]!,
        cz: mesh.positions[ic + 2]!,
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
      expect(point.y).toBeGreaterThanOrEqual(-1e-9);
    }
    expect(Math.min(...all.map((point) => point.y))).toBeCloseTo(0, 6);

    const triangles = COMPOSED.meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);
    expect(triangles).toBeGreaterThan(500);
    // The removed scene context was 28 full-kit buildings; this is a few
    // thousand triangles and at most one draw group per material.
    expect(triangles).toBeLessThan(15000);
    expect(COMPOSED.meshes.length).toBeLessThanOrEqual(6);
    const materials = COMPOSED.meshes.map((mesh) => mesh.material);
    expect(new Set(materials).size).toBe(materials.length);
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
