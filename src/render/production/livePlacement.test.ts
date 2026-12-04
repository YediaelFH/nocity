/**
 * Live note placement: deterministic, reload-stable site assignment on the
 * fixed production note sites, plus the reducer-driven growth stage.
 *
 * Pure data and pure functions only; no PlayCanvas, DOM or clock.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Entry } from '../../core';
import { placementsForEntries } from './livePlacement';
import { NOTE_SITE_ORDER } from './place/noteSites';

/** A parseable ISO instant with a deterministic, index-based offset. */
function iso(millis: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, 0, millis)).toISOString();
}

function startEntry(thread: string, created: string, title: string): Entry {
  return {
    id: `${thread}:start`,
    thread,
    event: 'start',
    created,
    title,
    district: 'Loose thoughts',
    body: title,
  };
}

function continueEntry(thread: string, created: string, id: string): Entry {
  return { id, thread, event: 'continue', created, body: 'more' };
}

describe('placementsForEntries', () => {
  it('places three notes on the first three fixed sites, deterministically and reload-stable', () => {
    const entries = [
      startEntry('t1', iso(0), 'One'),
      startEntry('t2', iso(10), 'Two'),
      startEntry('t3', iso(20), 'Three'),
    ];

    const first = placementsForEntries(entries);
    const second = placementsForEntries(entries);

    // Replaying the same stored entries is deep-equal, so a reload is stable.
    expect(second).toEqual(first);
    expect(first.unplaced).toEqual([]);
    expect(first.placements.map((placement) => placement.threadId)).toEqual(['t1', 't2', 't3']);
    expect(first.placements.map((placement) => placement.title)).toEqual(['One', 'Two', 'Three']);
    expect(first.placements.map((placement) => placement.siteKey)).toEqual(
      NOTE_SITE_ORDER.slice(0, 3).map((site) => site.siteKey),
    );
  });

  it('keeps earlier placements stable and uses the next site when a later note is added', () => {
    const base = [startEntry('t1', iso(0), 'One'), startEntry('t2', iso(10), 'Two')];
    const before = placementsForEntries(base);

    const after = placementsForEntries([...base, startEntry('t3', iso(20), 'Three')]);

    expect(after.placements.slice(0, 2)).toEqual(before.placements);
    expect(after.placements[2]!.siteKey).toBe(NOTE_SITE_ORDER[2]!.siteKey);
    expect(after.unplaced).toEqual([]);
  });

  it('gives a start-only thread one floor, so it applies no growth', () => {
    const live = placementsForEntries([startEntry('solo', iso(0), 'Solo')]);

    expect(live.placements).toHaveLength(1);
    expect(live.placements[0]!.kind).toBe('cafe');
    expect(live.placements[0]!.bays).toBe(0);
    expect(live.placements[0]!.storeys).toBe(0);
  });

  it('grows one stage when a stored continue entry is present (floors 2)', () => {
    const entries = [
      startEntry('cafe', iso(0), 'Café'),
      continueEntry('cafe', iso(1), 'cafe:c1'),
      startEntry('apt', iso(10), 'Apartment'),
      continueEntry('apt', iso(11), 'apt:c1'),
    ];

    const live = placementsForEntries(entries);
    expect(live.placements[0]!.kind).toBe('cafe');
    expect(live.placements[0]!.bays).toBe(1);
    expect(live.placements[1]!.kind).toBe('apartment');
    expect(live.placements[1]!.storeys).toBe(1);
  });

  it('grows the café one bay and caps it with further entries', () => {
    const base = [
      startEntry('cafe', iso(0), 'Café'),
      continueEntry('cafe', iso(1), 'cafe:c1'),
      continueEntry('cafe', iso(2), 'cafe:c2'),
    ];

    const live = placementsForEntries(base);
    expect(live.placements[0]!.kind).toBe('cafe');
    expect(live.placements[0]!.bays).toBe(1);

    const more = [...base, continueEntry('cafe', iso(3), 'cafe:c3')];
    expect(placementsForEntries(more).placements[0]!.bays).toBe(1);
  });

  it('grows the apartment on the second site by storeys and caps it at two', () => {
    const entries = [
      startEntry('cafe', iso(0), 'Café'),
      startEntry('apt', iso(10), 'Apartment'),
      continueEntry('apt', iso(11), 'apt:c1'),
      continueEntry('apt', iso(12), 'apt:c2'),
    ];

    const live = placementsForEntries(entries);
    expect(live.placements[0]!.kind).toBe('cafe');
    expect(live.placements[1]!.kind).toBe('apartment');
    // Only the apartment thread grew; the café keeps its authored footprint.
    expect(live.placements[0]!.bays).toBe(0);
    expect(live.placements[1]!.storeys).toBe(2);

    const more = [...entries, continueEntry('apt', iso(13), 'apt:c3')];
    const capped = placementsForEntries(more);
    expect(capped.placements[1]!.storeys).toBe(2);
    expect(capped.placements[0]!.bays).toBe(0);
  });

  it('reports threads beyond the eight sites as unplaced, in order, without repeating a site', () => {
    const entries = Array.from({ length: 11 }, (_, index) =>
      startEntry(`t${index}`, iso(index * 10), `Note ${index}`),
    );

    const live = placementsForEntries(entries);
    const siteKeys = live.placements.map((placement) => placement.siteKey);

    expect(live.placements).toHaveLength(NOTE_SITE_ORDER.length);
    expect(live.unplaced).toEqual(['t8', 't9', 't10']);
    expect(new Set(siteKeys).size).toBe(siteKeys.length);
    expect(siteKeys).toEqual(NOTE_SITE_ORDER.map((site) => site.siteKey));
  });

  // Feature: place-visual, Property 6: Live note placement is append-only and one note per site
  it('is deterministic, prefix-stable and bounded by the fixed site order', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ extras: fc.nat({ max: 6 }) }), { minLength: 1, maxLength: 12 }),
        (threads) => {
          const perThread = threads.map((spec, index) => {
            const thread = `p${index}`;
            const start = startEntry(thread, iso(index * 10), `P${index}`);
            const extras = Array.from({ length: spec.extras }, (_, extra) =>
              continueEntry(thread, iso(index * 10 + extra + 1), `${thread}:x${extra}`),
            );
            return [start, ...extras];
          });
          const flatten = (count: number): Entry[] => perThread.slice(0, count).flat();

          const full = placementsForEntries(flatten(threads.length));

          // Repeating the same input is deep-equal.
          expect(placementsForEntries(flatten(threads.length))).toEqual(full);
          // Sites follow the fixed order and never repeat; overflow stays ordered.
          const expectedPlaced = Math.min(threads.length, NOTE_SITE_ORDER.length);
          expect(full.placements).toHaveLength(expectedPlaced);
          expect(full.placements.map((placement) => placement.siteKey)).toEqual(
            NOTE_SITE_ORDER.slice(0, expectedPlaced).map((site) => site.siteKey),
          );
          expect(full.unplaced).toEqual(
            threads.slice(NOTE_SITE_ORDER.length).map((_, offset) => `p${offset + NOTE_SITE_ORDER.length}`),
          );
          // Adding later notes never changes an earlier placement.
          for (let count = 0; count <= threads.length; count++) {
            const prefix = placementsForEntries(flatten(count));
            expect(full.placements.slice(0, prefix.placements.length)).toEqual(prefix.placements);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
