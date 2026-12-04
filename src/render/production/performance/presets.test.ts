// Production perf: measured quality presets
import { describe, expect, it } from 'vitest';
import { PRODUCTION_BUDGET } from '../perf';
import {
  PRODUCTION_EVALUATION_PRESET_ID,
  PRODUCTION_SKY_HORIZON,
  diffPreset,
  leanReservePreset,
  previewPresetFor,
  production45Preset,
  productionPresets,
  shippedProductionPreset,
  srgbToLinear,
  summarizePreset,
  target45Preset,
} from './presets';
import { productionSkyHorizon, warmSkyRgbAtHeight } from '../integration/sky';

describe('target45Preset', () => {
  it('keeps the visual-contract items: TAA 0.75, bloom, sun shadows', () => {
    expect(target45Preset.taa.enabled).toBe(true);
    expect(target45Preset.taa.renderScale).toBe(0.75);
    expect(target45Preset.bloom.enabled).toBe(true);
    expect(target45Preset.sunShadows.enabled).toBe(true);
    expect(target45Preset.sunShadows.resolution).toBe(2048);
  });

  it('halves the light budget but never below the production budget', () => {
    expect(target45Preset.realLights).toBeLessThanOrEqual(8);
    expect(target45Preset.realLights).toBeGreaterThanOrEqual(6);
    expect(target45Preset.realLights).toBeGreaterThanOrEqual(PRODUCTION_BUDGET.realLights);
  });

  it('restores the fog the High tier already declares', () => {
    expect(target45Preset.volumetricFog).toEqual({
      enabled: true,
      scale: 0.35,
      steps: 8,
      localOmniLights: false,
    });
    expect(target45Preset.ssao.type).toBe('none');
  });
});

describe('production45Preset', () => {
  it('keeps the target45 render gating and adds only the horizon fog response', () => {
    expect(diffPreset(target45Preset, production45Preset)).toEqual([
      { knob: 'horizonFog', from: 'none', to: 'matched' },
    ]);
    expect(production45Preset.id).toBe(PRODUCTION_EVALUATION_PRESET_ID);
    expect(production45Preset.id).toBe('production45');
  });

  it('matches each light state fog to the authored sky horizon', () => {
    const fog = production45Preset.horizonFog;
    expect(fog).toBeDefined();
    if (fog === undefined) return;
    expect(fog.warm.horizon).toEqual(warmSkyRgbAtHeight(0));
    expect(fog.warm.horizon).toEqual(PRODUCTION_SKY_HORIZON.warm);
    expect(fog.neutral.horizon).toEqual(productionSkyHorizon('neutral'));
    expect(fog.warm.tint).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.warm));
    expect(fog.neutral.tint).toEqual(srgbToLinear(PRODUCTION_SKY_HORIZON.neutral));
    // Linear conversion darkens the authored byte values, never brightens them.
    const warmTint = fog.warm.tint;
    const neutralTint = fog.neutral.tint;
    for (let channel = 0; channel < 3; channel++) {
      expect(warmTint[channel]).toBeLessThanOrEqual((PRODUCTION_SKY_HORIZON.warm[channel] ?? 0) / 255);
      expect(neutralTint[channel]).toBeLessThanOrEqual((PRODUCTION_SKY_HORIZON.neutral[channel] ?? 0) / 255);
    }
  });

  it('is selectable only through the production preview and is not a default', () => {
    expect(productionPresets[PRODUCTION_EVALUATION_PRESET_ID]).toBe(production45Preset);
    expect(previewPresetFor('production', 'production45')).toBe(production45Preset);
    for (const source of ['auto', 'place', 'c2']) {
      expect(previewPresetFor(source, 'production45')).toBeNull();
    }
    expect(Object.hasOwn(productionPresets, 'shipped')).toBe(false);
    expect(Object.hasOwn(productionPresets, 'leanReserve')).toBe(false);
  });

  it('summarizes the same render gating under its own id', () => {
    expect(summarizePreset(production45Preset)).toBe(
      'production45: 8 lights, fog 0.35/8 spot-only, no SSAO, TAA 0.75, bloom, shadows 2048',
    );
  });
});

describe('diffPreset', () => {
  it('lists exactly the measured knobs from shipped to target45', () => {
    expect(diffPreset(shippedProductionPreset, target45Preset)).toEqual([
      { knob: 'realLights', from: 16, to: 8 },
      { knob: 'volumetricFog.scale', from: 0.5, to: 0.35 },
      { knob: 'volumetricFog.steps', from: 12, to: 8 },
      { knob: 'volumetricFog.localOmniLights', from: true, to: false },
      { knob: 'ssao.type', from: 'lighting', to: 'none' },
    ]);
  });

  it('does not touch TAA, bloom, sun shadows, or batching', () => {
    const knobs = diffPreset(shippedProductionPreset, target45Preset).map((change) => change.knob);
    expect(knobs.filter((knob) => /^(taa|bloom|sunShadows|batching)\./.test(knob))).toEqual([]);
  });

  it('returns only the render-scale knob for target45 to leanReserve', () => {
    expect(diffPreset(target45Preset, leanReservePreset)).toEqual([{ knob: 'taa.renderScale', from: 0.75, to: 0.6 }]);
  });

  it('returns nothing for identical presets', () => {
    expect(diffPreset(target45Preset, target45Preset)).toEqual([]);
  });
});

describe('summarizePreset', () => {
  it('is the stable one-line report form and names the light count', () => {
    const line = summarizePreset(target45Preset);
    expect(line).toBe('target45: 8 lights, fog 0.35/8 spot-only, no SSAO, TAA 0.75, bloom, shadows 2048');
    expect(line).toContain('8 lights');
    expect(summarizePreset(target45Preset)).toBe(line);
  });

  it('describes the shipped fog and SSAO state', () => {
    expect(summarizePreset(shippedProductionPreset)).toBe(
      'shipped: 16 lights, fog 0.5/12 local lights, SSAO 0.5, TAA 0.75, bloom, shadows 2048',
    );
  });
});
