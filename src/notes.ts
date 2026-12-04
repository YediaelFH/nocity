import { createdTime, entriesEqual, parseEntry, planLotBackfill, planSavePlacement, serializeEntry } from './core';
import type { Entry, LotAssignment, LotConflict } from './core';

/** The district every captured thought starts in. */
export const LOOSE_THOUGHTS_DISTRICT = 'Loose thoughts';

/**
 * Plan-scoped view of one store transaction.
 *
 * `records` is the snapshot read when the transaction opened. `add` and
 * `replace` queue requests on that same transaction; a plan must stay
 * synchronous so read, plan, and write remain atomic.
 */
export interface RawMarkdownTransaction {
  /** Every stored pair as read in this transaction, without validation. */
  readonly records: ReadonlyArray<readonly [unknown, unknown]>;
  /** Queues an insert; an occupied key rejects the transaction instead of overwriting. */
  add(id: string, markdown: string): void;
  /**
   * Queues a compare-and-set replacement. A missing key or a current raw value
   * different from `expectedRaw` rejects the transaction; a missing key is never
   * created.
   */
  replace(id: string, expectedRaw: string, newRaw: string): void;
}

/**
 * Raw storage boundary used by note operations.
 *
 * Implementations return stored key/value pairs without assuming that a record
 * is valid; note operations narrow and interpret them. `add` and `transact`
 * resolve only after the write commits. The contract is structural, so tests can
 * use an in-memory store and the IndexedDB adapter conforms without importing
 * this module.
 */
export interface RawMarkdownStore {
  /** Adds one Markdown string under `id`. Rejects instead of overwriting an occupied key. */
  add(id: string, markdown: string): Promise<void>;
  /** Returns every stored pair as `[key, raw value]`, without validating either. */
  listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>>;
  /**
   * Runs one read-plan-write cycle inside a single transaction and resolves
   * with the plan's return value only after it commits. If the plan throws or a
   * queued request fails, nothing it queued becomes visible.
   */
  transact<T>(plan: (transaction: RawMarkdownTransaction) => T): Promise<T>;
}

/** What the user wrote in the capture form. */
export interface NoteDraft {
  /** The body exactly as typed. Never trimmed or truncated to build the title. */
  body: string;
  /** Optional; blank means the title is derived from the body's first non-blank line. */
  title?: string;
  /** Text the form inserted as a starter, if any; an unchanged starter is not a thought. */
  starter?: string;
}

/** Caller-supplied identity and creation time for one capture. */
export interface NoteIdentity {
  /** New entry identifier, also used as the storage key. */
  id: string;
  /** New thread identifier; the same value as `id` is allowed. */
  thread: string;
  /** ISO 8601 date-time with an explicit offset, for example `2026-12-03T09:15:00+07:00`. */
  created: string;
}

/** Outcome of reading stored notes: valid start Entries plus an unreadable-record count. */
export interface NoteReadResult {
  /** Valid Start_Entries, newest first by creation instant, ties by ascending id. */
  entries: Entry[];
  /** Records that could not be read; they were left untouched and are not listed. */
  unreadable: number;
}

/** Why a draft holds no thought. */
export type InvalidDraftReason = 'empty-body' | 'starter-only';

/** Thrown before any write when a draft holds no thought. */
export class InvalidDraftError extends Error {
  readonly reason: InvalidDraftReason;

  constructor(reason: InvalidDraftReason) {
    super(reason === 'empty-body' ? 'Add a thought before saving.' : 'Replace or extend the starter before saving.');
    this.name = 'InvalidDraftError';
    this.reason = reason;
  }
}

/** Outcome of one backfill attempt. */
export type LotBackfillStatus = 'clean' | 'completed-with-conflicts';

/** A committed lot backfill, with the resolver-backed snapshot it produced. */
export interface LotBackfillResult {
  /** `clean` only when no explicit claim conflicts; never hides a conflict. */
  status: LotBackfillStatus;
  /** Raw records replaced in this run; zero on a write-free rerun. */
  replacements: number;
  /** Resolver-backed assignments from the committed snapshot, in Placement_Order. */
  assignments: LotAssignment[];
  /** Valid entries from the committed snapshot, with backfilled lots applied. */
  entries: Entry[];
  /** Valid start entries from the committed snapshot, with backfilled lots applied. */
  starts: Entry[];
  /** Explicit claims reported for review; never rewritten. */
  conflicts: LotConflict[];
  /** Records that could not be read and were left untouched. */
  unreadable: number;
}

/** Thrown when a backfill cannot be completed safely; the transaction aborts. */
export class LotBackfillError extends Error {
  /** Start entry IDs that could not be patched or still lack a lot. */
  readonly entryIds: string[];

  constructor(message: string, entryIds: string[] = []) {
    super(message);
    this.name = 'LotBackfillError';
    this.entryIds = entryIds;
  }
}

/**
 * Thrown when a Save reuses an Entry ID that is already stored; nothing is written.
 *
 * The duplicate is detected synchronously inside the transaction, whose snapshot
 * is stable, so there is no success path to return. The store's insert-only
 * `add` remains a defense against any writer outside this transaction.
 */
export class DuplicateNoteError extends Error {
  /** The Entry ID that is already stored. */
  readonly id: string;

  constructor(id: string) {
    super(`A note with id "${id}" already exists.`);
    this.name = 'DuplicateNoteError';
    this.id = id;
  }
}

/**
 * Thrown when a continuation names a thread with no valid stored Start_Entry.
 *
 * The check runs inside the same transaction that would queue the insert, so a
 * missing parent can never race a successful append. Nothing is written.
 */
export class MissingStartError extends Error {
  /** The thread that has no valid stored start. */
  readonly thread: string;

  constructor(thread: string) {
    super(`Cannot continue thread "${thread}": no valid start note is stored.`);
    this.name = 'MissingStartError';
    this.thread = thread;
  }
}

/** Code-unit string comparison. Never uses localeCompare, so results do not depend on locale. */
function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

/**
 * Reads one stored pair into a valid Entry, or returns `undefined`.
 *
 * A valid record needs a string key, a string raw value that parses, and a
 * parsed Entry whose ID equals the storage key. Every other pair is unreadable
 * and left untouched. This is the single record rule shared by note reads.
 */
function readStoredEntry(key: unknown, value: unknown): Entry | undefined {
  if (typeof key !== 'string' || typeof value !== 'string') {
    return undefined;
  }
  const parsed = parseEntry(value);
  if (!parsed.ok || parsed.entry.id !== key) {
    return undefined;
  }
  return parsed.entry;
}

/** The trimmed first non-blank line across LF, CRLF, or CR line endings. */
function firstNonBlankLine(body: string): string | undefined {
  for (const line of body.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed !== '') {
      return trimmed;
    }
  }
  return undefined;
}

function invalidReason(draft: NoteDraft): InvalidDraftReason | undefined {
  const body = draft.body.trim();
  if (body === '') {
    return 'empty-body';
  }
  const starter = draft.starter?.trim() ?? '';
  if (starter !== '' && body === starter) {
    return 'starter-only';
  }
  return undefined;
}

/** A non-blank supplied title wins; otherwise use the body's first non-blank line. */
function resolveTitle(draft: NoteDraft): string {
  const supplied = draft.title?.trim() ?? '';
  if (supplied !== '') {
    return supplied;
  }
  return firstNonBlankLine(draft.body) ?? '';
}

/**
 * Backfills every valid start entry that lacks a lot, using one committed
 * snapshot and the unchanged resolver.
 *
 * The plan is synchronous inside `store.transact`, so the read, plan, and
 * replacements share one transaction. Only missing-lot starts are patched, and
 * only their raw `lot` line or empty value span changes. The plan re-resolves
 * the patched snapshot and aborts when an assignment would move or a start would
 * still lack a lot. A rerun with no missing lots queues zero replacements and
 * still reports any explicit-claim conflicts.
 *
 * Explicit claims are never rewritten, and the returned entries and assignments
 * come from the resolver-backed snapshot rather than the raw conflicting claims.
 */
export async function backfillLots(store: RawMarkdownStore): Promise<LotBackfillResult> {
  return store.transact((transaction) => {
    const plan = planLotBackfill(transaction.records);

    if (plan.failures.length > 0) {
      const entryIds = plan.failures.map((failure) => failure.entryId).filter((id) => id !== '');
      const detail = plan.failures.map((failure) => failure.message).join(' ');
      throw new LotBackfillError(`Lot backfill could not complete: ${detail}`, entryIds);
    }
    if (plan.missingLotEntryIds.length > 0) {
      throw new LotBackfillError(
        `Lot backfill left ${plan.missingLotEntryIds.length} start entry or entries without a lot.`,
        plan.missingLotEntryIds,
      );
    }

    for (const patch of plan.patches) {
      transaction.replace(patch.entryId, patch.expectedRaw, patch.newRaw);
    }

    return {
      status: plan.conflicts.length === 0 ? 'clean' : 'completed-with-conflicts',
      replacements: plan.patches.length,
      assignments: plan.assignments,
      entries: plan.entries,
      starts: plan.starts,
      conflicts: plan.conflicts,
      unreadable: plan.unreadable,
    } satisfies LotBackfillResult;
  });
}

/**
 * Saves one thought as a single `start` Entry and returns the parsed, committed
 * Entry. Rejects invalid drafts before touching the store.
 *
 * One `store.transact` cycle backfills every prior missing lot, allocates a free
 * lot for the new start, and verifies that no prior assignment moves and that the
 * new thread resolves to the chosen lot. Only then does it queue the
 * replacements and the insert. The returned Entry is the committed one: a
 * rejected or aborted transaction leaves no note and no partial backfill, and
 * nothing is published before commit.
 */
export async function saveNote(draft: NoteDraft, identity: NoteIdentity, store: RawMarkdownStore): Promise<Entry> {
  const reason = invalidReason(draft);
  if (reason !== undefined) {
    throw new InvalidDraftError(reason);
  }

  const entry: Entry = {
    id: identity.id,
    thread: identity.thread,
    event: 'start',
    created: identity.created,
    title: resolveTitle(draft),
    district: LOOSE_THOUGHTS_DISTRICT,
    body: draft.body,
  };

  return store.transact((transaction) => {
    // The transaction snapshot is stable, so a repeated identity is known
    // synchronously. Reject it here instead of pretending the Save succeeded or
    // returning the existing entry; the insert-only store boundary remains a
    // second guard against writers outside this transaction.
    if (transaction.records.some(([key]) => key === entry.id)) {
      throw new DuplicateNoteError(entry.id);
    }

    const placement = planSavePlacement(transaction.records, entry);
    if (placement.failures.length > 0 || !placement.verified || placement.entry === undefined) {
      const backfillFailure = placement.failures.find((failure) => failure.reason === 'backfill-failed');
      if (backfillFailure !== undefined) {
        throw new LotBackfillError(backfillFailure.message, backfillFailure.entryIds);
      }
      const detail =
        placement.failures.map((failure) => failure.message).join(' ') || 'Save placement could not be verified.';
      throw new Error(`Save aborted: ${detail}`);
    }

    const markdown = serializeEntry(placement.entry);
    const parsed = parseEntry(markdown);
    if (!parsed.ok || !entriesEqual(parsed.entry, placement.entry)) {
      const detail = parsed.ok ? 'it did not round-trip the planned entry' : parsed.error.message;
      throw new Error(`Generated note Markdown is invalid: ${detail}`);
    }

    for (const patch of placement.patches) {
      transaction.replace(patch.entryId, patch.expectedRaw, patch.newRaw);
    }
    transaction.add(entry.id, markdown);

    return parsed.entry;
  });
}

/**
 * Appends one nonblank `continue` Entry to an existing stored thread and returns
 * the parsed, committed Entry. It never rewrites a prior record.
 *
 * A blank body is rejected before the store is touched, using the same
 * `InvalidDraftError` as capture. Inside one `store.transact` cycle the plan
 * rejects a reused Entry ID, verifies that `identity.thread` has a valid stored
 * Start_Entry, then queues exactly one insert. There is no lot planning and no
 * backfill, so a continuation never mutates or fills a prior note. A missing
 * parent, a duplicate key, or a rejected store request leaves the store as it
 * was.
 */
export async function saveContinuation(body: string, identity: NoteIdentity, store: RawMarkdownStore): Promise<Entry> {
  if (body.trim() === '') {
    throw new InvalidDraftError('empty-body');
  }

  const entry: Entry = {
    id: identity.id,
    thread: identity.thread,
    event: 'continue',
    created: identity.created,
    body,
  };

  return store.transact((transaction) => {
    if (transaction.records.some(([key]) => key === entry.id)) {
      throw new DuplicateNoteError(entry.id);
    }

    const hasStart = transaction.records.some(([key, value]) => {
      const stored = readStoredEntry(key, value);
      return stored !== undefined && stored.event === 'start' && stored.thread === identity.thread;
    });
    if (!hasStart) {
      throw new MissingStartError(identity.thread);
    }

    const markdown = serializeEntry(entry);
    const parsed = parseEntry(markdown);
    if (!parsed.ok || !entriesEqual(parsed.entry, entry)) {
      const detail = parsed.ok ? 'it did not round-trip the planned entry' : parsed.error.message;
      throw new Error(`Generated continuation Markdown is invalid: ${detail}`);
    }

    transaction.add(entry.id, markdown);

    return parsed.entry;
  });
}

/** Newest first by creation instant, breaking equal instants by ascending Entry ID. */
function compareNewestFirst(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA > timeB ? -1 : 1;
  }
  return compareStrings(a.id, b.id);
}

/** Oldest first by creation instant, breaking equal instants by ascending Entry ID. */
function compareOldestFirst(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA < timeB ? -1 : 1;
  }
  return compareStrings(a.id, b.id);
}

/**
 * Reads every stored record and returns the valid Start_Entries newest first,
 * plus a count of records that could not be read. A non-string value, a parse
 * failure, or a key/Entry ID mismatch counts as unreadable; valid non-start
 * Entries are left in the store and not listed. Reading never writes, removes,
 * or repairs a record. A store-wide read failure rejects and is not reported as
 * an empty collection.
 */
export async function listNotes(store: RawMarkdownStore): Promise<NoteReadResult> {
  const raw = await store.listRaw();
  const entries: Entry[] = [];
  let unreadable = 0;

  for (const [key, value] of raw) {
    const entry = readStoredEntry(key, value);
    if (entry === undefined) {
      unreadable += 1;
      continue;
    }
    if (entry.event === 'start') {
      entries.push(entry);
    }
  }

  entries.sort(compareNewestFirst);
  return { entries, unreadable };
}

/**
 * Reads every stored record and returns the valid Continuations for one thread,
 * oldest first by creation instant and then ascending Entry ID.
 *
 * The same record rules as `listNotes` apply: a non-string key or value, a parse
 * failure, or a key/Entry ID mismatch is not listed and is left untouched.
 * Entries of other threads, starts, and other events are ignored. Reading never
 * writes, removes, or repairs a record, and a store-wide read failure rejects
 * rather than returning an empty history.
 */
export async function listContinuations(threadId: string, store: RawMarkdownStore): Promise<Entry[]> {
  const raw = await store.listRaw();
  const entries: Entry[] = [];

  for (const [key, value] of raw) {
    const entry = readStoredEntry(key, value);
    if (entry !== undefined && entry.event === 'continue' && entry.thread === threadId) {
      entries.push(entry);
    }
  }

  entries.sort(compareOldestFirst);
  return entries;
}
