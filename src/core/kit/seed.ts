import { fnv1a32 } from '../hash';
import { mulberry32 } from '../prng';
import type { Rng } from './types';

/** Seed for floor `floorIndex`: FNV-1a of `"<decorSeed>:floor:<floorIndex>"`. */
export function floorSeed(decorSeed: number, floorIndex: number): number {
  return fnv1a32(`${decorSeed}:floor:${floorIndex}`);
}

/** Seed for the roof: FNV-1a of `"<decorSeed>:roof"`. */
export function roofSeed(decorSeed: number): number {
  return fnv1a32(`${decorSeed}:roof`);
}

/** A separate generator from one draw in [0, 1), so its use never shifts the parent's sequence. */
export function subRng(draw: number): Rng {
  return mulberry32(Math.floor(draw * 2 ** 32));
}
