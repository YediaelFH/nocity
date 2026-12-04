/**
 * Production backdrop checks (`place-visual` 5.10).
 *
 * These read the mesh the scene actually renders plus the exact pixels the
 * production warm material uploads. The C2 backdrop is unchanged; the new
 * warm path is continuous in UV space and has no horizontal color variation,
 * which is what removes the west/north enclosure join. No PlayCanvas device,
 * browser, or GPU capture is involved.
 */
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import { PRODUCTION_SKY_HORIZON } from '../performance/presets';
import {
  SKY_ENCLOSURE,
  WARM_SKY_TEXTURE_HEIGHT,
  WARM_SKY_TEXTURE_WIDTH,
  buildBackdropEnclosure,
  productionSkyHorizon,
  usesProductionWarmBackdrop,
  warmSkyRgbAtHeight,
  warmSkyRgbAtV,
  warmSkyTexturePixels,
} from './sky';

type Rgb = readonly [number, number, number];

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function sampleTexture(data: Uint8ClampedArray, u: number, v: number): Rgb {
  const column = Math.min(WARM_SKY_TEXTURE_WIDTH - 1, Math.max(0, Math.round(u * (WARM_SKY_TEXTURE_WIDTH - 1))));
  const row = Math.min(WARM_SKY_TEXTURE_HEIGHT - 1, Math.max(0, Math.round(v * (WARM_SKY_TEXTURE_HEIGHT - 1))));
  const index = (row * WARM_SKY_TEXTURE_WIDTH + column) * 4;
  return [data[index]!, data[index + 1]!, data[index + 2]!];
}

function vertices(mesh: { positions: readonly number[]; uvs?: readonly number[] }) {
  const out: { x: number; y: number; z: number; u: number; v: number }[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    out.push({
      x: mesh.positions[i] ?? 0,
      y: mesh.positions[i + 1] ?? 0,
      z: mesh.positions[i + 2] ?? 0,
      u: mesh.uvs?.[(i / 3) * 2] ?? 0,
      v: mesh.uvs?.[(i / 3) * 2 + 1] ?? 0,
    });
  }
  return out;
}

describe('buildBackdropEnclosure', () => {
  it('is deterministic and emits one valid backdrop mesh', () => {
    const first = buildBackdropEnclosure();
    const second = buildBackdropEnclosure();
    expect(second).toEqual(first);
    expect(first).toHaveLength(1);
    const mesh = first[0]!;
    expect(mesh.material).toBe('backdrop');
    expect(builtMeshProblems(mesh)).toEqual([]);
    expect(mesh.positions.length / 3).toBe(24);
    expect(mesh.indices.length / 3).toBe(8);
  });

  it('keeps every wall inside the declared enclosure bounds', () => {
    const mesh = buildBackdropEnclosure()[0]!;
    const points = vertices(mesh);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const zs = points.map((point) => point.z);
    expect(Math.min(...xs)).toBe(SKY_ENCLOSURE.x0);
    expect(Math.max(...xs)).toBe(SKY_ENCLOSURE.x1);
    expect(Math.min(...ys)).toBe(SKY_ENCLOSURE.y0);
    expect(Math.max(...ys)).toBe(SKY_ENCLOSURE.y1);
    expect(Math.min(...zs)).toBe(SKY_ENCLOSURE.z0);
    expect(Math.max(...zs)).toBe(SKY_ENCLOSURE.z1);
  });

  it('maps v linearly to height so all four walls share one vertical gradient', () => {
    const mesh = buildBackdropEnclosure()[0]!;
    for (const point of vertices(mesh)) {
      const expected = (point.y - SKY_ENCLOSURE.y0) / (SKY_ENCLOSURE.y1 - SKY_ENCLOSURE.y0);
      expect(point.v).toBeCloseTo(expected, 12);
      expect(point.u).toBeGreaterThanOrEqual(0);
      expect(point.u).toBeLessThanOrEqual(1);
    }
  });

  it('has matching v values where the walls meet, so the corners are not a vertical join', () => {
    const mesh = buildBackdropEnclosure()[0]!;
    const byCorner = new Map<string, number[]>();
    for (const point of vertices(mesh)) {
      const key = `${point.x},${point.z},${point.y}`;
      const list = byCorner.get(key);
      if (list) list.push(point.v);
      else byCorner.set(key, [point.v]);
    }
    // A corner belongs to two walls; the first vertex of each wall's quad is
    // repeated by its second triangle, so a corner has two or three entries.
    expect(byCorner.size).toBe(8);
    for (const values of byCorner.values()) {
      expect(values.length).toBeGreaterThanOrEqual(2);
      expect(values.length).toBeLessThanOrEqual(3);
      expect(Math.max(...values) - Math.min(...values)).toBeLessThan(1e-12);
    }
  });
});

describe('production warm gradient', () => {
  it('keeps a restrained warm horizon under a cool overhead field', () => {
    const horizon = warmSkyRgbAtHeight(4);
    expect(horizon[0]).toBeGreaterThan(horizon[2]);
    expect(horizon[0] - horizon[2]).toBeLessThanOrEqual(90);
    expect(horizon[0]).toBeLessThanOrEqual(225);

    const overhead = warmSkyRgbAtHeight(40);
    expect(overhead[2]).toBeGreaterThan(overhead[0] + 30);

    // The overview's top-of-frame ray meets the enclosure near y 18; that band
    // must already be cool, not the old broad peach field.
    const overviewField = warmSkyRgbAtHeight(18);
    expect(overviewField[2]).toBeGreaterThan(overviewField[0] + 30);

    const zenith = warmSkyRgbAtHeight(85);
    expect(zenith[2]).toBeGreaterThan(zenith[0] + 30);
    expect(zenith[0]).toBeLessThan(horizon[0]);
  });

  it('exposes the exact horizon the preview fog must match', () => {
    expect(productionSkyHorizon('warm')).toEqual(warmSkyRgbAtHeight(0));
    expect(productionSkyHorizon('neutral')).toEqual(PRODUCTION_SKY_HORIZON.neutral);
    expect(productionSkyHorizon('warm')).toEqual(PRODUCTION_SKY_HORIZON.warm);
  });

  it('is continuous in height, with no step at the fog/horizon boundary', () => {
    let maxStep = 0;
    for (let height = SKY_ENCLOSURE.y0; height < SKY_ENCLOSURE.y1; height += 1) {
      maxStep = Math.max(maxStep, distance(warmSkyRgbAtHeight(height), warmSkyRgbAtHeight(height + 1)));
    }
    expect(maxStep).toBeLessThanOrEqual(12);
    // Clamped outside the enclosure instead of extrapolating.
    expect(warmSkyRgbAtHeight(-500)).toEqual(warmSkyRgbAtHeight(SKY_ENCLOSURE.y0));
    expect(warmSkyRgbAtHeight(500)).toEqual(warmSkyRgbAtHeight(SKY_ENCLOSURE.y1));
  });

  it('bakes the same gradient into every texture column', () => {
    const data = warmSkyTexturePixels();
    expect(data).toHaveLength(WARM_SKY_TEXTURE_WIDTH * WARM_SKY_TEXTURE_HEIGHT * 4);

    for (let row = 0; row < WARM_SKY_TEXTURE_HEIGHT; row++) {
      const index = row * WARM_SKY_TEXTURE_WIDTH * 4;
      const first: Rgb = [data[index]!, data[index + 1]!, data[index + 2]!];
      expect(first).toEqual(warmSkyRgbAtV(row / (WARM_SKY_TEXTURE_HEIGHT - 1)));
      for (let column = 1; column < WARM_SKY_TEXTURE_WIDTH; column++) {
        const at = (row * WARM_SKY_TEXTURE_WIDTH + column) * 4;
        expect([data[at]!, data[at + 1]!, data[at + 2]!, data[at + 3]!]).toEqual([...first, 255]);
      }
    }
  });

  it('recovers the authored gradient from the mesh UVs at every wall vertex', () => {
    const data = warmSkyTexturePixels();
    const mesh = buildBackdropEnclosure()[0]!;
    for (const point of vertices(mesh)) {
      const sampled = sampleTexture(data, point.u, point.v);
      const expected = warmSkyRgbAtHeight(point.y);
      // One 8-bit row step at most from UV/row rounding.
      expect(distance(sampled, expected)).toBeLessThanOrEqual(2);
    }
  });

  it('has no adjacent-row jump large enough to band as a seam', () => {
    const data = warmSkyTexturePixels();
    let maxStep = 0;
    for (let row = 0; row + 1 < WARM_SKY_TEXTURE_HEIGHT; row++) {
      const at = row * WARM_SKY_TEXTURE_WIDTH * 4;
      const next = (row + 1) * WARM_SKY_TEXTURE_WIDTH * 4;
      maxStep = Math.max(
        maxStep,
        distance([data[at]!, data[at + 1]!, data[at + 2]!], [data[next]!, data[next + 1]!, data[next + 2]!]),
      );
    }
    expect(maxStep).toBeLessThanOrEqual(3);
  });
});

describe('usesProductionWarmBackdrop', () => {
  it('diverges only for the production source in warm light', () => {
    expect(usesProductionWarmBackdrop('warm', 'production')).toBe(true);
    expect(usesProductionWarmBackdrop('neutral', 'production')).toBe(false);
    expect(usesProductionWarmBackdrop('warm', 'place')).toBe(false);
    expect(usesProductionWarmBackdrop('warm', 'c2')).toBe(false);
    expect(usesProductionWarmBackdrop('neutral', 'place')).toBe(false);
    expect(usesProductionWarmBackdrop('neutral', 'c2')).toBe(false);
  });
});
