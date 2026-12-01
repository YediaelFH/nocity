import { BoundingBox, Entity, Mesh, MeshInstance, Vec3 } from 'playcanvas';
import type { GraphicsDevice, Material } from 'playcanvas';
import type { Box, MaterialId } from '../core/kit';
import { fnv1a32 } from '../core/hash';

/**
 * Looks up the material for a Material_Id. `group` is the light group of
 * materials split into groups (windows), and undefined otherwise.
 */
export type MaterialLookup = (id: MaterialId, group?: number) => Material;

/** UV units per world unit, so textures keep one texel density on every box. */
const UV_PER_UNIT = 1;

export interface BoxMeshOptions {
  /**
   * Materials whose boxes show one whole picture per face instead of a tiling
   * texture, with the number of pictures side by side in the atlas. Each box
   * picks one picture from a hash of `seed` and its position.
   */
  faceAtlas?: Partial<Record<MaterialId, number>>;
  /**
   * Materials whose boxes are split into this many light groups, picked the
   * same way. Each group becomes its own mesh, so the renderer can switch
   * groups of windows on and off independently.
   */
  groups?: Partial<Record<MaterialId, number>>;
  /** Per-building seed for picture and group choice. */
  seed?: number;
  /**
   * Materials whose meshes go on their own child entity, named
   * `<name>:<material>`, instead of the returned entity's render component.
   * Static batching merges whole render components, so this keeps meshes such
   * as title signs out of a batch (`batchPlan.ts`, `isUnbatched`).
   */
  separate?: readonly MaterialId[];
}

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

/**
 * `atlas`: when set, UVs span one atlas cell per face: [variant / count,
 * (variant + 1) / count] across and [0, 1] up, so the picture reads upright
 * and unmirrored from outside on the +x, -x, +z, and -z faces.
 */
function pushBox(buffers: Buffers, b: Box, atlas?: { variant: number; count: number }): void {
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
      if (atlas) {
        // Seen from outside, +u runs to the right on +z and -x faces, to the left on -z and +x.
        const flip = (face.axis === 2 && face.sign < 0) || (face.axis === 0 && face.sign > 0);
        const fu = ((flip ? -cu : cu) + 1) / 2;
        // Canvas row 0 is the top of the picture and lands at v = 1.
        const fv = 1 - (cv + 1) / 2;
        buffers.uvs.push((atlas.variant + fu) / atlas.count, fv);
      } else {
        buffers.uvs.push(p[face.u]! * UV_PER_UNIT, p[face.v]! * UV_PER_UNIT);
      }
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

/** A stable hash of a box's position, so a window keeps its picture and group. */
function boxHash(seed: number, b: Box): number {
  const r = (n: number) => Math.round(n * 1000);
  return fnv1a32(`${seed}:${b.material}:${r(b.x)}:${r(b.y)}:${r(b.z)}`);
}

/** World-space bounds of a set of boxes. */
export function boxesBounds(boxes: readonly Box[]): BoundingBox {
  const min = new Vec3(Infinity, Infinity, Infinity);
  const max = new Vec3(-Infinity, -Infinity, -Infinity);
  for (const b of boxes) {
    min.x = Math.min(min.x, b.x - b.w / 2);
    min.y = Math.min(min.y, b.y - b.h / 2);
    min.z = Math.min(min.z, b.z - b.d / 2);
    max.x = Math.max(max.x, b.x + b.w / 2);
    max.y = Math.max(max.y, b.y + b.h / 2);
    max.z = Math.max(max.z, b.z + b.d / 2);
  }
  const bounds = new BoundingBox();
  bounds.setMinMax(min, max);
  return bounds;
}

/**
 * Merges boxes into one mesh per material (and light group) and returns one
 * entity holding all of them, so a building costs one draw call per material.
 */
export function boxesToEntity(
  device: GraphicsDevice,
  boxes: readonly Box[],
  materials: MaterialLookup,
  name = 'building',
  options: BoxMeshOptions = {},
): Entity {
  const seed = options.seed ?? 0;
  const groups = new Map<string, { id: MaterialId; group: number | undefined; buffers: Buffers }>();
  for (const b of boxes) {
    const atlasCount = options.faceAtlas?.[b.material];
    const groupCount = options.groups?.[b.material];
    const hash = atlasCount || groupCount ? boxHash(seed, b) : 0;
    const group = groupCount ? hash % groupCount : undefined;
    const key = group === undefined ? b.material : `${b.material}#${group}`;
    let entry = groups.get(key);
    if (entry === undefined) {
      entry = { id: b.material, group, buffers: { positions: [], normals: [], uvs: [], indices: [] } };
      groups.set(key, entry);
    }
    const atlas = atlasCount ? { variant: Math.floor(hash / 7) % atlasCount, count: atlasCount } : undefined;
    pushBox(entry.buffers, b, atlas);
  }
  const meshInstances: MeshInstance[] = [];
  const separate = new Map<MaterialId, MeshInstance[]>();
  for (const { id, group, buffers } of groups.values()) {
    const mesh = new Mesh(device);
    mesh.setPositions(buffers.positions);
    mesh.setNormals(buffers.normals);
    mesh.setUvs(0, buffers.uvs);
    mesh.setIndices(buffers.indices);
    mesh.update();
    const instance = new MeshInstance(mesh, materials(id, group));
    if (options.separate?.includes(id)) {
      let list = separate.get(id);
      if (!list) separate.set(id, (list = []));
      list.push(instance);
    } else {
      meshInstances.push(instance);
    }
  }
  const entity = new Entity(name);
  entity.addComponent('render', { meshInstances });
  for (const [id, list] of separate) {
    const child = new Entity(`${name}:${id}`);
    child.addComponent('render', { meshInstances: list });
    entity.addChild(child);
  }
  return entity;
}
