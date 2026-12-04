/**
 * Adapter that places the C2 slice where the slice harness expects every
 * approach: `src/render/slice/<lowercase>.ts` exporting `createSlice`.
 *
 * The implementation lives in the `c2/` folder; keep this file a one-line bridge
 * so the harness module contract stays uniform across A, B, C and C2.
 */
export { createSliceC2 as createSlice } from './c2/index';
