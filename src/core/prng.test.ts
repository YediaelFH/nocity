import { describe, expect, it } from 'vitest';
import { mulberry32 } from './prng';

function take(next: () => number, count: number): number[] {
  return Array.from({ length: count }, () => next());
}

describe('mulberry32', () => {
  it('produces the same first 10 values for two generators with the same seed', () => {
    const a = take(mulberry32(12345), 10);
    const b = take(mulberry32(12345), 10);
    expect(a).toEqual(b);
  });

  it('keeps every value in [0, 1)', () => {
    for (const value of take(mulberry32(0xe40c292c), 10)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('keeps state per generator, so different seeds give different sequences', () => {
    expect(take(mulberry32(1), 10)).not.toEqual(take(mulberry32(2), 10));
  });
});
