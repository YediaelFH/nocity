/**
 * Designed-ground invariants: stable group order, valid meshes, the fitted
 * corner-pocket fountain, and unchanged ground for plans without that room.
 * Pure: no PlayCanvas, no DOM.
 */
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { MaterialKey, PublicSpaceSpec } from '../contract';
import { buildPlacePlan } from '../place/district';
import { DESIGN_KEYS, buildDesignGround } from './designGround';

const ALLOWED: ReadonlySet<MaterialKey> = new Set(DESIGN_KEYS);
const FOUNTAIN_GROUPS = ['ground-fountain-stone', 'ground-fountain-water'] as const;

function withoutRoom(publicSpaces: readonly PublicSpaceSpec[], id: string): PublicSpaceSpec[] {
  return publicSpaces
    .filter((space) => space.id !== id)
    .map((space) => (space.focus ? { ...space, focus: { ...space.focus } } : { ...space }));
}

describe('buildDesignGround', () => {
  it('is deterministic and keeps a stable group order', () => {
    const plan = buildPlacePlan();
    const groups = buildDesignGround(plan);
    const names = groups.map((group) => group.name);
    expect(names).toEqual(buildDesignGround(buildPlacePlan()).map((group) => group.name));
    expect(names).toEqual([
      'ground-curb',
      'ground-fountain-stone',
      'ground-fountain-water',
      'ground-street-curb',
      'ground-room',
      'ground-warm-strip',
      'ground-garden-path',
      'ground-cool-band',
    ]);
    expect(names.indexOf('ground-garden-path')).toBeLessThan(names.indexOf('ground-cool-band'));
    expect(names.indexOf('ground-fountain-stone')).toBeLessThan(names.indexOf('ground-fountain-water'));
  });

  it('is byte-stable across two builds of the same plan', () => {
    const first = buildDesignGround(buildPlacePlan());
    const second = buildDesignGround(buildPlacePlan());
    expect(second).toEqual(first);
  });

  it('emits valid meshes in the declared surface materials', () => {
    const groups = buildDesignGround(buildPlacePlan());
    for (const group of groups) {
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
  });

  it('fits the fountain and its water inside the corner-pocket focus envelope', () => {
    const plan = buildPlacePlan();
    const pocket = plan.publicSpaces.find((space) => space.id === 'corner-pocket');
    expect(pocket?.focus).toBeDefined();
    const focus = pocket!.focus!;
    const groups = buildDesignGround(plan).filter((group) =>
      (FOUNTAIN_GROUPS as readonly string[]).includes(group.name),
    );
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

  it('keeps a bounded fountain triangle budget', () => {
    const groups = buildDesignGround(buildPlacePlan()).filter((group) =>
      (FOUNTAIN_GROUPS as readonly string[]).includes(group.name),
    );
    const triangles = groups.reduce(
      (total, group) => total + group.meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0),
      0,
    );
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(2000);
  });

  it('leaves plans without the corner-pocket room unchanged', () => {
    const plan = buildPlacePlan();
    const filtered = { ...plan, publicSpaces: withoutRoom(plan.publicSpaces, 'corner-pocket') };
    const groups = buildDesignGround(filtered);
    const names = groups.map((group) => group.name);

    expect(names).not.toContain('ground-fountain-stone');
    expect(names).not.toContain('ground-fountain-water');
    expect(groups.some((group) => group.meshes.some((mesh) => mesh.material === 'water'))).toBe(false);
    expect(names).toEqual([
      'ground-curb',
      'ground-street-curb',
      'ground-room',
      'ground-warm-strip',
      'ground-garden-path',
      'ground-cool-band',
    ]);
  });
});
