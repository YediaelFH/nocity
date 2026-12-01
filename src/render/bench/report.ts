/**
 * Benchmark report: statistics, run aggregation, the benchmark matrix, and the
 * Markdown report table.
 *
 * Pure: no PlayCanvas, no DOM, no imports. It uses only erasable TypeScript
 * syntax (no enums, namespaces, or parameter properties), so the Node runner in
 * `scripts/bench/*.mjs` can import this file directly through type stripping.
 *
 * The string unions below mirror `TimeOfDay` and `Weather` in
 * `src/render/environment.ts` and `Quality` in `src/render/tiers.ts`. They are declared
 * locally to keep this module free of imports.
 */

export type BenchTimeOfDay = 'morning' | 'midday' | 'dusk' | 'night';
export type BenchWeather = 'clear' | 'rain';
export type BenchQuality = 'high' | 'low';
export type BenchDevice = 'webgpu' | 'webgl2';
export type BenchMode = 'paced' | 'uncapped';
export type BenchEvent = 'blend' | 'lamps' | 'tier';
export type BenchCitySize = 15 | 50 | 150;

/** The fixed camera poses of the bench page. */
export type BenchView =
  | 'overview'
  | 'lane'
  | 'street'
  | 'facade-tallest'
  | 'facade-beacon'
  | 'facade-reopened'
  | 'low-angle'
  | 'far-zoom';

/** A Benchmark_View or the scripted Benchmark_Path. */
export type BenchTarget = BenchView | 'path';

export const BENCH_VIEWS: readonly BenchView[] = [
  'overview',
  'lane',
  'street',
  'facade-tallest',
  'facade-beacon',
  'facade-reopened',
  'low-angle',
  'far-zoom',
];

export const BENCH_TARGETS: readonly BenchTarget[] = [...BENCH_VIEWS, 'path'];
export const BENCH_TIMES: readonly BenchTimeOfDay[] = ['morning', 'midday', 'dusk', 'night'];
export const BENCH_WEATHERS: readonly BenchWeather[] = ['clear', 'rain'];
export const BENCH_TIERS: readonly BenchQuality[] = ['high', 'low'];
export const BENCH_EVENTS: readonly BenchEvent[] = ['blend', 'lamps', 'tier'];

/** A Frame_Time above this many milliseconds after the Warm_Up is a Hitch. */
export const HITCH_MS = 50;
/** The Warm_Up: the first 6 seconds after the first frame of a Benchmark_Run. */
export const WARM_UP_MS = 6000;
/** A Benchmark_Run is aggregated over at least this many repeats. */
export const MIN_REPEATS = 3;

/** One Benchmark_Run result. */
export interface BenchRun {
  city: BenchCitySize;
  /** Benchmark_View name or 'path'. */
  view: string;
  time: BenchTimeOfDay;
  weather: BenchWeather;
  tier: BenchQuality;
  device: BenchDevice;
  mode: BenchMode;
  event?: BenchEvent;
  medianMs: number;
  p95Ms: number;
  /** Uncapped diagnostic only. */
  meanMs?: number;
  hitches: number;
  drawCalls: number;
  meshInstances: number;
  realLights: number;
  gpuPassMs: Record<string, number> | 'unsupported';
  /** Median GPU_Frame_Time, summed over all passes. */
  gpuFrameMs: number | 'unsupported';
  shadersBefore: number;
  shadersAfter: number;
  firstFrameMs: number;
}

/** One cell of the benchmark matrix: what to measure, before any result exists. */
export interface BenchCell {
  city: BenchCitySize;
  view: BenchTarget;
  time: BenchTimeOfDay;
  weather: BenchWeather;
  tier: BenchQuality;
  device: BenchDevice;
  event?: BenchEvent;
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

function sortedCopy(values: readonly number[], name: string): number[] {
  if (values.length === 0) throw new Error(`${name}: no values`);
  for (const v of values) {
    if (!Number.isFinite(v)) throw new Error(`${name}: value ${v} is not finite`);
  }
  return [...values].sort((a, b) => a - b);
}

/** The statistical median; the mean of the two middle values for an even count. Throws when empty. */
export function median(values: readonly number[]): number {
  const s = sortedCopy(values, 'median');
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * The p-th percentile (0–100) by the nearest-rank method: the smallest value
 * such that at least p percent of the values are at or below it. Throws when empty.
 */
export function percentile(values: readonly number[], p: number): number {
  if (!(p >= 0 && p <= 100)) throw new Error(`percentile: p ${p} is outside [0, 100]`);
  const s = sortedCopy(values, 'percentile');
  const rank = Math.max(1, Math.ceil((p / 100) * s.length));
  return s[rank - 1]!;
}

/**
 * Counts Hitches: frame intervals above `HITCH_MS` that end after the Warm_Up.
 * `intervals` are consecutive Frame_Times in ms from the first frame of the run;
 * `warmUpMs` is the Warm_Up length in ms.
 */
export function countHitches(intervals: readonly number[], warmUpMs: number = WARM_UP_MS): number {
  let elapsed = 0;
  let hitches = 0;
  for (const interval of intervals) {
    elapsed += interval;
    if (elapsed > warmUpMs && interval > HITCH_MS) hitches++;
  }
  return hitches;
}

/**
 * The aggregate of repeated Benchmark_Runs: the median of the per-run values.
 * Throws for fewer than `MIN_REPEATS` values, so an unbacked number is never reported.
 */
export function aggregateRuns(values: readonly number[]): number {
  if (values.length < MIN_REPEATS) {
    throw new Error(`aggregateRuns: need at least ${MIN_REPEATS} runs, got ${values.length}`);
  }
  return median(values);
}

/** GPU pass times of one frame in ms, or null when the frame has no timings. */
export type FramePassTimes = Readonly<Record<string, number>> | null;

function framesWithTimings(
  perFramePassTimes: readonly FramePassTimes[] | null | undefined,
): Readonly<Record<string, number>>[] {
  if (!perFramePassTimes) return [];
  return perFramePassTimes.filter(
    (f): f is Readonly<Record<string, number>> => f !== null && Object.keys(f).length > 0,
  );
}

/**
 * The median GPU_Frame_Time: sums every pass of each frame, then takes the
 * median over the frames. Frames without timings are skipped; returns
 * 'unsupported' when no frame has timings (no timestamp queries).
 */
export function gpuFrameMedian(
  perFramePassTimes: readonly FramePassTimes[] | null | undefined,
): number | 'unsupported' {
  const frames = framesWithTimings(perFramePassTimes);
  if (frames.length === 0) return 'unsupported';
  return median(frames.map((f) => Object.values(f).reduce((sum, ms) => sum + ms, 0)));
}

/**
 * The median GPU time of each pass over the frames that report it, for
 * `BenchRun.gpuPassMs`. Returns 'unsupported' when no frame has timings.
 */
export function gpuPassMedians(
  perFramePassTimes: readonly FramePassTimes[] | null | undefined,
): Record<string, number> | 'unsupported' {
  const frames = framesWithTimings(perFramePassTimes);
  if (frames.length === 0) return 'unsupported';
  const byPass = new Map<string, number[]>();
  for (const frame of frames) {
    for (const [pass, ms] of Object.entries(frame)) {
      const list = byPass.get(pass);
      if (list) list.push(ms);
      else byPass.set(pass, [ms]);
    }
  }
  const result: Record<string, number> = {};
  for (const pass of [...byPass.keys()].sort()) result[pass] = median(byPass.get(pass)!);
  return result;
}

// ---------------------------------------------------------------------------
// Matrix
// ---------------------------------------------------------------------------

/** Views measured for the 150-building city and the WebGL 2 city. */
const EXTRA_TARGETS: readonly BenchTarget[] = ['overview', 'path'];

/** Starting Environment of each scripted event: lamps change at dusk, the tier switch in the heaviest scene. */
const EVENT_ENVIRONMENT: Readonly<Record<BenchEvent, { time: BenchTimeOfDay; weather: BenchWeather }>> = {
  blend: { time: 'dusk', weather: 'clear' },
  lamps: { time: 'dusk', weather: 'clear' },
  tier: { time: 'night', weather: 'rain' },
};

function grid(
  cities: readonly BenchCitySize[],
  targets: readonly BenchTarget[],
  envs: readonly { time: BenchTimeOfDay; weather: BenchWeather }[],
  tiers: readonly BenchQuality[],
  device: BenchDevice,
): BenchCell[] {
  const cells: BenchCell[] = [];
  for (const city of cities) {
    for (const tier of tiers) {
      for (const view of targets) {
        for (const { time, weather } of envs) cells.push({ city, view, time, weather, tier, device });
      }
    }
  }
  return cells;
}

function eventCells(cities: readonly BenchCitySize[], tiers: readonly BenchQuality[]): BenchCell[] {
  const cells: BenchCell[] = [];
  for (const city of cities) {
    for (const tier of tiers) {
      for (const event of BENCH_EVENTS) {
        const { time, weather } = EVENT_ENVIRONMENT[event];
        cells.push({ city, view: 'overview', time, weather, tier, device: 'webgpu', event });
      }
    }
  }
  return cells;
}

/** Every Environment: each time of day with each weather. */
export function allEnvironments(): { time: BenchTimeOfDay; weather: BenchWeather }[] {
  const envs: { time: BenchTimeOfDay; weather: BenchWeather }[] = [];
  for (const time of BENCH_TIMES) for (const weather of BENCH_WEATHERS) envs.push({ time, weather });
  return envs;
}

/**
 * The full matrix (Requirements 1, 1.6, 7.3): cities 15 and 50 × every
 * Benchmark_View and the Benchmark_Path × every Environment × both tiers on
 * WebGPU; the 150-building city on both tiers and the 50-building city on
 * WebGL 2 (overview and path, every Environment); and the scripted events
 * `blend`, `lamps`, and `tier` for cities 15 and 50 on both tiers.
 */
export function defaultMatrix(): BenchCell[] {
  const envs = allEnvironments();
  return [
    ...grid([15, 50], BENCH_TARGETS, envs, BENCH_TIERS, 'webgpu'),
    ...grid([150], EXTRA_TARGETS, envs, BENCH_TIERS, 'webgpu'),
    ...grid([50], EXTRA_TARGETS, envs, BENCH_TIERS, 'webgl2'),
    ...eventCells([15, 50], BENCH_TIERS),
  ];
}

/**
 * A small subset for everyday checks: one city (15 buildings by default),
 * overview and path, midday clear and night rain, both tiers on WebGPU, plus
 * every scripted event on both tiers.
 */
export function quickMatrix(city: BenchCitySize = 15): BenchCell[] {
  const envs: { time: BenchTimeOfDay; weather: BenchWeather }[] = [
    { time: 'midday', weather: 'clear' },
    { time: 'night', weather: 'rain' },
  ];
  return [...grid([city], EXTRA_TARGETS, envs, BENCH_TIERS, 'webgpu'), ...eventCells([city], BENCH_TIERS)];
}

// ---------------------------------------------------------------------------
// Markdown report
// ---------------------------------------------------------------------------

/** Column headers of the report table, in row order. */
export const REPORT_COLUMNS: readonly string[] = [
  'City',
  'View',
  'Time',
  'Weather',
  'Tier',
  'Device',
  'Mode',
  'Event',
  'Median ms',
  'p95 ms',
  'Mean ms',
  'Hitches',
  'Draw calls',
  'Mesh instances',
  'Real lights',
  'GPU frame ms',
  'GPU pass ms',
  'Shaders before',
  'Shaders after',
  'First frame ms',
];

function ms(value: number): string {
  return value.toFixed(2);
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

function formatPasses(passes: Record<string, number> | 'unsupported'): string {
  if (passes === 'unsupported') return 'unsupported';
  const names = Object.keys(passes).sort();
  if (names.length === 0) return '-';
  return names.map((name) => `${name} ${ms(passes[name]!)}`).join(', ');
}

/** One Markdown table row with every field of the run, in `REPORT_COLUMNS` order. */
export function formatRow(run: BenchRun): string {
  const fields = [
    String(run.city),
    run.view,
    run.time,
    run.weather,
    run.tier,
    run.device,
    run.mode,
    run.event ?? '-',
    ms(run.medianMs),
    ms(run.p95Ms),
    run.meanMs === undefined ? '-' : ms(run.meanMs),
    String(run.hitches),
    String(run.drawCalls),
    String(run.meshInstances),
    String(run.realLights),
    run.gpuFrameMs === 'unsupported' ? 'unsupported' : ms(run.gpuFrameMs),
    formatPasses(run.gpuPassMs),
    String(run.shadersBefore),
    String(run.shadersAfter),
    run.firstFrameMs.toFixed(0),
  ];
  return `| ${fields.map(cell).join(' | ')} |`;
}

/** The Markdown report: a header, a separator, and one row per run. */
export function formatTable(runs: readonly BenchRun[]): string {
  const header = `| ${REPORT_COLUMNS.join(' | ')} |`;
  const separator = `| ${REPORT_COLUMNS.map(() => '---').join(' | ')} |`;
  return [header, separator, ...runs.map(formatRow)].join('\n');
}
