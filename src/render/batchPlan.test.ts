import { describe, expect, it } from 'vitest';
import { BEACON_BEAM_HEIGHT, ROOF_MAX_HEIGHT } from '../core/kit/constants';
import {
  BATCH_LEVELS,
  DETAIL_LEVELS,
  DISTRICT_BATCH_SIZE,
  batchGroupName,
  detailFor,
  duplicates,
  isUnbatched,
  levelShown,
} from './batchPlan';
import { BLOCK_X, BLOCK_Z, STREET } from './layout';
import { TIERS } from './tiers';

describe('batch plan: group size', () => {
  // Requirement 6.3: one district's meshes of one material fit in one batch.
  it('covers the district block plus a street on each side', () => {
    expect(DISTRICT_BATCH_SIZE).toBeGreaterThanOrEqual(BLOCK_X + 2 * STREET);
    expect(DISTRICT_BATCH_SIZE).toBeGreaterThanOrEqual(BLOCK_Z + 2 * STREET);
  });
  it('covers a 12-floor building with roof and beacon beam', () => {
    const tallest = 12 * 1.3 + ROOF_MAX_HEIGHT + BEACON_BEAM_HEIGHT + 1;
    expect(DISTRICT_BATCH_SIZE).toBeGreaterThanOrEqual(tallest);
  });
});

describe('batch plan: group names', () => {
  it('names one group per district and detail level', () => {
    const names = ['Work', 'Life', 'Learn'].flatMap((d) => DETAIL_LEVELS.map((l) => batchGroupName(d, l)));
    expect(new Set(names).size).toBe(6);
  });
  it('adds a shared and a close-up group per district', () => {
    expect(BATCH_LEVELS).toEqual([...DETAIL_LEVELS, 'shared', 'close-up']);
    const names = ['Work', 'Life'].flatMap((d) => BATCH_LEVELS.map((l) => batchGroupName(d, l)));
    expect(new Set(names).size).toBe(8);
  });
});

describe('batch plan: shown levels', () => {
  it('shows exactly one detail level', () => {
    for (const detail of DETAIL_LEVELS) {
      for (const closeUp of [false, true]) {
        expect(DETAIL_LEVELS.filter((level) => levelShown(level, detail, closeUp))).toEqual([detail]);
      }
    }
  });
  it('always shows shared props and shows close-up props only when close', () => {
    for (const detail of DETAIL_LEVELS) {
      expect(levelShown('shared', detail, false)).toBe(true);
      expect(levelShown('shared', detail, true)).toBe(true);
      expect(levelShown('close-up', detail, false)).toBe(false);
      expect(levelShown('close-up', detail, true)).toBe(true);
    }
  });
});

describe('batch plan: detail level', () => {
  it('always shows high detail on the high tier', () => {
    for (const distance of [0, 29.9, 30, 220, 1e6]) expect(detailFor(TIERS.high, distance)).toBe('high');
  });
  it('shows low detail from the low tier distance on', () => {
    expect(detailFor(TIERS.low, 29.9)).toBe('high');
    expect(detailFor(TIERS.low, TIERS.low.lowDetailFromDistance)).toBe('low');
    expect(detailFor(TIERS.low, 220)).toBe('low');
  });
});

describe('batch plan: unbatched entities', () => {
  it.each(['work-orders:high:sign', 'fake-shadow', 'puddle-3', 'ground:street', 'lamps', 'pool-spot-0', 'rain'])(
    'keeps %s unbatched',
    (name) => expect(isUnbatched(name)).toBe(true),
  );
  it.each(['work-orders:high', 'work-orders:low', 'ground:sidewalk', 'lane', 'park', 'street-lamps', 'signal'])(
    'batches %s',
    (name) => expect(isUnbatched(name)).toBe(false),
  );
});

describe('batch plan: split check', () => {
  it('lists each repeated item once', () => {
    expect(duplicates(['a', 'b', 'a', 'c', 'a', 'b'])).toEqual(['a', 'b']);
  });
  it('finds nothing when every item is unique', () => {
    expect(duplicates(['a', 'b', 'c'])).toEqual([]);
  });
});
