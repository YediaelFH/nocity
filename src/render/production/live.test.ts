/**
 * Live snapshot read boundary (`?city2&live`).
 *
 * Exercises the read-only projection input with a store double: every valid
 * record (including a stored follow-up) is read, malformed or mismatched
 * records are counted and left alone, and a store read failure propagates
 * instead of masquerading as an empty snapshot. No writes are allowed on load.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serializeEntry } from '../../core';
import type { Entry } from '../../core';
import type { RawMarkdownStore, RawMarkdownTransaction } from '../../notes';
import type { ThoughtCaptureController } from '../../ui/thoughtCapture';
import { createProductionLivePage, readLiveSnapshot } from './live';
import type { ProductionLiveApi } from './live';
import { placementsForEntries } from './livePlacement';
import { NOTE_SITE_ORDER } from './place/noteSites';
import type { NotePlacement } from './place/noteSites';
import type { ProductionSceneHandle } from './scene';
import { createProductionScene } from './scene';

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

/** Minimal thought controller double: captures the post-storage commit listener. */
class FakeThoughts {
  private listener: ((entry: Entry) => void) | null = null;
  openCount = 0;
  readonly feedback: { entryId: string; text: string }[] = [];
  readonly places: { threadId: string; label: string; detail?: string }[][] = [];

  onCommitted(listener: (entry: Entry) => void): () => void {
    this.listener = listener;
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }

  openThought(): boolean {
    this.openCount += 1;
    return true;
  }

  noteFeedback(entryId: string, text: string): void {
    this.feedback.push({ entryId, text });
  }

  setPlaces(places: ReadonlyArray<{ threadId: string; label: string; detail?: string }>): void {
    this.places.push(places.map((place) => ({ ...place })));
  }

  /** Simulate the controller announcing an Entry only after storage committed. */
  emit(entry: Entry): void {
    this.listener?.(entry);
  }
}

interface LiveWindow {
  location: { search: string };
  nocityCity2Live?: ProductionLiveApi;
}

function stubWindow(search = '?city2&live'): LiveWindow {
  const fake: LiveWindow = { location: { search } };
  vi.stubGlobal('window', fake);
  return fake;
}

interface MountedLive {
  api: ProductionLiveApi;
  thoughts: FakeThoughts;
  updateNote: ReturnType<typeof vi.fn>;
  addNote: ReturnType<typeof vi.fn>;
  acknowledgeNote: ReturnType<typeof vi.fn>;
  statuses: string[];
  store: SnapshotStore;
}

/**
 * Mounts the real live page against the mocked scene handle. The fake scene
 * reports whether an update swapped (`updated`), was already current
 * (`unchanged`), kept the old mesh (`failed`) or hosts nothing (`unplaced`).
 */
async function mountLive(
  entries: readonly Entry[],
  updateResult: 'updated' | 'unchanged' | 'failed' | 'unplaced' = 'updated',
): Promise<MountedLive> {
  const win = stubWindow();
  const store = new SnapshotStore(stored(entries));
  const thoughts = new FakeThoughts();
  const statuses: string[] = [];
  const updateNote = vi.fn().mockReturnValue(updateResult);
  const addNote = vi.fn().mockReturnValue(true);
  const acknowledgeNote = vi.fn().mockReturnValue(true);
  const handle = {
    ready: Promise.resolve(),
    deviceType: 'mock',
    noteCount: () => 1,
    addNote,
    updateNote,
    acknowledgeNote,
  } as unknown as ProductionSceneHandle;

  vi.mocked(createProductionScene).mockResolvedValue(handle);
  await createProductionLivePage({} as HTMLCanvasElement, {
    thoughts: thoughts as unknown as ThoughtCaptureController,
    store,
    onStatus: (text) => statuses.push(text),
  });

  const api = win.nocityCity2Live;
  if (api === undefined) throw new Error('live page did not publish its diagnostics');
  return { api, thoughts, updateNote, addNote, acknowledgeNote, statuses, store };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('live continuation boundary', () => {
  it('updates one bound café below its cap and no-ops a capped follow-up', async () => {
    const start = startEntry('cafe', iso(0), 'Café');
    const { api, thoughts, updateNote, store } = await mountLive([start]);

    expect(api.placements()).toEqual([{ threadId: 'cafe', siteKey: NOTE_SITE_ORDER[0]!.siteKey, bays: 0, storeys: 0 }]);
    expect(updateNote).not.toHaveBeenCalled();
    expect(store.writeCalls).toBe(0);

    thoughts.emit(continueEntry('cafe', iso(1), 'cafe:c1'));

    expect(updateNote).toHaveBeenCalledTimes(1);
    const grown = updateNote.mock.calls[0]![0] as NotePlacement;
    // Same thread, site, mass and facing; only the existing growth stage moved.
    expect(grown).toMatchObject({
      threadId: 'cafe',
      siteKey: NOTE_SITE_ORDER[0]!.siteKey,
      massId: 'cafe',
      kind: 'cafe',
      bays: 1,
      storeys: 0,
    });
    expect(api.placements()[0]).toMatchObject({ threadId: 'cafe', bays: 1 });
    expect(store.writeCalls).toBe(0);

    // A further follow-up is capped: history is saved, the building is not
    // rebuilt again.
    thoughts.emit(continueEntry('cafe', iso(2), 'cafe:c2'));
    expect(updateNote).toHaveBeenCalledTimes(1);
    expect(api.placements()[0]?.bays).toBe(1);
  });

  it('applies a continuation only through the post-storage commit callback', async () => {
    const start = startEntry('cafe', iso(0), 'Café');
    const { api, thoughts, updateNote, store } = await mountLive([start]);

    // Mounting reads storage once and never mutates the building or the store.
    expect(updateNote).not.toHaveBeenCalled();
    expect(store.writeCalls).toBe(0);

    thoughts.emit(continueEntry('cafe', iso(1), 'cafe:c1'));

    expect(updateNote).toHaveBeenCalledTimes(1);
    expect(store.writeCalls).toBe(0);
    expect(api.placements()[0]?.bays).toBe(1);
  });

  it('keeps the visible stage and reports a failed rebuild instead of the planned one', async () => {
    const start = startEntry('cafe', iso(0), 'Café');
    const { api, thoughts, updateNote, acknowledgeNote, statuses } = await mountLive([start], 'failed');

    thoughts.emit(continueEntry('cafe', iso(1), 'cafe:c1'));

    expect(updateNote).toHaveBeenCalledTimes(1);
    expect(api.placements()).toHaveLength(1);
    expect(api.placements()[0]).toMatchObject({ threadId: 'cafe', bays: 0, storeys: 0 });
    expect(statuses.at(-1)).toBe("A building couldn't update. Your follow-up is saved.");
    // A failed rebuild is never acknowledged as a visible change.
    expect(acknowledgeNote).not.toHaveBeenCalled();

    // A later commit retries from the still-visible stage and only then reports
    // the grown form.
    updateNote.mockReturnValue('updated');
    thoughts.emit(continueEntry('cafe', iso(2), 'cafe:c2'));
    expect(updateNote).toHaveBeenCalledTimes(2);
    expect(api.placements()[0]?.bays).toBe(1);
  });

  it('keeps an unplaced thread’s follow-up as history without a building update', async () => {
    const entries = Array.from({ length: NOTE_SITE_ORDER.length + 1 }, (_, index) =>
      startEntry(`t${index}`, iso(index), `Note ${index}`),
    );
    const { api, thoughts, updateNote, addNote, acknowledgeNote } = await mountLive(entries);

    expect(api.placements()).toHaveLength(NOTE_SITE_ORDER.length);
    expect(addNote).not.toHaveBeenCalled();
    expect(api.placements().some((placement) => placement.threadId === 't8')).toBe(false);

    thoughts.emit(continueEntry('t8', iso(100), 't8:c1'));

    expect(updateNote).not.toHaveBeenCalled();
    expect(addNote).not.toHaveBeenCalled();
    expect(acknowledgeNote).not.toHaveBeenCalled();
    expect(api.placements()).toHaveLength(NOTE_SITE_ORDER.length);
    expect(api.placements().some((placement) => placement.threadId === 't8')).toBe(false);
  });
});

describe('live acknowledgement feedback', () => {
  it('acknowledges a committed Save and names the placed form in the panel only', async () => {
    const { api, thoughts, addNote, acknowledgeNote, statuses } = await mountLive([]);
    expect(api.placements()).toEqual([]);

    thoughts.emit(startEntry('cafe', iso(0), 'Café'));

    expect(addNote).toHaveBeenCalledTimes(1);
    expect(acknowledgeNote).toHaveBeenCalledWith('cafe');
    expect(thoughts.feedback.at(-1)).toEqual({
      entryId: 'cafe:start',
      text: 'Thought saved. It now lives in the café.',
    });
    // The panel owns the confirmation; the status line stays empty on success.
    expect(statuses.at(-1)).toBe('');
    expect(statuses).not.toContain('Thought saved. It now lives in the café.');
  });

  it('acknowledges an updated continuation and names the growth in the panel only', async () => {
    const { thoughts, acknowledgeNote, statuses } = await mountLive([startEntry('cafe', iso(0), 'Café')]);

    thoughts.emit(continueEntry('cafe', iso(1), 'cafe:c1'));

    expect(acknowledgeNote).toHaveBeenCalledTimes(1);
    expect(acknowledgeNote).toHaveBeenCalledWith('cafe');
    expect(thoughts.feedback.at(-1)).toEqual({
      entryId: 'cafe:c1',
      text: 'Follow-up saved. The café opened a new bay.',
    });
    expect(statuses.at(-1)).toBe('');
  });

  it('confirms a capped continuation without claiming or acknowledging a scene change', async () => {
    const { thoughts, acknowledgeNote, statuses } = await mountLive([startEntry('cafe', iso(0), 'Café')]);

    // The first follow-up grows the café and is acknowledged.
    thoughts.emit(continueEntry('cafe', iso(1), 'cafe:c1'));
    expect(acknowledgeNote).toHaveBeenCalledTimes(1);

    // The second is capped: history saves, the building stays put, and the
    // panel says so without a scene-change claim.
    thoughts.emit(continueEntry('cafe', iso(2), 'cafe:c2'));
    expect(acknowledgeNote).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe('');
    expect(thoughts.feedback.at(-1)).toEqual({
      entryId: 'cafe:c2',
      text: 'Follow-up saved. The café keeps its shape.',
    });
  });

  it('keeps the aggregate status and sends no panel claim for an unplaced Save', async () => {
    const entries = Array.from({ length: NOTE_SITE_ORDER.length }, (_, index) =>
      startEntry(`t${index}`, iso(index), `Note ${index}`),
    );
    const { thoughts, addNote, acknowledgeNote, statuses } = await mountLive(entries);
    expect(addNote).not.toHaveBeenCalled();

    thoughts.emit(startEntry('t8', iso(100), 'Overflow'));

    expect(acknowledgeNote).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toBe('1 thought is saved and waiting for room in the city.');
    expect(thoughts.feedback).toHaveLength(0);
  });
});

describe('live place reporting', () => {
  it('publishes each hosted place with its growth and every unplaced thread', async () => {
    const entries = [
      startEntry('cafe', iso(0), 'Café'),
      startEntry('apt', iso(1), 'Apartment'),
      ...Array.from({ length: NOTE_SITE_ORDER.length - 1 }, (_, index) =>
        startEntry(`overflow${index}`, iso(index + 2), `Overflow ${index}`),
      ),
    ];
    const { thoughts } = await mountLive(entries);

    thoughts.emit(continueEntry('cafe', iso(50), 'cafe:c1'));
    thoughts.emit(continueEntry('apt', iso(51), 'apt:c1'));

    const places = thoughts.places.at(-1);
    expect(places).toBeDefined();
    expect(places).toEqual(
      expect.arrayContaining([
        { threadId: 'cafe', label: 'café', detail: 'grown by a bay' },
        { threadId: 'apt', label: 'apartment', detail: 'grown by 1 floor' },
        { threadId: 'overflow6', label: 'waiting for room' },
      ]),
    );
    // Every stored thread has a chip, hosted or waiting; none is dropped.
    expect(places).toHaveLength(entries.length);
  });
});
