import { describe, expect, it } from 'vitest';
import { builtMeshProblems, FLOOR_HEIGHT, GROWTH, hasBuildingGeometry, type BuiltBuilding } from '../contract';
import { APARTMENT_SPEC, apartmentGrowthStages, apartmentSpec, buildApartment } from './apartment';

function materials(built: BuiltBuilding): Set<string> {
  return new Set((built.meshes ?? []).map((mesh) => mesh.material));
}

describe('apartment growth contract', () => {
  it('keeps the ground footprint and entrance while adding storeys', () => {
    for (const stage of apartmentGrowthStages(3).filter((entry) => entry.storeys > 0)) {
      expect(stage.spec.entrance).toEqual(APARTMENT_SPEC.entrance);
      expect(stage.spec.x).toBe(APARTMENT_SPEC.x);
      expect(stage.spec.z).toBe(APARTMENT_SPEC.z);
      expect(stage.spec.width).toBe(APARTMENT_SPEC.width);
      expect(stage.spec.depth).toBe(APARTMENT_SPEC.depth);
      expect(stage.spec.facing).toBe(APARTMENT_SPEC.facing);
      expect(stage.spec.floors).toBe(APARTMENT_SPEC.floors + stage.storeys);
      expect(stage.spec.height).toBeCloseTo(APARTMENT_SPEC.height + stage.storeys * FLOOR_HEIGHT, 9);
      expect(stage.spec.ridge).toBeCloseTo(APARTMENT_SPEC.ridge + stage.storeys * FLOOR_HEIGHT, 9);
    }
  });

  it('builds valid apartment meshes for every stage, keeping the material family', () => {
    const stages = apartmentGrowthStages(2);
    expect(stages).toHaveLength(3);
    const baseMaterials = materials(stages[0]!.built);
    for (const stage of stages) {
      const built = stage.built;
      expect(hasBuildingGeometry(built)).toBe(true);
      expect(built.meshes?.length ?? 0).toBeGreaterThan(0);
      expect(built.boxes).toBeUndefined();
      for (const mesh of built.meshes ?? []) expect(builtMeshProblems(mesh)).toEqual([]);
      expect(materials(built)).toEqual(baseMaterials);
    }
  });

  it('uses the integration storey hook and is deterministic', () => {
    const grown = GROWTH.addStoreys(APARTMENT_SPEC, 2);
    expect(apartmentGrowthStages(2)[2]!.spec).toEqual(grown);
    expect(JSON.stringify(buildApartment())).toBe(JSON.stringify(buildApartment(APARTMENT_SPEC)));
  });

  it('re-anchors the preview factory without changing the entrance', () => {
    const placed = apartmentSpec({ id: 'placed-apartment', x: 0, z: -12 });
    const entrance = placed.entrance!;
    const grown = GROWTH.addStoreys(placed, 2);
    expect(grown.entrance).toEqual(entrance);
    expect(grown.height - placed.height).toBeCloseTo(2 * FLOOR_HEIGHT, 9);
  });
});
