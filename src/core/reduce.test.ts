import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  createdArb,
  entryArb,
  entrySetArb,
  eventArb,
  idArb,
  kindArb,
  lotArb,
  normalizedBodyArb,
  textArb,
} from './arbitraries';
import type { Entry, EventKind, Kind, Lot } from './entry';
import { resolveLots } from './lots';
import type { LotAssignment } from './lots';
import { reduceThreads } from './reduce';
import type { Thread } from './reduce';
import { serializeEntry } from './serialize';

type Mutation =
  | { type: 'clone' }
  | { type: 'body'; body: string }
  | { type: 'created'; created: string }
  | { type: 'event'; event: EventKind; title: string; district: string; kind?: Kind; lot?: Lot };

const mutationArb: fc.Arbitrary<Mutation> = fc.oneof(
  fc.constant<Mutation>({ type: 'clone' }),
  normalizedBodyArb.map((body): Mutation => ({ type: 'body', body })),
  createdArb.map((created): Mutation => ({ type: 'created', created })),
  fc
    .record({
      event: eventArb,
      title: textArb,
      district: textArb,
      kind: fc.option(kindArb, { nil: undefined }),
      lot: fc.option(lotArb, { nil: undefined }),
    })
    .map((r): Mutation => {
      const mutation: Mutation = { type: 'event', event: r.event, title: r.title, district: r.district };
      if (r.kind !== undefined) {
        mutation.kind = r.kind;
      }
      if (r.lot !== undefined) {
        mutation.lot = r.lot;
      }
      return mutation;
    }),
);

/** A new entry with the same `id` as `entry`. It stays a valid Entry for its event. */
function applyMutation(entry: Entry, mutation: Mutation): Entry {
  switch (mutation.type) {
    case 'clone':
      return { ...entry };
    case 'body':
      return { ...entry, body: mutation.body };
    case 'created':
      return { ...entry, created: mutation.created };
    case 'event': {
      const next: Entry = {
        id: entry.id,
        thread: entry.thread,
        event: mutation.event,
        created: entry.created,
        body: entry.body,
      };
      const isStart = mutation.event === 'start';
      const title = entry.title ?? (isStart ? mutation.title : undefined);
      const district = entry.district ?? (isStart ? mutation.district : undefined);
      if (title !== undefined) {
        next.title = title;
      }
      if (district !== undefined) {
        next.district = district;
      }
      if (isStart && mutation.kind !== undefined) {
        next.kind = mutation.kind;
      }
      if (isStart && mutation.lot !== undefined) {
        next.lot = mutation.lot;
      }
      return next;
    }
  }
}

/**
 * Test oracle for Requirement 4.12, written independently of the reducer: per `id`,
 * keep the entry with the smallest `serializeEntry` text. Bodies are generated
 * already normalized, so on valid entries serialization is injective and equal
 * text means equal entries. The oracle checks that assumption instead of
 * relying on the reducer's internal tie-break.
 */
function keepSmallestPerId(entries: readonly Entry[]): Entry[] {
  const kept = new Map<string, { entry: Entry; text: string }>();
  for (const entry of entries) {
    const text = serializeEntry(entry);
    const current = kept.get(entry.id);
    if (current === undefined || text < current.text) {
      kept.set(entry.id, { entry, text });
    } else if (text === current.text) {
      expect(entry).toEqual(current.entry);
    }
  }
  return Array.from(kept.values(), (item) => item.entry);
}

/** The base set, the extra same-id entries, and two full-length shuffles of their union. */
const duplicateScenarioArb = entrySetArb({ minEntries: 1, body: normalizedBodyArb }).chain(({ entries }) =>
  fc
    .array(fc.tuple(fc.constantFrom(...entries), mutationArb), { minLength: 1, maxLength: 10 })
    .chain((picks) => {
      const extras = picks.map(([entry, mutation]) => applyMutation(entry, mutation));
      const all = [...entries, ...extras];
      const permutation = fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length });
      return fc.tuple(fc.constant(all), permutation, permutation);
    }),
);

interface OrphanScenario {
  /** Entries on other threads. None of them is on `orphanThread`. */
  others: Entry[];
  /** The thread whose start entry is missing at first. */
  orphanThread: string;
  /** At least one follow-up (continue, explained, reopen) on `orphanThread`. */
  followUps: Entry[];
  /** The only start entry for `orphanThread`, added in the second phase. */
  start: Entry;
}

const followUpEventArb = fc.constantFrom<EventKind>('continue', 'explained', 'reopen');

/**
 * Other threads with any events, plus one thread that has only follow-ups and a
 * single start entry to add later. Every entry id is unique across the whole
 * scenario, so deduplication never drops the follow-ups or the start entry. The
 * start entry's `created` is drawn independently, so it may come before or after
 * the follow-ups.
 */
const orphanScenarioArb: fc.Arbitrary<OrphanScenario> = entrySetArb({ maxEntries: 12 }).chain(
  ({ threadPool, entries: others }) => {
    const usedIds = new Set(others.map((entry) => entry.id));
    return fc
      .record({
        orphanThread: idArb.filter((thread) => !threadPool.includes(thread)),
        ids: fc.uniqueArray(
          idArb.filter((id) => !usedIds.has(id)),
          { minLength: 2, maxLength: 7 },
        ),
      })
      .chain(({ orphanThread, ids }) => {
        const [startId, ...followUpIds] = ids as [string, ...string[]];
        const thread = fc.constant(orphanThread);
        return fc.record({
          others: fc.constant(others),
          orphanThread: fc.constant(orphanThread),
          followUps: fc.tuple(
            ...followUpIds.map((id) => entryArb({ id: fc.constant(id), thread, event: followUpEventArb })),
          ),
          start: entryArb({ id: fc.constant(startId), thread, event: fc.constant<EventKind>('start') }),
        });
      });
  },
);

function findThread(threads: readonly Thread[], thread: string): Thread {
  const found = threads.find((candidate) => candidate.thread === thread);
  expect(found).toBeDefined();
  return found as Thread;
}

/** Every assignment belongs to a known thread that is not waiting (Requirement 5.2). */
function expectOnlyPlacedThreads(assignments: readonly LotAssignment[], threads: readonly Thread[]): void {
  for (const assignment of assignments) {
    expect(findThread(threads, assignment.thread).waiting).toBe(false);
  }
}

describe('reduceThreads', () => {
  // Feature: city-model, Property 6: For any thread whose start entry is absent, the thread stays a Waiting_Thread with no lot until its start entry is added, after which the thread is no longer waiting and receives a lot.
  it('keeps orphan follow-ups waiting until their start entry arrives, then attaches them', () => {
    fc.assert(
      fc.property(orphanScenarioArb, ({ others, orphanThread, followUps, start }) => {
        // Phase 1: follow-ups only. The thread waits with no start entry.
        const waitingThreads = reduceThreads([...others, ...followUps]);
        const waiting = findThread(waitingThreads, orphanThread);
        expect(waiting.waiting).toBe(true);
        expect(waiting).not.toHaveProperty('startEntry');
        expect(waiting).not.toHaveProperty('title');
        expect(waiting).not.toHaveProperty('district');
        expect(waiting.entries).toHaveLength(followUps.length);

        // While waiting, the thread gets no lot, and only non-waiting threads get one.
        const waitingLots = resolveLots(waitingThreads);
        expect(waitingLots.some((assignment) => assignment.thread === orphanThread)).toBe(false);
        expectOnlyPlacedThreads(waitingLots, waitingThreads);

        // Phase 2: the start entry arrives. The thread attaches and takes its labels.
        const attachedThreads = reduceThreads([...others, ...followUps, start]);
        const attached = findThread(attachedThreads, orphanThread);
        expect(attached.waiting).toBe(false);
        expect(attached.startEntry).toEqual(start);
        expect(attached.title).toBe(start.title);
        expect(attached.district).toBe(start.district);
        expect(attached.entries).toHaveLength(followUps.length + 1);

        // Once attached, the thread receives exactly one lot.
        const attachedLots = resolveLots(attachedThreads);
        expect(attachedLots.filter((assignment) => assignment.thread === orphanThread)).toHaveLength(1);
        expectOnlyPlacedThreads(attachedLots, attachedThreads);
      }),
      { numRuns: 200 },
    );
  });


  // Feature: city-model, Property 3: For any set of entries, injecting additional entries that reuse existing id values (with equal or different content) produces the same reduced threads as the set that keeps only the lexicographically smallest serialized entry per id, regardless of input order.
  it('keeps only the smallest serialized entry per duplicate id, in any input order', () => {
    fc.assert(
      fc.property(duplicateScenarioArb, ([all, shuffledA, shuffledB]) => {
        const expected = reduceThreads(keepSmallestPerId(all));
        expect(reduceThreads(shuffledA)).toEqual(expected);
        expect(reduceThreads(shuffledB)).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });
});

/** Builds a valid example Entry. `minute` sets `created` within one fixed hour. */
function makeEntry(id: string, event: EventKind, minute: number, extra: Partial<Entry> = {}): Entry {
  const entry: Entry = {
    id,
    thread: 't',
    event,
    created: `2026-11-30T19:${String(minute).padStart(2, '0')}:00+07:00`,
    body: `Body of ${id}.`,
    ...extra,
  };
  if (event === 'start') {
    entry.title = entry.title ?? 'Orders up, revenue down';
    entry.district = entry.district ?? 'Work';
  }
  return entry;
}

function onlyThread(entries: readonly Entry[]): Thread {
  const threads = reduceThreads(entries);
  expect(threads).toHaveLength(1);
  return threads[0] as Thread;
}

describe('reduceThreads examples', () => {
  it('lights the beacon when the last explained/reopen event is explained', () => {
    const thread = onlyThread([makeEntry('a', 'start', 0), makeEntry('b', 'explained', 1)]);
    expect(thread.beacon).toBe(true);
    expect(thread.reopenedFloors).toEqual([]);
    expect(thread.title).toBe('Orders up, revenue down');
    expect(thread.district).toBe('Work');
  });

  it('turns the beacon off after a reopen and records the reopened floor', () => {
    const thread = onlyThread([
      makeEntry('c', 'reopen', 2),
      makeEntry('a', 'start', 0),
      makeEntry('b', 'explained', 1),
    ]);
    expect(thread.beacon).toBe(false);
    expect(thread.reopenedFloors).toEqual([2]);
    expect(thread.floors).toBe(3);
  });

  it('leaves the beacon off when there is no explained or reopen event', () => {
    const thread = onlyThread([makeEntry('a', 'start', 0), makeEntry('b', 'continue', 1)]);
    expect(thread.beacon).toBe(false);
    expect(thread.reopenedFloors).toEqual([]);
  });

  it('caps floors at 12 while keeping every entry', () => {
    const entries = [makeEntry('e00', 'start', 0)];
    for (let i = 1; i < 15; i += 1) {
      entries.push(makeEntry(`e${String(i).padStart(2, '0')}`, 'continue', i));
    }
    const thread = onlyThread(entries);
    expect(thread.entries).toHaveLength(15);
    expect(thread.floors).toBe(12);
  });

  it('uses the earliest start entry by (createdTime, id) when there are two', () => {
    const later = makeEntry('a-later', 'start', 5, { title: 'Later title', district: 'Life' });
    const earlier = makeEntry('z-earlier', 'start', 1, { title: 'Earlier title', district: 'Work' });
    const thread = onlyThread([later, earlier]);
    expect(thread.startEntry).toEqual(earlier);
    expect(thread.title).toBe('Earlier title');
    expect(thread.district).toBe('Work');

    // Same instant written in another offset: the smaller id wins the tie.
    const tiedA = makeEntry('m', 'start', 0, { title: 'M' });
    const tiedB = makeEntry('k', 'start', 0, { title: 'K', created: '2026-11-30T12:00:00Z' });
    expect(onlyThread([tiedA, tiedB]).startEntry).toEqual(tiedB);
  });

  it('orders entries with equal created time by id', () => {
    const thread = onlyThread([
      makeEntry('c', 'continue', 3),
      makeEntry('b', 'continue', 3),
      makeEntry('a', 'start', 0),
      makeEntry('d', 'continue', 3),
    ]);
    expect(thread.entries.map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('picks the same duplicate regardless of order when serialized text ties (CRLF vs LF body)', () => {
    const lf = makeEntry('dup', 'start', 0, { body: 'Line one.\nLine two.' });
    const crlf = { ...lf, body: 'Line one.\r\nLine two.' };
    expect(serializeEntry(lf)).toBe(serializeEntry(crlf));

    const forward = reduceThreads([lf, crlf]);
    const backward = reduceThreads([crlf, lf]);
    expect(forward).toEqual(backward);
    expect(forward[0]?.entries).toHaveLength(1);
  });
});
