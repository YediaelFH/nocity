/**
 * Designed-ground invariants: stable group order, valid meshes, the fitted
 * corner-pocket fountain, unchanged legacy groups for the non-composed plan,
 * and unchanged ground when only props/vegetation change.
 * Pure: no PlayCanvas, no DOM.
 */
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { MaterialKey, PublicSpaceSpec } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from '../place/district';
import { DESIGN_KEYS, buildDesignGround } from './designGround';

const ALLOWED: ReadonlySet<MaterialKey> = new Set(DESIGN_KEYS);
const FOUNTAIN_GROUPS = ['ground-fountain-stone', 'ground-fountain-water'] as const;
const LEGACY_GROUPS = [
  'ground-curb',
  'ground-fountain-stone',
  'ground-fountain-water',
  'ground-street-curb',
  'ground-room',
  'ground-warm-strip',
  'ground-garden-path',
  'ground-cool-band',
] as const;
const INNER_GROUPS = [
  'ground-fountain-stone',
  'ground-fountain-water',
  'ground-street-curb',
  'ground-warm-strip',
  'ground-garden-path',
  'ground-cool-band',
] as const;

function withoutRoom(publicSpaces: readonly PublicSpaceSpec[], id: string): PublicSpaceSpec[] {
  return publicSpaces
    .filter((space) => space.id !== id)
    .map((space) => (space.focus ? { ...space, focus: { ...space.focus } } : { ...space }));
}

function fountainGroups(plan: ReturnType<typeof buildPlacePlan>) {
  return buildDesignGround(plan).filter((group) => (FOUNTAIN_GROUPS as readonly string[]).includes(group.name));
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
      'ground-street-curb',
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
      'ground-street-curb',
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
