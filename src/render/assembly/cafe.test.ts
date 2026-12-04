/**
 * Focused visual-reset checks for the rebuilt two-storey café.
 *
 * These tests protect the massing the owner approved: a recessed terrace, real
 * interior depth, two storeys, roof character and horizontal-only growth. They
 * are deliberately about the shape, not about a passing build.
 */
import { describe, expect, it } from 'vitest';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import { assembleCafe } from './cafe';
import type { AssemblyIntent, AssemblyOutput } from './types';
import { partBoxes } from './types';

const EPSILON = 1e-6;

function cafeAt(lot: readonly [number, number], intent: AssemblyIntent): AssemblyOutput {
  return assembleCafe({
    threadId: 'cafe-visual-probe',
    family: 'cafe',
    site: placementForSite(siteForLot([lot[0], lot[1]])),
    seed: 7,
    intent,
  });
}

/** Distinct horizontal window rows, clustered so muntins do not split a row. */
function windowRows(output: AssemblyOutput): number[] {
  // Storey windows live in the detail part; the roof dormer is not a storey.
  const ys = [
    ...new Set(
      partBoxes(output, 'detail')
        .filter((b) => b.material === 'window')
        .map((b) => Math.round(b.y * 100) / 100),
    ),
  ];
  ys.sort((a, b) => a - b);
  const rows: number[] = [];
  for (const y of ys) {
    const last = rows[rows.length - 1];
    if (last === undefined || y - last > 0.6) rows.push(y);
  }
  return rows;
}

/** Depth behind the sign plane, in the building's inward direction. */
function depthBehindFace(output: AssemblyOutput, z: number): number {
  const outward = output.facing === 'south' ? 1 : -1;
  return (z - output.anchors.sign.z) * -outward;
}

describe('rebuilt café form', () => {
  const initial = cafeAt([0, 0], 'initial');
  const developed = cafeAt([0, 0], 'developed');

  it('is a two-storey café, not a kiosk', () => {
    const height = initial.bounds.max.y - initial.bounds.min.y;
    expect(height).toBeGreaterThanOrEqual(6.2);
    expect(height).toBeLessThanOrEqual(7.4);
    const rows = windowRows(initial);
    // Ground row plus one upper row: two storeys, and nothing above.
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.some((y) => y > PLATE + 3.0 && y < PLATE + 5.5)).toBe(true);
    expect(rows.every((y) => y < PLATE + 5.5)).toBe(true);
  });

  it('has a recessed terrace with tables, chairs and a canopy', () => {
    const detail = partBoxes(initial, 'detail');
    // The table tops are the only 0.38 x 0.38 wood slabs.
    const tables = detail.filter(
      (b) => b.material === 'wood' && Math.abs(b.w - 0.38) < EPSILON && Math.abs(b.h - 0.04) < EPSILON,
    );
    expect(tables.length).toBeGreaterThanOrEqual(3);
    // At least two of them sit on the recessed ground terrace.
    const groundTables = tables.filter((b) => b.y < PLATE + 2.0 && depthBehindFace(initial, b.z) > 0.4);
    expect(groundTables.length).toBeGreaterThanOrEqual(2);
    const chairLegs = detail.filter((b) => b.material === 'metal' && b.h >= 0.44 && b.h <= 0.46);
    expect(chairLegs.length).toBeGreaterThanOrEqual(8);
    const canopies = detail.filter((b) => b.material === 'fabric');
    expect(canopies.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps a real interior room behind the recessed glazing', () => {
    const interior = partBoxes(initial, 'interior');
    expect(interior.length).toBeGreaterThanOrEqual(6);
    const depths = [...new Set(interior.map((b) => Math.round(depthBehindFace(initial, b.z) * 1000) / 1000))].sort(
      (a, b) => a - b,
    );
    expect(depths.length).toBeGreaterThanOrEqual(3);
    const first = depths[0];
    const last = depths[depths.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    if (first === undefined || last === undefined) return;
    expect(first).toBeGreaterThan(0.15);
    expect(last).toBeGreaterThan(1.0);
    expect(interior.every((b) => depthBehindFace(initial, b.z) > 0 && depthBehindFace(initial, b.z) < 2.0)).toBe(true);
  });

  it('gives the roof a mansard, a dormer and a chimney', () => {
    const roof = partBoxes(initial, 'roof');
    expect(roof.filter((b) => b.material === 'roof').length).toBeGreaterThanOrEqual(4);
    expect(roof.some((b) => b.material === 'window' && b.y > PLATE + 5.5)).toBe(true);
    expect(roof.some((b) => b.material === 'wall' && b.y - b.h / 2 > PLATE + 5.4)).toBe(true);
    expect(roof.some((b) => b.material === 'plant' || b.material === 'soil')).toBe(true);
  });

  it('stays inside the site footprint on all sixteen opening sites', () => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        for (const intent of ['initial', 'developed'] as const) {
          const output = cafeAt([x, y], intent);
          const site = placementForSite(siteForLot([x, y]));
          expect(output.bounds.min.x, `${site.siteKey} ${intent} min.x`).toBeGreaterThanOrEqual(
            site.footprint.x0 - EPSILON,
          );
          expect(output.bounds.max.x, `${site.siteKey} ${intent} max.x`).toBeLessThanOrEqual(
            site.footprint.x1 + EPSILON,
          );
          expect(output.bounds.min.z, `${site.siteKey} ${intent} min.z`).toBeGreaterThanOrEqual(
            site.footprint.z0 - EPSILON,
          );
          expect(output.bounds.max.z, `${site.siteKey} ${intent} max.z`).toBeLessThanOrEqual(
            site.footprint.z1 + EPSILON,
          );
          expect(output.bounds.min.y).toBeGreaterThanOrEqual(PLATE - EPSILON);
        }
      }
    }
  });

  it('keeps a bounded box budget for both intents', () => {
    expect(initial.boxes.length).toBeGreaterThanOrEqual(500);
    expect(initial.boxes.length).toBeLessThanOrEqual(1000);
    expect(developed.boxes.length).toBeGreaterThanOrEqual(500);
    expect(developed.boxes.length).toBeLessThanOrEqual(1000);
  });

  it('grows horizontally and keeps the entrance, sign and two storeys', () => {
    const entrance = partBoxes(initial, 'entrance');
    expect(partBoxes(developed, 'entrance')).toEqual(entrance);
    expect(developed.anchors.sign).toEqual(initial.anchors.sign);
    expect(developed.anchors.entry).toEqual(initial.anchors.entry);

    expect(developed.bounds.max.x - developed.bounds.min.x).toBeGreaterThan(
      initial.bounds.max.x - initial.bounds.min.x + 0.5,
    );
    expect(developed.bounds.max.y - initial.bounds.max.y).toBeLessThan(0.6);
    expect(developed.bounds.max.y - developed.bounds.min.y).toBeGreaterThanOrEqual(6.2);

    const developedRows = windowRows(developed);
    expect(developedRows.some((y) => y > PLATE + 3.0 && y < PLATE + 5.5)).toBe(true);
    expect(developedRows.every((y) => y < PLATE + 5.5)).toBe(true);
    expect(partBoxes(developed, 'wing').length).toBeGreaterThan(0);
  });
});
