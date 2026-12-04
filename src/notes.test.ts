import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createdTime, normalizeBody, parseEntry, reduceThreads, resolveLots, serializeEntry } from './core';
import type { Entry, Lot } from './core';
import {
  bodyArb,
  createdArb,
  entryArb,
  entrySetArb,
  idArb,
  laterCreatedArb,
  smallLotArb,
  textArb,
  tiedCreatedArb,
} from './core/arbitraries';
import {
  DuplicateNoteError,
  InvalidDraftError,
  LOOSE_THOUGHTS_DISTRICT,
  LotBackfillError,
  MissingStartError,
  backfillLots,
  listContinuations,
  listNotes,
  saveContinuation,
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
  /** Inserts that actually applied (direct `add` or a committed `transact` add). */
  addCalls = 0;
  listCalls = 0;
  transactCalls = 0;
  /** Inserts queued through `add` or `transact`, whether or not they commit. */
  insertRequests = 0;
  /** Replacements the transaction actually applied. */
  replaceCalls = 0;
  /** When true, every queued replacement rejects to simulate an adapter failure. */
  rejectReplace = false;
  /** When set, only a replacement for this entry ID rejects. */
  rejectReplaceOn: string | undefined;
  /** When true, every queued transaction insert rejects, like an occupied key. */
  rejectInsert = false;
  /** When true, `transact` queues writes but waits for `releaseCommit` to apply them. */
  holdCommit = false;
  private releaseCommitResolve: (() => void) | undefined;

  constructor(records: readonly RawRecord[] = []) {
    this.records = records.map(([key, value]) => [key, value] as RawRecord);
  }

  async add(id: string, markdown: string): Promise<void> {
    this.addCalls += 1;
    this.insertRequests += 1;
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
    const replaceCallsBefore = this.replaceCalls;
    const addCallsBefore = this.addCalls;
    const pending: Array<() => void> = [];
    const transaction: RawMarkdownTransaction = {
      records: before,
      add: (id, markdown) => {
        this.insertRequests += 1;
        pending.push(() => {
          if (this.rejectInsert) {
            throw new Error(`Insert rejected: ${id}`);
          }
          if (this.records.some(([key]) => key === id)) {
            throw new Error(`Occupied key: ${id}`);
          }
          this.records.push([id, markdown]);
          this.addCalls += 1;
        });
      },
      replace: (id, expectedRaw, newRaw) => {
        pending.push(() => {
          if (this.rejectReplace || this.rejectReplaceOn === id) {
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
      if (this.holdCommit) {
        // The plan has queued its writes, but nothing is applied or published
        // until the fake transaction commits.
        await new Promise<void>((resolve) => {
          this.releaseCommitResolve = resolve;
        });
      }
      for (const apply of pending) {
        apply();
      }
    } catch (error) {
      // Simulate an aborted IndexedDB transaction: nothing from the plan survives.
      this.records.length = 0;
      this.records.push(...before);
      this.replaceCalls = replaceCallsBefore;
      this.addCalls = addCallsBefore;
      throw error;
    }
    return result;
  }

  /** Commits a transaction held by `holdCommit`. */
  releaseCommit(): void {
    const release = this.releaseCommitResolve;
    this.releaseCommitResolve = undefined;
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

/** A plain valid start Entry without a lot. */
function startNote(id: string, thread: string, created: string, overrides: Partial<Entry> = {}): Entry {
  return {
    id,
    thread,
    event: 'start',
    created,
    title: id,
    district: LOOSE_THOUGHTS_DISTRICT,
    body: `${id} body.`,
    ...overrides,
  };
}

/** Continuation history order: creation instant ascending, then Entry ID ascending. */
function compareContinuationOrder(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA < timeB ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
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
          // An empty store's first Save takes the first area's center tile.
          lot: [1, 1],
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
      const existingThreads = new Set(existing.map((entry) => entry.thread));
      return fc
        .record({
          sourceIndex: fc.integer({ min: 0, max: existing.length - 1 }),
          matchTitle: fc.boolean(),
          matchBody: fc.boolean(),
          freshBody: validBodyArb,
          freshTitle: textArb,
          id: idArb.filter((value) => !existingIds.has(value)),
          // A new local Save must create a new thread; reusing a thread is a
          // separate abort case covered by its own focused test.
          thread: idArb.filter((value) => !existingThreads.has(value)),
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

  const COMMENT_LINE = '# kept YAML comment';
  const UNKNOWN_LINE = 'x-unknown: preserved';
  const CUSTOM_LINE = 'custom-field: preserved';

  type LotMode = 'present' | 'absent' | 'empty' | 'quoted-empty';

  interface Decoration {
    comment: boolean;
    unknown: boolean;
    custom: boolean;
    frontCrlf: boolean;
    emptyLot: 'blank' | 'colon' | 'quoted-empty';
    mixedBody: boolean;
  }

  interface PriorRecord {
    raw: string;
    entry: Entry;
    lotMode: LotMode;
    frontEol: '\n' | '\r\n';
    /** Index in `raw` where the closing delimiter starts. */
    closingIndex: number;
    /** The exact empty lot line, or `''` when the record has none. */
    emptyLotLine: string;
    /** Index of the empty lot line in `raw`, or `-1`. */
    emptyLotIndex: number;
  }

  /** Guarantees both CRLF and a lone CR appear in a body. */
  function ensureMixedEndings(body: string): string {
    const hasCrlf = body.includes('\r\n');
    const hasLoneCr = /\r(?!\n)/.test(body);
    return hasCrlf && hasLoneCr ? body : `${body}\r\nmixed CRLF line\rlone CR line\n`;
  }

  /**
   * Builds a valid raw start note with controlled front matter additions and
   * line endings. Field values are still serialized, so tricky strings stay
   * parseable; everything else is written byte for byte.
   */
  function buildPriorRecord(entry: Entry, deco: Decoration): PriorRecord {
    const probe = serializeEntry({ ...entry, body: '' });
    const probeLines = probe.split('\n');
    const probeClose = probeLines.indexOf('---', 1);
    const fieldLines = probeLines.slice(1, probeClose);

    const frontEol: '\n' | '\r\n' = deco.frontCrlf ? '\r\n' : '\n';
    const lotMode: LotMode =
      entry.lot !== undefined
        ? 'present'
        : deco.emptyLot === 'blank'
          ? 'absent'
          : deco.emptyLot === 'colon'
            ? 'empty'
            : 'quoted-empty';

    const lines: string[] = [];
    if (deco.comment) {
      lines.push(COMMENT_LINE);
    }
    for (const field of fieldLines) {
      lines.push(field);
      if (deco.unknown && field.startsWith('thread:')) {
        lines.push(UNKNOWN_LINE);
      }
      if (deco.custom && field.startsWith('event:')) {
        lines.push(CUSTOM_LINE);
      }
    }
    let emptyLotLine = '';
    if (lotMode === 'empty') {
      emptyLotLine = 'lot:';
      lines.push(emptyLotLine);
    } else if (lotMode === 'quoted-empty') {
      emptyLotLine = "lot: ''";
      lines.push(emptyLotLine);
    }

    const body = deco.mixedBody ? ensureMixedEndings(entry.body) : entry.body;
    const frontText = ['---', ...lines, '---'].join(frontEol);
    const closingIndex = frontText.length - 3;
    const raw = `${frontText}${frontEol}${frontEol}${body}`;
    const emptyLotIndex = emptyLotLine === '' ? -1 : raw.lastIndexOf(emptyLotLine, closingIndex);
    return { raw, entry, lotMode, frontEol, closingIndex, emptyLotLine, emptyLotIndex };
  }

  /** The exact raw text expected after backfilling one prior record. */
  function expectedBackfilledRaw(prior: PriorRecord, lot: Lot): string {
    if (prior.lotMode === 'present') {
      return prior.raw;
    }
    const token = `[${String(lot[0])}, ${String(lot[1])}]`;
    if (prior.lotMode === 'absent') {
      return (
        prior.raw.slice(0, prior.closingIndex) + `lot: ${token}${prior.frontEol}` + prior.raw.slice(prior.closingIndex)
      );
    }
    return (
      prior.raw.slice(0, prior.emptyLotIndex) +
      `lot: ${token}` +
      prior.raw.slice(prior.emptyLotIndex + prior.emptyLotLine.length)
    );
  }

  const strongPriorEntryArb = entryArb({
    event: fc.constant('start' as const),
    title: nonBlankTextArb,
    body: validBodyArb,
    created: fc.oneof(tiedCreatedArb, createdArb),
    // Small explicit lots keep the resolver's spiral cheap; this property is
    // about byte preservation, not extreme coordinates.
    lot: smallLotArb,
  });

  const decorationArb: fc.Arbitrary<Decoration> = fc.record({
    comment: fc.boolean(),
    unknown: fc.boolean(),
    custom: fc.boolean(),
    frontCrlf: fc.boolean(),
    emptyLot: fc.constantFrom('blank' as const, 'colon' as const, 'quoted-empty' as const),
    mixedBody: fc.boolean(),
  });

  const strongPreserveScenarioArb = fc
    .uniqueArray(strongPriorEntryArb, { minLength: 1, maxLength: 6, selector: (entry) => entry.id })
    .filter((entries) => entries.some((entry) => entry.lot === undefined))
    .chain((entries) => {
      // At least one missing-lot record exercises every preservation hazard.
      const missingIndex = entries.findIndex((entry) => entry.lot === undefined);
      const maxCreated = Math.max(...entries.map((entry) => createdTime(entry)));
      return fc
        .record({
          decorations: fc.array(decorationArb, { minLength: entries.length, maxLength: entries.length }),
          draft: fc.record({
            body: validBodyArb,
            title: fc.option(textArb, { nil: undefined }),
          }),
          id: idArb.filter((value) => !entries.some((entry) => entry.id === value)),
          thread: idArb.filter((value) => !entries.some((entry) => entry.thread === value)),
          created: laterCreatedArb(maxCreated),
        })
        .map(({ decorations, draft, id, thread, created }) => ({
          priors: entries.map((entry, index) =>
            buildPriorRecord(
              entry,
              index === missingIndex
                ? {
                    comment: true,
                    unknown: true,
                    custom: true,
                    frontCrlf: true,
                    emptyLot: 'colon' as const,
                    mixedBody: true,
                  }
                : decorations[index]!,
            ),
          ),
          draft,
          identity: { id, thread, created },
        }));
    });

  // Feature: thought-capture, Property 4: A successful save preserves existing thoughts
  it('backfills only the missing lot span and keeps every prior thought intact', async () => {
    await fc.assert(
      fc.asyncProperty(strongPreserveScenarioArb, async ({ priors, draft, identity }) => {
        const store = new MemoryStore(priors.map((prior) => [prior.entry.id, prior.raw] as const));
        const beforeEntries = priors.map((prior) => {
          const parsed = parseEntry(prior.raw);
          if (!parsed.ok) {
            throw new Error(`Generated prior record did not parse: ${parsed.error.message}`);
          }
          return parsed.entry;
        });
        const beforeAssignments = resolveLots(reduceThreads(beforeEntries));
        const lotByThread = new Map(
          beforeAssignments.map((assignment) => [assignment.thread, assignment.lot] as const),
        );

        const saved = await saveNote(draft, identity, store);

        // Exactly one new record is added, under the captured identity.
        expect(store.addCalls).toBe(1);
        expect(store.records).toHaveLength(priors.length + 1);
        expect(store.records[priors.length]?.[0]).toBe(identity.id);
        expect(saved.id).toBe(identity.id);

        for (let index = 0; index < priors.length; index += 1) {
          const prior = priors[index]!;
          const before = beforeEntries[index]!;
          const expectedLot = before.lot ?? lotByThread.get(before.thread);
          expect(expectedLot).toBeDefined();
          const afterRaw = store.records[index]?.[1];
          expect(typeof afterRaw).toBe('string');

          // Every prior record is either byte-identical or differs in exactly
          // the one inserted/filled lot span.
          expect(afterRaw).toBe(expectedBackfilledRaw(prior, expectedLot!));

          const reparsed = parseEntry(String(afterRaw));
          if (!reparsed.ok) {
            throw new Error(`Backfilled prior record did not parse: ${reparsed.error.message}`);
          }
          const { lot: afterLot, ...afterRest } = reparsed.entry;
          const { lot: beforeLot, ...beforeRest } = before;
          expect(afterRest).toEqual(beforeRest);
          expect(afterLot).toEqual(expectedLot);
          if (beforeLot !== undefined) {
            expect(afterLot).toEqual(beforeLot);
            expect(afterRaw).toBe(prior.raw);
          }
        }

        // The resolver-backed thread-to-lot map for the prior threads is unchanged.
        const afterEntries = store.records.slice(0, priors.length).map(([, value]) => {
          const parsed = parseEntry(String(value));
          if (!parsed.ok) {
            throw new Error(`Stored prior record did not parse: ${parsed.error.message}`);
          }
          return parsed.entry;
        });
        const afterAssignments = resolveLots(reduceThreads(afterEntries));
        expect(afterAssignments).toEqual(beforeAssignments);
        const afterLotByThread = new Map(
          afterAssignments.map((assignment) => [assignment.thread, assignment.lot] as const),
        );
        for (const [thread, lot] of lotByThread) {
          expect(afterLotByThread.get(thread)).toEqual(lot);
        }

        // A rerun over the backfilled prior snapshot performs zero replacements.
        const priorOnly = new MemoryStore(
          store.records.slice(0, priors.length).map(([key, value]) => [key, value] as const),
        );
        const rerun = await backfillLots(priorOnly);
        expect(rerun.replacements).toBe(0);
        expect(priorOnly.records).toEqual(store.records.slice(0, priors.length));

        // The new Save persisted its own lot, so both full-store reruns are
        // write-free and never touch a prior record.
        const newRecord = parseEntry(String(store.records[priors.length]?.[1]));
        expect(newRecord.ok).toBe(true);
        if (newRecord.ok) {
          expect(newRecord.entry.lot).toBeDefined();
        }
        const priorSnapshot = store.records.slice(0, priors.length).map(([key, value]) => [key, value] as const);
        const firstFullRerun = await backfillLots(store);
        expect(store.records.slice(0, priors.length)).toEqual(priorSnapshot);
        expect(firstFullRerun.replacements).toBe(0);
        const secondFullRerun = await backfillLots(store);
        expect(secondFullRerun.replacements).toBe(0);
        expect(store.records.slice(0, priors.length)).toEqual(priorSnapshot);
      }),
      { numRuns: 150 },
    );
  }, 30_000);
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

  it('resolves Save only after the transaction commits and returns the committed entry', async () => {
    // Replaces the old direct-add gate: Save is now one transaction, so both the
    // prior backfill replacement and the new insert must wait for commit.
    const store = storeFor([prior]);
    store.holdCommit = true;
    const before = store.records.map(([key, value]) => [key, value] as const);
    const identity: NoteIdentity = {
      id: 'note-new',
      thread: 'note-new',
      created: '2026-12-03T09:00:00+07:00',
    };

    let settled = false;
    const pending = saveNote({ body: 'A new thought.' }, identity, store).then((entry) => {
      settled = true;
      return entry;
    });

    for (let remaining = 5; remaining > 0; remaining -= 1) {
      await Promise.resolve();
    }
    expect(settled).toBe(false);
    expect(store.records).toEqual(before);
    expect(store.replaceCalls).toBe(0);
    expect(store.addCalls).toBe(0);

    store.releaseCommit();
    const saved = await pending;
    expect(settled).toBe(true);
    expect(saved.id).toBe(identity.id);
    expect(saved.lot).toBeDefined();
    expect(store.replaceCalls).toBe(1);
    expect(store.addCalls).toBe(1);
    expect(store.records.map(([key]) => key)).toEqual([prior.id, identity.id]);
    const committed = parseEntry(String(store.records[1]?.[1]));
    expect(committed.ok).toBe(true);
    if (committed.ok) {
      expect(committed.entry).toEqual(saved);
    }
  });

  it('retries an interrupted backfill from a fresh snapshot and then reruns write-free', async () => {
    const store = storeFor([
      startNote('note-a', 'thread-a', '2026-12-01T09:00:00+07:00'),
      startNote('note-b', 'thread-b', '2026-12-02T09:00:00+07:00'),
    ]);
    // The first replacement applies, then the second rejects: the transaction
    // must roll the first one back instead of publishing a partial backfill.
    store.rejectReplaceOn = 'note-b';
    const before = store.records.map(([key, value]) => [key, value] as const);

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toThrow('Replacement rejected: note-b');

    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);
    expect(store.replaceCalls).toBe(0);

    // Retry from the fresh snapshot the aborted transaction left behind.
    store.rejectReplaceOn = undefined;
    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(saved.id).toBe('note-new');
    expect(store.addCalls).toBe(1);
    expect(store.replaceCalls).toBe(2);
    for (const index of [0, 1]) {
      const parsed = parseEntry(String(store.records[index]?.[1]));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.entry.lot).toBeDefined();
      }
    }
    expect(store.records[2]?.[0]).toBe('note-new');

    const priorOnly = new MemoryStore(store.records.slice(0, 2).map(([key, value]) => [key, value] as const));
    const rerun = await backfillLots(priorOnly);
    expect(rerun.replacements).toBe(0);
    expect(priorOnly.records).toEqual(store.records.slice(0, 2));
  });

  it('publishes a backfill only after its transaction commits', async () => {
    const store = storeFor([prior]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    store.holdCommit = true;

    let settled = false;
    const pending = backfillLots(store).then((result) => {
      settled = true;
      return result;
    });

    for (let remaining = 5; remaining > 0; remaining -= 1) {
      await Promise.resolve();
    }
    expect(settled).toBe(false);
    // The plan queued its replacement, but nothing is applied or published.
    expect(store.records).toEqual(before);
    expect(store.transactCalls).toBe(1);

    store.releaseCommit();
    const result = await pending;
    expect(settled).toBe(true);
    expect(result.replacements).toBe(1);
    expect(store.replaceCalls).toBe(1);
    const parsed = parseEntry(String(store.records[0]?.[1]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entry.lot).toEqual(result.assignments[0]?.lot);
    }
  });

  it('saves on a store with explicit conflicts without rewriting the claims', async () => {
    const store = storeFor([
      explicitEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', [1, 1]),
      explicitEntry('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', [1, 1]),
    ]);
    const before = store.records.map(([key, value]) => [key, value] as const);

    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    // A reported conflict does not gate a valid Save and never rewrites a claim.
    expect(saved.id).toBe('note-new');
    expect(store.addCalls).toBe(1);
    expect(store.records.slice(0, 2)).toEqual(before);
    expect(store.records[2]?.[0]).toBe('note-new');

    const priorOnly = new MemoryStore(before.map(([key, value]) => [key, value] as const));
    const result = await backfillLots(priorOnly);
    expect(result.status).toBe('completed-with-conflicts');
    expect(result.replacements).toBe(0);
    expect(result.conflicts.some((conflict) => conflict.reason === 'cross-thread')).toBe(true);
    expect(priorOnly.records).toEqual(before);
  });

  it('gives every missing-lot start of one thread the same resolved lot through the store', async () => {
    const store = storeFor([
      startNote('note-first', 'thread-shared', '2026-12-01T09:00:00+07:00'),
      startNote('note-second', 'thread-shared', '2026-12-02T09:00:00+07:00'),
    ]);

    const result = await backfillLots(store);

    expect(result.status).toBe('clean');
    expect(result.replacements).toBe(2);
    expect(result.assignments).toHaveLength(1);
    const resolved = result.assignments[0]?.lot;
    expect(resolved).toBeDefined();
    const lots = store.records.map(([, value]) => {
      const parsed = parseEntry(String(value));
      return parsed.ok ? parsed.entry.lot : undefined;
    });
    expect(lots).toEqual([resolved, resolved]);
  });

  it('patches a missing canonical start but leaves a noncanonical conflicting lot', async () => {
    const store = storeFor([
      startNote('note-a', 'thread-a', '2026-12-01T09:00:00+07:00'),
      startNote('note-b', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [9, 9] }),
    ]);
    const beforeNoncanonical = store.records[1]!;

    const result = await backfillLots(store);

    expect(result.status).toBe('completed-with-conflicts');
    expect(result.replacements).toBe(1);
    const resolved = result.assignments.find((assignment) => assignment.thread === 'thread-a')?.lot;
    expect(resolved).toBeDefined();
    expect(resolved).not.toEqual([9, 9]);
    const canonical = parseEntry(String(store.records[0]?.[1]));
    expect(canonical.ok).toBe(true);
    if (canonical.ok) {
      expect(canonical.entry.lot).toEqual(resolved);
    }
    expect(store.records[1]).toEqual(beforeNoncanonical);
    expect(
      result.conflicts.some((conflict) => conflict.entryId === 'note-b' && conflict.reason === 'differs-from-resolved'),
    ).toBe(true);
  });

  it('keeps a non-integer scalar lot unreadable, saves the new note, and leaves it untouched', async () => {
    const raw = [
      '---',
      'id: note-scalar',
      'thread: note-scalar',
      'event: start',
      'title: A scalar lot',
      'district: Loose thoughts',
      'lot: foo',
      'created: 2026-12-01T09:00:00+07:00',
      '---',
      '',
      'Body.',
      '',
    ].join('\n');
    const store = new MemoryStore([['note-scalar', raw]]);

    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(saved.id).toBe('note-new');
    expect(store.records[0]).toEqual(['note-scalar', raw] as const);
    expect(store.addCalls).toBe(1);
    const read = await listNotes(store);
    expect(read.unreadable).toBe(1);
    expect(read.entries.map((entry) => entry.id)).toEqual(['note-new']);
  });

  it('aborts when a quoted empty lot key cannot gain a value without a duplicate key', async () => {
    const raw = [
      '---',
      'id: note-quoted',
      'thread: note-quoted',
      'event: start',
      'title: A quoted lot key',
      'district: Loose thoughts',
      `"lot": ''`,
      'created: 2026-12-01T09:00:00+07:00',
      '---',
      '',
      'Body.',
      '',
    ].join('\n');
    const store = new MemoryStore([['note-quoted', raw]]);

    await expect(backfillLots(store)).rejects.toBeInstanceOf(LotBackfillError);
    expect(store.records).toEqual([['note-quoted', raw] as const]);

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toBeInstanceOf(LotBackfillError);
    expect(store.addCalls).toBe(0);
  });
});

describe('saveNote lot allocation', () => {
  /** The resolved thread-to-lot map for the first `count` stored records. */
  function storedAssignments(store: MemoryStore, count = store.records.length): Map<string, string> {
    const entries: Entry[] = [];
    for (let index = 0; index < count; index += 1) {
      const parsed = parseEntry(String(store.records[index]?.[1]));
      if (parsed.ok) {
        entries.push(parsed.entry);
      }
    }
    return new Map(
      resolveLots(reduceThreads(entries)).map((assignment) => [assignment.thread, assignment.lot.join(',')] as const),
    );
  }

  function storedEntry(store: MemoryStore, index: number): Entry {
    const parsed = parseEntry(String(store.records[index]?.[1]));
    if (!parsed.ok) {
      throw new Error(`Stored record ${String(index)} did not parse.`);
    }
    return parsed.entry;
  }

  it('allocates a free lot, persists it on the new start, and returns the committed entry', async () => {
    const prior = startNote('note-prior', 'thread-prior', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const store = storeFor([prior]);
    const priorRaw = store.records[0]?.[1];

    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(saved.lot).toEqual([2, 1]);
    expect(store.addCalls).toBe(1);
    expect(store.transactCalls).toBe(1);
    expect(store.records[0]?.[1]).toBe(priorRaw);
    expect(storedEntry(store, 1)).toEqual(saved);
  });

  it('does not move prior buildings for a backdated Save or a timestamp tie', async () => {
    const priors = [
      startNote('note-a', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [1, 1] }),
      startNote('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', { lot: [2, 2] }),
    ];
    const store = storeFor(priors);
    const before = store.records.map(([key, value]) => [key, value] as const);
    const expected = storedAssignments(store);

    const backdated = await saveNote(
      { body: 'Written earlier.' },
      { id: 'note-back', thread: 'thread-back', created: '2026-12-01T09:00:00+07:00' },
      store,
    );
    expect(backdated.lot).toBeDefined();
    expect(store.records.slice(0, priors.length)).toEqual(before);
    // Everything committed by the earlier Save is now prior and must stay put.
    const afterBackdated = storedAssignments(store);
    for (const [thread, lot] of expected) {
      expect(afterBackdated.get(thread)).toBe(lot);
    }
    const rawAfterBackdated = store.records.map(([key, value]) => [key, value] as const);

    // A tie with the prior instant whose thread id sorts before both priors.
    const tied = await saveNote(
      { body: 'Tied instant.' },
      { id: 'note-tie', thread: 'thread-0', created: '2026-12-02T09:00:00+07:00' },
      store,
    );
    expect(tied.lot).toBeDefined();
    expect(store.records.slice(0, rawAfterBackdated.length)).toEqual(rawAfterBackdated);
    const afterTie = storedAssignments(store);
    for (const [thread, lot] of afterBackdated) {
      expect(afterTie.get(thread)).toBe(lot);
    }
  });

  it('does not choose a tile claimed by a conflicting prior start', async () => {
    const first = startNote('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const second = startNote('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', { lot: [1, 1] });
    const store = storeFor([first, second]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    const expected = storedAssignments(store);

    const saved = await saveNote(
      { body: 'A new thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(saved.lot).toBeDefined();
    // [1, 1] is the contested raw claim; [2, 1] is the loser's resolved tile.
    expect(saved.lot).not.toEqual([1, 1]);
    expect(saved.lot).not.toEqual([2, 1]);
    expect(store.records.slice(0, 2)).toEqual(before);
    const after = storedAssignments(store, 2);
    for (const [thread, lot] of expected) {
      expect(after.get(thread)).toBe(lot);
    }
  });

  it('crosses into a new area after 16 notes without moving prior buildings', async () => {
    const priors = Array.from({ length: 16 }, (_, index) =>
      startNote(`note-${String(index)}`, `thread-${String(index).padStart(2, '0')}`, '2026-12-01T09:00:00+07:00'),
    );
    const store = storeFor(priors);
    const expected = storedAssignments(store);

    const saved = await saveNote(
      { body: 'The seventeenth thought.' },
      { id: 'note-new', thread: 'thread-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    expect(saved.lot).toBeDefined();
    if (saved.lot === undefined) {
      return;
    }
    expect([Math.floor(saved.lot[0] / 4), Math.floor(saved.lot[1] / 4)]).toEqual([1, 0]);
    expect(store.replaceCalls).toBe(16);
    const after = storedAssignments(store, 16);
    for (const [thread, lot] of expected) {
      expect(after.get(thread)).toBe(lot);
    }
  });

  it('aborts when the insert is rejected and rolls back the queued backfill', async () => {
    const store = storeFor([startNote('note-prior', 'thread-prior', '2026-12-01T09:00:00+07:00')]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    store.rejectInsert = true;

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toThrow('Insert rejected');

    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);
    expect(store.replaceCalls).toBe(0);
    expect(storedEntry(store, 0).lot).toBeUndefined();
  });

  it('aborts when the new thread cannot resolve to the chosen lot', async () => {
    const prior = startNote('note-prior', 'thread-shared', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const store = storeFor([prior]);
    const before = store.records.map(([key, value]) => [key, value] as const);

    await expect(
      saveNote(
        { body: 'A new thought.' },
        { id: 'note-new', thread: 'thread-shared', created: '2026-12-03T09:00:00+07:00' },
        store,
      ),
    ).rejects.toThrow('Save aborted');

    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);
  });

  it('rejects a repeated Save identity with a typed error and writes nothing', async () => {
    const duplicate = startNote('note-new', 'note-new', '2026-12-03T09:00:00+07:00', { lot: [1, 1] });
    const missing = startNote('note-prior', 'thread-prior', '2026-12-01T09:00:00+07:00');
    const store = storeFor([duplicate, missing]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    const resolvedBefore = storedAssignments(store);
    const replaceBefore = store.replaceCalls;
    const requestsBefore = store.insertRequests;

    const pending = saveNote(
      { body: 'A repeated thought.' },
      { id: 'note-new', thread: 'note-new', created: '2026-12-03T09:00:00+07:00' },
      store,
    );

    await expect(pending).rejects.toBeInstanceOf(DuplicateNoteError);
    await expect(pending).rejects.toMatchObject({ name: 'DuplicateNoteError', id: 'note-new' });

    expect(store.records).toEqual(before);
    expect(store.replaceCalls).toBe(replaceBefore);
    expect(store.addCalls).toBe(0);
    // The typed rejection happens before planning, so nothing is queued or written.
    expect(store.insertRequests).toBe(requestsBefore);
    expect(storedAssignments(store)).toEqual(resolvedBefore);
    // The unrelated missing-lot prior was not backfilled and the duplicate keeps its lot.
    expect(storedEntry(store, 1).lot).toBeUndefined();
    expect(storedEntry(store, 0).lot).toEqual([1, 1]);
  });
});

describe('saveContinuation', () => {
  const start = startNote('note-start', 'thread-a', '2026-12-01T09:00:00+07:00');

  function continuationIdentity(id: string, thread = 'thread-a', created = '2026-12-03T09:00:00+07:00'): NoteIdentity {
    return { id, thread, created };
  }

  const continuationEntrySetArb = entrySetArb({
    minThreads: 2,
    maxThreads: 4,
    minEntries: 2,
    maxEntries: 7,
    event: fc.constantFrom('start' as const, 'continue' as const),
    created: fc.oneof({ weight: 3, arbitrary: tiedCreatedArb }, { weight: 1, arbitrary: createdArb }),
  }).filter(({ entries }) => entries.some((entry) => entry.event === 'start'));

  const continuationScenarioArb = continuationEntrySetArb.chain(({ entries }) => {
    const parent = entries.find((entry) => entry.event === 'start');
    if (parent === undefined) {
      throw new Error('The continuation generator requires a start entry.');
    }
    const existingIds = new Set(entries.map((entry) => entry.id));
    return fc
      .record({
        body: validBodyArb,
        id: idArb.filter((value) => !existingIds.has(value)),
        created: fc.oneof(tiedCreatedArb, createdArb),
      })
      .map(({ body, id, created }) => ({
        entries,
        body,
        identity: { id, thread: parent.thread, created } satisfies NoteIdentity,
      }));
  });

  // Feature: thread-continuation, Property 1: Continuation only appends to its existing thread
  it('adds one continuation and leaves every prior stored key and raw value unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(continuationScenarioArb, async ({ entries, body, identity }) => {
        const store = storeFor(entries);
        const before = store.records.map(([key, value]) => [key, value] as const);
        const prior: Entry[] = [];
        for (const [key, value] of before) {
          if (typeof key !== 'string' || typeof value !== 'string') {
            continue;
          }
          const parsed = parseEntry(value);
          if (
            parsed.ok &&
            parsed.entry.id === key &&
            parsed.entry.event === 'continue' &&
            parsed.entry.thread === identity.thread
          ) {
            prior.push(parsed.entry);
          }
        }

        const saved = await saveContinuation(body, identity, store);

        // Exactly one append, with no replacement or backfill.
        expect(store.addCalls).toBe(1);
        expect(store.replaceCalls).toBe(0);
        expect(store.records).toHaveLength(before.length + 1);
        expect(store.records.slice(0, before.length)).toEqual(before);

        const added = store.records[before.length];
        expect(added?.[0]).toBe(identity.id);
        const raw = added?.[1];
        if (typeof raw !== 'string') {
          throw new Error('Expected the continuation to be stored as raw Markdown text');
        }
        const parsed = parseEntry(raw);
        if (!parsed.ok) {
          throw new Error(
            `Expected parseable continuation Markdown, got ${parsed.error.code}: ${parsed.error.message}`,
          );
        }
        expect(parsed.entry).toEqual(saved);
        expect(saved).toMatchObject({
          id: identity.id,
          thread: identity.thread,
          event: 'continue',
          created: identity.created,
        });
        expect(saved.body).toBe(normalizeBody(body));
        // A continuation carries no start-only or extra front matter fields.
        expect(saved.title).toBeUndefined();
        expect(saved.district).toBeUndefined();
        expect(saved.kind).toBeUndefined();
        expect(saved.lot).toBeUndefined();

        // The same history is readable after the commit, oldest first with ID ties.
        const committed = store.records.map(([key, value]) => [key, value] as const);
        const history = await listContinuations(identity.thread, store);
        expect(history).toEqual([...prior, saved].sort(compareContinuationOrder));
        expect(history.every((entry) => entry.event === 'continue' && entry.thread === identity.thread)).toBe(true);
        expect(store.records).toEqual(committed);
        expect(store.addCalls).toBe(1);
        expect(store.replaceCalls).toBe(0);
      }),
      { numRuns: 150 },
    );
  }, 30_000);

  it('rejects blank and whitespace-only bodies before touching the store', async () => {
    for (const body of ['', ' ', '\t', '\n', '\r\n', '\u00a0', ' \t\n\r ']) {
      const store = storeFor([start]);
      const before = store.records.map(([key, value]) => [key, value] as const);

      const pending = saveContinuation(body, continuationIdentity('note-follow-up'), store);

      await expect(pending).rejects.toBeInstanceOf(InvalidDraftError);
      await expect(pending).rejects.toMatchObject({ name: 'InvalidDraftError', reason: 'empty-body' });
      expect(store.transactCalls).toBe(0);
      expect(store.insertRequests).toBe(0);
      expect(store.records).toEqual(before);
    }
  });

  it('rejects a thread with no valid stored start and writes nothing', async () => {
    const continuationOnly = startNote('note-continue-only', 'thread-a', '2026-12-02T09:00:00+07:00', {
      event: 'continue',
    });
    const otherThreadStart = startNote('note-other', 'thread-b', '2026-12-01T09:00:00+07:00');
    const wrongKeyStart = startNote('note-wrong-key', 'thread-a', '2026-12-01T09:00:00+07:00');
    const stores = [
      new MemoryStore(),
      new MemoryStore([[otherThreadStart.id, serializeEntry(otherThreadStart)]]),
      new MemoryStore([[continuationOnly.id, serializeEntry(continuationOnly)]]),
      new MemoryStore([[start.id, 'This is not note Markdown.']]),
      // The parsed ID does not match the storage key, so the record is not a valid start.
      new MemoryStore([['different-key', serializeEntry(wrongKeyStart)]]),
    ];

    for (const store of stores) {
      const before = store.records.map(([key, value]) => [key, value] as const);
      const pending = saveContinuation('A follow-up.', continuationIdentity('note-follow-up'), store);

      await expect(pending).rejects.toBeInstanceOf(MissingStartError);
      await expect(pending).rejects.toMatchObject({ name: 'MissingStartError', thread: 'thread-a' });
      expect(store.insertRequests).toBe(0);
      expect(store.addCalls).toBe(0);
      expect(store.records).toEqual(before);
    }
  });

  it('rejects a reused Entry ID and writes nothing, even when the occupied record is unreadable', async () => {
    const existing = startNote('note-taken', 'thread-a', '2026-12-02T09:00:00+07:00', { event: 'continue' });
    const stores = [
      new MemoryStore([
        [start.id, serializeEntry(start)],
        [existing.id, serializeEntry(existing)],
      ]),
      new MemoryStore([
        [start.id, serializeEntry(start)],
        ['note-taken', 'This is not note Markdown.'],
      ]),
    ];

    for (const store of stores) {
      const before = store.records.map(([key, value]) => [key, value] as const);
      const pending = saveContinuation('A follow-up.', continuationIdentity('note-taken'), store);

      await expect(pending).rejects.toBeInstanceOf(DuplicateNoteError);
      await expect(pending).rejects.toMatchObject({ name: 'DuplicateNoteError', id: 'note-taken' });
      expect(store.insertRequests).toBe(0);
      expect(store.addCalls).toBe(0);
      expect(store.records).toEqual(before);
    }
  });

  it('leaves the store untouched when the insert is rejected', async () => {
    const store = storeFor([start]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    store.rejectInsert = true;

    await expect(saveContinuation('A follow-up.', continuationIdentity('note-follow-up'), store)).rejects.toThrow(
      'Insert rejected',
    );

    expect(store.addCalls).toBe(0);
    expect(store.records).toEqual(before);
  });

  it('resolves only after the transaction commits', async () => {
    const store = storeFor([start]);
    const before = store.records.map(([key, value]) => [key, value] as const);
    store.holdCommit = true;

    let settled = false;
    const pending = saveContinuation('A follow-up.', continuationIdentity('note-follow-up'), store).then((entry) => {
      settled = true;
      return entry;
    });

    for (let remaining = 5; remaining > 0; remaining -= 1) {
      await Promise.resolve();
    }
    expect(settled).toBe(false);
    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);

    store.releaseCommit();
    const saved = await pending;
    expect(settled).toBe(true);
    expect(saved.event).toBe('continue');
    expect(store.addCalls).toBe(1);
    expect(store.records).toHaveLength(before.length + 1);
    expect(store.records[before.length]?.[0]).toBe('note-follow-up');
  });

  it('does not backfill a lot or rewrite any prior record', async () => {
    const prior = startNote('note-prior', 'thread-a', '2026-12-01T09:00:00+07:00');
    const priorRaw = serializeEntry(prior);
    expect(priorRaw).not.toContain('lot:');
    const store = new MemoryStore([[prior.id, priorRaw]]);

    const saved = await saveContinuation('A follow-up.', continuationIdentity('note-follow-up'), store);

    expect(store.replaceCalls).toBe(0);
    expect(store.records[0]).toEqual([prior.id, priorRaw]);
    expect(saved.lot).toBeUndefined();
    expect(String(store.records[1]?.[1])).not.toContain('lot:');

    const reloaded = new MemoryStore(store.records.map(([key, value]) => [key, value] as const));
    await expect(listContinuations('thread-a', reloaded)).resolves.toEqual([saved]);
  });
});

describe('listContinuations', () => {
  const startEntry = startNote('note-start', 'thread-a', '2026-12-01T08:00:00+07:00');
  const first: Entry = {
    id: 'a-cont',
    thread: 'thread-a',
    event: 'continue',
    created: '2026-12-01T09:00:00+07:00',
    body: 'First follow-up.',
  };
  const second: Entry = {
    id: 'b-cont',
    thread: 'thread-a',
    event: 'continue',
    created: '2026-12-02T09:00:00+07:00',
    body: 'Second follow-up.',
  };
  const tiedA: Entry = {
    id: 'a-tie',
    thread: 'thread-a',
    event: 'continue',
    created: '2026-12-03T09:00:00+07:00',
    body: 'Tied instant, smaller ID.',
  };
  const tiedZ: Entry = {
    id: 'z-tie',
    thread: 'thread-a',
    event: 'continue',
    created: '2026-12-03T02:00:00Z',
    body: 'Tied instant, larger ID.',
  };
  const otherThread: Entry = {
    id: 'other-cont',
    thread: 'thread-b',
    event: 'continue',
    created: '2026-12-01T10:00:00+07:00',
    body: 'Another thread.',
  };
  const explained: Entry = {
    id: 'note-explained',
    thread: 'thread-a',
    event: 'explained',
    created: '2026-12-02T10:00:00+07:00',
    body: 'Not a continuation.',
  };

  it('returns only valid continuations for the thread, oldest first with ID ties', async () => {
    const wrongKey: Entry = {
      id: 'note-wrong-key',
      thread: 'thread-a',
      event: 'continue',
      created: '2026-12-01T11:00:00+07:00',
      body: 'Stored under another key.',
    };
    // Deliberately shuffled storage order, plus unreadable records.
    const store = new MemoryStore([
      [tiedZ.id, serializeEntry(tiedZ)],
      [startEntry.id, serializeEntry(startEntry)],
      ['not-a-note', 'This is not note Markdown.'],
      [second.id, serializeEntry(second)],
      [otherThread.id, serializeEntry(otherThread)],
      [tiedA.id, serializeEntry(tiedA)],
      ['different-key', serializeEntry(wrongKey)],
      ['non-string-value', 42],
      [explained.id, serializeEntry(explained)],
      [first.id, serializeEntry(first)],
    ]);
    const before = store.records.map(([key, value]) => [key, value] as const);

    const result = await listContinuations('thread-a', store);

    expect(result.map((entry) => entry.id)).toEqual(['a-cont', 'b-cont', 'a-tie', 'z-tie']);
    expect(result.every((entry) => entry.event === 'continue' && entry.thread === 'thread-a')).toBe(true);
    expect(result[0]?.body).toBe('First follow-up.');
    expect(store.records).toEqual(before);
    expect(store.addCalls).toBe(0);
    expect(store.replaceCalls).toBe(0);
  });

  it('returns an empty history for an unknown thread and never writes', async () => {
    const store = storeFor([startEntry, first]);

    await expect(listContinuations('thread-missing', store)).resolves.toEqual([]);
    await expect(listContinuations('', store)).resolves.toEqual([]);
    expect(store.addCalls).toBe(0);
    expect(store.replaceCalls).toBe(0);
  });
});
