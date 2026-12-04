import { describe, expect, it } from 'vitest';
import { ambientForArea } from '../../reservedSites';
import type { AmbientVolume } from '../../reservedSites';
import { buildLandmark } from './landmark';

function bounds(boxes: ReturnType<typeof buildLandmark>['boxes']) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
  }
  return { minX, maxX, minZ, maxZ, maxY };
}

/** X extent of boxes whose vertical span overlaps [y0, y1]. */
function widthBetween(boxes: ReturnType<typeof buildLandmark>['boxes'], y0: number, y1: number): number {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const b of boxes) {
    const top = b.y + b.h / 2;
    const bottom = b.y - b.h / 2;
    if (top < y0 || bottom > y1) continue;
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
  }
  return maxX - minX;
}

function landmarkVolume(): AmbientVolume {
  const volume = ambientForArea([0, 0]).find((v) => v.kind === 'landmark');
  if (!volume) throw new Error('opening landmark volume missing');
  return volume;
}

describe('Nocity Tower', () => {
  const volume = landmarkVolume();
  const built = buildLandmark(volume);
  const b = bounds(built.boxes);
  const tx = (volume.footprint.x0 + volume.footprint.x1) / 2;
  const tz = (volume.footprint.z0 + volume.footprint.z1) / 2;

  it('is deterministic', () => {
    expect(buildLandmark(landmarkVolume()).boxes).toStrictEqual(built.boxes);
  });

  it('reaches 12.5..13.2 high', () => {
    expect(b.maxY).toBeGreaterThanOrEqual(12.5);
    expect(b.maxY).toBeLessThanOrEqual(13.2);
  });

  it('is an articulated tower: base wider than shaft, with setbacks', () => {
    const baseWidth = widthBetween(built.boxes, 0.3, 2.8);
    const shaftWidth = widthBetween(built.boxes, 4.1, 6.2);
    const upperWidth = widthBetween(built.boxes, 8.0, 9.2);
    expect(baseWidth).toBeGreaterThan(shaftWidth + 0.2);
    expect(shaftWidth).toBeGreaterThan(upperWidth + 0.2);
    const widths = new Set([baseWidth.toFixed(2), shaftWidth.toFixed(2), upperWidth.toFixed(2)]);
    expect(widths.size).toBeGreaterThanOrEqual(3);
  });

  it('has a gallery with railing', () => {
    const railing = built.boxes.filter((box) => box.material === 'metal' && box.y > 7.1 && box.y < 7.8);
    expect(railing.length).toBeGreaterThan(20);
    const span =
      Math.max(...railing.map((box) => box.x + box.w / 2)) - Math.min(...railing.map((box) => box.x - box.w / 2));
    expect(span).toBeGreaterThan(1.6);
  });

  it('puts the beacon at the very top', () => {
    const beacon = built.boxes.filter((box) => box.material === 'beacon');
    expect(beacon.length).toBeGreaterThan(0);
    const beaconTop = Math.max(...beacon.map((box) => box.y + box.h / 2));
    expect(beaconTop).toBeGreaterThanOrEqual(b.maxY - 1e-6);
  });

  it('has clock or sign elements on all four faces', () => {
    const emissive = built.boxes.filter(
      (box) =>
        (box.material === 'lamp' || box.material === 'sign' || box.material === 'neon') && box.y > 5.4 && box.y < 6.8,
    );
    expect(emissive.some((box) => box.z + box.d / 2 >= tz + 1.0)).toBe(true);
    expect(emissive.some((box) => box.z - box.d / 2 <= tz - 1.0)).toBe(true);
    expect(emissive.some((box) => box.x + box.w / 2 >= tx + 0.7)).toBe(true);
    expect(emissive.some((box) => box.x - box.w / 2 <= tx - 0.7)).toBe(true);
  });

  it('stays inside the footprint (0.15 front overhang only)', () => {
    expect(b.minX).toBeGreaterThanOrEqual(tx - 1.1 - 1e-6);
    expect(b.maxX).toBeLessThanOrEqual(tx + 1.1 + 1e-6);
    expect(b.minZ).toBeGreaterThanOrEqual(tz - 1.6 - 1e-6);
    expect(b.maxZ).toBeLessThanOrEqual(tz + 1.6 + 0.15 + 1e-6);
  });

  it('stays inside the 400..900 box budget', () => {
    expect(built.boxes.length).toBeGreaterThanOrEqual(400);
    expect(built.boxes.length).toBeLessThanOrEqual(900);
  });

  it('returns a palette and accent', () => {
    expect(built.palette).toBeGreaterThanOrEqual(0);
    expect(built.palette).toBeLessThan(6);
    expect(built.accent).toBeGreaterThanOrEqual(0);
    expect(built.accent).toBeLessThan(5);
  });
});
