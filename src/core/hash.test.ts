import { describe, expect, it } from 'vitest';
import { fnv1a32 } from './hash';

describe('fnv1a32', () => {
  it('returns the offset basis for the empty string', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
  });

  it('matches the known FNV-1a vector for "a"', () => {
    expect(fnv1a32('a')).toBe(0xe40c292c);
  });

  it('returns an unsigned 32-bit integer', () => {
    const hash = fnv1a32('2026-11-30-k3f9');
    expect(Number.isInteger(hash)).toBe(true);
    expect(hash).toBeGreaterThanOrEqual(0);
    expect(hash).toBeLessThan(2 ** 32);
  });
});
