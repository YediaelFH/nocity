/**
 * Live snapshot read boundary (`?city2&live`).
 *
 * Exercises the read-only projection input with a store double: every valid
 * record (including a stored follow-up) is read, malformed or mismatched
 * records are counted and left alone, and a store read failure propagates
 * instead of masquerading as an empty snapshot. No writes are allowed on load.
 */
import { describe, expect, it, vi } from 'vitest';
import { serializeEntry } from '../../core';
import type { Entry } from '../../core';
import type { RawMarkdownStore, RawMarkdownTransaction } from '../../notes';
import { readLiveSnapshot } from './live';
import { placementsForEntries } from './livePlacement';
import { NOTE_SITE_ORDER } from './place/noteSites';

// The loader is scene-independent; keep the page module from pulling the
// PlayCanvas graph into this focused read-boundary test.
vi.mock('./scene', () => ({
  createProductionScene: vi.fn(),
}));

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

/** Raw store double. Any write or transaction call is a test failure. */
class SnapshotStore implements RawMarkdownStore {
  listRawCalls = 0;
  writeCalls = 0;
  readonly records: ReadonlyArray<readonly [unknown, unknown]>;
  readonly failure: Error | undefined;

  constructor(records: ReadonlyArray<readonly [unknown, unknown]>, failure?: Error) {
    this.records = records;
    this.failure = failure;
  }

  async listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>> {
    this.listRawCalls += 1;
    if (this.failure !== undefined) throw this.failure;
    return this.records;
  }

  async add(): Promise<void> {
    this.writeCalls += 1;
    throw new Error('the live snapshot reader must not write');
  }

  async transact<T>(_plan: (transaction: RawMarkdownTransaction) => T): Promise<T> {
    this.writeCalls += 1;
    throw new Error('the live snapshot reader must not open a write transaction');
  }
}

function stored(entries: readonly Entry[]): ReadonlyArray<readonly [unknown, unknown]> {
  return entries.map((entry) => [entry.id, serializeEntry(entry)] as const);
}

describe('readLiveSnapshot', () => {
  it('reads every valid stored record, including a follow-up, without writing', async () => {
    const start = startEntry('cafe', iso(0), 'Café');
    const followUp = continueEntry('cafe', iso(1), 'cafe:continue');
    const store = new SnapshotStore(stored([start, followUp]));

    const snapshot = await readLiveSnapshot(store);

    expect(snapshot.entries).toEqual([start, followUp]);
    expect(snapshot.unreadable).toBe(0);
    expect(store.listRawCalls).toBe(1);
    expect(store.writeCalls).toBe(0);
  });

  it('grows a stored continuation on the same site after reload, with unchanged identity', async () => {
    const start = startEntry('cafe', iso(0), 'Café');
    const followUp = continueEntry('cafe', iso(1), 'cafe:continue');

    const before = placementsForEntries((await readLiveSnapshot(new SnapshotStore(stored([start])))).entries);
    const after = placementsForEntries((await readLiveSnapshot(new SnapshotStore(stored([start, followUp])))).entries);

    expect(before.placements).toHaveLength(1);
    expect(after.placements).toHaveLength(1);
    const initial = before.placements[0]!;
    const grown = after.placements[0]!;

    // Same thread, fixed site and mass (which carry facing and entrance);
    // only the existing growth stage changes.
    expect(grown.threadId).toBe(initial.threadId);
    expect(grown.siteKey).toBe(initial.siteKey);
    expect(grown.massId).toBe(initial.massId);
    expect(grown.kind).toBe('cafe');
    expect(grown.seed).toBe(initial.seed);
    expect(initial.bays).toBe(0);
    expect(grown.bays).toBe(1);
    expect(grown.siteKey).toBe(NOTE_SITE_ORDER[0]!.siteKey);
  });

  it('ignores malformed, non-string and mismatched records while keeping valid ones', async () => {
    const start = startEntry('kept', iso(0), 'Kept');
    const followUp = continueEntry('kept', iso(1), 'kept:continue');
    const other = startEntry('other', iso(2), 'Other');
    const store = new SnapshotStore([
      [start.id, serializeEntry(start)],
      // Parses, but its Entry ID does not match the storage key.
      ['wrong-key', serializeEntry(other)],
      [followUp.id, serializeEntry(followUp)],
      // Non-string key.
      [123, serializeEntry(other)],
      // Non-string value.
      ['not-a-note', 42],
      // Not a valid Entry.
      ['broken', '---\nnot: a note\n---\n\n'],
    ]);

    const snapshot = await readLiveSnapshot(store);

    expect(snapshot.entries).toEqual([start, followUp]);
    expect(snapshot.unreadable).toBe(4);
    expect(store.listRawCalls).toBe(1);
    expect(store.writeCalls).toBe(0);

    // The valid follow-up still selects the existing growth stage.
    const placements = placementsForEntries(snapshot.entries);
    expect(placements.placements[0]!.threadId).toBe('kept');
    expect(placements.placements[0]!.bays).toBe(1);
  });

  it('propagates a store read failure instead of reporting an empty snapshot', async () => {
    const failure = new Error('store unavailable');
    const store = new SnapshotStore([], failure);

    await expect(readLiveSnapshot(store)).rejects.toBe(failure);
    expect(store.listRawCalls).toBe(1);
    expect(store.writeCalls).toBe(0);
  });
});
