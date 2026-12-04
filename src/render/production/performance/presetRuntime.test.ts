// Production perf: reversible target45 preview wiring (Requirement 5.7)
import { describe, expect, it } from 'vitest';
import { applyProductionPreset, previewPresetFor, readProductionRenderSettings, target45Preset } from './presets';
import type { ProductionRenderTarget } from './presets';

interface Harness {
  readonly target: ProductionRenderTarget;
  readonly budgets: number[];
  readonly updates: () => number;
}

/** The shipped High-tier stage state, with only the public surface the preset uses. */
function harness(): Harness {
  let budget = 16;
  let updates = 0;
  const budgets: number[] = [];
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
    frame: {
      volumetricFog: { enabled: true, scale: 0.5, steps: 12, localOmniLights: true, localSpotLights: true },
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
  return { target, budgets, updates: () => updates };
}

describe('previewPresetFor', () => {
  it('accepts target45 only on the production source', () => {
    expect(previewPresetFor('production', 'target45')).toBe(target45Preset);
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
    expect(target.frame.volumetricFog).toEqual({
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
