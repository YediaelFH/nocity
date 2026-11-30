import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { clamp } from './math';

describe('clamp', () => {
  it('keeps values inside the range unchanged', () => {
    expect(clamp(40, 20, 60)).toBe(40);
  });

  it('limits values to the range bounds', () => {
    expect(clamp(10, 20, 60)).toBe(20);
    expect(clamp(90, 20, 60)).toBe(60);
  });

  it('always returns a value within [min, max]', () => {
    fc.assert(
      fc.property(
        fc.double({ noNaN: true }),
        fc.double({ noNaN: true }),
        fc.double({ noNaN: true }),
        (value, a, b) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const result = clamp(value, min, max);
          return result >= min && result <= max;
        },
      ),
    );
  });
});
