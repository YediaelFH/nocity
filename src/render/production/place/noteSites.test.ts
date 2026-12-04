/**
 * Note placement seam: ordered site mapping, deterministic assignment, and
 * contract-only growth.
 *
 * Pure data and pure functions only; no PlayCanvas, DOM or clock.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fnv1a32 } from '../../../core/hash';
import { BAY_WIDTH, FLOOR_HEIGHT } from '../contract';
import type { BuildingSpec, PlacePlan } from '../contract';
import { NOTE_SITE_ORDER, PACKED_ROW_GAP, buildIntegratedPlacePlan, buildPlacePlan } from './district';
import { assignNoteSites, noteBuildingSpec } from './noteSites';
import type { NotePlacementInput } from './noteSites';

const EPS = 1e-6;

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

function rectOf(spec: BuildingSpec): Rect {
  return {
    x0: spec.x - spec.width / 2,
    z0: spec.z - spec.depth / 2,
    x1: spec.x + spec.width / 2,
    z1: spec.z + spec.depth / 2,
  };
}

function allMasses(plan: PlacePlan): BuildingSpec[] {
  return [...plan.buildings, ...plan.background];
}

/** Exactly one mass with this id across buildings and background. */
function massOf(plan: PlacePlan, id: string): BuildingSpec {
  const matches = allMasses(plan).filter((mass) => mass.id === id);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

/** Threads with distinct ids, in Placement_Order. */
function threadsOf(count: number, floors = 2): NotePlacementInput[] {
  return Array.from({ length: count }, (_, index) => ({
    threadId: `thread-${index}`,
    title: `Note ${index}`,
    floors,
  }));
}

describe('NOTE_SITE_ORDER', () => {
  it('maps each ordered note site onto exactly one existing mass in both plans', () => {
    expect(NOTE_SITE_ORDER).toHaveLength(8);
    expect(new Set(NOTE_SITE_ORDER.map((site) => site.siteKey)).size).toBe(8);
    expect(new Set(NOTE_SITE_ORDER.map((site) => site.massId)).size).toBe(8);
    expect(NOTE_SITE_ORDER.map((site) => site.kind)).toEqual([
      'cafe',
      'apartment',
      'frontage',
      'frontage',
      'frontage',
      'frontage',
      'frontage',
      'frontage',
    ]);

    for (const build of [buildPlacePlan, buildIntegratedPlacePlan]) {
      const plan = build();
      expect(plan.sites).toHaveLength(8);
      expect(plan.sites.map((site) => site.key)).toEqual(NOTE_SITE_ORDER.map((site) => site.siteKey));

      for (const definition of NOTE_SITE_ORDER) {
        const site = plan.sites.find((candidate) => candidate.key === definition.siteKey);
        expect(site).toBeDefined();
        expect(site!.facing).toBe(2);
        expect(site!.note).toBe(true);

        const mass = massOf(plan, definition.massId);
        const massRect = rectOf(mass);
        // Packed neighbour-row masses are inset by half the row gap per side.
        const inset = definition.massId.startsWith('neighbour-') ? PACKED_ROW_GAP / 2 : 0;
        expect(site!.x0).toBeCloseTo(massRect.x0 - inset, 6);
        expect(site!.z0).toBeCloseTo(massRect.z0, 6);
        expect(site!.z1).toBeCloseTo(massRect.z1, 6);
        if (definition.kind === 'cafe') {
          // The café site keeps the full growth envelope: the built mass plus a
          // reserved 2.8 m east terrace for exactly one whole bay.
          expect(site!.x1).toBeCloseTo(massRect.x1 + 2.8, 6);
          expect(massRect.x1).toBeCloseTo(0.7, 6);
        } else {
          expect(site!.x1).toBeCloseTo(massRect.x1 + inset, 6);
        }
      }
    }
  });
});

describe('assignNoteSites', () => {
  it('assigns threads in order with the documented seed and growth', () => {
    const threads = threadsOf(8, 4);
    const { placements, unplaced } = assignNoteSites(threads);

    expect(unplaced).toEqual([]);
    expect(placements).toHaveLength(8);
    placements.forEach((placement, index) => {
      const definition = NOTE_SITE_ORDER[index]!;
      expect(placement.threadId).toBe(threads[index]!.threadId);
      expect(placement.title).toBe(threads[index]!.title);
      expect(placement.siteKey).toBe(definition.siteKey);
      expect(placement.massId).toBe(definition.massId);
      expect(placement.kind).toBe(definition.kind);
      expect(placement.seed).toBe(fnv1a32(threads[index]!.threadId));
      expect(placement.bays).toBe(definition.kind === 'cafe' ? 1 : 0);
      expect(placement.storeys).toBe(definition.kind === 'apartment' ? 2 : 0);
    });
  });

  it('keeps the first eight placements and reports overflow in input order', () => {
    const threads = threadsOf(11);
    const { placements, unplaced } = assignNoteSites(threads);

    expect(placements.map((placement) => placement.threadId)).toEqual([
      'thread-0',
      'thread-1',
      'thread-2',
      'thread-3',
      'thread-4',
      'thread-5',
      'thread-6',
      'thread-7',
    ]);
    expect(unplaced).toEqual(['thread-8', 'thread-9', 'thread-10']);
  });

  it('is deterministic, input-pure and owns every returned object', () => {
    const threads = threadsOf(10, 3);
    const snapshot = structuredClone(threads);
    const first = assignNoteSites(threads);
    const second = assignNoteSites(threads);

    expect(second).toEqual(first);
    expect(threads).toEqual(snapshot);
    expect(second.placements[0]).not.toBe(first.placements[0]);

    // Mutating one result cannot leak into a later call.
    first.placements[0]!.seed = -1;
    first.placements[0]!.bays = 99;
    first.unplaced.push('leak');
    expect(assignNoteSites(threads)).toEqual(second);
  });

  it('keeps earlier placements stable as later threads arrive', () => {
    const threads = threadsOf(8, 5);
    for (let k = 0; k <= threads.length; k++) {
      const before = assignNoteSites(threads.slice(0, k));
      const after = assignNoteSites(threads.slice(0, k + 1));
      expect(after.placements.slice(0, k)).toEqual(before.placements);
    }
  });

  // Feature: place-visual, Property 6: Live note placement is append-only and one note per site
  it('is deterministic and prefix-stable for any thread list and prefix length', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            threadId: fc.string({ minLength: 1, maxLength: 24 }),
            title: fc.string({ maxLength: 40 }),
            floors: fc.integer({ min: 1, max: 12 }),
          }),
          { maxLength: 12 },
        ),
        fc.nat({ max: 12 }),
        (threads, rawPrefix) => {
          const prefix = Math.min(rawPrefix, threads.length);
          const full = assignNoteSites(threads);

          // Repeating the same input is deep-equal.
          expect(assignNoteSites(threads)).toEqual(full);
          // A prefix is exactly the prefix of the full assignment.
          expect(full.placements.slice(0, prefix)).toEqual(assignNoteSites(threads.slice(0, prefix)).placements);
          // The fixed order is used, never repeated, and overflow stays ordered.
          expect(full.placements.map((placement) => placement.siteKey)).toEqual(
            NOTE_SITE_ORDER.slice(0, full.placements.length).map((site) => site.siteKey),
          );
          expect(full.unplaced).toEqual(threads.slice(NOTE_SITE_ORDER.length).map((thread) => thread.threadId));
          // Growth only ever belongs to its own kind and stays inside the caps.
          full.placements.forEach((placement, index) => {
            const floors = threads[index]!.floors;
            const capped = Math.max(0, Math.min(2, floors - 1));
            if (placement.kind === 'cafe') {
              expect(placement.bays).toBe(Math.min(1, capped));
              expect(placement.storeys).toBe(0);
            } else if (placement.kind === 'apartment') {
              expect(placement.bays).toBe(0);
              expect(placement.storeys).toBe(capped);
            } else {
              expect(placement.bays).toBe(0);
              expect(placement.storeys).toBe(0);
            }
          });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('noteBuildingSpec', () => {
  it('grows a café east by whole bays while pinning the west edge clear of the neighbour', () => {
    const plan = buildPlacePlan();
    const template = massOf(plan, 'cafe');
    const placement = assignNoteSites([{ threadId: 'cafe-thread', title: 'Café', floors: 2 }]).placements[0]!;

    expect(placement.kind).toBe('cafe');
    expect(placement.bays).toBe(1);

    const grown = noteBuildingSpec(plan, placement);
    expect(grown.id).toBe('cafe-thread');
    expect(grown.grow).toBe('east');
    expect(grown.width).toBeCloseTo(template.width + placement.bays * BAY_WIDTH, 6);
    // West edge pinned, east edge grown exactly to the site's east edge; the
    // reserved terrace is filled and the side lane west edge (x 4.2) is untouched.
    expect(grown.x - grown.width / 2).toBeCloseTo(template.x - template.width / 2, 6);
    const cafeSite = plan.sites.find((site) => site.key === 'production:cafe')!;
    expect(grown.x + grown.width / 2).toBeCloseTo(cafeSite.x1, 6);
    expect(grown.x + grown.width / 2).toBeLessThanOrEqual(cafeSite.x1 + 1e-6);
    expect(cafeSite.x1).toBeLessThanOrEqual(4.2 - 0.25);
    expect(grown.entrance).toEqual(template.entrance);
    expect(grown.z).toBe(template.z);
    expect(grown.depth).toBe(template.depth);
    expect(grown.height).toBe(template.height);
    expect(grown.ridge).toBe(template.ridge);
    expect(grown.floors).toBe(template.floors);
    expect(grown.features).toEqual(template.features);
    expect(grown.setback).toBe(template.setback);
    expect(grown.style).toBe(template.style);
    expect(grown.roof).toBe(template.roof);
    expect(grown.site).toBeUndefined();
  });

  it('clamps café growth to the reserved terrace inside its site rect', () => {
    const plan = buildPlacePlan();
    const placement = assignNoteSites([{ threadId: 'terrace-thread', title: 'Terrace', floors: 6 }]).placements[0]!;
    expect(placement.bays).toBe(1);

    // A caller asking for more bays than the cap allows still stops at the site
    // edge: the site rect is the hard envelope, then the cap is the design limit.
    const forced = { ...placement, bays: 3 };
    const grown = noteBuildingSpec(plan, forced);
    const site = plan.sites.find((candidate) => candidate.key === 'production:cafe')!;
    const rect = rectOf(grown);
    expect(rect.x1).toBeCloseTo(site.x1, 6);
    expect(rect.x0).toBeCloseTo(site.x0, 6);
    expect(rect.x1).toBeLessThanOrEqual(site.x1 + EPS);
    expect(grown.width).toBeCloseTo(4.2 + BAY_WIDTH, 6);
  });

  it('fails loudly instead of clipping a footprint that cannot fit its site', () => {
    const plan = buildPlacePlan();
    const placement = assignNoteSites([{ threadId: 'overflow-thread', title: 'Overflow', floors: 2 }]).placements[0]!;
    const shrunk: PlacePlan = {
      ...plan,
      sites: plan.sites.map((site) =>
        site.key === 'production:cafe' ? { ...site, x1: 0.6 } : site,
      ),
    };
    expect(() => noteBuildingSpec(shrunk, placement)).toThrow(/exceeds site "production:cafe"/);
  });

  it('grows an apartment in place by storeys without moving its footprint', () => {
    const plan = buildPlacePlan();
    const template = massOf(plan, 'apartment-west');
    const placement = assignNoteSites(threadsOf(2, 12)).placements[1]!;

    expect(placement.kind).toBe('apartment');
    expect(placement.storeys).toBe(2);

    const grown = noteBuildingSpec(plan, placement);
    expect(grown.id).toBe('thread-1');
    expect(grown.x).toBe(template.x);
    expect(grown.z).toBe(template.z);
    expect(grown.width).toBe(template.width);
    expect(grown.depth).toBe(template.depth);
    expect(grown.height).toBeCloseTo(template.height + placement.storeys * FLOOR_HEIGHT, 6);
    expect(grown.ridge).toBeCloseTo(template.ridge + placement.storeys * FLOOR_HEIGHT, 6);
    expect(grown.floors).toBe(template.floors + placement.storeys);
    // Ridge/eave separation and every non-height field survive growth.
    expect(grown.ridge - grown.height).toBeCloseTo(template.ridge - template.height, 6);
    expect(grown.facing).toBe(template.facing);
    expect(grown.setback).toBe(template.setback);
    expect(grown.features).toEqual(template.features);
    expect(grown.site).toBeUndefined();
  });

  it('never grows a single-entry note and clamps large threads at the footprint caps', () => {
    const single = assignNoteSites(threadsOf(2, 1)).placements;
    expect(single[0]!.bays).toBe(0);
    expect(single[0]!.storeys).toBe(0);
    expect(single[1]!.bays).toBe(0);
    expect(single[1]!.storeys).toBe(0);

    const large = assignNoteSites(threadsOf(2, 12)).placements;
    expect(large[0]!.bays).toBe(1);
    expect(large[1]!.storeys).toBe(2);

    // A frontage note keeps its authored mass exactly.
    const plan = buildPlacePlan();
    const frontage = assignNoteSites(threadsOf(3, 12)).placements[2]!;
    expect(frontage.kind).toBe('frontage');
    expect(frontage.bays).toBe(0);
    expect(frontage.storeys).toBe(0);
    const template = massOf(plan, frontage.massId);
    const spec = noteBuildingSpec(plan, frontage);
    expect(rectOf(spec)).toEqual(rectOf(template));
  });

  it('recolours from the seed and never mutates the plan', () => {
    const plan = buildPlacePlan();
    const snapshot = structuredClone(plan);
    const placement = assignNoteSites([{ threadId: 'palette-thread', title: 'P', floors: 3 }]).placements[0]!;

    const first = noteBuildingSpec(plan, placement);
    const second = noteBuildingSpec(plan, placement);

    expect(second).toEqual(first);
    expect(first.id).toBe('palette-thread');
    expect(first.palette).toBe(placement.seed % 6);
    expect(first.accent).toBe(placement.seed % 5);
    expect(first.site).toBeUndefined();
    expect(plan).toEqual(snapshot);
  });

  it('finds the template mass in either plan array', () => {
    const plan = buildPlacePlan();
    const placement = assignNoteSites(threadsOf(8)).placements[7]!;
    const mass = massOf(plan, placement.massId);
    const backgroundPlan: PlacePlan = {
      ...plan,
      buildings: plan.buildings.filter((spec) => spec.id !== mass.id),
      background: [...plan.background, mass],
    };

    const spec = noteBuildingSpec(backgroundPlan, placement);
    expect(spec.id).toBe(placement.threadId);
    expect(spec.x).toBe(mass.x);
    expect(spec.z).toBe(mass.z);
    expect(Math.abs(rectOf(spec).x0 - rectOf(mass).x0)).toBeLessThanOrEqual(EPS);
  });
});
