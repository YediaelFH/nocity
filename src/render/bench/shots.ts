/**
 * Shot_Set enumeration for the Benchmark_Tool (render-pipeline Requirement 2.5).
 *
 * Pure: no PlayCanvas, no DOM. Uses only erasable TypeScript syntax and
 * type-only imports, so `scripts/bench/shots.mjs` can import this file through
 * Node type stripping.
 */
import type { TimeOfDay, Weather } from '../environment';
import type { Quality } from '../stage';

/** The fixed camera poses of the Benchmark_Tool, in capture order. */
export const BENCH_VIEWS = [
  'overview',
  'lane',
  'street',
  'facade-tallest',
  'facade-beacon',
  'facade-reopened',
  'low-angle',
  'far-zoom',
] as const;

export type BenchView = (typeof BENCH_VIEWS)[number];

/** Times of day, in capture order. Mirrors `TIMES_OF_DAY` in environment.ts. */
export const SHOT_TIMES: readonly TimeOfDay[] = ['morning', 'midday', 'dusk', 'night'];

/** Weathers, in capture order. Mirrors `WEATHERS` in environment.ts. */
export const SHOT_WEATHERS: readonly Weather[] = ['clear', 'rain'];

/** One screenshot of the Shot_Set. */
export interface Shot {
  tier: Quality;
  view: BenchView;
  time: TimeOfDay;
  weather: Weather;
  /** File-safe name without extension, for example `high-overview-dusk-rain`. */
  name: string;
}

/**
 * Every Benchmark_View in every Environment for one Quality_Tier:
 * 8 views × 4 times × 2 weathers = 64 shots. Names contain only lowercase
 * letters, digits, and hyphens, and are unique within and across tiers.
 */
export function shotList(tier: Quality): Shot[] {
  const shots: Shot[] = [];
  for (const time of SHOT_TIMES) {
    for (const weather of SHOT_WEATHERS) {
      for (const view of BENCH_VIEWS) {
        shots.push({ tier, view, time, weather, name: `${tier}-${view}-${time}-${weather}` });
      }
    }
  }
  return shots;
}
