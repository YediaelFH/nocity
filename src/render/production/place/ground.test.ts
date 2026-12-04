/**
 * Pure ground-builder invariants: C2 material mapping, no old-place material
 * leakage, and valid world-space meshes. No PlayCanvas, no DOM.
 */
import { describe, expect, it } from 'vitest';
import { PLATE } from '../../layout';
import type { MaterialKey } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from './district';
import {
  GROUND_DRAIN_MATERIAL,
  GROUND_KERB_MATERIAL,
  GROUND_MATERIAL,
  buildProductionGround,
  buildProductionKerbs,
  groundMaterialFor,
} from './ground';
import type { BuiltMesh } from '../contract';

function planCovers(
  meshes: readonly BuiltMesh[],
  x: number,
  z: number,
  material?: MaterialKey,
): boolean {
  for (const mesh of meshes) {
    if (material !== undefined && mesh.material !== material) continue;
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

/** Highest triangle vertex at a plan point; 0 when nothing covers it. */
function maxHeightAt(meshes: readonly BuiltMesh[], x: number, z: number): number {
  let top = 0;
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
      if (negative && positive) continue;
      top = Math.max(top, mesh.positions[ia + 1]!, mesh.positions[ib + 1]!, mesh.positions[ic + 1]!);
    }
  }
  return top;
}

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Plan footprint of every drain triangle; each drain is an axis-aligned box. */
function drainFootprints(meshes: readonly BuiltMesh[]): Rect[] {
  const out: Rect[] = [];
  for (const mesh of meshes) {
    if (mesh.material !== GROUND_DRAIN_MATERIAL) continue;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      let x0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let z0 = Number.POSITIVE_INFINITY;
      let z1 = Number.NEGATIVE_INFINITY;
      for (const corner of [0, 1, 2]) {
        const vertex = mesh.indices[i + corner]! * 3;
        const x = mesh.positions[vertex]!;
        const z = mesh.positions[vertex + 2]!;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      out.push({ x0, z0, x1, z1 });
    }
  }
  return out;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 - 1e-9 && a.x1 > b.x0 + 1e-9 && a.z0 < b.z1 - 1e-9 && a.z1 > b.z0 + 1e-9;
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

  it('leaves the one kerb strip per edge to the separate kerb builder', () => {
    for (const plan of [buildPlacePlan(), buildIntegratedPlacePlan()]) {
      const street = plan.ground.patches.find((patch) => patch.id === 'primary-street')!;
      const x = 0;
      const z = street.z0 + 0.07;

      // Paving stops at the sunken sett top: the ground builder no longer lays
      // a kerb, so an edge never carries two stacked strips.
      const ground = buildProductionGround(plan);
      expect(maxHeightAt(ground, x, z)).toBeCloseTo(PLATE - 0.02, 6);

      // Exactly one strip, at the footway height, in the kerb material key.
      const kerbs = buildProductionKerbs(plan);
      expect(kerbs.length).toBeGreaterThan(0);
      expect(maxHeightAt(kerbs, x, z)).toBeCloseTo(PLATE, 6);
      for (const mesh of kerbs) expect(mesh.material).toBe(GROUND_KERB_MATERIAL);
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

  it('paves the integrated frontage gaps, leaving the baseline slots unpaved', () => {
    const baselineMeshes = buildProductionGround(buildPlacePlan());
    const plan = buildIntegratedPlacePlan();
    const meshes = buildProductionGround(plan);

    const cases = [
      { id: 'west-seam-passage', x: -36.9, z: -3, material: 'stone' },
      { id: 'apartment-passage', x: -29.6, z: -3, material: 'stone' },
      { id: 'cafe-terrace', x: 2.45, z: -2.25, material: 'paving' },
      { id: 'promenade-court', x: 14.575, z: -3, material: 'stone' },
    ] as const;

    for (const entry of cases) {
      expect(planCovers(baselineMeshes, entry.x, entry.z), `${entry.id} baseline`).toBe(false);
      expect(planCovers(meshes, entry.x, entry.z, entry.material), `${entry.id} composed`).toBe(true);
    }
  });

  it('frames the café reserved strip with a flush border a grown bay can cover', () => {
    const plan = buildIntegratedPlacePlan();
    const site = plan.sites.find((entry) => entry.key === 'production:cafe')!;
    const meshes = buildProductionGround(plan);
    const borderTop = PLATE + 0.02;

    // Outer border at z = site.z0 and x = site.x1, plus a matching inset course.
    expect(planCovers(meshes, 1.5, site.z0 + 0.1, 'paving')).toBe(true);
    expect(maxHeightAt(meshes, 1.5, site.z0 + 0.1)).toBeCloseTo(borderTop, 6);
    expect(planCovers(meshes, site.x1 - 0.1, -1.0, 'paving')).toBe(true);
    expect(maxHeightAt(meshes, site.x1 - 0.1, -1.0)).toBeCloseTo(borderTop, 6);
    expect(maxHeightAt(meshes, 1.5, site.z0 + 0.55)).toBeCloseTo(borderTop, 6);

    // Flush: nothing in the reserved strip rises above the 5 cm growth rule.
    for (let x = site.x0 + 0.2; x < site.x1; x += 0.4) {
      for (let z = site.z0 + 0.2; z < site.z1; z += 0.4) {
        expect(maxHeightAt(meshes, x, z)).toBeLessThanOrEqual(PLATE + 0.05);
      }
    }

    // The rendered baseline keeps the slot as bare ground: no terrace frame.
    const baselineMeshes = buildProductionGround(buildPlacePlan());
    expect(maxHeightAt(baselineMeshes, (site.x0 + site.x1) / 2, site.z0 + 0.08)).toBe(0);
  });

  it('does not draw the side-lane drain across the primary street', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();
    const street = plan.ground.patches.find((patch) => patch.id === 'primary-street')! as Rect;
    const sideLane = plan.ground.patches.find((patch) => patch.id === 'side-lane')! as Rect;
    const promenade = plan.ground.patches.find((patch) => patch.id === 'canal-promenade')! as Rect;
    const inSideLaneBand = (rect: Rect): boolean => rect.x1 > sideLane.x0 + 1e-9 && rect.x0 < sideLane.x1 - 1e-9;

    // The composed alley ends at z 0, so no side-lane drain box reaches the
    // carriageway rect. The canal-edge promenade drain is the one designed
    // run that crosses the street, on the bridge landing; anything else
    // crossing it is the regression this guards.
    const integratedOverStreet = drainFootprints(buildProductionGround(plan)).filter((rect) =>
      rectsOverlap(rect, street),
    );
    expect(integratedOverStreet.filter(inSideLaneBand)).toHaveLength(0);
    for (const rect of integratedOverStreet) {
      expect(rect.x0).toBeGreaterThanOrEqual(promenade.x0 - 1e-9);
      expect(rect.x1).toBeLessThanOrEqual(promenade.x1 + 1e-9);
    }
    // The composed side-lane drain still exists; it simply stops at the mouth.
    const integratedLane = drainFootprints(buildProductionGround(plan)).filter(inSideLaneBand);
    expect(integratedLane.length).toBeGreaterThan(0);
    expect(Math.max(...integratedLane.map((rect) => rect.z1))).toBeCloseTo(sideLane.z1, 9);

    // The checkpoint baseline still runs its side-lane drain to 6.8, so the
    // regression test is not vacuous.
    const baselineOverStreet = drainFootprints(buildProductionGround(baseline)).filter((rect) =>
      rectsOverlap(rect, street),
    );
    const baselineLane = baselineOverStreet.filter(inSideLaneBand);
    expect(baselineLane.length).toBeGreaterThan(0);
    expect(Math.min(...baselineLane.map((rect) => rect.x0))).toBeCloseTo(5.44, 9);
    expect(Math.max(...baselineLane.map((rect) => rect.x1))).toBeCloseTo(5.56, 9);
    expect(Math.min(...baselineLane.map((rect) => rect.z0))).toBeCloseTo(-13.4, 9);
    expect(Math.max(...baselineLane.map((rect) => rect.z1))).toBeCloseTo(6.8, 9);
  });
});
