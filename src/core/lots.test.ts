import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  bodyArb,
  createdArb,
  entrySetArb,
  eventArb,
  idArb,
  kindArb,
  laterCreatedArb,
  lotArb,
  smallDistrictArb,
  smallLotArb,
  textArb,
  tightLotArb,
  tiedCreatedArb,
} from './arbitraries';
import { createdTime } from './entry';
import type { Entry, Lot } from './entry';
import { resolveLots } from './lots';
import type { LotAssignment } from './lots';
import { reduceThreads } from './reduce';
import type { Thread } from './reduce';
import { spiral } from './spiral';

/** Events with `start` weighted up, so most threads get placed and claim tiles. */
const placementEventArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant('start' as const) },
  { weight: 3, arbitrary: eventArb },
);

/**
 * An entry set whose start entries often carry explicit lots on small blocks that
 * overlap area (0, 0), so kept lots, lot conflicts, and auto-placed tiles mix.
 * Districts come from a small pool and `created` values from a few instants in
 * several offsets, so Placement_Order ties are common. Some runs add entries that
 * reuse an existing `id` with a different body or `created` value.
 */
const orderScenarioArb = entrySetArb({
  maxThreads: 6,
  maxEntries: 24,
  event: placementEventArb,
  created: tiedCreatedArb,
  lot: fc.oneof(tightLotArb, smallLotArb),
  district: smallDistrictArb,
})
  .chain(({ entries }) =>
    fc
      .array(
        fc.record({
          source: fc.nat(),
          body: bodyArb,
          created: fc.option(tiedCreatedArb, { nil: undefined }),
        }),
        { maxLength: entries.length === 0 ? 0 : 4 },
      )
      .map((duplicates): Entry[] => {
        const all = [...entries];
        for (const { source, body, created } of duplicates) {
          const original = entries[source % entries.length];
          if (original !== undefined) {
            all.push(created === undefined ? { ...original, body } : { ...original, body, created });
          }
        }
        return all;
      }),
  )
  .chain((all) =>
    fc.tuple(
      fc.constant(all),
      fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }),
    ),
  );

describe('resolveLots', () => {
  // Feature: city-model, Property 2: For any set of entries, reducing then resolving lots produces the same threads and the same lot for each thread regardless of the input order.
  it('gives the same threads and lots for any input order', () => {
    fc.assert(
      fc.property(orderScenarioArb, ([original, shuffled]) => {
        const threadsA = reduceThreads(original);
        const threadsB = reduceThreads(shuffled);
        expect(threadsB).toEqual(threadsA);

        // Resolve from the shuffled entries' threads in reversed array order too,
        // so the resolver's own input order is varied as well.
        const lotsA = resolveLots(threadsA);
        const lotsB = resolveLots([...threadsB].reverse());
        expect(lotsB).toEqual(lotsA);
      }),
      { numRuns: 300 },
    );
  });
});

/** The four ways the new, later entry is built for Property 4. */
type LaterCase = 'follow-up' | 'start-waiting' | 'start-new' | 'start-copied-lot';

interface LaterScenario {
  base: Entry[];
  threadsBefore: Thread[];
  lotsBefore: LotAssignment[];
  laterCase: LaterCase;
  newEntry: Entry;
}

/** Created_Time used as "latest so far" when the base set is empty. */
const EMPTY_BASE_TIME = Date.UTC(2026, 10, 30, 12, 0, 0);

/**
 * A base entry set where some pool threads lose their start entries, so the
 * base often holds Waiting_Threads next to placed threads, and other pool threads
 * lose their explicit lots, so placed threads mix auto-placed and explicit lots.
 * Explicit lots sit on small blocks around area (0, 0) and `created` values often tie.
 */
const laterBaseArb = entrySetArb({
  maxThreads: 6,
  minEntries: 1,
  maxEntries: 20,
  event: placementEventArb,
  created: fc.oneof({ weight: 3, arbitrary: tiedCreatedArb }, { weight: 1, arbitrary: createdArb }),
  lot: fc.oneof(tightLotArb, smallLotArb),
  district: smallDistrictArb,
}).chain(({ threadPool, entries }) =>
  fc
    .tuple(fc.subarray(threadPool), fc.subarray(threadPool))
    .map(([orphans, autoPlaced]) =>
      entries
        .filter((entry) => !(entry.event === 'start' && orphans.includes(entry.thread)))
        .map((entry) => {
          if (entry.lot === undefined || !autoPlaced.includes(entry.thread)) {
            return entry;
          }
          const { lot: _dropped, ...rest } = entry;
          return rest;
        }),
    ),
);

/**
 * A base set plus one new entry whose Created_Time is later than every base entry
 * and whose `id` is unused. The new entry is a follow-up to an existing thread, a
 * start for a Waiting_Thread, a start for a new thread without a lot, or a start
 * for a new thread whose explicit lot copies a resolved lot from before. Cases that
 * the base cannot support (no threads, no waiting thread, no resolved lot) are left
 * out of that run's choice, and the copied-lot case is weighted up.
 */
const laterScenarioArb: fc.Arbitrary<LaterScenario> = laterBaseArb.chain((base) => {
  const threadsBefore = reduceThreads(base);
  const lotsBefore = resolveLots(threadsBefore);
  const waitingThreads = threadsBefore.filter((t) => t.waiting).map((t) => t.thread);
  const usedIds = new Set(base.map((e) => e.id));
  const usedThreads = new Set(threadsBefore.map((t) => t.thread));
  const latest = base.reduce((max, e) => Math.max(max, createdTime(e)), EMPTY_BASE_TIME);

  const newIdArb = idArb.filter((id) => !usedIds.has(id));
  const newThreadArb = idArb.filter((id) => !usedThreads.has(id));
  // Copy any resolved lot, favoring lots of auto-placed threads (no explicit lot):
  // a later explicit lot on such a tile is what the two-pass resolver got wrong.
  const autoPlacedThreads = new Set(
    threadsBefore.filter((t) => t.startEntry !== undefined && t.startEntry.lot === undefined).map((t) => t.thread),
  );
  const allLots = lotsBefore.map((a) => a.lot);
  const autoLots = lotsBefore.filter((a) => autoPlacedThreads.has(a.thread)).map((a) => a.lot);
  const resolvedLotArb: fc.Arbitrary<Lot> | undefined =
    allLots.length === 0
      ? undefined
      : autoLots.length === 0
        ? fc.constantFrom(...allLots)
        : fc.oneof(
            { weight: 2, arbitrary: fc.constantFrom(...autoLots) },
            { weight: 1, arbitrary: fc.constantFrom(...allLots) },
          );

  const startArb = (thread: fc.Arbitrary<string>, lot: fc.Arbitrary<Lot | undefined>) =>
    fc
      .record({
        id: newIdArb,
        thread,
        created: laterCreatedArb(latest),
        body: bodyArb,
        title: textArb,
        district: fc.oneof({ weight: 3, arbitrary: smallDistrictArb }, { weight: 1, arbitrary: textArb }),
        kind: fc.option(kindArb, { nil: undefined }),
        lot,
      })
      .map(({ kind, lot: chosen, ...rest }): Entry => {
        const entry: Entry = { ...rest, event: 'start' };
        if (kind !== undefined) {
          entry.kind = kind;
        }
        if (chosen !== undefined) {
          entry.lot = chosen;
        }
        return entry;
      });

  const cases: { weight: number; arbitrary: fc.Arbitrary<[LaterCase, Entry]> }[] = [
    {
      weight: 1,
      arbitrary: startArb(newThreadArb, fc.constant(undefined)).map((e) => ['start-new', e]),
    },
  ];
  if (threadsBefore.length > 0) {
    cases.push({
      weight: 2,
      arbitrary: fc
        .record({
          id: newIdArb,
          thread: fc.constantFrom(...threadsBefore.map((t) => t.thread)),
          event: fc.constantFrom('continue' as const, 'explained' as const, 'reopen' as const),
          created: laterCreatedArb(latest),
          body: bodyArb,
        })
        .map((e): [LaterCase, Entry] => ['follow-up', e]),
    });
  }
  if (waitingThreads.length > 0) {
    // The new start may also name a lot that an existing thread already holds.
    const waitingLotArb = fc.option(resolvedLotArb ?? tightLotArb, { nil: undefined });
    cases.push({
      weight: 2,
      arbitrary: startArb(fc.constantFrom(...waitingThreads), waitingLotArb).map((e) => [
        'start-waiting',
        e,
      ]),
    });
  }
  if (resolvedLotArb !== undefined) {
    cases.push({
      weight: 5,
      arbitrary: startArb(newThreadArb, resolvedLotArb).map((e) => ['start-copied-lot', e]),
    });
  }

  return fc.oneof(...cases).map(([laterCase, newEntry]) => ({
    base,
    threadsBefore,
    lotsBefore,
    laterCase,
    newEntry,
  }));
});

describe('resolveLots after a later entry', () => {
  // Feature: city-model, Property 4: For any resolved city, adding one new entry whose Created_Time is later than every existing entry changes only its own thread and leaves every other thread's lot unchanged.
  it('moves no other building when a later entry is added', () => {
    fc.assert(
      fc.property(laterScenarioArb, ({ base, threadsBefore, lotsBefore, newEntry }) => {
        // The generator's preconditions: strictly later than every base entry, unused id.
        const newTime = createdTime(newEntry);
        expect(Number.isNaN(newTime)).toBe(false);
        for (const entry of base) {
          expect(newTime).toBeGreaterThan(createdTime(entry));
          expect(entry.id).not.toBe(newEntry.id);
        }

        const threadsAfter = reduceThreads([...base, newEntry]);
        const lotsAfter = resolveLots(threadsAfter);

        // Every thread other than the new entry's thread is unchanged, and no
        // thread appears besides the new entry's thread.
        const otherBefore = threadsBefore.filter((t) => t.thread !== newEntry.thread);
        const otherAfter = threadsAfter.filter((t) => t.thread !== newEntry.thread);
        expect(otherAfter).toEqual(otherBefore);

        // Every thread that had a lot keeps it, including the new entry's own thread.
        const lotAfter = new Map(lotsAfter.map((a) => [a.thread, a.lot]));
        for (const { thread, lot } of lotsBefore) {
          expect(lotAfter.get(thread)).toEqual(lot);
        }
        // Only the new entry's thread may gain a lot.
        const gained = lotsAfter.filter((a) => !lotsBefore.some((b) => b.thread === a.thread));
        for (const { thread } of gained) {
          expect(thread).toBe(newEntry.thread);
        }
      }),
      { numRuns: 300 },
    );
  });
});

interface ConflictScenario {
  tile: Lot;
  entries: Entry[];
  shuffledEntries: Entry[];
  /** A permutation of thread indices, applied to the threads passed to `resolveLots`. */
  threadOrder: number[];
}

/**
 * 2 to 6 threads with unique ids, each with one start entry whose explicit lot
 * is the same contested tile. No other thread exists, so nothing else can hold
 * the tile or a tile of the spiral around it before the conflict is resolved.
 * `created` values mostly come from a few instants written in several offsets,
 * so equal Created_Time values (tie broken by thread id) are common; the rest
 * are random, so distinct start times are covered too.
 */
const conflictScenarioArb: fc.Arbitrary<ConflictScenario> = fc
  .record({
    tile: lotArb,
    threads: fc.uniqueArray(idArb, { minLength: 2, maxLength: 6 }),
  })
  .chain(({ tile, threads }) =>
    fc
      .tuple(
        ...threads.map((thread) =>
          fc
            .record({
              created: fc.oneof({ weight: 3, arbitrary: tiedCreatedArb }, { weight: 1, arbitrary: createdArb }),
              body: bodyArb,
              title: textArb,
              district: smallDistrictArb,
              kind: fc.option(kindArb, { nil: undefined }),
            })
            .map(({ kind, ...rest }): Entry => {
              const entry: Entry = { ...rest, id: thread, thread, event: 'start', lot: tile };
              if (kind !== undefined) {
                entry.kind = kind;
              }
              return entry;
            }),
        ),
      )
      .chain((entries) =>
        fc.record({
          tile: fc.constant(tile),
          entries: fc.constant(entries),
          shuffledEntries: fc.shuffledSubarray(entries, { minLength: entries.length, maxLength: entries.length }),
          threadOrder: fc.shuffledSubarray(
            entries.map((_, index) => index),
            { minLength: entries.length, maxLength: entries.length },
          ),
        }),
      ),
  );

/**
 * Expected assignments for threads that all claim `tile`, from Requirement 5.5:
 * in Placement_Order (earliest start Created_Time, ties by smallest thread id),
 * the first thread keeps the tile and each later thread takes the first Free_Tile
 * in Spiral_Order around the tile, given the tiles assigned before it.
 */
function expectedConflictLots(tile: Lot, entries: readonly Entry[]): LotAssignment[] {
  const order = [...entries].sort((a, b) => {
    const ta = createdTime(a);
    const tb = createdTime(b);
    if (ta !== tb) {
      return ta < tb ? -1 : 1;
    }
    return a.thread < b.thread ? -1 : a.thread > b.thread ? 1 : 0;
  });
  const taken = new Set<string>();
  return order.map((entry) => {
    for (const [x, y] of spiral(tile[0], tile[1])) {
      const key = `${x},${y}`;
      if (!taken.has(key)) {
        taken.add(key);
        return { thread: entry.thread, lot: [x, y] as const };
      }
    }
    throw new Error('unreachable: spiral ended');
  });
}

describe('resolveLots with conflicting lots', () => {
  // Feature: city-model, Property 7: For any set of threads with conflicting tile claims, the thread whose start entry has the earliest Created_Time (ties broken by the smallest `thread` id) keeps the tile, and the resolved lots are identical regardless of input order.
  it('keeps the tile for the earliest start and moves the others deterministically', () => {
    fc.assert(
      fc.property(conflictScenarioArb, ({ tile, entries, shuffledEntries, threadOrder }) => {
        const threadsA = reduceThreads(entries);
        const threadsB = reduceThreads(shuffledEntries);
        const permutedB = threadOrder.map((index) => threadsB[index] as Thread);

        const lotsA = resolveLots(threadsA);
        const lotsB = resolveLots(permutedB);

        // Identical assignments across shuffled entry and thread orders (5.11).
        expect(lotsB).toEqual(lotsA);

        // The earliest start (ties by smallest thread id) keeps the tile, and each
        // other thread takes the first Free_Tile in Spiral_Order around it (5.5).
        const expected = expectedConflictLots(tile, entries);
        expect(lotsA).toEqual(expected);
        expect(lotsA[0]?.lot).toEqual(tile);

        // Every other thread gets a different tile: all lots are pairwise distinct
        // and only the winner holds the contested tile.
        const keys = lotsA.map(({ lot }) => `${lot[0]},${lot[1]}`);
        expect(new Set(keys).size).toBe(entries.length);
        for (const { lot } of lotsA.slice(1)) {
          expect(lot).not.toEqual(tile);
        }
      }),
      { numRuns: 300 },
    );
  });
});

/** A start entry for `thread` created `minute` minutes after a fixed instant. */
function startEntry(thread: string, minute: number, district: string, lot?: Lot): Entry {
  const created = new Date(Date.UTC(2026, 10, 30, 12, minute, 0)).toISOString();
  const entry: Entry = { id: thread, thread, event: 'start', created, body: '', title: thread, district };
  if (lot !== undefined) {
    entry.lot = lot;
  }
  return entry;
}

function lotOf(assignments: readonly LotAssignment[], thread: string): Lot | undefined {
  return assignments.find((a) => a.thread === thread)?.lot;
}

describe('resolveLots examples', () => {
  it('places the first thread of the first district on (1, 1), the center-most tile of area (0, 0)', () => {
    const lots = resolveLots(reduceThreads([startEntry('a', 0, 'Work')]));
    expect(lots).toEqual([{ thread: 'a', lot: [1, 1] }]);
  });

  it('lets a second district claim area (1, 0), the first ring-1 area in spiral order', () => {
    const lots = resolveLots(reduceThreads([startEntry('a', 0, 'Work'), startEntry('b', 1, 'Life')]));
    expect(lotOf(lots, 'a')).toEqual([1, 1]);
    // Area (1, 0) covers x 4..7, y 0..3; its center-most tile is (5, 1).
    expect(lotOf(lots, 'b')).toEqual([5, 1]);
  });

  it('fills all 16 tiles of the first area, then the 17th thread claims the next unclaimed area', () => {
    const entries = Array.from({ length: 17 }, (_, i) => startEntry(`t${String(i).padStart(2, '0')}`, i, 'Work'));
    const lots = resolveLots(reduceThreads(entries));
    expect(lots).toHaveLength(17);

    const firstSixteen = lots.slice(0, 16).map(({ lot }) => `${lot[0]},${lot[1]}`);
    const areaTiles: string[] = [];
    for (let x = 0; x < 4; x += 1) {
      for (let y = 0; y < 4; y += 1) {
        areaTiles.push(`${x},${y}`);
      }
    }
    expect(new Set(firstSixteen)).toEqual(new Set(areaTiles));
    expect(lots[0]?.lot).toEqual([1, 1]);
    expect(lots[16]).toEqual({ thread: 't16', lot: [5, 1] });
  });

  it('keeps a free explicit lot', () => {
    const lots = resolveLots(
      reduceThreads([startEntry('a', 0, 'Work'), startEntry('b', 1, 'Work', [10, -3])]),
    );
    expect(lotOf(lots, 'a')).toEqual([1, 1]);
    expect(lotOf(lots, 'b')).toEqual([10, -3]);
  });

  it('keeps (1, 1) for an earlier lot-less thread and moves a later explicit lot [1, 1] along the spiral (decision #22)', () => {
    const lots = resolveLots(
      reduceThreads([startEntry('z-early', 0, 'Work'), startEntry('a-late', 1, 'Work', [1, 1])]),
    );
    expect(lotOf(lots, 'z-early')).toEqual([1, 1]);
    // spiral(1, 1) yields (1, 1) first, then ring 1 starting at (2, 1).
    expect(lotOf(lots, 'a-late')).toEqual([2, 1]);
  });
});
