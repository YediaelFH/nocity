import { describe, expect, it } from 'vitest';
import { TIMES_OF_DAY, WEATHERS } from '../environment';
import type { Quality } from '../tiers';
import { BENCH_VIEWS, SHOT_TIMES, SHOT_WEATHERS, shotList } from './shots';

const TIERS: readonly Quality[] = ['high', 'low'];

describe('shotList', () => {
  it('mirrors the environment lists', () => {
    expect(SHOT_TIMES).toEqual(TIMES_OF_DAY);
    expect(SHOT_WEATHERS).toEqual(WEATHERS);
  });

  for (const tier of TIERS) {
    describe(`tier ${tier}`, () => {
      const shots = shotList(tier);

      it('has 64 entries, all for this tier', () => {
        expect(shots).toHaveLength(64);
        expect(shots.every((s) => s.tier === tier)).toBe(true);
      });

      it('has unique, file-safe names', () => {
        const names = shots.map((s) => s.name);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      });

      it('covers every view in every Environment exactly once', () => {
        const keys = new Set(shots.map((s) => `${s.view}|${s.time}|${s.weather}`));
        expect(keys.size).toBe(64);
        for (const view of BENCH_VIEWS) {
          for (const time of TIMES_OF_DAY) {
            for (const weather of WEATHERS) {
              expect(keys.has(`${view}|${time}|${weather}`)).toBe(true);
            }
          }
        }
      });
    });
  }

  it('keeps names unique across tiers', () => {
    const names = TIERS.flatMap((tier) => shotList(tier).map((s) => s.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it('names a shot from its tier, view, time, and weather', () => {
    expect(shotList('high')).toContainEqual({
      tier: 'high',
      view: 'facade-beacon',
      time: 'dusk',
      weather: 'rain',
      name: 'high-facade-beacon-dusk-rain',
    });
  });
});
