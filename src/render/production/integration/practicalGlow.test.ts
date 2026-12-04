/**
 * Practical light pool checks.
 *
 * These tests read the plan metadata and the emitted `BuiltMesh[]`, not a
 * rendered frame: every pool must be deterministic, land on a paved surface at
 * that surface's height, keep the full-rect UVs that make clipped sub-quads
 * seamless, and never paint a bridge deck (the canal streaks are the only
 * water-plane exception). No PlayCanvas and no DOM.
 */
import { describe, expect, it } from 'vitest';
import { PLATE } from '../../layout';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from '../place/district';
import {
  PRACTICAL_GLOW_TEXTURE_SIZE,
  buildPracticalGlowMeshes,
  practicalGlowRects,
  practicalGlowTexturePixels,
} from './practicalGlow';
import type { GlowRect } from './practicalGlow';

const EPS = 1e-7;
const LAMP_POOL = 5.2;
const STOREFRONT_DEPTH = 2;
const STOREFRONT_OFFSET = 1.1;
const STOREFRONT_WIDTH = 0.8;
const CANAL_STREAK_WIDTH = 0.6;
const CANAL_STREAK_LENGTH = 3.2;
const GLOW_OFFSET = 0.015;
const PUBLIC_SPACE_TOP = 0.14;

interface EmittedQuad {
  readonly y: number;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  /** Per-vertex uv pairs, in emission order. */
  readonly uv: readonly (readonly [number, number])[];
  readonly vertices: readonly (readonly [number, number])[];
}

interface Surface {
  readonly id: string;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly height: number;
  readonly crossing: boolean;
}

const plans: readonly (readonly [string, PlacePlan])[] = [
  ['baseline', buildPlacePlan()],
  ['integrated', buildIntegratedPlacePlan()],
];

const lamps = (plan: PlacePlan) => plan.props.filter((prop) => prop.kind === 'lamp-post');

/** Rebuild the quads from the builder's six-vertex groups (two triangles). */
function emittedQuads(meshes: readonly BuiltMesh[]): EmittedQuad[] {
  const quads: EmittedQuad[] = [];
  for (const mesh of meshes) {
    expect(builtMeshProblems(mesh)).toEqual([]);
    expect(mesh.positions.length % 18).toBe(0);
    const vertexCount = mesh.positions.length / 3;
    for (let start = 0; start < vertexCount; start += 6) {
      const vertices: [number, number][] = [];
      const uv: [number, number][] = [];
      const ys: number[] = [];
      const xs: number[] = [];
      const zs: number[] = [];
      for (let offset = 0; offset < 6; offset++) {
        const vertex = start + offset;
        const x = mesh.positions[vertex * 3]!;
        const y = mesh.positions[vertex * 3 + 1]!;
        const z = mesh.positions[vertex * 3 + 2]!;
        xs.push(x);
        ys.push(y);
        zs.push(z);
        vertices.push([x, z]);
        uv.push([mesh.uvs?.[vertex * 2] ?? 0, mesh.uvs?.[vertex * 2 + 1] ?? 0]);
      }
      const quad: EmittedQuad = {
        y: ys[0]!,
        x0: Math.min(...xs),
        z0: Math.min(...zs),
        x1: Math.max(...xs),
        z1: Math.max(...zs),
        uv,
        vertices,
      };
      for (const y of ys) expect(y).toBeCloseTo(quad.y, 9);
      quads.push(quad);
    }
  }
  return quads;
}

function surfaces(plan: PlacePlan): Surface[] {
  const out: Surface[] = plan.ground.patches.map((patch) => ({
    id: patch.id,
    x0: patch.x0,
    z0: patch.z0,
    x1: patch.x1,
    z1: patch.z1,
    height: PLATE + (patch.lift ?? 0) + GLOW_OFFSET,
    crossing: patch.kind === 'crossing',
  }));
  for (const space of plan.publicSpaces) {
    out.push({
      id: space.id,
      x0: space.x0,
      z0: space.z0,
      x1: space.x1,
      z1: space.z1,
      height: PLATE + PUBLIC_SPACE_TOP + GLOW_OFFSET,
      crossing: false,
    });
  }
  return out;
}

function contains(rect: GlowRect | Surface, x: number, z: number): boolean {
  return x >= rect.x0 - EPS && x <= rect.x1 + EPS && z >= rect.z0 - EPS && z <= rect.z1 + EPS;
}

function containsRect(outer: GlowRect | Surface, inner: EmittedQuad): boolean {
  return (
    inner.x0 >= outer.x0 - EPS && inner.x1 <= outer.x1 + EPS && inner.z0 >= outer.z0 - EPS && inner.z1 <= outer.z1 + EPS
  );
}

function overlapArea(
  a: Pick<EmittedQuad, 'x0' | 'z0' | 'x1' | 'z1'>,
  b: Pick<EmittedQuad, 'x0' | 'z0' | 'x1' | 'z1'>,
): number {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const depth = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return width <= 0 || depth <= 0 ? 0 : width * depth;
}

function centreAtZ(plan: PlacePlan, z: number): number {
  const points = plan.canal.points;
  const first = points[0]!;
  if (points.length === 1 || z <= first.z) return first.x;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]!;
    const next = points[index]!;
    if (z <= next.z + EPS) {
      const span = next.z - previous.z;
      const t = span === 0 ? 0 : (z - previous.z) / span;
      return previous.x + (next.x - previous.x) * t;
    }
  }
  return points[points.length - 1]!.x;
}

describe('practicalGlowRects', () => {
  it('is deterministic', () => {
    for (const [, plan] of plans) {
      expect(practicalGlowRects(plan)).toEqual(practicalGlowRects(plan));
    }
  });

  it('puts a 5.2 × scale pool under every lamp-post', () => {
    for (const [, plan] of plans) {
      const rects = practicalGlowRects(plan);
      for (const lamp of lamps(plan)) {
        const rect = rects.find((entry) => entry.id === `lamp:${lamp.id}`);
        expect(rect).toBeDefined();
        expect(rect!.kind).toBe('ground');
        expect(rect!.x1 - rect!.x0).toBeCloseTo(LAMP_POOL * lamp.scale, 9);
        expect(rect!.z1 - rect!.z0).toBeCloseTo(LAMP_POOL * lamp.scale, 9);
        expect((rect!.x0 + rect!.x1) / 2).toBeCloseTo(lamp.x, 9);
        expect((rect!.z0 + rect!.z1) / 2).toBeCloseTo(lamp.z, 9);
      }
    }
  });

  it('puts a storefront strip in front of every south-facing storefront', () => {
    for (const [, plan] of plans) {
      const rects = practicalGlowRects(plan);
      for (const building of plan.buildings) {
        if (building.facing !== 2 || !building.features.includes('storefront')) continue;
        const rect = rects.find((entry) => entry.id === `storefront:${building.id}`);
        expect(rect).toBeDefined();
        expect(rect!.kind).toBe('ground');
        expect(rect!.x1 - rect!.x0).toBeCloseTo(STOREFRONT_WIDTH * building.width, 9);
        expect(rect!.z1 - rect!.z0).toBeCloseTo(STOREFRONT_DEPTH, 9);
        expect((rect!.x0 + rect!.x1) / 2).toBeCloseTo(building.x, 9);
        expect((rect!.z0 + rect!.z1) / 2).toBeCloseTo(building.z + building.depth / 2 + STOREFRONT_OFFSET, 9);
      }
    }
  });

  it('puts one canal streak under each lamp on the water edge', () => {
    for (const [, plan] of plans) {
      if (plan.canal.points.length === 0) continue;
      const rects = practicalGlowRects(plan);
      const canalLamps = lamps(plan).filter((lamp) => lamp.x >= 15.65 && lamp.x <= 24);
      const streaks = rects.filter((rect) => rect.kind === 'canal');
      expect(streaks).toHaveLength(canalLamps.length);
      for (const lamp of canalLamps) {
        const rect = rects.find((entry) => entry.id === `canal:${lamp.id}`);
        expect(rect).toBeDefined();
        expect(rect!.x1 - rect!.x0).toBeCloseTo(CANAL_STREAK_WIDTH, 9);
        expect(rect!.z1 - rect!.z0).toBeCloseTo(CANAL_STREAK_LENGTH, 9);
        expect((rect!.z0 + rect!.z1) / 2).toBeCloseTo(lamp.z, 9);
        expect((rect!.x0 + rect!.x1) / 2).toBeCloseTo(centreAtZ(plan, lamp.z), 9);
        expect(rect!.y).toBeCloseTo(PLATE + plan.canal.waterY + 0.01, 9);
      }
    }
  });
});

describe('buildPracticalGlowMeshes', () => {
  it('is deterministic and geometrically valid', () => {
    for (const [, plan] of plans) {
      const first = buildPracticalGlowMeshes(plan);
      const second = buildPracticalGlowMeshes(plan);
      expect(second).toEqual(first);
      expect(first.length).toBeGreaterThan(0);
      for (const mesh of first) expect(builtMeshProblems(mesh)).toEqual([]);
    }
  });

  it('keeps every ground sub-quad inside one paved surface at that surface height', () => {
    for (const [, plan] of plans) {
      const quads = emittedQuads(buildPracticalGlowMeshes(plan));
      const paved = surfaces(plan);
      const canalY = PLATE + plan.canal.waterY + 0.01;
      for (const quad of quads) {
        if (Math.abs(quad.y - canalY) <= EPS) continue; // canal streak
        const source = paved.find((surface) => Math.abs(surface.height - quad.y) <= EPS && containsRect(surface, quad));
        expect(source, `quad at ${quad.x0},${quad.z0} y ${quad.y}`).toBeDefined();
      }
    }
  });

  it('never paints a crossing patch; only canal streaks reach the water plane', () => {
    for (const [, plan] of plans) {
      const quads = emittedQuads(buildPracticalGlowMeshes(plan));
      const canalY = PLATE + plan.canal.waterY + 0.01;
      const crossings = surfaces(plan).filter((surface) => surface.crossing);
      const streaks = quads.filter((quad) => Math.abs(quad.y - canalY) <= EPS);
      const ground = quads.filter((quad) => Math.abs(quad.y - canalY) > EPS);
      expect(streaks.length).toBe(practicalGlowRects(plan).filter((rect) => rect.kind === 'canal').length);
      for (const quad of ground) {
        for (const crossing of crossings) {
          expect(overlapArea(quad, crossing)).toBe(0);
        }
      }
    }
  });

  it('derives every vertex UV from the full glow rect, so sub-quads join', () => {
    for (const [, plan] of plans) {
      const rects = practicalGlowRects(plan);
      const quads = emittedQuads(buildPracticalGlowMeshes(plan));
      for (const quad of quads) {
        for (let index = 0; index < quad.vertices.length; index++) {
          const [x, z] = quad.vertices[index]!;
          const [u, v] = quad.uv[index]!;
          const matches = rects.some(
            (rect) =>
              contains(rect, x, z) &&
              Math.abs(u - (x - rect.x0) / (rect.x1 - rect.x0)) <= EPS &&
              Math.abs(v - (z - rect.z0) / (rect.z1 - rect.z0)) <= EPS,
          );
          expect(matches, `uv ${u},${v} at ${x},${z}`).toBe(true);
        }
      }
    }
  });
});

describe('practicalGlowTexturePixels', () => {
  it('is a 64 × 64 radial (1 − r²)² falloff', () => {
    const size = PRACTICAL_GLOW_TEXTURE_SIZE;
    expect(size).toBe(64);
    const data = practicalGlowTexturePixels();
    expect(data).toHaveLength(size * size * 4);

    const texel = (x: number, y: number, channel = 0): number => data[(y * size + x) * 4 + channel]!;

    // Centre is near-white; the corner is outside the unit circle; the profile
    // falls monotonically toward the edge along the centre row.
    expect(texel(32, 32)).toBeGreaterThanOrEqual(250);
    expect(texel(0, 0)).toBe(0);
    expect(texel(0, 0, 3)).toBe(0);
    expect(texel(32, 32)).toBeGreaterThan(texel(48, 32));
    expect(texel(48, 32)).toBeGreaterThan(texel(63, 32));
    for (let y = 0; y < size; y += 7) {
      for (let x = 0; x < size; x += 7) {
        expect(texel(x, y, 1)).toBe(texel(x, y, 0));
        expect(texel(x, y, 2)).toBe(texel(x, y, 0));
        expect(texel(x, y, 3)).toBe(texel(x, y, 0));
      }
    }
  });
});
