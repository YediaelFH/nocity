import type { Lot } from './entry';

/** Side length, in tiles, of one District_Area. */
export const DISTRICT_AREA_SIZE = 4;

/**
 * Infinite Spiral_Order around `(cx, cy)` (+x east, +y south).
 *
 * Yields the center (ring 0), then for each ring `r >= 1` the `8r` tiles visited
 * clockwise: start at `(cx + r, cy - r + 1)`, walk south to `(cx + r, cy + r)`,
 * west to `(cx - r, cy + r)`, north to `(cx - r, cy - r)`, and east to `(cx + r, cy - r)`.
 * Ring 1 around `(0, 0)` is `(1,0), (1,1), (0,1), (-1,1), (-1,0), (-1,-1), (0,-1), (1,-1)`.
 */
export function* spiral(cx: number, cy: number): Generator<Lot> {
  yield [cx, cy];
  for (let r = 1; ; r += 1) {
    // South along x = cx + r.
    for (let y = cy - r + 1; y <= cy + r; y += 1) {
      yield [cx + r, y];
    }
    // West along y = cy + r.
    for (let x = cx + r - 1; x >= cx - r; x -= 1) {
      yield [x, cy + r];
    }
    // North along x = cx - r.
    for (let y = cy + r - 1; y >= cy - r; y -= 1) {
      yield [cx - r, y];
    }
    // East along y = cy - r.
    for (let x = cx - r + 1; x <= cx + r; x += 1) {
      yield [x, cy - r];
    }
  }
}

/**
 * The 16 tiles of District_Area `(a, b)` in Area_Spiral_Order: Spiral_Order around the
 * area's center-most tile `(4a + 1, 4b + 1)`, keeping only tiles inside the area.
 */
export function areaSpiralTiles(a: number, b: number): Lot[] {
  const minX = a * DISTRICT_AREA_SIZE;
  const minY = b * DISTRICT_AREA_SIZE;
  const maxX = minX + DISTRICT_AREA_SIZE - 1;
  const maxY = minY + DISTRICT_AREA_SIZE - 1;
  const total = DISTRICT_AREA_SIZE * DISTRICT_AREA_SIZE;
  const tiles: Lot[] = [];

  for (const [x, y] of spiral(minX + 1, minY + 1)) {
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
      tiles.push([x, y]);
      if (tiles.length === total) {
        break;
      }
    }
  }
  return tiles;
}

/** Infinite Spiral_Order over District_Area coordinates around area `(0, 0)`. */
export function* areaCoordSpiral(): Generator<readonly [number, number]> {
  yield* spiral(0, 0);
}
