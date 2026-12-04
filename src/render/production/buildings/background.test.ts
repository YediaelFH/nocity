/**
 * Surrounding-fabric data tests.
 *
 * Pure Vitest: no PlayCanvas, no DOM, no builder. The suite guards the fabric
 * contract (two depth layers, muted palettes, minimal features, valid massing)
 * and the placement transform.
 */
import { describe, expect, it } from 'vitest';
import { BACKGROUND_SPECS, FABRIC_LAYERS, placeBackgroundRow } from './background';
import type { BuildingSpec } from '../contract';

/** Every spec must be able to resolve floor bands from its eave height. */
function floorHeightOk(spec: BuildingSpec): boolean {
  const minimum = 2.6 * (spec.floors - 1) + 2.6;
  const maximum = 4.2 * spec.floors;
  return spec.height >= minimum - 1e-9 && spec.height <= maximum + 1e-9;
}

describe('BACKGROUND_SPECS', () => {
  it('has eight specs with unique ids', () => {
    expect(BACKGROUND_SPECS.length).toBeGreaterThanOrEqual(8);
    const ids = BACKGROUND_SPECS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(BACKGROUND_SPECS.length);
  });

  it('stays inside the fabric envelope and floor/height rules', () => {
    for (const spec of BACKGROUND_SPECS) {
      expect(spec.width).toBeGreaterThanOrEqual(6);
      expect(spec.width).toBeLessThanOrEqual(14);
      expect(spec.depth).toBeGreaterThanOrEqual(6);
      expect(spec.depth).toBeLessThanOrEqual(12);
      expect(spec.height).toBeGreaterThanOrEqual(6);
      expect(spec.height).toBeLessThanOrEqual(13);
      expect(spec.floors).toBeGreaterThanOrEqual(1);
      expect(spec.floors).toBeLessThanOrEqual(4);
      expect(floorHeightOk(spec)).toBe(true);
      expect(spec.ridge).toBeGreaterThanOrEqual(spec.height + 0.5);
    }
  });

  it('varies roof styles and accents', () => {
    expect(new Set(BACKGROUND_SPECS.map((spec) => spec.roof)).size).toBeGreaterThanOrEqual(4);
    for (const spec of BACKGROUND_SPECS) {
      expect(spec.accent).toBeGreaterThanOrEqual(0);
      expect(spec.accent).toBeLessThanOrEqual(4);
    }
  });

  it('uses the muted palette end with every index represented', () => {
    const muted: readonly BuildingSpec['palette'][] = [2, 3, 4, 5];
    const palettes = new Set(BACKGROUND_SPECS.map((spec) => spec.palette));
    expect(palettes.size).toBeGreaterThanOrEqual(4);
    for (const palette of muted) expect(palettes.has(palette)).toBe(true);
    for (const spec of BACKGROUND_SPECS) expect(muted).toContain(spec.palette);
  });

  it('keeps fabric features minimal and never an awning', () => {
    for (const spec of BACKGROUND_SPECS) {
      expect(spec.features.length).toBeLessThanOrEqual(1);
      expect(spec.features).not.toContain('awning');
      const dressing = spec.features.filter((feature) => feature === 'dormer' || feature === 'roof-terrace');
      expect(dressing.length).toBeLessThanOrEqual(1);
    }
  });

  it('declares two depth layers whose ids partition the fabric', () => {
    expect(FABRIC_LAYERS).toHaveLength(2);
    expect(FABRIC_LAYERS.map((layer) => layer.z)).toEqual([-11, -20]);
    const layerIds = FABRIC_LAYERS.flatMap((layer) => layer.ids);
    expect(new Set(layerIds).size).toBe(layerIds.length);
    expect([...layerIds].sort()).toEqual(BACKGROUND_SPECS.map((spec) => spec.id).sort());
    const byId = new Map(BACKGROUND_SPECS.map((spec) => [spec.id, spec]));
    for (const layer of FABRIC_LAYERS) {
      for (const id of layer.ids) {
        const spec = byId.get(id);
        if (spec === undefined) throw new Error(`missing fabric spec ${id}`);
        expect(spec.z).toBe(layer.z);
      }
    }
  });

  it('steps the near layer below the far layer so the rows read as depth', () => {
    const byId = new Map(BACKGROUND_SPECS.map((spec) => [spec.id, spec]));
    const heightsOf = (layer: { ids: readonly string[] }): number[] =>
      layer.ids.map((id) => {
        const spec = byId.get(id);
        if (spec === undefined) throw new Error(`missing fabric spec ${id}`);
        return spec.height;
      });
    const near = heightsOf(FABRIC_LAYERS[0]!);
    const far = heightsOf(FABRIC_LAYERS[1]!);

    // The near row is fully below the far row: the far roofs stay visible.
    expect(Math.max(...near)).toBeLessThan(Math.min(...far));
    for (const heights of [near, far]) {
      expect(new Set(heights).size).toBeGreaterThanOrEqual(3);
      expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThanOrEqual(0.8);
    }
    for (const layer of FABRIC_LAYERS) {
      const roofs = new Set(layer.ids.map((id) => byId.get(id)?.roof));
      expect(roofs.size).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('placeBackgroundRow', () => {
  it('does not mutate the authored fabric', () => {
    const before = JSON.stringify(BACKGROUND_SPECS);
    placeBackgroundRow(BACKGROUND_SPECS, { x: 0, z: 0, facing: 2 });
    expect(JSON.stringify(BACKGROUND_SPECS)).toBe(before);
  });

  it('keeps the two layer planes and their spacing after placement', () => {
    const origin = { x: -4, z: 6.5, facing: 2 as const };
    const placed = placeBackgroundRow(BACKGROUND_SPECS, origin);
    expect(placed.map((spec) => spec.id)).toEqual(BACKGROUND_SPECS.map((spec) => spec.id));
    const frontPlane = new Map<string, number>();
    placed.forEach((spec, index) => {
      const source = BACKGROUND_SPECS[index];
      if (source === undefined) throw new Error('missing source spec');
      expect(spec.width).toBe(source.width);
      expect(spec.height).toBe(source.height);
      expect(spec.facing).toBe(2);
      expect(spec).not.toBe(source);
      frontPlane.set(spec.id, spec.z + spec.depth / 2);
    });
    for (const layer of FABRIC_LAYERS) {
      for (const id of layer.ids) {
        expect(frontPlane.get(id)).toBeCloseTo(origin.z + layer.z, 10);
      }
    }
    const near = frontPlane.get(FABRIC_LAYERS[0]?.ids[0] ?? '');
    const far = frontPlane.get(FABRIC_LAYERS[1]?.ids[0] ?? '');
    if (near === undefined || far === undefined) throw new Error('missing layer plane');
    expect(near - far).toBeCloseTo(9, 10);
  });
});
