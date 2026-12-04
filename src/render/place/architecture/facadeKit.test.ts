import { describe, expect, it } from 'vitest';
import { MATERIAL_IDS } from '../../../core/kit';
import type { Box, MaterialId } from '../../../core/kit';
import {
  arcade,
  awning,
  balcony,
  bayWindow,
  buildMass,
  chimney,
  cornice,
  dormer,
  flowerBox,
  hangingSign,
  pilaster,
  roofTerrace,
  shutter,
  storefront,
  stringCourse,
  stringLights,
  vine,
  waterTank,
  windowBay,
} from './facadeKit';
import type { PlaceFacadeFeature, PlaceMassSeed } from './facadeKit';

const VALID = new Set<MaterialId>(MATERIAL_IDS);

function bounds(boxes: readonly Box[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

const ALL_FEATURES: readonly PlaceFacadeFeature[] = [
  'awning',
  'balcony',
  'bay',
  'sign',
  'storefront',
  'arcade',
  'dormer',
  'roof-terrace',
  'string-lights',
  'vine',
  'shutters',
  'flower-box',
];

function seed(facing: 0 | 1 | 2 | 3): PlaceMassSeed {
  return {
    id: `test-${facing}`,
    x: 5,
    z: 11,
    width: 2.6,
    depth: 2.8,
    height: 6.6,
    facing,
    style: 'inn',
    roof: 'mansard',
    palette: 5,
    accent: 0,
    features: ALL_FEATURES,
    setback: 0.4,
  };
}

describe('facade vocabulary', () => {
  const parts: Array<[string, Box[]]> = [
    ['storefront', storefront(1.4, 2.2)],
    ['windowBay', windowBay(0.55, 1.2)],
    ['balcony', balcony(1.4, 0.6)],
    ['awning', awning(1.6, 0.7)],
    ['bayWindow', bayWindow(0.7, 1.4, 0.3)],
    ['cornice', cornice(2.0, 2.4, 3.0)],
    ['stringCourse', stringCourse(2.0, 3.0)],
    ['pilaster', pilaster(2.4, 0.8)],
    ['shutter', shutter(0.55, 1.2)],
    ['flowerBox', flowerBox(0.7)],
    ['hangingSign', hangingSign(0.42, 0.42)],
    ['dormer', dormer(0.5, 0.5)],
    ['chimney', chimney(0.24, 0.9)],
    ['roofTerrace', roofTerrace(1.6, 1.8, { pergola: true })],
    ['waterTank', waterTank(0.24, 0.6)],
    ['arcade', arcade(1.8, 2.6)],
    ['vine', vine(0.8, 1.6)],
    ['stringLights', stringLights(1.8)],
  ];

  it('returns finite, sized boxes with only existing materials', () => {
    for (const [name, boxes] of parts) {
      expect(boxes.length, name).toBeGreaterThan(3);
      for (const b of boxes) {
        for (const value of [b.x, b.y, b.z, b.w, b.h, b.d]) {
          expect(Number.isFinite(value), `${name} has a non-finite value`).toBe(true);
        }
        expect(b.w, name).toBeGreaterThan(0);
        expect(b.h, name).toBeGreaterThan(0);
        expect(b.d, name).toBeGreaterThan(0);
        expect(VALID.has(b.material), `${name} uses ${b.material}`).toBe(true);
      }
    }
  });

  it('projects frontage parts toward +z', () => {
    for (const name of ['storefront', 'balcony', 'awning', 'bayWindow', 'hangingSign', 'flowerBox', 'cornice']) {
      const boxes = parts.find(([n]) => n === name)?.[1] ?? [];
      expect(bounds(boxes).maxZ, name).toBeGreaterThan(0.05);
    }
  });

  it('recesses window glazing behind projecting sills or frames', () => {
    const boxes = windowBay(0.6, 1.2);
    const glass = boxes.filter((b) => b.material === 'glass' || b.material === 'window');
    const frame = boxes.filter((b) => b.material === 'trim' || b.material === 'stone');
    expect(glass.length).toBeGreaterThan(0);
    expect(frame.length).toBeGreaterThan(0);
    const glassFront = Math.max(...glass.map((b) => b.z + b.d / 2));
    const frameFront = Math.max(...frame.map((b) => b.z + b.d / 2));
    expect(frameFront - glassFront).toBeGreaterThanOrEqual(0.06);
  });
});

describe('buildMass', () => {
  it('is deterministic', () => {
    const a = buildMass(seed(2));
    const b = buildMass(seed(2));
    expect(a.boxes).toStrictEqual(b.boxes);
    expect(a.palette).toBe(5);
    expect(a.accent).toBe(0);
  });

  it('has a base, body, stacked volumes, cornice and roof top', () => {
    const s = seed(2);
    const { boxes } = buildMass(s);
    const wallBands = new Set(boxes.filter((b) => b.material === 'wall' && b.h > 0.8).map((b) => b.y.toFixed(2)));
    expect(wallBands.size).toBeGreaterThanOrEqual(2);
    expect(boxes.some((b) => b.material === 'stone' && b.y < 0.4)).toBe(true);
    expect(
      boxes.some((b) => b.material === 'trim' && b.y > s.height - 0.4 && b.y < s.height + 0.6 && b.w > s.width * 0.7),
    ).toBe(true);
    expect(bounds(boxes).maxY).toBeGreaterThan(s.height + 0.3);
  });

  it('has upper-floor windows and a ground-floor public frontage', () => {
    const s = seed(2);
    const boxes = buildMass(s).boxes;
    expect(boxes.some((b) => (b.material === 'window' || b.material === 'glass') && b.y > 3.2)).toBe(true);
    expect(
      boxes.some(
        (b) =>
          (b.material === 'door' || b.material === 'glass' || b.material === 'window') && b.y < 2.2 && b.z > s.z + 0.2,
      ),
    ).toBe(true);
    expect(boxes.some((b) => b.material === 'sign')).toBe(true);
  });

  it('fits the footprint for all four facings (0.20 front allowance)', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const s = seed(facing);
      const boxes = buildMass(s).boxes;
      const b = bounds(boxes);
      const halfX = facing === 1 || facing === 3 ? s.depth / 2 : s.width / 2;
      const halfZ = facing === 1 || facing === 3 ? s.width / 2 : s.depth / 2;
      expect(b.minX, `facing ${facing} west`).toBeGreaterThanOrEqual(s.x - halfX - 1e-6);
      expect(b.maxX, `facing ${facing} east`).toBeLessThanOrEqual(s.x + halfX + 1e-6);
      expect(b.minZ, `facing ${facing} north`).toBeGreaterThanOrEqual(s.z - halfZ - 1e-6);
      expect(b.maxZ, `facing ${facing} south`).toBeLessThanOrEqual(s.z + halfZ + 1e-6);
      expect(b.minY).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('turns the local +z front toward the lane for each facing', () => {
    const directions: Record<number, [number, number]> = {
      0: [0, -1],
      1: [1, 0],
      2: [0, 1],
      3: [-1, 0],
    };
    for (const facing of [0, 1, 2, 3] as const) {
      const s = seed(facing);
      const boxes = buildMass(s).boxes;
      const [dx, dz] = directions[facing] ?? [0, 1];
      const frontage = boxes.filter((b) => b.material === 'sign' || b.material === 'door' || b.material === 'lamp');
      expect(frontage.length).toBeGreaterThan(0);
      const offset = frontage.some((b) => {
        const ox = b.x - s.x;
        const oz = b.z - s.z;
        return ox * dx + oz * dz > 0.2;
      });
      expect(offset, `facing ${facing} has frontage on the lane side`).toBe(true);
    }
  });
});
