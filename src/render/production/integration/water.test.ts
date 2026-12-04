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
  resolveWaterResponse,
  usesProductionWater,
  waterResponseForPreset,
  waterResponseFromSearch,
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

/** Mean green per row; green is the channel the authored bands move most. */
function rowMeans(data: Uint8ClampedArray<ArrayBuffer>): number[] {
  const rows: number[] = [];
  for (let y = 0; y < WATER_TEXTURE_SIZE; y++) {
    let sum = 0;
    for (let x = 0; x < WATER_TEXTURE_SIZE; x++) sum += data[(y * WATER_TEXTURE_SIZE + x) * 4 + 1]!;
    rows.push(sum / WATER_TEXTURE_SIZE);
  }
  return rows;
}

/** Sum of adjacent-row mean differences: how strongly the tile reads as bands. */
function bandContrast(rows: readonly number[]): number {
  let sum = 0;
  for (let y = 1; y < rows.length; y++) sum += Math.abs((rows[y] ?? 0) - (rows[y - 1] ?? 0));
  return sum;
}

describe('evaluation water response', () => {
  it('maps only the production45 preset id to the evaluation response', () => {
    expect(waterResponseForPreset('production45')).toBe('evaluation');
    for (const value of [null, undefined, '', 'target45', 'shipped', 'PRODUCTION45']) {
      expect(waterResponseForPreset(value)).toBe('shipped');
    }
    expect(waterResponseFromSearch('?city2&source=production&preset=production45')).toBe('evaluation');
    expect(waterResponseFromSearch('?city2&source=production&preset=target45')).toBe('shipped');
    expect(waterResponseFromSearch('?city2&source=production')).toBe('shipped');
  });

  it('keeps the mean and floor but flattens the horizontal band contrast', () => {
    const shipped = waterTexturePixels('shipped');
    const evaluation = waterTexturePixels('evaluation');
    expect(evaluation).toHaveLength(shipped.length);
    expect(evaluation).not.toEqual(shipped);

    expect(bandContrast(rowMeans(evaluation))).toBeLessThan(bandContrast(rowMeans(shipped)) * 0.75);

    let shippedSum = 0;
    let evaluationSum = 0;
    let evaluationMin = 255;
    for (let i = 0; i < shipped.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        shippedSum += shipped[i + channel]!;
        evaluationSum += evaluation[i + channel]!;
        evaluationMin = Math.min(evaluationMin, evaluation[i + channel]!);
      }
    }
    const sampleCount = (shipped.length / 4) * 3;
    // The response may lower the mean a little (fewer glints) but must not turn
    // the sheet into a dark wash: at least 90% of the shipped mean, floor 0.15.
    expect(evaluationSum / sampleCount).toBeGreaterThanOrEqual((shippedSum / sampleCount) * 0.9);
    expect(evaluationMin / 255).toBeGreaterThanOrEqual(0.15);
  });

  it('lowers the self-lit pattern without dropping the water into black', () => {
    for (const light of ['warm', 'neutral'] as const) {
      const shipped = productionWaterSpec(light, 'shipped');
      const evaluation = productionWaterSpec(light, 'evaluation');
      expect(evaluation.emissiveIntensity).toBeLessThanOrEqual(0.2);
      expect(evaluation.emissiveIntensity).toBeGreaterThan(0);
      expect(evaluation.albedo.every((value) => value <= 0.06)).toBe(true);
      expect(evaluation.gloss).toBeGreaterThan(shipped.gloss);
      expect(evaluation.tiling).toBeLessThan(shipped.tiling);
      expect(evaluation.useLighting).toBe(true);
      expect(evaluation.useFog).toBe(true);
    }
    // The dark response still keeps the authored floor so bands never go black.
    expect(productionWaterSpec('warm', 'evaluation').emissiveIntensity).toBeGreaterThanOrEqual(0.1);
  });
});

/** Mean of one channel across the whole tile. */
function channelMean(data: Uint8ClampedArray<ArrayBuffer>, channel: number): number {
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = channel; i < data.length; i += 4) sum += data[i]!;
  return sum / pixels;
}

describe('candidate water response', () => {
  it('is opt-in only and leaves the shipped/preset routing unchanged', () => {
    // No explicit option keeps the existing URL/preset behaviour, including all
    // values that previously mapped to the shipped response.
    for (const search of ['', '?city2&source=production', '?city2&preset=target45', '?art=blue-hour']) {
      expect(resolveWaterResponse(search)).toBe('shipped');
      expect(resolveWaterResponse(search, {})).toBe('shipped');
    }
    expect(resolveWaterResponse('?preset=production45')).toBe('evaluation');
    expect(resolveWaterResponse('?preset=production45', { response: 'candidate' })).toBe('candidate');
    expect(resolveWaterResponse('', { response: 'candidate' })).toBe('candidate');
    // Unknown presets and the comparison-source gate are untouched.
    expect(waterResponseForPreset('blue-hour')).toBe('shipped');
    expect(usesProductionWater('production')).toBe(true);
    expect(usesProductionWater('place')).toBe(false);
    expect(usesProductionWater('c2')).toBe(false);
  });

  it('is the default texture byte-for-byte and only differs when requested', () => {
    expect(Array.from(waterTexturePixels())).toEqual(Array.from(waterTexturePixels('shipped')));
    expect(Array.from(waterTexturePixels('candidate'))).not.toEqual(Array.from(waterTexturePixels('shipped')));
    expect(Array.from(waterTexturePixels('candidate'))).not.toEqual(Array.from(waterTexturePixels('evaluation')));
  });

  it('reduces repeated horizontal bars without turning the sheet into a dark wash', () => {
    const shipped = waterTexturePixels('shipped');
    const candidate = waterTexturePixels('candidate');

    expect(bandContrast(rowMeans(candidate))).toBeLessThan(bandContrast(rowMeans(shipped)) * 0.75);

    let candidateMin = 255;
    for (let i = 0; i < candidate.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        candidateMin = Math.min(candidateMin, candidate[i + channel]!);
      }
    }
    // The authored emissive floor and mean survive the flattened bands.
    expect(candidateMin / 255).toBeGreaterThanOrEqual(0.15);
    const shippedMean = (channelMean(shipped, 0) + channelMean(shipped, 1) + channelMean(shipped, 2)) / 3;
    const candidateMean = (channelMean(candidate, 0) + channelMean(candidate, 1) + channelMean(candidate, 2)) / 3;
    expect(candidateMean).toBeGreaterThanOrEqual(shippedMean * 0.95);
  });

  it('keeps a blue-grey sheet with a sparse highlight set', () => {
    const candidate = waterTexturePixels('candidate');
    const red = channelMean(candidate, 0);
    const green = channelMean(candidate, 1);
    const blue = channelMean(candidate, 2);

    // Blue-grey, not a green dye: the channels step up toward blue and the
    // authored sheet still carries a visible value floor.
    expect(blue).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(red);
    expect((red + green + blue) / 3 / 255).toBeGreaterThanOrEqual(0.25);

    // Highlights stay a small fraction of the tile: a handful of local glints,
    // not a repeated bright row. The candidate calibration must not turn the
    // texture back into the shipped striped sheet.
    let highlights = 0;
    for (let i = 0; i < candidate.length; i += 4) {
      if ((candidate[i] ?? 0) > 110 && (candidate[i + 1] ?? 0) > 100) highlights += 1;
    }
    const fraction = highlights / (WATER_TEXTURE_SIZE * WATER_TEXTURE_SIZE);
    expect(fraction).toBeGreaterThan(0.002);
    expect(fraction).toBeLessThan(0.05);
  });

  it('leaves the shipped and production45 material math unchanged', () => {
    expect(productionWaterSpec('warm', 'shipped')).toMatchObject({
      albedo: [0.1, 0.17, 0.2],
      emissiveIntensity: 1.05,
      gloss: 0.72,
      metalness: 0.18,
      tiling: 0.4,
    });
    expect(productionWaterSpec('neutral', 'shipped')).toMatchObject({
      emissiveIntensity: 0.8,
      tiling: 0.4,
    });
    expect(productionWaterSpec('warm', 'evaluation')).toMatchObject({
      albedo: [0.035, 0.045, 0.05],
      emissiveIntensity: 0.18,
      gloss: 0.86,
      metalness: 0.22,
      tiling: 0.26,
    });
    expect(productionWaterSpec('neutral', 'evaluation')).toMatchObject({
      emissiveIntensity: 0.14,
      tiling: 0.26,
    });
  });

  it('lowers the full emissive glare while keeping a readable water value', () => {
    // Warm is the reviewed candidate: deeper blue diffuse and a sky-blue
    // emissive instead of the old warm-white self-glow.
    expect(productionWaterSpec('warm', 'candidate', { atlas: false })).toMatchObject({
      albedo: [0.07, 0.11, 0.14],
      emissive: [0.46, 0.52, 0.72],
      emissiveIntensity: 0.5,
      gloss: 0.88,
      metalness: 0.1,
    });
    // Neutral candidate values are unchanged from the earlier calibration.
    expect(productionWaterSpec('neutral', 'candidate', { atlas: false })).toMatchObject({
      albedo: [0.15, 0.18, 0.2],
      emissive: [0.86, 0.93, 1],
      emissiveIntensity: 0.52,
      gloss: 0.8,
      metalness: 0.15,
    });

    for (const light of ['warm', 'neutral'] as const) {
      const shipped = productionWaterSpec(light, 'shipped');
      const candidate = productionWaterSpec(light, 'candidate');
      const evaluation = productionWaterSpec(light, 'evaluation');

      expect(candidate.emissiveIntensity).toBeLessThan(shipped.emissiveIntensity);
      expect(candidate.emissiveIntensity).toBeGreaterThanOrEqual(0.4);
      expect(candidate.emissiveIntensity).toBeLessThanOrEqual(0.8);
      // Above the near-black evaluation albedo in every channel, and lifted
      // enough to read as blue-grey water instead of a black trough.
      expect(candidate.albedo.every((value, index) => value > (evaluation.albedo[index] ?? 0))).toBe(true);
      expect(Math.min(...candidate.albedo)).toBeGreaterThanOrEqual(0.06);
      expect(candidate.albedo[2]).toBeGreaterThan(candidate.albedo[1]);
      expect(candidate.albedo[1]).toBeGreaterThan(candidate.albedo[0]);
      expect(candidate.gloss).toBeGreaterThan(0.5);
      expect(candidate.gloss).toBeLessThan(0.9);
      expect(candidate.tiling).toBeLessThan(shipped.tiling);
      expect(candidate.useLighting).toBe(true);
      expect(candidate.useFog).toBe(true);
    }
    // The warm emissive is a sky reflection: blue-dominant, not warm-white.
    expect(productionWaterSpec('warm', 'candidate').emissive[2]).toBeGreaterThan(
      productionWaterSpec('warm', 'candidate').emissive[0],
    );
  });

  it('keeps a bounded no-atlas fallback', () => {
    for (const light of ['warm', 'neutral'] as const) {
      const noAtlas = productionWaterSpec(light, 'candidate', { atlas: false });
      const atlas = productionWaterSpec(light, 'candidate', { atlas: true });

      for (const spec of [noAtlas, atlas]) {
        expect(Number.isFinite(spec.emissiveIntensity)).toBe(true);
        expect(spec.emissiveIntensity).toBeGreaterThan(0);
        for (const channel of [...spec.albedo, ...spec.emissive]) {
          expect(Number.isFinite(channel)).toBe(true);
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(1);
        }
      }
      // The atlas adds environment light, so the self-lit term steps down; the
      // fallback must not be darker than the atlas variant and must stay a
      // visible surface.
      expect(noAtlas.emissiveIntensity).toBeGreaterThan(atlas.emissiveIntensity);
      expect(noAtlas.emissiveIntensity).toBeGreaterThanOrEqual(0.4);
      // Warm holds a constant low metalness in both modes; neutral still gains
      // metalness with the atlas. Neither branch gets less reflective.
      expect(atlas.metalness).toBeGreaterThanOrEqual(noAtlas.metalness);
      if (light === 'neutral') expect(atlas.metalness).toBeGreaterThan(noAtlas.metalness);
      expect(atlas.albedo).toEqual(noAtlas.albedo);
    }
  });

  it('keeps every response finite and inside the material bounds', () => {
    for (const response of ['shipped', 'evaluation', 'candidate'] as const) {
      for (const light of ['warm', 'neutral'] as const) {
        for (const atlas of [false, true]) {
          const spec = productionWaterSpec(light, response, { atlas });
          for (const channel of spec.albedo) {
            expect(Number.isFinite(channel)).toBe(true);
            expect(channel).toBeGreaterThanOrEqual(0);
            expect(channel).toBeLessThanOrEqual(0.25);
          }
          for (const channel of spec.emissive) {
            expect(Number.isFinite(channel)).toBe(true);
            expect(channel).toBeGreaterThanOrEqual(0);
            expect(channel).toBeLessThanOrEqual(1);
          }
          expect(spec.emissiveIntensity).toBeGreaterThanOrEqual(0);
          expect(spec.emissiveIntensity).toBeLessThanOrEqual(1.1);
          expect(spec.gloss).toBeGreaterThanOrEqual(0);
          expect(spec.gloss).toBeLessThanOrEqual(0.95);
          expect(spec.metalness).toBeGreaterThanOrEqual(0);
          expect(spec.metalness).toBeLessThanOrEqual(0.35);
          expect(spec.tiling).toBeGreaterThan(0);
          expect(spec.tiling).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
