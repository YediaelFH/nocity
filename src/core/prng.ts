/**
 * mulberry32: a small, fast, seeded 32-bit pseudo-random number generator.
 *
 * This is the only source of randomness in `src/core`. Each call to
 * `mulberry32(seed)` returns an independent generator whose state lives in
 * its own closure, so there is no global state and two generators created
 * with the same seed always produce the same sequence.
 *
 * @param seed Any number; it is coerced to an unsigned 32-bit integer.
 * @returns A function that yields floats in the half-open range [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;

  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    // Dividing an unsigned 32-bit integer by 2^32 gives a value in [0, 1).
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
