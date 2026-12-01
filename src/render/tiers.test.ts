import { describe, expect, it } from 'vitest';
import { TIERS, type Quality } from './tiers';

const QUALITIES: readonly Quality[] = ['high', 'low'];

describe('tier settings: device', () => {
  // Requirement 6.5: the pixel ratio is never above 2.
  it.each(QUALITIES)('caps the pixel ratio at 2 or less on the %s tier', (quality) => {
    expect(TIERS[quality].pixelRatioCap).toBeLessThanOrEqual(2);
  });
});

describe('tier settings: shadows', () => {
  // Requirement 3.3: sun shadows on high, soft fake shadows on low.
  it('renders sun shadows on the high tier', () => {
    expect(TIERS.high.sunShadows).toBe(true);
  });

  it('renders blob shadows on the low tier', () => {
    expect(TIERS.low.blobShadows).toBe(true);
  });
});

describe('tier settings: light pool', () => {
  // Requirement 5.1: Real_Light_Budget per tier.
  it('pools 16 real lights on the high tier', () => {
    expect(TIERS.high.realLightBudget).toBe(16);
  });

  it('pools 6 real lights on the low tier', () => {
    expect(TIERS.low.realLightBudget).toBe(6);
  });
});
