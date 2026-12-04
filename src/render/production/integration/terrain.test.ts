/**
 * Emitted-ground checks for the production upper base.
 *
 * The scene apron is cut around the actual bent canal. These tests read the
 * `BuiltMesh[]` the scene renders, not plan metadata: the central water column
 * is free of base terrain above the water plane, both banks stay solid through
 * bends and at both bridge landings, and the top faces are wound upward.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh } from '../contract';
import { buildPlacePlan } from '../place/district';
import { canalBridgeFrame, canalSections } from './canal';
import { BASE_TOP_Y, buildBaseTerrain } from './terrain';

const PLAN = buildPlacePlan();
const WATER_Y = PLAN.canal.waterY;
const EPS = 1e-7;
/** Mirrors the canal bridge deck overshoot used by the canal builder. */
const DECK_LIP = 0.15;
/** Mirrors the canal builder's ramp run beyond the deck. */
const RAMP_LENGTH = 1;

interface Triangle {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
  minY: number;
  maxY: number;
}

function triangles(meshes: readonly BuiltMesh[]): Triangle[] {
  const out: Triangle[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]! * 3;
      const ib = mesh.indices[i + 1]! * 3;
      const ic = mesh.indices[i + 2]! * 3;
      const ay = mesh.positions[ia + 1]!;
      const by = mesh.positions[ib + 1]!;
      const cy = mesh.positions[ic + 1]!;
      out.push({
        ax: mesh.positions[ia]!,
        ay,
        az: mesh.positions[ia + 2]!,
        bx: mesh.positions[ib]!,
        by,
        bz: mesh.positions[ib + 2]!,
        cx: mesh.positions[ic]!,
        cy,
        cz: mesh.positions[ic + 2]!,
        nx: mesh.normals?.[ia] ?? 0,
        ny: mesh.normals?.[ia + 1] ?? 0,
        nz: mesh.normals?.[ia + 2] ?? 0,
        minY: Math.min(ay, by, cy),
        maxY: Math.max(ay, by, cy),
      });
    }
  }
  return out;
}

function geometricNormal(triangle: Triangle): { x: number; y: number; z: number; area: number } {
  const ux = triangle.bx - triangle.ax;
  const uy = triangle.by - triangle.ay;
  const uz = triangle.bz - triangle.az;
  const vx = triangle.cx - triangle.ax;
  const vy = triangle.cy - triangle.ay;
  const vz = triangle.cz - triangle.az;
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  return { x, y, z, area: Math.hypot(x, y, z) };
}

function edgeSign(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  return (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
}

function containsPlan(triangle: Triangle, x: number, z: number): boolean {
  const d1 = edgeSign(x, z, triangle.ax, triangle.az, triangle.bx, triangle.bz);
  const d2 = edgeSign(x, z, triangle.bx, triangle.bz, triangle.cx, triangle.cz);
  const d3 = edgeSign(x, z, triangle.cx, triangle.cz, triangle.ax, triangle.az);
  const negative = d1 < -EPS || d2 < -EPS || d3 < -EPS;
  const positive = d1 > EPS || d2 > EPS || d3 > EPS;
  return !(negative && positive);
}

function covering(all: readonly Triangle[], x: number, z: number): Triangle[] {
  return all.filter((triangle) => containsPlan(triangle, x, z));
}

function surfaceHeight(triangle: Triangle, x: number, z: number): number | undefined {
  const denominator =
    (triangle.bz - triangle.cz) * (triangle.ax - triangle.cx) +
    (triangle.cx - triangle.bx) * (triangle.az - triangle.cz);
  if (Math.abs(denominator) < 1e-12) return undefined;
  const w1 =
    ((triangle.bz - triangle.cz) * (x - triangle.cx) + (triangle.cx - triangle.bx) * (z - triangle.cz)) / denominator;
  const w2 =
    ((triangle.cz - triangle.az) * (x - triangle.cx) + (triangle.ax - triangle.cx) * (z - triangle.cz)) / denominator;
  const w3 = 1 - w1 - w2;
  return w1 * triangle.ay + w2 * triangle.by + w3 * triangle.cy;
}

interface Frame {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  half: number;
}

/** Independent arc-length sampler over the plan polyline. */
function sampleCentreline(fraction: number): Frame {
  const points = PLAN.canal.points;
  const widths = PLAN.canal.widths;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    lengths.push(length);
    total += length;
  }
  let walked = Math.min(Math.max(fraction, 0), 1) * total;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = lengths[i]!;
    if (walked <= length + EPS) {
      const t = length > 0 ? Math.min(1, Math.max(0, walked / length)) : 0;
      const dx = (b.x - a.x) / (length || 1);
      const dz = (b.z - a.z) / (length || 1);
      const half = ((widths[i] ?? widths[0] ?? 3.2) + (widths[i + 1] ?? widths[i] ?? 3.2)) / 4;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        tx: dx,
        tz: dz,
        nx: dz,
        nz: -dx,
        half,
      };
    }
    walked -= length;
  }
  const last = points[points.length - 1]!;
  const prev = points[Math.max(0, points.length - 2)]!;
  const length = Math.hypot(last.x - prev.x, last.z - prev.z) || 1;
  return {
    x: last.x,
    z: last.z,
    tx: (last.x - prev.x) / length,
    tz: (last.z - prev.z) / length,
    nx: (last.z - prev.z) / length,
    nz: -(last.x - prev.x) / length,
    half: (widths[widths.length - 1] ?? 3.2) / 2,
  };
}

function topTriangles(all: readonly Triangle[]): Triangle[] {
  return all.filter(
    (triangle) =>
      Math.abs(triangle.ay - BASE_TOP_Y) < EPS &&
      Math.abs(triangle.by - BASE_TOP_Y) < EPS &&
      Math.abs(triangle.cy - BASE_TOP_Y) < EPS,
  );
}

/** Fraction of total centreline length at a plan z (z-monotonic plan). */
function fractionAtZ(z: number): number {
  const points = PLAN.canal.points;
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    total += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.z - points[i]!.z);
  }
  let covered = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (z <= b.z + EPS) {
      const t = b.z === a.z ? 0 : Math.min(1, Math.max(0, (z - a.z) / (b.z - a.z)));
      return (covered + length * t) / Math.max(total, EPS);
    }
    covered += length;
  }
  return 1;
}

/** True when a plan point sits inside the central water column. */
function insideCentralWater(x: number, z: number): boolean {
  const frame = sampleCentreline(fractionAtZ(z));
  const across = (x - frame.x) * frame.nx + (z - frame.z) * frame.nz;
  return Math.abs(across) <= frame.half * 0.7 + EPS;
}

/** True when a plan point sits inside the canal cut (with a small margin). */
function insideCanalCut(x: number, z: number): boolean {
  const sections = canalSections(PLAN);
  if (z < sections[0]!.z - EPS || z > sections[sections.length - 1]!.z + EPS) return false;
  const frame = sampleCentreline(fractionAtZ(z));
  const across = (x - frame.x) * frame.nx + (z - frame.z) * frame.nz;
  return Math.abs(across) <= frame.half + 0.1;
}

function expectUpperFill(top: readonly Triangle[], x: number, z: number): void {
  const hits = covering(top, x, z);
  expect(hits.length).toBeGreaterThan(0);
  const heights = hits
    .map((triangle) => surfaceHeight(triangle, x, z))
    .filter((height): height is number => height !== undefined);
  expect(heights.length).toBeGreaterThan(0);
  expect(Math.min(...heights)).toBeCloseTo(BASE_TOP_Y, 6);
}

describe('buildBaseTerrain', () => {
  // Feature: place-visual, Property 7: An open-channel sight column is free of base terrain
  it('Property 7: no base terrain intrudes into the central water column above the water plane', () => {
    const terrain = triangles(buildBaseTerrain(PLAN));
    expect(terrain.length).toBeGreaterThan(0);
    // The end cross-sections are oblique, so a point sampled just inside the
    // centreline end can sit beyond the plan's z bound while still over water.
    // Sample both end bands as well as the interior; the old 0.01..0.99 range
    // never reached the sliver the end cap used to overdraw.
    const fraction = fc.oneof(
      fc.double({ min: 0.01, max: 0.99, noNaN: true }),
      fc.double({ min: 0.00001, max: 0.002, noNaN: true }),
      fc.double({ min: 0.998, max: 0.99999, noNaN: true }),
    );
    fc.assert(
      fc.property(fraction, fc.double({ min: -0.7, max: 0.7, noNaN: true }), (station, across) => {
        const frame = sampleCentreline(station);
        const x = frame.x + frame.nx * frame.half * across;
        const z = frame.z + frame.nz * frame.half * across;
        const blockers = covering(terrain, x, z).filter((triangle) => triangle.maxY >= WATER_Y - EPS);
        expect(blockers).toHaveLength(0);
      }),
      { numRuns: 150 },
    );
  });

  it('keeps the oblique north end over water free of the solid landing', () => {
    // Regression: this interior point is just inside the centreline start but
    // north of z=-40 because the first canal section is oblique. A solid north
    // cap that stopped at world z=-40 overdrew it.
    const terrain = triangles(buildBaseTerrain(PLAN));
    const blockers = covering(terrain, 20.9879747, -40.0095397).filter((triangle) => triangle.maxY >= WATER_Y - EPS);
    expect(blockers).toHaveLength(0);
  });

  it('keeps solid upper fill under both banks through every bend joint', () => {
    const terrain = triangles(buildBaseTerrain(PLAN));
    const top = topTriangles(terrain);
    expect(top.length).toBeGreaterThan(0);
    const sections = canalSections(PLAN);
    const total = sections[sections.length - 1]!.s || 1;

    // Sample every section joint (the mitred bends) and two interior points per
    // span. The bank fill must stay continuous on both sides of the cut.
    const fractions = new Set<number>([0.02, 0.98]);
    for (let i = 0; i + 1 < sections.length; i++) {
      const a = sections[i]!;
      const b = sections[i + 1]!;
      fractions.add(a.s / total);
      fractions.add((a.s + b.s) / (2 * total));
      fractions.add(b.s / total);
    }
    for (const fraction of fractions) {
      const frame = sampleCentreline(fraction);
      for (const side of [-1, 1] as const) {
        // Mid-bank and just outside the cut edge: no hole appears either side.
        for (const extra of [PLAN.canal.bankWidth * 0.5, 0.15]) {
          const across = side * (frame.half + extra);
          const x = frame.x + frame.nx * across;
          const z = frame.z + frame.nz * across;
          expectUpperFill(top, x, z);
        }
      }
    }
  });

  it('fills the whole upper apron outside the canal cut without holes', () => {
    const top = topTriangles(triangles(buildBaseTerrain(PLAN)));
    const left = PLAN.bounds.x0 - 80;
    const right = PLAN.bounds.x1 + 80;
    const north = PLAN.bounds.z0 - 80;
    const south = PLAN.bounds.z1 + 80;
    let checked = 0;
    for (let ix = 0; ix <= 24; ix++) {
      for (let iz = 0; iz <= 24; iz++) {
        const x = left + (right - left) * (0.01 + (0.98 * ix) / 24);
        const z = north + (south - north) * (0.01 + (0.98 * iz) / 24);
        if (insideCanalCut(x, z)) continue;
        expectUpperFill(top, x, z);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('stays open under both bridge decks', () => {
    const terrain = triangles(buildBaseTerrain(PLAN));
    for (const bridge of PLAN.canal.bridges) {
      const frame = canalBridgeFrame(PLAN, bridge)!;
      for (const along of [-bridge.width * 0.4, 0, bridge.width * 0.4]) {
        for (const across of [-0.7, -0.35, 0, 0.35, 0.7]) {
          const x = frame.x + frame.nx * frame.half * across + frame.tx * along;
          const z = frame.z + frame.nz * frame.half * across + frame.tz * along;
          const blockers = covering(terrain, x, z).filter((triangle) => triangle.maxY >= WATER_Y - EPS);
          expect(blockers).toHaveLength(0);
        }
      }
    }
  });

  it('keeps both bridge landings on solid approaches', () => {
    const top = topTriangles(triangles(buildBaseTerrain(PLAN)));
    for (const bridge of PLAN.canal.bridges) {
      const frame = canalBridgeFrame(PLAN, bridge);
      expect(frame).toBeDefined();
      const deckHalf = frame!.half + PLAN.canal.bankWidth + DECK_LIP;
      for (const side of [-1, 1] as const) {
        // Beyond the deck and its ramp, where the road/landing meets the bank.
        const across = side * (deckHalf + RAMP_LENGTH + 0.5);
        for (const along of [-bridge.width * 0.4, 0, bridge.width * 0.4]) {
          const x = frame!.x + frame!.nx * across + frame!.tx * along;
          const z = frame!.z + frame!.nz * across + frame!.tz * along;
          expectUpperFill(top, x, z);
        }
      }
    }
  });

  it('is deterministic, valid, and grouped into one base draw group', () => {
    const first = buildBaseTerrain(PLAN);
    expect(buildBaseTerrain(PLAN)).toEqual(first);
    expect(buildBaseTerrain(buildPlacePlan())).toEqual(first);
    // Reusing the existing canal section contract must not change the result.
    expect(buildBaseTerrain(PLAN, canalSections(PLAN))).toEqual(first);

    expect(first).toHaveLength(1);
    expect(first[0]!.material).toBe('stone');
    for (const mesh of first) expect(builtMeshProblems(mesh)).toEqual([]);
  });

  it('winds top and channel-bed faces upward', () => {
    const terrain = triangles(buildBaseTerrain(PLAN));
    const top = topTriangles(terrain);
    expect(top.length).toBeGreaterThan(0);
    for (const triangle of top) {
      const face = geometricNormal(triangle);
      expect(face.area).toBeGreaterThan(1e-9);
      expect(face.y / face.area).toBeGreaterThan(0.99);
      expect(triangle.ny).toBeGreaterThan(0.99);
    }

    const bed = terrain.filter((triangle) => {
      if (!(
        triangle.maxY < WATER_Y - EPS &&
        Math.abs(triangle.ay - triangle.by) < EPS &&
        Math.abs(triangle.by - triangle.cy) < EPS
      )) {
        return false;
      }
      // The strips' bottom caps also sit on this plane; only the channel floor
      // lies inside the central water column.
      const cx = (triangle.ax + triangle.bx + triangle.cx) / 3;
      const cz = (triangle.az + triangle.bz + triangle.cz) / 3;
      return insideCentralWater(cx, cz);
    });
    expect(bed.length).toBeGreaterThan(0);
    for (const triangle of bed) {
      const face = geometricNormal(triangle);
      expect(face.area).toBeGreaterThan(1e-9);
      expect(face.y / face.area).toBeGreaterThan(0.99);
      expect(triangle.ny).toBeGreaterThan(0.99);
    }
  });
});
