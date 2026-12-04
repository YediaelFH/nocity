/**
 * Contract tests for the production scene vocabulary.
 *
 * Pure Vitest: no PlayCanvas, no DOM, no scene modules. The camera round-trip is
 * the guard that the scene's eye reconstruction and the anchor table agree, so a
 * capture cannot drift off the reviewed C2 pose unnoticed.
 */
import { describe, expect, it } from 'vitest';
import {
  ACCENT_NAMES,
  ACCENT_TINTS,
  BAY_WIDTH,
  FLOOR_HEIGHT,
  GAMEPLAY,
  GROWTH,
  PALETTE_NAMES,
  PALETTE_TINTS,
  anchorFromPose,
  builtMeshProblems,
  hasBuildingGeometry,
} from './contract';
import type { BuildingSpec, CameraAnchor, PaletteIndex, AccentIndex, BuiltMesh } from './contract';

/** The scene's eye reconstruction; mirrored here to prove the inverse. */
function eyeFor(anchor: CameraAnchor): [number, number, number] {
  const yaw = (anchor.yaw * Math.PI) / 180;
  const pitch = (anchor.pitch * Math.PI) / 180;
  const horizontal = anchor.distance * Math.cos(pitch);
  return [
    anchor.target[0] + horizontal * Math.sin(yaw),
    anchor.target[1] + anchor.distance * Math.sin(pitch),
    anchor.target[2] + horizontal * Math.cos(yaw),
  ];
}

function spec(overrides: Partial<BuildingSpec> = {}): BuildingSpec {
  return {
    id: 'opening-shophouse',
    x: 1.5,
    z: -3.2,
    width: 5.6,
    depth: 4.4,
    height: 5.2,
    ridge: 6.4,
    floors: 2,
    facing: 2,
    style: 'shophouse',
    roof: 'flat',
    palette: 0,
    accent: 1,
    features: ['storefront', 'sign', 'awning'],
    setback: 0.2,
    site: '0:0:2:1',
    ...overrides,
  };
}

describe('anchorFromPose', () => {
  it('reconstructs the C2 gameplay eye from the derived anchor', () => {
    const anchor = anchorFromPose(GAMEPLAY);
    const eye = eyeFor(anchor);
    for (let i = 0; i < 3; i++) {
      expect(Math.abs((eye[i] ?? 0) - (GAMEPLAY.eye[i] ?? 0))).toBeLessThanOrEqual(1e-6);
    }
    expect(anchor.target).toEqual([GAMEPLAY.target[0], GAMEPLAY.target[1], GAMEPLAY.target[2]]);
    expect(anchor.distance).toBeCloseTo(Math.hypot(12.5, 2.0, 15.2), 6);
    expect(anchor.yaw).toBeCloseTo((Math.atan2(12.5, 15.2) * 180) / Math.PI, 6);
    expect(anchor.pitch).toBeCloseTo((Math.atan2(2.0, Math.hypot(12.5, 15.2)) * 180) / Math.PI, 6);
  });
});

describe('GROWTH', () => {
  it('extends frontage toward grow and pins the opposite west edge', () => {
    const base = spec({ entrance: { x: 0.4, z: 0.05 } });
    const grown = GROWTH.extendFrontage(base, 3);
    expect(grown.width).toBeCloseTo(base.width + 3 * BAY_WIDTH, 12);
    // grow defaults to east: the west edge is pinned.
    expect(grown.x - grown.width / 2).toBeCloseTo(base.x - base.width / 2, 12);
    expect(grown.entrance).toEqual(base.entrance);
    expect(grown.entrance).not.toBe(base.entrance);
    expect(grown.facing).toBe(base.facing);
    expect(grown.z).toBe(base.z);
    expect(grown.depth).toBe(base.depth);
    expect(grown.site).toBe(base.site);
    expect(grown.growth).toEqual({ bays: 3, storeys: 0 });
    // The input is untouched: growth is pure.
    expect(base.width).toBe(5.6);
    expect(base.growth).toBeUndefined();
  });

  it('pins the east edge when grow is west', () => {
    const base = spec({ grow: 'west', entrance: { x: -2.1, z: 0.05 } });
    const grown = GROWTH.extendFrontage(base, 2);
    expect(grown.width).toBeCloseTo(base.width + 2 * BAY_WIDTH, 12);
    expect(grown.x + grown.width / 2).toBeCloseTo(base.x + base.width / 2, 12);
    expect(grown.entrance).toEqual(base.entrance);
    expect(grown.id).toBe(base.id);
    expect(grown.facing).toBe(base.facing);
    expect(grown.site).toBe(base.site);
    expect(grown.growth).toEqual({ bays: 2, storeys: 0 });
  });

  it('adds storeys to height, ridge and floor count and leaves footprint and entrance unchanged', () => {
    const base = spec({ height: 5.2, ridge: 6.4, floors: 2, entrance: { x: 0.4, z: 0.05 } });
    const grown = GROWTH.addStoreys(base, 2);
    expect(grown.height).toBeCloseTo(base.height + 2 * FLOOR_HEIGHT, 12);
    expect(grown.ridge).toBeCloseTo(base.ridge + 2 * FLOOR_HEIGHT, 12);
    expect(grown.floors).toBe(4);
    // Ground floor: same footprint, position, front, and entrance.
    expect(grown.width).toBe(base.width);
    expect(grown.depth).toBe(base.depth);
    expect(grown.x).toBe(base.x);
    expect(grown.z).toBe(base.z);
    expect(grown.facing).toBe(base.facing);
    expect(grown.setback).toBe(base.setback);
    expect(grown.entrance).toEqual(base.entrance);
    expect(grown.growth).toEqual({ bays: 0, storeys: 2 });
    expect(base.height).toBe(5.2);
  });
});

describe('palette and accent tables', () => {
  it('has one finite tint per name in the documented bands', () => {
    expect(PALETTE_TINTS).toHaveLength(PALETTE_NAMES.length);
    expect(PALETTE_TINTS).toHaveLength(6);
    expect(ACCENT_TINTS).toHaveLength(ACCENT_NAMES.length);
    expect(ACCENT_TINTS).toHaveLength(5);
    // Plaster: warm, bright carrier band.
    for (const tint of PALETTE_TINTS) {
      expect(tint).toHaveLength(3);
      for (const channel of tint) {
        expect(Number.isFinite(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0.4);
        expect(channel).toBeLessThanOrEqual(1.0);
      }
    }
    // Cloth: intentionally darker/richer band (deep green, dusty red).
    for (const tint of ACCENT_TINTS) {
      expect(tint).toHaveLength(3);
      for (const channel of tint) {
        expect(Number.isFinite(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0.25);
        expect(channel).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it('has one valid tint row per palette and accent name', () => {
    expect(PALETTE_TINTS).toHaveLength(PALETTE_NAMES.length);
    expect(ACCENT_TINTS).toHaveLength(ACCENT_NAMES.length);
    const inBand = (table: readonly (readonly [number, number, number])[], min: number): void => {
      for (const tint of table) {
        expect(tint).toHaveLength(3);
        for (const channel of tint) {
          expect(Number.isFinite(channel)).toBe(true);
          expect(channel).toBeGreaterThanOrEqual(min);
          expect(channel).toBeLessThanOrEqual(1.0);
        }
      }
    };
    inBand(PALETTE_TINTS, 0.4);
    inBand(ACCENT_TINTS, 0.25);
  });

  it('is deterministic and pure', () => {
    const base = spec();
    const a = { frontage: GROWTH.extendFrontage(base, 2), storeys: GROWTH.addStoreys(base, 1) };
    const b = { frontage: GROWTH.extendFrontage(base, 2), storeys: GROWTH.addStoreys(base, 1) };
    expect(a).toEqual(b);
    expect(a.frontage).not.toBe(b.frontage);
    expect(a.frontage.features).toEqual(base.features);
    expect(base.features).toHaveLength(3);
  });
});

describe('BuiltMesh validation', () => {
  const triangle = (overrides: Partial<BuiltMesh> = {}): BuiltMesh => ({
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
    material: 'plaster',
    ...overrides,
  });

  it('accepts a valid triangle mesh with no problems', () => {
    expect(builtMeshProblems(triangle())).toEqual([]);
  });

  it('accepts a mesh without normals or uvs', () => {
    expect(builtMeshProblems(triangle({ normals: undefined, uvs: undefined }))).toEqual([]);
  });

  it('names malformed positions', () => {
    const problems = builtMeshProblems(triangle({ positions: [0, 0, 0, 1, 0] }));
    expect(problems).toContain('positions must be a positive multiple of 3');
  });

  it('names malformed indices', () => {
    const problems = builtMeshProblems(triangle({ indices: [0, 1] }));
    expect(problems).toContain('indices must be a positive multiple of 3');
  });

  it('names mismatched normals', () => {
    const problems = builtMeshProblems(triangle({ normals: [0, 0, 1] }));
    expect(problems).toContain('normals must have the same length as positions');
  });

  it('names mismatched uvs', () => {
    const problems = builtMeshProblems(triangle({ uvs: [0, 0, 1, 0] }));
    expect(problems).toContain('uvs must be vertexCount * 2');
  });

  it('names an out-of-range index', () => {
    const problems = builtMeshProblems(triangle({ indices: [0, 1, 9] }));
    expect(problems).toContain('index 9 is out of range [0, 3)');
  });
});

describe('hasBuildingGeometry', () => {
  const box = { x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, material: 'wall' as const };

  it('is true for boxes only, meshes only, and both', () => {
    const base = { id: 'x', palette: 0 as PaletteIndex, accent: 0 as AccentIndex };
    expect(hasBuildingGeometry({ ...base, boxes: [box] })).toBe(true);
    expect(
      hasBuildingGeometry({
        ...base,
        meshes: [
          {
            positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
            indices: [0, 1, 2],
            material: 'roof',
          },
        ],
      }),
    ).toBe(true);
    expect(hasBuildingGeometry({ ...base, boxes: [box], meshes: [{ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], material: 'glass' }] })).toBe(true);
  });

  it('is false when neither is present or both are empty', () => {
    const base = { id: 'x', palette: 0 as PaletteIndex, accent: 0 as AccentIndex };
    expect(hasBuildingGeometry(base)).toBe(false);
    expect(hasBuildingGeometry({ ...base, boxes: [], meshes: [] })).toBe(false);
  });
});
