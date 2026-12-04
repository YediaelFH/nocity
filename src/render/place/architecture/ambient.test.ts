import { describe, expect, it } from 'vitest';
import { ambientForArea } from '../../reservedSites';
import type { AmbientVolume } from '../../reservedSites';
import { buildAmbientMass, buildAmbientRow, LANE_CENTER_Z } from './ambient';
import type { AmbientMass } from './ambient';

function bounds(boxes: AmbientMass['boxes']) {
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

function openingVolumes(): AmbientVolume[] {
  return ambientForArea([0, 0]).filter((volume) => volume.kind !== 'landmark');
}

describe('opening ambient row', () => {
  const volumes = openingVolumes();
  const row = buildAmbientRow(openingVolumes());

  it('builds every non-landmark volume and faces the lane', () => {
    expect(row).toHaveLength(volumes.length);
    expect(row.length).toBeGreaterThanOrEqual(6);
    for (const mass of row) {
      expect(mass.boxes.length).toBeGreaterThan(0);
      expect(mass.seed.facing).toBe(2); // all opening masses sit north of the lane centre
      expect(mass.seed.z).toBeLessThan(LANE_CENTER_Z);
    }
  });

  it('has at least six distinct silhouettes', () => {
    const signatures = new Set(
      row.map((mass) => `${mass.seed.height.toFixed(2)}|${mass.seed.roof}|${mass.seed.style}|${mass.boxes.length}`),
    );
    expect(signatures.size).toBeGreaterThanOrEqual(6);
  });

  it('varies visible height by >=0.8 between adjacent masses', () => {
    for (let i = 1; i < row.length; i++) {
      const prev = row[i - 1];
      const next = row[i];
      if (!prev || !next) continue;
      const diff = Math.abs(bounds(prev.boxes).maxY - bounds(next.boxes).maxY);
      expect(diff, `${prev.id} vs ${next.id}`).toBeGreaterThanOrEqual(0.8 - 1e-6);
    }
  });

  it('varies roof type and palette between adjacent masses', () => {
    for (let i = 1; i < row.length; i++) {
      const prev = row[i - 1];
      const next = row[i];
      if (!prev || !next) continue;
      expect(prev.seed.roof, `${prev.id} vs ${next.id}`).not.toBe(next.seed.roof);
      expect(`${prev.palette}|${prev.seed.roof}`, `${prev.id} vs ${next.id}`).not.toBe(
        `${next.palette}|${next.seed.roof}`,
      );
    }
  });

  it('has at least three distinct visible heights across the row', () => {
    const heights = new Set(row.map((mass) => bounds(mass.boxes).maxY.toFixed(1)));
    expect(heights.size).toBeGreaterThanOrEqual(3);
  });

  it('is deterministic', () => {
    const a = buildAmbientRow(openingVolumes());
    const b = buildAmbientRow(openingVolumes());
    expect(a.map((mass) => mass.boxes)).toStrictEqual(b.map((mass) => mass.boxes));
    expect(a.map((mass) => mass.seed)).toStrictEqual(b.map((mass) => mass.seed));
  });

  it('keeps every mass inside its volume footprint (+0.25)', () => {
    for (const mass of row) {
      const volume = volumes.find((v) => v.id === mass.id);
      expect(volume).toBeDefined();
      if (!volume) continue;
      const b = bounds(mass.boxes);
      const { x0, z0, x1, z1 } = volume.footprint;
      expect(b.minX, mass.id).toBeGreaterThanOrEqual(x0 - 0.25);
      expect(b.maxX, mass.id).toBeLessThanOrEqual(x1 + 0.25);
      expect(b.minZ, mass.id).toBeGreaterThanOrEqual(z0 - 0.25);
      expect(b.maxZ, mass.id).toBeLessThanOrEqual(z1 + 0.25);
    }
  });

  it('keeps each mass within the 250..700 box budget', () => {
    for (const mass of row) {
      expect(mass.boxes.length, mass.id).toBeGreaterThanOrEqual(250);
      expect(mass.boxes.length, mass.id).toBeLessThanOrEqual(700);
    }
  });

  it('returns an empty mass for the landmark (owned by landmark.ts)', () => {
    const landmark = ambientForArea([0, 0]).find((volume) => volume.kind === 'landmark');
    expect(landmark).toBeDefined();
    if (!landmark) return;
    expect(buildAmbientMass(landmark).boxes).toHaveLength(0);
  });
});

describe('style mapping', () => {
  it('maps use kinds to distinct styles', () => {
    const byId = new Map(buildAmbientRow(openingVolumes()).map((mass) => [mass.id, mass.seed.style]));
    expect(byId.get('opening-workshop')).toBe('workshop');
    expect(byId.get('opening-garden')).toBe('garden-house');
    expect(byId.get('opening-inn')).toBe('inn');
    expect(byId.get('opening-shophouse')).toBe('shophouse');
    expect(byId.get('opening-focal-point')).toBe('market-hall');
    expect(byId.get('opening-arcade')).toBe('arcade');
  });
});
