import { describe, expect, it } from 'vitest';
import type { VegetationGeometry, VegetationKind, VegetationSeed } from './vegetation';
import {
  VEGETATION_BUCKETS,
  clampScale,
  geometryTriangles,
  insideCanalWater,
  quantizeYaw,
  treeSpec,
  vegetationAllowed,
  vegetationGeometry,
} from './vegetation';

const KINDS: readonly VegetationKind[] = ['tree', 'blossom', 'shrub', 'vine', 'flower-bed'];

function seed(kind: VegetationKind, i: number, scale = 1): VegetationSeed {
  return { id: `veg-${kind}-${i}`, kind, x: (i % 9) * 1.7 - 6, z: Math.floor(i / 9) * 2.1 - 8, yaw: i * 37, scale };
}

interface Extent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  vertices: number;
  uniqueVertices: number;
}

function extent(geometry: VegetationGeometry): Extent {
  const out: Extent = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
    vertices: 0,
    uniqueVertices: 0,
  };
  const seen = new Set<string>();
  for (const bucket of VEGETATION_BUCKETS) {
    const data = geometry[bucket];
    if (!data) continue;
    for (let i = 0; i < data.positions.length; i += 3) {
      const x = data.positions[i]!;
      const y = data.positions[i + 1]!;
      const z = data.positions[i + 2]!;
      out.minX = Math.min(out.minX, x);
      out.maxX = Math.max(out.maxX, x);
      out.minY = Math.min(out.minY, y);
      out.maxY = Math.max(out.maxY, y);
      out.minZ = Math.min(out.minZ, z);
      out.maxZ = Math.max(out.maxZ, z);
      out.vertices++;
      seen.add(`${x.toFixed(3)}|${y.toFixed(3)}|${z.toFixed(3)}`);
    }
  }
  out.uniqueVertices = seen.size;
  return out;
}

describe('tree proportions', () => {
  it('keeps height, crown, trunk split, and canopy sides inside the art direction range', () => {
    for (let i = 0; i < 60; i++) {
      const scale = 0.7 + ((i * 13) % 11) / 10;
      const spec = treeSpec(seed('tree', i, scale));
      expect(spec.height).toBeGreaterThanOrEqual(2.7 * clampScale(scale));
      expect(spec.height).toBeLessThanOrEqual(4.6 * clampScale(scale));
      expect(spec.crownWidth).toBeGreaterThanOrEqual(1.6 * clampScale(scale));
      expect(spec.crownWidth).toBeLessThanOrEqual(3.0 * clampScale(scale));
      const split = spec.trunkHeight / spec.height;
      expect(split).toBeGreaterThanOrEqual(0.3);
      expect(split).toBeLessThanOrEqual(0.4);
      expect(spec.canopySides).toBeGreaterThanOrEqual(8);
      expect(spec.canopySides).toBeLessThanOrEqual(20);
      expect(spec.lobes.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('builds faceted geometry, not an eight-corner box', () => {
    const geometry = vegetationGeometry(seed('tree', 3, 1.2));
    const box = extent(geometry);
    expect(box.uniqueVertices).toBeGreaterThan(80);
    expect(geometryTriangles(geometry)).toBeGreaterThan(60);
    expect(box.maxY - box.minY).toBeGreaterThan(2.5);
    expect(box.maxX - box.minX).toBeGreaterThan(1.6);
  });

  it('varies lobe count, height, and crown width across seeds', () => {
    const lobeCounts = new Set<number>();
    const heights = new Set<string>();
    const widths = new Set<string>();
    for (let i = 0; i < 36; i++) {
      const spec = treeSpec(seed('tree', i, 1));
      lobeCounts.add(spec.lobes.length);
      heights.add(spec.height.toFixed(3));
      widths.add(spec.crownWidth.toFixed(3));
    }
    expect(lobeCounts.size).toBeGreaterThanOrEqual(3);
    expect(heights.size).toBeGreaterThan(25);
    expect(widths.size).toBeGreaterThan(25);
  });

  it('makes blossom crowns smaller and less lobed than green trees', () => {
    const average = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
    const green: number[] = [];
    const pink: number[] = [];
    for (let i = 0; i < 36; i++) {
      const blossom = treeSpec(seed('blossom', i, 1));
      green.push(treeSpec(seed('tree', i, 1)).crownWidth);
      pink.push(blossom.crownWidth);
      expect(blossom.crownWidth).toBeLessThanOrEqual(2.6);
      expect(blossom.lobes.length).toBeLessThanOrEqual(3);
    }
    expect(average(pink)).toBeLessThan(average(green) * 0.92);
  });

  it('keeps actual canopy extents within the scaled height and crown envelope', () => {
    for (let i = 0; i < 40; i++) {
      const scale = 0.7 + ((i * 7) % 11) / 10;
      const s = clampScale(scale);
      const box = extent(vegetationGeometry(seed('tree', i, scale)));
      const crown = Math.max(box.maxX - box.minX, box.maxZ - box.minZ);
      expect(box.minY).toBeGreaterThanOrEqual(0);
      expect(box.maxY).toBeGreaterThanOrEqual(2.7 * s);
      expect(box.maxY).toBeLessThanOrEqual(4.65 * s);
      expect(crown).toBeGreaterThanOrEqual(1.6 * s);
      expect(crown).toBeLessThanOrEqual(3.0 * s);
    }
  });
});

describe('vegetation determinism and budget', () => {
  it('produces identical geometry for the same seed every time', () => {
    for (const kind of KINDS) {
      const s = seed(kind, 5, 1.1);
      expect(vegetationGeometry(s)).toEqual(vegetationGeometry(s));
    }
  });

  it('changes geometry when the id changes', () => {
    const a = vegetationGeometry({ ...seed('tree', 1), id: 'alpha' });
    const b = vegetationGeometry({ ...seed('tree', 1), id: 'beta' });
    expect(a).not.toEqual(b);
  });

  it('keeps a mixed synthetic set under 40k triangles', () => {
    let triangles = 0;
    for (let i = 0; i < 40; i++)
      triangles += geometryTriangles(vegetationGeometry(seed('tree', i, 0.7 + (i % 5) * 0.25)));
    for (let i = 0; i < 20; i++) triangles += geometryTriangles(vegetationGeometry(seed('shrub', i, 1)));
    for (let i = 0; i < 10; i++) triangles += geometryTriangles(vegetationGeometry(seed('vine', i, 1.2)));
    for (let i = 0; i < 8; i++) triangles += geometryTriangles(vegetationGeometry(seed('flower-bed', i, 1)));
    expect(triangles).toBeGreaterThan(1000);
    expect(triangles).toBeLessThan(40000);
  });
});

describe('blossom and green trees differ', () => {
  it('puts blossom in the blossom buckets and green foliage in the leaf buckets', () => {
    const green = vegetationGeometry(seed('tree', 9));
    const pink = vegetationGeometry(seed('blossom', 9));
    const greenLeaves = (green['leaf-deep']?.indices.length ?? 0) + (green['leaf-hue']?.indices.length ?? 0);
    expect(greenLeaves).toBeGreaterThan(0);
    expect(green.blossom).toBeUndefined();
    expect(pink.blossom?.indices.length ?? 0).toBeGreaterThan(0);
    expect(pink['leaf-deep']).toBeUndefined();
    expect(pink['leaf-hue']).toBeUndefined();
  });

  it('uses both deep olive tones across seeds for a slight hue shift', () => {
    const variants = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const geometry = vegetationGeometry(seed('tree', i));
      if (geometry['leaf-deep']?.indices.length) variants.add('deep');
      if (geometry['leaf-hue']?.indices.length) variants.add('hue');
    }
    expect(variants.size).toBe(2);
  });
});

describe('canal and keep-out helpers', () => {
  const canal = {
    points: [
      { x: 20, z: -10 },
      { x: 20, z: 10 },
    ],
    widths: [6],
  };

  it('rejects points in the water and accepts the banks', () => {
    expect(insideCanalWater(20, 0, canal)).toBe(true);
    expect(insideCanalWater(20, 0, canal, 0.5)).toBe(true);
    expect(insideCanalWater(15, 0, canal)).toBe(false);
    expect(insideCanalWater(20, 20, canal)).toBe(false);
    expect(insideCanalWater(20, 0, undefined)).toBe(false);
  });

  it('applies feature and keep-out circles to vegetation seeds', () => {
    const s = seed('shrub', 0);
    const at = { ...s, x: 1, z: 2 };
    expect(vegetationAllowed(at, { features: [{ x: 1, z: 2, radius: 1 }] })).toBe(false);
    expect(vegetationAllowed(at, { exclude: [{ x: 1, z: 2, radius: 0.5 }] })).toBe(false);
    expect(vegetationAllowed(at, { exclude: [{ x: 8, z: 8, radius: 0.5 }] })).toBe(true);
  });
});

describe('seed normalization', () => {
  it('clamps scale and quantizes yaw', () => {
    expect(clampScale(0.1)).toBe(0.7);
    expect(clampScale(9)).toBe(1.7);
    expect(clampScale(Number.NaN)).toBe(1);
    expect(quantizeYaw(22)).toBe(15);
    expect(quantizeYaw(-10)).toBe(345);
    expect(quantizeYaw(Number.NaN)).toBe(0);
  });
});
