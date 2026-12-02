import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BENCH_EVENTS,
  BENCH_TARGETS,
  BENCH_TIERS,
  MIN_REPEATS,
  REPORT_COLUMNS,
  aggregateRuns,
  allEnvironments,
  defaultMatrix,
  formatRow,
  formatTable,
  type BenchRun,
} from './report';

/**
 * Per-run values as the runner produces them: finite, non-negative frame
 * times in milliseconds, with ties likely so equal middle values are covered.
 */
const runValue = fc.oneof(
  fc.double({ min: 0, max: 1000, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(6.6, 16.7, 16.8, 33.3),
);

/** Reference median: the middle sorted value, or the mean of the two middle values. */
function referenceMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

describe('aggregateRuns', () => {
  // Feature: render-pipeline, Property 8: For all arrays of at least three run values, the aggregate equals the statistical median of the array; for all arrays of fewer than three, the aggregator reports an error instead of a number.
  it('Property 8: returns the median of at least three runs and throws for fewer', () => {
    // **Validates: Requirements 2.2**
    fc.assert(
      fc.property(fc.array(runValue, { minLength: 0, maxLength: 20 }), (values) => {
        if (values.length < MIN_REPEATS) {
          expect(() => aggregateRuns(values)).toThrow();
          return;
        }
        const result = aggregateRuns(values);
        expect(result).toBe(referenceMedian(values));
        // Statistical definition: at least half the values lie on each side of the median.
        const atOrBelow = values.filter((v) => v <= result).length;
        const atOrAbove = values.filter((v) => v >= result).length;
        expect(atOrBelow * 2).toBeGreaterThanOrEqual(values.length);
        expect(atOrAbove * 2).toBeGreaterThanOrEqual(values.length);
      }),
      { numRuns: 200 },
    );
  });
});

/** Non-negative, finite milliseconds as the runner measures them. */
const msValue = fc.double({ min: 0, max: 10_000, noNaN: true, noDefaultInfinity: true });
const countValue = fc.nat({ max: 100_000 });
const passName = fc.constantFrom('shadow', 'forward', 'decals', 'fog', 'taa', 'bloom', 'compose');

const benchRun: fc.Arbitrary<BenchRun> = fc.record(
  {
    city: fc.constantFrom(15 as const, 50 as const, 150 as const),
    // Free-form strings too, so a `|` in a cell must be escaped to keep the column count.
    view: fc.oneof(fc.constantFrom(...BENCH_TARGETS), fc.string({ maxLength: 12 })),
    time: fc.constantFrom('morning' as const, 'midday' as const, 'dusk' as const, 'night' as const),
    weather: fc.constantFrom('clear' as const, 'rain' as const),
    tier: fc.constantFrom(...BENCH_TIERS),
    device: fc.constantFrom('webgpu' as const, 'webgl2' as const),
    mode: fc.constantFrom('paced' as const, 'uncapped' as const),
    event: fc.constantFrom(...BENCH_EVENTS),
    medianMs: msValue,
    p95Ms: msValue,
    meanMs: msValue,
    hitches: countValue,
    drawCalls: countValue,
    meshInstances: countValue,
    realLights: fc.nat({ max: 64 }),
    gpuPassMs: fc.oneof(fc.constant('unsupported' as const), fc.dictionary(passName, msValue)),
    gpuFrameMs: fc.oneof(fc.constant('unsupported' as const), msValue),
    shadersBefore: countValue,
    shadersAfter: countValue,
    firstFrameMs: msValue,
  },
  {
    requiredKeys: [
      'city',
      'view',
      'time',
      'weather',
      'tier',
      'device',
      'mode',
      'medianMs',
      'p95Ms',
      'hitches',
      'drawCalls',
      'meshInstances',
      'realLights',
      'gpuPassMs',
      'gpuFrameMs',
      'shadersBefore',
      'shadersAfter',
      'firstFrameMs',
    ],
  },
);

/** Splits a report row back into its cells by column name, undoing the `\|` escape. */
function parseRow(row: string): Record<string, string> {
  expect(row.startsWith('| ')).toBe(true);
  expect(row.endsWith(' |')).toBe(true);
  // An escaped pipe is always preceded by a backslash, so ' | ' only occurs between cells.
  const cells = row
    .slice(2, -2)
    .split(' | ')
    .map((c) => c.replace(/\\\|/g, '|'));
  expect(cells).toHaveLength(REPORT_COLUMNS.length);
  return Object.fromEntries(REPORT_COLUMNS.map((name, i) => [name, cells[i]!]));
}

/** A formatted number equals the value within its rounding. */
function expectRounded(text: string | undefined, value: number, decimals: number): void {
  expect(text).toMatch(/^\d+(\.\d+)?$/);
  expect(Math.abs(Number(text) - value)).toBeLessThanOrEqual(0.5 * 10 ** -decimals + 1e-9);
}

describe('formatRow', () => {
  // Feature: render-pipeline, Property 9: For all generated BenchRun values, the formatted report row contains every field named in Requirement 2.3, with the GPU-per-pass field present as a map or the literal `unsupported`, the median GPU_Frame_Time present as a number or the literal `unsupported`, and the first-frame time present.
  it('Property 9: every report row carries every field of the run', () => {
    // **Validates: Requirements 2.3, 2.4**
    fc.assert(
      fc.property(benchRun, (run) => {
        const row = parseRow(formatRow(run));

        // Identity of the run, including the device type (2.3).
        expect(row['City']).toBe(String(run.city));
        expect(row['View']).toBe(run.view);
        expect(row['Time']).toBe(run.time);
        expect(row['Weather']).toBe(run.weather);
        expect(row['Tier']).toBe(run.tier);
        expect(row['Device']).toBe(run.device);
        expect(row['Mode']).toBe(run.mode);
        expect(row['Event']).toBe(run.event ?? '-');

        // Frame_Time statistics and counts (2.3).
        expectRounded(row['Median ms'], run.medianMs, 2);
        expectRounded(row['p95 ms'], run.p95Ms, 2);
        if (run.meanMs === undefined) expect(row['Mean ms']).toBe('-');
        else expectRounded(row['Mean ms'], run.meanMs, 2);
        expect(row['Hitches']).toBe(String(run.hitches));
        expect(row['Draw calls']).toBe(String(run.drawCalls));
        expect(row['Mesh instances']).toBe(String(run.meshInstances));
        expect(row['Real lights']).toBe(String(run.realLights));
        expect(row['Shaders before']).toBe(String(run.shadersBefore));
        expect(row['Shaders after']).toBe(String(run.shadersAfter));

        // Median GPU_Frame_Time: a number or the literal `unsupported` (2.3).
        if (run.gpuFrameMs === 'unsupported') expect(row['GPU frame ms']).toBe('unsupported');
        else expectRounded(row['GPU frame ms'], run.gpuFrameMs, 2);

        // GPU time per pass: every pass with its time, or the literal `unsupported` (2.3).
        const passes = row['GPU pass ms']!;
        if (run.gpuPassMs === 'unsupported') {
          expect(passes).toBe('unsupported');
        } else if (Object.keys(run.gpuPassMs).length === 0) {
          expect(passes).toBe('-');
        } else {
          const parsed = Object.fromEntries(
            passes.split(', ').map((entry) => {
              const space = entry.lastIndexOf(' ');
              return [entry.slice(0, space), entry.slice(space + 1)];
            }),
          );
          expect(Object.keys(parsed).sort()).toEqual(Object.keys(run.gpuPassMs).sort());
          for (const [name, value] of Object.entries(run.gpuPassMs)) expectRounded(parsed[name], value, 2);
        }

        // Time from navigation to the first rendered city frame (2.4).
        expectRounded(row['First frame ms'], run.firstFrameMs, 0);
      }),
      { numRuns: 200 },
    );
  });

  it('formatTable writes the header, a separator, and one row per run', () => {
    const run: BenchRun = {
      city: 50,
      view: 'overview',
      time: 'night',
      weather: 'rain',
      tier: 'low',
      device: 'webgpu',
      mode: 'paced',
      medianMs: 16.66,
      p95Ms: 16.81,
      hitches: 0,
      drawCalls: 228,
      meshInstances: 410,
      realLights: 6,
      gpuPassMs: 'unsupported',
      gpuFrameMs: 'unsupported',
      shadersBefore: 120,
      shadersAfter: 120,
      firstFrameMs: 2900.4,
    };
    const lines = formatTable([run, run]).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(`| ${REPORT_COLUMNS.join(' | ')} |`);
    expect(lines[1]).toMatch(/^\| ---( \| ---)* \|$/);
    expect(lines[2]).toBe(formatRow(run));
  });
});

describe('defaultMatrix', () => {
  const matrix = defaultMatrix();
  const envs = allEnvironments();

  it('records the 150-building city on both tiers in every Environment (Requirement 1.6)', () => {
    for (const tier of BENCH_TIERS) {
      const cells = matrix.filter((c) => c.city === 150 && c.tier === tier && c.event === undefined);
      expect(cells.length).toBeGreaterThan(0);
      for (const { time, weather } of envs) {
        expect(cells.some((c) => c.time === time && c.weather === weather)).toBe(true);
      }
    }
  });

  it('records the 50-building city on WebGL 2 (Requirement 7.3)', () => {
    const webgl2 = matrix.filter((c) => c.device === 'webgl2');
    expect(webgl2.some((c) => c.city === 50 && c.event === undefined)).toBe(true);
    expect(webgl2.every((c) => c.city === 50)).toBe(true);
  });
});
