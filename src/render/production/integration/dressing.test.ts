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
import { GAMEPLAY, builtMeshProblems } from '../contract';
import type { BuildingSpec, MaterialKey, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from '../place/district';
import { assignNoteSites, noteBuildingSpec } from '../place/noteSites';
import {
  CANOPY_SCENE_POLICY,
  DRESSING_BUDGETS,
  buildDressingMeshes,
  canopyRendersAtSceneEye,
  dressingCanopies,
  dressingClusters,
  dressingFigures,
  renderedCanopyHeight,
} from './dressing';
import type { DressingCluster, DressingFigure, MarketStallFunction } from './dressing';

const EPS = 1e-9;
const BAND = { x0: -29, z0: 0, x1: 13, z1: 5.0 } as const;

/** The only material families this module is allowed to reuse. */
const ALLOWED_MATERIALS: ReadonlySet<MaterialKey> = new Set<MaterialKey>([
  'stone',
  'timber',
  'metal',
  'roof',
  'cloth',
  'soil',
  'canopyDeep',
  'flowerWhite',
  'paintedWood',
  'sign',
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

function figureRect(figure: DressingFigure): Rect {
  return { x0: figure.x0, z0: figure.z0, x1: figure.x1, z1: figure.z1 };
}

function marketClusters(plan: PlacePlan): DressingCluster[] {
  return dressingClusters(plan).filter((cluster) => cluster.reason === 'market-promenade');
}

function plazaEdge(plan: PlacePlan): DressingCluster[] {
  return dressingClusters(plan).filter((cluster) => cluster.reason === 'plaza-edge');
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

/** Re-derive the 1.6 m clear strip outward from every frontage face. */
function frontageLanes(plan: PlacePlan): Rect[] {
  const clearance = DRESSING_BUDGETS.circulation;
  return frontFaces(plan).map((face) => {
    switch (face.facing) {
      case 0:
        return { x0: face.lo, x1: face.hi, z0: face.line - clearance, z1: face.line };
      case 1:
        return { x0: face.line, x1: face.line + clearance, z0: face.lo, z1: face.hi };
      case 3:
        return { x0: face.line - clearance, x1: face.line, z0: face.lo, z1: face.hi };
      case 2:
      default:
        return { x0: face.lo, x1: face.hi, z0: face.line, z1: face.line + clearance };
    }
  });
}

describe('baseline and composed dressing isolation', () => {
  it('keeps the legacy cluster and canopy tables for the non-composed plan', () => {
    const baseline = buildPlacePlan();
    const composed = buildIntegratedPlacePlan();
    const legacy = dressingClusters(baseline);
    const inner = dressingClusters(composed);

    // The baseline keeps its four market stalls and three plaza beds; the
    // composed plan has one near-side row and no beds.
    expect(legacy).toHaveLength(16);
    expect(inner).toHaveLength(13);
    expect(legacy.map((cluster) => cluster.id)).toContain('dressing-plaza-bed-market');
    expect(inner.map((cluster) => cluster.id)).not.toContain('dressing-plaza-bed-market');
    expect(legacy.some((cluster) => cluster.id === 'dressing-market-stall-pocket')).toBe(true);
    expect(inner.some((cluster) => cluster.id === 'dressing-market-stall-pocket')).toBe(false);

    const legacyFountain = legacy.find((cluster) => cluster.id === 'dressing-fountain-pocket')!;
    expect([legacyFountain.x, legacyFountain.z]).toEqual([9.7, 7.3]);
    const innerFountain = inner.find((cluster) => cluster.id === 'dressing-fountain-pocket')!;
    expect([innerFountain.x, innerFountain.z]).toEqual([11, 12.5]);

    const legacyCanopy = dressingCanopies(baseline).find((canopy) => canopy.id === 'canopy-plaza-east')!;
    expect([legacyCanopy.x, legacyCanopy.z]).toEqual([12.9, 7.6]);
    const innerCanopy = dressingCanopies(composed).find((canopy) => canopy.id === 'canopy-plaza-east')!;
    // The composed accent sits south of the pocket-to-canal walking band, not
    // in it: the walk from the pocket room to the promenade stays clear.
    expect([innerCanopy.x, innerCanopy.z]).toEqual([13.2, 13.6]);

    // Figures follow the same split: legacy market figures stay west, the
    // composed row follows the south footway.
    const legacyVendor = dressingFigures(baseline).find((figure) => figure.id === 'figure-market-vendor')!;
    expect([legacyVendor.x, legacyVendor.z]).toEqual([-21.5, 9.75]);
    const innerVendor = dressingFigures(composed).find((figure) => figure.id === 'figure-market-vendor')!;
    expect([innerVendor.x, innerVendor.z]).toEqual([-0.2, 11.8]);

    expect(buildDressingMeshes(baseline)).not.toEqual(buildDressingMeshes(composed));
  });

  it('keeps repeated baseline builds independent of the composed tables', () => {
    expect(dressingClusters(buildPlacePlan())).toEqual(dressingClusters(buildPlacePlan()));
    expect(dressingCanopies(buildPlacePlan())).toEqual(dressingCanopies(buildPlacePlan()));
  });
});

describe('dressingCanopies', () => {
  it('is deterministic across independent plan builds', () => {
    expect(dressingCanopies(buildIntegratedPlacePlan())).toEqual(dressingCanopies(buildIntegratedPlacePlan()));
  });

  it('publishes the reviewed bounded canopy set with unique ids and finite values', () => {
    const canopies = dressingCanopies(buildIntegratedPlacePlan());
    expect(canopies).toHaveLength(15);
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
        expect(renderedCanopyHeight(canopy)).toBeLessThanOrEqual(DRESSING_BUDGETS.lowCanopyMax + EPS);
      }
    }
  });

  it('places the taller silhouette experiment inside the real scene clamp and outside the eye keep-out', () => {
    const plan = buildIntegratedPlacePlan();
    const specimen = dressingCanopies(plan).find((canopy) => canopy.id === 'shrub-townhouse-column');
    expect(specimen).toBeDefined();
    expect(specimen!.kind).toBe('shrub');

    // The authored height survives the scene clamp unchanged: this is a real
    // rendered specimen, not a value silently cut to 3 m.
    expect(specimen!.height).toBeGreaterThan(DRESSING_BUDGETS.lowCanopyMax - 0.2);
    expect(renderedCanopyHeight(specimen!)).toBeCloseTo(specimen!.height, 9);
    expect(renderedCanopyHeight(specimen!)).toBeGreaterThanOrEqual(CANOPY_SCENE_POLICY.shrubMin - EPS);
    expect(renderedCanopyHeight(specimen!)).toBeLessThanOrEqual(CANOPY_SCENE_POLICY.shrubMax + EPS);

    // The scene skips canopies within 12 m of the ordinary gameplay eye. The
    // experiment must be outside it, otherwise it would never reach the frame.
    expect(CANOPY_SCENE_POLICY.eye).toEqual(GAMEPLAY.eye);
    expect(canopyRendersAtSceneEye(specimen!)).toBe(true);
    expect(Math.hypot(specimen!.x - GAMEPLAY.eye[0], specimen!.z - GAMEPLAY.eye[2])).toBeGreaterThan(
      CANOPY_SCENE_POLICY.eyeKeepOut,
    );

    // It remains a low frontage specimen, not a tall canopy or a route obstacle.
    expect(specimen!.height).toBeLessThanOrEqual(DRESSING_BUDGETS.lowCanopyMax + EPS);
    expect(specimen!.x).toBeLessThan(-10);
    expect(specimen!.z).toBeGreaterThan(0);
    expect(specimen!.z).toBeLessThan(DRESSING_BUDGETS.circulation + 1);
  });

  it('keeps every rendered tall canopy out of the rail sightline from the gameplay eye', () => {
    const plan = buildIntegratedPlacePlan();
    const eye: CanalSegment = {
      ax: GAMEPLAY.eye[0],
      az: GAMEPLAY.eye[2],
      bx: plan.railway.points[0]!.x,
      bz: plan.railway.points[0]!.z,
      half: 0,
    };
    const east: CanalSegment = {
      ...eye,
      bx: plan.railway.points[plan.railway.points.length - 1]!.x,
      bz: plan.railway.points[plan.railway.points.length - 1]!.z,
    };
    const minClearance = 2.5;

    for (const canopy of dressingCanopies(plan)) {
      if (canopy.kind === 'shrub' || !canopyRendersAtSceneEye(canopy)) continue;
      expect(pointSegmentDistance(canopy.x, canopy.z, eye)).toBeGreaterThanOrEqual(minClearance - EPS);
      expect(pointSegmentDistance(canopy.x, canopy.z, east)).toBeGreaterThanOrEqual(minClearance - EPS);
    }
  });

  it('keeps planting off the carriageway, market walk and canal walk', () => {
    const plan = buildIntegratedPlacePlan();
    const clearingStrips: Rect[] = [
      // The carriageway between both sidewalk kerbs.
      { x0: -46, z0: 2.6, x1: 17.4, z1: 6.8 },
      // The market frontage walk between the south footway and the stall fronts.
      { x0: -13.4, z0: 8.8, x1: 7.4, z1: 10.3 },
      // The pocket-room walk to the canal promenade.
      { x0: 14, z0: 8.8, x1: 15.65, z1: 13.4 },
    ];
    for (const canopy of dressingCanopies(plan)) {
      for (const strip of clearingStrips) {
        const strictlyInside =
          canopy.x > strip.x0 + EPS &&
          canopy.x < strip.x1 - EPS &&
          canopy.z > strip.z0 + EPS &&
          canopy.z < strip.z1 - EPS;
        expect(strictlyInside).toBe(false);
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
    expect(plan.sites.length).toBeGreaterThanOrEqual(2);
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

  it('publishes the reviewed clusters with unique ids and real reasons', () => {
    const clusters = dressingClusters(buildIntegratedPlacePlan());
    expect(clusters).toHaveLength(13);
    expect(clusters.length).toBeLessThanOrEqual(DRESSING_BUDGETS.clusterLimit);
    expect(new Set(clusters.map((cluster) => cluster.id)).size).toBe(clusters.length);
    expect(new Set(clusters.map((cluster) => cluster.reason))).toEqual(
      new Set(['cafe-terrace', 'fountain-pocket', 'canal-promenade', 'south-garden', 'market-promenade', 'plaza-edge']),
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
    expect(triangles).toBeLessThan(20000);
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
    const cafeSite = plan.sites.find((site) => site.key === 'production:cafe')!;
    const cafeFace = faces.find((face) => face.id === cafe!.id);
    const cafeCluster = clusters.find((cluster) => cluster.reason === 'cafe-terrace');
    expect(cafeFace).toBeDefined();
    expect(cafeCluster).toBeDefined();
    // The café's built mass is narrower than its reserved site: the terrace
    // furniture stands in front of the site's growth envelope, not the narrowed
    // built face. The same 1.6..2.5 m circulation band still applies.
    const cafeLotFace: FrontFace = {
      id: cafeSite.key,
      facing: cafeSite.facing,
      line: cafeSite.z1,
      lo: cafeSite.x0,
      hi: cafeSite.x1,
    };
    const cafeGap = frontageGap(cafeCluster!, cafeLotFace);
    expect(cafeGap).not.toBeNull();
    expect(cafeGap!).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    expect(cafeGap!).toBeLessThan(2.5);
  });

  it('places each cluster beside its named place', () => {
    const plan = buildIntegratedPlacePlan();
    const clusters = dressingClusters(plan);
    // The composed plan has two café-terrace clusters: the furniture and the
    // low edge along the reserved strip. The named place belongs to the first.
    const byReason = new Map<string, DressingCluster>();
    for (const cluster of clusters) if (!byReason.has(cluster.reason)) byReason.set(cluster.reason, cluster);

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

  it('keeps the café terrace at least 1.6 m from the café front wall', () => {
    const plan = buildIntegratedPlacePlan();
    const cafe = plan.buildings.find((spec) => spec.style === 'cafe');
    expect(cafe).toBeDefined();
    // The south-facing café front face is the line the terrace must clear.
    const frontZ = cafe!.z + cafe!.depth / 2;
    expect(frontZ).toBeCloseTo(0, 9);

    const cluster = dressingClusters(plan).find((candidate) => candidate.reason === 'cafe-terrace');
    expect(cluster).toBeDefined();
    expect(cluster!.z0 - frontZ).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    expect(cluster!.z0 - frontZ).toBeLessThan(2.5);
    // The south edge still sits in the street furniture band, not in the room.
    expect(cluster!.z0).toBeGreaterThan(frontZ);
    expect(cluster!.z1).toBeLessThan(6.8);
  });

  it('frames the reserved café terrace with a low edge outside the growth envelope', () => {
    const plan = buildIntegratedPlacePlan();
    const cafeSite = plan.sites.find((site) => site.key === 'production:cafe')!;
    const clusters = dressingClusters(plan);
    const edge = clusters.find((cluster) => cluster.id === 'dressing-cafe-terrace-edge');
    expect(edge).toBeDefined();
    const rect = clusterRect(edge!);

    // The edge sits in the 0.7 m sliver east of the site, never inside it.
    expect(rect.x0).toBeGreaterThan(cafeSite.x1);
    expect(rect.x0 - cafeSite.x1).toBeLessThan(0.7);
    expect(rectsOverlap(rect, cafeSite)).toBe(false);

    // It stays west of the side lane, and the furnished terrace does too.
    const lane = plan.ground.patches.find((patch) => patch.id === 'side-lane')!;
    expect(lane.x0).toBeCloseTo(4.2, 9);
    expect(rect.x1).toBeLessThan(lane.x0);
    const terrace = clusters.find((cluster) => cluster.id === 'dressing-cafe-terrace')!;
    expect(terrace.x1).toBeLessThan(lane.x0);

    // A low planted edge, not a wall.
    expect(edge!.height).toBeGreaterThan(0.2);
    expect(edge!.height).toBeLessThanOrEqual(DRESSING_BUDGETS.plazaPlantMax);

    // It does not intrude into the 1.6 m walk in front of the site.
    const frontBand = {
      x0: cafeSite.x0,
      z0: cafeSite.z1,
      x1: cafeSite.x1,
      z1: cafeSite.z1 + DRESSING_BUDGETS.circulation,
    };
    expect(rectsOverlap(rect, frontBand)).toBe(false);
  });

  it('adds three kiosk stalls and a bench row on the near-side market row', () => {
    const plan = buildIntegratedPlacePlan();
    const market = marketClusters(plan);
    expect(market).toHaveLength(4);

    const stalls = market.filter((cluster) => cluster.id.startsWith('dressing-market-stall'));
    expect(stalls).toHaveLength(3);
    expect(market.some((cluster) => cluster.id === 'dressing-market-bench-row')).toBe(true);

    for (const cluster of market) {
      expect(cluster.x1).toBeGreaterThan(cluster.x0);
      expect(cluster.z1).toBeGreaterThan(cluster.z0);
      expect(insideRect(clusterRect(cluster), cluster.x, cluster.z)).toBe(true);
    }
  });

  it('gives the near-side row three bounded, readable functions instead of repeated silhouettes', () => {
    const plan = buildIntegratedPlacePlan();
    const stalls = marketClusters(plan)
      .filter((cluster) => cluster.id.startsWith('dressing-market-stall'))
      .sort((a, b) => a.x - b.x);
    expect(stalls).toHaveLength(3);

    const functions = stalls.map((stall) => stall.function);
    expect(new Set(functions)).toEqual(new Set<MarketStallFunction>(['produce', 'bakery', 'flowers']));
    expect(new Set(stalls.map((stall) => stall.awning))).toEqual(new Set(['flat', 'pitched', 'scalloped']));
    expect(stalls.every((stall) => stall.function !== undefined && stall.awning !== undefined)).toBe(true);

    const byFunction = new Map<MarketStallFunction, DressingCluster>();
    for (const stall of stalls) byFunction.set(stall.function!, stall);

    // Each function is carried by geometry the shared material families can
    // read: produce crates, bakery trays/rack, or flower buckets and tips.
    expect(byFunction.get('produce')!.materials).toEqual(expect.arrayContaining(['soil', 'canopyDeep']));
    expect(byFunction.get('flowers')!.materials).toEqual(
      expect.arrayContaining(['flowerWhite', 'canopyDeep', 'stone']),
    );
    expect(byFunction.get('bakery')!.materials).toEqual(expect.arrayContaining(['timber', 'paintedWood']));

    // Bounded variation: a stronger centre silhouette, not a blanket raise.
    const heights = stalls.map((stall) => stall.height);
    for (const height of heights) {
      expect(height).toBeGreaterThanOrEqual(DRESSING_BUDGETS.stallHeightMin - EPS);
      expect(height).toBeLessThanOrEqual(DRESSING_BUDGETS.stallHeightMax + EPS);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.05);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.3);
  });

  it('keeps the varied market row and the taller specimen clear of the café growth envelope', () => {
    const plan = buildIntegratedPlacePlan();
    const cafeSite = plan.sites.find((site) => site.key === 'production:cafe')!;
    const { placements } = assignNoteSites([{ threadId: 'grown-cafe', title: 'Café', floors: 2 }]);
    const grownCafe = noteBuildingSpec(plan, placements[0]!);
    const grownRect = buildingRect(grownCafe);
    expect(grownRect.x1).toBeGreaterThan(cafeSite.x1 - EPS);
    expect(grownRect.x1).toBeLessThanOrEqual(cafeSite.x1 + EPS);

    const specimen = dressingCanopies(plan).find((canopy) => canopy.id === 'shrub-townhouse-column')!;
    for (const cluster of marketClusters(plan)) {
      expect(rectsOverlap(clusterRect(cluster), grownRect)).toBe(false);
      expect(rectsOverlap(clusterRect(cluster), cafeSite)).toBe(false);
    }
    expect(insideRect(cafeSite, specimen.x, specimen.z)).toBe(false);
    expect(rectGap({ x0: specimen.x, z0: specimen.z, x1: specimen.x, z1: specimen.z }, grownRect)).toBeGreaterThan(
      DRESSING_BUDGETS.circulation,
    );
  });

  it('leaves at least 1.6 m of clear walking between the market furniture and the south footway', () => {
    const plan = buildIntegratedPlacePlan();
    const footway = plan.ground.patches.find((patch) => patch.id === 'south-sidewalk');
    expect(footway).toBeDefined();
    expect(footway!.z1).toBeCloseTo(8.8, 9);

    for (const cluster of marketClusters(plan)) {
      expect(cluster.z0 - footway!.z1).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    }
  });

  it('sets every market stall edge 1.6-1.8 m from the south footway', () => {
    const plan = buildIntegratedPlacePlan();
    const footway = plan.ground.patches.find((patch) => patch.id === 'south-sidewalk');
    expect(footway).toBeDefined();
    expect(footway!.z1).toBeCloseTo(8.8, 9);

    const stalls = marketClusters(plan).filter((cluster) => cluster.id.startsWith('dressing-market-stall'));
    expect(stalls).toHaveLength(3);
    for (const stall of stalls) {
      const clear = stall.z0 - footway!.z1;
      expect(clear).toBeGreaterThanOrEqual(1.6 - EPS);
      expect(clear).toBeLessThanOrEqual(1.8 + EPS);
    }
  });

  it('spaces every market cluster at least 1.6 m from the next one', () => {
    const market = marketClusters(buildIntegratedPlacePlan());
    expect(market.length).toBeGreaterThan(1);
    for (let i = 0; i < market.length; i++) {
      for (let j = i + 1; j < market.length; j++) {
        expect(rectGap(clusterRect(market[i]!), clusterRect(market[j]!))).toBeGreaterThanOrEqual(
          DRESSING_BUDGETS.circulation - EPS,
        );
      }
    }
  });

  it('keeps every market cluster inside bounds and clear of water, sites, crossings, fabric and the approach', () => {
    const plan = buildIntegratedPlacePlan();
    const segments = canalSegments(plan);
    const approach = approachRect(plan);
    const footprints = [...plan.buildings, ...plan.background].map(buildingRect);
    const market = marketClusters(plan);
    expect(market).toHaveLength(4);

    for (const cluster of market) {
      const rect = clusterRect(cluster);
      expect(rect.x0).toBeGreaterThanOrEqual(plan.bounds.x0 - EPS);
      expect(rect.x1).toBeLessThanOrEqual(plan.bounds.x1 + EPS);
      expect(rect.z0).toBeGreaterThanOrEqual(plan.bounds.z0 - EPS);
      expect(rect.z1).toBeLessThanOrEqual(plan.bounds.z1 + EPS);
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

  it('builds the plaza hedge at z 14.2..14.8 from x -32 to 14, open at the fountain approach and both canal walks', () => {
    const plan = buildIntegratedPlacePlan();
    const edge = plazaEdge(plan);
    expect(edge.length).toBeGreaterThanOrEqual(2);
    const rects = edge.map(clusterRect);

    for (const hedge of edge) {
      expect(hedge.height).toBeGreaterThan(0);
      expect(hedge.height).toBeLessThanOrEqual(DRESSING_BUDGETS.plazaPlantMax + EPS);
    }

    for (const rect of rects) {
      expect(rect.x0).toBeGreaterThanOrEqual(-32 - EPS);
      expect(rect.x1).toBeLessThanOrEqual(14 + EPS);
      expect(rect.z0).toBeGreaterThanOrEqual(14.2 - EPS);
      expect(rect.z1).toBeLessThanOrEqual(14.8 + EPS);
      expect(insideRect(plan.bounds, rect.x0, rect.z0)).toBe(true);
      expect(insideRect(plan.bounds, rect.x1, rect.z1)).toBe(true);
    }
    expect(Math.min(...rects.map((rect) => rect.x0))).toBeCloseTo(-32, 9);
    expect(Math.max(...rects.map((rect) => rect.x1))).toBeCloseTo(14, 9);

    // The fountain pocket axis stays open through the hedge.
    const fountain = plan.publicSpaces.find((space) => space.id === 'corner-pocket')?.focus;
    expect(fountain).toBeDefined();
    const approach = { x0: fountain!.x - 1.3, x1: fountain!.x + 1.3, z0: 7.6, z1: 14.35 };
    expect(approach.x1 - approach.x0).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    for (const rect of rects) {
      expect(rectsOverlap(rect, approach)).toBe(false);
      expect(rect.x1 <= approach.x0 + EPS || rect.x0 >= approach.x1 - EPS).toBe(true);
    }

    // The pocket room's east edge is the promenade edge: an explicit walking
    // band from the room to the canal stays clear of furniture.
    const promenade = plan.ground.patches.find((patch) => patch.id === 'canal-promenade');
    expect(promenade).toBeDefined();
    expect(promenade!.x0 - Math.max(...rects.map((rect) => rect.x1))).toBeGreaterThanOrEqual(
      DRESSING_BUDGETS.circulation - EPS,
    );
    const pocket = plan.publicSpaces.find((space) => space.id === 'corner-pocket');
    expect(pocket).toBeDefined();
    expect(pocket!.x1).toBeCloseTo(promenade!.x0, 9);
    const canalWalk = { x0: 14, z0: 8.8, x1: 15.65, z1: 13.4 };
    expect(canalWalk.x1 - canalWalk.x0).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
    for (const rect of rects) expect(rectsOverlap(rect, canalWalk)).toBe(false);
    for (const cluster of dressingClusters(plan)) {
      if (cluster.reason === 'plaza-edge') continue;
      expect(rectsOverlap(clusterRect(cluster), canalWalk)).toBe(false);
    }
  });

  it('keeps the plaza hedge clear of water, banks, crossings, sites, fabric, the approach, foci and every cluster', () => {
    const plan = buildIntegratedPlacePlan();
    const segments = canalSegments(plan);
    const footprints = [...plan.buildings, ...plan.background].map(buildingRect);
    const focuses = plan.publicSpaces.flatMap((space) => (space.focus ? [space.focus] : []));
    const approach = approachRect(plan);
    const clusters = dressingClusters(plan);
    const edge = plazaEdge(plan);
    expect(edge).toHaveLength(4);

    for (const hedge of edge) {
      const rect = clusterRect(hedge);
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
      for (const focus of focuses) {
        expect(pointRectDistance(focus.x, focus.z, rect)).toBeGreaterThan(
          focus.radius + DRESSING_BUDGETS.focusPad + EPS,
        );
      }
      for (const cluster of clusters) {
        if (cluster.reason === 'plaza-edge') continue;
        expect(rectGap(rect, clusterRect(cluster))).toBeGreaterThanOrEqual(DRESSING_BUDGETS.circulation - EPS);
      }
    }
  });

  it('keeps the near-side room, its market walk and the through-route free of furniture', () => {
    const plan = buildIntegratedPlacePlan();
    const clusters = dressingClusters(plan);
    const figures = dressingFigures(plan);
    const strips = [
      // The market frontage walk between the south footway and the stall fronts.
      { x0: -13.4, z0: 8.8, x1: 7.4, z1: 10.3 },
      // The pocket room to the canal promenade.
      { x0: 14, z0: 8.8, x1: 15.65, z1: 13.4 },
      // The central carriageway, clear between the two footway kerbs.
      { x0: -45, z0: 3.6, x1: 17.3, z1: 6.6 },
    ];
    for (const strip of strips) {
      for (const cluster of clusters) {
        expect(rectsOverlap(clusterRect(cluster), strip)).toBe(false);
      }
      for (const figure of figures) {
        expect(rectsOverlap(figureRect(figure), strip)).toBe(false);
      }
    }
  });
});

describe('dressingFigures', () => {
  /** Every figure is ambience: muted cloth, timber, painted wood or stone. */
  const FIGURE_MATERIALS: ReadonlySet<MaterialKey> = new Set<MaterialKey>(['cloth', 'paintedWood', 'timber', 'stone']);

  it('is deterministic across independent plan builds', () => {
    expect(dressingFigures(buildIntegratedPlacePlan())).toEqual(dressingFigures(buildIntegratedPlacePlan()));
  });

  it('publishes the declared 9..12 figures with unique ids and finite values', () => {
    const figures = dressingFigures(buildIntegratedPlacePlan());
    expect(figures.length).toBeGreaterThanOrEqual(DRESSING_BUDGETS.figureMin);
    expect(figures.length).toBeLessThanOrEqual(DRESSING_BUDGETS.figureLimit);
    expect(figures.length).toBeLessThanOrEqual(12);
    expect(new Set(figures.map((figure) => figure.id)).size).toBe(figures.length);
    for (const figure of figures) {
      expect(Number.isFinite(figure.x)).toBe(true);
      expect(Number.isFinite(figure.z)).toBe(true);
      expect(Number.isFinite(figure.height)).toBe(true);
      expect(Number.isFinite(figure.yaw)).toBe(true);
      expect(figure.x1).toBeGreaterThan(figure.x0);
      expect(figure.z1).toBeGreaterThan(figure.z0);
    }
  });

  it('records a standing stature of 1.62..1.82 m for every figure and emits the matching silhouette', () => {
    for (const figure of dressingFigures(buildIntegratedPlacePlan())) {
      expect(figure.height).toBeGreaterThanOrEqual(DRESSING_BUDGETS.figureHeightMin - EPS);
      expect(figure.height).toBeLessThanOrEqual(DRESSING_BUDGETS.figureHeightMax + EPS);
      if (figure.pose === 'standing') {
        // The standing box stack reaches the recorded stature; the emitted
        // silhouette height is the top of its tallest part above the base.
        expect(Math.abs(figure.silhouetteHeight - figure.height)).toBeLessThanOrEqual(0.03);
      } else {
        // A seated silhouette must be genuinely shorter than the person's
        // standing stature, and still read as a seated human.
        expect(figure.silhouetteHeight).toBeLessThan(figure.height);
        expect(figure.silhouetteHeight).toBeGreaterThanOrEqual(0.95);
        expect(figure.silhouetteHeight).toBeLessThanOrEqual(1.35);
      }
      expect(figure.boxCount).toBeGreaterThanOrEqual(3);
      expect(figure.boxCount).toBeLessThanOrEqual(5);
      expect(figure.materials.length).toBeGreaterThan(0);
      for (const key of figure.materials) expect(FIGURE_MATERIALS.has(key)).toBe(true);
    }
  });

  it('never places a figure inside a building footprint or a reserved site', () => {
    const plan = buildIntegratedPlacePlan();
    const footprints = [...plan.buildings, ...plan.background].map(buildingRect);
    expect(footprints.length).toBeGreaterThan(20);
    for (const figure of dressingFigures(plan)) {
      const rect = figureRect(figure);
      expect(insideRect(plan.bounds, rect.x0, rect.z0)).toBe(true);
      expect(insideRect(plan.bounds, rect.x1, rect.z1)).toBe(true);
      for (const site of plan.sites) expect(rectsOverlap(rect, site)).toBe(false);
      for (const footprint of footprints) expect(rectsOverlap(rect, footprint)).toBe(false);
    }
  });

  it('keeps every figure clear of canal water and banks on every segment', () => {
    const plan = buildIntegratedPlacePlan();
    const segments = canalSegments(plan);
    expect(segments.length).toBeGreaterThan(0);
    for (const figure of dressingFigures(plan)) {
      for (const segment of segments) {
        expect(segmentRectGap(segment, figureRect(figure))).toBeGreaterThan(segment.half + plan.canal.bankWidth + EPS);
      }
    }
  });

  it('keeps every figure clear of the tower approach and both crossings', () => {
    const plan = buildIntegratedPlacePlan();
    const approach = approachRect(plan);
    expect(plan.ground.crossings.length).toBeGreaterThanOrEqual(2);
    for (const figure of dressingFigures(plan)) {
      const rect = figureRect(figure);
      expect(rectsOverlap(rect, approach)).toBe(false);
      for (const crossing of plan.ground.crossings) expect(rectsOverlap(rect, crossing)).toBe(false);
    }
  });

  it('keeps every figure out of the 1.6 m frontage circulation lanes', () => {
    const plan = buildIntegratedPlacePlan();
    const lanes = frontageLanes(plan);
    expect(lanes.length).toBeGreaterThan(20);
    for (const figure of dressingFigures(plan)) {
      for (const lane of lanes) expect(rectsOverlap(figureRect(figure), lane)).toBe(false);
    }
  });

  it('keeps figures 0.6 m apart and 0.7 m from furniture they are not using', () => {
    const plan = buildIntegratedPlacePlan();
    const figures = dressingFigures(plan);
    const clusters = dressingClusters(plan);
    const hosts = new Set(figures.flatMap((figure) => (figure.host ? [figure.host] : [])));

    for (let i = 0; i < figures.length; i++) {
      for (let j = i + 1; j < figures.length; j++) {
        const a = figures[i]!;
        const b = figures[j]!;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(DRESSING_BUDGETS.figureSpacing - EPS);
      }
    }

    for (const figure of figures) {
      for (const cluster of clusters) {
        if (cluster.id === figure.host) continue;
        expect(rectGap(figureRect(figure), clusterRect(cluster))).toBeGreaterThanOrEqual(
          DRESSING_BUDGETS.figureFurnitureClearance - EPS,
        );
      }
    }
    expect(hosts.size).toBeGreaterThanOrEqual(4);
  });

  it('keeps the figure cap and the total dressing triangle budget', () => {
    const plan = buildIntegratedPlacePlan();
    const figures = dressingFigures(plan);
    expect(figures.length).toBeLessThanOrEqual(DRESSING_BUDGETS.figureLimit);
    expect(triangleTotal(plan)).toBeLessThan(DRESSING_BUDGETS.triangleLimit);
    expect(triangleTotal(plan)).toBeLessThan(20000);
  });
});
