import { describe, expect, it } from 'vitest';
import { deriveBuilding, entranceLocal, specEnvelope } from './contract';
import { buildFacadeBuilding, signQuad } from './facadeKit';
import { NEIGHBOUR_VARIANTS } from './neighbours';
import { cafeSpec, normalOf, RecordingBuilder, residentialSpec } from './testKit';
import type { BuildingSpec, DerivedBuilding, KitContext } from './contract';

const GROUND = 0.16;

function context(builder: RecordingBuilder): KitContext {
  return { builder, groundY: GROUND };
}

function build(spec = cafeSpec()): { builder: RecordingBuilder; d: DerivedBuilding } {
  const builder = new RecordingBuilder();
  buildFacadeBuilding(spec, context(builder));
  return { builder, d: deriveBuilding(spec) };
}

function westRowSpec(id: 'neighbour-inn' | 'neighbour-arcade'): BuildingSpec {
  const spec = NEIGHBOUR_VARIANTS.find((candidate) => candidate.id === id);
  if (!spec) throw new Error(`${id} variant is missing`);
  return spec;
}

function meanX(call: { points: readonly (readonly [number, number, number])[] }): number {
  return call.points.reduce((sum, point) => sum + point[0], 0) / call.points.length;
}
function meanZ(call: { points: readonly (readonly [number, number, number])[] }): number {
  return call.points.reduce((sum, point) => sum + point[2], 0) / call.points.length;
}

/** The tall painted-wood leaf that `addDoor` emits, keyed by its height. */
function doorLeaf(builder: RecordingBuilder, doorX: number) {
  return builder.calls.find(
    (call) =>
      call.method === 'orientedBox' &&
      call.key === 'paintedWood' &&
      call.size !== undefined &&
      Math.abs(call.size[1] - 2.12) < 0.2 &&
      Math.abs(meanX(call) - doorX) < 0.25,
  );
}

/** Structural signatures that separate the two frontages, not a style name. */
function frontageMetrics(spec: BuildingSpec): { groundGlassFront: number; deepPiers: number; porchRoof: number } {
  const { builder, d } = build(spec);
  const groundTop = GROUND + d.groundFloorHeight;
  const groundGlassFront = Math.max(
    ...builder.calls
      .filter((call) => call.key === 'glass' && call.points.every((point) => point[1] < groundTop))
      .flatMap((call) => call.points.map((point) => point[2])),
  );
  const deepPiers = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.footprint !== undefined &&
      Math.max(...call.footprint.map(([, z]) => z)) > 0.2 &&
      (call.y0 ?? Number.NEGATIVE_INFINITY) < GROUND + 1 &&
      (call.y1 ?? Number.NEGATIVE_INFINITY) > GROUND + 2,
  ).length;
  const porchRoof = builder.calls.filter(
    (call) =>
      call.key === 'roof' &&
      call.points.some((point) => point[1] < GROUND + 4) &&
      call.points.some((point) => point[2] > 0.6),
  ).length;
  return { groundGlassFront, deepPiers, porchRoof };
}

describe('facadeKit mass and openings', () => {
  it('keeps every facade vertex inside the derived envelope', () => {
    const spec = cafeSpec();
    const { builder } = build(spec);
    const envelope = specEnvelope(spec);
    for (const [x, y, z] of builder.vertices()) {
      expect(x).toBeGreaterThanOrEqual(envelope.min[0] - 0.02);
      expect(x).toBeLessThanOrEqual(envelope.max[0] + 0.02);
      expect(y).toBeGreaterThanOrEqual(envelope.min[1] + GROUND - 0.02);
      expect(y).toBeLessThanOrEqual(envelope.max[1] + GROUND + 0.02);
      expect(z).toBeGreaterThanOrEqual(envelope.min[2] - 0.02);
      expect(z).toBeLessThanOrEqual(envelope.max[2] + 0.02);
    }
  });

  it('builds a chamfered full-height prism instead of a wide deep box', () => {
    const { builder, d } = build();
    const masses = builder.calls.filter((call) => call.method === 'prism' && call.key === 'plaster');
    const fullHeight = masses.some(
      (call) =>
        (call.footprint?.length ?? 0) >= 6 &&
        Math.abs((call.y0 ?? Number.NaN) - GROUND) < 1e-9 &&
        Math.abs((call.y1 ?? Number.NaN) - (GROUND + d.eave)) < 1e-9,
    );
    expect(fullHeight).toBe(true);

    const wideBoxes = builder.calls.filter(
      (call) =>
        call.method === 'box' &&
        call.size !== undefined &&
        call.size[0] > 1.2 &&
        call.size[2] > 0.6 &&
        call.size[1] > d.eave * 0.5,
    );
    expect(wideBoxes).toHaveLength(0);
  });

  it('recesses the storefront glazing and provides a door', () => {
    const spec = cafeSpec();
    const { builder, d } = build(spec);
    const glass = builder.calls.filter(
      (call) => call.key === 'glass' && call.points.every((point) => point[1] < GROUND + d.groundFloorHeight),
    );
    const maxZ = Math.max(...glass.flatMap((call) => call.points.map((point) => point[2])));
    expect(maxZ).toBeLessThanOrEqual(-0.05);

    const doorX = d.front.doorAt * d.footprint.width;
    const leaf = builder.calls.find((call) => {
      if (call.method !== 'orientedBox' || call.key !== 'paintedWood') return false;
      if (!call.size || Math.abs(call.size[1] - 2.12) > 0.2) return false;
      const centreX = call.points.reduce((sum, point) => sum + point[0], 0) / call.points.length;
      return Math.abs(centreX - doorX) < 0.25;
    });
    expect(leaf).toBeDefined();
  });

  it('puts one recessed side window per upper floor with a projecting sill on each side', () => {
    const { builder, d } = build(cafeSpec());
    const halfWidth = d.footprint.width / 2;
    const zc = -d.footprint.depth / 2;
    const upperBase = GROUND + d.groundFloorHeight;
    const centreX = (call: { points: readonly (readonly [number, number, number])[] }): number =>
      call.points.reduce((sum, point) => sum + point[0], 0) / call.points.length;

    for (const sx of [-1, 1]) {
      const glass = builder.calls.filter(
        (call) =>
          call.method === 'quadUv' &&
          call.key === 'glass' &&
          call.points.every((point) => Math.abs(point[0] - sx * halfWidth) < 0.12) &&
          call.points.every((point) => Math.abs(point[2] - zc) < 0.5) &&
          call.points.every((point) => point[1] > upperBase),
      );
      expect(glass.length).toBeGreaterThanOrEqual(d.floors - 1);

      const sill = builder.calls.filter(
        (call) =>
          call.method === 'orientedBox' &&
          call.key === 'stone' &&
          call.size !== undefined &&
          Math.abs(call.size[0] - 0.96) < 1e-6 &&
          Math.abs(call.size[2] - 0.22) < 1e-6 &&
          Math.abs(centreX(call) - sx * halfWidth) < 0.1,
      );
      expect(sill.length).toBeGreaterThanOrEqual(1);

      const reveal = builder.calls.filter(
        (call) =>
          call.method === 'orientedBox' &&
          call.key === 'paintedWood' &&
          call.size !== undefined &&
          Math.abs(call.size[2] - 0.14) < 1e-6 &&
          Math.abs(call.size[0] - 0.05) < 1e-6 &&
          Math.abs(centreX(call) - sx * halfWidth) < 0.1,
      );
      expect(reveal.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('makes the awning sag accelerate toward the hem (convex, not linear)', () => {
    const { builder } = build(cafeSpec());
    const samples: { u: number; t: number; y: number }[] = [];
    for (const call of builder.calls) {
      if (call.method !== 'quadSmooth' || call.key !== 'cloth' || !call.uvs) continue;
      call.points.forEach((point, index) => {
        const uv = call.uvs![index]!;
        samples.push({ u: uv[0], t: 1 - uv[1], y: point[1] });
      });
    }
    const column = samples.filter((sample) => Math.abs(sample.u - 0.5) < 0.05);
    const rows = new Map<number, number[]>();
    for (const sample of column) {
      const key = Number(sample.t.toFixed(2));
      rows.set(key, [...(rows.get(key) ?? []), sample.y]);
    }
    const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
    const at = (t: number): number => mean(rows.get(t)!);
    for (const t of [0, 0.2, 0.4, 0.6, 0.8, 1]) expect(rows.has(t)).toBe(true);

    const d1 = at(0.2) - at(0);
    const d2 = at(0.4) - at(0.2);
    const d3 = at(0.6) - at(0.4);
    const d4 = at(1) - at(0.8);
    expect(d2).toBeLessThan(d1);
    expect(d3).toBeLessThan(d2);
    expect(d4).toBeLessThan(d3);
    expect(Math.abs(d4)).toBeGreaterThan(Math.abs(d1) * 1.2);

    const secondDifference = at(0.8) - 2 * at(0.6) + at(0.4);
    expect(secondDifference).toBeLessThan(-1e-3);
  });

  it('builds storefront reveal returns around the glazing and door', () => {
    const { builder } = build(cafeSpec());
    const nicheJambs = builder.calls.filter(
      (call) =>
        call.method === 'box' &&
        call.key === 'plaster' &&
        call.size !== undefined &&
        call.size[2] >= 0.25 &&
        call.size[1] > 2,
    );
    expect(nicheJambs.length).toBeGreaterThanOrEqual(2);

    const doorReturns = builder.calls.filter(
      (call) =>
        call.method === 'orientedBox' &&
        call.key === 'paintedWood' &&
        call.size !== undefined &&
        Math.abs(call.size[2] - 0.18) < 1e-6 &&
        call.size[1] > 2,
    );
    expect(doorReturns.length).toBeGreaterThanOrEqual(2);
  });

  it('scales upper window rows with the floor count', () => {
    const upperGlass = (floors: number, height: number, ridge: number): number => {
      const { builder, d } = build(cafeSpec({ floors, height, ridge }));
      return builder.calls.filter((call) => {
        if (call.key !== 'glass') return false;
        const meanY = call.points.reduce((sum, point) => sum + point[1], 0) / call.points.length;
        return meanY > GROUND + d.groundFloorHeight;
      }).length;
    };
    expect(upperGlass(4, 12, 13.2)).toBeGreaterThan(upperGlass(2, 6.4, 7.6));
  });
});

describe('facadeKit cloth awning', () => {
  it('emits a dense, sagging, scalloped awning', () => {
    const { builder } = build();
    const smooth = builder.calls.filter((call) => call.method === 'quadSmooth' && call.key === 'cloth');
    expect(smooth.length).toBeGreaterThanOrEqual(40);

    const surface = smooth.flatMap((call) => [...call.points]);
    const wallY = Math.max(...surface.filter((point) => point[2] < 0.1).map((point) => point[1]));
    const hemTop = Math.max(...surface.filter((point) => point[2] > 1.3).map((point) => point[1]));
    const minY = Math.min(...surface.map((point) => point[1]));
    expect(minY).toBeLessThan(wallY - 0.05);
    expect(minY).toBeLessThan(hemTop - 0.01);

    const valance = builder.calls.filter((call) => call.method === 'quadUv' && call.key === 'cloth');
    const bottoms = valance.map((call) => Math.min(...call.points.map((point) => point[1])));
    expect(new Set(bottoms.map((y) => y.toFixed(3))).size).toBeGreaterThan(6);
  });
});

describe('facadeKit determinism and sign', () => {
  it('is deterministic for the same seed and spec', () => {
    const first = build().builder.calls;
    const second = build().builder.calls;
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('emits one non-mirrored sign quad per frontage', () => {
    const { builder } = build(cafeSpec());
    const signs = builder.calls.filter((call) => call.key === 'sign');
    expect(signs).toHaveLength(1);
    const sign = signs[0]!;
    expect(sign.method).toBe('quadUv');
    expect(sign.uvs).toBeDefined();

    const [west, east, topEast, topWest] = sign.points;
    expect(west![0]).toBeLessThan(east![0]);
    expect(sign.uvs![0]).toEqual([0, 1]);
    expect(sign.uvs![1]).toEqual([1, 1]);
    expect(sign.uvs![2]).toEqual([1, 0]);
    expect(sign.uvs![3]).toEqual([0, 0]);
    expect(topEast![0]).toBeGreaterThan(topWest![0]);
    expect(normalOf(west!, east!, topEast!)[2]).toBeGreaterThan(0.99);

    const flat = build(residentialSpec()).builder;
    expect(flat.calls.filter((call) => call.key === 'sign')).toHaveLength(0);
  });

  it('signQuad keeps the c.ts vertex/UV order', () => {
    const builder = new RecordingBuilder();
    signQuad(builder, 1, 2, 0.07, 3, 0.8);
    const [call] = builder.calls;
    expect(call!.method).toBe('quadUv');
    expect(call!.points[0]![0]).toBeCloseTo(-0.5, 9);
    expect(call!.points[1]![0]).toBeCloseTo(2.5, 9);
    expect(call!.uvs).toEqual([
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ]);
  });

  it('brands only the café and gives other sign requests a generic board', () => {
    const branded = build(cafeSpec()).builder;
    expect(branded.calls.filter((call) => call.key === 'sign')).toHaveLength(1);

    const shop = build(cafeSpec({ id: 'generic-shop', style: 'shophouse', features: ['sign'] })).builder;
    expect(shop.calls.filter((call) => call.key === 'sign')).toHaveLength(0);
    expect(shop.calls.some((call) => call.method === 'box' && call.key === 'timber')).toBe(true);
    expect(
      shop.calls.filter((call) => call.method === 'box' && call.key === 'paintedWood' && (call.size?.[0] ?? 0) > 1)
        .length,
    ).toBeGreaterThan(2);

    const unbranded = build(
      cafeSpec({ id: 'cafe-no-sign', features: ['awning', 'balcony', 'flower-box', 'bay'] }),
    ).builder;
    expect(unbranded.calls.filter((call) => call.key === 'sign')).toHaveLength(0);
  });
});

describe('facadeKit west-row frontages', () => {
  it('keeps the inn and arcade inside their derived envelopes', () => {
    for (const id of ['neighbour-inn', 'neighbour-arcade'] as const) {
      const spec = westRowSpec(id);
      const { builder } = build(spec);
      const envelope = specEnvelope(spec);
      expect(builder.calls.length).toBeGreaterThan(50);
      for (const [x, y, z] of builder.vertices()) {
        expect(x, `${id} x`).toBeGreaterThanOrEqual(envelope.min[0] - 0.02);
        expect(x, `${id} x`).toBeLessThanOrEqual(envelope.max[0] + 0.02);
        expect(y, `${id} y`).toBeGreaterThanOrEqual(envelope.min[1] + GROUND - 0.02);
        expect(y, `${id} y`).toBeLessThanOrEqual(envelope.max[1] + GROUND + 0.02);
        expect(z, `${id} z`).toBeGreaterThanOrEqual(envelope.min[2] - 0.02);
        expect(z, `${id} z`).toBeLessThanOrEqual(envelope.max[2] + 0.02);
      }
    }
  });

  it('gives the inn a projecting, front-gabled entrance porch at the pinned door', () => {
    const spec = westRowSpec('neighbour-inn');
    const { builder, d } = build(spec);
    const doorX = entranceLocal(spec).x;
    expect(d.front.kind).toBe('shop');

    const leaf = doorLeaf(builder, doorX);
    expect(leaf).toBeDefined();
    expect(meanZ(leaf!)).toBeGreaterThan(-0.6);

    // Two timber posts and a hood that project in front of the façade plane.
    const posts = builder.calls.filter(
      (call) =>
        call.method === 'box' &&
        call.key === 'timber' &&
        call.size !== undefined &&
        Math.abs(call.size[0] - 0.17) < 0.02 &&
        call.points.some((point) => point[2] > 0.9),
    );
    expect(posts.length).toBeGreaterThanOrEqual(2);

    const roofCalls = builder.calls.filter(
      (call) => call.key === 'roof' && call.points.some((point) => point[1] < GROUND + 4),
    );
    const hood = roofCalls.filter((call) => call.points.some((point) => point[2] > 0.6));
    expect(hood.length).toBeGreaterThanOrEqual(2);
    expect(roofCalls.every((call) => call.points.every((point) => Math.abs(point[0] - doorX) < 2.2))).toBe(true);

    // Welcoming cues: steps, lanterns and a hanging board.
    expect(
      builder.calls.some(
        (call) =>
          call.method === 'box' &&
          call.key === 'stone' &&
          call.size !== undefined &&
          call.size[1] < 0.2 &&
          Math.abs(meanX(call) - doorX) < 0.6 &&
          call.points.some((point) => point[2] > 0.4),
      ),
    ).toBe(true);
    expect(
      builder.calls.filter(
        (call) =>
          call.method === 'ellipsoid' &&
          call.key === 'bulb' &&
          Math.abs(meanX(call) - doorX) < 1.0 &&
          meanZ(call) > 0.1,
      ).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      builder.calls.some(
        (call) =>
          call.method === 'box' &&
          call.key === 'paintedWood' &&
          call.size !== undefined &&
          Math.abs(call.size[0] - 0.46) < 0.02 &&
          Math.abs(call.size[1] - 0.58) < 0.02,
      ),
    ).toBe(true);
  });

  it('opens the arcade as a deep, sheltered loggia rather than a glazed shop band', () => {
    const spec = westRowSpec('neighbour-arcade');
    const { builder, d } = build(spec);
    const doorX = entranceLocal(spec).x;
    expect(d.front.kind).toBe('shop');

    // The shop glazing is set back at the body face, not near the street line.
    const groundGlass = builder.calls
      .filter((call) => call.key === 'glass' && call.points.every((point) => point[1] < GROUND + d.groundFloorHeight))
      .flatMap((call) => call.points);
    expect(groundGlass.length).toBeGreaterThan(0);
    expect(Math.max(...groundGlass.map((point) => point[2]))).toBeLessThanOrEqual(-1.0);

    // At least three deep piers frame two open bays.
    const piers = builder.calls.filter(
      (call) =>
        call.method === 'prism' &&
        call.footprint !== undefined &&
        Math.max(...call.footprint.map(([, z]) => z)) > 0.2 &&
        (call.y0 ?? Number.POSITIVE_INFINITY) <= GROUND + 0.5 &&
        (call.y1 ?? Number.NEGATIVE_INFINITY) >= GROUND + 2.2,
    );
    expect(piers.length).toBeGreaterThanOrEqual(3);

    // The soffit spans the depth of the walk.
    expect(
      builder.calls.some(
        (call) =>
          call.method === 'box' &&
          call.key === 'timber' &&
          call.size !== undefined &&
          call.size[2] > 1 &&
          call.size[0] > spec.width * 0.9,
      ),
    ).toBe(true);

    // A pinned, deeply set door and a sheltered string of bulbs.
    const leaf = doorLeaf(builder, doorX);
    expect(leaf).toBeDefined();
    expect(meanZ(leaf!)).toBeLessThan(-1.0);
    expect(
      builder.calls.filter(
        (call) =>
          call.method === 'ellipsoid' &&
          call.key === 'bulb' &&
          meanZ(call) > -0.3 &&
          meanZ(call) < 0.1 &&
          call.points.every((point) => point[1] < GROUND + 3),
      ).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('separates the two frontages by emitted geometry, not by a style name', () => {
    const inn = frontageMetrics(westRowSpec('neighbour-inn'));
    const arcade = frontageMetrics(westRowSpec('neighbour-arcade'));

    // The arcade is open and deep; the inn keeps a shallow shopfront.
    expect(arcade.groundGlassFront).toBeLessThanOrEqual(-1.0);
    expect(inn.groundGlassFront).toBeGreaterThanOrEqual(-0.6);
    expect(arcade.groundGlassFront - inn.groundGlassFront).toBeLessThan(-0.6);

    // Deep structural piers only belong to the open loggia.
    expect(arcade.deepPiers).toBeGreaterThanOrEqual(3);
    expect(inn.deepPiers).toBe(0);

    // A low projecting entrance hood only belongs to the inn.
    expect(inn.porchRoof).toBeGreaterThanOrEqual(2);
    expect(arcade.porchRoof).toBe(0);
  });
});
