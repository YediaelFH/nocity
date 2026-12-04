// Place visual 5.3: opt-in City2 preview comparison URLs (Requirement 5.8)
import { describe, expect, it } from 'vitest';
import {
  AB_VARIANTS,
  CITY2_PRESET_VARIANT,
  CITY2_TARGET_IDS,
  CITY2_TARGETS,
  MATRIX_TARGET_IDS,
  PRODUCTION_TARGETS,
  variantsForTarget,
} from './matrix';

const BASE = 'http://127.0.0.1:5173/nocity/';

function target(id: string) {
  const found = CITY2_TARGETS.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`missing target ${id}`);
  return found;
}

describe('city2 preview URLs', () => {
  it('builds the unflagged production preview URL with no preset parameter', () => {
    expect(target('city2-street-warm').url(BASE)).toBe(
      'http://127.0.0.1:5173/nocity/?city2&source=production&light=warm&device=webgl2',
    );
  });

  it('selects target45 through the URL, never the inspector', () => {
    expect(target('city2-street-warm').url(BASE, CITY2_PRESET_VARIANT)).toBe(
      'http://127.0.0.1:5173/nocity/?city2&source=production&light=warm&device=webgl2&preset=target45',
    );
  });

  it('keeps neutral and warm light as separate URL configurations', () => {
    expect(target('city2-street-neutral').url(BASE)).toContain('light=neutral');
    expect(target('city2-overview-neutral').url(BASE, CITY2_PRESET_VARIANT)).toBe(
      'http://127.0.0.1:5173/nocity/?city2&source=production&light=neutral&device=webgl2&preset=target45',
    );
  });

  it('retains an explicit base path', () => {
    const nested = 'http://127.0.0.1:5173/app/';
    expect(target('city2-overview-warm').url(nested)).toBe(
      'http://127.0.0.1:5173/app/?city2&source=production&light=warm&device=webgl2',
    );
  });
});

describe('city2 comparison targets', () => {
  it('covers street and overview in both lights', () => {
    expect(CITY2_TARGET_IDS).toEqual([
      'city2-street-warm',
      'city2-street-neutral',
      'city2-overview-warm',
      'city2-overview-neutral',
    ]);
    expect(new Set(CITY2_TARGET_IDS).size).toBe(CITY2_TARGET_IDS.length);
  });

  it('uses the runtime anchor contract and city2 readiness for every target', () => {
    for (const entry of CITY2_TARGETS) {
      expect(entry.suite).toBe('city2');
      expect(entry.readiness).toBe('city2');
      expect(['street', 'overview']).toContain(entry.anchor);
      expect(['warm', 'neutral']).toContain(entry.light);
    }
  });

  it('uses one URL per light and applies the anchor at runtime', () => {
    expect(target('city2-street-warm').url(BASE)).toBe(target('city2-overview-warm').url(BASE));
    expect(target('city2-street-neutral').url(BASE)).not.toBe(target('city2-street-warm').url(BASE));
    expect(new Set(CITY2_TARGETS.map((entry) => entry.url(BASE))).size).toBe(2);
  });

  it('defines one URL-selected variant for the preset side', () => {
    expect(CITY2_PRESET_VARIANT).toMatchObject({
      id: 'preset-target45',
      off: [],
      quality: null,
      preset: 'target45',
    });
  });
});

describe('legacy target behavior is unchanged', () => {
  it('keeps the existing target ids and default order', () => {
    expect(PRODUCTION_TARGETS.map((entry) => entry.id)).toEqual([
      'production-overview',
      'production-street',
      'c2-warm',
      'c2-neutral',
    ]);
  });

  it('keeps the production URL parameters and order', () => {
    const street = PRODUCTION_TARGETS.find((entry) => entry.id === 'production-street');
    expect(street?.url(BASE)).toBe(
      'http://127.0.0.1:5173/nocity/?place&device=webgl2&time=dusk&weather=clear&quality=high&fixture=notes',
    );
  });

  it('keeps the C2 slice URL on slice.html', () => {
    const warm = PRODUCTION_TARGETS.find((entry) => entry.id === 'c2-warm');
    expect(warm?.url(BASE)).toBe(
      'http://127.0.0.1:5173/nocity/slice.html?approach=C2&light=warm&device=webgl2&view=gameplay',
    );
  });

  it('keeps the matrix targets and variant filtering', () => {
    expect(MATRIX_TARGET_IDS).toEqual(['production-street', 'c2-warm']);
    expect(AB_VARIANTS).toHaveLength(10);
    const street = PRODUCTION_TARGETS.find((entry) => entry.id === 'production-street');
    const warm = PRODUCTION_TARGETS.find((entry) => entry.id === 'c2-warm');
    if (street === undefined || warm === undefined) throw new Error('missing legacy targets');
    expect(variantsForTarget(street)).toHaveLength(AB_VARIANTS.length);
    expect(variantsForTarget(warm).every((variant) => variant.quality === null)).toBe(true);
    expect(target('city2-street-warm').url(BASE, CITY2_PRESET_VARIANT)).not.toContain('quality=');
  });
});
