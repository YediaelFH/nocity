/**
 * Neighbour-row data tests.
 *
 * Pure Vitest: no PlayCanvas, no DOM, no builder. The suite guards the row's
 * variation contract (unique ids, silhouette gaps, roof/palette/style spread)
 * and the placement transform that the composition lead consumes.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NEIGHBOUR_ROW_WIDTH, NEIGHBOUR_VARIANTS, placeNeighbourRow } from './neighbours';
import type { BuildingSpec, PlaceFacadeFeature } from '../contract';

type Facing = 0 | 1 | 2 | 3;

const REQUIRED_FEATURES: readonly PlaceFacadeFeature[] = [
  'awning',
  'bay',
  'balcony',
  'dormer',
  'shutters',
  'roof-terrace',
];

/** Every spec must be able to resolve floor bands from its eave height. */
function floorHeightOk(spec: BuildingSpec): boolean {
  const minimum = 2.6 * (spec.floors - 1) + 2.6;
  const maximum = 4.2 * spec.floors;
  return spec.height >= minimum - 1e-9 && spec.height <= maximum + 1e-9;
}

function runExtent(placed: readonly BuildingSpec[], facing: Facing): { min: number; max: number } {
  const axis = facing === 0 || facing === 2 ? 'x' : 'z';
  const edges = placed.flatMap((spec) => {
    const centre = axis === 'x' ? spec.x : spec.z;
    return [centre - spec.width / 2, centre + spec.width / 2];
  });
  return { min: Math.min(...edges), max: Math.max(...edges) };
}

describe('NEIGHBOUR_VARIANTS', () => {
  it('has six specs with unique ids', () => {
    expect(NEIGHBOUR_VARIANTS.length).toBeGreaterThanOrEqual(6);
    const ids = NEIGHBOUR_VARIANTS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(NEIGHBOUR_VARIANTS.length);
  });

  it('has no duplicated (style, roof, floors, width) tuple', () => {
    const tuples = NEIGHBOUR_VARIANTS.map((spec) => `${spec.style}|${spec.roof}|${spec.floors}|${spec.width}`);
    expect(new Set(tuples).size).toBe(NEIGHBOUR_VARIANTS.length);
  });

  it('stays inside the authored envelope and floor/height rules', () => {
    for (const spec of NEIGHBOUR_VARIANTS) {
      expect(spec.width).toBeGreaterThanOrEqual(4.2);
      expect(spec.width).toBeLessThanOrEqual(7.2);
      expect(spec.depth).toBeGreaterThanOrEqual(4.5);
      expect(spec.depth).toBeLessThanOrEqual(7.5);
      expect(spec.floors).toBeGreaterThanOrEqual(1);
      expect(spec.floors).toBeLessThanOrEqual(4);
      expect(spec.height).toBeGreaterThanOrEqual(4.6);
      expect(spec.height).toBeLessThanOrEqual(10.8);
      expect(spec.setback).toBeGreaterThanOrEqual(0);
      expect(spec.setback).toBeLessThanOrEqual(0.6);
      expect(floorHeightOk(spec)).toBe(true);
      expect(spec.ridge).toBeGreaterThanOrEqual(spec.height + 0.5);
    }
  });

  it('is sorted by eave height with at least 0.8 m between neighbours', () => {
    const heights = NEIGHBOUR_VARIANTS.map((spec) => spec.height);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    for (let i = 1; i < heights.length; i++) {
      const previous = heights[i - 1];
      const current = heights[i];
      if (previous === undefined || current === undefined) throw new Error('missing height');
      expect(current - previous).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('varies roof styles, palettes, accents and building styles', () => {
    expect(new Set(NEIGHBOUR_VARIANTS.map((spec) => spec.roof)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(NEIGHBOUR_VARIANTS.map((spec) => spec.palette)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(NEIGHBOUR_VARIANTS.map((spec) => spec.accent)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(NEIGHBOUR_VARIANTS.map((spec) => spec.style)).size).toBeGreaterThanOrEqual(3);
  });

  it('mixes set-back and flush frontages', () => {
    const setbacks = NEIGHBOUR_VARIANTS.map((spec) => spec.setback);
    expect(setbacks.some((setback) => setback === 0)).toBe(true);
    expect(setbacks.some((setback) => setback > 0)).toBe(true);
    expect(setbacks.some((setback) => setback > 0.4)).toBe(true);
  });

  it('keeps 0..4 plausible features and covers the frontage vocabulary', () => {
    const used = new Set<PlaceFacadeFeature>();
    for (const spec of NEIGHBOUR_VARIANTS) {
      expect(spec.features.length).toBeLessThanOrEqual(4);
      for (const feature of spec.features) used.add(feature);
    }
    for (const feature of REQUIRED_FEATURES) expect(used.has(feature)).toBe(true);
  });

  it('derives the row width from the widths', () => {
    const sum = NEIGHBOUR_VARIANTS.reduce((total, spec) => total + spec.width, 0);
    expect(NEIGHBOUR_ROW_WIDTH).toBeCloseTo(sum, 10);
  });
});

describe('placeNeighbourRow', () => {
  it('preserves ids, widths, heights and frontage facing', () => {
    const origin = { x: 3.2, z: -7.4, facing: 2 as const };
    const placed = placeNeighbourRow(NEIGHBOUR_VARIANTS, origin);
    expect(placed.map((spec) => spec.id)).toEqual(NEIGHBOUR_VARIANTS.map((spec) => spec.id));
    placed.forEach((spec, index) => {
      const source = NEIGHBOUR_VARIANTS[index];
      if (source === undefined) throw new Error('missing source spec');
      expect(spec.width).toBe(source.width);
      expect(spec.height).toBe(source.height);
      expect(spec.ridge).toBe(source.ridge);
      expect(spec.depth).toBe(source.depth);
      expect(spec.facing).toBe(2);
      expect(spec).not.toBe(source);
      expect(spec.features).not.toBe(source.features);
    });
  });

  it('does not mutate the authored row', () => {
    const before = JSON.stringify(NEIGHBOUR_VARIANTS);
    placeNeighbourRow(NEIGHBOUR_VARIANTS, { x: 0, z: 0, facing: 3 });
    expect(JSON.stringify(NEIGHBOUR_VARIANTS)).toBe(before);
  });

  it('keeps the front plane at origin.z and runs +x for facing 2', () => {
    const origin = { x: 3.2, z: -7.4, facing: 2 as const };
    const placed = placeNeighbourRow(NEIGHBOUR_VARIANTS, origin);
    for (const spec of placed) {
      expect(spec.z + spec.depth / 2).toBeCloseTo(origin.z, 10);
      expect(spec.facing).toBe(2);
    }
    const extent = runExtent(placed, 2);
    expect(extent.min).toBeCloseTo(origin.x, 10);
    expect(extent.max).toBeCloseTo(origin.x + NEIGHBOUR_ROW_WIDTH, 10);
  });

  it('rotates the run clockwise for facing 0, 1 and 3', () => {
    const origin = { x: 2.5, z: -4.5 };
    const first = NEIGHBOUR_VARIANTS[0];
    if (first === undefined) throw new Error('missing first spec');
    const firstCentreX = first.width / 2;
    const firstCentreZ = -first.depth / 2;

    const north = placeNeighbourRow(NEIGHBOUR_VARIANTS, { ...origin, facing: 0 });
    expect(runExtent(north, 0).min).toBeCloseTo(origin.x - NEIGHBOUR_ROW_WIDTH, 10);
    expect(runExtent(north, 0).max).toBeCloseTo(origin.x, 10);
    for (const spec of north) {
      expect(spec.z - spec.depth / 2).toBeCloseTo(origin.z, 10);
      expect(spec.facing).toBe(0);
    }
    const northFirst = north[0];
    if (northFirst === undefined) throw new Error('missing placed spec');
    expect(northFirst.x).toBeCloseTo(origin.x - firstCentreX, 10);
    expect(northFirst.z).toBeCloseTo(origin.z - firstCentreZ, 10);

    const east = placeNeighbourRow(NEIGHBOUR_VARIANTS, { ...origin, facing: 1 });
    expect(runExtent(east, 1).min).toBeCloseTo(origin.z - NEIGHBOUR_ROW_WIDTH, 10);
    expect(runExtent(east, 1).max).toBeCloseTo(origin.z, 10);
    for (const spec of east) {
      expect(spec.x + spec.depth / 2).toBeCloseTo(origin.x, 10);
      expect(spec.facing).toBe(1);
    }
    const eastFirst = east[0];
    if (eastFirst === undefined) throw new Error('missing placed spec');
    expect(eastFirst.x).toBeCloseTo(origin.x + firstCentreZ, 10);
    expect(eastFirst.z).toBeCloseTo(origin.z - firstCentreX, 10);

    const west = placeNeighbourRow(NEIGHBOUR_VARIANTS, { ...origin, facing: 3 });
    expect(runExtent(west, 3).min).toBeCloseTo(origin.z, 10);
    expect(runExtent(west, 3).max).toBeCloseTo(origin.z + NEIGHBOUR_ROW_WIDTH, 10);
    for (const spec of west) {
      expect(spec.x - spec.depth / 2).toBeCloseTo(origin.x, 10);
      expect(spec.facing).toBe(3);
    }
    const westFirst = west[0];
    if (westFirst === undefined) throw new Error('missing placed spec');
    expect(westFirst.x).toBeCloseTo(origin.x - firstCentreZ, 10);
    expect(westFirst.z).toBeCloseTo(origin.z + firstCentreX, 10);
  });

  it('preserves the row for any origin and facing', () => {
    // Feature: production-architecture, Property 1: For any origin and facing, placeNeighbourRow preserves every neighbour's width, height and id, and the row's run length equals NEIGHBOUR_ROW_WIDTH.
    fc.assert(
      fc.property(
        fc.record({
          x: fc.double({ min: -500, max: 500, noNaN: true }),
          z: fc.double({ min: -500, max: 500, noNaN: true }),
          facing: fc.constantFrom(0 as const, 1 as const, 2 as const, 3 as const),
        }),
        (origin) => {
          const placed = placeNeighbourRow(NEIGHBOUR_VARIANTS, origin);
          expect(placed).toHaveLength(NEIGHBOUR_VARIANTS.length);
          placed.forEach((spec, index) => {
            const source = NEIGHBOUR_VARIANTS[index];
            if (source === undefined) throw new Error('missing source spec');
            expect(spec.id).toBe(source.id);
            expect(spec.width).toBe(source.width);
            expect(spec.height).toBe(source.height);
            expect(spec.facing).toBe(origin.facing);
          });
          const extent = runExtent(placed, origin.facing);
          expect(extent.max - extent.min).toBeCloseTo(NEIGHBOUR_ROW_WIDTH, 6);
        },
      ),
      { numRuns: 100 },
    );
  });
});
