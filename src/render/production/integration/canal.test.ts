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
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import { buildPlacePlan } from '../place/district';
import { buildProductionGround } from '../place/ground';
import { buildCanal, buildRailway, canalBridgeFrame, canalSections, emitEastBankContinuation } from './canal';

const WATER_Y = buildPlacePlan().canal.waterY;
const MIN_OPENING = 0.15;
/** Mirrors the builder's ramp length; the join height is checked independently. */
const RAMP_LENGTH = 1;
const EPS = 1e-7;
/** Mirror of the builder's deck thickness for under-deck clearance checks. */
const DECK_THICKNESS = 0.08;
/** Central share of the channel width that must stay open beneath a deck. */
const CENTRAL_FRACTION = 0.7;
/**
 * Pinned fingerprint of the water meshes for the sunken-channel build. The
 * previous fingerprint pinned a plane flush with the paving; the water level is
 * intentionally lowered (plan waterY -1.15) so the quay wall and the bridge
 * arches have real vertical relief, which changes these bytes.
 */
const SUNKEN_WATER_BYTES = 3076;
const SUNKEN_WATER_HASH = 'a296e66e37442bcc';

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

/** Distance from the section origin along the crossing tangent. */
function alongOf(frame: Frame, x: number, z: number): number {
  return (x - frame.x) * frame.tx + (z - frame.z) * frame.tz;
}

/** Signed distance from the section origin across the channel normal. */
function acrossOf(frame: Frame, x: number, z: number): number {
  return (x - frame.x) * frame.nx + (z - frame.z) * frame.nz;
}

function centroid(triangle: Triangle): { x: number; y: number; z: number } {
  return {
    x: (triangle.ax + triangle.bx + triangle.cx) / 3,
    y: (triangle.ay + triangle.by + triangle.cy) / 3,
    z: (triangle.az + triangle.bz + triangle.cz) / 3,
  };
}

/** Deterministic 64-bit non-cryptographic fingerprint over pinned mesh bytes. */
function stableHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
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
        expect(
          covering(water, frame.x + frame.nx * frame.half * across, frame.z + frame.nz * frame.half * across).length,
        ).toBeGreaterThan(0);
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
        (triangle) =>
          triangle.up && Math.abs(triangle.minY - deckTop) < 1e-6 && Math.abs(triangle.maxY - deckTop) < 1e-6,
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

  it('sinks the water to the plan level behind a stone quay wall on both banks', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);

    // The water plane sits on the planned level and below the paving, not flush
    // with it.
    expect(plan.canal.waterY).toBeLessThan(PLATE - 1);
    for (const mesh of out.water) {
      for (let i = 1; i < mesh.positions.length; i += 3) {
        expect(mesh.positions[i]).toBeCloseTo(plan.canal.waterY, 9);
      }
    }

    // Interior station clear of both deck planes and the channel ends: the stone
    // quay wall face runs from the water up to the bank coping on both sides.
    const sections = canalSections(plan);
    const station = sections[3]!;
    const vertices = new Set<string>();
    for (const mesh of out.stone) {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        vertices.add(
          `${mesh.positions[i]!.toFixed(6)},${mesh.positions[i + 1]!.toFixed(6)},${mesh.positions[i + 2]!.toFixed(6)}`,
        );
      }
    }
    const BANK_TOP = PLATE + 0.12;
    const hasVertex = (distance: number, y: number): boolean => {
      const scale = distance * station.miter;
      const x = station.x + station.nx * scale;
      const z = station.z + station.nz * scale;
      return vertices.has(`${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`);
    };
    for (const side of [-1, 1] as const) {
      expect(hasVertex(side * station.half, plan.canal.waterY)).toBe(true);
      expect(hasVertex(side * station.half, BANK_TOP)).toBe(true);
    }
  });

  it('raises a readable stone arch over the lowered water at both bridges', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);
    const asphalt = triangles(out.stone.filter((mesh) => mesh.material === 'asphalt'));
    expect(asphalt.length).toBeGreaterThan(0);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      for (const face of [-1, 1] as const) {
        const portal = face * (bridge.width / 2);
        const panel = asphalt.filter((triangle) => {
          const alongs = [
            alongOf(frame, triangle.ax, triangle.az),
            alongOf(frame, triangle.bx, triangle.bz),
            alongOf(frame, triangle.cx, triangle.cz),
          ];
          return alongs.every((along) => Math.abs(along - portal) < 1e-6);
        });
        expect(panel.length).toBeGreaterThanOrEqual(2);
        const ys = panel.flatMap((triangle) => [triangle.ay, triangle.by, triangle.cy]);
        expect(Math.min(...ys)).toBeCloseTo(plan.canal.waterY, 6);
        // The arch crown clears the water by at least 0.9 m.
        expect(Math.max(...ys) - plan.canal.waterY).toBeGreaterThanOrEqual(0.9);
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
          Math.abs(triangle.ay - y) < 1e-6 && Math.abs(triangle.by - y) < 1e-6 && Math.abs(triangle.cy - y) < 1e-6,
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
          const x = edge + (frame.x + side * deckHalf - edge) * (step / 6);
          // Union of the approach paving and the rendered bridge/ramp covers the join.
          const paved = patches.some(
            (patch) =>
              x >= patch.x0 - EPS && x <= patch.x1 + EPS && frame.z >= patch.z0 - EPS && frame.z <= patch.z1 + EPS,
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

  it('opens the channel beneath both decks and leaves the central span clear', () => {
    const plan = buildPlacePlan();
    const out = buildCanal(plan);
    const stone = triangles(out.stone);
    const water = triangles(out.water);
    const asphalt = triangles(out.stone.filter((mesh) => mesh.material === 'asphalt'));
    expect(asphalt.length).toBeGreaterThan(0);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
      const deckBottom = deckTop - DECK_THICKNESS;

      // Strictly interior stations: the passage carries water and no solid
      // triangle reaches below the deck across the central channel.
      for (const fraction of [-0.4, -0.2, 0, 0.2, 0.4]) {
        const along = fraction * bridge.width;
        for (const across of [-CENTRAL_FRACTION, -0.35, 0, 0.35, CENTRAL_FRACTION]) {
          const x = frame.x + frame.nx * frame.half * across + frame.tx * along;
          const z = frame.z + frame.nz * frame.half * across + frame.tz * along;
          expect(covering(water, x, z).length).toBeGreaterThan(0);
          const blocked = covering(stone, x, z).filter((triangle) => triangle.minY < deckBottom - 1e-4);
          expect(blocked).toHaveLength(0);
        }
      }

      // Each portal carries a dark arched recess spanning the water width: its
      // base sits on the water and its crown stays below the deck.
      for (const face of [-1, 1] as const) {
        const portal = face * (bridge.width / 2);
        const panel = asphalt.filter((triangle) => {
          const alongs = [
            alongOf(frame, triangle.ax, triangle.az),
            alongOf(frame, triangle.bx, triangle.bz),
            alongOf(frame, triangle.cx, triangle.cz),
          ];
          return alongs.every((along) => Math.abs(along - portal) < 1e-6);
        });
        expect(panel.length).toBeGreaterThanOrEqual(2);
        const acrosses = panel.flatMap((triangle) => [
          acrossOf(frame, triangle.ax, triangle.az),
          acrossOf(frame, triangle.bx, triangle.bz),
          acrossOf(frame, triangle.cx, triangle.cz),
        ]);
        const ys = panel.flatMap((triangle) => [triangle.ay, triangle.by, triangle.cy]);
        expect(Math.min(...acrosses)).toBeLessThanOrEqual(-0.9 * frame.half);
        expect(Math.max(...acrosses)).toBeGreaterThanOrEqual(0.9 * frame.half);
        expect(Math.min(...ys)).toBeCloseTo(WATER_Y, 6);
        expect(Math.max(...ys)).toBeGreaterThan(WATER_Y + 0.1);
        expect(Math.max(...ys)).toBeLessThanOrEqual(deckBottom + 1e-6);
      }
    }
  });

  it('adds a balustrade above the deck on both edges of each bridge', () => {
    const plan = buildPlacePlan();
    const stone = triangles(buildCanal(plan).stone);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
      const deckHalf = frame.half + plan.canal.bankWidth + 0.15;
      for (const side of [-1, 1] as const) {
        // Geometry above the deck, close to one deck edge, on the normal span.
        const rail = stone.filter((triangle) => {
          const point = centroid(triangle);
          const along = alongOf(frame, point.x, point.z);
          return point.y > deckTop + 0.15 && Math.sign(along) === side && Math.abs(along) > bridge.width * 0.25;
        });
        expect(rail.length).toBeGreaterThan(0);
        const acrosses = rail.map((triangle) => {
          const point = centroid(triangle);
          return acrossOf(frame, point.x, point.z);
        });
        expect(Math.min(...acrosses)).toBeLessThan(-0.6 * deckHalf);
        expect(Math.max(...acrosses)).toBeGreaterThan(0.6 * deckHalf);
      }
    }
  });

  it('keeps the central 70% channel volume below each deck free of bridge triangles', () => {
    const plan = buildPlacePlan();
    const stone = triangles(buildCanal(plan).stone);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
      const deckBottom = deckTop - DECK_THICKNESS;
      const violations: string[] = [];
      for (const triangle of stone) {
        // Vertices, edge midpoints and centroid: a triangle that spans the
        // volume without placing a vertex inside it is still caught.
        const corners = [
          [triangle.ax, triangle.ay, triangle.az],
          [triangle.bx, triangle.by, triangle.bz],
          [triangle.cx, triangle.cy, triangle.cz],
        ] as const;
        const centre = centroid(triangle);
        const samples = [
          ...corners,
          [(triangle.ax + triangle.bx) / 2, (triangle.ay + triangle.by) / 2, (triangle.az + triangle.bz) / 2],
          [(triangle.bx + triangle.cx) / 2, (triangle.by + triangle.cy) / 2, (triangle.bz + triangle.cz) / 2],
          [(triangle.cx + triangle.ax) / 2, (triangle.cy + triangle.ay) / 2, (triangle.cz + triangle.az) / 2],
          [centre.x, centre.y, centre.z],
        ] as const;
        for (const [x, y, z] of samples) {
          const across = acrossOf(frame, x, z);
          const along = alongOf(frame, x, z);
          if (
            Math.abs(across) <= CENTRAL_FRACTION * frame.half &&
            Math.abs(along) < bridge.width / 2 - 1e-6 &&
            y < deckBottom - 1e-4 &&
            y > WATER_Y - 0.5
          ) {
            violations.push(`${bridge.id} (${across.toFixed(3)}, ${y.toFixed(3)}, ${along.toFixed(3)})`);
          }
        }
      }
      expect(violations).toEqual([]);
    }
  });

  it('keeps the sunken water ribbon byte-identical to the pinned build', () => {
    const water = buildCanal(buildPlacePlan()).water;
    expect(water).toHaveLength(1);
    expect(water[0]!.material).toBe('water');
    expect(water[0]!.positions).toHaveLength(108);
    expect(water[0]!.indices).toHaveLength(36);
    const bytes = JSON.stringify(water);
    expect(bytes.length).toBe(SUNKEN_WATER_BYTES);
    expect(stableHash(bytes)).toBe(SUNKEN_WATER_HASH);
  });

  it('is deterministic for the same plan', () => {
    const plan = buildPlacePlan();
    const first = buildCanal(plan);
    expect(buildCanal(plan)).toEqual(first);
    expect(buildCanal(buildPlacePlan())).toEqual(first);
  });
});

/** Bake the standalone east-bank candidate into the world frame the scene uses. */
function eastBankWorld(plan = buildPlacePlan()): BuiltMesh[] {
  const builder = new MeshBuilder();
  emitEastBankContinuation(builder, plan);
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0, groundY: PLATE });
}

function verticesOf(meshes: readonly BuiltMesh[]): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      out.push({ x: mesh.positions[i]!, y: mesh.positions[i + 1]!, z: mesh.positions[i + 2]! });
    }
  }
  return out;
}

/** Independent east-bank face interpolation over the plan centreline. */
function bankOuterAtZ(plan: ReturnType<typeof buildPlacePlan>, z: number): number {
  const points = plan.canal.points;
  const widths = plan.canal.widths;
  const fallback = widths[0] ?? 3.2;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (z >= a.z && z <= b.z) {
      const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
      const half = ((widths[i] ?? fallback) + (widths[i + 1] ?? fallback)) / 4;
      return a.x + (b.x - a.x) * t + half + plan.canal.bankWidth;
    }
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return z < first.z
    ? first.x + (widths[0] ?? fallback) / 2 + plan.canal.bankWidth
    : last.x + (widths[widths.length - 1] ?? fallback) / 2 + plan.canal.bankWidth;
}

describe('crossing interior trim', () => {
  it('frames each stone-arch portal with a keystone, imposts and quoin jambs', () => {
    const plan = buildPlacePlan();
    const stone = triangles(buildCanal(plan, { crossingDetail: true }).stone);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
      const deckBottom = deckTop - DECK_THICKNESS;
      const proudAlong = bridge.width / 2 + 0.025;
      // Trim boxes are centred on the proud portal plane, so every trim
      // triangle's centroid sits there; the flush portal panels do not.
      const trim = stone.filter((triangle) => {
        const centre = centroid(triangle);
        return Math.abs(Math.abs(alongOf(frame, centre.x, centre.z)) - proudAlong) < 0.02;
      });
      expect(trim.length).toBeGreaterThanOrEqual(80);

      const keystones = trim.filter((triangle) => {
        const centre = centroid(triangle);
        return (
          Math.abs(acrossOf(frame, centre.x, centre.z)) < 0.2 && centre.y > deckBottom - 0.16 && centre.y < deckBottom
        );
      });
      expect(keystones.length).toBeGreaterThan(0);

      for (const side of [-1, 1] as const) {
        const imposts = trim.filter((triangle) => {
          const centre = centroid(triangle);
          const across = acrossOf(frame, centre.x, centre.z);
          return Math.sign(across) === side && Math.abs(across) > frame.half + 0.05 && centre.y < WATER_Y + 0.3;
        });
        expect(imposts.length).toBeGreaterThan(0);
        const jambs = trim.filter((triangle) => {
          const centre = centroid(triangle);
          const across = acrossOf(frame, centre.x, centre.z);
          return Math.sign(across) === side && Math.abs(across) > frame.half + 0.02 && centre.y > PLATE + 0.02;
        });
        expect(jambs.length).toBeGreaterThan(0);
      }
    }

    // No stone is allowed below the water plane, and nothing is added inside
    // the central channel volume below a deck.
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const deckBottom = Math.max(bridge.deckY, PLATE + 0.18) - DECK_THICKNESS;
      for (const triangle of stone) {
        const centre = centroid(triangle);
        expect(centre.y).toBeGreaterThanOrEqual(WATER_Y - EPS);
        const along = alongOf(frame, centre.x, centre.z);
        const across = acrossOf(frame, centre.x, centre.z);
        if (Math.abs(along) < bridge.width / 2 - 1e-6 && Math.abs(across) < 0.7 * frame.half) {
          expect(centre.y).toBeGreaterThanOrEqual(deckBottom - 1e-4);
        }
      }
    }
  });

  it('carries a stone waterline course along both inner quay walls', () => {
    const plan = buildPlacePlan();
    const sections = canalSections(plan);
    const station = sections[3]!;
    const stoneMeshes = buildCanal(plan, { crossingDetail: true }).stone;
    const stone = triangles(stoneMeshes);
    const vertexKeys = new Set<string>();
    for (const mesh of stoneMeshes) {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        vertexKeys.add(
          `${mesh.positions[i]!.toFixed(6)},${mesh.positions[i + 1]!.toFixed(6)},${mesh.positions[i + 2]!.toFixed(6)}`,
        );
      }
    }
    const plinthTop = WATER_Y + 0.18;
    for (const side of [-1, 1] as const) {
      const distance = side * (station.half - 0.03);
      const x = station.x + station.nx * distance * station.miter;
      const z = station.z + station.nz * distance * station.miter;
      for (const y of [WATER_Y, plinthTop]) {
        expect(vertexKeys.has(`${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`)).toBe(true);
      }
    }
    // The course is attached to the canal stone, and the pinned water ribbon is
    // untouched.
    expect(stone.some((triangle) => Math.abs(centroid(triangle).y - plinthTop) < 1e-6)).toBe(true);
    expect(buildCanal(plan).water).toHaveLength(1);
  });

  it('keeps the default build at the pre-detail geometry and shares the water', () => {
    const plan = buildPlacePlan();
    const base = buildCanal(plan);
    const explicitOff = buildCanal(plan, { crossingDetail: false });
    const emptyOptions = buildCanal(plan, {});
    const detail = buildCanal(plan, { crossingDetail: true });

    // Omitted and explicit-off requests are the exact prior build; the opt-in
    // changes stone only and leaves the water ribbon byte-identical.
    expect(explicitOff).toEqual(base);
    expect(emptyOptions).toEqual(base);
    expect(detail.water).toEqual(base.water);
    expect(triangles(detail.stone).length).toBeGreaterThan(triangles(base.stone).length);

    // No waterline shelf and no proud portal trim in the default build.
    const plinthTop = WATER_Y + 0.18;
    const shelf = triangles(base.stone).filter(
      (triangle) => Math.abs(triangle.minY - plinthTop) < 1e-6 && Math.abs(triangle.maxY - plinthTop) < 1e-6,
    );
    expect(shelf).toHaveLength(0);
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      const proud = bridge.width / 2 + 0.025;
      const trim = triangles(base.stone).filter((triangle) => {
        const centre = centroid(triangle);
        return Math.abs(Math.abs(alongOf(frame, centre.x, centre.z)) - proud) < 0.02;
      });
      expect(trim).toHaveLength(0);
    }
  });
});

describe('east-bank continuation candidate', () => {
  it('is bounded, deterministic, local-frame and material-minimal', () => {
    const plan = buildPlacePlan();
    const before = JSON.stringify(plan);
    const first = eastBankWorld();
    const second = eastBankWorld();
    expect(JSON.stringify(plan)).toBe(before);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(2);
    expect(new Set(first.map((mesh) => mesh.material))).toEqual(new Set(['stone', 'asphalt']));

    const verts = verticesOf(first);
    expect(verts.length).toBeGreaterThan(0);
    // The pinched block b is skipped whole; its z band carries no candidate.
    const skipped = plan.background.find((spec) => spec.id === 'east-bank-fabric-b');
    expect(skipped).toBeDefined();
    const tightZ0 = skipped!.z - skipped!.depth / 2;
    const tightZ1 = skipped!.z + skipped!.depth / 2;
    expect(verts.some((point) => point.z > tightZ0 + EPS && point.z < tightZ1 - EPS)).toBe(false);
    // Every remaining block leaves the protected towpath route open.
    for (const point of verts) {
      expect(point.x - bankOuterAtZ(plan, point.z)).toBeGreaterThanOrEqual(0.8 - EPS);
    }
    // Authored at the outer composer's local y 0; this bake adds the plate
    // lift. The base meets the paving plate and the bays stay below the eave.
    const localMin = Math.min(...verts.map((point) => point.y)) - PLATE;
    const localMax = Math.max(...verts.map((point) => point.y)) - PLATE;
    expect(localMin).toBeGreaterThanOrEqual(-EPS);
    expect(localMin).toBeLessThanOrEqual(0.01);
    expect(localMax).toBeLessThanOrEqual(2.75 + EPS);
    // Flush to, never over, the authored east-bank face at x 24.
    const face = Math.min(
      ...plan.background
        .filter((spec) => spec.id.startsWith('east-bank-fabric'))
        .map((spec) => spec.x - spec.width / 2),
    );
    expect(Math.max(...verts.map((point) => point.x))).toBeLessThanOrEqual(face + EPS);
    expect(Math.min(...verts.map((point) => point.x))).toBeGreaterThanOrEqual(face - 0.2);

    // The arcade has real stones and dark arched bays, not a flat sign.
    const asphalt = first.filter((mesh) => mesh.material === 'asphalt').flatMap((mesh) => triangles([mesh]));
    expect(asphalt.length).toBeGreaterThan(0);
    const openingTops = asphalt.flatMap((triangle) => [triangle.ay, triangle.by, triangle.cy]);
    expect(Math.max(...openingTops)).toBeGreaterThanOrEqual(PLATE + 2.4);
    expect(Math.max(...openingTops)).toBeLessThanOrEqual(PLATE + 2.56);
    expect(first.flatMap((mesh) => triangles([mesh])).length).toBeLessThan(900);
  });

  it('does not encroach the channel, a crossing or a street outlet', () => {
    const plan = buildPlacePlan();
    const world = eastBankWorld(plan);
    const verts = verticesOf(world);

    // The water surface never reaches x 22.2; keep a real quay margin beside it.
    const waterEdge = Math.max(
      ...plan.canal.points.map((point, index) => point.x + (plan.canal.widths[index] ?? 0) / 2),
    );
    for (const point of verts) {
      expect(point.x).toBeGreaterThanOrEqual(waterEdge + 0.8 - EPS);
      // The block-b pinch is excluded, so the rest keep the protected route.
      expect(point.x - bankOuterAtZ(plan, point.z)).toBeGreaterThanOrEqual(0.8 - EPS);
      expect(point.y).toBeGreaterThan(WATER_Y + 1);
    }

    // Deck and ramp footprints: outside the along range of each crossing.
    for (const bridge of plan.canal.bridges) {
      const frame = canalBridgeFrame(plan, bridge)!;
      for (const point of verts) {
        const along = Math.abs(alongOf(frame, point.x, point.z));
        expect(along).toBeGreaterThanOrEqual(bridge.width / 2 + 0.005);
      }
    }

    // Street and lane outlets stay open.
    const outlets = plan.ground.patches.filter((patch) => patch.kind === 'street' || patch.kind === 'lane');
    for (const point of verts) {
      for (const patch of outlets) {
        const inside =
          point.x > patch.x0 + EPS && point.x < patch.x1 - EPS && point.z > patch.z0 + EPS && point.z < patch.z1 - EPS;
        expect(inside).toBe(false);
      }
    }
  });

  it('stays unattached from the shipped canal', () => {
    const plan = buildPlacePlan();
    const canal = triangles(buildCanal(plan).stone);
    const detailed = triangles(buildCanal(plan, { crossingDetail: true }).stone);
    const arcade = eastBankWorld(plan).flatMap((mesh) => triangles([mesh]));
    expect(arcade.length).toBeGreaterThan(0);
    // Neither the default nor the opted-in canal has a triangle at the
    // arcade's x/y band, so the candidate is emitted only when the outer
    // composer explicitly asks.
    for (const meshes of [canal, detailed]) {
      const attached = meshes.filter((triangle) => {
        const centre = centroid(triangle);
        return centre.x > 23.7 && centre.y > 1.5;
      });
      expect(attached).toHaveLength(0);
    }
  });
});
