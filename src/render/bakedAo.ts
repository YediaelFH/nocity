/**
 * Baked ambient occlusion for box meshes, in the style of voxel engines:
 * each face corner is darkened by the geometry that touches it from outside.
 *
 * Pure math: no PlayCanvas, no DOM. `boxMesh.ts` calls `cornerAo` for every
 * face corner of a mesh build and writes `AO_LEVELS[level]` into the vertex
 * colors (design "Baked ambient occlusion", Requirement 3.6).
 *
 * The kit's boxes are not on a voxel grid, so instead of testing grid cells,
 * each corner tests three sample points just outside it against the boxes of
 * the same mesh build (an `Occupancy`).
 */
import type { Box } from '../core/kit';

/** AO level of one face corner: 0 fully occluded … 3 open. */
export type AoLevel = 0 | 1 | 2 | 3;
/** A coordinate axis: 0 = x, 1 = y, 2 = z. */
export type Axis = 0 | 1 | 2;
/** Direction along an axis. */
export type Sign = 1 | -1;

/** Distance of the occupancy samples from a corner, in world units (about 1.6 texels). */
export const AO_SAMPLE_OFFSET = 0.1;
/** Brightness per AO level, from fully occluded (0) to open (3). Every value lies in [0.5, 1]. */
export const AO_LEVELS = [0.5, 0.68, 0.84, 1] as const;

/** Side of one cell of the lookup grid, in world units. */
const CELL = 1;
/** Boxes covering more grid cells than this are tested against every sample instead of being gridded. */
const LARGE_BOX_CELLS = 64;

/** True when the point lies strictly inside the box; points on its surface are outside. */
function inside(b: Box, x: number, y: number, z: number): boolean {
  return Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.h / 2 && Math.abs(z - b.z) < b.d / 2;
}

function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * Answers "is this point occupied?" for the boxes of one mesh build: the
 * building's own boxes for a building, all props of a builder for props.
 *
 * A point is occupied when it lies strictly inside any box, or below the
 * ground (`y < groundY`) when a ground height is given. The answer only ever
 * grows when boxes are added, which keeps AO monotonic (design Property 5).
 */
export class Occupancy {
  private readonly grid = new Map<string, Box[]>();
  private readonly large: Box[] = [];

  constructor(
    boxes: readonly Box[],
    /** Points below this height count as occupied: 0 for buildings, `PLATE` for props. Undefined means no ground. */
    readonly groundY?: number,
  ) {
    for (const b of boxes) {
      const x0 = Math.floor((b.x - b.w / 2) / CELL);
      const x1 = Math.floor((b.x + b.w / 2) / CELL);
      const y0 = Math.floor((b.y - b.h / 2) / CELL);
      const y1 = Math.floor((b.y + b.h / 2) / CELL);
      const z0 = Math.floor((b.z - b.d / 2) / CELL);
      const z1 = Math.floor((b.z + b.d / 2) / CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > LARGE_BOX_CELLS) {
        this.large.push(b);
        continue;
      }
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++)
          for (let z = z0; z <= z1; z++) {
            const key = cellKey(x, y, z);
            const list = this.grid.get(key);
            if (list) list.push(b);
            else this.grid.set(key, [b]);
          }
    }
  }

  has(x: number, y: number, z: number): boolean {
    if (this.groundY !== undefined && y < this.groundY) return true;
    const list = this.grid.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL)));
    if (list) for (const b of list) if (inside(b, x, y, z)) return true;
    for (const b of this.large) if (inside(b, x, y, z)) return true;
    return false;
  }
}

/**
 * Voxel AO rule (0fps.net) for one corner from its two side neighbors and
 * its diagonal neighbor: both sides occupied gives 0, otherwise 3 minus the
 * number of occupied samples. Setting any input to true never raises the level.
 */
export function aoLevel(side1: boolean, side2: boolean, corner: boolean): AoLevel {
  if (side1 && side2) return 0;
  return (3 - (Number(side1) + Number(side2) + Number(corner))) as AoLevel;
}

/**
 * AO level of the face corner at `p`. The face's outward normal points along
 * `axis` in direction `sign`; `u` and `v` are its in-plane axes, and `cu`, `cv`
 * say on which side of the face center the corner lies along each of them.
 *
 * The three samples sit `offset` outside the face along the normal and
 * `offset` beyond the corner along `u` (side 1), along `v` (side 2), and along
 * both (the diagonal). A face of an isolated box therefore gets level 3 at
 * every corner farther than `offset` above the ground.
 */
export function cornerAo(
  occ: Occupancy,
  p: readonly [number, number, number],
  axis: Axis,
  sign: Sign,
  u: Axis,
  cu: Sign,
  v: Axis,
  cv: Sign,
  offset = AO_SAMPLE_OFFSET,
): AoLevel {
  const sample = (du: number, dv: number): boolean => {
    const q: [number, number, number] = [p[0], p[1], p[2]];
    q[axis] += sign * offset;
    q[u] += du * offset;
    q[v] += dv * offset;
    return occ.has(q[0], q[1], q[2]);
  };
  return aoLevel(sample(cu, 0), sample(0, cv), sample(cu, cv));
}

/**
 * True when a quad with corner AO levels a0..a3 (counter-clockwise) should be
 * split along the a1–a3 diagonal instead of a0–a2. The quad is split along its
 * brighter diagonal, so a dark corner stays in one triangle and the shading
 * does not depend on the split. Ties keep the a0–a2 split.
 */
export function flipQuad(a0: number, a1: number, a2: number, a3: number): boolean {
  return a0 + a2 < a1 + a3;
}
