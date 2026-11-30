/**
 * Lot tile → world placement for the spike's city layout (decision #33).
 *
 * Pure math, no PlayCanvas. A District_Area (4 × 4 tiles, `city-model`) is
 * one block: four rows of four buildings standing side by side. Rows 0 and 1
 * stand back to back, as do rows 2 and 3. Between rows 1 and 2 runs a wide
 * central lane; streets run around the block. Facing comes from the row of
 * the tile alone, never from neighbors, so it never changes when notes are
 * added:
 *
 *   row 0 → north (street)   row 1 → south (lane)
 *   row 2 → north (lane)     row 3 → south (street)
 */
import { TILE_SIZE } from '../core/kit';

/** Tiles per district block edge (matches `DISTRICT_AREA_SIZE`). */
export const BLOCK_TILES = 4;
/** Street width between blocks, curb to curb including sidewalks, in world units. */
export const STREET = 7;
/** Sidewalk strip on each side of a street. */
export const SIDEWALK = 1.2;
/** Width of the central lane between rows 1 and 2. */
export const LANE = 9;
/** Height of the block plate the buildings stand on. */
export const PLATE = 0.12;

/** Block size along x and z, without the streets. */
export const BLOCK_X = BLOCK_TILES * TILE_SIZE;
export const BLOCK_Z = BLOCK_TILES * TILE_SIZE + LANE;
/** Distance between the origins of neighboring blocks. */
export const PERIOD_X = BLOCK_X + STREET;
export const PERIOD_Z = BLOCK_Z + STREET;

export type Facing = 'north' | 'south';

export interface Placement {
  /** Tile center in world units. */
  x: number;
  z: number;
  facing: Facing;
  /** Rotation about +y in degrees that turns the kit's south front to `facing`. */
  yaw: number;
  /** Unit vector of the front, in world space. */
  front: { x: number; z: number };
  /** The tile's row inside its block, 0..3. */
  row: number;
}

const floorDiv = (a: number, b: number) => Math.floor(a / b);

/** Where a building on tile `[x, y]` stands (+x east, +y south in tile space). */
export function placeLot(lot: readonly [number, number]): Placement {
  const [tx, ty] = lot;
  const a = floorDiv(tx, BLOCK_TILES);
  const b = floorDiv(ty, BLOCK_TILES);
  const col = tx - a * BLOCK_TILES;
  const row = ty - b * BLOCK_TILES;
  const x = a * PERIOD_X + col * TILE_SIZE + TILE_SIZE / 2;
  const zInBlock = row < 2 ? row * TILE_SIZE : 2 * TILE_SIZE + LANE + (row - 2) * TILE_SIZE;
  const z = b * PERIOD_Z + zInBlock + TILE_SIZE / 2;
  const facing: Facing = row % 2 === 0 ? 'north' : 'south';
  return {
    x,
    z,
    facing,
    yaw: facing === 'south' ? 0 : 180,
    front: facing === 'south' ? { x: 0, z: 1 } : { x: 0, z: -1 },
    row,
  };
}

/** World-space rectangle of a block's lane, for block `(a, b)`. */
export function laneRect(a: number, b: number): { x0: number; x1: number; z0: number; z1: number } {
  const x0 = a * PERIOD_X;
  const z0 = b * PERIOD_Z + 2 * TILE_SIZE;
  return { x0, x1: x0 + BLOCK_X, z0, z1: z0 + LANE };
}
