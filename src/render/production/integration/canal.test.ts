/**
 * Emitted-geometry checks for the production canal.
 *
 * These tests read the `BuiltMesh[]` the scene actually renders, not only the
 * plan metadata: water continuity through bends and under both crossings, deck
 * placement derived from normalized total centreline distance, a clear opening,
 * joined ramps/approaches, and valid meshes. No PlayCanvas and no DOM.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BuiltMesh } from '../contract';
import { PLATE } from '../../layout';
import { buildPlacePlan } from '../place/district';
import { buildProductionGround } from '../place/ground';
import { buildCanal, buildRailway } from './canal';

const WATER_Y = PLATE - 0.12;
const MIN_OPENING = 0.15;
/** Mirrors the builder's ramp length; the join height is checked independently. */
const RAMP_LENGTH = 1;
const EPS = 1e-7;

interface Triangle {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  cx: number;
  cz: number;
  cy: number;
  nax: number;
  nay: number;
  naz: number;
  nbx: number;
  nby: number;
  nbz: number;
  ncx: number;
  ncy: number;
  ncz: number;
  minY: number;
  maxY: number;
  up: boolean;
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
      const ny = mesh.normals?.[ia + 1] ?? 0;
      out.push({
        ax: mesh.positions[ia]!,
        az: mesh.positions[ia + 2]!,
        ay,
        bx: mesh.positions[ib]!,
        bz: mesh.positions[ib + 2]!,
        by,
        cx: mesh.positions[ic]!,
        cz: mesh.positions[ic + 2]!,
        cy,
        nax: mesh.normals?.[ia] ?? 0,
        nay: ny,
        naz: mesh.normals?.[ia + 2] ?? 0,
        nbx: mesh.normals?.[ib] ?? 0,
        nby: mesh.normals?.[ib + 1] ?? 0,
        nbz: mesh.normals?.[ib + 2] ?? 0,
        ncx: mesh.normals?.[ic] ?? 0,
        ncy: mesh.normals?.[ic + 1] ?? 0,
        ncz: mesh.normals?.[ic + 2] ?? 0,
        minY: Math.min(ay, by, cy),
        maxY: Math.max(ay, by, cy),
        up: ny > 0.9,
      });
    }
  }
  return out;
}

/** Right-handed geometric normal and twice the area of a stored triangle. */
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

/** Barycentric height of the triangle's plane at a plan point. */
function surfaceHeight(triangle: Triangle, x: number, z: number): number | undefined {
  const denominator =
    (triangle.bz - triangle.cz) * (triangle.ax - triangle.cx) + (triangle.cx - triangle.bx) * (triangle.az - triangle.cz);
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
function sampleCentreline(
  points: readonly { x: number; z: number }[],
  widths: readonly number[],
  fraction: number,
): Frame {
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
  const a = points[points.length - 1]!;
  const prev = points[Math.max(0, points.length - 2)]!;
  const length = Math.hypot(a.x - prev.x, a.z - prev.z) || 1;
  return {
    x: a.x,
    z: a.z,
    tx: (a.x - prev.x) / length,
    tz: (a.z - prev.z) / length,
    nx: (a.z - prev.z) / length,
    nz: -(a.x - prev.x) / length,
    half: (widths[widths.length - 1] ?? 3.2) / 2,
  };
}

function totalLength(points: readonly { x: number; z: number }[]): number {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

function fractionAtZ(points: readonly { x: number; z: number }[], z: number): number {
  const total = totalLength(points);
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

describe('buildCanal emitted geometry', () => {
  it('joins the water at every bend, crossing and channel end', () => {
    const plan = buildPlacePlan();
    const water = triangles(buildCanal(plan).water);
    expect(water.length).toBeGreaterThan(0);
    const total = totalLength(plan.canal.points);
    const fractions = [0.01, 0.02, 0.25, 0.5, 0.75, 0.98, 0.99];
    let coveredBefore = 0;
    for (let i = 0; i + 1 < plan.canal.points.length; i++) {
      const a = plan.canal.points[i]!;
      const b = plan.canal.points[i + 1]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      // Just inside each end of every segment, including both sides of a bend.
      for (const local of [0.001, 0.5, 0.999]) {
        fractions.push((coveredBefore + length * local) / total);
      }
      coveredBefore += length;
    }
    for (const fraction of fractions) {
      const frame = sampleCentreline(plan.canal.points, plan.canal.widths, fraction);
      for (const across of [-0.7, -0.35, 0, 0.35, 0.7]) {
        const x = frame.x + frame.nx * frame.half * across;
        const z = frame.z + frame.nz * frame.half * across;
        expect(covering(water, x, z).length).toBeGreaterThan(0);
      }
    }
    // Both crossing stations are continuous water too.
    for (const bridge of plan.canal.bridges) {
      const frame = sampleCentreline(plan.canal.points, plan.canal.widths, bridge.at);
      for (const across of [-0.6, 0, 0.6]) {
        expect(covering(water, frame.x + frame.nx * frame.half * across, frame.z + frame.nz * frame.half * across).length).toBeGreaterThan(0);
      }
    }
  });

  // Feature: place-visual, Property 4: Canal water stays continuous through bends and crossings
  it('Property 4: generated points along the whole channel are on the water surface', () => {
    const plan = buildPlacePlan();
    const water = triangles(buildCanal(plan).water);
    expect(water.length).toBeGreaterThan(0);
    fc.assert(
      fc.property(
        fc.double({ min: 0.001, max: 0.999, noNaN: true }),
        fc.double({ min: -0.7, max: 0.7, noNaN: true }),
        (fraction, across) => {
          const frame = sampleCentreline(plan.canal.points, plan.canal.widths, fraction);
          const x = frame.x + frame.nx * frame.half * across;
          const z = frame.z + frame.nz * frame.half * across;
          expect(covering(water, x, z).length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('places both rendered decks at the independent total-centreline distance with a clear opening', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);
    const stone = triangles(out.stone);
    const water = triangles(out.water);
    const expectedZ = { 'primary-street-bridge': 4.7, 'north-lane-bridge': -14.7 } as const;
    for (const bridge of plan.canal.bridges) {
      const frame = sampleCentreline(plan.canal.points, plan.canal.widths, bridge.at);
      // Independently derived fraction must land on the approach centre.
      const expectedDivision = fractionAtZ(plan.canal.points, expectedZ[bridge.id as keyof typeof expectedZ]);
      expect(bridge.at).toBeCloseTo(expectedDivision, 6);
      expect(frame.z).toBeCloseTo(expectedZ[bridge.id as keyof typeof expectedZ], 6);

      const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
      const deckTops = stone.filter(
        (triangle) => triangle.up && Math.abs(triangle.minY - deckTop) < 1e-6 && Math.abs(triangle.maxY - deckTop) < 1e-6,
      );
      expect(deckTops.length).toBeGreaterThanOrEqual(2);

      // Deck top covers the full water span at the expected station and along
      // the road width: ±1.0 of the half-width is both water edges, which the
      // deck must span completely rather than only its central 75 percent.
      const acrossValues = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1];
      for (const across of acrossValues) {
        for (const along of [-bridge.width * 0.25, 0, bridge.width * 0.25]) {
          const x = frame.x + frame.nx * frame.half * across + frame.tx * along;
          const z = frame.z + frame.nz * frame.half * across + frame.tz * along;
          expect(covering(deckTops, x, z).length).toBeGreaterThan(0);
        }
      }

      // Water runs under the crossing, and the opening stays clear of stone.
      for (const across of [-0.4, -0.2, 0, 0.2, 0.4]) {
        const x = frame.x + frame.nx * frame.half * across;
        const z = frame.z + frame.nz * frame.half * across;
        expect(covering(water, x, z).length).toBeGreaterThan(0);
        const low = covering(stone, x, z).filter((triangle) => triangle.minY < WATER_Y + MIN_OPENING);
        expect(low).toHaveLength(0);
      }
    }
  });

  it('keeps every emitted stone and water vertex normal on its geometric face', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);
    const mismatched: string[] = [];
    let checked = 0;
    const groups = [
      ['stone', out.stone],
      ['water', out.water],
    ] as const;
    for (const [key, meshes] of groups) {
      for (const triangle of triangles(meshes)) {
        const face = geometricNormal(triangle);
        if (face.area < 1e-9) continue;
        checked += 1;
        const gx = face.x / face.area;
        const gy = face.y / face.area;
        const gz = face.z / face.area;
        const corners = [
          ['a', triangle.nax, triangle.nay, triangle.naz],
          ['b', triangle.nbx, triangle.nby, triangle.nbz],
          ['c', triangle.ncx, triangle.ncy, triangle.ncz],
        ] as const;
        for (const [corner, nx, ny, nz] of corners) {
          const alignment = nx * gx + ny * gy + nz * gz;
          if (alignment < 0.99) {
            mismatched.push(
              `${key} vertex ${corner} at (${triangle.ax.toFixed(2)}, ${triangle.ay.toFixed(3)}, ${triangle.az.toFixed(2)}): dot ${alignment.toFixed(4)}`,
            );
          }
        }
      }
    }
    expect(mismatched).toEqual([]);
    expect(checked).toBeGreaterThan(100);

    // Intended facing: the water plane and the flat stone bank/coping tops face
    // up. This guards the vertical outward faces as well as the winding: a face
    // whose normal merely agrees with its own reversed winding would not pass.
    const facesUp = (triangle: Triangle): boolean => {
      const face = geometricNormal(triangle);
      return face.area > 1e-9 && face.y / face.area > 0.99;
    };
    for (const triangle of triangles(out.water)) {
      if (geometricNormal(triangle).area > 1e-9) expect(facesUp(triangle)).toBe(true);
    }
    const bankTop = PLATE + 0.12;
    const copingTop = bankTop + 0.03;
    for (const y of [bankTop, copingTop]) {
      const tops = triangles(out.stone).filter(
        (triangle) =>
          Math.abs(triangle.ay - y) < 1e-6 &&
          Math.abs(triangle.by - y) < 1e-6 &&
          Math.abs(triangle.cy - y) < 1e-6,
      );
      expect(tops.length).toBeGreaterThan(0);
      for (const triangle of tops) expect(facesUp(triangle)).toBe(true);
    }
  });

  it('joins the deck ramps to both road approaches without a gap', () => {
    const plan = buildPlacePlan();
    const stone = triangles(buildCanal(plan).stone);
    const patches = plan.ground.patches.filter((patch) => patch.kind !== 'crossing');
    const approachEdges = [
      { bridge: 'primary-street-bridge', west: 17.4, east: 22.4 },
      { bridge: 'north-lane-bridge', west: 15.65, east: 22.4 },
    ] as const;
    for (const entry of approachEdges) {
      const bridge = plan.canal.bridges.find((item) => item.id === entry.bridge)!;
      const frame = sampleCentreline(plan.canal.points, plan.canal.widths, bridge.at);
      const deckHalf = frame.half + plan.canal.bankWidth + 0.15;
      for (const [edge, side] of [
        [entry.west, -1],
        [entry.east, 1],
      ] as const) {
        for (let step = 0; step <= 6; step++) {
          const x = edge + ((frame.x + side * deckHalf) - edge) * (step / 6);
          // Union of the approach paving and the rendered bridge/ramp covers the join.
          const paved = patches.some(
            (patch) => x >= patch.x0 - EPS && x <= patch.x1 + EPS && frame.z >= patch.z0 - EPS && frame.z <= patch.z1 + EPS,
          );
          expect(paved || covering(stone, x, frame.z).length > 0).toBe(true);
        }
        // The ramp's outer end is at paving level, not a floating cliff.
        const outerX = frame.x + side * (deckHalf + RAMP_LENGTH);
        const hits = covering(stone, outerX, frame.z);
        expect(hits.length).toBeGreaterThan(0);
        const heights = hits
          .map((triangle) => surfaceHeight(triangle, outerX, frame.z))
          .filter((height): height is number => height !== undefined);
        expect(heights.length).toBeGreaterThan(0);
        expect(Math.min(...heights)).toBeLessThanOrEqual(PLATE + 0.05);
      }
    }
  });

  it('leaves the ground open at the crossings so the water is not buried', () => {
    const plan = buildPlacePlan();
    const ground = triangles(buildProductionGround(plan));
    for (const bridge of plan.canal.bridges) {
      const frame = sampleCentreline(plan.canal.points, plan.canal.widths, bridge.at);
      expect(covering(ground, frame.x, frame.z)).toHaveLength(0);
    }
  });

  it('emits valid meshes and keeps the railway empty for this pass', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);
    for (const mesh of [...out.stone, ...out.water]) {
      expect(mesh.positions.length).toBeGreaterThan(0);
      expect(mesh.positions.length % 3).toBe(0);
      expect(mesh.indices.length % 3).toBe(0);
      const vertexCount = mesh.positions.length / 3;
      for (const index of mesh.indices) {
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(vertexCount);
      }
    }
    expect(buildRailway(plan)).toHaveLength(0);
  });
});
