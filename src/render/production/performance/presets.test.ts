// Production perf: measured quality presets
import { describe, expect, it } from 'vitest';
import { PRODUCTION_BUDGET } from '../perf';
import { diffPreset, leanReservePreset, shippedProductionPreset, summarizePreset, target45Preset } from './presets';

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
