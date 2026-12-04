import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { builtMeshProblems, hasBuildingGeometry, type BuildingSpec, type BuiltBuilding } from '../contract';
import { entranceWorld, localPose } from './contract';
import { LANDMARK_SPEC, buildLandmark, buildLandmarkGeometry } from './landmark';
import { RecordingBuilder, type RecordedCall } from './testKit';

type P = readonly [number, number, number];
type Facing = 0 | 1 | 2 | 3;

/** Inverse of `bakeMeshes` rotation, so silhouette and envelope can be checked in kit space. */
function localVertices(built: BuiltBuilding, spec: BuildingSpec): P[] {
  const rad = (localPose(spec).yaw * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const out: P[] = [];
  for (const mesh of built.meshes ?? []) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const dx = mesh.positions[i]! - spec.x;
      const y = mesh.positions[i + 1]!;
      const dz = mesh.positions[i + 2]! - spec.z;
      out.push([dx * cos - dz * sin, y, dx * sin + dz * cos]);
    }
  }
  return out;
}

function localGlowPoints(built: BuiltBuilding, spec: BuildingSpec): P[] {
  const rad = (localPose(spec).yaw * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const out: P[] = [];
  for (const mesh of built.meshes ?? []) {
    if (mesh.material !== 'windowGlow') continue;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const dx = mesh.positions[i]! - spec.x;
      const y = mesh.positions[i + 1]!;
      const dz = mesh.positions[i + 2]! - spec.z;
      out.push([dx * cos - dz * sin, y, dx * sin + dz * cos]);
    }
  }
  return out;
}

function callRange(call: RecordedCall): readonly [number, number] {
  if (call.y0 !== undefined && call.y1 !== undefined) return [call.y0, call.y1];
  const ys = call.points.map((point) => point[1]);
  return [Math.min(...ys), Math.max(...ys)];
}

/** Horizontal extent of every emitted part that crosses the slice plane. */
function stageSpan(calls: readonly RecordedCall[], y: number): number {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const call of calls) {
    const [y0, y1] = callRange(call);
    if (y < y0 - 1e-6 || y > y1 + 1e-6) continue;
    const points = call.footprint ? call.footprint.map(([x, z]): P => [x, y, z]) : call.points;
    for (const [x, , z] of points) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (minX === Number.POSITIVE_INFINITY) return 0;
  return Math.max(maxX - minX, maxZ - minZ);
}

describe('Nocity Tower landmark geometry', () => {
  it('emits finite, valid smooth meshes and no boxes', () => {
    const built = buildLandmark();
    expect(built.id).toBe(LANDMARK_SPEC.id);
    expect(hasBuildingGeometry(built)).toBe(true);
    expect(built.boxes).toBeUndefined();
    expect(built.meshes?.length ?? 0).toBeGreaterThan(0);

    for (const mesh of built.meshes ?? []) {
      expect(builtMeshProblems(mesh)).toEqual([]);
      for (const value of [...mesh.positions, ...(mesh.normals ?? []), ...(mesh.uvs ?? []), ...mesh.indices]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }

    const materials = new Set((built.meshes ?? []).map((mesh) => mesh.material));
    for (const key of ['stone', 'plaster', 'glass', 'windowGlow', 'metal', 'roof', 'timber', 'paintedWood'] as const) {
      expect(materials.has(key)).toBe(true);
    }
  });

  it('is deterministic and never mutates the supplied spec', () => {
    const before = structuredClone(LANDMARK_SPEC);
    expect(JSON.stringify(buildLandmark())).toBe(JSON.stringify(buildLandmark()));
    expect(JSON.stringify(buildLandmark())).toBe(JSON.stringify(buildLandmark({ ...LANDMARK_SPEC })));
    expect(LANDMARK_SPEC).toEqual(before);
  });

  it('fits inside the supplied footprint and height envelope', () => {
    const spec = LANDMARK_SPEC;
    const points = localVertices(buildLandmark(spec), spec);
    const halfWidth = spec.width / 2;
    let top = 0;
    for (const [x, y, z] of points) {
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(-halfWidth - 0.16);
      expect(x).toBeLessThanOrEqual(halfWidth + 0.16);
      expect(z).toBeGreaterThanOrEqual(-spec.depth - 0.16);
      expect(z).toBeLessThanOrEqual(0.16);
      expect(y).toBeGreaterThanOrEqual(-0.01);
      expect(y).toBeLessThanOrEqual(spec.ridge + 0.25);
      top = Math.max(top, y);
    }
    expect(top).toBeGreaterThan(spec.height);
    expect(top).toBeLessThanOrEqual(spec.ridge + 0.25);
  });

  it('reads as an articulated tower with distinct setbacks, gallery and crown', () => {
    const spec = LANDMARK_SPEC;
    const total = Math.max(spec.ridge, spec.height);
    const builder = new RecordingBuilder();
    buildLandmarkGeometry(spec, { builder, groundY: 0 });
    const calls = builder.calls;

    const base = stageSpan(calls, total * 0.15);
    const shaft = stageSpan(calls, total * 0.37);
    const gallery = stageSpan(calls, total * 0.706);
    const upper = stageSpan(calls, total * 0.8);
    const crown = stageSpan(calls, total * 0.853);
    const lantern = stageSpan(calls, total * 0.947);

    expect(base).toBeGreaterThan(shaft + 0.5);
    expect(gallery).toBeGreaterThan(shaft + 0.3);
    expect(shaft).toBeGreaterThan(upper + 0.4);
    expect(upper).toBeGreaterThan(crown + 0.3);
    expect(crown).toBeGreaterThan(lantern + 0.5);

    // Six authored reads, including the base, shaft, gallery, upper shaft,
    // crown and lantern, must not collapse into one repeated width.
    const distinct = new Set([base, shaft, gallery, upper, crown, lantern].map((width) => Math.round(width * 10)));
    expect(distinct.size).toBeGreaterThanOrEqual(5);
  });

  it('keeps the entrance on the supplied anchor and turns the front toward facing', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const spec: BuildingSpec = {
        ...LANDMARK_SPEC,
        id: `noc-city-tower-${facing}`,
        x: 8,
        z: -3,
        facing,
        entrance: { x: 8, z: -3 },
      };
      const built = buildLandmark(spec);
      const rad = (localPose(spec).yaw * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const points = localVertices(built, spec);

      for (const [x, y, z] of points) {
        expect(x).toBeGreaterThanOrEqual(-spec.width / 2 - 0.16);
        expect(x).toBeLessThanOrEqual(spec.width / 2 + 0.16);
        expect(z).toBeGreaterThanOrEqual(-spec.depth - 0.16);
        expect(z).toBeLessThanOrEqual(0.16);
        expect(y).toBeGreaterThanOrEqual(-0.01);
      }

      const glow = localGlowPoints(built, spec).filter(
        ([, y, z]) => y > 0.5 && y < LANDMARK_SPEC.height * 0.4 && z > -0.3,
      );
      expect(glow.length).toBeGreaterThan(0);
      const meanX = glow.reduce((sum, [x]) => sum + x, 0) / glow.length;
      expect(Math.abs(meanX)).toBeLessThan(0.06);

      // The entrance cluster stays on the front plane and rotates with the facing.
      const localToWorldX = meanX * cos + -0.05 * sin + spec.x;
      const localToWorldZ = -meanX * sin + -0.05 * cos + spec.z;
      const anchor = entranceWorld(spec);
      expect(Math.hypot(localToWorldX - anchor.x, localToWorldZ - anchor.z)).toBeLessThan(0.08);
    }
  });

  // Feature: place-visual, Property 2: Ambient architecture respects envelopes and neighbours
  it('holds the landmark footprint and height envelope for any in-range spec', () => {
    fc.assert(
      fc.property(
        fc.record({
          width: fc.double({ min: 3.2, max: 6.4, noNaN: true }),
          depth: fc.double({ min: 3.2, max: 6.4, noNaN: true }),
          height: fc.double({ min: 7.5, max: 13, noNaN: true }),
          extra: fc.double({ min: 1.5, max: 4, noNaN: true }),
          facing: fc.integer({ min: 0, max: 3 }),
          x: fc.double({ min: -50, max: 50, noNaN: true }),
          z: fc.double({ min: -50, max: 50, noNaN: true }),
        }),
        (input) => {
          const spec: BuildingSpec = {
            ...LANDMARK_SPEC,
            id: 'noc-city-tower-property',
            width: input.width,
            depth: input.depth,
            height: input.height,
            ridge: input.height + input.extra,
            facing: input.facing as Facing,
            x: input.x,
            z: input.z,
            entrance: { x: input.x, z: input.z },
          };
          const built = buildLandmark(spec);
          const meshes = built.meshes ?? [];
          if (meshes.length === 0) return false;
          for (const mesh of meshes) if (builtMeshProblems(mesh).length > 0) return false;

          const points = localVertices(built, spec);
          let top = 0;
          for (const [x, y, z] of points) {
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
              throw new Error(`non-finite vertex ${x},${y},${z}`);
            }
            if (x < -spec.width / 2 - 0.16 || x > spec.width / 2 + 0.16) {
              throw new Error(`x=${x} outside halfWidth=${spec.width / 2}`);
            }
            if (z < -spec.depth - 0.16 || z > 0.16) {
              throw new Error(
                `z=${z} outside depth=${spec.depth} spec=${JSON.stringify({
                  width: spec.width,
                  depth: spec.depth,
                  height: spec.height,
                  ridge: spec.ridge,
                  facing: spec.facing,
                  x: spec.x,
                  z: spec.z,
                })}`,
              );
            }
            if (y < -0.01 || y > spec.ridge + 0.25) {
              throw new Error(`y=${y} outside ridge=${spec.ridge}`);
            }
            top = Math.max(top, y);
          }
          if (top < spec.height) throw new Error(`top=${top} below height=${spec.height}`);
          if (JSON.stringify(built) !== JSON.stringify(buildLandmark(spec))) throw new Error('non-deterministic');
          return true;
        },
      ),
      { numRuns: 100 },
    );
  });
});
