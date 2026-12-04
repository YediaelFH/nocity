import { describe, expect, it } from 'vitest';
import { CAFE_BAY_WIDTH, NEIGHBOUR_VARIANTS, cafeGrowthPlan } from './growth';

const area = (s: { x0: number; x1: number; z0: number; z1: number }): number =>
  (s.x1 - s.x0) * (s.z1 - s.z0);

describe('C2 growth data', () => {
  // Requirement: two distinct neighbour massing specs, the right one lower and set back.
  it('gives the neighbours distinct, positive footprints, with the right corner lower and set back', () => {
    const { left, right } = NEIGHBOUR_VARIANTS;

    for (const spec of [left, right]) {
      expect(spec.x1).toBeGreaterThan(spec.x0);
      expect(spec.z1).toBeGreaterThan(spec.z0);
      expect(area(spec)).toBeGreaterThan(0);
    }
    expect(area(left)).not.toBeCloseTo(area(right), 5);

    expect(right.eave).toBeLessThan(left.eave);
    expect(right.ridge).toBeLessThan(left.ridge);
    // The right corner sits further back from the z=0 façade line.
    expect(right.z1).toBeLessThan(left.z1);
    expect(right.storeys).toBeLessThan(left.storeys);
  });

  // Requirement: the frontage growth plan is a pure, one-bay-per-entry sequence.
  it('plans an empty frontage for 0 bays and strictly increasing bays for 2', () => {
    expect(cafeGrowthPlan(0)).toEqual([]);

    const bays = cafeGrowthPlan(2);
    expect(bays).toHaveLength(2);
    for (const bay of bays) {
      expect(bay.width).toBeGreaterThan(0);
      expect(bay.width).toBeCloseTo(CAFE_BAY_WIDTH, 10);
    }
    expect(bays[1]!.x).toBeGreaterThan(bays[0]!.x);
  });

  // Requirement: growth is deterministic and does not mutate the spec it reads.
  it('is deterministic and leaves the neighbour specs untouched', () => {
    const before = structuredClone(NEIGHBOUR_VARIANTS);
    const first = cafeGrowthPlan(4);
    const second = cafeGrowthPlan(4);
    expect(first).toEqual(second);
    expect(NEIGHBOUR_VARIANTS).toEqual(before);

    const mutated = [...first];
    mutated[0]!.x = 999;
    expect(cafeGrowthPlan(4)[0]!.x).toBe(first[1]!.x - CAFE_BAY_WIDTH);
  });
});
