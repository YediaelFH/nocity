/**
 * Deterministic emphasis curve for a newly hosted or rebuilt note.
 *
 * Pure data and math: no PlayCanvas, DOM, clock or randomness. `scene.ts` maps
 * the returned strength to a temporary warm emissive tint on material clones,
 * so the cue never mutates a shared building material.
 *
 * The cue rises quickly, then fades to zero by `NOTE_CUE_DURATION` (1.1 s,
 * inside the requested 0.8–1.5 s window). Given the same per-frame `dt`
 * sequence it produces the same values.
 */

/** Total cue duration in seconds. */
export const NOTE_CUE_DURATION = 1.1;
/** Fast rise so the acknowledgement reads immediately without a hard pop. */
export const NOTE_CUE_ATTACK = 0.12;
/** Peak additive warm emissive, before material intensity is applied. */
export const NOTE_CUE_PEAK = 0.55;
/** Warm light added to the note's own emissive colour. */
export const NOTE_CUE_COLOR = [1, 0.66, 0.34] as const;

/**
 * Emissive strength at `elapsed` seconds: zero before the first frame and at or
 * after `duration`, easing up to `NOTE_CUE_PEAK` at `NOTE_CUE_ATTACK`, then down
 * to zero. Invalid or negative inputs are treated as no cue.
 */
export function noteCueStrength(elapsed: number, duration = NOTE_CUE_DURATION): number {
  if (!(duration > 0) || !Number.isFinite(elapsed) || elapsed < 0 || elapsed >= duration) {
    return 0;
  }
  const attack = Math.min(NOTE_CUE_ATTACK, duration / 2);
  if (elapsed < attack) {
    const t = elapsed / attack;
    return NOTE_CUE_PEAK * (1 - (1 - t) * (1 - t));
  }
  const t = (elapsed - attack) / (duration - attack);
  return NOTE_CUE_PEAK * (1 - t) * (1 - t);
}
