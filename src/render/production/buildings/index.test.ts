import { describe, expect, it } from 'vitest';
import {
  builtMeshProblems,
  hasBuildingGeometry,
  type BuildingSpec,
  type BuildingStyle,
  type PlaceRoofStyle,
} from '../contract';
import { buildBuilding } from './index';
import { CAFE_SPEC } from './cafe';
import { APARTMENT_SPEC } from './apartment';
import { NEIGHBOUR_VARIANTS } from './neighbours';
import { BACKGROUND_SPECS } from './background';
import { cafeSpec, residentialSpec } from './testKit';

const MATERIAL_KEYS = new Set([
  'plaster',
  'stone',
  'paving',
  'asphalt',
  'tactile',
  'paintedWood',
  'timber',
  'roof',
  'metal',
  'chairMetal',
  'cloth',
  'glass',
  'interior',
  'windowGlow',
  'bulb',
  'sign',
  'bark',
  'canopy',
  'canopyLight',
  'canopyDeep',
  'blossom',
  'flowerWhite',
  'soil',
  'water',
  'backdrop',
]);
const MATERIAL_IDS = new Set([
  'wall',
  'trim',
  'window',
  'door',
  'shutter',
  'wood',
  'fabric',
  'plant',
  'neon',
  'lamp',
  'scaffold',
  'reopen',
  'beacon',
]);

const STYLES: readonly BuildingStyle[] = [
  'cafe',
  'apartment',
  'shophouse',
  'townhouse',
  'arcade',
  'inn',
  'workshop',
  'warehouse',
  'garden-house',
  'market-hall',
  'corner-tower',
  'landmark',
];
const ROOFS: readonly PlaceRoofStyle[] = ['gable', 'hip', 'mansard', 'flat', 'terrace', 'sawtooth'];
const ALL_FEATURES: BuildingSpec['features'] = [
  'awning',
  'balcony',
  'bay',
  'sign',
  'storefront',
  'arcade',
  'dormer',
  'roof-terrace',
  'string-lights',
  'vine',
  'shutters',
  'flower-box',
];

const neighbourSpec = (): BuildingSpec => ({
  ...cafeSpec({ id: 'neighbour-shophouse' }),
  x: 12,
  z: -4,
  style: 'shophouse',
  roof: 'hip',
  features: ['storefront', 'balcony', 'flower-box', 'dormer'],
  entrance: { x: 9.5, z: -4.35 },
});
const backgroundSpec = (): BuildingSpec => ({
  ...cafeSpec({ id: 'background-townhouse' }),
  x: -14,
  z: -8,
  style: 'townhouse',
  roof: 'gable',
  floors: 3,
  height: 8.4,
  ridge: 9.8,
  features: ['shutters', 'string-lights'],
  entrance: { x: -16.5, z: -8.35 },
});

function bounds(built: ReturnType<typeof buildBuilding>): { x0: number; x1: number; z0: number; z1: number } {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const mesh of built.meshes ?? []) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      x0 = Math.min(x0, mesh.positions[i]!);
      x1 = Math.max(x1, mesh.positions[i]!);
      z0 = Math.min(z0, mesh.positions[i + 2]!);
      z1 = Math.max(z1, mesh.positions[i + 2]!);
    }
  }
  return { x0, x1, z0, z1 };
}

function triangles(built: ReturnType<typeof buildBuilding>): number {
  return (built.meshes ?? []).reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);
}

describe('buildBuilding', () => {
  it('emits valid non-empty meshes for café, neighbour and background specs', () => {
    for (const spec of [cafeSpec(), neighbourSpec(), backgroundSpec(), residentialSpec()]) {
      const built = buildBuilding(spec);
      expect(hasBuildingGeometry(built)).toBe(true);
      expect(built.meshes?.length ?? 0).toBeGreaterThan(0);
      for (const mesh of built.meshes ?? []) {
        expect(builtMeshProblems(mesh), `${spec.id}/${mesh.material}`).toEqual([]);
      }
      expect(built.boxes).toBeUndefined();
      expect(built.palette).toBe(spec.palette);
      expect(built.accent).toBe(spec.accent);
    }
    expect(triangles(buildBuilding(cafeSpec()))).toBeGreaterThan(500);
  });

  it('is total over every style, roof and feature combination', () => {
    for (const style of STYLES) {
      for (const roof of ROOFS) {
        const spec: BuildingSpec = {
          ...cafeSpec({ id: `${style}-${roof}` }),
          style,
          roof,
          features: ALL_FEATURES,
          entrance: { x: -2.5, z: -0.35 },
        };
        const built = buildBuilding(spec);
        expect(hasBuildingGeometry(built), `${style}/${roof}`).toBe(true);
        for (const mesh of built.meshes ?? []) expect(builtMeshProblems(mesh)).toEqual([]);
      }
    }
  });

  it('only emits C2 MaterialKey values, never MaterialId values', () => {
    const built = buildBuilding(cafeSpec());
    const materials = new Set((built.meshes ?? []).map((mesh) => mesh.material));
    expect(materials.size).toBeGreaterThan(4);
    for (const material of materials) {
      expect(MATERIAL_KEYS.has(material), material).toBe(true);
      expect(MATERIAL_IDS.has(material), material).toBe(false);
    }
  });

  it('places meshes in world space and rotates the same shape by facing', () => {
    const moved = buildBuilding(cafeSpec({ x: 10, z: -4, facing: 2 }));
    const box = bounds(moved);
    expect(box.x0).toBeLessThan(10);
    expect(box.x1).toBeGreaterThan(10);
    expect(box.z0).toBeLessThanOrEqual(-4);
    expect(box.z1).toBeGreaterThanOrEqual(-4);

    const south = buildBuilding(cafeSpec({ x: 0, z: 0, facing: 2, entrance: undefined }));
    const east = buildBuilding(cafeSpec({ x: 0, z: 0, facing: 1, entrance: undefined }));
    const s = bounds(south);
    const e = bounds(east);
    expect(e.x1 - e.x0).toBeCloseTo(s.z1 - s.z0, 9);
    expect(e.z1 - e.z0).toBeCloseTo(s.x1 - s.x0, 9);
  });

  it('produces identical mesh arrays on repeated builds', () => {
    const first = buildBuilding(cafeSpec());
    const second = buildBuilding(cafeSpec());
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('brands only the café; apartment, neighbours and fabric carry no sign mesh', () => {
    const signCount = (spec: BuildingSpec): number =>
      (buildBuilding(spec).meshes ?? []).filter((mesh) => mesh.material === 'sign').length;

    expect(signCount(CAFE_SPEC)).toBe(1);
    const cafe = buildBuilding(CAFE_SPEC).meshes?.find((mesh) => mesh.material === 'sign')!;
    expect(cafe.normals?.[2]).toBeGreaterThan(0.99);
    expect(cafe.uvs?.[0]).toBe(0);
    expect(cafe.uvs?.[2]).toBe(1);
    expect(cafe.uvs?.[3]).toBe(1);
    expect(cafe.uvs?.[5]).toBe(0);
    expect(cafe.uvs?.[6]).toBe(0);

    expect(signCount(APARTMENT_SPEC)).toBe(0);
    for (const spec of NEIGHBOUR_VARIANTS) expect(signCount(spec), spec.id).toBe(0);
    for (const spec of BACKGROUND_SPECS) expect(signCount(spec), spec.id).toBe(0);

    const unbranded: BuildingSpec = {
      ...CAFE_SPEC,
      id: 'cafe-no-sign',
      features: CAFE_SPEC.features.filter((feature) => feature !== 'sign'),
    };
    expect(signCount(unbranded)).toBe(0);

    const all = [CAFE_SPEC, APARTMENT_SPEC, ...NEIGHBOUR_VARIANTS, ...BACKGROUND_SPECS];
    expect(all.reduce((sum, spec) => sum + signCount(spec), 0)).toBe(1);
  });
});
