import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PLATE } from '../../layout';
import { buildIntegratedPlacePlan } from '../place/district';
import { builtMeshProblems, hasBuildingGeometry, type BuildingSpec, type BuiltBuilding } from '../contract';
import { entranceWorld, localPose } from './contract';
import { MeshBuilder } from './kit';
import { LANDMARK_SPEC, buildLandmark, buildLandmarkGeometry, buildPlacedLandmark } from './landmark';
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

interface Aabb {
  readonly min: P;
  readonly max: P;
}

function callAabb(call: RecordedCall): Aabb {
  const xs = call.points.map((point) => point[0]);
  const ys = call.points.map((point) => point[1]);
  const zs = call.points.map((point) => point[2]);
  return {
    min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
  };
}

/** Strict overlap, so parts that merely touch a boundary are not blockers. */
function intersects(a: Aabb, b: Aabb, epsilon = 1e-6): boolean {
  return (
    a.min[0] < b.max[0] - epsilon &&
    a.max[0] > b.min[0] + epsilon &&
    a.min[1] < b.max[1] - epsilon &&
    a.max[1] > b.min[1] + epsilon &&
    a.min[2] < b.max[2] - epsilon &&
    a.max[2] > b.min[2] + epsilon
  );
}

/** The door leaf is the one wide, thin timber box in the base. */
function leafCall(calls: readonly RecordedCall[]): RecordedCall {
  const leaves = calls.filter(
    (call) =>
      call.method === 'box' &&
      call.key === 'timber' &&
      (call.size?.[0] ?? 0) > 0.6 &&
      (call.size?.[1] ?? 0) > 0.8 &&
      (call.size?.[2] ?? 1) <= 0.08,
  );
  expect(leaves).toHaveLength(1);
  return leaves[0]!;
}

/** Stone boxes under the leaf and aligned with its width are stair treads. */
function approachCalls(calls: readonly RecordedCall[], leaf: Aabb): RecordedCall[] {
  return calls.filter((call) => {
    if (call.method !== 'box' || call.key !== 'stone' || !call.size) return false;
    const box = callAabb(call);
    return box.max[1] <= leaf.min[1] + 1e-6 && box.min[0] >= leaf.min[0] - 0.03 && box.max[0] <= leaf.max[0] + 0.03;
  });
}

/**
 * Checks the entrance as built: a recessed leaf that no stone crosses, a clear
 * volume in front of it, and an unbroken stair from ground to the sill.
 */
function assertEntranceRepair(spec: BuildingSpec): RecordedCall[] {
  const builder = new RecordingBuilder();
  buildLandmarkGeometry(spec, { builder, groundY: 0 });
  const calls = builder.calls;

  const leaf = callAabb(leafCall(calls));
  expect(leaf.max[2]).toBeLessThan(-0.5);
  expect(leaf.min[1]).toBeGreaterThan(0.4);

  // No stone (water table, plinth, jamb) may occupy the leaf volume.
  const leafVolume: Aabb = {
    min: [leaf.min[0] + 0.005, leaf.min[1] + 0.005, leaf.min[2] + 0.005],
    max: [leaf.max[0] - 0.005, leaf.max[1] - 0.005, leaf.max[2] - 0.005],
  };
  const leafBlockers = calls.filter((call) => call.key === 'stone' && intersects(callAabb(call), leafVolume));
  expect(leafBlockers).toEqual([]);

  // The opening remains clear in front of the leaf: a person can stand there.
  const clearance: Aabb = {
    min: [leaf.min[0] + 0.05, leaf.min[1] + 0.15, leaf.max[2] + 0.12],
    max: [leaf.max[0] - 0.05, leaf.max[1] - 0.1, leaf.max[2] + 0.5],
  };
  const occupancy = calls.filter((call) => intersects(callAabb(call), clearance));
  expect(occupancy).toEqual([]);

  const steps = approachCalls(calls, leaf).sort((a, b) => callAabb(a).max[1] - callAabb(b).max[1]);
  expect(steps.length).toBeGreaterThanOrEqual(4);
  const tops = steps.map((call) => callAabb(call).max[1]);
  const fronts = steps.map((call) => callAabb(call).max[2]);

  expect(tops[0]).toBeGreaterThan(0.05);
  expect(tops[0]).toBeLessThanOrEqual(0.18);
  expect(tops[tops.length - 1]).toBeCloseTo(leaf.min[1], 6);
  expect(fronts[0]).toBeGreaterThan(0);
  expect(fronts[0]).toBeLessThanOrEqual(0.16);
  for (let i = 1; i < steps.length; i++) {
    const rise = tops[i]! - tops[i - 1]!;
    expect(rise).toBeGreaterThan(0);
    expect(rise).toBeLessThanOrEqual(0.18);
    expect(fronts[i - 1]! - fronts[i]!).toBeGreaterThanOrEqual(0.1);
  }

  return calls;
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

/** Horizontal extent of the prism footprints crossing the slice plane. */
function prismSpan(calls: readonly RecordedCall[], y: number): number {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const call of calls) {
    if (call.method !== 'prism' || !call.footprint) continue;
    const [y0, y1] = callRange(call);
    if (y < y0 - 1e-6 || y > y1 + 1e-6) continue;
    for (const [x, z] of call.footprint) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (minX === Number.POSITIVE_INFINITY) return 0;
  return Math.max(maxX - minX, maxZ - minZ);
}

interface TowerStages {
  readonly total: number;
  readonly baseTop: number;
  readonly galleryY: number;
  readonly galleryTop: number;
  readonly upperSpan: number;
  readonly secondShaftY: number;
  readonly crown1Top: number;
  readonly crown2Top: number;
  readonly crownTop: number;
}

/**
 * Mirrors the authored vertical staging so tests can sample it without
 * importing private constants. Only heights are duplicated; every width is
 * measured from the recorded geometry.
 */
function towerStages(spec: BuildingSpec): TowerStages {
  const total = Math.max(spec.ridge, spec.height);
  const baseTop = total * 0.3;
  const galleryY = Math.min(
    Math.max(spec.height, baseTop + total * 0.12),
    Math.max(baseTop + total * 0.18, total * 0.72),
  );
  const galleryThickness = Math.max(0.2, total * 0.022);
  const galleryTop = galleryY + galleryThickness;
  const upperSpan = Math.max(0.6, total - galleryTop);
  const secondShaftY = galleryTop + upperSpan * 0.4;
  return {
    total,
    baseTop,
    galleryY,
    galleryTop,
    upperSpan,
    secondShaftY,
    crown1Top: secondShaftY + upperSpan * 0.16,
    crown2Top: secondShaftY + upperSpan * 0.24,
    crownTop: secondShaftY + upperSpan * 0.3,
  };
}

function recordCalls(spec: BuildingSpec): readonly RecordedCall[] {
  const builder = new RecordingBuilder();
  buildLandmarkGeometry(spec, { builder, groundY: 0 });
  return builder.calls;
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
    expect(distinct.size).toBe(6);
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

  it('leaves the arched entrance unblocked with a continuous stepped approach', () => {
    assertEntranceRepair({ ...LANDMARK_SPEC, x: 0, z: 0, entrance: { x: 0, z: 0 } });

    // A non-central but valid anchor keeps the same repair and stays in bounds.
    const offset: BuildingSpec = { ...LANDMARK_SPEC, x: 0, z: 0, entrance: { x: 0.8, z: 0 } };
    const calls = assertEntranceRepair(offset);
    const leaf = callAabb(leafCall(calls));
    expect((leaf.min[0] + leaf.max[0]) / 2).toBeCloseTo(0.8, 6);

    // Even an over-wide anchor is clamped clear of the front corner buttress.
    const extreme: BuildingSpec = { ...LANDMARK_SPEC, x: 0, z: 0, entrance: { x: 3, z: 0 } };
    const extremeCalls = assertEntranceRepair(extreme);
    const extremeLeaf = callAabb(leafCall(extremeCalls));
    expect(extremeLeaf.min[0]).toBeGreaterThan(0);
    expect(extremeLeaf.max[0]).toBeLessThan(LANDMARK_SPEC.width / 2 - 0.3);

    for (const [x, y, z] of localVertices(buildLandmark(offset), offset)) {
      expect(x).toBeGreaterThanOrEqual(-offset.width / 2 - 0.16);
      expect(x).toBeLessThanOrEqual(offset.width / 2 + 0.16);
      expect(z).toBeGreaterThanOrEqual(-offset.depth - 0.16);
      expect(z).toBeLessThanOrEqual(0.16);
      expect(y).toBeGreaterThanOrEqual(-0.01);
    }
  });

  it('carries a lit vertical sign band on the front above the gallery', () => {
    const spec = LANDMARK_SPEC;
    const stages = towerStages(spec);
    const calls = recordCalls(spec);

    // The sign board is a front-face element, fully above the gallery floor.
    const boards = calls.filter((call) => {
      if (call.key !== 'sign') return false;
      const [y0] = callRange(call);
      if (y0 < stages.galleryY) return false;
      const box = callAabb(call);
      return box.min[2] > -spec.depth * 0.5 && box.max[2] <= 0.16;
    });
    expect(boards.length).toBeGreaterThanOrEqual(1);
    const board = callAabb(boards[0]!);
    const width = board.max[0] - board.min[0];
    const height = board.max[1] - board.min[1];
    expect(height).toBeGreaterThan(width);
    expect(height).toBeGreaterThan(0.8);

    // A warm inset band sits inside the sign board's footprint.
    const glow = calls.filter((call) => {
      if (call.key !== 'windowGlow') return false;
      const box = callAabb(call);
      return (
        box.min[0] >= board.min[0] - 0.05 &&
        box.max[0] <= board.max[0] + 0.05 &&
        box.min[1] >= board.min[1] - 0.05 &&
        box.max[1] <= board.max[1] + 0.05 &&
        box.max[2] > board.min[2] - 0.1
      );
    });
    expect(glow.length).toBeGreaterThanOrEqual(1);

    // The whole assembly is flush: at most 0.06 m proud of the shaft face.
    const shaft = calls.find(
      (call) =>
        call.method === 'prism' &&
        Math.abs((call.y0 ?? NaN) - stages.galleryTop) < 1e-6 &&
        Math.abs((call.y1 ?? NaN) - stages.secondShaftY) < 1e-6,
    );
    expect(shaft?.footprint).toBeDefined();
    const shaftFront = Math.max(...(shaft?.footprint ?? []).map(([, z]) => z));
    const band = calls.filter((call) => {
      const box = callAabb(call);
      return (
        box.min[1] >= board.min[1] - 0.02 &&
        box.max[1] <= board.max[1] + 0.02 &&
        box.min[0] >= board.min[0] - 0.1 &&
        box.max[0] <= board.max[0] + 0.1 &&
        box.max[2] > shaftFront
      );
    });
    expect(band.length).toBeGreaterThanOrEqual(3);
    const proud = Math.max(...band.map((call) => callAabb(call).max[2])) - shaftFront;
    expect(proud).toBeGreaterThan(0);
    expect(proud).toBeLessThanOrEqual(0.06);
  });

  it('steps a diminishing crown above the gallery', () => {
    const spec = LANDMARK_SPEC;
    const stages = towerStages(spec);
    const calls = recordCalls(spec);

    // Sample the three crown tier bodies between their cap slabs.
    const tiers = [
      prismSpan(calls, (stages.secondShaftY + 0.06 + stages.crown1Top) / 2),
      prismSpan(calls, (stages.crown1Top + 0.08 + stages.crown2Top) / 2),
      prismSpan(calls, (stages.crown2Top + 0.08 + stages.crownTop) / 2),
    ] as const;
    expect(tiers[0]).toBeGreaterThan(tiers[1] + 0.2);
    expect(tiers[1]).toBeGreaterThan(tiers[2] + 0.2);

    // Every tier is narrower than the upper shaft it crowns, and the crown top
    // stays above the gallery so the steps read in silhouette.
    const upperWidth = stageSpan(calls, (stages.galleryTop + stages.secondShaftY) / 2);
    for (const tier of tiers) expect(tier).toBeLessThan(upperWidth - 0.4);
    expect(stages.crownTop).toBeGreaterThan(stages.galleryY);
    // The lantern stays contained inside the narrowest crown tier.
    expect(stageSpan(calls, stages.crownTop + 0.35)).toBeLessThan(tiers[2] - 0.05);
  });

  it('wraps the footprint with a plinth and buttresses continuous to the first setback', () => {
    const spec = LANDMARK_SPEC;
    const stages = towerStages(spec);
    const calls = recordCalls(spec);

    // Ground-bearing stone prisms are the socle and the plinth.
    const baseLayer = calls.filter((call) => {
      if (call.method !== 'prism' || call.key !== 'stone' || !call.footprint) return false;
      return callRange(call)[0] <= 1e-6;
    });
    expect(baseLayer.length).toBeGreaterThanOrEqual(2);

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const call of baseLayer) {
      for (const [x, z] of call.footprint ?? []) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
    }
    // The plinth reaches every footprint edge and the front plane.
    expect(minX).toBeLessThanOrEqual(-spec.width / 2 + 1e-6);
    expect(maxX).toBeGreaterThanOrEqual(spec.width / 2 - 1e-6);
    expect(minZ).toBeLessThanOrEqual(-spec.depth + 1e-6);
    expect(maxZ).toBeGreaterThanOrEqual(0);
    // ...and stays inside the detail allowance.
    expect(maxX - minX).toBeLessThanOrEqual(spec.width + 0.32);
    expect(maxZ - minZ).toBeLessThanOrEqual(spec.depth + 0.32);

    // One continuous buttress per corner, from the socle to the first setback.
    const centerZ = -spec.depth / 2;
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const found = calls.some((call) => {
          if (call.method !== 'box' || call.key !== 'stone') return false;
          const [y0, y1] = callRange(call);
          const box = callAabb(call);
          const cx = (box.min[0] + box.max[0]) / 2;
          const cz = (box.min[2] + box.max[2]) / 2;
          const side = sx < 0 ? cx < -0.2 : cx > 0.2;
          const face = sz > 0 ? cz > centerZ + 0.2 : cz < centerZ - 0.2;
          return side && face && y0 <= 0.6 && y1 >= stages.baseTop - 0.05 && y1 - y0 > stages.baseTop * 0.5;
        });
        expect(found).toBe(true);
      }
    }

    // A dark band lines the portal reveal on the front face.
    const portalBand = calls.filter((call) => {
      if (call.key !== 'interior') return false;
      const box = callAabb(call);
      return box.max[2] > -0.2 && box.min[1] < stages.baseTop;
    });
    expect(portalBand.length).toBeGreaterThanOrEqual(2);
  });

  it('lights at least two front shaft windows between the base and the gallery', () => {
    const spec = LANDMARK_SPEC;
    const stages = towerStages(spec);
    const calls = recordCalls(spec);

    const frontWindows = calls.filter((call) => {
      if (call.key !== 'windowGlow') return false;
      const [y0, y1] = callRange(call);
      if (y0 < stages.baseTop || y1 > stages.galleryY) return false;
      const box = callAabb(call);
      return box.min[2] > -1.2 && box.max[2] < -0.3;
    });
    expect(frontWindows.length).toBeGreaterThanOrEqual(2);

    // Two distinct levels, on both sides of the central pilaster.
    const levels = new Set(
      frontWindows.map((call) => Math.round(((callRange(call)[0] + callRange(call)[1]) / 2) * 10)),
    );
    expect(levels.size).toBeGreaterThanOrEqual(2);
    const centers = frontWindows.map((call) => {
      const box = callAabb(call);
      return (box.min[0] + box.max[0]) / 2;
    });
    expect(Math.min(...centers)).toBeLessThan(-0.2);
    expect(Math.max(...centers)).toBeGreaterThan(0.2);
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

// ---------------------------------------------------------------------------
// World-centred placement contract (Task 5.12)
// ---------------------------------------------------------------------------

/** Independent cardinal yaw, so the test does not reuse the kit's pose. */
function facingYaw(facing: Facing): number {
  return facing === 0 ? 180 : facing === 1 ? 90 : facing === 2 ? 0 : -90;
}

interface Frame {
  readonly originX: number;
  readonly originZ: number;
  readonly rad: number;
  readonly localWidth: number;
  readonly localDepth: number;
}

/**
 * Independent implementation of the world-footprint-centre contract: width and
 * depth are world x/z extents, so east/west facings swap them onto the kit's
 * local frontage/depth axes. The front-plane origin is half the local depth
 * from the world centre along the facing normal.
 */
function towerFrame(spec: BuildingSpec): Frame {
  const lateral = spec.facing === 0 || spec.facing === 2;
  const localWidth = Math.max(1.2, lateral ? spec.width : spec.depth);
  const localDepth = Math.max(1.2, lateral ? spec.depth : spec.width);
  const rad = (facingYaw(spec.facing) * Math.PI) / 180;
  return {
    originX: spec.x + (localDepth / 2) * Math.sin(rad),
    originZ: spec.z + (localDepth / 2) * Math.cos(rad),
    rad,
    localWidth,
    localDepth,
  };
}

function localToWorld(frame: Frame, x: number, y: number, z: number, groundY = 0): P {
  const cos = Math.cos(frame.rad);
  const sin = Math.sin(frame.rad);
  return [frame.originX + x * cos + z * sin, y + groundY, frame.originZ - x * sin + z * cos];
}

function worldToLocalXZ(frame: Frame, x: number, z: number): readonly [number, number] {
  const cos = Math.cos(frame.rad);
  const sin = Math.sin(frame.rad);
  const dx = x - frame.originX;
  const dz = z - frame.originZ;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
}

/** Exact world AABB of an axis-aligned local envelope under a cardinal yaw. */
function worldEnvelope(frame: Frame, local: Aabb, groundY: number): Aabb {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const x of [local.min[0], local.max[0]]) {
    for (const y of [local.min[1], local.max[1]]) {
      for (const z of [local.min[2], local.max[2]]) {
        const [wx, wy, wz] = localToWorld(frame, x, y, z, groundY);
        minX = Math.min(minX, wx);
        minY = Math.min(minY, wy);
        minZ = Math.min(minZ, wz);
        maxX = Math.max(maxX, wx);
        maxY = Math.max(maxY, wy);
        maxZ = Math.max(maxZ, wz);
      }
    }
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/** The one wide, thin timber leaf, without Vitest assertions. */
function findLeafBounds(calls: readonly RecordedCall[]): Aabb | null {
  const leaves = calls.filter(
    (call) =>
      call.method === 'box' &&
      call.key === 'timber' &&
      (call.size?.[0] ?? 0) > 0.6 &&
      (call.size?.[1] ?? 0) > 0.8 &&
      (call.size?.[2] ?? 1) <= 0.08,
  );
  return leaves.length === 1 ? callAabb(leaves[0]!) : null;
}

const ENVELOPE_TOL = 1e-6;
/** Proud sills, cornices and the portal only reach 0.22 m past the footprint. */
const DETAIL_ALLOWANCE = 0.3;

/** Local AABB of the exact mesh geometry, built independently of the placement. */
function localGeometryEnvelope(spec: BuildingSpec, frame: Frame): Aabb | null {
  const builder = new MeshBuilder();
  buildLandmarkGeometry(placedSpec(spec, frame), { builder, groundY: 0 });
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const bucket of builder.buckets.values()) {
    for (let i = 0; i < bucket.positions.length; i += 3) {
      const x = bucket.positions[i]!;
      const y = bucket.positions[i + 1]!;
      const z = bucket.positions[i + 2]!;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/**
 * One predicate over extrema and points for Property 5. Returns the first
 * mismatch instead of thousands of per-vertex assertions.
 */
function placementProblem(spec: BuildingSpec, groundY: number): string | null {
  const frame = towerFrame(spec);
  const local = localGeometryEnvelope(spec, frame);
  if (local === null) return 'independent local geometry emitted no vertices';
  const expected = worldEnvelope(frame, local, groundY);

  // The recorded builder mirrors box/timber extents for the explicit threshold.
  const recorder = new RecordingBuilder();
  buildLandmarkGeometry(placedSpec(spec, frame), { builder: recorder, groundY: 0 });

  const { built, protectedVolume: volume } = buildPlacedLandmark(spec, groundY);
  if (built.id !== spec.id) return 'built id changed';
  const meshes = built.meshes ?? [];
  if (meshes.length === 0) return 'placed build emitted no meshes';

  for (const mesh of meshes) {
    const problems = builtMeshProblems(mesh);
    if (problems.length > 0) return `invalid ${mesh.material} mesh: ${problems.join(', ')}`;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i]!;
      const y = mesh.positions[i + 1]!;
      const z = mesh.positions[i + 2]!;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 'non-finite vertex';
      if (
        x < volume.min.x - ENVELOPE_TOL ||
        x > volume.max.x + ENVELOPE_TOL ||
        y < volume.min.y - ENVELOPE_TOL ||
        y > volume.max.y + ENVELOPE_TOL ||
        z < volume.min.z - ENVELOPE_TOL ||
        z > volume.max.z + ENVELOPE_TOL
      ) {
        return `vertex ${x},${y},${z} escapes protected volume ${JSON.stringify(volume)}`;
      }
    }
  }

  const axisPairs: readonly (readonly ['x' | 'y' | 'z', number, number, number, number])[] = [
    ['x', volume.min.x, volume.max.x, expected.min[0], expected.max[0]],
    ['y', volume.min.y, volume.max.y, expected.min[1], expected.max[1]],
    ['z', volume.min.z, volume.max.z, expected.min[2], expected.max[2]],
  ];
  for (const [axis, vMin, vMax, eMin, eMax] of axisPairs) {
    if (Math.abs(vMin - eMin) > ENVELOPE_TOL) {
      return `protection min ${axis}=${vMin} != independent ${eMin}`;
    }
    if (Math.abs(vMax - eMax) > ENVELOPE_TOL) {
      return `protection max ${axis}=${vMax} != independent ${eMax}`;
    }
  }

  if (Math.abs(volume.min.y - groundY) > ENVELOPE_TOL) {
    return `ground lift ${volume.min.y} != ${groundY}`;
  }

  const spanX = volume.max.x - volume.min.x;
  const spanZ = volume.max.z - volume.min.z;
  if (spanX < spec.width - ENVELOPE_TOL || spanX > spec.width + DETAIL_ALLOWANCE) {
    return `world x span ${spanX} does not match width ${spec.width}`;
  }
  if (spanZ < spec.depth - ENVELOPE_TOL || spanZ > spec.depth + DETAIL_ALLOWANCE) {
    return `world z span ${spanZ} does not match depth ${spec.depth}`;
  }

  if (spec.entrance !== undefined) {
    const entrance = spec.entrance;
    if (!entrance) return 'missing explicit threshold';
    const [localX, localZ] = worldToLocalXZ(frame, entrance.x, entrance.z);
    if (Math.abs(localZ) > ENVELOPE_TOL) return `explicit threshold is off the front plane: local z=${localZ}`;
    if (Math.abs(localX) > frame.localWidth / 2 + ENVELOPE_TOL) return 'explicit threshold is outside the frontage';
    const leaf = findLeafBounds(recorder.calls);
    if (leaf === null) return 'door leaf was not emitted exactly once';
    const leafX = (leaf.min[0] + leaf.max[0]) / 2;
    if (Math.abs(leafX - localX) > ENVELOPE_TOL) return `door leaf local x ${leafX} != threshold ${localX}`;
    const [wx, , wz] = localToWorld(frame, localX, 0, 0);
    if (Math.abs(wx - entrance.x) > ENVELOPE_TOL || Math.abs(wz - entrance.z) > ENVELOPE_TOL) {
      return 'explicit world threshold drifted';
    }
  }

  return null;
}

/** Compare an unlifted and lifted build vertex-for-vertex with one predicate. */
function liftProblem(unlifted: BuiltBuilding, lifted: BuiltBuilding, groundY: number): string | null {
  const a = unlifted.meshes ?? [];
  const b = lifted.meshes ?? [];
  if (a.length !== b.length) return `mesh count ${a.length} != ${b.length}`;
  for (let m = 0; m < a.length; m++) {
    const meshA = a[m]!;
    const meshB = b[m]!;
    if (meshA.material !== meshB.material) return 'material order changed';
    if (meshA.positions.length !== meshB.positions.length) return 'position count changed';
    for (let i = 0; i < meshA.positions.length; i += 3) {
      if (Math.abs(meshA.positions[i]! - meshB.positions[i]!) > 1e-9) return 'x shifted with lift';
      if (Math.abs(meshA.positions[i + 1]! + groundY - meshB.positions[i + 1]!) > 1e-9) {
        return 'y was not shifted by exactly the ground lift';
      }
      if (Math.abs(meshA.positions[i + 2]! - meshB.positions[i + 2]!) > 1e-9) return 'z shifted with lift';
    }
  }
  return null;
}

/** Build a placed spec the same way the contract says, for local geometry tests. */
function placedSpec(spec: BuildingSpec, frame: Frame): BuildingSpec {
  return { ...spec, x: frame.originX, z: frame.originZ, width: frame.localWidth, depth: frame.localDepth };
}

/** Place an explicit world threshold on the front face at a local frontage offset. */
function thresholdAt(spec: BuildingSpec, frame: Frame, offset: number): BuildingSpec {
  const [x, , z] = localToWorld(frame, offset, 0, 0);
  return { ...spec, entrance: { x, z } };
}

describe('Nocity Tower world placement and clearance', () => {
  it('bakes the plate lift into mesh vertices and protection without an extra transform', () => {
    const spec: BuildingSpec = {
      ...LANDMARK_SPEC,
      x: 4.2,
      z: -6.3,
      entrance: { x: 4.2, z: -4.2 },
    };
    const unlifted = buildPlacedLandmark(spec, 0);
    const lifted = buildPlacedLandmark(spec, PLATE);

    expect(liftProblem(unlifted.built, lifted.built, PLATE)).toBeNull();
    expect(lifted.protectedVolume.min.y).toBeCloseTo(PLATE, 6);
    expect(lifted.protectedVolume.max.y).toBeCloseTo(unlifted.protectedVolume.max.y + PLATE, 6);
    expect(lifted.protectedVolume.min.x).toBeCloseTo(unlifted.protectedVolume.min.x, 6);
    expect(lifted.protectedVolume.min.z).toBeCloseTo(unlifted.protectedVolume.min.z, 6);
    expect(lifted.protectedVolume.id).toBe(spec.id);
  });

  it('protects the pinned district tower at its final plate, front threshold and approach', () => {
    const plan = buildIntegratedPlacePlan();
    const tower = plan.background.find((entry) => entry.id === 'nocity-tower');
    expect(tower).toBeDefined();
    if (!tower) return;

    expect(tower.facing).toBe(2);
    expect(tower.width).toBeCloseTo(4.8, 9);
    expect(tower.depth).toBeCloseTo(4.8, 9);
    expect(tower.height).toBeCloseTo(11.5, 9);
    expect(tower.ridge).toBeCloseTo(17, 9);

    const approach = plan.streets.find((entry) => entry.id === 'street-tower-approach');
    expect(approach).toBeDefined();
    if (!approach) return;

    const frontZ = tower.z + tower.depth / 2;
    expect(frontZ).toBeCloseTo(-28.3, 9);
    expect(approach.z0).toBeCloseTo(frontZ, 9);
    expect(approach.z1).toBeCloseTo(-17.6, 9);
    expect(approach.x0).toBeCloseTo(11.55, 9);
    expect(approach.x1).toBeCloseTo(13.85, 9);

    // The independent envelope, world axes, threshold and plate lift in one predicate.
    expect(placementProblem(tower, PLATE)).toBeNull();

    const frame = towerFrame(tower);
    expect(frame.originX).toBeCloseTo(tower.x, 9);
    expect(frame.originZ).toBeCloseTo(frontZ, 9);

    const entrance = tower.entrance;
    expect(entrance).toBeDefined();
    if (!entrance) return;
    const [localX, localZ] = worldToLocalXZ(frame, entrance.x, entrance.z);
    expect(localX).toBeCloseTo(0, 9);
    expect(localZ).toBeCloseTo(0, 9);

    const { protectedVolume } = buildPlacedLandmark(tower, PLATE);
    expect(protectedVolume.max.y).toBeCloseTo(PLATE + tower.ridge, 6);
    expect(protectedVolume.min.y).toBeCloseTo(PLATE, 6);
    // Overhangs are protected beyond the raw plan footprint and front plane.
    expect(protectedVolume.min.x).toBeLessThan(tower.x - tower.width / 2);
    expect(protectedVolume.max.x).toBeGreaterThan(tower.x + tower.width / 2);
    expect(protectedVolume.min.z).toBeLessThan(tower.z - tower.depth / 2);
    expect(protectedVolume.max.z).toBeGreaterThan(frontZ);

    // The approach strip ends at the front threshold and stays inside the
    // protected footprint on both horizontal axes.
    expect(approach.x0).toBeGreaterThanOrEqual(protectedVolume.min.x);
    expect(approach.x1).toBeLessThanOrEqual(protectedVolume.max.x);
    expect(approach.z0).toBeGreaterThanOrEqual(protectedVolume.min.z);
    expect(approach.z0).toBeLessThanOrEqual(protectedVolume.max.z);
  });

  it('keeps asymmetric east/west footprints in world axes with a noncentral threshold', () => {
    for (const facing of [1, 3] as const) {
      const base: BuildingSpec = {
        ...LANDMARK_SPEC,
        id: `noc-city-tower-asymmetric-${facing}`,
        x: 10,
        z: -8,
        width: 5.6,
        depth: 3.4,
        height: 11,
        ridge: 15.5,
        facing,
        entrance: undefined,
      };
      const frame = towerFrame(base);
      const spec = thresholdAt(base, frame, 0.1 * frame.localWidth);

      expect(placementProblem(spec, PLATE)).toBeNull();

      const { built, protectedVolume } = buildPlacedLandmark(spec, PLATE);
      expect(hasBuildingGeometry(built)).toBe(true);
      const spanX = protectedVolume.max.x - protectedVolume.min.x;
      const spanZ = protectedVolume.max.z - protectedVolume.min.z;
      // World x is the spec width and world z the spec depth, not swapped.
      expect(spanX).toBeGreaterThan(spec.width - ENVELOPE_TOL);
      expect(spanX).toBeLessThan(spec.width + DETAIL_ALLOWANCE);
      expect(spanZ).toBeGreaterThan(spec.depth - ENVELOPE_TOL);
      expect(spanZ).toBeLessThan(spec.depth + DETAIL_ALLOWANCE);
      expect(spanX).toBeGreaterThan(spanZ + 1);

      // The supplied world threshold stays on the front plane and drives the leaf.
      const entrance = spec.entrance;
      expect(entrance).toBeDefined();
      if (!entrance) return;
      const [localX, localZ] = worldToLocalXZ(frame, entrance.x, entrance.z);
      expect(localZ).toBeCloseTo(0, 6);
      expect(localX).toBeCloseTo(0.1 * frame.localWidth, 6);
      const calls = assertEntranceRepair(placedSpec(spec, frame));
      const leaf = callAabb(leafCall(calls));
      expect((leaf.min[0] + leaf.max[0]) / 2).toBeCloseTo(localX, 6);
    }
  });

  it('preserves a valid noncentral explicit threshold for every facing', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const base: BuildingSpec = {
        ...LANDMARK_SPEC,
        id: `noc-city-tower-threshold-${facing}`,
        x: -7.5,
        z: 4.25,
        width: 5,
        depth: 4,
        height: 10.5,
        ridge: 15,
        facing,
        entrance: undefined,
      };
      const frame = towerFrame(base);
      const offset = 0.1 * frame.localWidth;
      const spec = thresholdAt(base, frame, offset);

      expect(placementProblem(spec, PLATE)).toBeNull();

      const entrance = spec.entrance;
      expect(entrance).toBeDefined();
      if (!entrance) return;
      const [localX, localZ] = worldToLocalXZ(frame, entrance.x, entrance.z);
      expect(localZ).toBeCloseTo(0, 6);
      expect(localX).toBeCloseTo(offset, 6);

      const [wx, , wz] = localToWorld(frame, localX, 0, 0);
      expect(wx).toBeCloseTo(entrance.x, 6);
      expect(wz).toBeCloseTo(entrance.z, 6);

      const calls = assertEntranceRepair(placedSpec(spec, frame));
      const leaf = callAabb(leafCall(calls));
      expect((leaf.min[0] + leaf.max[0]) / 2).toBeCloseTo(offset, 6);
    }
  });

  // Feature: place-visual, Property 5: Landmark placement and clearance use the same world envelope
  it('holds the rotated world envelope, plate lift and threshold for any supported tower placement', () => {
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
          offsetRatio: fc.double({ min: -0.1, max: 0.1, noNaN: true }),
        }),
        (input) => {
          const base: BuildingSpec = {
            ...LANDMARK_SPEC,
            id: 'noc-city-tower-property',
            width: input.width,
            depth: input.depth,
            height: input.height,
            ridge: input.height + input.extra,
            facing: input.facing as Facing,
            x: input.x,
            z: input.z,
            entrance: undefined,
          };
          const frame = towerFrame(base);
          const spec = thresholdAt(base, frame, input.offsetRatio * frame.localWidth);
          const problem = placementProblem(spec, PLATE);
          if (problem !== null) {
            throw new Error(
              `${problem} :: ${JSON.stringify({
                width: spec.width,
                depth: spec.depth,
                height: spec.height,
                ridge: spec.ridge,
                facing: spec.facing,
                x: spec.x,
                z: spec.z,
                entrance: spec.entrance,
              })}`,
            );
          }
          return true;
        },
      ),
      { numRuns: 100 },
    );
  });
});
