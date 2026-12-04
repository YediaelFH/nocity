/**
 * Pure interval statistics for the production frame-time harness
 * (`scripts/bench/production-perf.mjs`).
 *
 * An interval is the time between two consecutive `requestAnimationFrame`
 * callback timestamps, in milliseconds. On a vsync display the interval is the
 * presentation cadence, which bounds the app's own frame cost from above.
 *
 * This module is runtime-importable by Node's type stripping: it has no imports,
 * no I/O, and no rounding. Round only when writing the JSON report.
 */

/** The five-number view of one interval series, in the unit of the input. */
export interface Summary {
  median: number;
  p95: number;
  mean: number;
  min: number;
  max: number;
}

/** Millisecond and frames-per-second views of the same interval series. */
export interface IntervalSummary {
  ms: Summary;
  fps: Summary;
  count: number;
  totalMs: number;
}

/**
 * Nearest-rank percentile on an ascending-sorted array:
 * `sorted[ceil(p * n) - 1]`, clamped to the first and last element.
 *
 * The input must already be sorted ascending; callers that hold unsorted data
 * use `summarizeIntervals`. An empty array has no percentile and returns `NaN`;
 * so does a non-positive `p`.
 */
export function percentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0 || !(p > 0)) return Number.NaN;
  const rank = Math.ceil(p * sortedAsc.length);
  const index = Math.min(sortedAsc.length, Math.max(1, rank)) - 1;
  return sortedAsc[index] as number;
}

/**
 * Summarizes interval lengths in milliseconds and frames per second.
 *
 * `fps` is derived from the millisecond statistics (`1000 / ms`), so
 * `fps.median` is the median frame rate and `fps.mean` is `1000 / mean(ms)`,
 * the average frame rate over the sample. Deriving both from one series keeps
 * the two views consistent and matches the C2 measurement vocabulary.
 *
 * Empty input yields `count: 0`, `totalMs: 0` and `NaN` in every statistic: no
 * samples is not zero milliseconds, and the caller decides how to report it.
 */
export function summarizeIntervals(intervals: readonly number[]): IntervalSummary {
  const count = intervals.length;
  if (count === 0) {
    const empty: Summary = { median: Number.NaN, p95: Number.NaN, mean: Number.NaN, min: Number.NaN, max: Number.NaN };
    return { ms: { ...empty }, fps: { ...empty }, count: 0, totalMs: 0 };
  }

  const sorted = [...intervals].sort((a, b) => a - b);
  const totalMs = sorted.reduce((sum, value) => sum + value, 0);
  const ms: Summary = {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    mean: totalMs / count,
    min: sorted[0] as number,
    max: sorted[count - 1] as number,
  };
  const fps: Summary = {
    median: 1000 / ms.median,
    p95: 1000 / ms.p95,
    mean: 1000 / ms.mean,
    min: 1000 / ms.max,
    max: 1000 / ms.min,
  };
  return { ms, fps, count, totalMs };
}

/**
 * Counts intervals strictly longer than `thresholdMs`.
 *
 * A hitch is a frame that blew past the threshold, not one that reached it. The
 * production threshold is `PRODUCTION_BUDGET.hitchMs` (50 ms): three vsync
 * periods, the point where a 60 Hz presentation reads as a stutter.
 */
export function hitchCount(intervals: readonly number[], thresholdMs: number): number {
  return intervals.filter((value) => value > thresholdMs).length;
}

/**
 * Fraction of intervals that missed at least one vsync deadline.
 *
 * A frame is a miss when it occupies more than 1.5 vsync periods: at 60 Hz an
 * interval above 25 ms cannot be a 16.7 ms presentation, so at least one
 * vertical blank was skipped (a 33.3 ms interval skipped exactly one). Shorter
 * jitter around the 16.7 ms cadence is not a miss. Empty input returns `NaN`.
 */
export function vsyncMissRate(intervals: readonly number[], expectedMs: number = 1000 / 60): number {
  if (intervals.length === 0) return Number.NaN;
  const deadline = expectedMs * 1.5;
  const misses = intervals.filter((value) => value > deadline).length;
  return misses / intervals.length;
}

/** Counts intervals at or below `ms`, i.e. frames that held a rate of 1000/ms or better. */
export function framesAtOrBelow(intervals: readonly number[], ms: number): number {
  return intervals.filter((value) => value <= ms).length;
}
