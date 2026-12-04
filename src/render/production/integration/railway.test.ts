/**
 * Emitted-geometry checks for the elevated north railway.
 *
 * The tests read the `BuiltMesh[]` and `ProtectedVolume[]` the scene actually
 * gets, not only the plan metadata: valid deterministic meshes, a deck with a
 * real underside, two rails, piers that bear the deck and reach the ground, a
 * train at the pinned `trainAt`, a corridor/height envelope, the tower approach
 * kept clear, and protection that encloses the rendered solids without filling
 * the pedestrian gap. No PlayCanvas and no DOM.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh } from '../contract';
import type { ProtectedVolume } from '../../cameraClearance';
import { buildIntegratedPlacePlan } from '../place/district';
import { buildRailwayMeshes, railwayApproachPierStations, railwayPierStations, railwayProtection } from './railway';
import type { RailwayPlanWithApproaches } from './railway';

const APPROACH = { x0: 11.55, x1: 13.85, z0: -28.3, z1: -17.6 } as const;
/** Train/roof height cap above the plate, unchanged by the catenary. */
const MAX_HEIGHT = 6.1;
/** Catenary mast top above the deck; the tallest solid the builder emits. */
const MAST_TOP_OVER_DECK = 2.4;
const EPS = 1e-6;
/** Mirrors the builder's deck slab thickness for the underpass head-room check. */
const DECK_THICKNESS = 0.38;
/** Pedestrian head height that must stay clear beneath the raised deck. */
const UNDER_PASS_HEAD = 1.8;
/**
 * The production scene adds the railway entity to the untranslated
 * `production` root and concatenates `railwayProtection(plan)` into the
 * clearance set directly. Mesh vertices and protected volumes therefore share
 * one world frame with no extra PLATE lift.
 */
const SCENE_RAIL_OFFSET = { x: 0, y: 0, z: 0 } as const;

interface Vertex {
  x: number;
  y: number;
  z: number;
}

interface FlatTriangle {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  cx: number;
  cz: number;
}

function vertices(meshes: readonly BuiltMesh[]): Vertex[] {
  const out: Vertex[] = [];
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

function groupVertices(meshes: readonly BuiltMesh[], material: string): Vertex[] {
  return vertices(meshes.filter((mesh) => mesh.material === material));
}

/** Builder output already lives in the scene's world frame; this keeps that explicit. */
function sceneVertex(vertex: Vertex): Vertex {
  return {
    x: vertex.x + SCENE_RAIL_OFFSET.x,
    y: vertex.y + SCENE_RAIL_OFFSET.y,
    z: vertex.z + SCENE_RAIL_OFFSET.z,
  };
}

/** Triangles whose three corners all lie on the horizontal plane `y`. */
function flatTriangles(meshes: readonly BuiltMesh[], y: number): FlatTriangle[] {
  const out: FlatTriangle[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]! * 3;
      const ib = mesh.indices[i + 1]! * 3;
      const ic = mesh.indices[i + 2]! * 3;
      const ay = mesh.positions[ia + 1]!;
      const by = mesh.positions[ib + 1]!;
      const cy = mesh.positions[ic + 1]!;
      if (Math.abs(ay - y) > EPS || Math.abs(by - y) > EPS || Math.abs(cy - y) > EPS) continue;
      out.push({
        ax: mesh.positions[ia]!,
        az: mesh.positions[ia + 2]!,
        bx: mesh.positions[ib]!,
        bz: mesh.positions[ib + 2]!,
        cx: mesh.positions[ic]!,
        cz: mesh.positions[ic + 2]!,
      });
    }
  }
  return out;
}

function edgeSign(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  return (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
}

function covers(triangle: FlatTriangle, x: number, z: number, tolerance = 1e-7): boolean {
  const d1 = edgeSign(x, z, triangle.ax, triangle.az, triangle.bx, triangle.bz);
  const d2 = edgeSign(x, z, triangle.bx, triangle.bz, triangle.cx, triangle.cz);
  const d3 = edgeSign(x, z, triangle.cx, triangle.cz, triangle.ax, triangle.az);
  const negative = d1 < -tolerance || d2 < -tolerance || d3 < -tolerance;
  const positive = d1 > tolerance || d2 > tolerance || d3 > tolerance;
  return !(negative && positive);
}

function covered(triangles: readonly FlatTriangle[], x: number, z: number): boolean {
  return triangles.some((triangle) => covers(triangle, x, z));
}

function aabb(verts: readonly Vertex[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  const minX = Math.min(...verts.map((v) => v.x));
  const maxX = Math.max(...verts.map((v) => v.x));
  const minY = Math.min(...verts.map((v) => v.y));
  const maxY = Math.max(...verts.map((v) => v.y));
  const minZ = Math.min(...verts.map((v) => v.z));
  const maxZ = Math.max(...verts.map((v) => v.z));
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/** Z component of one triangle's winding normal, used for face orientation. */
function triangleNormalZ(mesh: BuiltMesh, index: number): number {
  const ia = mesh.indices[index]! * 3;
  const ib = mesh.indices[index + 1]! * 3;
  const ic = mesh.indices[index + 2]! * 3;
  const ux = mesh.positions[ib]! - mesh.positions[ia]!;
  const uy = mesh.positions[ib + 1]! - mesh.positions[ia + 1]!;
  const vx = mesh.positions[ic]! - mesh.positions[ia]!;
  const vy = mesh.positions[ic + 1]! - mesh.positions[ia + 1]!;
  return ux * vy - uy * vx;
}

function inside(volume: ProtectedVolume, vertex: Vertex, tolerance = EPS): boolean {
  return (
    vertex.x >= volume.min.x - tolerance &&
    vertex.x <= volume.max.x + tolerance &&
    vertex.y >= volume.min.y - tolerance &&
    vertex.y <= volume.max.y + tolerance &&
    vertex.z >= volume.min.z - tolerance &&
    vertex.z <= volume.max.z + tolerance
  );
}

function overlapsPlan(volume: ProtectedVolume, rect: { x0: number; x1: number; z0: number; z1: number }): boolean {
  return volume.max.x > rect.x0 && volume.min.x < rect.x1 && volume.max.z > rect.z0 && volume.min.z < rect.z1;
}

/** Pinned straight-rail frame values used by more than one assertion. */
function fixture() {
  const plan = buildIntegratedPlacePlan();
  const railway = plan.railway;
  const start = railway.points[0]!;
  const end = railway.points[railway.points.length - 1]!;
  const meshes = buildRailwayMeshes(plan);
  const stone = groupVertices(meshes, 'stone');
  const edgeZ = start.z + railway.width / 2;
  // The outer deck edge carries the stone plate top, the darker girder band
  // below it and nothing else, for every emitted material.
  const deckEdge = vertices(meshes).filter((v) => Math.abs(v.z - edgeZ) < EPS);
  return { plan, railway, start, end, meshes, stone, deckEdge };
}

describe('buildRailwayMeshes', () => {
  it('returns no meshes and no protection volumes for an empty railway plan', () => {
    const plan = buildIntegratedPlacePlan();
    plan.railway.points = [];
    expect(buildRailwayMeshes(plan)).toEqual([]);
    expect(railwayProtection(plan)).toEqual([]);
  });

  it('emits valid, deterministic meshes grouped by material', () => {
    const plan = buildIntegratedPlacePlan();
    const first = buildRailwayMeshes(plan);
    const second = buildRailwayMeshes(buildIntegratedPlacePlan());
    expect(first.length).toBeGreaterThan(0);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    for (const mesh of first) {
      expect(builtMeshProblems(mesh)).toEqual([]);
      expect(mesh.positions.length).toBeGreaterThan(0);
    }
    const materials = new Set(first.map((mesh) => mesh.material));
    expect([...materials].sort()).toEqual(['metal', 'paintedWood', 'plaster', 'roof', 'stone', 'windowGlow']);
  });

  it('puts the deck top at deckY with a real underside and full continuous coverage', () => {
    const { railway, start, end, meshes, deckEdge } = fixture();
    expect(deckEdge.length).toBeGreaterThan(0);
    const deckTop = Math.max(...deckEdge.map((v) => v.y));
    const deckBottom = Math.min(...deckEdge.map((v) => v.y));
    expect(deckTop).toBeCloseTo(railway.deckY, 6);
    const thickness = deckTop - deckBottom;
    expect(thickness).toBeGreaterThan(0.25);
    expect(thickness).toBeLessThan(0.6);
    // Open air under the slab: its underside is well above the plate.
    expect(deckBottom).toBeGreaterThan(1.5);

    const deckTopFaces = flatTriangles(meshes, deckTop);
    expect(deckTopFaces.length).toBeGreaterThan(0);
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const x = start.x + ((end.x - start.x) * i) / steps;
      for (const offset of [-0.6, 0, 0.6]) {
        expect(covered(deckTopFaces, x, start.z + offset)).toBe(true);
      }
    }
  });

  it('emits two running rails on the deck', () => {
    const { plan, meshes } = fixture();
    const railway = plan.railway;
    // Rail bases sit just below the deck top and never reach the train body.
    const railBase = groupVertices(meshes, 'metal').filter((v) => v.y < railway.deckY + 0.05);
    expect(railBase.length).toBeGreaterThan(0);
    const zs = railBase.map((v) => v.z);
    expect(Math.min(...zs)).toBeLessThan(railway.points[0]!.z - 0.3);
    expect(Math.max(...zs)).toBeGreaterThan(railway.points[0]!.z + 0.3);
    const xs = railBase.map((v) => v.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(11);
  });

  it('supports the deck on piers at the nominal cadence that bear the slab and reach the ground', () => {
    const { plan, start, end, stone, deckEdge } = fixture();
    const deckBottom = Math.min(...deckEdge.map((v) => v.y));
    const stations = railwayPierStations(plan);
    expect(stations).toHaveLength(4);
    const expected = [3.6, 7.3, 11.0, 14.7];
    for (let i = 0; i < stations.length; i++) {
      expect(stations[i]!.x).toBeCloseTo(expected[i]!, 6);
      expect(stations[i]!.z).toBeCloseTo(start.z, 6);
      expect(stations[i]!.distance).toBeCloseTo(i * plan.railway.pierEvery, 6);
    }
    expect(stations[0]!.x).toBeCloseTo(start.x, 6);
    expect(stations[stations.length - 1]!.x).toBeCloseTo(end.x, 6);
    expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeCloseTo(11.1, 6);

    for (const station of stations) {
      const pier = stone.filter((v) => Math.abs(v.x - station.x) <= 0.25 + EPS && v.y <= deckBottom + EPS);
      expect(pier.length).toBeGreaterThan(0);
      expect(Math.min(...pier.map((v) => v.y))).toBeCloseTo(0, 6);
      expect(Math.max(...pier.map((v) => v.y))).toBeCloseTo(deckBottom, 6);
      // Cap and column are real solids, not a zero-width post.
      const bounds = aabb(pier);
      expect(bounds.maxX - bounds.minX).toBeCloseTo(0.5, 6);
      expect(bounds.maxZ - bounds.minZ).toBeGreaterThan(0.5);
    }

    // Nothing stone stands between the ground and the deck slab except a pier.
    for (const vertex of stone) {
      if (vertex.y >= deckBottom - EPS) continue;
      const supported = stations.some(
        (station) => Math.abs(vertex.x - station.x) <= 0.25 + EPS && Math.abs(vertex.z - station.z) <= 0.65 + EPS,
      );
      expect(supported).toBe(true);
    }
  });

  it('keeps all geometry inside the plan corridor and below the mast top', () => {
    const { railway, meshes, stone, deckEdge } = fixture();
    const deckBottom = Math.min(...deckEdge.map((v) => v.y));
    const half = railway.width / 2;
    const start = railway.points[0]!;
    const end = railway.points[railway.points.length - 1]!;
    const minX = Math.min(start.x, end.x) - half;
    const maxX = Math.max(start.x, end.x) + half;
    const minZ = Math.min(start.z, end.z) - half;
    const maxZ = Math.max(start.z, end.z) + half;
    for (const vertex of vertices(meshes)) {
      expect(vertex.x).toBeGreaterThanOrEqual(minX - EPS);
      expect(vertex.x).toBeLessThanOrEqual(maxX + EPS);
      expect(vertex.z).toBeGreaterThanOrEqual(minZ - EPS);
      expect(vertex.z).toBeLessThanOrEqual(maxZ + EPS);
      expect(vertex.y).toBeGreaterThanOrEqual(-EPS);
      // The catenary mast is the tallest solid; the train roof stays lower.
      expect(vertex.y).toBeLessThanOrEqual(railway.deckY + MAST_TOP_OVER_DECK + EPS);
    }
    // The deck slab band, read from its outer top/bottom edge vertices.
    const deckBand = {
      minX: Math.min(...deckEdge.map((v) => v.x)),
      maxX: Math.max(...deckEdge.map((v) => v.x)),
      minZ: start.z - half,
      maxZ: start.z + half,
    };
    // Piers stay inside the rendered deck band in plan.
    for (const vertex of stone) {
      if (vertex.y > deckBottom - EPS) continue;
      expect(vertex.x).toBeGreaterThanOrEqual(deckBand.minX - EPS);
      expect(vertex.x).toBeLessThanOrEqual(deckBand.maxX + EPS);
      expect(vertex.z).toBeGreaterThanOrEqual(deckBand.minZ - EPS);
      expect(vertex.z).toBeLessThanOrEqual(deckBand.maxZ + EPS);
    }
  });

  it('centres the train at the trainAt fraction with a separate lit-window group', () => {
    const { railway, start, end, meshes } = fixture();
    const total = Math.hypot(end.x - start.x, end.z - start.z);
    // The body shell is the lighter plaster group; the roof slab is separate.
    const body = groupVertices(meshes, 'plaster');
    expect(body.length).toBeGreaterThan(0);
    const bodyBounds = aabb(body);
    const centre = (bodyBounds.minX + bodyBounds.maxX) / 2;
    expect((centre - start.x) / total).toBeCloseTo(railway.trainAt, 4);
    expect(bodyBounds.maxX - bodyBounds.minX).toBeGreaterThan(4.5);
    expect(bodyBounds.maxX - bodyBounds.minX).toBeLessThan(total);
    // The silhouette sits on the rails, not on the ground.
    expect(bodyBounds.minY).toBeGreaterThan(railway.deckY);
    expect(bodyBounds.maxY).toBeLessThanOrEqual(MAX_HEIGHT);

    // Train glazing only; the pier-cap deck lamps are a separate windowGlow use.
    const windows = groupVertices(meshes, 'windowGlow').filter((v) => v.y > railway.deckY);
    expect(windows.length).toBeGreaterThan(0);
    const windowBounds = aabb(windows);
    expect(windowBounds.minX).toBeGreaterThan(bodyBounds.minX - EPS);
    expect(windowBounds.maxX).toBeLessThan(bodyBounds.maxX + EPS);
    expect(windowBounds.minY).toBeGreaterThan(bodyBounds.minY);
    expect(windowBounds.maxY).toBeLessThan(bodyBounds.maxY);
    // Lit windows on both long sides.
    expect(windowBounds.minZ).toBeLessThan(start.z);
    expect(windowBounds.maxZ).toBeGreaterThan(start.z);
  });

  it('splits the train into three carriages around the pinned centre', () => {
    const { railway, start, end, meshes } = fixture();
    const total = Math.hypot(end.x - start.x, end.z - start.z);
    const tx = (end.x - start.x) / total;
    const tz = (end.z - start.z) / total;
    const centreU = railway.trainAt * total;
    const along = (v: Vertex): number => (v.x - start.x) * tx + (v.z - start.z) * tz;
    const us = [...new Set(groupVertices(meshes, 'plaster').map((v) => Math.round(along(v) * 1e6) / 1e6))].sort(
      (a, b) => a - b,
    );
    // Three carriages contribute six body ends.
    expect(us).toHaveLength(6);

    // The six body ends alternate carriage length and inter-carriage gap.
    const steps: number[] = [];
    for (let i = 1; i < us.length; i++) steps.push(us[i]! - us[i - 1]!);
    expect(steps).toHaveLength(5);
    for (const index of [1, 3]) expect(steps[index]!).toBeCloseTo(0.22, 6);
    for (const index of [0, 2, 4]) expect(steps[index]!).toBeGreaterThan(2.5);

    // The three carriages are symmetric about the pinned centre and keep the
    // pinned 9 m overall length.
    expect((Math.min(...us) + Math.max(...us)) / 2).toBeCloseTo(centreU, 6);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(9, 6);
  });

  it('emits lit window triangles on both long sides', () => {
    const { railway, meshes } = fixture();
    const windowMesh = meshes.find((mesh) => mesh.material === 'windowGlow');
    expect(windowMesh).toBeDefined();
    if (!windowMesh) return;
    let plusZ = 0;
    let minusZ = 0;
    for (let i = 0; i < windowMesh.indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => windowMesh.indices[i + k]! * 3);
      // Train glazing only; skip the pier-cap deck lamps below the deck.
      if (corners.some((base) => windowMesh.positions[base + 1]! <= railway.deckY)) continue;
      const nz = triangleNormalZ(windowMesh, i);
      if (nz > EPS) plusZ++;
      if (nz < -EPS) minusZ++;
    }
    // Outward-facing quads exist for the +z and the -z long side.
    expect(plusZ).toBeGreaterThan(0);
    expect(minusZ).toBeGreaterThan(0);
  });

  it('groups body, roof, windows, girder and panels into distinct materials', () => {
    const { meshes } = fixture();
    for (const key of ['plaster', 'roof', 'windowGlow', 'paintedWood', 'metal', 'stone'] as const) {
      expect(groupVertices(meshes, key).length).toBeGreaterThan(0);
    }
    const body = aabb(groupVertices(meshes, 'plaster'));
    const roof = aabb(groupVertices(meshes, 'roof'));
    // The roof slab rests on the body and stays under the height cap.
    expect(roof.minY).toBeCloseTo(body.maxY, 6);
    expect(roof.maxY).toBeLessThanOrEqual(MAX_HEIGHT);
    const windows = aabb(groupVertices(meshes, 'windowGlow').filter((v) => v.y > body.minY));
    expect(windows.minY).toBeGreaterThan(body.minY);
    expect(windows.maxY).toBeLessThan(body.maxY);
  });

  it('reads a darker girder band under the deck top and weighted rails on top', () => {
    const { railway, start, meshes, deckEdge } = fixture();
    const deckY = railway.deckY;
    const edgeZ = start.z + railway.width / 2;
    const girder = groupVertices(meshes, 'paintedWood').filter((v) => Math.abs(v.z - edgeZ) < EPS);
    expect(girder.length).toBeGreaterThan(0);
    const girderTop = Math.max(...girder.map((v) => v.y));
    const girderBottom = Math.min(...girder.map((v) => v.y));
    expect(girderTop).toBeLessThan(deckY - EPS);
    expect(girderBottom).toBeGreaterThan(deckY - 0.38 - EPS);
    // The girder hangs directly under the stone plate: it is the deck underside.
    expect(girderBottom).toBeCloseTo(Math.min(...deckEdge.map((v) => v.y)), 6);
    const stoneEdge = groupVertices(meshes, 'stone').filter((v) => Math.abs(v.z - edgeZ) < EPS);
    expect(Math.max(...stoneEdge.map((v) => v.y))).toBeCloseTo(deckY, 6);
    expect(girderTop).toBeCloseTo(Math.min(...stoneEdge.map((v) => v.y)), 6);

    // Each rail has a wider sole plate below a narrower running head.
    const metal = groupVertices(meshes, 'metal');
    const railBand = metal.filter((v) => v.y > deckY - 0.02 && v.y < deckY + 0.11);
    for (const side of [-1, 1] as const) {
      // Straight rail along +x, so the lateral axis is +z.
      const centreZ = start.z + side * 0.36;
      const base = railBand.filter((v) => v.y <= deckY + 0.02 && Math.abs(v.z - centreZ) < 0.12);
      const head = railBand.filter((v) => v.y >= deckY + 0.07 && Math.abs(v.z - centreZ) < 0.12);
      expect(base.length).toBeGreaterThan(0);
      expect(head.length).toBeGreaterThan(0);
      const baseHalf = Math.max(...base.map((v) => Math.abs(v.z - centreZ)));
      const headHalf = Math.max(...head.map((v) => Math.abs(v.z - centreZ)));
      expect(baseHalf).toBeGreaterThan(headHalf + 0.02);
    }
  });

  it('extends the deck into grounded abutments when a plan requests approaches', () => {
    const plan = buildIntegratedPlacePlan();
    const requested = { west: 5, east: 6 } as const;
    (plan.railway as RailwayPlanWithApproaches).approaches = { ...requested };
    const start = plan.railway.points[0]!;
    const end = plan.railway.points[plan.railway.points.length - 1]!;
    const meshes = buildRailwayMeshes(plan);
    const all = vertices(meshes);

    // The rendered deck reaches past both pinned ends by the requested run.
    const minX = Math.min(...all.map((v) => v.x));
    const maxX = Math.max(...all.map((v) => v.x));
    expect(minX).toBeLessThanOrEqual(start.x - requested.west + EPS);
    expect(maxX).toBeGreaterThanOrEqual(end.x + requested.east - EPS);

    // The riding plate stays continuous across the whole rendered run, not
    // only between the pinned nodes.
    const deckTopFaces = flatTriangles(meshes, plan.railway.deckY);
    for (const x of [start.x - requested.west + 0.3, start.x - 1, end.x + 1, end.x + requested.east - 0.3]) {
      expect(covered(deckTopFaces, x, start.z)).toBe(true);
    }

    // Each continuation ends in a stone abutment that stands on the ground and
    // rises above the deck top, so the raw deck cross-section is not exposed.
    const stone = groupVertices(meshes, 'stone');
    for (const [endX, outward] of [
      [minX, 1],
      [maxX, -1],
    ] as const) {
      const near = stone.filter((v) => (v.x - endX) * outward >= -EPS && (v.x - endX) * outward <= 1.3);
      expect(near.length).toBeGreaterThan(0);
      expect(Math.min(...near.map((v) => v.y))).toBeCloseTo(0, 6);
      expect(Math.max(...near.map((v) => v.y))).toBeGreaterThan(plan.railway.deckY);
    }

    // Continuation piers stay on the same cadence grid as the pinned stations,
    // and each one is a real ground-standing solid in the protection set.
    const stations = railwayApproachPierStations(plan);
    expect(stations.length).toBeGreaterThan(0);
    const total = Math.hypot(end.x - start.x, end.z - start.z);
    const tx = (end.x - start.x) / total;
    const tz = (end.z - start.z) / total;
    const volumes = railwayProtection(plan);
    for (const station of stations) {
      const along = (station.x - start.x) * tx + (station.z - start.z) * tz;
      const steps = along / plan.railway.pierEvery;
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
      const volume = volumes.find((item) => item.id === `railway-pier-${station.side}-${station.step}`);
      expect(volume).toBeDefined();
      if (!volume) continue;
      expect(volume.min.y).toBeCloseTo(0, 6);
      expect(volume.max.y).toBeCloseTo(plan.railway.deckY - 0.38, 6);
    }

    // Every emitted vertex is inside some protection volume after the
    // continuation and terminations are added.
    for (const vertex of all) {
      expect(volumes.some((volume) => inside(volume, vertex))).toBe(true);
    }
  });

  it('gives the locomotive a cab silhouette distinct from the passenger car', () => {
    const { plan, meshes } = fixture();
    const deckY = plan.railway.deckY;
    const body = aabb(groupVertices(meshes, 'plaster'));
    const roof = aabb(groupVertices(meshes, 'roof'));

    // A metal nose protrudes beyond the plaster body on the leading (west) end
    // only; the trailing carriage keeps a flat end. The y band isolates the nose
    // from the overhead catenary and contact wire.
    const upperMetal = groupVertices(meshes, 'metal').filter((v) => v.y > deckY + 0.45 && v.y < deckY + 0.9);
    expect(upperMetal.length).toBeGreaterThan(0);
    expect(Math.min(...upperMetal.map((v) => v.x))).toBeLessThan(body.minX - 0.1);
    expect(Math.max(...upperMetal.map((v) => v.x))).toBeLessThanOrEqual(body.maxX + EPS);

    // The cab windscreen is taller than the passenger end window, so the two
    // ends do not read as the same stamped box. Train glazing only, not the
    // pier-cap deck lamps.
    const windows = groupVertices(meshes, 'windowGlow').filter((v) => v.y > deckY);
    const leading = windows.filter((v) => v.x <= body.minX + EPS);
    const trailing = windows.filter((v) => v.x >= body.maxX - EPS);
    expect(leading.length).toBeGreaterThan(0);
    expect(trailing.length).toBeGreaterThan(0);
    expect(Math.max(...leading.map((v) => v.y))).toBeGreaterThan(Math.max(...trailing.map((v) => v.y)) + 0.1);

    // The cab roof overhangs the body, and the whole roof still sits exactly on
    // the body top under the pinned stack height.
    expect(roof.minX).toBeLessThan(body.minX);
    expect(roof.minY).toBeCloseTo(body.maxY, 6);
  });

  // Feature: place-visual, Property 9: Rail clearance encloses emitted solids
  it('Property 9: every emitted rail vertex is protected and the underpass stays open', () => {
    const startX = fc.double({ min: 3.2, max: 3.6, noNaN: true });
    const endX = fc.double({ min: 14.7, max: 15.1, noNaN: true });
    const lateralZ = fc.double({ min: -24.8, max: -24.4, noNaN: true });
    /** Raised deck candidates across the pinned and integrated-height range. */
    const deckY = fc.oneof(
      fc.double({ min: 3.8, max: 4.4, noNaN: true }),
      // Explicit integrated north-deck samples rather than relying on doubles.
      fc.constant(7.2),
      fc.constant(9.8),
    );
    const width = fc.double({ min: 1.9, max: 2.4, noNaN: true });
    /** Continuation is valid at zero as well as at a requested rendered run. */
    const approach = fc.oneof(
      fc.constant(0),
      fc.double({ min: 0.01, max: 13, noNaN: true }),
      // Explicit integrated continuation samples.
      fc.constant(9.8),
      fc.constant(13),
    );
    /** Keeps the whole 9 m train and the locomotive nose on the supported path. */
    const trainAt = fc.double({ min: 0.44, max: 0.56, noNaN: true });

    const assertCandidate = (
      sx: number,
      ex: number,
      z: number,
      dy: number,
      w: number,
      west: number,
      east: number,
      train: number,
    ): void => {
      const plan = buildIntegratedPlacePlan();
      plan.railway.points = [
        { x: sx, z },
        { x: ex, z },
      ];
      plan.railway.width = w;
      plan.railway.deckY = dy;
      plan.railway.trainAt = train;
      (plan.railway as RailwayPlanWithApproaches).approaches = { west, east };

      const total = ex - sx;
      // Half the 9 m train plus the locomotive nose overhang.
      const trainReach = 4.5 + 0.31;
      // The candidate is a supported, straight north rail with a train that
      // stays on the path instead of overhanging an unprotected end.
      expect(train * total - trainReach).toBeGreaterThan(0);
      expect((1 - train) * total - trainReach).toBeGreaterThan(0);

      const meshes = buildRailwayMeshes(plan);
      const volumes = railwayProtection(plan);

      // Real emitted solids, not an empty success.
      expect(meshes.length).toBeGreaterThan(0);
      expect(volumes.length).toBeGreaterThan(0);
      let triangles = 0;
      for (const mesh of meshes) {
        expect(builtMeshProblems(mesh)).toEqual([]);
        expect(mesh.indices.length).toBeGreaterThan(0);
        triangles += mesh.indices.length / 3;
      }
      expect(triangles).toBeGreaterThan(0);
      for (const key of ['stone', 'paintedWood', 'metal', 'plaster', 'roof', 'windowGlow'] as const) {
        const group = meshes.filter((mesh) => mesh.material === key);
        expect(group.length).toBeGreaterThan(0);
        expect(group.reduce((count, mesh) => count + mesh.indices.length / 3, 0)).toBeGreaterThan(0);
      }

      const emitted = vertices(meshes);
      expect(emitted.length).toBeGreaterThan(0);
      // Scene world coordinates: the railway entity is added to the
      // untranslated production root, and the same protection volumes are
      // concatenated for clearance. No extra PLATE lift is applied.
      for (const vertex of emitted) {
        expect(volumes.some((volume) => inside(volume, sceneVertex(vertex)))).toBe(true);
      }

      // The riding surface is continuous along the actual straight path and
      // through any requested continuation, so the supported length is real.
      const deckTop = flatTriangles(meshes, dy);
      expect(deckTop.length).toBeGreaterThan(0);
      const inset = Math.min(0.2, w / 2);
      for (let index = 0; index <= 6; index++) {
        const x = sx + (total * index) / 6;
        for (const across of [-w / 2 + inset, 0, w / 2 - inset]) {
          expect(covered(deckTop, x, z + across)).toBe(true);
        }
      }
      if (west > 0) {
        expect(covered(deckTop, sx - west + Math.min(0.2, west / 2), z)).toBe(true);
      }
      if (east > 0) {
        expect(covered(deckTop, ex + east - Math.min(0.2, east / 2), z)).toBe(true);
      }

      // The train silhouette is centred on the requested path fraction.
      const body = aabb(groupVertices(meshes, 'plaster'));
      expect(body.maxX - body.minX).toBeGreaterThan(4.5);
      expect((body.minX + body.maxX) / 2 - sx).toBeCloseTo(train * total, 4);

      // The raised deck volume actually spans the pedestrian approach, but
      // its floor is the deck underside, so the underpass stays walkable.
      const deckVolume = volumes.find((volume) => volume.id === 'railway-deck');
      expect(deckVolume).toBeDefined();
      if (!deckVolume) return;
      expect(deckVolume.min.y).toBeCloseTo(dy - DECK_THICKNESS, 6);
      expect(deckVolume.min.y).toBeGreaterThan(UNDER_PASS_HEAD);

      const underpassX0 = Math.max(APPROACH.x0 + 0.1, sx);
      const underpassX1 = Math.min(APPROACH.x1 - 0.1, ex);
      expect(underpassX1).toBeGreaterThan(underpassX0);
      const underpassZ0 = z - w / 2 + 0.05;
      const underpassZ1 = z + w / 2 - 0.05;
      expect(underpassZ1).toBeGreaterThan(underpassZ0);
      const midX = (underpassX0 + underpassX1) / 2;
      // The volume is present above the walkway...
      expect(inside(deckVolume, { x: midX, y: deckVolume.min.y + 0.05, z })).toBe(true);
      // ...and absent from ground to head height across the actual underpass.
      for (const x of [underpassX0, midX, underpassX1]) {
        for (const underZ of [underpassZ0, z, underpassZ1]) {
          for (const y of [0, UNDER_PASS_HEAD / 2, UNDER_PASS_HEAD]) {
            expect(volumes.some((volume) => inside(volume, { x, y, z: underZ }))).toBe(false);
          }
        }
      }
      // No registered solid over the approach is a ground-to-roof block.
      for (const volume of volumes) {
        if (!overlapsPlan(volume, APPROACH)) continue;
        expect(volume.min.y).toBeGreaterThanOrEqual(deckVolume.min.y - EPS);
      }
    };

    // Explicit integrated samples alongside the generator: both raised deck
    // heights and both long continuation lengths are always exercised.
    for (const [dy, west, east] of [
      [7.2, 9.8, 13],
      [7.2, 13, 9.8],
      [9.8, 9.8, 13],
      [9.8, 13, 9.8],
    ] as const) {
      assertCandidate(3.6, 14.7, -24.6, dy, 1.9, west, east, 0.56);
    }

    fc.assert(fc.property(startX, endX, lateralZ, deckY, width, approach, approach, trainAt, assertCandidate), {
      numRuns: 150,
    });
  });
});

describe('railwayProtection', () => {
  it('encloses the rendered deck/train and each pier without filling the approach gap', () => {
    const { plan, meshes, stone, deckEdge } = fixture();
    const deckBottom = Math.min(...deckEdge.map((v) => v.y));
    const stations = railwayPierStations(plan);
    const volumes = railwayProtection(plan);
    expect(volumes).toHaveLength(stations.length + 1);

    const deckVolume = volumes.find((volume) => volume.id === 'railway-deck');
    expect(deckVolume).toBeDefined();
    if (!deckVolume) return;
    expect(deckVolume.min.y).toBeCloseTo(deckBottom, 6);

    // Every raised vertex (slab, rails, parapet, train, windows) is enclosed.
    for (const vertex of vertices(meshes)) {
      if (vertex.y >= deckBottom - EPS) expect(inside(deckVolume, vertex)).toBe(true);
    }

    // One ground-standing volume per pier that encloses the actual pier vertices.
    for (const station of stations) {
      const volume = volumes.find((item) => item.id === `railway-pier-${station.index}`);
      expect(volume).toBeDefined();
      if (!volume) continue;
      expect(volume.min.y).toBeCloseTo(0, 6);
      expect(volume.max.y).toBeCloseTo(deckBottom, 6);
      const pier = stone.filter((v) => Math.abs(v.x - station.x) <= 0.25 + EPS && v.y <= deckBottom + EPS);
      expect(pier.length).toBeGreaterThan(0);
      for (const vertex of pier) expect(inside(volume, vertex)).toBe(true);
    }

    // The raised volume crosses the approach strip in plan, but never from the
    // ground: the deck underside is its floor, so the pedestrian gap stays open.
    expect(overlapsPlan(deckVolume, APPROACH)).toBe(true);
    for (const volume of volumes) {
      if (!overlapsPlan(volume, APPROACH)) continue;
      expect(volume.min.y).toBeGreaterThanOrEqual(deckBottom - EPS);
    }
  });

  it('keeps every emitted pier clear of the tower approach strip', () => {
    const { plan, stone, deckEdge } = fixture();
    const deckBottom = Math.min(...deckEdge.map((v) => v.y));
    const stations = railwayPierStations(plan);
    for (const station of stations) {
      const pier = stone.filter((v) => Math.abs(v.x - station.x) <= 0.25 + EPS && v.y <= deckBottom + EPS);
      const bounds = aabb(pier);
      const overlaps =
        bounds.maxX > APPROACH.x0 &&
        bounds.minX < APPROACH.x1 &&
        bounds.maxZ > APPROACH.z0 &&
        bounds.minZ < APPROACH.z1;
      expect(overlaps).toBe(false);

      // The nearest cadence stations leave the pinned 0.3 m or more clearance.
      if (bounds.maxX <= APPROACH.x0) expect(APPROACH.x0 - bounds.maxX).toBeGreaterThanOrEqual(0.3 - EPS);
      if (bounds.minX >= APPROACH.x1) expect(bounds.minX - APPROACH.x1).toBeGreaterThanOrEqual(0.3 - EPS);
    }
  });
});
