import { describe, expect, it } from 'vitest';
import type { Box } from '../../core/kit';
import type { PlacePropKind, PlacePropSeed } from './props';
import { PROP_KINDS, dedupeVegetation, propAllowed, propBoxes } from './props';
import type { VegetationSeed } from './vegetation';
import { PLATE_Y, clampScale, insideCanalWater } from './vegetation';

function propSeed(kind: PlacePropKind, i = 0, overrides: Partial<PlacePropSeed> = {}): PlacePropSeed {
  return {
    id: `prop-${kind}-${i}`,
    kind,
    x: (i % 7) * 2.2 - 6,
    z: Math.floor(i / 7) * 2.4 - 5,
    yaw: 0,
    scale: 1,
    ...overrides,
  };
}

function boxesFor(kind: PlacePropKind, seed = propSeed(kind)): Box[] {
  return propBoxes(kind, seed);
}

function top(boxes: readonly Box[]): number {
  return Math.max(...boxes.map((b) => b.y + b.h / 2)) - PLATE_Y;
}

function bottom(boxes: readonly Box[]): number {
  return Math.min(...boxes.map((b) => b.y - b.h / 2)) - PLATE_Y;
}

function spanX(boxes: readonly Box[]): number {
  return Math.max(...boxes.map((b) => b.x + b.w / 2)) - Math.min(...boxes.map((b) => b.x - b.w / 2));
}

function spanZ(boxes: readonly Box[]): number {
  return Math.max(...boxes.map((b) => b.z + b.d / 2)) - Math.min(...boxes.map((b) => b.z - b.d / 2));
}

function allFinite(boxes: readonly Box[]): boolean {
  return boxes.every((b) => [b.x, b.y, b.z, b.w, b.h, b.d].every((n) => Number.isFinite(n)));
}

describe('all prop kinds produce geometry', () => {
  it('emits boxes for every kind, finite and on or above the plate', () => {
    for (const kind of PROP_KINDS) {
      const seed = propSeed(kind, 2, { to: { x: 8, z: 4 } });
      const boxes = boxesFor(kind, seed);
      expect(boxes.length, `${kind} produced no boxes`).toBeGreaterThan(0);
      expect(allFinite(boxes), `${kind} has a non-finite box`).toBe(true);
      expect(bottom(boxes), `${kind} sinks below the plate`).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('places the base on the plate, not at y = 0 world', () => {
    const bench = boxesFor('bench');
    expect(Math.min(...bench.map((b) => b.y - b.h / 2))).toBeGreaterThanOrEqual(PLATE_Y - 1e-9);
  });
});

describe('human scale', () => {
  it('keeps seats, tables, lamps, umbrellas, bollards, signs, and cats human sized', () => {
    const seatTop = (boxes: readonly Box[]): number => {
      const wood = boxes.filter((b) => b.material === 'wood' && b.h < 0.1);
      return Math.max(...wood.map((b) => b.y + b.h / 2)) - PLATE_Y;
    };
    expect(seatTop(boxesFor('bench'))).toBeGreaterThanOrEqual(0.42);
    expect(seatTop(boxesFor('bench'))).toBeLessThanOrEqual(0.5);
    expect(seatTop(boxesFor('cafe-table'))).toBeGreaterThanOrEqual(0.7);
    expect(seatTop(boxesFor('cafe-table'))).toBeLessThanOrEqual(0.76);
    expect(seatTop(boxesFor('cafe-chair'))).toBeGreaterThanOrEqual(0.4);
    expect(seatTop(boxesFor('cafe-chair'))).toBeLessThanOrEqual(0.5);

    expect(top(boxesFor('lamp-post'))).toBeGreaterThanOrEqual(3.0);
    expect(top(boxesFor('lamp-post'))).toBeLessThanOrEqual(3.6);
    expect(top(boxesFor('umbrella'))).toBeGreaterThanOrEqual(2.2);
    expect(top(boxesFor('umbrella'))).toBeLessThanOrEqual(2.6);
    expect(top(boxesFor('bollard'))).toBeGreaterThanOrEqual(0.7);
    expect(top(boxesFor('bollard'))).toBeLessThanOrEqual(0.9);
    expect(top(boxesFor('signboard'))).toBeGreaterThanOrEqual(1.0);
    expect(top(boxesFor('signboard'))).toBeLessThanOrEqual(1.4);
    expect(top(boxesFor('cat'))).toBeGreaterThanOrEqual(0.25);
    expect(top(boxesFor('cat'))).toBeLessThanOrEqual(0.35);
  });
});

describe('seed transforms', () => {
  it('applies yaw to the footprint', () => {
    const straight = boxesFor('bench', propSeed('bench', 0, { x: 0, z: 0, yaw: 0 }));
    const turned = boxesFor('bench', propSeed('bench', 0, { x: 0, z: 0, yaw: 90 }));
    expect(spanX(straight)).toBeGreaterThan(1.4);
    expect(spanX(turned)).toBeLessThan(0.7);
    expect(spanZ(turned)).toBeGreaterThan(1.4);
  });

  it('clamps scale into 0.7..1.7', () => {
    const tiny = boxesFor('lamp-post', propSeed('lamp-post', 0, { scale: 0.1 }));
    const floor = boxesFor('lamp-post', propSeed('lamp-post', 0, { scale: 0.7 }));
    expect(top(tiny)).toBeCloseTo(top(floor), 6);
    expect(clampScale(0.1)).toBe(0.7);
    expect(clampScale(9)).toBe(1.7);
  });

  it('is deterministic for the same seed', () => {
    for (const kind of PROP_KINDS) {
      const seed = propSeed(kind, 3, { yaw: 22, scale: 1.3, to: { x: 5, z: 2 } });
      expect(propBoxes(kind, seed)).toEqual(propBoxes(kind, seed));
    }
  });
});

describe('public-space budgets', () => {
  it('keeps 120 synthetic props under 25k triangles', () => {
    let triangles = 0;
    for (let i = 0; i < 120; i++) {
      const kind = PROP_KINDS[i % PROP_KINDS.length]!;
      const seed = propSeed(kind, i, { to: { x: 6, z: 3 } });
      triangles += propBoxes(kind, seed).length * 12;
    }
    expect(triangles).toBeGreaterThan(1000);
    expect(triangles).toBeLessThan(25000);
  });
});

describe('lamp strings and laundry lines', () => {
  it('spans to the second endpoint', () => {
    const boxes = boxesFor('lamp-string', propSeed('lamp-string', 0, { x: 0, z: 0, scale: 1, to: { x: 6, z: 0 } }));
    expect(Math.max(...boxes.map((b) => b.x + b.w / 2))).toBeGreaterThan(5.9);
    expect(boxes.length).toBeGreaterThan(10);
    const fallback = boxesFor('lamp-string', propSeed('lamp-string', 0, { x: 0, z: 0, scale: 1, to: undefined }));
    expect(Math.max(...fallback.map((b) => b.x + b.w / 2))).toBeLessThan(4.2);
  });

  it('hangs cloth on laundry lines', () => {
    const boxes = boxesFor('laundry-line', propSeed('laundry-line', 0, { x: 0, z: 0, scale: 1, to: { x: 5, z: 0 } }));
    expect(boxes.some((b) => b.material === 'fabric')).toBe(true);
  });
});

describe('canal and keep-out rules', () => {
  const canal = {
    points: [
      { x: 20, z: -10 },
      { x: 20, z: 10 },
    ],
    widths: [6],
  };

  it('rejects furniture over water but keeps lamps, bollards, and planters', () => {
    expect(insideCanalWater(20, 0, canal)).toBe(true);
    expect(propAllowed(propSeed('bench', 0, { x: 20, z: 0 }), canal)).toBe(false);
    expect(propAllowed(propSeed('lamp-post', 0, { x: 20, z: 0 }), canal)).toBe(true);
    expect(propAllowed(propSeed('bollard', 0, { x: 20, z: 0 }), canal)).toBe(true);
    expect(propAllowed(propSeed('planter', 0, { x: 20, z: 0 }), canal)).toBe(true);
    expect(propAllowed(propSeed('bench', 0, { x: 10, z: 0 }), canal)).toBe(true);
  });

  it('applies feature and explicit keep-outs', () => {
    const bench = propSeed('bench', 0, { x: 2, z: 2 });
    expect(propAllowed(bench, undefined, [{ x: 2, z: 2, radius: 1 }])).toBe(false);
    expect(propAllowed(bench, undefined, [], [{ x: 2, z: 2, radius: 1 }])).toBe(false);
  });
});

describe('vegetation dedupe', () => {
  const veg = (id: string, kind: VegetationSeed['kind'], x: number, z: number): VegetationSeed => ({
    id,
    kind,
    x,
    z,
    yaw: 0,
    scale: 1,
  });

  it('drops overlapping seeds of the same family', () => {
    expect(dedupeVegetation([veg('a', 'tree', 0, 0), veg('b', 'tree', 0.2, 0.2)])).toHaveLength(1);
    expect(dedupeVegetation([veg('a', 'shrub', 0, 0), veg('b', 'shrub', 0.7, 0)])).toHaveLength(2);
  });

  it('prefers blossom when a tree and blossom overlap', () => {
    const kept = dedupeVegetation([veg('a', 'tree', 0, 0), veg('b', 'blossom', 0.1, 0)]);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.kind).toBe('blossom');
  });
});
