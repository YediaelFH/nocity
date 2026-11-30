import { describe, expect, it } from 'vitest';
import { generateDescriptor } from '../descriptor';
import type { ThreadShapeInput } from '../descriptor';
import { frameOf } from './frame';
import { buildOverlays } from './overlays';
import type { Box, MaterialId } from './types';

function overlaysFor(overrides: Partial<ThreadShapeInput> = {}): { boxes: Box[]; floorHeight: number } {
  const descriptor = generateDescriptor({
    thread: 'work-orders',
    floors: 4,
    reopenedFloors: [],
    beacon: false,
    title: 'Orders up, revenue down',
    district: 'Work',
    ...overrides,
  });
  const frame = frameOf(descriptor);
  const sign = { x: 0, y: frame.floorHeight * 0.8, z: frame.depth / 2, w: 1, h: 0.2 };
  const boxes = buildOverlays(descriptor, frame, sign, { x: 0, y: 5, z: 0 });
  return { boxes, floorHeight: frame.floorHeight };
}

const count = (boxes: Box[], material: MaterialId) => boxes.filter((b) => b.material === material).length;

describe('buildOverlays', () => {
  it('adds a scaffold only to a one-floor building', () => {
    expect(count(overlaysFor({ floors: 1 }).boxes, 'scaffold')).toBeGreaterThan(0);
    expect(count(overlaysFor({ floors: 2 }).boxes, 'scaffold')).toBe(0);
  });

  it('adds one reopen band at the bottom of each reopened floor', () => {
    const { boxes, floorHeight } = overlaysFor({ floors: 4, reopenedFloors: [2] });
    const bands = boxes.filter((b) => b.material === 'reopen');
    expect(bands).toHaveLength(1);
    const band = bands[0]!;
    expect(band.y - band.h / 2).toBeCloseTo(2 * floorHeight);
    expect(band.y + band.h / 2).toBeLessThanOrEqual(3 * floorHeight);
  });

  it('skips reopen indices past the drawn floors', () => {
    expect(count(overlaysFor({ floors: 3, reopenedFloors: [1, 7] }).boxes, 'reopen')).toBe(1);
  });

  it('adds the beacon lantern and beam only when the beacon is lit', () => {
    expect(count(overlaysFor({ beacon: true }).boxes, 'beacon')).toBe(2);
    expect(count(overlaysFor({ beacon: false }).boxes, 'beacon')).toBe(0);
  });

  it('always adds exactly one sign, whatever the title', () => {
    const a = overlaysFor({ title: 'Short' }).boxes.filter((b) => b.material === 'sign');
    const b = overlaysFor({ title: 'A much longer title for the same thread' }).boxes.filter(
      (box) => box.material === 'sign',
    );
    expect(a).toHaveLength(1);
    expect(b).toEqual(a);
  });
});
