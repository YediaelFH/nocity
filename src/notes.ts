import { createdTime, parseEntry, serializeEntry } from './core';
import type { Entry } from './core';

/** The district every captured thought starts in. */
export const LOOSE_THOUGHTS_DISTRICT = 'Loose thoughts';

/**
 * Raw storage boundary used by note operations.
 *
 * Implementations return stored key/value pairs without assuming that a record
 * is valid; note operations narrow and interpret them. `add` resolves only after
 * the write commits. The contract is structural, so tests can use an in-memory
 * store and the IndexedDB adapter conforms without importing this module.
 */
export interface RawMarkdownStore {
  /** Adds one Markdown string under `id`. Rejects instead of overwriting an occupied key. */
  add(id: string, markdown: string): Promise<void>;
  /** Returns every stored pair as `[key, raw value]`, without validating either. */
  listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>>;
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
 * Saves one thought as a single `start` Entry and returns the parsed, committed
 * Entry. Rejects invalid drafts before touching the store. The write resolves
 * only after the store commits; the body is stored as submitted, subject only to
 * the city model's normalization.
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

  const markdown = serializeEntry(entry);
  const parsed = parseEntry(markdown);
  if (!parsed.ok || parsed.entry.id !== entry.id || parsed.entry.event !== 'start') {
    const detail = parsed.ok ? 'it did not round-trip as a start Entry' : parsed.error.message;
    throw new Error(`Generated note Markdown is invalid: ${detail}`);
  }

  await store.add(entry.id, markdown);
  return parsed.entry;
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
    const parsed = typeof value === 'string' ? parseEntry(value) : undefined;
    if (typeof key !== 'string' || parsed === undefined || !parsed.ok || parsed.entry.id !== key) {
      unreadable += 1;
      continue;
    }
    if (parsed.entry.event === 'start') {
      entries.push(parsed.entry);
    }
  }

  entries.sort(compareNewestFirst);
  return { entries, unreadable };
}
