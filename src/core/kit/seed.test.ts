import { describe, expect, it } from 'vitest';
import { fnv1a32 } from '../hash';
import { floorSeed, roofSeed, subRng } from './seed';

describe('kit seeds', () => {
  it('hashes the documented text for floors and the roof', () => {
    expect(floorSeed(123, 4)).toBe(fnv1a32('123:floor:4'));
    expect(roofSeed(123)).toBe(fnv1a32('123:roof'));
  });

  it('gives each floor of a building its own seed', () => {
    const seeds = new Set(Array.from({ length: 12 }, (_, i) => floorSeed(987654321, i)));
    expect(seeds.size).toBe(12);
    expect(seeds.has(roofSeed(987654321))).toBe(false);
  });

  it('returns unsigned 32-bit integers', () => {
    for (const seed of [floorSeed(0, 0), floorSeed(2 ** 32 - 1, 11), roofSeed(42)]) {
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2 ** 32);
    }
  });

  it('builds the same sub-generator from the same draw', () => {
    const a = subRng(0.25);
    const b = subRng(0.25);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
