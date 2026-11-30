import { Entity, Mesh, MeshInstance } from 'playcanvas';
import type { GraphicsDevice, Material } from 'playcanvas';
import type { Box, MaterialId } from '../core/kit';

/** Looks up the material for a Material_Id. */
export type MaterialLookup = (id: MaterialId) => Material;

/** UV units per world unit, so textures keep one texel density on every box. */
const UV_PER_UNIT = 1;

// Each face: outward normal and the two in-plane axes used for corners and UVs.
// Axes: 0 = x, 1 = y, 2 = z. Corners are listed counter-clockwise seen from outside.
const FACES: { normal: [number, number, number]; u: number; v: number; sign: number; axis: number }[] = [
  { normal: [1, 0, 0], axis: 0, sign: 1, u: 2, v: 1 },
  { normal: [-1, 0, 0], axis: 0, sign: -1, u: 2, v: 1 },
  { normal: [0, 1, 0], axis: 1, sign: 1, u: 0, v: 2 },
  { normal: [0, -1, 0], axis: 1, sign: -1, u: 0, v: 2 },
  { normal: [0, 0, 1], axis: 2, sign: 1, u: 0, v: 1 },
  { normal: [0, 0, -1], axis: 2, sign: -1, u: 0, v: 1 },
];

interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function pushBox(buffers: Buffers, b: Box): void {
  const center = [b.x, b.y, b.z];
  const half = [b.w / 2, b.h / 2, b.d / 2];
  for (const face of FACES) {
    const base = buffers.positions.length / 3;
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [cu, cv] of corners) {
      const p = [0, 0, 0];
      p[face.axis] = center[face.axis]! + face.sign * half[face.axis]!;
      p[face.u] = center[face.u]! + cu * half[face.u]!;
      p[face.v] = center[face.v]! + cv * half[face.v]!;
      buffers.positions.push(p[0]!, p[1]!, p[2]!);
      buffers.normals.push(...face.normal);
      buffers.uvs.push(p[face.u]! * UV_PER_UNIT, p[face.v]! * UV_PER_UNIT);
    }
    // Winding depends on whether (u, v, normal) is right-handed for this face.
    const cross = (face.u + 1) % 3 === face.v ? 1 : -1;
    if (cross * face.sign > 0) {
      buffers.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      buffers.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
}

/**
 * Merges boxes into one mesh per Material_Id and returns one entity holding
 * all of them, so a building costs one draw call per material it uses.
 */
export function boxesToEntity(
  device: GraphicsDevice,
  boxes: readonly Box[],
  materials: MaterialLookup,
  name = 'building',
): Entity {
  const groups = new Map<MaterialId, Buffers>();
  for (const b of boxes) {
    let buffers = groups.get(b.material);
    if (buffers === undefined) {
      buffers = { positions: [], normals: [], uvs: [], indices: [] };
      groups.set(b.material, buffers);
    }
    pushBox(buffers, b);
  }

  const meshInstances: MeshInstance[] = [];
  for (const [id, buffers] of groups) {
    const mesh = new Mesh(device);
    mesh.setPositions(buffers.positions);
    mesh.setNormals(buffers.normals);
    mesh.setUvs(0, buffers.uvs);
    mesh.setIndices(buffers.indices);
    mesh.update();
    meshInstances.push(new MeshInstance(mesh, materials(id)));
  }

  const entity = new Entity(name);
  entity.addComponent('render', { meshInstances });
  return entity;
}
