/**
 * Designed-ground invariants: stable group order, valid meshes, the fitted
 * corner-pocket fountain, unchanged legacy groups for the non-composed plan,
 * and unchanged ground when only props/vegetation change.
 * Pure: no PlayCanvas, no DOM.
 */
import { Color, StandardMaterial } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import type { MaterialKey, PublicSpaceSpec } from '../contract';
import type { SliceMaterials } from '../../slice/cAssets';
import { builtMeshProblems } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from '../place/district';
import { DESIGN_KEYS, buildDesignGround } from './designGround';
import { designSurface, groundSurfaceFor } from './materials';

const PLATE = 0.12;
const ALLOWED: ReadonlySet<MaterialKey> = new Set(DESIGN_KEYS);
const FOUNTAIN_GROUPS = ['ground-fountain-stone', 'ground-fountain-water'] as const;
const LEGACY_GROUPS = [
  'ground-curb',
  'ground-fountain-stone',
  'ground-fountain-water',
  'ground-kerb',
  'ground-room',
  'ground-warm-strip',
  'ground-garden-path',
  'ground-cool-band',
] as const;
const INNER_GROUPS = [
  'ground-fountain-stone',
  'ground-fountain-water',
  'ground-kerb',
  'ground-warm-strip',
  'ground-garden-path',
  'ground-cool-band',
] as const;

const MATERIAL_KEYS: readonly MaterialKey[] = [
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
];

/** A device-free material family, mirroring the scene's neutral source tint. */
function neutralMaterials(): SliceMaterials {
  const materials = {} as SliceMaterials;
  for (const key of MATERIAL_KEYS) materials[key] = new StandardMaterial();
  materials.paving.diffuse = new Color(0.6, 0.58, 0.55);
  return materials;
}

/** Highest triangle vertex at a plan point; 0 when nothing covers it. */
function maxHeightAt(meshes: readonly { positions: number[]; indices: number[] }[], x: number, z: number): number {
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

function withoutRoom(publicSpaces: readonly PublicSpaceSpec[], id: string): PublicSpaceSpec[] {
  return publicSpaces
    .filter((space) => space.id !== id)
    .map((space) => (space.focus ? { ...space, focus: { ...space.focus } } : { ...space }));
}

function fountainGroups(plan: ReturnType<typeof buildPlacePlan>) {
  return buildDesignGround(plan).filter((group) => (FOUNTAIN_GROUPS as readonly string[]).includes(group.name));
}

function covers(meshes: readonly { positions: number[]; indices: number[] }[], x: number, z: number): boolean {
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

describe('buildDesignGround', () => {
  it('keeps the legacy group order for the non-composed baseline', () => {
    const plan = buildPlacePlan();
    const groups = buildDesignGround(plan);
    const names = groups.map((group) => group.name);
    expect(names).toEqual(buildDesignGround(buildPlacePlan()).map((group) => group.name));
    expect(names).toEqual([...LEGACY_GROUPS]);
    expect(names.indexOf('ground-garden-path')).toBeLessThan(names.indexOf('ground-cool-band'));
    expect(names.indexOf('ground-fountain-stone')).toBeLessThan(names.indexOf('ground-fountain-water'));
  });

  it('publishes the composed group set only for the integrated plan', () => {
    const legacy = buildDesignGround(buildPlacePlan());
    const inner = buildDesignGround(buildIntegratedPlacePlan());
    expect(inner.map((group) => group.name)).toEqual([...INNER_GROUPS]);
    expect(inner).not.toEqual(legacy);
    expect(legacy.map((group) => group.name)).toContain('ground-curb');
    expect(legacy.map((group) => group.name)).toContain('ground-room');
    expect(inner.map((group) => group.name)).not.toContain('ground-curb');
    expect(inner.map((group) => group.name)).not.toContain('ground-room');
  });

  it('gives every new frontage passage warm bands on both long edges', () => {
    const plan = buildIntegratedPlacePlan();
    const warm = buildDesignGround(plan).find((group) => group.name === 'ground-warm-strip');
    expect(warm).toBeDefined();
    const ids = ['west-seam-passage', 'apartment-passage', 'cafe-terrace', 'promenade-court'];
    for (const id of ids) {
      const rect = plan.ground.patches.find((patch) => patch.id === id)!;
      const z = (rect.z0 + rect.z1) / 2;
      expect(covers(warm!.meshes, rect.x0 + 0.3, z), `${id} west band`).toBe(true);
      expect(covers(warm!.meshes, rect.x1 - 0.3, z), `${id} east band`).toBe(true);
    }
  });

  it('is byte-stable across two builds of the same plan', () => {
    expect(buildDesignGround(buildPlacePlan())).toEqual(buildDesignGround(buildPlacePlan()));
    expect(buildDesignGround(buildIntegratedPlacePlan())).toEqual(buildDesignGround(buildIntegratedPlacePlan()));
  });

  it('emits valid meshes in the declared surface materials', () => {
    for (const plan of [buildPlacePlan(), buildIntegratedPlacePlan()]) {
      for (const group of buildDesignGround(plan)) {
        expect(group.meshes.length).toBeGreaterThan(0);
        for (const mesh of group.meshes) {
          expect(ALLOWED.has(mesh.material)).toBe(true);
          expect(builtMeshProblems(mesh)).toEqual([]);
          expect(mesh.positions.length % 3).toBe(0);
          expect(mesh.indices.length % 3).toBe(0);
          const vertexCount = mesh.positions.length / 3;
          for (const index of mesh.indices) {
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(vertexCount);
          }
        }
      }
    }
  });

  it('binds the one kerb strip to a mid-tone between the setts and the light paving', () => {
    const materials = neutralMaterials();
    const groups = buildDesignGround(buildIntegratedPlacePlan());
    const kerbGroup = groups.find((group) => group.name === 'ground-kerb');
    expect(kerbGroup).toBeDefined();
    expect(kerbGroup!.meshes.length).toBeGreaterThan(0);
    expect(kerbGroup!.surface).toBe('warmJoints');

    // Explicit albedo ordering: dark setts < kerb < light footway paving, in
    // every channel, so the kerb cannot read as a black seam or vanish.
    const sett = groundSurfaceFor(materials)('stone').diffuse;
    const kerb = designSurface('warmJoints', materials).diffuse;
    const paving = groundSurfaceFor(materials)('paving').diffuse;
    for (const channel of ['r', 'g', 'b'] as const) {
      expect(kerb[channel]).toBeGreaterThan(sett[channel]);
      expect(kerb[channel]).toBeLessThan(paving[channel]);
    }
  });

  it('keeps exactly one kerb strip at a street edge', () => {
    for (const plan of [buildPlacePlan(), buildIntegratedPlacePlan()]) {
      const groups = buildDesignGround(plan);
      const kerbGroups = groups.filter((group) => group.name.includes('kerb') && group.name !== 'ground-curb');
      expect(kerbGroups.map((group) => group.name)).toEqual(['ground-kerb']);
      expect(groups.map((group) => group.name)).not.toContain('ground-street-curb');

      const street = plan.streets.find((entry) => entry.id === 'street-primary-street');
      expect(street).toBeDefined();
      const x = 0;
      const z = street!.z0 + 0.07;
      // One strip at the footway height; no second rim stacked above it.
      expect(maxHeightAt(kerbGroups[0]!.meshes, x, z)).toBeCloseTo(PLATE, 6);
      const otherTop = Math.max(
        ...groups.filter((group) => group.name !== 'ground-kerb').map((group) => maxHeightAt(group.meshes, x, z)),
      );
      expect(otherTop).toBe(0);
    }
  });

  it('fits the composed fountain and its water inside the inner pocket focus envelope', () => {
    const plan = buildIntegratedPlacePlan();
    const pocket = plan.publicSpaces.find((space) => space.id === 'corner-pocket');
    expect(pocket?.focus).toBeDefined();
    const focus = pocket!.focus!;
    const groups = fountainGroups(plan);
    expect(groups.map((group) => group.name)).toEqual([...FOUNTAIN_GROUPS]);

    for (const group of groups) {
      for (const mesh of group.meshes) {
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const dx = (mesh.positions[i] ?? 0) - focus.x;
          const dz = (mesh.positions[i + 2] ?? 0) - focus.z;
          expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(focus.radius + 1e-6);
        }
      }
    }

    const water = groups.find((group) => group.name === 'ground-fountain-water');
    expect(water?.meshes.length).toBeGreaterThan(0);
    for (const mesh of water!.meshes) {
      expect(mesh.material).toBe('water');
      expect(mesh.indices.length).toBeGreaterThan(0);
      expect(mesh.positions.length).toBeGreaterThan(0);
    }
  });

  it('keeps the legacy fountain in its own baseline focus envelope', () => {
    const plan = buildPlacePlan();
    const focus = plan.publicSpaces.find((space) => space.id === 'corner-pocket')!.focus!;
    expect(focus).toEqual({ x: 9.8, z: 3.8, radius: 1.5 });
    for (const group of fountainGroups(plan)) {
      for (const mesh of group.meshes) {
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const dx = (mesh.positions[i] ?? 0) - focus.x;
          const dz = (mesh.positions[i + 2] ?? 0) - focus.z;
          expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(focus.radius + 1e-6);
        }
      }
    }
  });

  it('keeps a bounded fountain triangle budget', () => {
    const triangles = fountainGroups(buildIntegratedPlacePlan()).reduce(
      (total, group) => total + group.meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0),
      0,
    );
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(2000);
  });

  it('leaves plans without the corner-pocket room unchanged for both treatments', () => {
    const baseline = buildPlacePlan();
    const filteredBaseline = { ...baseline, publicSpaces: withoutRoom(baseline.publicSpaces, 'corner-pocket') };
    const baselineGroups = buildDesignGround(filteredBaseline);
    expect(baselineGroups.map((group) => group.name)).toEqual([
      'ground-curb',
      'ground-kerb',
      'ground-room',
      'ground-warm-strip',
      'ground-garden-path',
      'ground-cool-band',
    ]);
    expect(baselineGroups.some((group) => group.meshes.some((mesh) => mesh.material === 'water'))).toBe(false);

    const composed = buildIntegratedPlacePlan();
    const filteredComposed = { ...composed, publicSpaces: withoutRoom(composed.publicSpaces, 'corner-pocket') };
    const composedGroups = buildDesignGround(filteredComposed);
    expect(composedGroups.map((group) => group.name)).toEqual([
      'ground-kerb',
      'ground-warm-strip',
      'ground-garden-path',
      'ground-cool-band',
    ]);
    expect(composedGroups.some((group) => group.meshes.some((mesh) => mesh.material === 'water'))).toBe(false);
  });

  it('only changes the fountain treatment when unrelated plan data changes', () => {
    for (const plan of [buildPlacePlan(), buildIntegratedPlacePlan()]) {
      const baseline = buildDesignGround(plan);
      // Props and vegetation are not inputs to the designed ground; changing
      // them must leave every ground group byte-identical to the treated plan.
      const noisy = {
        ...plan,
        props: [...plan.props, { ...plan.props[0]!, id: 'unrelated-probe-prop' }],
        vegetation: [...plan.vegetation, { ...plan.vegetation[0]!, id: 'unrelated-probe-veg' }],
      };
      expect(buildDesignGround(noisy)).toEqual(baseline);
    }
  });
});
