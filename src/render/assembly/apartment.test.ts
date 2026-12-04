/**
 * Focused visual-reset checks for the rebuilt apartment.
 *
 * These tests protect the approved massing: a 4–6 storey residential block with
 * stacked balconies, a legible entrance and a roof terrace. They describe the
 * silhouette and frontage, not a passing build.
 */
import { describe, expect, it } from 'vitest';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import { assemble } from './assemble';
import { assembleApartment } from './apartment';
import type { AssemblyOutput } from './types';
import { partBoxes } from './types';

const EPSILON = 1e-6;

function apartmentAt(lot: readonly [number, number]): AssemblyOutput {
  return assembleApartment({
    threadId: 'apartment-visual-probe',
    family: 'apartment',
    site: placementForSite(siteForLot([lot[0], lot[1]])),
    seed: 7,
    intent: 'initial',
  });
}

/** Distinct horizontal window rows, clustered so a floor is one row. */
function windowRows(output: AssemblyOutput): number[] {
  const ys = [...new Set(output.boxes.filter((b) => b.material === 'window').map((b) => Math.round(b.y * 100) / 100))];
  ys.sort((a, b) => a - b);
  const rows: number[] = [];
  for (const y of ys) {
    const last = rows[rows.length - 1];
    if (last === undefined || y - last > 0.6) rows.push(y);
  }
  return rows;
}

describe('rebuilt apartment form', () => {
  const apartment = apartmentAt([2, 0]);

  it('is a 4–6 storey residential block, not a generic box', () => {
    const height = apartment.bounds.max.y - apartment.bounds.min.y;
    expect(height).toBeGreaterThanOrEqual(9);
    expect(height).toBeLessThanOrEqual(15);
    const rows = windowRows(apartment);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.length).toBeLessThanOrEqual(6);
  });

  it('stacks balconies with iron railings and French doors', () => {
    const frontage = partBoxes(apartment, 'frontage');
    const railings = frontage.filter((b) => b.material === 'metal');
    expect(railings.length).toBeGreaterThanOrEqual(20);
    const detail = partBoxes(apartment, 'detail');
    const frenchDoors = detail.filter((b) => b.material === 'window');
    expect(frenchDoors.length).toBeGreaterThanOrEqual(8);
  });

  it('has a legible entrance with canopy, steps and a mailbox', () => {
    const frontage = partBoxes(apartment, 'frontage');
    expect(frontage.some((b) => b.material === 'stone' && b.y < PLATE + 0.3)).toBe(true);
    expect(frontage.some((b) => b.material === 'metal' && Math.abs(b.x - apartment.anchors.entry.x) > 0.6)).toBe(true);
    const detail = partBoxes(apartment, 'detail');
    const canopy = detail.find((b) => b.material === 'trim' && b.y > PLATE + 2.4 && b.y < PLATE + 3.0 && b.d >= 0.5);
    expect(canopy).toBeDefined();
  });

  it('carries a real roof terrace with parapet, pergola, water tank and chimney', () => {
    const roof = partBoxes(apartment, 'roof');
    const materials = new Set(roof.map((b) => b.material));
    expect(materials.has('roof')).toBe(true);
    expect(materials.has('trim')).toBe(true);
    expect(materials.has('wood')).toBe(true);
    expect(materials.has('metal')).toBe(true);
    expect(roof.some((b) => b.material === 'metal' && b.y - b.h / 2 > PLATE + 12)).toBe(true);
  });

  it('keeps residential grammar: no shop glass and no interior part', () => {
    expect(partBoxes(apartment, 'frontage').filter((b) => b.material === 'glass')).toHaveLength(0);
    expect(partBoxes(apartment, 'frontage').filter((b) => b.material === 'window').length).toBeGreaterThanOrEqual(6);
    expect(partBoxes(apartment, 'interior')).toHaveLength(0);
    expect(apartment.parts.map((part) => part.id)).not.toContain('interior');
  });

  it('stays inside the site footprint on all sixteen opening sites', () => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const output = apartmentAt([x, y]);
        const site = placementForSite(siteForLot([x, y]));
        expect(output.bounds.min.x, `${site.siteKey} min.x`).toBeGreaterThanOrEqual(site.footprint.x0 - EPSILON);
        expect(output.bounds.max.x, `${site.siteKey} max.x`).toBeLessThanOrEqual(site.footprint.x1 + EPSILON);
        expect(output.bounds.min.z, `${site.siteKey} min.z`).toBeGreaterThanOrEqual(site.footprint.z0 - EPSILON);
        expect(output.bounds.max.z, `${site.siteKey} max.z`).toBeLessThanOrEqual(site.footprint.z1 + EPSILON);
        expect(output.bounds.min.y).toBeGreaterThanOrEqual(PLATE - EPSILON);
      }
    }
  });

  it('keeps a bounded box budget', () => {
    expect(apartment.boxes.length).toBeGreaterThanOrEqual(500);
    expect(apartment.boxes.length).toBeLessThanOrEqual(1000);
  });

  it('still rejects the developed intent', () => {
    expect(() =>
      assemble({
        threadId: 'x',
        family: 'apartment',
        site: placementForSite(siteForLot([2, 0])),
        seed: 1,
        intent: 'developed',
      }),
    ).toThrow(/apartment growth is not implemented/);
  });
});
