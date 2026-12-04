// Production perf: reversible target45 preview wiring (Requirement 5.7)
import { describe, expect, it } from 'vitest';
import {
  PRODUCTION_SKY_HORIZON,
  applyProductionPreset,
  previewPresetFor,
  production45Preset,
  readProductionRenderSettings,
  srgbToLinear,
  target45Preset,
} from './presets';
import type { ProductionRenderTarget } from './presets';

interface Harness {
  readonly target: ProductionRenderTarget;
  readonly budgets: number[];
  readonly updates: () => number;
  readonly tick: () => void;
  readonly fogTint: () => readonly [number, number, number];
  readonly fogAmbient: () => readonly [number, number, number];
  readonly fogAmbientIntensity: () => number | undefined;
}

/** The shipped High-tier stage state, with only the public surface the preset uses. */
function harness(time = 'dusk'): Harness {
  let budget = 16;
  let updates = 0;
  const budgets: number[] = [];
  const listeners: ((dt: number) => void)[] = [];
  let tint: [number, number, number] = [0.6, 0.53, 0.58];
  let ambient: [number, number, number] = [0.6, 0.53, 0.58];
  let ambientIntensity: number | undefined = 0.1;
  const target: ProductionRenderTarget = {
    lamps: {
      get budget() {
        return budget;
      },
      setBudget(value: number) {
        budget = value;
        budgets.push(value);
      },
    },
    env: { time },
    onUpdate(listener) {
      listeners.push(listener);
    },
    frame: {
      volumetricFog: {
        enabled: true,
        scale: 0.5,
        steps: 12,
        localOmniLights: true,
        localSpotLights: true,
        tint: {
          get r() {
            return tint[0];
          },
          get g() {
            return tint[1];
          },
          get b() {
            return tint[2];
          },
          set(r, g, b) {
            tint = [r, g, b];
          },
        },
        ambientColor: {
          get r() {
            return ambient[0];
          },
          get g() {
            return ambient[1];
          },
          get b() {
            return ambient[2];
          },
          set(r, g, b) {
            ambient = [r, g, b];
          },
        },
        get ambientIntensity() {
          return ambientIntensity;
        },
        set ambientIntensity(value: number | undefined) {
          ambientIntensity = value;
        },
      },
      ssao: { type: 'lighting', scale: 0.5 },
      taa: { enabled: true },
      rendering: { renderTargetScale: 0.75, sharpness: 0.5 },
      bloom: { intensity: 0.03 },
      update() {
        updates += 1;
      },
    },
    sun: { light: { castShadows: true } },
  };
  return {
    target,
    budgets,
    updates: () => updates,
    tick: () => {
      for (const listener of listeners) listener(1 / 60);
    },
    fogTint: () => tint,
    fogAmbient: () => ambient,
    fogAmbientIntensity: () => ambientIntensity,
  };
}

describe('previewPresetFor', () => {
  it('accepts target45 only on the production source', () => {
    expect(previewPresetFor('production', 'target45')).toBe(target45Preset);
    expect(previewPresetFor('production', 'production45')).toBe(production45Preset);
  });

  it('ignores the flag on auto, place, and c2 sources', () => {
    for (const source of ['auto', 'place', 'c2']) {
      expect(previewPresetFor(source, 'target45')).toBeNull();
    }
  });

  it('leaves unflagged production unchanged for no, empty, or unknown values', () => {
    for (const value of [null, '', 'shipped', 'TARGET45', 'target45x', 'leanReserve']) {
      expect(previewPresetFor('production', value)).toBeNull();
    }
  });
});

describe('applyProductionPreset', () => {
  it('caps the pooled budget and applies the fog and SSAO knobs through the public Stage', () => {
    const { target, budgets, updates } = harness();
    const applied = applyProductionPreset(target, target45Preset);

    expect(budgets).toEqual([target45Preset.realLights]);
    expect(target.frame.volumetricFog).toMatchObject({
      enabled: true,
      scale: 0.35,
      steps: 8,
      localOmniLights: false,
      localSpotLights: true,
    });
    expect(target.frame.ssao.type).toBe('none');
    expect(target.frame.ssao.scale).toBe(0.5);
    expect(updates()).toBe(1);
    expect(applied.id).toBe('target45');
    expect(applied.realLights).toBe(8);
  });

  it('preserves TAA, render scale, bloom, and sun-shadow semantics', () => {
    const { target } = harness();
    applyProductionPreset(target, target45Preset);

    expect(target.frame.taa.enabled).toBe(true);
    expect(target.frame.rendering).toEqual({ renderTargetScale: 0.75, sharpness: 0.5 });
    expect(target.frame.bloom.intensity).toBe(0.03);
    expect(target.sun.light?.castShadows).toBe(true);
  });

  it('reports the live runtime settings for verification', () => {
    const { target } = harness();
    applyProductionPreset(target, target45Preset);
    const runtime = readProductionRenderSettings(target);

    expect(runtime.realLights).toBe(8);
    expect(runtime.volumetricFog).toEqual({
      enabled: true,
      scale: 0.35,
      steps: 8,
      localOmniLights: false,
      localSpotLights: true,
    });
    expect(runtime.ssao).toEqual({ type: 'none', scale: 0.5 });
    expect(runtime.taa).toEqual({ enabled: true, renderScale: 0.75, sharpness: 0.5 });
    expect(runtime.bloom.enabled).toBe(true);
    expect(runtime.sunShadows.enabled).toBe(true);
  });

  it('applies the evaluation preset through the same public Stage knobs', () => {
    const { target, budgets, tick, fogTint, fogAmbient, fogAmbientIntensity } = harness('dusk');
    const applied = applyProductionPreset(target, production45Preset);
    const runtime = readProductionRenderSettings(target);

    expect(budgets).toEqual([8]);
    expect(applied.id).toBe('production45');
    expect(runtime.realLights).toBe(8);
    expect(runtime.volumetricFog).toEqual({
      enabled: true,
      scale: 0.35,
      steps: 8,
      localOmniLights: false,
      localSpotLights: true,
    });
    expect(runtime.ssao.type).toBe('none');
    expect(runtime.taa).toEqual({ enabled: true, renderScale: 0.75, sharpness: 0.5 });
    expect(runtime.sunShadows.enabled).toBe(true);
    expect(fogTint()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.warm));
    expect(fogAmbient()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.warm));
    expect(fogAmbientIntensity()).toBe(0.1);
    expect(applied.horizonFog?.horizon).toEqual(PRODUCTION_SKY_HORIZON.warm);

    // Stage.applyEnvironment rewrites the fog from the env on its first frame;
    // the registered listener must restore the matched horizon afterwards.
    target.frame.volumetricFog.tint?.set(0.6, 0.53, 0.58);
    target.frame.volumetricFog.ambientColor?.set(0.6, 0.53, 0.58);
    tick();
    expect(fogTint()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.warm));
    expect(fogAmbient()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.warm));
  });

  it('selects the neutral horizon for the midday state and leaves target45 fog untouched', () => {
    const neutral = harness('midday');
    applyProductionPreset(neutral.target, production45Preset);
    expect(neutral.fogTint()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.neutral));
    expect(neutral.fogAmbient()).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.neutral));

    const plain = harness('dusk');
    const shippedTint = plain.fogTint();
    applyProductionPreset(plain.target, target45Preset);
    expect(plain.fogTint()).toEqual(shippedTint);
    expect(plain.fogAmbientIntensity()).toBe(0.1);
  });
});

describe('unflagged parity', () => {
  it('reads the shipped High-tier state without applying a preset', () => {
    const { target, budgets } = harness();
    const runtime = readProductionRenderSettings(target);

    expect(budgets).toEqual([]);
    expect(runtime.realLights).toBe(16);
    expect(runtime.volumetricFog).toEqual({
      enabled: true,
      scale: 0.5,
      steps: 12,
      localOmniLights: true,
      localSpotLights: true,
    });
    expect(runtime.ssao.type).toBe('lighting');
    expect(runtime.taa).toEqual({ enabled: true, renderScale: 0.75, sharpness: 0.5 });
    expect(runtime.bloom.enabled).toBe(true);
    expect(runtime.sunShadows.enabled).toBe(true);
  });
});
