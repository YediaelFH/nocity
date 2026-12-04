/**
 * Opt-in linear horizon fog tests (`place-visual` 5.39).
 *
 * Pure Vitest: the fake target exposes exactly the structural surface the
 * candidate uses (`scene.fog`, `frame.volumetricFog`, `onUpdate`), so these
 * tests prove the authored colour/range, the volumetric-off switch, the
 * no-op-until-called behaviour and the re-assertion after a Stage environment
 * rewrite without a graphics device. Individual examples are sufficient here:
 * the light states are a closed two-value set and the invariants are sampled
 * by the examples below.
 */
import { FOG_LINEAR, FOG_NONE } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import type { Stage } from '../../stage';
import { PRODUCTION_SKY_HORIZON } from '../performance/presets';
import type { CandidateHorizonFogTarget } from './previewAtmosphere';
import {
  applyCandidateHorizonFog,
  CANDIDATE_BLOOM,
  CANDIDATE_DUSK_HAZE,
  candidateHorizonRgb,
  HORIZON_FOG_RANGE,
} from './previewAtmosphere';

class FakeColor {
  r: number;
  g: number;
  b: number;
  setCalls = 0;

  constructor(r: number, g: number, b: number) {
    this.r = r;
    this.g = g;
    this.b = b;
  }

  set(r: number, g: number, b: number): this {
    this.r = r;
    this.g = g;
    this.b = b;
    this.setCalls++;
    return this;
  }
}

interface FakeTarget {
  readonly target: CandidateHorizonFogTarget;
  readonly fog: {
    type: string;
    color: FakeColor;
    start: number;
    end: number;
  };
  readonly frame: {
    readonly volumetricFog: {
      enabled: boolean;
      readonly scale: number;
      readonly steps: number;
      readonly localOmniLights: boolean;
    };
    readonly ssao: { type: string };
    readonly vignette: { intensity: number };
    readonly bloom: { intensity: number };
    readonly taa: { enabled: boolean };
    updateCalls: number;
    update(): void;
  };
  readonly listeners: (() => void)[];
}

function fakeTarget(): FakeTarget {
  const fog = {
    type: FOG_NONE as string,
    color: new FakeColor(0.1, 0.2, 0.3),
    start: 1,
    end: 1000,
  };
  const volumetricFog = { enabled: true, scale: 0.5, steps: 12, localOmniLights: true };
  const frame = {
    volumetricFog,
    ssao: { type: 'lighting' },
    vignette: { intensity: 0.24 },
    bloom: { intensity: 0.03 },
    taa: { enabled: true },
    updateCalls: 0,
    update(): void {
      this.updateCalls++;
    },
  };
  const listeners: (() => void)[] = [];
  const target: CandidateHorizonFogTarget = {
    app: { scene: { fog } },
    frame,
    onUpdate(listener): void {
      listeners.push(listener);
    },
  };
  return { target, fog, frame, listeners };
}

/** Replays the Stage environment pass, which rewrites the whole fog block. */
function rewriteEnvironment(fake: FakeTarget): void {
  fake.fog.type = FOG_NONE;
  fake.fog.color = new FakeColor(0.5, 0.44, 0.64);
  fake.fog.start = 1;
  fake.fog.end = 1000;
  fake.frame.volumetricFog.enabled = true;
  // Stage.applyQuality and applyEnvironment restore their own effect settings.
  fake.frame.ssao.type = 'lighting';
  fake.frame.vignette.intensity = 0.24;
  fake.frame.bloom.intensity = 0.03;
}

function runListeners(fake: FakeTarget): void {
  for (const listener of fake.listeners) listener();
}

const expectColor = (color: FakeColor, rgb: readonly [number, number, number]): void => {
  expect(color.r).toBeCloseTo(rgb[0] / 255, 12);
  expect(color.g).toBeCloseTo(rgb[1] / 255, 12);
  expect(color.b).toBeCloseTo(rgb[2] / 255, 12);
};

describe('applyCandidateHorizonFog', () => {
  it('does no work until it is explicitly called', () => {
    const fake = fakeTarget();

    expect(fake.listeners).toHaveLength(0);
    expect(fake.fog.type).toBe(FOG_NONE);
    expect(fake.fog.start).toBe(1);
    expect(fake.fog.end).toBe(1000);
    expect(fake.fog.color.setCalls).toBe(0);
    expect(fake.frame.volumetricFog.enabled).toBe(true);
    expect(fake.frame.ssao.type).toBe('lighting');
    expect(fake.frame.vignette.intensity).toBe(0.24);
    expect(fake.frame.updateCalls).toBe(0);
  });

  it('applies horizon-matched linear fog and disables the volumetric pass in warm light', () => {
    const fake = fakeTarget();

    applyCandidateHorizonFog(fake.target, 'warm');

    expect(fake.fog.type).toBe(FOG_LINEAR);
    expectColor(fake.fog.color, CANDIDATE_DUSK_HAZE.warm);
    expect(fake.fog.start).toBe(HORIZON_FOG_RANGE.start);
    expect(fake.fog.end).toBe(HORIZON_FOG_RANGE.end);
    expect(fake.frame.volumetricFog.enabled).toBe(false);
    expect(fake.frame.bloom.intensity).toBe(CANDIDATE_BLOOM);
    expect(fake.frame.updateCalls).toBe(1);
  });

  it('turns SSAO off and caps the vignette without touching unrelated settings', () => {
    const fake = fakeTarget();
    const { scale, steps, localOmniLights } = fake.frame.volumetricFog;
    const taa = fake.frame.taa.enabled;
    const bloom = fake.frame.bloom.intensity;

    applyCandidateHorizonFog(fake.target, 'neutral');

    expect(fake.frame.ssao.type).toBe('none');
    expect(fake.frame.vignette.intensity).toBe(0.2);
    expect(fake.frame.volumetricFog.scale).toBe(scale);
    expect(fake.frame.volumetricFog.steps).toBe(steps);
    expect(fake.frame.volumetricFog.localOmniLights).toBe(localOmniLights);
    expect(fake.frame.taa.enabled).toBe(taa);
    // 5.56 pins the warmer bloom to the warm state only.
    expect(fake.frame.bloom.intensity).toBe(bloom);
  });

  it('uses the authored neutral horizon without touching the rest of the shared settings', () => {
    const fake = fakeTarget();
    const { scale, steps, localOmniLights } = fake.frame.volumetricFog;
    const taa = fake.frame.taa.enabled;

    applyCandidateHorizonFog(fake.target, 'neutral');

    expectColor(fake.fog.color, PRODUCTION_SKY_HORIZON.neutral);
    // Only `enabled` changes; the preset's volumetric configuration stays put.
    expect(fake.frame.volumetricFog.scale).toBe(scale);
    expect(fake.frame.volumetricFog.steps).toBe(steps);
    expect(fake.frame.volumetricFog.localOmniLights).toBe(localOmniLights);
    expect(fake.frame.taa.enabled).toBe(taa);
  });

  it('writes the authored sRGB haze and lets PlayCanvas convert it once', () => {
    const fake = fakeTarget();

    applyCandidateHorizonFog(fake.target, 'warm');

    // 100 / 255 = 0.3922. If the candidate pre-linearised it, it would be much
    // lower and `setFogConstants()` would linearise it a second time.
    const doubleLinearised = ((100 / 255 + 0.055) / 1.055) ** 2.4;
    expect(fake.fog.color.r).toBeCloseTo(100 / 255, 12);
    expect(fake.fog.color.r).not.toBeCloseTo(doubleLinearised, 4);
  });

  it('re-asserts after the Stage environment rewrites the fog and effects', () => {
    const fake = fakeTarget();
    applyCandidateHorizonFog(fake.target, 'warm');
    expect(fake.listeners).toHaveLength(1);

    rewriteEnvironment(fake);
    expect(fake.fog.type).toBe(FOG_NONE);
    expect(fake.frame.volumetricFog.enabled).toBe(true);
    expect(fake.frame.ssao.type).toBe('lighting');
    expect(fake.frame.vignette.intensity).toBe(0.24);
    expect(fake.frame.bloom.intensity).toBe(0.03);

    runListeners(fake);

    expect(fake.fog.type).toBe(FOG_LINEAR);
    expectColor(fake.fog.color, CANDIDATE_DUSK_HAZE.warm);
    expect(fake.fog.start).toBe(HORIZON_FOG_RANGE.start);
    expect(fake.fog.end).toBe(HORIZON_FOG_RANGE.end);
    expect(fake.frame.volumetricFog.enabled).toBe(false);
    expect(fake.frame.ssao.type).toBe('none');
    expect(fake.frame.vignette.intensity).toBe(0.2);
    expect(fake.frame.bloom.intensity).toBe(CANDIDATE_BLOOM);
  });

  it('retargets one listener instead of stacking a second when the light changes', () => {
    const fake = fakeTarget();
    applyCandidateHorizonFog(fake.target, 'warm');
    applyCandidateHorizonFog(fake.target, 'neutral');

    expect(fake.listeners).toHaveLength(1);
    expectColor(fake.fog.color, PRODUCTION_SKY_HORIZON.neutral);

    rewriteEnvironment(fake);
    runListeners(fake);

    expectColor(fake.fog.color, PRODUCTION_SKY_HORIZON.neutral);
  });

  it('is idempotent when the same light is applied again', () => {
    const fake = fakeTarget();
    applyCandidateHorizonFog(fake.target, 'warm');
    expect(fake.fog.color.setCalls).toBe(1);
    expect(fake.frame.updateCalls).toBe(1);

    applyCandidateHorizonFog(fake.target, 'warm');
    expect(fake.listeners).toHaveLength(1);
    expect(fake.fog.color.setCalls).toBe(1);
    expect(fake.frame.updateCalls).toBe(1);

    // A tick with no environment rewrite does not rewrite or update anything.
    runListeners(fake);
    expect(fake.fog.color.setCalls).toBe(1);
    expect(fake.frame.updateCalls).toBe(1);
  });

  it('keeps the near district out of the fog and lets the far layers stay readable', () => {
    // The matched anchors are 30-45 m from the place; the furthest enclosure
    // corner is about 125 m from the Overview. 5.56 pulls the near stop in so
    // fog starts at the furthest anchor, and the far corner sits just over
    // half-hazed: still readable, not a hard card and not near saturation.
    expect(HORIZON_FOG_RANGE.start).toBe(45);
    expect(HORIZON_FOG_RANGE.end).toBe(190);
    const farCorner = 125;
    const farHaze = (farCorner - HORIZON_FOG_RANGE.start) / (HORIZON_FOG_RANGE.end - HORIZON_FOG_RANGE.start);
    expect(farHaze).toBeGreaterThan(0.2);
    expect(farHaze).toBeLessThan(0.6);
    expect(HORIZON_FOG_RANGE.end).toBeGreaterThan(HORIZON_FOG_RANGE.start);
    expect(Number.isFinite(HORIZON_FOG_RANGE.start)).toBe(true);
    expect(Number.isFinite(HORIZON_FOG_RANGE.end)).toBe(true);
    expect(candidateHorizonRgb('warm')).toEqual(CANDIDATE_DUSK_HAZE.warm);
    expect(candidateHorizonRgb('neutral')).toEqual(PRODUCTION_SKY_HORIZON.neutral);
    // The warm haze is violet-grey, darker than the sky it sits behind.
    expect(CANDIDATE_DUSK_HAZE.warm[2]).toBeGreaterThan(CANDIDATE_DUSK_HAZE.warm[0]);
    expect(CANDIDATE_DUSK_HAZE.warm[0]).toBeGreaterThan(CANDIDATE_DUSK_HAZE.warm[1]);
  });

  it('is directly usable with the shared Stage type', () => {
    const stageSatisfiesTarget: Stage extends CandidateHorizonFogTarget ? true : never = true;
    expect(stageSatisfiesTarget).toBe(true);
  });
});
