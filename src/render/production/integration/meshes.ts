/**
 * Custom-mesh seam for the production architecture.
 *
 * Boxes cannot express C2's chamfers, sloped roof quads, cloth curvature or
 * cylinders, so `BuiltBuilding.meshes` carries world-space triangles keyed by
 * C2 material family. This module groups those triangles by material, fills
 * missing normals/uvs deterministically, and emits one mesh instance per group.
 */
import { Entity, Mesh, MeshInstance } from 'playcanvas';
import type { GraphicsDevice, StandardMaterial } from 'playcanvas';
import type { BuiltMesh, MaterialKey } from '../contract';
import { builtMeshProblems } from '../contract';

export interface BuiltMeshesResult {
  entity: Entity;
  drawCalls: number;
  triangles: number;
}

interface Group {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

/** Flat per-triangle normals for a mesh without normals. */
function flatNormals(positions: readonly number[], indices: readonly number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;
    const ax = positions[a * 3] ?? 0;
    const ay = positions[a * 3 + 1] ?? 0;
    const az = positions[a * 3 + 2] ?? 0;
    const bx = positions[b * 3] ?? 0;
    const by = positions[b * 3 + 1] ?? 0;
    const bz = positions[b * 3 + 2] ?? 0;
    const cx = positions[c * 3] ?? 0;
    const cy = positions[c * 3 + 1] ?? 0;
    const cz = positions[c * 3 + 2] ?? 0;
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    for (const vertex of [a, b, c]) {
      normals[vertex * 3] = nx;
      normals[vertex * 3 + 1] = ny;
      normals[vertex * 3 + 2] = nz;
    }
  }
  return normals;
}

/**
 * Merge custom meshes into one entity with one mesh instance per material.
 * Invalid meshes are reported and skipped; one bad part cannot hide the rest of
 * the building.
 */
export function meshesToEntity(
  device: GraphicsDevice,
  meshes: readonly BuiltMesh[],
  surface: (key: MaterialKey) => StandardMaterial,
  name: string,
): BuiltMeshesResult {
  const groups = new Map<MaterialKey, Group>();
  const reported = new Set<string>();
  const order: MaterialKey[] = [];

  for (const mesh of meshes) {
    const problems = builtMeshProblems(mesh);
    if (problems.length > 0) {
      const key = `${name}:${mesh.material}`;
      if (!reported.has(key)) {
        reported.add(key);
        console.error(`city2: ${name} ${mesh.material} mesh skipped: ${problems.join('; ')}`);
      }
      continue;
    }
    let group = groups.get(mesh.material);
    if (group === undefined) {
      group = { positions: [], normals: [], uvs: [], indices: [] };
      groups.set(mesh.material, group);
      order.push(mesh.material);
    }
    const vertexOffset = group.positions.length / 3;
    group.positions.push(...mesh.positions);
    const normals = mesh.normals ?? flatNormals(mesh.positions, mesh.indices);
    group.normals.push(...normals);
    const vertexCount = mesh.positions.length / 3;
    if (mesh.uvs) group.uvs.push(...mesh.uvs);
    else for (let i = 0; i < vertexCount * 2; i++) group.uvs.push(0);
    for (const index of mesh.indices) group.indices.push(index + vertexOffset);
  }

  const instances: MeshInstance[] = [];
  let triangles = 0;
  for (const key of order) {
    const group = groups.get(key);
    if (group === undefined || group.indices.length === 0) continue;
    const mesh = new Mesh(device);
    mesh.setPositions(group.positions);
    mesh.setNormals(group.normals);
    mesh.setUvs(0, group.uvs);
    mesh.setIndices(group.indices);
    mesh.update();
    instances.push(new MeshInstance(mesh, surface(key)));
    triangles += group.indices.length / 3;
  }

  const entity = new Entity(name);
  if (instances.length > 0) {
    entity.addComponent('render', { meshInstances: instances });
  }
  return { entity, drawCalls: instances.length, triangles };
}
