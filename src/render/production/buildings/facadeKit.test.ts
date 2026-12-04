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

  it('gives inhabited side walls a ground opening and a second upper window', () => {
    const sideGlass = (builder: RecordingBuilder, d: DerivedBuilding, sx: number, upper: boolean) => {
      const halfWidth = d.footprint.width / 2;
      const zc = -d.footprint.depth / 2;
      const groundTop = GROUND + d.groundFloorHeight;
      return builder.calls.filter(
        (call) =>
          call.method === 'quadUv' &&
          call.key === 'glass' &&
          call.points.every((point) => Math.abs(point[0] - sx * halfWidth) < 0.12) &&
          call.points.every((point) => Math.abs(point[2] - zc) <= d.footprint.depth / 2) &&
          call.points.every((point) => (upper ? point[1] > groundTop : point[1] < groundTop)),
      );
    };

    const cafeSpecValue = cafeSpec();
    const cafe = build(cafeSpecValue);
    for (const sx of [-1, 1]) {
      // One preserved centred window per upper floor plus the new second one.
      expect(sideGlass(cafe.builder, cafe.d, sx, true)).toHaveLength(2 * (cafe.d.floors - 1));
      expect(sideGlass(cafe.builder, cafe.d, sx, false)).toHaveLength(1);
    }

    const warehouseSpecValue = grammarSpec('warehouse', []);
    const warehouse = build(warehouseSpecValue);
    for (const sx of [-1, 1]) {
      // Utility styles keep one upper window and a solid service door.
      expect(sideGlass(warehouse.builder, warehouse.d, sx, true)).toHaveLength(warehouse.d.floors - 1);
      expect(sideGlass(warehouse.builder, warehouse.d, sx, false)).toHaveLength(0);
    }

    // The extra openings stay inside the shared derived envelope.
    for (const [spec, built] of [
      [cafeSpecValue, cafe],
      [warehouseSpecValue, warehouse],
    ] as const) {
      const envelope = specEnvelope(spec);
      for (const [x, y, z] of built.builder.vertices()) {
        expect(x).toBeGreaterThanOrEqual(envelope.min[0] - 0.02);
        expect(x).toBeLessThanOrEqual(envelope.max[0] + 0.02);
        expect(y).toBeGreaterThanOrEqual(envelope.min[1] + GROUND - 0.02);
        expect(y).toBeLessThanOrEqual(envelope.max[1] + GROUND + 0.02);
        expect(z).toBeGreaterThanOrEqual(envelope.min[2] - 0.02);
        expect(z).toBeLessThanOrEqual(envelope.max[2] + 0.02);
      }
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

    // At least three deep piers frame two open bays. The paired-bay grammar
    // raises the arcade plinth to 0.56 m, so the shafts start at the plinth top
    // rather than the old uniform 0.45 m base.
    const piers = builder.calls.filter(
      (call) =>
        call.method === 'prism' &&
        call.footprint !== undefined &&
        Math.max(...call.footprint.map(([, z]) => z)) > 0.2 &&
        (call.y0 ?? Number.POSITIVE_INFINITY) <= GROUND + 0.62 &&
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

// ---------------------------------------------------------------------------
// Façade grammar: adjacent masses differ structurally, not only in paint.

interface GrammarSpecOptions {
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly ridge?: number;
  readonly floors?: number;
  readonly palette?: BuildingSpec['palette'];
}

function grammarSpec(
  style: BuildingSpec['style'],
  features: BuildingSpec['features'],
  options: GrammarSpecOptions = {},
): BuildingSpec {
  const width = options.width ?? 5.6;
  return {
    id: `grammar-${style}-${features.join('-')}`,
    x: 0,
    z: 0,
    width,
    depth: options.depth ?? 6.2,
    height: options.height ?? 7.2,
    ridge: options.ridge ?? (options.height ?? 7.2) + 0.8,
    floors: options.floors ?? 2,
    facing: 2,
    style,
    roof: 'gable',
    palette: options.palette ?? 0,
    accent: 0,
    features,
    setback: 0,
    entrance: { x: -1, z: -0.35 },
  };
}

function footprintWidth(footprint: readonly (readonly [number, number])[]): number {
  return Math.max(...footprint.map(([x]) => x)) - Math.min(...footprint.map(([x]) => x));
}

interface FrontWindow {
  readonly width: number;
  readonly height: number;
}

/** Front-plane upper glass quads: real window size, not sill or hood trim. */
function upperFrontWindows(builder: RecordingBuilder, d: DerivedBuilding): FrontWindow[] {
  const upperBase = GROUND + d.groundFloorHeight;
  return builder.calls
    .filter(
      (call) =>
        call.method === 'quadUv' &&
        call.key === 'glass' &&
        call.points.every((point) => point[1] > upperBase + 0.15) &&
        call.points.every((point) => Math.abs(point[2]) < 0.4),
    )
    .map((call) => {
      const xs = call.points.map((point) => point[0]);
      const ys = call.points.map((point) => point[1]);
      return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    });
}

function aspectOf(windows: readonly FrontWindow[]): number {
  const [first] = windows;
  if (!first) throw new Error('no front windows recorded');
  return first.width / first.height;
}

interface GroundSignature {
  readonly piers: number;
  readonly steps: number;
  readonly glassFront: number;
  readonly widestGlass: number;
}

/** Structural signature of the ground floor, independent of style names. */
function groundSignature(spec: BuildingSpec): GroundSignature {
  const { builder, d } = build(spec);
  const groundTop = GROUND + d.groundFloorHeight;
  const groundGlass = builder.calls.filter(
    (call) => call.key === 'glass' && call.points.every((point) => point[1] < groundTop),
  );
  const glassFront = Math.max(
    Number.NEGATIVE_INFINITY,
    ...groundGlass.flatMap((call) => call.points.map((point) => point[2])),
  );
  const widestGlass = Math.max(
    0,
    ...groundGlass.map((call) => {
      const xs = call.points.map((point) => point[0]);
      return Math.max(...xs) - Math.min(...xs);
    }),
  );
  const piers = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.footprint !== undefined &&
      Math.max(...call.footprint.map(([, z]) => z)) > 0.15 &&
      (call.y0 ?? Number.POSITIVE_INFINITY) <= GROUND + 0.7 &&
      (call.y1 ?? Number.NEGATIVE_INFINITY) >= GROUND + 1.8,
  ).length;
  const steps = builder.calls.filter(
    (call) =>
      call.method === 'box' &&
      call.key === 'stone' &&
      call.size !== undefined &&
      call.size[1] > 0.17 &&
      call.size[1] <= 0.25 &&
      call.points.every((point) => point[1] < GROUND + 0.8),
  ).length;
  return { piers, steps, glassFront, widestGlass };
}

function groundRead(signature: GroundSignature): 'arcade' | 'residential' | 'shopfront' {
  if (signature.piers >= 2 && signature.glassFront <= -0.6) return 'arcade';
  if (signature.steps >= 3 && signature.widestGlass < 1.2) return 'residential';
  return 'shopfront';
}

interface StoreyMetrics {
  /** Top of the grammar plinth, including its stone cap. */
  readonly plinth: number;
  /** Projection of the ground/first-floor band. */
  readonly firstBand: number;
  /** Stone cornice sub-band projection at the eave. */
  readonly cornice: number;
  /** Painted cornice/eave overhang. */
  readonly eaveOverhang: number;
}

function storeyMetrics(spec: BuildingSpec): StoreyMetrics {
  const { builder, d } = build(spec);
  const wide = (call: { footprint?: readonly (readonly [number, number])[] }): boolean =>
    call.footprint !== undefined && footprintWidth(call.footprint) > spec.width * 0.95;

  const plinths = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.key === 'stone' &&
      wide(call) &&
      Math.abs((call.y0 ?? Number.NaN) - GROUND) < 1e-6,
  );
  const plinth = Math.max(...plinths.map((call) => call.y1 ?? Number.NEGATIVE_INFINITY));

  const firstBands = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.key === 'stone' &&
      wide(call) &&
      Math.abs(((call.y0 ?? 0) + (call.y1 ?? 0)) / 2 - (GROUND + d.groundFloorHeight)) < 0.05,
  );
  const firstBand = Math.max(...firstBands.map((call) => Math.max(...(call.footprint ?? []).map(([, z]) => z))));

  const cornices = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.key === 'stone' &&
      wide(call) &&
      (call.y1 ?? Number.NEGATIVE_INFINITY) >= GROUND + d.eave - 0.5,
  );
  const cornice = Math.max(...cornices.map((call) => Math.max(...(call.footprint ?? []).map(([, z]) => z))));

  const eaves = builder.calls.filter(
    (call) =>
      call.method === 'prism' &&
      call.key === 'paintedWood' &&
      wide(call) &&
      Math.abs((call.y1 ?? Number.NaN) - (GROUND + d.eave - 0.14)) < 1e-6,
  );
  const eaveOverhang = Math.max(...eaves.map((call) => Math.max(...(call.footprint ?? []).map(([, z]) => z))));

  return { plinth, firstBand, cornice, eaveOverhang };
}

describe('facadeKit façade grammar', () => {
  it('gives the row three bay patterns with distinct window rhythm and proportion', () => {
    const narrow = build(grammarSpec('shophouse', ['storefront']));
    const sash = build(grammarSpec('townhouse', []));
    const paired = build(grammarSpec('arcade', []));

    const narrowWindows = upperFrontWindows(narrow.builder, narrow.d);
    const sashWindows = upperFrontWindows(sash.builder, sash.d);
    const pairedWindows = upperFrontWindows(paired.builder, paired.d);

    // Rhythm: one window per bay, or a pair split by a stone pier.
    expect(narrowWindows).toHaveLength(narrow.d.front.bays);
    expect(sashWindows).toHaveLength(sash.d.front.bays);
    expect(pairedWindows).toHaveLength(paired.d.front.bays * 2);

    const narrowAspect = aspectOf(narrowWindows);
    const sashAspect = aspectOf(sashWindows);
    const pairedAspect = aspectOf(pairedWindows);
    expect(narrowAspect).toBeLessThan(0.4);
    expect(sashAspect).toBeGreaterThan(0.4);
    expect(sashAspect).toBeLessThan(0.56);
    expect(pairedAspect).toBeGreaterThan(0.56);

    // Each pattern has its own window width/height ratio.
    expect(Math.abs(narrowAspect - sashAspect)).toBeGreaterThan(0.05);
    expect(Math.abs(sashAspect - pairedAspect)).toBeGreaterThan(0.05);
    expect(Math.abs(narrowAspect - pairedAspect)).toBeGreaterThan(0.05);
  });

  it('gives the row three distinct ground-floor reads', () => {
    const shopfront = groundSignature(grammarSpec('shophouse', ['storefront']));
    const arcade = groundSignature(grammarSpec('arcade', []));
    const residential = groundSignature(grammarSpec('garden-house', []));

    expect(groundRead(shopfront)).toBe('shopfront');
    expect(groundRead(arcade)).toBe('arcade');
    expect(groundRead(residential)).toBe('residential');

    // Structural evidence, not just the classifier label.
    expect(shopfront.piers).toBe(0);
    expect(shopfront.widestGlass).toBeGreaterThan(2);
    expect(arcade.piers).toBeGreaterThanOrEqual(2);
    expect(arcade.glassFront).toBeLessThanOrEqual(-0.6);
    expect(residential.steps).toBeGreaterThanOrEqual(3);
    expect(residential.widestGlass).toBeLessThan(1.2);
  });

  it('varies the plinth and gives one pattern a deeper first-floor band', () => {
    const narrow = storeyMetrics(grammarSpec('shophouse', ['storefront']));
    const sash = storeyMetrics(grammarSpec('townhouse', []));
    const paired = storeyMetrics(grammarSpec('arcade', []));

    // At least two patterns show a plinth, and the heights differ.
    expect(narrow.plinth).toBeGreaterThan(0.5);
    expect(sash.plinth).toBeGreaterThan(0.5);
    expect(paired.plinth).toBeGreaterThan(0.5);
    expect(Math.abs(narrow.plinth - sash.plinth)).toBeGreaterThan(0.05);
    expect(Math.abs(sash.plinth - paired.plinth)).toBeGreaterThan(0.05);

    // Only the paired-bay pattern deepens the ground/first-floor band.
    expect(paired.firstBand).toBeGreaterThan(0.15);
    expect(narrow.firstBand).toBeLessThan(0.12);
    expect(sash.firstBand).toBeLessThan(0.12);
  });

  it('varies cornice depth and eave overhang across patterns', () => {
    const narrow = storeyMetrics(grammarSpec('shophouse', ['storefront']));
    const sash = storeyMetrics(grammarSpec('townhouse', []));
    const paired = storeyMetrics(grammarSpec('arcade', []));

    const cornices = [narrow.cornice, sash.cornice, paired.cornice];
    const overhangs = [narrow.eaveOverhang, sash.eaveOverhang, paired.eaveOverhang];
    expect(new Set(cornices.map((value) => value.toFixed(3))).size).toBeGreaterThanOrEqual(2);
    expect(new Set(overhangs.map((value) => value.toFixed(3))).size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...cornices) - Math.min(...cornices)).toBeGreaterThan(0.05);
    expect(Math.max(...overhangs) - Math.min(...overhangs)).toBeGreaterThan(0.03);

    // Every cornice/eave stays inside the front envelope allowance.
    expect(Math.max(...overhangs)).toBeLessThanOrEqual(0.32);
  });

  it('keeps the style-driven ground reads inside the derived envelope', () => {
    const specs = [
      grammarSpec('townhouse', []),
      grammarSpec('garden-house', []),
      grammarSpec('arcade', []),
      grammarSpec('market-hall', ['storefront']),
    ];
    for (const spec of specs) {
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
    }
  });

  it('places the pinned entrance on every style-driven ground read', () => {
    const cases: readonly (readonly [BuildingSpec['style'], BuildingSpec['features']])[] = [
      ['townhouse', []],
      ['garden-house', []],
      ['arcade', []],
    ];
    for (const [style, features] of cases) {
      const spec = grammarSpec(style, features);
      const { builder } = build(spec);
      expect(doorLeaf(builder, entranceLocal(spec).x), style).toBeDefined();
    }
  });

  it('is deterministic across repeated builds for every bay pattern', () => {
    const specs = [grammarSpec('shophouse', ['storefront']), grammarSpec('townhouse', []), grammarSpec('arcade', [])];
    for (const spec of specs) {
      const first = build(spec).builder.calls;
      const second = build(spec).builder.calls;
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    }
  });
});
