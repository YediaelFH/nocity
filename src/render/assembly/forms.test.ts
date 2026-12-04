/**
 * Focused checks for the two complete initial forms (city-renderer Task 7.1).
 *
 * Task 5.2 already owns the proof property. These are ordinary unit tests for
 * determinism, family distinction, entrance/sign anchors, the café's real
 * interior depth planes and the site-envelope fit of both forms.
 */
import { describe, expect, it } from 'vitest';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import { assemble } from './assemble';
import { CAFE_FACE_INSET } from './cafe';
import { buildInitialForms, fitsSiteEnvelope } from './forms';
import type { AssemblyFamily, AssemblyOutput } from './types';
import { partBoxes } from './types';

const EPSILON = 1e-6;

function assembleAt(family: AssemblyFamily, lot: readonly [number, number], seed = 7): AssemblyOutput {
  return assemble({
    threadId: `form-probe-${family}`,
    family,
    site: placementForSite(siteForLot([lot[0], lot[1]])),
    seed,
    intent: 'initial',
  });
}

function outward(output: AssemblyOutput): 1 | -1 {
  return output.facing === 'south' ? 1 : -1;
}

/** Distance behind the façade plane, in the building's inward direction. */
function behindFace(output: AssemblyOutput, z: number): number {
  return (z - (output.anchors.sign.z)) * -outward(output);
}

describe('city-renderer initial forms (Task 7.1)', () => {
  const forms = buildInitialForms();
  const cafe = forms.forms.find((entry) => entry.family === 'cafe')!;
  const apartment = forms.forms.find((entry) => entry.family === 'apartment')!;

  it('assembles both approved families deterministically through the B boundary', () => {
    expect(forms.intent).toBe('initial');
    expect(forms.forms.map((entry) => entry.family)).toEqual(['cafe', 'apartment']);
    expect(forms.forms.map((entry) => entry.site.siteKey)).toEqual(['0:0:0:0', '0:0:2:0']);
    expect(buildInitialForms()).toEqual(forms);
    for (const entry of forms.forms) {
      const repeat = assemble({
        threadId: entry.threadId,
        family: entry.family,
        site: entry.site,
        seed: entry.seed,
        intent: 'initial',
      });
      expect(repeat).toEqual(entry.output);
      expect(entry.output.intent).toBe('initial');
      expect(entry.output.family).toBe(entry.family);
      expect(entry.output.boxes.length).toBeGreaterThan(20);
    }
  });

  it('distinguishes the families by silhouette and use, not by a label or lighting', () => {
    const cafeHeight = cafe.output.bounds.max.y - cafe.output.bounds.min.y;
    const apartmentHeight = apartment.output.bounds.max.y - apartment.output.bounds.min.y;
    // The apartment reads as a residential block, the café as a two-storey
    // café with a terrace; the height gap is still unmistakable at street level.
    expect(apartmentHeight).toBeGreaterThanOrEqual(cafeHeight + 5);
    expect(cafeHeight).toBeGreaterThanOrEqual(5);
    expect(cafeHeight).toBeLessThanOrEqual(8);
    expect(apartmentHeight).toBeGreaterThan(7.5);

    // Residential grammar: stacked windows, no shop glass and no open interior.
    const apartmentWindows = partBoxes(apartment.output, 'frontage').filter((box) => box.material === 'window');
    expect(apartmentWindows.length).toBeGreaterThanOrEqual(6);
    expect(partBoxes(apartment.output, 'frontage').filter((box) => box.material === 'glass')).toHaveLength(0);
    expect(partBoxes(apartment.output, 'interior')).toHaveLength(0);
    expect(apartment.output.parts.map((part) => part.id)).not.toContain('interior');

    // Café grammar: a real room, a mullioned glazed frontage and a balcony
    // balustrade, but still no stacked residential window grid in the frontage.
    expect(partBoxes(cafe.output, 'interior').length).toBeGreaterThan(0);
    expect(partBoxes(cafe.output, 'frontage').filter((box) => box.material === 'glass').length).toBeGreaterThanOrEqual(
      3,
    );
    expect(partBoxes(cafe.output, 'frontage').filter((box) => box.material === 'window')).toHaveLength(0);
    expect(cafe.output.parts.map((part) => part.id)).not.toContain('wing');
  });

  it('keeps the entrance on the site entry line and the sign above it for both families', () => {
    for (const entry of forms.forms) {
      const output = entry.output;
      const { site } = entry;
      const doors = partBoxes(output, 'entrance').filter((box) => box.material === 'door');
      const door = doors.find((box) => Math.abs(box.x - site.entry.x) <= EPSILON) ?? doors[0];
      const sign = partBoxes(output, 'sign')[0];
      expect(door).toBeDefined();
      expect(sign).toBeDefined();
      if (!door || !sign) continue;
      const doorBottom = Math.min(...doors.map((box) => box.y - box.h / 2));
      const doorTop = Math.max(...doors.map((box) => box.y + box.h / 2));
      const signOut = outward(output);

      // Door centre on the entry x, outer face exactly on the entry line.
      expect(door.x).toBeCloseTo(site.entry.x, 6);
      expect(door.z + signOut * (door.d / 2)).toBeCloseTo(site.entry.z, 6);
      expect(doorBottom).toBeGreaterThanOrEqual(PLATE);
      expect(doorTop).toBeLessThan(output.bounds.max.y);

      // Sign centred on the door, above it, on the inset frontage plane.
      expect(sign.x).toBeCloseTo(site.entry.x, 6);
      expect(sign.z).toBeCloseTo(site.entry.z - signOut * CAFE_FACE_INSET, 6);
      expect(sign.y - sign.h / 2).toBeGreaterThanOrEqual(doorTop - EPSILON);

      // Anchors echo the resolved site and the door's vertical centre, not a
      // second address.
      expect(output.anchors.entry.x).toBe(site.entry.x);
      expect(output.anchors.entry.z).toBe(site.entry.z);
      expect(output.anchors.entry.y).toBeCloseTo((doorBottom + doorTop) / 2, 6);
      expect(output.anchors.approach).toEqual({ x: site.approach.x, y: PLATE, z: site.approach.z });
      expect(output.anchors.sign).toEqual({ x: site.entry.x, y: sign.y, z: sign.z, w: sign.w, h: sign.h });
    }
  });

  it('gives the café genuine interior depth planes behind its front opening', () => {
    const interior = partBoxes(cafe.output, 'interior');
    expect(interior.length).toBeGreaterThanOrEqual(6);
    const planes = [...new Set(interior.map((box) => Math.round(behindFace(cafe.output, box.z) * 1000) / 1000))].sort(
      (a, b) => a - b,
    );
    expect(planes.length).toBeGreaterThanOrEqual(3);
    // The visible room starts behind the façade and reaches over a metre deep.
    expect(planes[0]).toBeGreaterThan(0.15);
    expect(planes[planes.length - 1]).toBeGreaterThan(1.0);
    // Every interior box stays inside the building volume.
    expect(interior.every((box) => behindFace(cafe.output, box.z) > 0 && behindFace(cafe.output, box.z) < 2.0)).toBe(
      true,
    );

    // The central opening is open in the core: no core box covers the eye
    // point at mid-opening height, so the depth is not a painted façade.
    const faceZ = cafe.output.anchors.sign.z;
    const eyeY = PLATE + 0.18 + 1.0;
    const covered = partBoxes(cafe.output, 'core').some(
      (box) =>
        Math.abs(box.x - cafe.output.anchors.entry.x) <= box.w / 2 &&
        Math.abs(eyeY - box.y) <= box.h / 2 &&
        Math.abs(faceZ - box.z) <= box.d / 2,
    );
    expect(covered).toBe(false);
  });

  it('keeps both initial forms inside the site envelope on every opening site', () => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        for (const family of ['cafe', 'apartment'] as const) {
          const output = assembleAt(family, [x, y]);
          const site = placementForSite(siteForLot([x, y]));
          expect(fitsSiteEnvelope(output, site), `${family} ${site.siteKey}`).toBe(true);
          const { min, max } = output.bounds;
          expect(min.x).toBeGreaterThanOrEqual(site.footprint.x0 - EPSILON);
          expect(max.x).toBeLessThanOrEqual(site.footprint.x1 + EPSILON);
          expect(min.z).toBeGreaterThanOrEqual(site.footprint.z0 - EPSILON);
          expect(max.z).toBeLessThanOrEqual(site.footprint.z1 + EPSILON);
          expect(min.y).toBeCloseTo(PLATE, 6);
        }
      }
    }
    // The approved review forms themselves fit.
    expect(cafe.fitsEnvelope).toBe(true);
    expect(apartment.fitsEnvelope).toBe(true);
  });

  it('keeps the apartment base and entrance as separate, repeatable parts', () => {
    const first = assembleAt('apartment', [2, 0], 11);
    const second = assembleAt('apartment', [2, 0], 99);
    // Only seeded detail may vary; the base, entrance and anchors do not.
    expect(partBoxes(second, 'foundation')).toEqual(partBoxes(first, 'foundation'));
    expect(partBoxes(second, 'entrance')).toEqual(partBoxes(first, 'entrance'));
    expect(partBoxes(second, 'sign')).toEqual(partBoxes(first, 'sign'));
    expect(second.anchors).toEqual(first.anchors);
    expect(second.bounds).toEqual(first.bounds);
    expect(partBoxes(second, 'detail')).not.toEqual(partBoxes(first, 'detail'));
  });
});
