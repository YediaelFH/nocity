/** The event an Entry records in the life of a Thread. */
export type EventKind = 'start' | 'continue' | 'explained' | 'reopen';

/** The kind of thought a Thread holds. Meaningful on start entries only. */
export type Kind = 'question' | 'opinion' | 'idea';

/** A tile coordinate `[x, y]`: +x east, +y south. */
export type Lot = readonly [number, number];

/** One Markdown note: front matter fields plus the body text. */
export interface Entry {
  id: string;
  thread: string;
  event: EventKind;
  /** Raw ISO 8601 date-time with an explicit offset, preserved verbatim. */
  created: string;
  body: string;
  /** Required on start entries; optional otherwise. */
  title?: string;
  /** Required on start entries; optional otherwise. */
  district?: string;
  /** Start entries only. */
  kind?: Kind;
  /** Start entries only. */
  lot?: Lot;
}

/** Maximum number of floors a Thread reports for rendering. */
export const FLOOR_CAP = 12;

/**
 * Created_Time in epoch milliseconds, used for ordering.
 * Deterministic: converts the fixed `created` string and never reads the clock.
 */
export function createdTime(entry: Entry): number {
  return Date.parse(entry.created);
}

/** Converts CRLF and CR line endings to LF, then removes trailing whitespace at the end of the body. */
export function normalizeBody(body: string): string {
  return body.replace(/\r\n?/g, '\n').trimEnd();
}

function lotsEqual(a: Lot | undefined, b: Lot | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Structural_Equality: every front matter field is equal (a missing field and an
 * `undefined` field count as the same) and the bodies are equal after normalization.
 */
export function entriesEqual(a: Entry, b: Entry): boolean {
  return (
    a.id === b.id &&
    a.thread === b.thread &&
    a.event === b.event &&
    a.created === b.created &&
    a.title === b.title &&
    a.district === b.district &&
    a.kind === b.kind &&
    lotsEqual(a.lot, b.lot) &&
    normalizeBody(a.body) === normalizeBody(b.body)
  );
}
