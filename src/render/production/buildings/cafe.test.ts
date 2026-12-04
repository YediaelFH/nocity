import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BAY_WIDTH,
  builtMeshProblems,
  GROWTH,
  hasBuildingGeometry,
  type BuildingSpec,
  type BuiltBuilding,
} from '../contract';
import { deriveBuilding, entranceLocal, entranceWorld } from './contract';
import { CAFE_SPEC, buildCafe, cafeGrowthStages, cafeSpec } from './cafe';

function nearestBayIndex(spec: BuildingSpec): number {
  const d = deriveBuilding(spec);
  const entrance = entranceLocal(spec).x;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let bay = 0; bay < d.front.bays; bay++) {
    const centre = -d.footprint.width / 2 + (bay + 0.5) * d.front.bayWidth;
    const distance = Math.abs(centre - entrance);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = bay;
    }
  }
  return best;
}

function materials(built: BuiltBuilding): Set<string> {
  return new Set((built.meshes ?? []).map((mesh) => mesh.material));
}

const baseEntrance = CAFE_SPEC.entrance!;
const baseWest = CAFE_SPEC.x - CAFE_SPEC.width / 2;

describe('café growth contract', () => {
  it('keeps the entrance, facing and pinned west edge across 1..3 added bays', () => {
    for (const stage of cafeGrowthStages(3).filter((entry) => entry.bays > 0)) {
      expect(stage.spec.entrance).toEqual(baseEntrance);
      expect(stage.spec.facing).toBe(CAFE_SPEC.facing);
      expect(stage.spec.x - stage.spec.width / 2).toBeCloseTo(baseWest, 9);
      expect(stage.spec.width).toBeCloseTo(CAFE_SPEC.width + stage.bays * BAY_WIDTH, 9);
      expect(stage.spec.height).toBe(CAFE_SPEC.height);
      expect(stage.spec.ridge).toBe(CAFE_SPEC.ridge);
    }
  });

  it('adds every new bay east of the entrance and keeps the entrance bay index', () => {
    const baseIndex = nearestBayIndex(CAFE_SPEC);
    for (const stage of cafeGrowthStages(3).filter((entry) => entry.bays > 0)) {
      const d = deriveBuilding(stage.spec);
      const entrance = stage.spec.entrance!.x;
      for (let bay = d.front.bays - stage.bays; bay < d.front.bays; bay++) {
        const centre = -d.footprint.width / 2 + (bay + 0.5) * d.front.bayWidth;
        expect(centre).toBeGreaterThan(entrance);
      }
      expect(nearestBayIndex(stage.spec)).toBe(baseIndex);
    }
  });

  it('builds valid, stable café meshes with exactly one sign mesh per stage', () => {
    const stages = cafeGrowthStages(3);
    const baseMaterials = materials(stages[0]!.built);
    for (const stage of stages) {
      const built = stage.built;
      expect(hasBuildingGeometry(built)).toBe(true);
      expect(built.meshes?.length ?? 0).toBeGreaterThan(0);
      expect(built.boxes).toBeUndefined();
      for (const mesh of built.meshes ?? []) expect(builtMeshProblems(mesh)).toEqual([]);
      expect(materials(built)).toEqual(baseMaterials);
      const sign = (built.meshes ?? []).filter((mesh) => mesh.material === 'sign');
      expect(sign).toHaveLength(1);
      expect(sign[0]!.indices.length).toBe(6);
    }
  });

  // Feature: production-architecture, Property 2: café frontage growth preserves entrance, facing and width
  it('holds the café entrance invariant for any 0..4 added bays', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4 }), (bays) => {
        const spec = GROWTH.extendFrontage(CAFE_SPEC, bays);
        const entrance = spec.entrance;
        if (!entrance) return false;
        if (entrance.x !== baseEntrance.x || entrance.z !== baseEntrance.z) return false;
        if (spec.facing !== CAFE_SPEC.facing) return false;
        return Math.abs(spec.width - (CAFE_SPEC.width + bays * BAY_WIDTH)) <= 1e-9;
      }),
      { numRuns: 100 },
    );
  });

  it('is deterministic for two identical café builds', () => {
    expect(JSON.stringify(buildCafe())).toBe(JSON.stringify(buildCafe(CAFE_SPEC)));
    expect(JSON.stringify(buildCafe(CAFE_SPEC))).toBe(JSON.stringify(buildCafe({ ...CAFE_SPEC })));
  });

  it('keeps the design-width sign clamped toward the entrance bay for 0..4 bays', () => {
    for (let bays = 0; bays <= 4; bays++) {
      const spec = bays === 0 ? CAFE_SPEC : GROWTH.extendFrontage(CAFE_SPEC, bays);
      const built = buildCafe(spec);
      const sign = (built.meshes ?? []).find((mesh) => mesh.material === 'sign');
      expect(sign).toBeDefined();
      const xs = sign!.positions.filter((_, index) => index % 3 === 0);
      const centre = (Math.min(...xs) + Math.max(...xs)) / 2;
      const signW = Math.max(...xs) - Math.min(...xs);
      const halfWidth = spec.width / 2;
      const designWidth = Math.min(deriveBuilding(spec).front.signWidth, spec.width - 1.2);
      const limit = Math.max(0, halfWidth - 0.3 - designWidth / 2);
      const expected = spec.x + Math.max(-limit, Math.min(limit, entranceLocal(spec).x));
      expect(Math.abs(centre - expected)).toBeLessThanOrEqual(1e-6);
      expect(signW).toBeCloseTo(designWidth, 9);
      expect(Math.abs(centre - spec.x) + signW / 2).toBeLessThanOrEqual(halfWidth - 0.3 + 1e-9);
      if (bays === 0) expect(signW).toBeGreaterThanOrEqual(5);
    }
  });

  it('keeps the built door on the entrance anchor for 1..6 bays', () => {
    const doorCentreX = (built: BuiltBuilding, spec: BuildingSpec): number => {
      // The kit front plane is baked on the footprint front edge.
      const front = spec.z + spec.depth / 2;
      const xs: number[] = [];
      for (const mesh of built.meshes ?? []) {
        if (mesh.material !== 'paintedWood') continue;
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const y = mesh.positions[i + 1]!;
          const z = mesh.positions[i + 2]!;
          if (y > 0.4 && y < 2.8 && z - front > -0.19 && z - front < -0.17) xs.push(mesh.positions[i]!);
        }
      }
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    };

    for (let bays = 1; bays <= 6; bays++) {
      const spec = GROWTH.extendFrontage(CAFE_SPEC, bays);
      const expected = entranceWorld(spec);
      const built = buildCafe(spec);
      expect(Math.abs(doorCentreX(built, spec) - expected.x)).toBeLessThanOrEqual(1e-6);
    }
  });

  it('re-anchors the preview factory without moving the entrance off the frontage', () => {
    const placed = cafeSpec({ id: 'placed-cafe', x: 0, z: -4 });
    expect(placed.entrance).toEqual({ x: -2.6, z: -4.35 });
    expect(placed.facing).toBe(CAFE_SPEC.facing);
    expect(placed.width).toBe(CAFE_SPEC.width);
  });
});
