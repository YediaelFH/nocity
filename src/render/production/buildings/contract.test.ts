import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BAY_WIDTH, FLOOR_HEIGHT, GROWTH } from '../contract';
import {
  awningRuns,
  deriveBuilding,
  entranceLocal,
  entranceWorld,
  footprintMinX,
  localPose,
  specEnvelope,
  tintsFor,
  validateDerived,
  type BuildingSpec,
  type DerivedBuilding,
} from './contract';
import { cafeSpec, residentialSpec } from './testKit';

const close = (a: number, b: number, tolerance = 1e-9): boolean => Math.abs(a - b) <= tolerance;

describe('deriveBuilding', () => {
  it('resolves fronts, floor heights, bays and sign widths from the integration spec', () => {
    const cafe = deriveBuilding(cafeSpec());
    expect(cafe.floors).toBe(2);
    expect(cafe.groundFloorHeight).toBeCloseTo(3.6, 9);
    expect(cafe.upperFloorHeight).toBe(FLOOR_HEIGHT);
    expect(cafe.front.kind).toBe('cafe');
    expect(cafe.front.bays).toBe(Math.round(cafeSpec().width / BAY_WIDTH));
    expect(cafe.front.bayWidth * cafe.front.bays).toBeCloseTo(cafeSpec().width, 9);
    expect(cafe.front.signWidth).toBeGreaterThan(0);
    expect(cafe.front.awning).toEqual({ projection: 1.4, sag: 0.09 });
    expect(cafe.features.map((f) => f.kind)).toEqual(['balcony', 'flowerBox', 'bayWindow']);

    const apartment = deriveBuilding(residentialSpec());
    expect(apartment.front.kind).toBe('residential');
    expect(apartment.front.signWidth).toBe(0);
    expect(apartment.front.awning).toBeUndefined();
  });

  it('is deterministic and never mutates the input spec', () => {
    const spec = cafeSpec();
    const before = structuredClone(spec);
    expect(deriveBuilding(spec)).toEqual(deriveBuilding(spec));
    expect(spec).toEqual(before);
  });

  it('raises floor count and height under the integration storey hook', () => {
    const spec = cafeSpec();
    const grown = GROWTH.addStoreys(spec, 2);
    const d = deriveBuilding(grown);
    expect(d.floors).toBe(4);
    expect(grown.height).toBeCloseTo(spec.height + 2 * FLOOR_HEIGHT, 9);
    expect(grown.facing).toBe(spec.facing);
    expect(deriveBuilding(spec).front.bays).toBe(3);
    expect(deriveBuilding(GROWTH.extendFrontage(spec, 1)).front.bays).toBe(4);
  });
});

describe('anchored frontage growth', () => {
  it('keeps the entrance and pinned west edge under integration frontage growth', () => {
    const base = cafeSpec();
    const baseEntrance = entranceWorld(base);
    const baseRun = footprintMinX(base);

    for (let bays = 1; bays <= 4; bays++) {
      const grown = GROWTH.extendFrontage(base, bays);
      const entrance = entranceWorld(grown);
      expect(close(entrance.x, baseEntrance.x)).toBe(true);
      expect(close(entrance.z, baseEntrance.z)).toBe(true);
      expect(grown.facing).toBe(base.facing);
      expect(grown.z).toBe(base.z);

      const run = footprintMinX(grown);
      expect(close(run.runMin, baseRun.runMin)).toBe(true);

      const d = deriveBuilding(grown);
      const local = entranceLocal(grown);
      for (let bay = d.front.bays - bays; bay < d.front.bays; bay++) {
        const centre = -d.footprint.width / 2 + (bay + 0.5) * d.front.bayWidth;
        expect(centre).toBeGreaterThan(local.x);
      }
    }
  });

  it('keeps the entrance and footprint under integration storey growth', () => {
    const base = cafeSpec();
    const baseEntrance = entranceWorld(base);
    const baseRun = footprintMinX(base);
    for (let storeys = 1; storeys <= 3; storeys++) {
      const grown = GROWTH.addStoreys(base, storeys);
      const entrance = entranceWorld(grown);
      expect(close(entrance.x, baseEntrance.x)).toBe(true);
      expect(close(entrance.z, baseEntrance.z)).toBe(true);
      expect(grown.width).toBe(base.width);
      expect(grown.depth).toBe(base.depth);
      expect(grown.x).toBe(base.x);
      expect(grown.z).toBe(base.z);
      expect(grown.facing).toBe(base.facing);
      expect(footprintMinX(grown)).toEqual(baseRun);
      expect(grown.height).toBeCloseTo(base.height + storeys * FLOOR_HEIGHT, 9);
      expect(grown.ridge).toBeCloseTo(base.ridge + storeys * FLOOR_HEIGHT, 9);
    }
  });

  it('keeps the fallback entrance fixed when the spec has no explicit anchor', () => {
    const base = cafeSpec({ entrance: undefined });
    const baseEntrance = entranceWorld(base);
    for (let bays = 1; bays <= 4; bays++) {
      const entrance = entranceWorld(GROWTH.extendFrontage(base, bays));
      expect(close(entrance.x, baseEntrance.x)).toBe(true);
      expect(close(entrance.z, baseEntrance.z)).toBe(true);
    }
  });

  // Feature: production-architecture, Property 1: frontage growth preserves the entrance west of every added bay
  it('holds the entrance invariant for any 1..6 added bays', () => {
    const base = cafeSpec();
    const baseEntrance = entranceWorld(base);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), (bays) => {
        const grown = GROWTH.extendFrontage(base, bays);
        const entrance = entranceWorld(grown);
        if (!close(entrance.x, baseEntrance.x) || !close(entrance.z, baseEntrance.z)) return false;

        const d = deriveBuilding(grown);
        const local = entranceLocal(grown);
        for (let bay = d.front.bays - bays; bay < d.front.bays; bay++) {
          const centre = -d.footprint.width / 2 + (bay + 0.5) * d.front.bayWidth;
          if (!(centre > local.x)) return false;
        }
        return true;
      }),
      { numRuns: 100 },
    );
  });
});

describe('validateDerived', () => {
  const good = (): DerivedBuilding => deriveBuilding(cafeSpec());

  it('accepts a derived café and rejects broken variants', () => {
    expect(validateDerived(good())).toEqual([]);

    expect(validateDerived({ ...good(), id: '  ' }).length).toBeGreaterThan(0);
    expect(validateDerived({ ...good(), footprint: { width: 0, depth: 4 } }).length).toBeGreaterThan(0);
    expect(validateDerived({ ...good(), ridge: good().eave }).length).toBeGreaterThan(0);
    expect(validateDerived({ ...good(), front: { ...good().front, bays: 0 } }).length).toBeGreaterThan(0);
    expect(validateDerived({ ...good(), front: { ...good().front, doorAt: 0.9 } }).length).toBeGreaterThan(0);
    expect(
      validateDerived({
        ...good(),
        features: [{ kind: 'balcony', floor: good().floors, at: 0 }],
      }).length,
    ).toBeGreaterThan(0);
    expect(
      validateDerived({
        ...good(),
        features: [{ kind: 'balcony', floor: 1, at: 0.8 }],
      }).length,
    ).toBeGreaterThan(0);
    expect(
      validateDerived({
        ...good(),
        front: { ...good().front, awning: { projection: 4, sag: 0.1 } },
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe('envelope, awning and tints', () => {
  it('returns a finite local envelope with min.y = 0 and max.y >= ridge', () => {
    for (const spec of [cafeSpec(), residentialSpec(), cafeSpec({ features: ['roof-terrace'], roof: 'terrace' })]) {
      const envelope = specEnvelope(spec);
      for (const value of [...envelope.min, ...envelope.max]) expect(Number.isFinite(value)).toBe(true);
      expect(envelope.min[1]).toBe(0);
      expect(envelope.max[1]).toBeGreaterThanOrEqual(spec.ridge);
      expect(envelope.max[2]).toBeGreaterThan(0);
    }
  });

  it('derives awning runs from the bay grid and keeps them inside the frontage', () => {
    const d = deriveBuilding(cafeSpec());
    const runs = awningRuns(d);
    expect(runs.length).toBe(1);
    expect(runs[0]!.width).toBeGreaterThanOrEqual(2);
    expect(runs[0]!.width).toBeLessThanOrEqual(6);
    expect(runs[0]!.width).toBeLessThanOrEqual(d.footprint.width);

    const wide = awningRuns(deriveBuilding(cafeSpec({ width: 16, ridge: 9, id: 'wide-cafe' })));
    expect(wide.length).toBe(2);
    expect(wide[0]!.x).toBeLessThan(wide[1]!.x);
  });

  it('computes the world pose and coherent tints without a roof tint', () => {
    const spec = cafeSpec({ facing: 1, x: 10, z: -4 });
    expect(localPose(spec)).toEqual({ x: 10, z: -4, yaw: 90 });

    const tints = tintsFor(spec);
    expect(tints.plaster?.diffuse).toBeDefined();
    expect(tints.stone?.diffuse).toBeDefined();
    expect(tints.paintedWood?.diffuse).toBeDefined();
    expect(tints.cloth?.diffuse).toBeDefined();
    expect(tints.roof).toBeUndefined();
    expect(tints.sign).toBeUndefined();
    expect(tints.glass).toBeUndefined();
    expect(tints.interior).toBeUndefined();
  });
});

describe('entrance local anchor', () => {
  it('keeps the door on the same bay index from the west end after growth', () => {
    const base = cafeSpec();
    const grown: BuildingSpec = GROWTH.extendFrontage(base, 2);
    expect(deriveBuilding(grown).front.doorAt * grown.width).toBeCloseTo(entranceLocal(grown).x, 9);
    expect(deriveBuilding(base).front.doorAt * base.width).toBeCloseTo(entranceLocal(base).x, 9);
  });
});
