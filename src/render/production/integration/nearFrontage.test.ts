/**
 * Focused tests for the near south/east context frontage.
 *
 * These prove the properties the composer relies on without rendering: the body
 * is deterministic, grouped and inside its footprint; openings are real holes
 * with recessed glazing and reveal depth rather than a decorated solid wall;
 * parcel rhythm varies; and both outer-row orientations behave the same.
 */
import { describe, expect, it } from 'vitest';
import { MeshBuilder, bakeMeshes } from '../buildings/kit';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh, MaterialKey } from '../contract';
import { emitNearContextFrontage } from './nearFrontage';
import type { NearContextFrontageSpec } from './nearFrontage';

const SOUTH: NearContextFrontageSpec = {
  x0: -6,
  x1: 4,
  z0: 16.4,
  z1: 20,
  side: 'south',
  eave: 8.2,
  body: 'plaster',
  seed: 42,
};

const EAST: NearContextFrontageSpec = {
  x0: 36,
  x1: 42,
  z0: -10,
  z1: 2,
  side: 'east',
  eave: 9,
  body: 'plaster',
  seed: 7,
};

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Tri {
  material: MaterialKey;
  a: Vec3;
  b: Vec3;
  c: Vec3;
  normal: Vec3;
}

function emit(spec: NearContextFrontageSpec): { meshes: BuiltMesh[]; triangles: number } {
  const builder = new MeshBuilder();
  emitNearContextFrontage(builder, spec);
  const meshes = bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
  return { meshes, triangles: meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0) };
}

function triangles(meshes: readonly BuiltMesh[]): Tri[] {
  const out: Tri[] = [];
  for (const mesh of meshes) {
    const normals = mesh.normals!;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ia = mesh.indices[i]!;
      const ib = mesh.indices[i + 1]!;
      const ic = mesh.indices[i + 2]!;
      const a = {
        x: mesh.positions[ia * 3]!,
        y: mesh.positions[ia * 3 + 1]!,
        z: mesh.positions[ia * 3 + 2]!,
      };
      const b = {
        x: mesh.positions[ib * 3]!,
        y: mesh.positions[ib * 3 + 1]!,
        z: mesh.positions[ib * 3 + 2]!,
      };
      const c = {
        x: mesh.positions[ic * 3]!,
        y: mesh.positions[ic * 3 + 1]!,
        z: mesh.positions[ic * 3 + 2]!,
      };
      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vy = c.y - a.y;
      const vz = c.z - a.z;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz) || 1;
      out.push({
        material: mesh.material,
        a,
        b,
        c,
        normal: { x: nx / length, y: ny / length, z: nz / length },
      });
      // Stored normals are flat per face; keep them referenced so a broken
      // normal buffer cannot hide behind the geometric recompute above.
      if (!Number.isFinite(normals[ia * 3])) throw new Error('non-finite normal');
    }
  }
  return out;
}

function frameOf(spec: NearContextFrontageSpec) {
  const along = spec.side === 'south' ? 'x' : 'z';
  const into = spec.side === 'south' ? 'z' : 'x';
  const originAlong = spec.side === 'south' ? spec.x0 : spec.z0;
  const originInto = spec.side === 'south' ? spec.z0 : spec.x0;
  return {
    length: spec.side === 'south' ? spec.x1 - spec.x0 : spec.z1 - spec.z0,
    depth: spec.side === 'south' ? spec.z1 - spec.z0 : spec.x1 - spec.x0,
    u: (p: Vec3) => (along === 'x' ? p.x : p.z) - originAlong,
    d: (p: Vec3) => (into === 'z' ? p.z : p.x) - originInto,
    outward: (): Vec3 => (spec.side === 'south' ? { x: 0, y: 0, z: -1 } : { x: -1, y: 0, z: 0 }),
  };
}

function inTriangle2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(det) < 1e-9) return false;
  const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
  const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
  const l3 = 1 - l1 - l2;
  return l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6;
}

/** Unique glass quads (each quad is two triangles sharing a plane). */
function glassQuads(spec: NearContextFrontageSpec, tris: readonly Tri[]) {
  const frame = frameOf(spec);
  const seen = new Set<string>();
  const quads: { u: number; y: number; d: number; normal: Vec3 }[] = [];
  for (const tri of tris) {
    if (tri.material !== 'glass') continue;
    const u = (frame.u(tri.a) + frame.u(tri.b) + frame.u(tri.c)) / 3;
    const y = (tri.a.y + tri.b.y + tri.c.y) / 3;
    const d = (frame.d(tri.a) + frame.d(tri.b) + frame.d(tri.c)) / 3;
    const key = `${u.toFixed(3)}:${y.toFixed(3)}:${d.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    quads.push({ u, y, d, normal: tri.normal });
  }
  return quads;
}

describe('emitNearContextFrontage', () => {
  it('is deterministic, grouped, valid and within a bounded triangle budget', () => {
    const first = emit(SOUTH);
    const second = emit(SOUTH);
    expect(second.meshes).toEqual(first.meshes);

    expect(first.meshes.length).toBeGreaterThan(2);
    expect(new Set(first.meshes.map((mesh) => mesh.material)).size).toBe(first.meshes.length);
    for (const mesh of first.meshes) {
      expect(builtMeshProblems(mesh)).toEqual([]);
    }
    expect(first.triangles).toBeGreaterThan(250);
    expect(first.triangles).toBeLessThan(2200);
    expect(first.meshes.some((mesh) => mesh.material === 'roof')).toBe(false);
  });

  it('reuses the caller draw groups when asked, without adding timber or interior', () => {
    const reused = emit({ ...SOUTH, reuseContextGroups: true });
    const materials = new Set(reused.meshes.map((mesh) => mesh.material));
    expect(materials.has('timber')).toBe(false);
    expect(materials.has('interior')).toBe(false);
    expect(materials.has('paintedWood')).toBe(true);
    // the same geometry, only the group assignment changes
    expect(reused.triangles).toBe(emit(SOUTH).triangles);
  });

  it('keeps every vertex inside the footprint and below the eave in both orientations', () => {
    const specs: NearContextFrontageSpec[] = [
      SOUTH,
      EAST,
      { ...SOUTH, eave: 5.8, seed: 1 },
      { ...SOUTH, eave: 9.6, seed: 2 },
      { ...EAST, z0: 0, z1: 1.4, eave: 4.4, seed: 3 },
      { ...SOUTH, x1: 0, z0: 0, z1: 0.7, eave: 5.8, seed: 5 },
      { ...SOUTH, x0: 0, x1: 1.1, z0: 0, z1: 0.7, eave: 3.2, seed: 4 },
    ];
    for (const spec of specs) {
      const { meshes } = emit(spec);
      for (const mesh of meshes) {
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const x = mesh.positions[i]!;
          const y = mesh.positions[i + 1]!;
          const z = mesh.positions[i + 2]!;
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(spec.x0 - 1e-6);
          expect(x).toBeLessThanOrEqual(spec.x1 + 1e-6);
          expect(z).toBeGreaterThanOrEqual(spec.z0 - 1e-6);
          expect(z).toBeLessThanOrEqual(spec.z1 + 1e-6);
          expect(y).toBeGreaterThanOrEqual(-1e-6);
          expect(y).toBeLessThanOrEqual(spec.eave + 1e-6);
        }
      }
    }
  });

  it('cuts real facade holes with recessed glazing and no opaque body behind them', () => {
    for (const spec of [SOUTH, EAST]) {
      const frame = frameOf(spec);
      const tris = triangles(emit(spec).meshes);
      const quads = glassQuads(spec, tris);
      expect(quads.length).toBeGreaterThanOrEqual(6);
      for (const quad of quads) {
        const depth = quad.d;
        expect(depth).toBeGreaterThanOrEqual(0.25);
        // The street-facing face is never a solid panel at a glazed opening.
        const solidBehind = tris.some((tri) => {
          if (tri.material !== spec.body) return false;
          const maxDepth = Math.max(frame.d(tri.a), frame.d(tri.b), frame.d(tri.c));
          if (maxDepth > 0.06) return false;
          return inTriangle2D(
            quad.u,
            quad.y,
            frame.u(tri.a),
            tri.a.y,
            frame.u(tri.b),
            tri.b.y,
            frame.u(tri.c),
            tri.c.y,
          );
        });
        expect(solidBehind).toBe(false);
      }

      // Reveal returns are perpendicular to the facade and span real depth.
      const outward = frame.outward();
      const reveals = tris.filter((tri) => {
        if (tri.material !== 'paintedWood' && tri.material !== 'stone') return false;
        const facing = Math.abs(
          tri.normal.x * outward.x + tri.normal.y * outward.y + tri.normal.z * outward.z,
        );
        if (facing > 0.15) return false;
        const depths = [frame.d(tri.a), frame.d(tri.b), frame.d(tri.c)];
        return Math.max(...depths) - Math.min(...depths) >= 0.1;
      });
      expect(reveals.length).toBeGreaterThanOrEqual(8);

      // No body-mass face sits behind an opening between the facade and the back.
      for (const quad of quads) {
        const hidden = tris.some((tri) => {
          if (tri.material !== spec.body) return false;
          const depths = [frame.d(tri.a), frame.d(tri.b), frame.d(tri.c)];
          const avg = (depths[0]! + depths[1]! + depths[2]!) / 3;
          if (avg < 0.25 || avg > frame.depth - 0.5) return false;
          return inTriangle2D(
            quad.u,
            quad.y,
            frame.u(tri.a),
            tri.a.y,
            frame.u(tri.b),
            tri.b.y,
            frame.u(tri.c),
            tri.c.y,
          );
        });
        expect(hidden).toBe(false);
      }
    }
  });

  it('leaves a believable parcel rhythm with shopfronts, doors and varied upper windows', () => {
    const tris = triangles(emit(SOUTH).meshes);
    const quads = glassQuads(SOUTH, tris);
    const ground = quads.filter((quad) => quad.y < 3.4);
    const upper = quads.filter((quad) => quad.y > 3.9);
    expect(ground.length).toBeGreaterThanOrEqual(2);
    expect(upper.length).toBeGreaterThanOrEqual(3);
    expect(tris.some((tri) => tri.material === 'timber')).toBe(true);

    // Upper panes are not one repeated module: parcel widths jitter.
    const glassWidths = new Set<string>();
    for (const mesh of emit(SOUTH).meshes) {
      if (mesh.material !== 'glass') continue;
      for (let i = 0; i < mesh.positions.length; i += 9) {
        const xs = [mesh.positions[i]!, mesh.positions[i + 3]!, mesh.positions[i + 6]!];
        const width = Math.max(...xs) - Math.min(...xs);
        if (width > 0.3) glassWidths.add(width.toFixed(2));
      }
    }
    expect(glassWidths.size).toBeGreaterThanOrEqual(2);

    const other = emit({ ...SOUTH, seed: 99 });
    expect(other.meshes).not.toEqual(emit(SOUTH).meshes);
  });

  it('turns the corner at both ends instead of emitting a paper facade', () => {
    for (const spec of [SOUTH, EAST]) {
      const frame = frameOf(spec);
      const tris = triangles(emit(spec).meshes);
      for (const end of [0, frame.length]) {
        const returnTriangles = tris.filter((tri) => {
          const depths = [frame.d(tri.a), frame.d(tri.b), frame.d(tri.c)];
          const depth = (depths[0]! + depths[1]! + depths[2]!) / 3;
          const span = Math.max(...depths) - Math.min(...depths);
          const u = (frame.u(tri.a) + frame.u(tri.b) + frame.u(tri.c)) / 3;
          const normal = spec.side === 'south' ? Math.abs(tri.normal.x) : Math.abs(tri.normal.z);
          return depth > frame.depth * 0.5 && span > frame.depth * 0.4 && normal > 0.9 && Math.abs(u - end) < 0.5;
        });
        expect(returnTriangles.length).toBeGreaterThan(0);
      }
      // The facade is not just one mirrored box: both ends carry depth.
      const maxDepth = Math.max(
        ...tris.map((tri) => Math.max(frame.d(tri.a), frame.d(tri.b), frame.d(tri.c))),
      );
      expect(maxDepth).toBeGreaterThan(frame.depth * 0.5);
    }
  });

  it('emits nothing for malformed or wrongly sized specs', () => {
    const malformed: NearContextFrontageSpec[] = [
      { ...SOUTH, x1: SOUTH.x0 },
      { ...SOUTH, z1: SOUTH.z0 },
      { ...SOUTH, eave: 0.5 },
      { ...SOUTH, x0: Number.NaN },
      { ...SOUTH, side: 'north' as unknown as 'south' },
    ];
    for (const spec of malformed) {
      expect(emit(spec).meshes).toEqual([]);
    }
  });
});
