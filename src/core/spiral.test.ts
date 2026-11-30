import { describe, expect, it } from 'vitest';
import type { Lot } from './entry';
import { DISTRICT_AREA_SIZE, areaSpiralTiles, spiral } from './spiral';

/** Takes the first `count` values from a (possibly infinite) generator. */
function take<T>(source: Iterable<T>, count: number): T[] {
  const out: T[] = [];
  if (count <= 0) {
    return out;
  }
  for (const value of source) {
    out.push(value);
    if (out.length === count) {
      break;
    }
  }
  return out;
}

const key = ([x, y]: Lot): string => `${x},${y}`;

describe('spiral', () => {
  it('yields the center, then ring 1 clockwise from east', () => {
    expect(take(spiral(0, 0), 9)).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ]);
  });

  it('yields ring 2 as 16 distinct tiles at Chebyshev distance 2', () => {
    // Ring 0 has 1 tile and ring 1 has 8, so ring 2 is values 9..24.
    const ring2 = take(spiral(0, 0), 25).slice(9);

    expect(ring2).toHaveLength(16);
    expect(new Set(ring2.map(key)).size).toBe(16);
    for (const [x, y] of ring2) {
      expect(Math.max(Math.abs(x), Math.abs(y))).toBe(2);
    }
  });
});

describe('areaSpiralTiles', () => {
  it('starts at (1, 1) and covers all 16 tiles of area (0, 0) once', () => {
    const tiles = areaSpiralTiles(0, 0);

    expect(tiles[0]).toEqual([1, 1]);
    expect(tiles).toHaveLength(16);
    expect(new Set(tiles.map(key)).size).toBe(16);

    const expected: string[] = [];
    for (let x = 0; x < DISTRICT_AREA_SIZE; x += 1) {
      for (let y = 0; y < DISTRICT_AREA_SIZE; y += 1) {
        expected.push(`${x},${y}`);
      }
    }
    expect(tiles.map(key).sort()).toEqual(expected.sort());
  });

  it('keeps every tile of area (-1, 2) inside that area', () => {
    const tiles = areaSpiralTiles(-1, 2);

    expect(tiles[0]).toEqual([-3, 9]);
    expect(tiles).toHaveLength(16);
    expect(new Set(tiles.map(key)).size).toBe(16);
    for (const [x, y] of tiles) {
      expect(x).toBeGreaterThanOrEqual(-4);
      expect(x).toBeLessThanOrEqual(-1);
      expect(y).toBeGreaterThanOrEqual(8);
      expect(y).toBeLessThanOrEqual(11);
    }
  });
});
