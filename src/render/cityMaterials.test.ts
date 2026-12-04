import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ACCENTS, PALETTE, SURFACE_SPECS, WALL_SURFACES } from './cityMaterials';
import { TIME_PRESETS, composeEnv, lerpEnv } from './environment';
import type { EnvParams, Rgb } from './environment';

/** Perceptual brightness used to compare palette entries. */
const luminance = (c: Rgb): number => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];

function channelsDiffer(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

describe('palette', () => {
  it('has six entries in the contract order', () => {
    expect(PALETTE).toHaveLength(6);
    expect(WALL_SURFACES).toHaveLength(6);
  });

  it('keeps warm cream brighter than terracotta', () => {
    expect(luminance(PALETTE[0]!)).toBeGreaterThan(luminance(PALETTE[1]!));
  });

  it('makes sage green-dominant, slate blue-dominant, stone neutral, and rose red-dominant', () => {
    const sage = PALETTE[2]!;
    expect(sage[1]).toBeGreaterThan(sage[0]);
    expect(sage[1]).toBeGreaterThan(sage[2]);

    const slate = PALETTE[3]!;
    expect(slate[2]).toBeGreaterThan(slate[0]);
    expect(slate[2]).toBeGreaterThan(slate[1]);

    const stone = PALETTE[4]!;
    expect(Math.max(...stone) - Math.min(...stone)).toBeLessThanOrEqual(0.12);

    const rose = PALETTE[5]!;
    expect(rose[0]).toBeGreaterThan(rose[1]);
    expect(rose[0]).toBeGreaterThan(rose[2]);
  });

  it('makes every palette entry distinct in value or hue', () => {
    for (let i = 0; i < PALETTE.length; i++) {
      for (let j = i + 1; j < PALETTE.length; j++) {
        const a = PALETTE[i]!;
        const b = PALETTE[j]!;
        const distinct = Math.abs(luminance(a) - luminance(b)) > 0.03 || channelsDiffer(a, b) > 0.06;
        expect(distinct, `palette ${i} vs ${j}`).toBe(true);
      }
    }
  });
});

describe('accents', () => {
  it('has five non-neon accents: dusty red, deep green, amber, coral, cream', () => {
    expect(ACCENTS).toHaveLength(5);
    const [dustyRed, deepGreen, amber, coral, cream] = ACCENTS as [Rgb, Rgb, Rgb, Rgb, Rgb];

    expect(dustyRed[0]).toBeGreaterThan(dustyRed[1]);
    expect(dustyRed[0]).toBeGreaterThan(dustyRed[2]);
    expect(luminance(dustyRed)).toBeLessThan(0.55);

    expect(deepGreen[1]).toBeGreaterThan(deepGreen[0]);
    expect(deepGreen[1]).toBeGreaterThan(deepGreen[2]);

    expect(amber[0]).toBeGreaterThan(amber[1]);
    expect(amber[1]).toBeGreaterThan(amber[2]);
    expect(amber[0]).toBeGreaterThan(0.8);

    expect(coral[0]).toBeGreaterThan(coral[1]);
    expect(coral[1]).toBeGreaterThan(coral[2]);
    expect(coral[1]).toBeGreaterThan(0.4);

    expect(Math.max(...cream) - Math.min(...cream)).toBeLessThan(0.25);
    expect(luminance(cream)).toBeGreaterThan(0.8);

    for (const accent of ACCENTS) {
      expect(Math.max(...accent)).toBeLessThanOrEqual(0.95);
      expect(Math.max(...accent) - Math.min(...accent)).toBeLessThanOrEqual(0.7);
      for (const channel of accent) expect(Number.isFinite(channel)).toBe(true);
    }
  });
});

describe('surface specs', () => {
  it('makes brick and stone visibly different surfaces', () => {
    const brick = SURFACE_SPECS.brick;
    const stone = SURFACE_SPECS.stone;
    expect(brick.texture).not.toBe(stone.texture);
    expect(Math.abs(brick.roughness - stone.roughness)).toBeGreaterThanOrEqual(0.05);
    expect(brick.metalness).toBe(0);
  });

  it('keeps plaster matte, roof and slate low sheen, and all values finite', () => {
    expect(SURFACE_SPECS.plaster.gloss).toBeLessThanOrEqual(0.14);
    expect(SURFACE_SPECS.plaster.roughness).toBeGreaterThanOrEqual(0.86);
    expect(SURFACE_SPECS.roof.gloss).toBeLessThanOrEqual(0.22);
    expect(SURFACE_SPECS.slate.gloss).toBeLessThanOrEqual(0.22);
    expect(SURFACE_SPECS.slate.gloss).toBeGreaterThan(SURFACE_SPECS.brick.gloss);

    for (const spec of Object.values(SURFACE_SPECS)) {
      for (const value of [spec.repeat, spec.gloss, spec.roughness, spec.metalness, ...spec.tint]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(spec.gloss).toBeGreaterThanOrEqual(0);
      expect(spec.gloss).toBeLessThanOrEqual(1);
      expect(spec.roughness).toBeCloseTo(1 - spec.gloss, 6);
      expect(spec.repeat).toBeGreaterThan(0);
    }
  });
});

describe('environment presets', () => {
  it('makes dusk a warm low-sun hero with amber windows and wet stone', () => {
    const dusk = TIME_PRESETS.dusk;
    expect(dusk.sunColor[0]).toBeGreaterThan(dusk.sunColor[2]);
    expect(dusk.sunColor[0]).toBeGreaterThan(dusk.sunColor[1]);
    expect(dusk.sunElevation).toBeGreaterThanOrEqual(8);
    expect(dusk.sunElevation).toBeLessThanOrEqual(15);
    expect(dusk.sunAzimuth).toBeGreaterThanOrEqual(250);
    expect(dusk.sunAzimuth).toBeLessThanOrEqual(260);
    expect(dusk.litWindows).toBeGreaterThanOrEqual(0.35);
    expect(dusk.litWindows).toBeLessThanOrEqual(0.6);
    expect(dusk.lamps).toBeGreaterThanOrEqual(0.8);
    expect(dusk.wetness).toBeGreaterThanOrEqual(0.2);
    expect(dusk.fogDensity).toBeLessThan(0.02);
    expect(dusk.windowGlow).toBeGreaterThan(1.5);
    expect(dusk.saturation).toBeGreaterThanOrEqual(1.0);
  });

  it('keeps midday rich, high, cooler, and clearly different from dusk', () => {
    const midday = TIME_PRESETS.midday;
    expect(midday.sunElevation).toBeGreaterThan(45);
    expect(midday.litWindows).toBeLessThan(0.3);
    expect(midday.saturation).toBeGreaterThanOrEqual(1.03);
    expect(midday.wetness).toBeLessThan(0.2);
    expect(midday.sunColor[0]).toBeGreaterThanOrEqual(midday.sunColor[2]);
    expect(midday.windowGlow).toBeGreaterThan(0.5);
    expect(midday.sunElevation).toBeGreaterThan(TIME_PRESETS.dusk.sunElevation);
  });

  it('keeps the clear dusk composition inside the contract window counts', () => {
    const dusk = composeEnv('dusk', 'clear');
    expect(dusk.litWindows).toBeGreaterThanOrEqual(0.35);
    expect(dusk.litWindows).toBeLessThanOrEqual(0.6);
    expect(dusk.wetness).toBeCloseTo(TIME_PRESETS.dusk.wetness, 6);
    expect(composeEnv('dusk', 'rain').wetness).toBe(1);
  });
});

// Feature: visual-reset, Property 1: lerpEnv keeps every numeric field between its endpoint presets.
describe('environment blending', () => {
  const numericKeys = (Object.keys(TIME_PRESETS.dusk) as (keyof EnvParams)[]).filter(
    (key) => typeof TIME_PRESETS.dusk[key] === 'number',
  );

  it('keeps blended numeric fields between the endpoints', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (t) => {
        const a = TIME_PRESETS.dusk;
        const b = TIME_PRESETS.midday;
        const blended = lerpEnv(a, b, t);
        for (const key of numericKeys) {
          const from = a[key] as number;
          const to = b[key] as number;
          const value = blended[key] as number;
          expect(value).toBeGreaterThanOrEqual(Math.min(from, to) - 1e-9);
          expect(value).toBeLessThanOrEqual(Math.max(from, to) + 1e-9);
        }
      }),
      { numRuns: 100 },
    );
  });
});
