import { describe, expect, it } from 'vitest';
import { deriveBuilding, specEnvelope, type KitContext } from './contract';
import { buildRoof } from './roof';
import { normalOf, RecordingBuilder, roofSpec } from './testKit';
import type { PlaceRoofStyle } from '../contract';

const GROUND = 0.16;
const STYLES: readonly PlaceRoofStyle[] = ['gable', 'hip', 'mansard', 'flat', 'terrace', 'sawtooth'];

function context(builder: RecordingBuilder): KitContext {
  return { builder, groundY: GROUND };
}

function roof(style: PlaceRoofStyle): RecordingBuilder {
  const builder = new RecordingBuilder();
  buildRoof(roofSpec(style), context(builder));
  return builder;
}

function slopedQuads(builder: RecordingBuilder): number {
  return builder.calls.filter((call) => {
    if ((call.method !== 'quad' && call.method !== 'quadUv') || call.points.length !== 4) return false;
    const ny = Math.abs(normalOf(call.points[0]!, call.points[1]!, call.points[2]!)[1]);
    return ny >= 0.2 && ny <= 0.95;
  }).length;
}

describe('roof shapes', () => {
  it('emits sloped planes for pitched styles and none for flat/terrace', () => {
    for (const style of ['gable', 'hip', 'mansard', 'sawtooth'] as const) {
      expect(slopedQuads(roof(style))).toBeGreaterThanOrEqual(2);
    }
    expect(slopedQuads(roof('flat'))).toBe(0);
    expect(slopedQuads(roof('terrace'))).toBe(0);
  });

  it('gives flat roofs a parapet and terrace roofs a railing', () => {
    const flat = roof('flat').calls;
    expect(flat.some((call) => call.method === 'box' && call.key === 'plaster' && (call.size?.[1] ?? 0) >= 0.5)).toBe(
      true,
    );
    const terrace = roof('terrace').calls;
    expect(terrace.some((call) => call.method === 'cylinder' && call.key === 'metal')).toBe(true);
  });
});

describe('roof eave furniture and envelope', () => {
  it('adds a gutter and fascia for every style and stays inside the envelope', () => {
    for (const style of STYLES) {
      const builder = roof(style);
      const spec = roofSpec(style);
      const gutter = builder.calls.some(
        (call) =>
          call.method === 'tube' &&
          call.key === 'metal' &&
          call.points.some((point) => point[2] > 0.3) &&
          call.points.every((point) => point[1] < GROUND + spec.ridge + 2),
      );
      expect(gutter, `${style} gutter`).toBe(true);
      expect(
        builder.calls.some((call) => call.method === 'box' && call.key === 'paintedWood'),
        `${style} fascia`,
      ).toBe(true);

      const envelope = specEnvelope(roofSpec(style));
      for (const [x, y, z] of builder.vertices()) {
        expect(x).toBeGreaterThanOrEqual(envelope.min[0] - 0.02);
        expect(x).toBeLessThanOrEqual(envelope.max[0] + 0.02);
        expect(y).toBeGreaterThanOrEqual(envelope.min[1] + GROUND - 0.02);
        expect(y).toBeLessThanOrEqual(envelope.max[1] + GROUND + 0.02);
        expect(z).toBeGreaterThanOrEqual(envelope.min[2] - 0.02);
        expect(z).toBeLessThanOrEqual(envelope.max[2] + 0.02);
      }
    }
  });

  it('puts a chimney above the ridge only when the derived roof has one', () => {
    const pitched = roof('gable');
    const spec = roofSpec('gable');
    expect(deriveBuilding(spec).roofParams.chimneyAt).toBeDefined();
    const maxY = Math.max(...pitched.vertices().map((point) => point[1]));
    expect(maxY).toBeGreaterThan(GROUND + spec.ridge + 0.3);

    const flatSpec = roofSpec('flat');
    expect(deriveBuilding(flatSpec).roofParams.chimneyAt).toBeUndefined();
    const flat = roof('flat');
    const flatMax = Math.max(...flat.vertices().map((point) => point[1]));
    expect(flatMax).toBeLessThanOrEqual(GROUND + flatSpec.ridge + 0.15);
  });
});

describe('roof determinism', () => {
  it('emits an identical call log on repeated builds', () => {
    for (const style of STYLES) {
      expect(JSON.stringify(roof(style).calls)).toBe(JSON.stringify(roof(style).calls));
    }
  });
});
