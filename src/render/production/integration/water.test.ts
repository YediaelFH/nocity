/**
 * Production water surface checks for the sunken canal and plaza fountain.
 *
 * These read the exact pixels the emissive map uploads and the pure spec the
 * material factory consumes, so the response can be verified without a
 * PlayCanvas device, a browser, or a GPU.
 */
import { describe, expect, it } from 'vitest';
import {
  WATER_TEXTURE_NAME,
  WATER_TEXTURE_SIZE,
  productionWaterSpec,
  usesProductionWater,
  waterTexturePixels,
  waterTexturePlan,
} from './water';

type Rgb = readonly [number, number, number];

function pixelAt(data: Uint8ClampedArray<ArrayBuffer>, x: number, y: number): Rgb {
  const index = (y * WATER_TEXTURE_SIZE + x) * 4;
  return [data[index]!, data[index + 1]!, data[index + 2]!];
}

const pixelKey = (pixel: Rgb): string => `${pixel[0]},${pixel[1]},${pixel[2]}`;

describe('waterTexturePixels', () => {
  it('is deterministic and fills the whole RGBA buffer', () => {
    const first = waterTexturePixels();
    const second = waterTexturePixels();
    expect(first).toHaveLength(WATER_TEXTURE_SIZE * WATER_TEXTURE_SIZE * 4);
    expect(Array.from(second)).toEqual(Array.from(first));
  });

  it('stays inside 0..255 and is not a flat wash', () => {
    const data = waterTexturePixels();
    const tones = new Set<string>();
    let min = 255;
    let max = 0;
    let outOfRange = 0;
    for (let i = 0; i < data.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        const value = data[i + channel]!;
        if (value < 0 || value > 255) outOfRange += 1;
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      expect(data[i + 3]).toBe(255);
      tones.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    expect(outOfRange).toBe(0);
    expect(tones.size).toBeGreaterThan(16);
    expect(max - min).toBeGreaterThan(40);
  });

  it('holds an emissive floor so the surface never falls back to black', () => {
    const data = waterTexturePixels();
    let sum = 0;
    let min = 255;
    let samples = 0;
    for (let i = 0; i < data.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        const value = data[i + channel]!;
        sum += value;
        min = Math.min(min, value);
        samples += 1;
      }
    }
    // The emitted texture must average at least 0.25 and never dip below a
    // 0.15 floor, so no band or glint gap reads as a black trench.
    expect(sum / samples / 255).toBeGreaterThanOrEqual(0.25);
    expect(min / 255).toBeGreaterThanOrEqual(0.15);
  });

  it('gives every row and every column variation', () => {
    const data = waterTexturePixels();
    const flatRows: number[] = [];
    const flatColumns: number[] = [];
    for (let y = 0; y < WATER_TEXTURE_SIZE; y++) {
      const row = new Set<string>();
      for (let x = 0; x < WATER_TEXTURE_SIZE; x++) row.add(pixelKey(pixelAt(data, x, y)));
      if (row.size < 2) flatRows.push(y);
    }
    for (let x = 0; x < WATER_TEXTURE_SIZE; x++) {
      const column = new Set<string>();
      for (let y = 0; y < WATER_TEXTURE_SIZE; y++) column.add(pixelKey(pixelAt(data, x, y)));
      if (column.size < 2) flatColumns.push(x);
    }
    expect(flatRows).toEqual([]);
    expect(flatColumns).toEqual([]);
  });
});

describe('waterTexturePlan', () => {
  it('describes a repeating, smooth, deliberately unflipped tile', () => {
    const plan = waterTexturePlan();
    expect(plan).toEqual(waterTexturePlan());
    expect(plan.width).toBe(WATER_TEXTURE_SIZE);
    expect(plan.height).toBe(WATER_TEXTURE_SIZE);
    expect(plan.name).toBe(WATER_TEXTURE_NAME);
    expect(plan.repeat).toBe(true);
    expect(plan.smooth).toBe(true);
    expect(plan.flipY).toBe(false);
  });
});

describe('productionWaterSpec', () => {
  it('keeps a lit, fogged, non-black blue-green surface in both lights', () => {
    for (const light of ['warm', 'neutral'] as const) {
      const spec = productionWaterSpec(light);
      expect(spec.useLighting).toBe(true);
      expect(spec.useFog).toBe(true);
      expect(spec.useMetalness).toBe(true);
      expect(Math.min(...spec.albedo)).toBeGreaterThanOrEqual(0.08);
      expect(spec.albedo[0]).toBeLessThan(spec.albedo[1]);
      expect(spec.albedo[1]).toBeLessThan(spec.albedo[2]);
      expect(spec.metalness).toBeGreaterThan(0);
      expect(spec.metalness).toBeLessThan(0.5);
      expect(spec.gloss).toBeGreaterThan(0.5);
      expect(spec.gloss).toBeLessThan(0.9);
      expect(spec.tiling).toBeGreaterThan(0);
    }
  });

  it('uses a lifted emissive intensity per light state', () => {
    const warm = productionWaterSpec('warm');
    const neutral = productionWaterSpec('neutral');
    expect(warm.emissiveIntensity).toBeGreaterThanOrEqual(1.0);
    expect(warm.emissiveIntensity).toBeLessThanOrEqual(1.1);
    expect(neutral.emissiveIntensity).toBeGreaterThanOrEqual(0.75);
    expect(neutral.emissiveIntensity).toBeLessThanOrEqual(0.85);
    expect(warm.emissiveIntensity).toBeGreaterThan(neutral.emissiveIntensity);
    expect(warm.emissive[0]).toBeGreaterThan(warm.emissive[2]);
  });
});

describe('usesProductionWater', () => {
  it('binds only for the production source', () => {
    expect(usesProductionWater('production')).toBe(true);
    expect(usesProductionWater('place')).toBe(false);
    expect(usesProductionWater('c2')).toBe(false);
  });
});
