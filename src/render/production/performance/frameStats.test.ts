// Production perf: frame statistics and pacing verdict
import { describe, expect, it } from 'vitest';
import { HD520_BUDGET } from '../../slice/c2/perf';
import { PRODUCTION_BUDGET, classifyPacing } from '../perf';
import { framesAtOrBelow, hitchCount, percentile, summarizeIntervals, vsyncMissRate } from './frameStats';
import { AB_VARIANTS, PRODUCTION_TARGETS, variantsForTarget } from './matrix';

/** A 300-sample mixture of 200 short (16.7 ms) and 100 long (33.3 ms) frames. */
function mixture(): number[] {
  return [...Array.from({ length: 200 }, () => 16.7), ...Array.from({ length: 100 }, () => 33.3)];
}

describe('percentile (nearest rank)', () => {
  it('selects sorted[ceil(p * n) - 1]', () => {
    const sorted = [1, 2, 3, 4, 5];
    expect(percentile(sorted, 0.5)).toBe(3);
    expect(percentile(sorted, 0.95)).toBe(5);
    expect(percentile(sorted, 0.25)).toBe(2);
    expect(percentile(sorted, 0.01)).toBe(1);
  });

  it('clamps to the single element and reports no data as NaN', () => {
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.5)).toBeNaN();
  });
});

describe('summarizeIntervals', () => {
  it('summarizes a 16.7 / 33.3 ms mixture in ms and fps', () => {
    const summary = summarizeIntervals(mixture());
    expect(summary.count).toBe(300);
    expect(summary.totalMs).toBeCloseTo(6670, 6);
    expect(summary.ms.median).toBe(16.7);
    expect(summary.ms.p95).toBe(33.3);
    expect(summary.ms.mean).toBeCloseTo(22.2333, 3);
    expect(summary.ms.min).toBe(16.7);
    expect(summary.ms.max).toBe(33.3);
    // fps is derived from the ms statistics, so mean fps is 1000 / mean(ms).
    expect(summary.fps.median).toBeCloseTo(59.88, 1);
    expect(summary.fps.p95).toBeCloseTo(30.03, 1);
    expect(summary.fps.mean).toBeCloseTo(44.98, 1);
    expect(summary.fps.min).toBeCloseTo(30.03, 1);
    expect(summary.fps.max).toBeCloseTo(59.88, 1);
  });

  it('handles a single sample and empty input without inventing values', () => {
    const one = summarizeIntervals([16.7]);
    expect(one.count).toBe(1);
    expect(one.ms.median).toBe(16.7);
    expect(one.ms.p95).toBe(16.7);
    expect(one.ms.mean).toBe(16.7);

    const none = summarizeIntervals([]);
    expect(none.count).toBe(0);
    expect(none.totalMs).toBe(0);
    expect(none.ms.median).toBeNaN();
    expect(none.ms.p95).toBeNaN();
    expect(none.ms.mean).toBeNaN();
    expect(none.fps.mean).toBeNaN();
  });

  it('does not mutate the input order', () => {
    const input = [33.3, 16.7, 16.7];
    summarizeIntervals(input);
    expect(input).toEqual([33.3, 16.7, 16.7]);
  });
});

describe('hitchCount', () => {
  it('counts only intervals strictly above the 50 ms hitch threshold', () => {
    expect(hitchCount([49.9, 50, 50.1, 33.3], 50)).toBe(1);
    expect(hitchCount([50, 50, 50], 50)).toBe(0);
    expect(hitchCount([], 50)).toBe(0);
  });
});

describe('vsyncMissRate', () => {
  it('counts intervals above 1.5 vsync periods at the default 60 Hz budget', () => {
    expect(vsyncMissRate([16.7, 16.7, 33.3, 50])).toBeCloseTo(0.5, 6);
    // Exactly 25.0 ms is not a miss: the deadline is 1000/60 * 1.5 ≈ 25.000000000000004.
    expect(vsyncMissRate([25])).toBe(0);
    expect(vsyncMissRate([16.7])).toBe(0);
  });

  it('accepts a custom expected period and reports empty input as NaN', () => {
    expect(vsyncMissRate([15, 15.1], 10)).toBe(0.5);
    expect(vsyncMissRate([], 10)).toBeNaN();
  });
});

describe('framesAtOrBelow', () => {
  it('counts intervals at or below the threshold', () => {
    expect(framesAtOrBelow([16.7, 22.2, 22.3, 33.3], 22.2)).toBe(2);
    expect(framesAtOrBelow([], 22.2)).toBe(0);
  });
});

describe('PRODUCTION_BUDGET', () => {
  it('keeps the C2 budget vocabulary instead of restating different numbers', () => {
    expect(PRODUCTION_BUDGET.targetFps).toBe(HD520_BUDGET.targetFps);
    expect(PRODUCTION_BUDGET.realLights).toBe(HD520_BUDGET.realLights);
    expect(PRODUCTION_BUDGET.shadowResolution).toBe(HD520_BUDGET.shadowResolution);
    expect(PRODUCTION_BUDGET.drawCalls).toBe(HD520_BUDGET.drawCalls);
    expect(PRODUCTION_BUDGET.triangles).toBe(HD520_BUDGET.triangles);
    expect(PRODUCTION_BUDGET.frameMs).toBeCloseTo(16.6667, 3);
    expect(PRODUCTION_BUDGET.p95Ms).toBe(33.6);
  });
});

describe('classifyPacing', () => {
  it('reports stable-60 when the p95 sits at the vsync cadence', () => {
    const result = classifyPacing({ ms: { p95: 16.7 }, fps: { mean: 59.9 }, hitches: 0, vsyncMissRate: 0 }, 300);
    expect(result.verdict).toBe('stable-60');
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('reports stable-45 for a one-vsync tail within the hitch allowance', () => {
    const result = classifyPacing({ ms: { p95: 33.3 }, fps: { mean: 45.4 }, hitches: 3, vsyncMissRate: 0.34 }, 300);
    expect(result.verdict).toBe('stable-45');
  });

  it('reports unstable when the p95 or hitch count breaks the 45 fps window', () => {
    const p95 = classifyPacing({ ms: { p95: 40 }, fps: { mean: 48 }, hitches: 1, vsyncMissRate: 0.4 }, 300);
    expect(p95.verdict).toBe('unstable');

    const hitches = classifyPacing({ ms: { p95: 33.3 }, fps: { mean: 46 }, hitches: 4, vsyncMissRate: 0.3 }, 300);
    expect(hitches.verdict).toBe('unstable');
  });

  it('accepts a one-vsync tail at the observed 16.8 ms quantum as stable-45', () => {
    const intervals = [...Array.from({ length: 210 }, () => 16.7), ...Array.from({ length: 90 }, () => 33.5)];
    const summary = summarizeIntervals(intervals);
    const hitches = hitchCount(intervals, PRODUCTION_BUDGET.hitchMs);
    const missRate = vsyncMissRate(intervals, PRODUCTION_BUDGET.frameMs);
    expect(summary.ms.p95).toBe(33.5);
    expect(summary.fps.mean).toBeCloseTo(46.0, 1);
    expect(hitches).toBe(0);
    expect(classifyPacing({ ...summary, hitches, vsyncMissRate: missRate }, summary.count).verdict).toBe('stable-45');
  });

  it('does not let the relax swallow a two-vsync tail when the mean is below 45 fps', () => {
    const intervals = [...Array.from({ length: 180 }, () => 16.7), ...Array.from({ length: 120 }, () => 50.1)];
    const summary = summarizeIntervals(intervals);
    const hitches = hitchCount(intervals, PRODUCTION_BUDGET.hitchMs);
    const missRate = vsyncMissRate(intervals, PRODUCTION_BUDGET.frameMs);
    expect(summary.ms.p95).toBe(50.1);
    expect(summary.fps.mean).toBeCloseTo(33.3, 1);
    const result = classifyPacing({ ...summary, hitches, vsyncMissRate: missRate }, summary.count);
    expect(result.verdict).toBe('over');
    expect(result.verdict).not.toBe('stable-45');
  });

  it('classifies a two-vsync p95 above 45 fps mean as unstable, not stable-45', () => {
    const intervals = [...Array.from({ length: 284 }, () => 16.7), ...Array.from({ length: 16 }, () => 50.1)];
    const summary = summarizeIntervals(intervals);
    const hitches = hitchCount(intervals, PRODUCTION_BUDGET.hitchMs);
    const missRate = vsyncMissRate(intervals, PRODUCTION_BUDGET.frameMs);
    expect(summary.ms.p95).toBe(50.1);
    expect(summary.fps.mean).toBeGreaterThan(45);
    expect(classifyPacing({ ...summary, hitches, vsyncMissRate: missRate }, summary.count).verdict).toBe('unstable');
  });

  it('scales the hitch allowance with the sample count', () => {
    const sample = { ms: { p95: 33.3 }, fps: { mean: 46 }, vsyncMissRate: 0.3 };
    expect(classifyPacing({ ...sample, hitches: 1 }, 100).verdict).toBe('stable-45');
    expect(classifyPacing({ ...sample, hitches: 2 }, 100).verdict).toBe('unstable');
  });

  it('reports over when the mean frame rate is below 45 fps', () => {
    const result = classifyPacing({ ms: { p95: 20 }, fps: { mean: 38 }, hitches: 0, vsyncMissRate: 0.1 }, 300);
    expect(result.verdict).toBe('over');
    expect(result.reasons.join(' ')).toContain('38.00 fps');
  });

  it('reports unstable, not a fabricated verdict, for an empty sample', () => {
    const result = classifyPacing(
      { ms: { p95: Number.NaN }, fps: { mean: Number.NaN }, hitches: 0, vsyncMissRate: Number.NaN },
      0,
    );
    expect(result.verdict).toBe('unstable');
    expect(result.reasons.join(' ')).toContain('no usable samples');
  });
});

describe('production matrix', () => {
  const base = 'http://127.0.0.1:5173/nocity/';

  it('lists the four default targets in order', () => {
    expect(PRODUCTION_TARGETS.map((target) => target.id)).toEqual([
      'production-overview',
      'production-street',
      'c2-warm',
      'c2-neutral',
    ]);
  });

  it('builds the production route with the place contract', () => {
    const overview = PRODUCTION_TARGETS[0]!;
    const url = new URL(overview.url(base));
    expect(url.pathname).toBe('/nocity/');
    expect(url.searchParams.has('place')).toBe(true);
    expect(url.searchParams.get('device')).toBe('webgl2');
    expect(url.searchParams.get('time')).toBe('dusk');
    expect(url.searchParams.get('weather')).toBe('clear');
    expect(url.searchParams.get('quality')).toBe('high');
    expect(url.searchParams.get('fixture')).toBe('notes');
    expect(url.searchParams.has('off')).toBe(false);
  });

  it('applies an A/B switch and the quality override to the street anchor', () => {
    const street = PRODUCTION_TARGETS[1]!;
    const lightsOff = AB_VARIANTS.find((variant) => variant.id === 'off-lights')!;
    expect(new URL(street.url(base, lightsOff)).searchParams.get('off')).toBe('lights');

    const low = AB_VARIANTS.find((variant) => variant.id === 'quality-low')!;
    const lowUrl = new URL(street.url(base, low));
    expect(lowUrl.searchParams.get('quality')).toBe('low');
    expect(lowUrl.searchParams.has('off')).toBe(false);
  });

  it('builds the C2 slice route with its light state', () => {
    const warm = PRODUCTION_TARGETS[2]!;
    const url = new URL(warm.url(base));
    expect(url.pathname).toBe('/nocity/slice.html');
    expect(url.searchParams.get('approach')).toBe('C2');
    expect(url.searchParams.get('light')).toBe('warm');
    expect(url.searchParams.get('device')).toBe('webgl2');
    expect(url.searchParams.get('view')).toBe('gameplay');
  });

  it('never sends a production-only quality override to the C2 slice', () => {
    const c2 = PRODUCTION_TARGETS[2]!;
    const production = PRODUCTION_TARGETS[1]!;
    const c2Variants = variantsForTarget(c2);
    expect(c2Variants.some((variant) => variant.quality !== null)).toBe(false);
    expect(c2Variants.length).toBe(AB_VARIANTS.length - 1);
    expect(variantsForTarget(production).length).toBe(AB_VARIANTS.length);
  });
});
