/**
 * Production performance contract: the frame budget and the pacing verdict.
 *
 * Pure: no PlayCanvas, no DOM, no I/O, and runtime-importable by Node's type
 * stripping (type-only imports are erased). The harness wraps the measured
 * sample in this contract; `src/render/slice/c2/perf.ts` keeps the matching
 * vocabulary for the C2 review slice.
 *
 * Why 45 fps on a 60 Hz display is a *pacing* target, not a cadence:
 *
 * A vsync-on browser can only present on a vertical blank, so frames land on
 * multiples of 16.7 ms. A scene that renders in ~22 ms cannot spread 45 frames
 * evenly over 60 blanks; the compositor presents what is ready, and a healthy
 * 45 fps scene alternates 16.7 ms and 33.3 ms intervals (roughly two short
 * frames per one long frame). The mean is ~22.2 ms (45 fps) while more than
 * half the intervals are 16.7 ms and the tail is 33.3 ms.
 *
 * The verdict therefore judges pacing, not a fixed cadence:
 * - `stable-60` requires the p95 to sit at the 16.7 ms cadence.
 * - `stable-45` accepts a 33.6 ms p95 — one skipped vsync at the observed
 *   16.8 ms quantum (measured cadence 16.6–16.8, not exactly 16.667) — as long
 *   as the mean holds 45 fps and hitches stay rare.
 * - `unstable` is 45 fps on average but a p95 or hitch profile worse than that.
 * - `over` is below 45 fps on average, whatever the tail looks like.
 */
/**
 * The acceptance budget of the target device (Intel HD 520, 1366 × 768,
 * WebGL2, high tier). The geometry and light ceilings mirror `HD520_BUDGET` in
 * `src/render/slice/c2/perf.ts`; `frameStats.test.ts` asserts the two cannot
 * drift. They are restated here because that module is the C2 slice's contract,
 * not the production one, and a runtime import would put the C2 slice module in
 * the harness's import graph.
 */
export const PRODUCTION_BUDGET = {
  targetFps: 45,
  vsyncHz: 60,
  frameMs: 1000 / 60,
  /**
   * Two observed vsync quanta: the longest p95 that still reads as a stable
   * 45 fps one-vsync tail. The measured rAF cadence on the acceptance device is
   * 16.6–16.8 ms, not exactly 16.667 ms, so a genuine one-vsync frame lands at
   * 33.3–33.6 ms; 2 × 16.8 keeps that tail out of "unstable".
   */
  p95Ms: 33.6,
  /** Three vsync periods: a frame this long is a visible hitch. */
  hitchMs: 50,
  /** Allowed hitches in a 300-sample window, scaled for other sample counts. */
  hitchesPerSample: 3,
  realLights: 6,
  shadowResolution: 1024,
  drawCalls: 120,
  triangles: 450_000,
} as const;

export type PacingVerdict = 'stable-60' | 'stable-45' | 'unstable' | 'over';

/**
 * The measured sample, reduced to what the verdict needs. Structurally
 * satisfied by `summarizeIntervals(intervals)` plus the two sample counts the
 * harness adds:
 *
 *   classifyPacing({ ...summary, hitches, vsyncMissRate }, summary.count)
 */
export interface PacingSample {
  ms: { p95: number };
  fps: { mean: number };
  /** Intervals strictly above `PRODUCTION_BUDGET.hitchMs`. */
  hitches: number;
  /** Fraction of intervals that missed at least one vsync deadline. */
  vsyncMissRate: number;
}

export interface PacingClassification {
  verdict: PacingVerdict;
  /** The bounds that decided the verdict, with their measured values. */
  reasons: string[];
}

/** Bounds of the 60 Hz cadence verdict; tight on purpose: a stable-60 scene should not jitter. */
const STABLE_60_P95_MS = 17.0;
const STABLE_60_MISS_RATE = 0.02;

const two = (value: number): string => value.toFixed(2);

/**
 * Classifies one measured sample as stable-60, stable-45, unstable, or over.
 *
 * `count` is the number of kept intervals; it scales the hitch allowance
 * (`3` hitches per `300` samples). A sample with no usable data is `unstable`
 * with an explicit reason rather than a fabricated verdict.
 */
export function classifyPacing(summary: PacingSample, count: number): PacingClassification {
  const { p95 } = summary.ms;
  const meanFps = summary.fps.mean;
  const { hitches, vsyncMissRate } = summary;

  if (count <= 0 || !Number.isFinite(p95) || !Number.isFinite(meanFps)) {
    return { verdict: 'unstable', reasons: ['no usable samples: the sample is empty or incomplete'] };
  }

  const p95Text = `${two(p95)} ms`;
  const fpsText = `${two(meanFps)} fps`;
  const missText = `${two(vsyncMissRate * 100)}%`;
  const hitchBudget = (PRODUCTION_BUDGET.hitchesPerSample * count) / 300;

  if (p95 <= STABLE_60_P95_MS && vsyncMissRate <= STABLE_60_MISS_RATE) {
    return {
      verdict: 'stable-60',
      reasons: [
        `p95 ${p95Text} <= ${two(STABLE_60_P95_MS)} ms`,
        `vsync misses ${missText} <= ${two(STABLE_60_MISS_RATE * 100)}%`,
      ],
    };
  }

  if (meanFps < PRODUCTION_BUDGET.targetFps) {
    return {
      verdict: 'over',
      reasons: [
        `mean ${fpsText} < ${two(PRODUCTION_BUDGET.targetFps)} fps`,
        `p95 ${p95Text}, ${hitches} hitch${hitches === 1 ? '' : 'es'}`,
      ],
    };
  }

  const missedSixty = [
    p95 > STABLE_60_P95_MS ? `p95 ${p95Text} > ${two(STABLE_60_P95_MS)} ms` : null,
    vsyncMissRate > STABLE_60_MISS_RATE ? `vsync misses ${missText} > ${two(STABLE_60_MISS_RATE * 100)}%` : null,
  ].filter((reason): reason is string => reason !== null);

  if (p95 <= PRODUCTION_BUDGET.p95Ms && hitches <= hitchBudget) {
    return {
      verdict: 'stable-45',
      reasons: [
        ...missedSixty,
        `mean ${fpsText} >= ${two(PRODUCTION_BUDGET.targetFps)} fps`,
        `p95 ${p95Text} <= ${two(PRODUCTION_BUDGET.p95Ms)} ms (one skipped vsync at the observed 16.8 ms quantum)`,
        `hitches ${hitches} <= ${two(hitchBudget)}`,
      ],
    };
  }

  return {
    verdict: 'unstable',
    reasons: [
      `mean ${fpsText} >= ${two(PRODUCTION_BUDGET.targetFps)} fps but pacing is not stable`,
      p95 > PRODUCTION_BUDGET.p95Ms ? `p95 ${p95Text} > ${two(PRODUCTION_BUDGET.p95Ms)} ms` : `p95 ${p95Text} ok`,
      hitches > hitchBudget ? `hitches ${hitches} > ${two(hitchBudget)}` : `hitches ${hitches} ok`,
    ],
  };
}
