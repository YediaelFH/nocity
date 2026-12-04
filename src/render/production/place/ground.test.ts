/**
 * Pure ground-builder invariants: C2 material mapping, no old-place material
 * leakage, and valid world-space meshes. No PlayCanvas, no DOM.
 */
import { describe, expect, it } from 'vitest';
import type { MaterialKey } from '../contract';
import { buildPlacePlan } from './district';
import {
  GROUND_DRAIN_MATERIAL,
  GROUND_KERB_MATERIAL,
  GROUND_MATERIAL,
  buildProductionGround,
  groundMaterialFor,
} from './ground';
import type { BuiltMesh } from '../contract';

function planCovers(meshes: readonly BuiltMesh[], x: number, z: number): boolean {
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]! * 3;
      const ib = mesh.indices[i + 1]! * 3;
      const ic = mesh.indices[i + 2]! * 3;
      const ax = mesh.positions[ia]!;
      const az = mesh.positions[ia + 2]!;
      const bx = mesh.positions[ib]!;
      const bz = mesh.positions[ib + 2]!;
      const cx = mesh.positions[ic]!;
      const cz = mesh.positions[ic + 2]!;
      const d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz);
      const d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz);
      const d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az);
      const negative = d1 < -1e-7 || d2 < -1e-7 || d3 < -1e-7;
      const positive = d1 > 1e-7 || d2 > 1e-7 || d3 > 1e-7;
      if (!(negative && positive)) return true;
    }
  }
  return false;
}

const ALLOWED: ReadonlySet<MaterialKey> = new Set(['stone', 'paving', 'metal']);
const FORBIDDEN: readonly MaterialKey[] = ['timber', 'soil', 'paintedWood', 'cloth', 'canopy'];

describe('buildProductionGround', () => {
  it('maps paving kinds to the C2 ground family', () => {
    expect(GROUND_MATERIAL.street).toBe('stone');
    expect(GROUND_MATERIAL.lane).toBe('stone');
    expect(GROUND_MATERIAL.courtyard).toBe('stone');
    expect(GROUND_MATERIAL.crossing).toBe('stone');
    expect(GROUND_MATERIAL.sidewalk).toBe('paving');
    expect(GROUND_MATERIAL.plaza).toBe('paving');
    expect(GROUND_MATERIAL.promenade).toBe('paving');
    expect(GROUND_MATERIAL.towpath).toBe('paving');
    expect(GROUND_KERB_MATERIAL).toBe('stone');
    expect(GROUND_DRAIN_MATERIAL).toBe('metal');
    for (const kind of Object.keys(GROUND_MATERIAL) as (keyof typeof GROUND_MATERIAL)[]) {
      expect(groundMaterialFor(kind)).toBe(GROUND_MATERIAL[kind]);
    }
  });

  it('emits only allowed materials and valid meshes for the plan', () => {
    const meshes = buildProductionGround(buildPlacePlan());
    expect(meshes.length).toBeGreaterThan(0);
    const materials = new Set(meshes.map((mesh) => mesh.material));
    for (const material of materials) {
      expect(ALLOWED.has(material)).toBe(true);
      expect(FORBIDDEN).not.toContain(material);
    }
    // Both the dark setts and the light paving families are present.
    expect(materials.has('stone')).toBe(true);
    expect(materials.has('paving')).toBe(true);

    for (const mesh of meshes) {
      expect(mesh.positions.length).toBeGreaterThan(0);
      expect(mesh.positions.length % 3).toBe(0);
      expect(mesh.indices.length).toBeGreaterThan(0);
      expect(mesh.indices.length % 3).toBe(0);
      const vertexCount = mesh.positions.length / 3;
      for (const index of mesh.indices) {
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(vertexCount);
      }
    }
  });

  it('leaves crossing footprints to the canal deck instead of paving over the water', () => {
    const plan = buildPlacePlan();
    const meshes = buildProductionGround(plan);
    const crossings = plan.ground.patches.filter((patch) => patch.kind === 'crossing');
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    for (const crossing of crossings) {
      expect(planCovers(meshes, (crossing.x0 + crossing.x1) / 2, (crossing.z0 + crossing.z1) / 2)).toBe(false);
    }
    // The crossing metadata still exists for kerb cuts and approach alignment.
    for (const crossing of crossings) {
      expect(
        plan.ground.crossings.some(
          (entry) =>
            entry.x0 === crossing.x0 &&
            entry.z0 === crossing.z0 &&
            entry.x1 === crossing.x1 &&
            entry.z1 === crossing.z1,
        ),
      ).toBe(true);
    }
  });
});
