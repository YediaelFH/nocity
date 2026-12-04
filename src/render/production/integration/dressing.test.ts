/**
 * Dressing invariants for the flagged production district.
 *
 * These tests consume the plan returned by `buildIntegratedPlacePlan()` and
 * re-derive every exclusion independently: the frontage sightline band,
 * entrance clearances, the expanded tower approach, room foci, the canal
 * water/banks per segment, both crossings, reserved sites, and building
 * footprints. They also pin canopy variety, cluster budgets, bounds, material
 * reuse and the 1.6 m frontage circulation strip.
 *
 * The design's Property 1 is about `buildPlaceComposition` and reserved-site
 * preservation, not this module, so no fast-check property is claimed here.
 * Determinism is asserted directly on two independent plan builds.
 */
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { BuildingSpec, MaterialKey, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan } from '../place/district';
import { DRESSING_BUDGETS, buildDressingMeshes, dressingCanopies, dressingClusters } from './dressing';
import type { DressingCluster } from './dressing';

const EPS = 1e-9;
const BAND = { x0: -29, z0: 0, x1: 13, z1: 5.0 } as const;

/** The only material families this module is allowed to reuse. */
const ALLOWED_MATERIALS: ReadonlySet<MaterialKey> = new Set<MaterialKey>([
  'stone',
  'timber',
  'metal',
  'roof',
  'soil',
  'canopyDeep',
  'flowerWhite',
]);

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

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 - EPS && a.x1 > b.x0 + EPS && a.z0 < b.z1 - EPS && a.z1 > b.z0 + EPS;
}

function buildingRect(spec: BuildingSpec): Rect {
  return {
    x0: spec.x - spec.width / 2,
    z0: spec.z - spec.depth / 2,
    x1: spec.x + spec.width / 2,
    z1: spec.z + spec.depth / 2,
  };
}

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

function approachRect(plan: PlacePlan): Rect {
  const patch = plan.ground.patches.find((candidate) => candidate.id === 'tower-approach');
  expect(patch).toBeDefined();
  return { x0: patch!.x0, z0: patch!.z0, x1: patch!.x1, z1: patch!.z1 };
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

function segmentRectGap(segment: CanalSegment, rect: Rect): number {
  if (segmentHitsRect(segment, rect)) return 0;
  let best = Math.min(pointRectDistance(segment.ax, segment.az, rect), pointRectDistance(segment.bx, segment.bz, rect));
  for (const corner of [
    { x: rect.x0, z: rect.z0 },
    { x: rect.x1, z: rect.z0 },
    { x: rect.x1, z: rect.z1 },
    { x: rect.x0, z: rect.z1 },
  ]) {
    best = Math.min(best, pointSegmentDistance(corner.x, corner.z, segment));
  }
  return best;
}

function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0);
  return Math.hypot(dx, dz);
}

function clusterRect(cluster: DressingCluster): Rect {
  return { x0: cluster.x0, z0: cluster.z0, x1: cluster.x1, z1: cluster.z1 };
}

function triangleTotal(plan: PlacePlan): number {
  return buildDressingMeshes(plan).reduce((total, mesh) => total + mesh.indices.length / 3, 0);
}

interface FrontFace {
  id: string;
  facing: 0 | 1 | 2 | 3;
  /** The face coordinate along the outward axis. */
  line: number;
  /** Lateral extent of the face, in the other plan axis. */
  lo: number;
  hi: number;
}

function frontFaces(plan: PlacePlan): FrontFace[] {
  return [...plan.buildings, ...plan.background].map((spec) => {
    switch (spec.facing) {
      case 0:
        return {
          id: spec.id,
          facing: 0,
          line: spec.z - spec.depth / 2,
          lo: spec.x - spec.width / 2,
          hi: spec.x + spec.width / 2,
        };
      case 1:
        return {
          id: spec.id,
          facing: 1,
          line: spec.x + spec.width / 2,
          lo: spec.z - spec.depth / 2,
          hi: spec.z + spec.depth / 2,
        };
      case 3:
        return {
          id: spec.id,
          facing: 3,
          line: spec.x - spec.width / 2,
          lo: spec.z - spec.depth / 2,
          hi: spec.z + spec.depth / 2,
        };
      case 2:
      default:
        return {
          id: spec.id,
          facing: 2,
          line: spec.z + spec.depth / 2,
          lo: spec.x - spec.width / 2,
          hi: spec.x + spec.width / 2,
        };
    }
  });
}

/**
 * Clear width from a cluster to a frontage face, along the outward normal.
 * `null` means the furniture is beside or behind that face, so it cannot block
 * the frontage's circulation.
 */
function frontageGap(cluster: DressingCluster, face: FrontFace): number | null {
  const rect = clusterRect(cluster);
  switch (face.facing) {
    case 0:
      if (rect.x1 <= face.lo - EPS || rect.x0 >= face.hi + EPS) return null;
      if (rect.z1 <= face.line + EPS) return Math.max(0, face.line - rect.z1);
      if (rect.z0 >= face.line - EPS) return null;
      return 0;
    case 1:
      if (rect.z1 <= face.lo - EPS || rect.z0 >= face.hi + EPS) return null;
      if (rect.x0 >= face.line - EPS) return Math.max(0, rect.x0 - face.line);
      if (rect.x1 <= face.line + EPS) return null;
      return 0;
    case 3:
      if (rect.z1 <= face.lo - EPS || rect.z0 >= face.hi + EPS) return null;
      if (rect.x1 <= face.line + EPS) return Math.max(0, face.line - rect.x1);
      if (rect.x0 >= face.line - EPS) return null;
      return 0;
    case 2:
    default:
      if (rect.x1 <= face.lo - EPS || rect.x0 >= face.hi + EPS) return null;
      if (rect.z0 >= face.line - EPS) return Math.max(0, rect.z0 - face.line);
      if (rect.z1 <= face.line + EPS) return null;
      return 0;
  }
}

describe('dressingCanopies', () => {
  it('is deterministic across independent plan builds', () => {
    expect(dressingCanopies(buildIntegratedPlacePlan())).toEqual(dressingCanopies(buildIntegratedPlacePlan()));
  });

  it('publishes the reviewed bounded canopy set with unique ids and finite values', () => {
    const canopies = dressingCanopies(buildIntegratedPlacePlan());
    expect(canopies).toHaveLength(14);
    expect(canopies.length).toBeLessThanOrEqual(DRESSING_BUDGETS.canopyLimit);
    expect(new Set(canopies.map((canopy) => canopy.id)).size).toBe(canopies.length);
    for (const canopy of canopies) {
      expect(Number.isFinite(canopy.x)).toBe(true);
      expect(Number.isFinite(canopy.z)).toBe(true);
      expect(Number.isFinite(canopy.height)).toBe(true);
      expect(canopy.height).toBeGreaterThan(0);
      expect(Number.isFinite(canopy.yaw)).toBe(true);
    }
  });

  it('varies silhouette, height and kind, and keeps every crown 1.2 m apart', () => {
    const canopies = dressingCanopies(buildIntegratedPlacePlan());
    const tall = canopies.filter((canopy) => canopy.kind !== 'shrub');
    const shrubs = canopies.filter((canopy) => canopy.kind === 'shrub');

    for (const canopy of tall) {
      expect(canopy.height).toBeGreaterThanOrEqual(DRESSING_BUDGETS.tallCanopyMin - EPS);
      expect(canopy.height).toBeLessThanOrEqual(DRESSING_BUDGETS.tallCanopyMax + EPS);
    }
    for (const canopy of shrubs) {
      expect(canopy.height).toBeLessThanOrEqual(DRESSING_BUDGETS.lowCanopyMax + EPS);
    }

    const tallHeights = new Set(tall.map((canopy) => canopy.height));
    expect(tallHeights.size).toBeGreaterThanOrEqual(3);
    expect(tall.some((canopy) => canopy.kind === 'tree')).toBe(true);
    expect(tall.some((canopy) => canopy.kind === 'blossom')).toBe(true);

    // Yaw families: 45-degree buckets, so deliberately varied poses show up.
    const yawFamilies = new Set(canopies.map((canopy) => Math.round(canopy.yaw / 45) % 8));
    expect(yawFamilies.size).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < canopies.length; i++) {
      for (let j = i + 1; j < canopies.length; j++) {
        const a = canopies[i]!;
        const b = canopies[j]!;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(DRESSING_BUDGETS.canopySpacing - EPS);
      }
    }
  });

  it('keeps the frontage sightline band at or below 2.6 m', () => {
    for (const canopy of dressingCanopies(buildIntegratedPlacePlan())) {
      if (insideRect(BAND, canopy.x, canopy.z)) {
        expect(canopy.height).toBeLessThanOrEqual(DRESSING_BUDGETS.lowCanopyMax + EPS);
      }
    }
  });

  it('keeps every canopy at least 2.0 m from every entrance or front face centre', () => {
    const plan = buildIntegratedPlacePlan();
    const anchors = [...plan.buildings, ...plan.background].map(frontFaceCentre);
    expect(anchors.length).toBeGreaterThan(10);
    for (const canopy of dressingCanopies(plan)) {
      for (const anchor of anchors) {
        expect(Math.hypot(canopy.x - anchor.x, canopy.z - anchor.z)).toBeGreaterThanOrEqual(
          DRESSING_BUDGETS.entranceClearance - EPS,
        );
      }
    }
  });

  it('keeps the tower approach and its 0.8 m expansion completely clear', () => {
    const plan = buildIntegratedPlacePlan();
    const approach = approachRect(plan);
    expect(approach.x0).toBeCloseTo(11.55, 9);
    expect(approach.x1).toBeCloseTo(13.85, 9);
    for (const canopy of dressingCanopies(plan)) {
      expect(insideRect(approach, canopy.x, canopy.z, DRESSING_BUDGETS.approachPad)).toBe(false);
    }
  });

  it('only allows low planting inside a room focus radius plus 1.0 m', () => {
    const plan = buildIntegratedPlacePlan();
    const focuses = plan.publicSpaces.flatMap((space) => (space.focus ? [space.focus] : []));
    expect(focuses.length).toBe(4);
    for (const canopy of dressingCanopies(plan)) {
      for (const focus of focuses) {
        const distance = Math.hypot(canopy.x - focus.x, canopy.z - focus.z);
        if (distance <= focus.radius + DRESSING_BUDGETS.focusPad + EPS) {
          expect(canopy.height).toBeLessThanOrEqual(DRESSING_BUDGETS.lowCanopyMax + EPS);
        }
      }
    }
  });

  it('keeps water, banks and both crossings clear on every canal segment', () => {
    const plan = buildIntegratedPlacePlan();
    const segments = canalSegments(plan);
    expect(segments.length).toBe(plan.canal.points.length - 1);
    expect(plan.canal.bankWidth).toBeGreaterThan(0);

    for (const canopy of dressingCanopies(plan)) {
      for (const segment of segments) {
        expect(pointSegmentDistance(canopy.x, canopy.z, segment)).toBeGreaterThan(
          segment.half + plan.canal.bankWidth + EPS,
        );
      }
      for (const crossing of plan.ground.crossings) {
        expect(pointRectDistance(canopy.x, canopy.z, crossing)).toBeGreaterThan(EPS);
      }
    }
  });

  it('never plants inside a reserved site or a building footprint', () => {
    const plan = buildIntegratedPlacePlan();
    expect(plan.sites).toHaveLength(2);
    const footprints = [...plan.buildings, ...plan.background].map(buildingRect);
    expect(footprints.length).toBeGreaterThan(20);
    for (const canopy of dressingCanopies(plan)) {
      for (const site of plan.sites) {
        expect(insideRect(site, canopy.x, canopy.z)).toBe(false);
      }
      for (const footprint of footprints) {
        expect(insideRect(footprint, canopy.x, canopy.z)).toBe(false);
      }
    }
  });

  it('keeps every canopy inside the plan bounds', () => {
    const plan = buildIntegratedPlacePlan();
    for (const canopy of dressingCanopies(plan)) {
      expect(canopy.x).toBeGreaterThanOrEqual(plan.bounds.x0 - EPS);
      expect(canopy.x).toBeLessThanOrEqual(plan.bounds.x1 + EPS);
      expect(canopy.z).toBeGreaterThanOrEqual(plan.bounds.z0 - EPS);
      expect(canopy.z).toBeLessThanOrEqual(plan.bounds.z1 + EPS);
    }
  });
});

describe('buildDressingMeshes', () => {
  it('is deterministic across independent plan builds, clusters included', () => {
    expect(buildDressingMeshes(buildIntegratedPlacePlan())).toEqual(buildDressingMeshes(buildIntegratedPlacePlan()));
    expect(dressingClusters(buildIntegratedPlacePlan())).toEqual(dressingClusters(buildIntegratedPlacePlan()));
  });

  it('publishes four reviewed clusters with unique ids and real reasons', () => {
    const clusters = dressingClusters(buildIntegratedPlacePlan());
    expect(clusters).toHaveLength(4);
    expect(clusters.length).toBeLessThanOrEqual(DRESSING_BUDGETS.clusterLimit);
    expect(new Set(clusters.map((cluster) => cluster.id)).size).toBe(clusters.length);
    expect(new Set(clusters.map((cluster) => cluster.reason))).toEqual(
      new Set(['cafe-terrace', 'fountain-pocket', 'canal-promenade', 'south-garden']),
    );
    for (const cluster of clusters) {
      expect(cluster.x1).toBeGreaterThan(cluster.x0);
      expect(cluster.z1).toBeGreaterThan(cluster.z0);
      expect(insideRect(clusterRect(cluster), cluster.x, cluster.z)).toBe(true);
    }
  });

  it('stays under the triangle budget and inside the plan bounds', () => {
    const plan = buildIntegratedPlacePlan();
    const meshes = buildDressingMeshes(plan);
    expect(meshes.length).toBeGreaterThan(0);

    let triangles = 0;
    for (const mesh of meshes) {
      expect(builtMeshProblems(mesh)).toEqual([]);
      expect(ALLOWED_MATERIALS.has(mesh.material)).toBe(true);
      triangles += mesh.indices.length / 3;
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const x = mesh.positions[i]!;
        const y = mesh.positions[i + 1]!;
        const z = mesh.positions[i + 2]!;
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
        expect(Number.isFinite(z)).toBe(true);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeGreaterThanOrEqual(plan.bounds.x0 - EPS);
        expect(x).toBeLessThanOrEqual(plan.bounds.x1 + EPS);
        expect(z).toBeGreaterThanOrEqual(plan.bounds.z0 - EPS);
        expect(z).toBeLessThanOrEqual(plan.bounds.z1 + EPS);
      }
    }
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(DRESSING_BUDGETS.triangleLimit);
    expect(triangles).toBe(triangleTotal(plan));
  });

  it('keeps every cluster clear of water, banks, crossings, sites, fabric and the tower approach', () => {
    const plan = buildIntegratedPlacePlan();
    const segments = canalSegments(plan);
    const approach = approachRect(plan);
    const footprints = [...plan.buildings, ...plan.background].map(buildingRect);

    for (const cluster of dressingClusters(plan)) {
      const rect = clusterRect(cluster);
      for (const segment of segments) {
        expect(segmentRectGap(segment, rect)).toBeGreaterThan(segment.half + plan.canal.bankWidth + EPS);
      }
      for (const crossing of plan.ground.crossings) {
        expect(rectsOverlap(rect, crossing)).toBe(false);
      }
      for (const site of plan.sites) {
        expect(rectsOverlap(rect, site)).toBe(false);
      }
      for (const footprint of footprints) {
        expect(rectsOverlap(rect, footprint)).toBe(false);
      }
      expect(rectsOverlap(rect, approach)).toBe(false);
    }
  });

  it('keeps all furniture outside every room focus plus 1.0 m', () => {
    const plan = buildIntegratedPlacePlan();
    const focuses = plan.publicSpaces.flatMap((space) => (space.focus ? [space.focus] : []));
    for (const mesh of buildDressingMeshes(plan)) {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const x = mesh.positions[i]!;
        const z = mesh.positions[i + 2]!;
        for (const focus of focuses) {
          expect(Math.hypot(x - focus.x, z - focus.z)).toBeGreaterThan(focus.radius + DRESSING_BUDGETS.focusPad + EPS);
        }
      }
    }
  });

  it('leaves at least 1.6 m circulation in front of every frontage face', () => {
    const plan = buildIntegratedPlacePlan();
    const faces = frontFaces(plan);
    const clusters = dressingClusters(plan);
    let checked = 0;

    for (const cluster of clusters) {
      for (const face of faces) {
        const gap = frontageGap(cluster, face);
        if (gap === null) continue;
        checked += 1;
        expect(gap).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
      }
    }
    expect(checked).toBeGreaterThan(0);

    const cafe = plan.buildings.find((spec) => spec.style === 'cafe');
    expect(cafe).toBeDefined();
    const cafeFace = faces.find((face) => face.id === cafe!.id);
    const cafeCluster = clusters.find((cluster) => cluster.reason === 'cafe-terrace');
    expect(cafeFace).toBeDefined();
    expect(cafeCluster).toBeDefined();
    const cafeGap = frontageGap(cafeCluster!, cafeFace!);
    expect(cafeGap).not.toBeNull();
    expect(cafeGap!).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    expect(cafeGap!).toBeLessThan(2.5);
  });

  it('places each cluster beside its named place', () => {
    const plan = buildIntegratedPlacePlan();
    const clusters = dressingClusters(plan);
    const byReason = new Map(clusters.map((cluster) => [cluster.reason, cluster]));

    const cafe = plan.buildings.find((spec) => spec.style === 'cafe');
    expect(cafe).toBeDefined();
    const cafeCluster = byReason.get('cafe-terrace');
    expect(cafeCluster).toBeDefined();
    expect(rectGap(clusterRect(cafeCluster!), buildingRect(cafe!))).toBeGreaterThanOrEqual(
      DRESSING_BUDGETS.circulation - EPS,
    );
    expect(rectGap(clusterRect(cafeCluster!), buildingRect(cafe!))).toBeLessThan(2.5);

    const pocket = plan.publicSpaces.find((space) => space.id === 'corner-pocket');
    expect(pocket?.focus).toBeDefined();
    const fountain = byReason.get('fountain-pocket');
    expect(fountain).toBeDefined();
    expect(Math.hypot(fountain!.x - pocket!.focus!.x, fountain!.z - pocket!.focus!.z)).toBeLessThanOrEqual(4.5);
    expect(fountain!.z0).toBeGreaterThan(pocket!.focus!.z + pocket!.focus!.radius);

    const promenade = byReason.get('canal-promenade');
    expect(promenade).toBeDefined();
    const clearances = canalSegments(plan).map(
      (segment) => segmentRectGap(segment, clusterRect(promenade!)) - (segment.half + plan.canal.bankWidth),
    );
    const nearestBank = Math.min(...clearances);
    expect(nearestBank).toBeGreaterThan(0);
    expect(nearestBank).toBeLessThan(2);

    const garden = plan.publicSpaces.find((space) => space.id === 'south-garden');
    expect(garden).toBeDefined();
    const gardenCluster = byReason.get('south-garden');
    expect(gardenCluster).toBeDefined();
    const gardenRect = clusterRect(gardenCluster!);
    expect(gardenRect.x0).toBeGreaterThanOrEqual(garden!.x0 - EPS);
    expect(gardenRect.x1).toBeLessThanOrEqual(garden!.x1 + EPS);
    expect(gardenRect.z0).toBeGreaterThanOrEqual(garden!.z0 - EPS);
    expect(gardenRect.z1).toBeLessThanOrEqual(garden!.z1 + EPS);
  });
});
