import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createdTime, normalizeBody, parseEntry, serializeEntry } from './core';
import type { Entry } from './core';
import { bodyArb, createdArb, entryArb, idArb, textArb, tiedCreatedArb } from './core/arbitraries';
import {
  InvalidDraftError,
  LOOSE_THOUGHTS_DISTRICT,
  LotBackfillError,
  backfillLots,
  listNotes,
  saveNote,
  type NoteDraft,
  type NoteIdentity,
  type RawMarkdownStore,
  type RawMarkdownTransaction,
} from './notes';

type RawRecord = readonly [unknown, unknown];

/** In-memory raw store that records writes, so a missing write is observable. */
class MemoryStore implements RawMarkdownStore {
  readonly records: RawRecord[];
  addCalls = 0;
  listCalls = 0;
  transactCalls = 0;
  /** Replacements the transaction actually applied. */
  replaceCalls = 0;
  /** When true, the next queued replacement rejects to simulate an adapter failure. */
  rejectReplace = false;

  constructor(records: readonly RawRecord[] = []) {
    this.records = records.map(([key, value]) => [key, value] as RawRecord);
  }

  async add(id: string, markdown: string): Promise<void> {
    this.addCalls += 1;
    if (this.records.some(([key]) => key === id)) {
      throw new Error(`Occupied key: ${id}`);
    }
    this.records.push([id, markdown]);
  }

  async listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>> {
    this.listCalls += 1;
    return this.records.map(([key, value]) => [key, value] as RawRecord);
  }

  async transact<T>(plan: (transaction: RawMarkdownTransaction) => T): Promise<T> {
    this.transactCalls += 1;
    const before = this.records.map(([key, value]) => [key, value] as RawRecord);
    const pending: Array<() => void> = [];
    const transaction: RawMarkdownTransaction = {
      records: before,
      add: (id, markdown) => {
        pending.push(() => {
          if (this.records.some(([key]) => key === id)) {
            throw new Error(`Occupied key: ${id}`);
          }
          this.records.push([id, markdown]);
        });
      },
      replace: (id, expectedRaw, newRaw) => {
        pending.push(() => {
          if (this.rejectReplace) {
            throw new Error(`Replacement rejected: ${id}`);
          }
          const index = this.records.findIndex(([key]) => key === id);
          if (index === -1) {
            throw new Error(`Missing key: ${id}`);
          }
          if (this.records[index]?.[1] !== expectedRaw) {
            throw new Error(`Changed value: ${id}`);
          }
          this.records[index] = [id, newRaw];
          this.replaceCalls += 1;
        });
      },
    };

    let result: T;
    try {
      result = plan(transaction);
      for (const apply of pending) {
        apply();
      }
    } catch (error) {
      // Simulate an aborted IndexedDB transaction: nothing from the plan survives.
      this.records.length = 0;
      this.records.push(...before);
      throw error;
    }
    return result;
  }
}

/** A store whose `add` publishes nothing until `commit` is called. */
class CommitGateStore extends MemoryStore {
  addStarted = 0;
  private release: (() => void) | undefined;

  override async add(id: string, markdown: string): Promise<void> {
    this.addStarted += 1;
    await new Promise<void>((resolve) => {
      this.release = resolve;
    });
    await super.add(id, markdown);
  }

  commit(): void {
    const release = this.release;
    this.release = undefined;
    release?.();
  }
}

const identityArb: fc.Arbitrary<NoteIdentity> = fc.record({
  id: idArb,
  thread: idArb,
  created: createdArb,
});

const whitespaceUnitArb = fc.constantFrom(' ', '\t', '\n', '\r', '\r\n', '\u00a0', '\u2028', '\u3000');
const blankTextArb: fc.Arbitrary<string> = fc.string({ unit: whitespaceUnitArb, maxLength: 20 });
const nonBlankTextArb: fc.Arbitrary<string> = textArb.filter((value) => value.trim() !== '');
/** A body with at least one non-blank line, so a draft built from it is valid. */
const validBodyArb: fc.Arbitrary<string> = bodyArb.filter((body) => body.trim() !== '');

/** The Title the capture operation should derive from a draft. */
function expectedTitle(draft: NoteDraft): string {
  const supplied = draft.title?.trim() ?? '';
  if (supplied !== '') {
    return supplied;
  }
  for (const line of draft.body.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed !== '') {
      return trimmed;
    }
  }
  return '';
}

/** The single stored record after a capture. */
function onlyRecord(store: MemoryStore): RawRecord {
  const record = store.records[0];
  if (record === undefined || store.records.length !== 1) {
    throw new Error(`Expected exactly one stored record, found ${store.records.length}`);
  }
  return record;
}

/** A raw store prepared by serializing already-saved Start_Entries. */
function storeFor(entries: readonly Entry[]): MemoryStore {
  return new MemoryStore(entries.map((entry) => [entry.id, serializeEntry(entry)] as const));
}

describe('saveNote', () => {
  const invalidDraftArb: fc.Arbitrary<NoteDraft> = fc.oneof(
    fc.record({
      body: blankTextArb,
      title: fc.option(textArb, { nil: undefined }),
      starter: fc.option(textArb, { nil: undefined }),
    }),
    fc.tuple(nonBlankTextArb, fc.option(textArb, { nil: undefined })).map(([starter, title]) => ({
      body: starter,
      title,
      starter,
    })),
  );

  // Feature: thought-capture, Property 1: Invalid drafts do not write
  it('does not write an empty, whitespace-only, or starter-only draft', async () => {
    await fc.assert(
      fc.asyncProperty(invalidDraftArb, identityArb, async (draft, identity) => {
        const store = new MemoryStore();

        await expect(saveNote(draft, identity, store)).rejects.toBeInstanceOf(InvalidDraftError);
        expect(store.addCalls).toBe(0);
        expect(store.records).toHaveLength(0);
      }),
      { numRuns: 150 },
    );
  });

  const horizontalWhitespaceArb: fc.Arbitrary<string> = fc.string({
    unit: fc.constantFrom(' ', '\t'),
    maxLength: 6,
  });
  const lineBreakArb = fc.constantFrom('\n', '\r\n', '\r');
  const lineTextArb: fc.Arbitrary<string> = fc.string({ unit: 'grapheme-ascii', maxLength: 24 });
  const firstLineCoreArb = lineTextArb.filter((value) => value.trim() !== '');

  const fallbackScenarioArb = fc
    .tuple(
      fc.array(fc.tuple(horizontalWhitespaceArb, lineBreakArb), { maxLength: 4 }),
      horizontalWhitespaceArb,
      firstLineCoreArb,
      horizontalWhitespaceArb,
      lineBreakArb,
      fc.array(fc.tuple(lineTextArb, lineBreakArb), { maxLength: 5 }),
      fc.oneof(fc.constant(undefined), blankTextArb),
    )
    .map(([leadingLines, lead, core, trail, firstBreak, rest, title]) => {
      const firstLine = `${lead}${core}${trail}`;
      const body = [
        ...leadingLines.map(([text, lineBreak]) => text + lineBreak),
        firstLine + firstBreak,
        ...rest.map(([text, lineBreak]) => text + lineBreak),
      ].join('');
      return { draft: { body, title }, fallback: firstLine.trim() };
    });

  // Feature: thought-capture, Property 2: Fallback titles use the first non-blank line
  it('uses the trimmed first non-blank body line when the title is blank', async () => {
    await fc.assert(
      fc.asyncProperty(fallbackScenarioArb, identityArb, async ({ draft, fallback }, identity) => {
        const store = new MemoryStore();

        const saved = await saveNote(draft, identity, store);

        expect(saved.title).toBe(fallback);
        expect(saved.body).toBe(normalizeBody(draft.body));
      }),
      { numRuns: 200 },
    );
  });

  const validDraftArb: fc.Arbitrary<NoteDraft> = fc.record({
    body: validBodyArb,
    title: fc.option(textArb, { nil: undefined }),
  });

  // Feature: thought-capture, Property 3: Captured Markdown round-trips
  it('writes one Start_Entry that parses back with the expected metadata and body', async () => {
    await fc.assert(
      fc.asyncProperty(validDraftArb, identityArb, async (draft, identity) => {
        const store = new MemoryStore();

        const saved = await saveNote(draft, identity, store);
        const [key, raw] = onlyRecord(store);
        expect(key).toBe(identity.id);
        if (typeof raw !== 'string') {
          throw new Error('Expected the stored value to be raw Markdown text');
        }

        const parsed = parseEntry(raw);
        if (!parsed.ok) {
          throw new Error(`Expected parseable note Markdown, got ${parsed.error.code}: ${parsed.error.message}`);
        }

        const expected: Entry = {
          id: identity.id,
          thread: identity.thread,
          event: 'start',
          created: identity.created,
          title: expectedTitle(draft),
          district: LOOSE_THOUGHTS_DISTRICT,
          body: normalizeBody(draft.body),
        };
        expect(parsed.entry).toEqual(expected);
        expect(saved).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });

  interface PreserveScenario {
    existing: Entry[];
    draft: NoteDraft;
    identity: NoteIdentity;
  }

  const preserveScenarioArb: fc.Arbitrary<PreserveScenario> = fc
    .uniqueArray(
      entryArb({
        event: fc.constant('start' as const),
        title: nonBlankTextArb,
        body: validBodyArb,
        created: fc.oneof(tiedCreatedArb, createdArb),
      }).map((entry): Entry => (entry.lot === undefined ? { ...entry, lot: [0, 0] } : entry)),
      { minLength: 1, maxLength: 8, selector: (entry) => entry.id },
    )
    .chain((existing) => {
      const existingIds = new Set(existing.map((entry) => entry.id));
      return fc
        .record({
          sourceIndex: fc.integer({ min: 0, max: existing.length - 1 }),
          matchTitle: fc.boolean(),
          matchBody: fc.boolean(),
          freshBody: validBodyArb,
          freshTitle: textArb,
          id: idArb.filter((value) => !existingIds.has(value)),
          thread: idArb,
          created: createdArb,
        })
        .map(({ sourceIndex, matchTitle, matchBody, freshBody, freshTitle, id, thread, created }) => {
          const source = existing[sourceIndex]!;
          return {
            existing,
            draft: {
              body: matchBody ? source.body : freshBody,
              title: matchTitle ? source.title : freshTitle,
            },
            identity: { id, thread, created },
          };
        });
    });

  // Feature: thought-capture, Property 4: A successful save preserves existing notes
  it('adds exactly one record and leaves every prior Markdown value unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(preserveScenarioArb, async ({ existing, draft, identity }) => {
        const store = storeFor(existing);
        const before = store.records.map(([key, value]) => [key, value] as const);

        const saved = await saveNote(draft, identity, store);

        expect(store.addCalls).toBe(1);
        expect(store.records).toHaveLength(before.length + 1);
        for (let index = 0; index < before.length; index += 1) {
          expect(store.records[index]).toEqual(before[index]);
        }

        const added = store.records[before.length];
        expect(added?.[0]).toBe(identity.id);
        expect(typeof added?.[1]).toBe('string');
        expect(existing.some((entry) => entry.id === saved.id)).toBe(false);

        const readBack = await listNotes(store);
        expect(readBack.unreadable).toBe(0);
        const readableIds = readBack.entries.map((entry) => entry.id).sort();
        const expectedIds = [...existing.map((entry) => entry.id), saved.id].sort();
        expect(readableIds).toEqual(expectedIds);
      }),
      { numRuns: 150 },
    );
  });
});

describe('listNotes', () => {
  const orderingEntryArb = entryArb({
    event: fc.constant('start' as const),
    title: nonBlankTextArb,
    created: fc.oneof({ weight: 3, arbitrary: tiedCreatedArb }, { weight: 1, arbitrary: createdArb }),
  });

  const orderingScenarioArb = fc
    .uniqueArray(orderingEntryArb, { minLength: 1, maxLength: 12, selector: (entry) => entry.id })
    .chain((entries) =>
      fc
        .tuple(
          fc.shuffledSubarray(entries, { minLength: entries.length, maxLength: entries.length }),
          fc.shuffledSubarray(entries, { minLength: entries.length, maxLength: entries.length }),
        )
        .map(([first, second]) => ({ entries, first, second })),
    );

  function compareNewestFirst(a: Entry, b: Entry): number {
    const timeA = createdTime(a);
    const timeB = createdTime(b);
    if (timeA !== timeB) {
      return timeA > timeB ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  // Feature: thought-capture, Property 5: Note ordering is independent of storage enumeration
  it('returns the same newest-first ID sequence for every storage permutation', async () => {
    await fc.assert(
      fc.asyncProperty(orderingScenarioArb, async ({ entries, first, second }) => {
        const expectedIds = [...entries].sort(compareNewestFirst).map((entry) => entry.id);

        const firstResult = await listNotes(storeFor(first));
        const secondResult = await listNotes(storeFor(second));

        expect(firstResult.unreadable).toBe(0);
        expect(secondResult.unreadable).toBe(0);
        expect(firstResult.entries.map((entry) => entry.id)).toEqual(expectedIds);
        expect(secondResult.entries.map((entry) => entry.id)).toEqual(expectedIds);
      }),
      { numRuns: 200 },
    );
  });

  it('keeps valid notes readable, counts every unreadable record, and never rewrites records', async () => {
    const older: Entry = {
      id: 'note-older',
      thread: 'note-older',
      event: 'start',
      created: '2026-12-01T09:00:00+07:00',
      title: 'An older thought',
      district: LOOSE_THOUGHTS_DISTRICT,
      body: 'First line.\n\nSecond line.',
    };
    const newer: Entry = {
      id: 'note-newer',
      thread: 'note-newer',
      event: 'start',
      created: '2026-12-02T09:00:00+07:00',
      title: 'A newer thought',
      district: LOOSE_THOUGHTS_DISTRICT,
      body: 'Only this line.',
    };
    const mismatched: Entry = {
      id: 'note-mismatched',
      thread: 'note-mismatched',
      event: 'start',
      created: '2026-12-03T09:00:00+07:00',
      title: 'Parsed under another key',
      district: LOOSE_THOUGHTS_DISTRICT,
      body: 'This note is valid, but its storage key differs.',
    };

    const store = new MemoryStore([
      ['note-older', serializeEntry(older)],
      ['not-a-note', 'This is not Markdown front matter.'],
      ['note-newer', serializeEntry(newer)],
      ['wrong-key', serializeEntry(mismatched)],
      ['non-string-value', 42],
    ]);
    const snapshot = store.records.map(([key, value]) => [key, value] as const);

    const result = await listNotes(store);

    expect(result.entries).toEqual([newer, older]);
    expect(result.unreadable).toBe(3);
    expect(store.records).toEqual(snapshot);
    expect(store.addCalls).toBe(0);
    expect(store.listCalls).toBe(1);
  });
});

describe('backfillLots', () => {
  const prior: Entry = {
    id: 'note-prior',
    thread: 'thread-prior',
    event: 'start',
    created: '2026-12-01T09:00:00+07:00',
    title: 'A prior thought',
    district: LOOSE_THOUGHTS_DISTRICT,
    body: 'Prior body.',
  };

  function explicitEntry(id: string, thread: string, created: string, lot: readonly [number, number]): Entry {
    return {
      id,
      thread,
      event: 'start',
      created,
      title: id,
      district: LOOSE_THOUGHTS_DISTRICT,
      body: `${id} body.`,
      lot,
    };
  }

  it('backfills every missing-lot start before Save and reruns with zero writes', async () => {
    const store = storeFor([prior]);
    expect(String(store.records[0]?.[1])).not.toContain('lot:');

    const first = await backfillLots(store);
    expect(first.status).toBe('clean');
    expect(first.replacements).toBe(1);
    expect(store.replaceCalls).toBe(1);
    expect(first.assignments).toHaveLength(1);
    const [key, raw] = store.records[0] ?? [];
    expect(key).toBe(prior.id);
    const parsed = parseEntry(String(raw));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entry.lot).toEqual(first.assignments[0]?.lot);
    }

    const afterFirst = store.records.map(([k, value]) => [k, value] as const);
    const second = await backfillLots(store);
    expect(second.replacements).toBe(0);
    expect(store.replaceCalls).toBe(1);
    expect(store.records).toEqual(afterFirst);
  });

  it('runs a committed backfill before adding a saved note', async () => {
    const store = storeFor([prior]);

    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(store.replaceCalls).toBe(1);
    expect(store.addCalls).toBe(1);
    const priorRaw = String(store.records[0]?.[1]);
    const parsedPrior = parseEntry(priorRaw);
    expect(parsedPrior.ok).toBe(true);
    if (parsedPrior.ok) {
      expect(parsedPrior.entry.lot).toBeDefined();
    }
    expect(store.records[1]?.[0]).toBe(saved.id);
  });

  it('reports explicit conflicts without rewriting records and keeps the resolver map', async () => {
    const store = storeFor([
      explicitEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', [1, 1]),
      explicitEntry('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', [1, 1]),
    ]);
    const before = store.records.map(([key, value]) => [key, value] as const);

    const result = await backfillLots(store);

    expect(result.status).toBe('completed-with-conflicts');
    expect(result.replacements).toBe(0);
    expect(result.conflicts.some((conflict) => conflict.reason === 'cross-thread')).toBe(true);
    expect(store.records).toEqual(before);
    expect(store.replaceCalls).toBe(0);
    expect(result.assignments).toHaveLength(2);
    const resolvedLots = new Set(result.assignments.map((assignment) => assignment.lot.join(',')));
    expect(resolvedLots.size).toBe(2);
  });

  it('aborts when a replacement is rejected and leaves Save gated', async () => {
    const store = storeFor([prior]);
    store.rejectReplace = true;
    const before = store.records.map(([key, value]) => [key, value] as const);

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toThrow('Replacement rejected');

    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);
  });

  it('aborts when a missing-lot record cannot be patched unambiguously', async () => {
    const raw = [
      '---',
      'id: note-anchor',
      'thread: note-anchor',
      'event: start',
      'title: An anchored thought',
      'district: Loose thoughts',
      'lot: &anchor',
      'created: 2026-12-01T09:00:00+07:00',
      '---',
      '',
      'Body.',
      '',
    ].join('\n');
    const store = new MemoryStore([['note-anchor', raw]]);

    const pending = backfillLots(store);
    await expect(pending).rejects.toBeInstanceOf(LotBackfillError);
    await expect(pending).rejects.toMatchObject({ entryIds: ['note-anchor'] });
    expect(store.records).toEqual([['note-anchor', raw] as const]);

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toBeInstanceOf(LotBackfillError);
    expect(store.addCalls).toBe(0);
  });

  it('resolves Save only after the add commits and publishes the new entry', async () => {
    const store = new CommitGateStore();
    const identity: NoteIdentity = {
      id: 'note-new',
      thread: 'note-new',
      created: '2026-12-03T09:00:00+07:00',
    };

    let settled = false;
    const pending = saveNote({ body: 'A new thought.' }, identity, store);
    pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(store.addStarted).toBe(1);
    expect(settled).toBe(false);
    expect(store.records).toHaveLength(0);

    store.commit();
    const saved = await pending;
    expect(settled).toBe(true);
    expect(saved.id).toBe(identity.id);
    expect(store.records.map(([key]) => key)).toEqual([identity.id]);
  });
});
