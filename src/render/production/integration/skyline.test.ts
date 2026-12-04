/**
 * Emitted-geometry checks for the distant production skyline (`place-visual` 5.35).
 *
 * These read the `BuiltMesh[]` the integrator would render, not just the
 * authored tables: deterministic output, the active sky enclosure, separation
 * from routes/canal/outer fabric, the shared material vocabulary with a sparse
 * lit-window share, roof variety, a measured geometry budget and a
 * plan-variation guard. No PlayCanvas device,
 * browser or screenshot is involved; visual acceptance still comes from the
 * integrated gameplay camera.
 */
import { describe, expect, it } from 'vitest';
import { MeshBuilder, bakeMeshes } from '../buildings/kit';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh, PlacePlan } from '../contract';
import { buildIntegratedPlacePlan, buildPlacePlan } from '../place/district';
import { outerFootprints, composeOuterDistrict } from './context';
import { resolveC2Plan } from './plan';
import { SKY_ENCLOSURE } from './sky';
import { emitProductionSkyline, SKYLINE_SKY_BOUNDS } from './skyline';

const POSE = { x: 0, z: 0, yaw: 0 };
const PLAN = buildIntegratedPlacePlan();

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
  ny: number;
  material: string;
}

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function triangles(meshes: readonly BuiltMesh[]): Triangle[] {
  const out: Triangle[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]! * 3;
      const ib = mesh.indices[i + 1]! * 3;
      const ic = mesh.indices[i + 2]! * 3;
      out.push({
        ax: mesh.positions[ia]!,
        ay: mesh.positions[ia + 1]!,
        az: mesh.positions[ia + 2]!,
        bx: mesh.positions[ib]!,
        by: mesh.positions[ib + 1]!,
        bz: mesh.positions[ib + 2]!,
        cx: mesh.positions[ic]!,
        cy: mesh.positions[ic + 1]!,
        cz: mesh.positions[ic + 2]!,
        ny: mesh.normals?.[ia + 1] ?? 0,
        material: mesh.material,
      });
    }
  }
  return out;
}

function triangleRect(triangle: Triangle): Rect {
  return {
    x0: Math.min(triangle.ax, triangle.bx, triangle.cx),
    x1: Math.max(triangle.ax, triangle.bx, triangle.cx),
    z0: Math.min(triangle.az, triangle.bz, triangle.cz),
    z1: Math.max(triangle.az, triangle.bz, triangle.cz),
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}

function specRect(spec: { x: number; z: number; width: number; depth: number }): Rect {
  return {
    x0: spec.x - spec.width / 2,
    x1: spec.x + spec.width / 2,
    z0: spec.z - spec.depth / 2,
    z1: spec.z + spec.depth / 2,
  };
}

function emit(plan: PlacePlan): BuiltMesh[] {
  const builder = new MeshBuilder();
  emitProductionSkyline(builder, plan);
  return bakeMeshes(builder, POSE);
}

function vertices(meshes: readonly BuiltMesh[]): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      out.push({
        x: mesh.positions[i]!,
        y: mesh.positions[i + 1]!,
        z: mesh.positions[i + 2]!,
      });
    }
  }
  return out;
}

function outside(rect: Rect, bounds: Rect): boolean {
  return rect.x1 <= bounds.x0 || rect.x0 >= bounds.x1 || rect.z1 <= bounds.z0 || rect.z0 >= bounds.z1;
}

/** Mirrors the emitter's canal x-envelope so the route proof is independent. */
function canalEnvelope(plan: PlacePlan): { min: number; max: number } | null {
  if (plan.canal.points.length === 0) return null;
  const half = Math.max(...plan.canal.widths, 0) / 2;
  const edge = half + Math.max(0, plan.canal.bankWidth) + 2.5;
  return {
    min: Math.min(...plan.canal.points.map((point) => point.x)) - edge,
    max: Math.max(...plan.canal.points.map((point) => point.x)) + edge,
  };
}

describe('production skyline', () => {
  it('is deterministic, valid and does not mutate the plan', () => {
    const before = JSON.stringify(PLAN);
    const first = emit(PLAN);
    const second = emit(PLAN);

    expect(second).toEqual(first);
    expect(JSON.stringify(PLAN)).toBe(before);
    expect(first.length).toBeGreaterThan(0);
    for (const mesh of first) expect(builtMeshProblems(mesh)).toEqual([]);
  });

  it('mirrors the active sky enclosure and stays inside it', () => {
    expect(SKYLINE_SKY_BOUNDS).toEqual({
      x0: SKY_ENCLOSURE.x0,
      x1: SKY_ENCLOSURE.x1,
      z0: SKY_ENCLOSURE.z0,
      z1: SKY_ENCLOSURE.z1,
    });

    const points = vertices(emit(PLAN));
    expect(points.length).toBeGreaterThan(0);
    for (const point of points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
      expect(Number.isFinite(point.z)).toBe(true);
      expect(point.x).toBeGreaterThanOrEqual(SKY_ENCLOSURE.x0);
      expect(point.x).toBeLessThanOrEqual(SKY_ENCLOSURE.x1);
      expect(point.z).toBeGreaterThanOrEqual(SKY_ENCLOSURE.z0);
      expect(point.z).toBeLessThanOrEqual(SKY_ENCLOSURE.z1);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThan(SKY_ENCLOSURE.y1);
    }
  });

  it('sits outside navigable land and clear of routes, canal and built masses', () => {
    const canal = canalEnvelope(PLAN);
    const masses = [...PLAN.buildings, ...PLAN.background].map(specRect);
    const routes = [...PLAN.streets, ...PLAN.ground.patches];
    const outer = outerFootprints(PLAN);
    const rail = PLAN.railway.points;
    const railRect =
      rail.length >= 2 && PLAN.railway.width > 0
        ? {
            x0: Math.min(...rail.map((point) => point.x)) - PLAN.railway.width / 2,
            x1: Math.max(...rail.map((point) => point.x)) + PLAN.railway.width / 2,
            z0: Math.min(...rail.map((point) => point.z)) - PLAN.railway.width / 2,
            z1: Math.max(...rail.map((point) => point.z)) + PLAN.railway.width / 2,
          }
        : null;

    for (const triangle of triangles(emit(PLAN))) {
      const rect = triangleRect(triangle);
      // Every triangle is beyond the playable plan bounds on at least one side.
      expect(outside(rect, PLAN.bounds)).toBe(true);
      for (const mass of masses) expect(overlaps(rect, mass)).toBe(false);
      for (const route of routes) expect(overlaps(rect, route)).toBe(false);
      for (const block of outer) expect(overlaps(rect, block)).toBe(false);
      if (railRect) expect(overlaps(rect, railRect)).toBe(false);
      // No x overlap at any depth -> the canal's continuation sight stays open.
      if (canal) expect(rect.x0 < canal.max && rect.x1 > canal.min).toBe(false);
    }
  });

  it('uses only the shared grouped vocabulary, with lit windows as a minority', () => {
    const meshes = emit(PLAN);
    const materials = meshes.map((mesh) => mesh.material).sort();
    // windowGlow, glass and metal are existing outer-district buckets: the
    // skyline adds facade rhythm and roof furniture without a new material family.
    expect(materials).toEqual(['glass', 'metal', 'paintedWood', 'plaster', 'roof', 'stone', 'windowGlow']);
    expect(new Set(materials).size).toBe(materials.length);
    for (const forbidden of ['bulb', 'sign', 'bloom']) {
      expect(materials).not.toContain(forbidden);
    }

    // Lit windows are deliberate, but sparse: about a third of the grid glows
    // and the rest stays cool glass, so the far layer never reads as dots.
    const windows = triangles(meshes).filter(
      (triangle) => triangle.material === 'glass' || triangle.material === 'windowGlow',
    );
    expect(windows.length).toBeGreaterThan(0);
    const litShare = windows.filter((triangle) => triangle.material === 'windowGlow').length / windows.length;
    expect(litShare).toBeGreaterThan(0.2);
    expect(litShare).toBeLessThan(0.5);
  });

  it('varies the roofline and stays subordinate to Nocity Tower', () => {
    const tris = triangles(emit(PLAN));
    const roof = tris.filter((triangle) => triangle.material === 'roof');
    const flatTops = roof.filter((triangle) => triangle.ny > 0.95).length;
    const slopes = roof.filter((triangle) => triangle.ny > 0.35 && triangle.ny < 0.8).length;
    expect(flatTops).toBeGreaterThan(0);
    expect(slopes).toBeGreaterThan(0);

    const tops = [
      ...new Set(tris.map((triangle) => Math.round(Math.max(triangle.ay, triangle.by, triangle.cy) * 10) / 10)),
    ];
    expect(tops.length).toBeGreaterThanOrEqual(8);
    expect(Math.min(...tops)).toBeLessThan(11);
    expect(Math.max(...tops)).toBeGreaterThan(14);

    const tower = PLAN.background.find((spec) => spec.id === 'nocity-tower');
    expect(tower).toBeDefined();
    const maxY = Math.max(...vertices(emit(PLAN)).map((point) => point.y));
    expect(maxY).toBeLessThan(tower!.ridge - 1);
  });

  it('keeps a measured, bounded share of the outer-district mesh cost', () => {
    const skyline = emit(PLAN);
    const outer = composeOuterDistrict(PLAN).meshes;
    const skylineTriangles = skyline.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);
    const outerTriangles = outer.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0);

    // Window rhythm and roof furniture keep this a ~2.8k-triangle layer: still
    // a fraction of the near fabric, not a second city.
    expect(skylineTriangles).toBeLessThan(4000);
    expect(skylineTriangles).toBeGreaterThan(500);
    // The farther layer is silhouette-led: it must stay a small fraction of
    // the already-bounded outer context, not a second city.
    expect(skylineTriangles).toBeLessThan(outerTriangles * 0.35);
  });

  it('holds its bounds on the baseline and last-resort C2 plan variations', () => {
    for (const plan of [buildPlacePlan(), resolveC2Plan().plan]) {
      const meshes = emit(plan);
      expect(meshes.length).toBeGreaterThan(0);
      for (const mesh of meshes) expect(builtMeshProblems(mesh)).toEqual([]);
      for (const point of vertices(meshes)) {
        expect(point.x).toBeGreaterThanOrEqual(SKYLINE_SKY_BOUNDS.x0);
        expect(point.x).toBeLessThanOrEqual(SKYLINE_SKY_BOUNDS.x1);
        expect(point.z).toBeGreaterThanOrEqual(SKYLINE_SKY_BOUNDS.z0);
        expect(point.z).toBeLessThanOrEqual(SKYLINE_SKY_BOUNDS.z1);
      }
    }
  });
});
