import { parse as parseYaml } from 'yaml';
import { normalizeBody } from './entry';
import type { Entry, EventKind, Kind, Lot } from './entry';

export type ParseErrorCode =
  | 'missing-front-matter'
  | 'missing-fields'
  | 'invalid-event'
  | 'invalid-created'
  | 'invalid-lot';

export interface ParseError {
  code: ParseErrorCode;
  /** Human-readable; names the offending value or fields. */
  message: string;
  /** Populated for 'missing-fields'. */
  fields?: string[];
}

export type ParseResult =
  | { ok: true; entry: Entry }
  | { ok: false; error: ParseError };

const EVENTS: readonly EventKind[] = ['start', 'continue', 'explained', 'reopen'];
const KINDS: readonly Kind[] = ['question', 'opinion', 'idea'];

/** Opening delimiter: `---` on the first line (an optional BOM is allowed), LF or CRLF. */
const OPENING = /^\uFEFF?---[ \t]*\r?\n/;
/** Closing delimiter: the first later line that is exactly `---`. */
const CLOSING = /^---[ \t]*(?:\r?\n|$)/m;
/** ISO 8601 date-time with an explicit offset (`Z` or `±HH:MM`). */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const INTEGER = /^[+-]?\d+$/;

function fail(code: ParseErrorCode, message: string, fields?: string[]): ParseResult {
  return { ok: false, error: fields ? { code, message, fields } : { code, message } };
}

/** Renders a front matter value for an error message, quoting strings. */
function describe(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (typeof item === 'string' ? item : describe(item))).join(', ')}]`;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** A required text field counts as present only when it is a non-empty string. */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function readLot(value: unknown): Lot | undefined {
  if (!Array.isArray(value) || value.length !== 2) {
    return undefined;
  }
  const [x, y] = value as unknown[];
  if (typeof x !== 'string' || typeof y !== 'string' || !INTEGER.test(x) || !INTEGER.test(y)) {
    return undefined;
  }
  const lot: Lot = [Number(x), Number(y)];
  return Number.isSafeInteger(lot[0]) && Number.isSafeInteger(lot[1]) ? lot : undefined;
}

/**
 * Parses one Markdown note (YAML front matter plus body) into an Entry.
 * Never throws: every malformed input returns a ParseError.
 *
 * The front matter is read with the YAML failsafe schema, so every scalar comes
 * back as the exact string written (`007`, `yes`, and timestamps stay strings).
 */
export function parseEntry(text: string): ParseResult {
  const opening = OPENING.exec(text);
  if (!opening) {
    return fail('missing-front-matter', 'Front matter is missing: the note must start with a "---" line.');
  }
  const afterOpening = text.slice(opening[0].length);
  const closing = CLOSING.exec(afterOpening);
  if (!closing) {
    return fail('missing-front-matter', 'Front matter is missing: no closing "---" line was found.');
  }
  const block = afterOpening.slice(0, closing.index);
  const rest = afterOpening.slice(closing.index + closing[0].length);

  let data: unknown;
  try {
    data = parseYaml(block, { schema: 'failsafe' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail('missing-front-matter', `Front matter is missing or not valid YAML: ${reason}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return fail('missing-front-matter', 'Front matter is missing: the block between "---" lines is not a set of fields.');
  }
  const fm = data as Record<string, unknown>;

  const required = ['id', 'thread', 'event', 'created'];
  if (fm.event === 'start') {
    required.push('title', 'district');
  }
  const missing = required.filter((field) => !isText(fm[field]));
  if (missing.length > 0) {
    return fail('missing-fields', `Front matter is missing required fields: ${missing.join(', ')}.`, missing);
  }

  const event = fm.event as string;
  if (!(EVENTS as readonly string[]).includes(event)) {
    return fail(
      'invalid-event',
      `Invalid event value ${describe(event)}: expected one of ${EVENTS.join(', ')}.`,
    );
  }

  const created = fm.created as string;
  if (!ISO_WITH_OFFSET.test(created) || Number.isNaN(Date.parse(created))) {
    return fail(
      'invalid-created',
      `Invalid created value ${describe(created)}: expected an ISO 8601 date-time with an offset such as 2026-11-30T19:42:00+07:00.`,
    );
  }

  const entry: Entry = {
    id: fm.id as string,
    thread: fm.thread as string,
    event: event as EventKind,
    created,
    body: normalizeBody(rest.replace(/^[ \t]*\r?\n/, '')),
  };

  if (isText(fm.title)) {
    entry.title = fm.title;
  }
  if (isText(fm.district)) {
    entry.district = fm.district;
  }

  if (entry.event === 'start') {
    // An unknown kind is ignored rather than rejected: kind is optional and only
    // steers the guided prompt, so a typo should not make the note unreadable.
    if (typeof fm.kind === 'string' && (KINDS as readonly string[]).includes(fm.kind)) {
      entry.kind = fm.kind as Kind;
    }
    // An empty `lot:` line counts as no lot.
    if (fm.lot !== undefined && fm.lot !== '') {
      const lot = readLot(fm.lot);
      if (!lot) {
        return fail('invalid-lot', `Invalid lot value ${describe(fm.lot)}: expected two integers [x, y].`);
      }
      entry.lot = lot;
    }
  }

  return { ok: true, entry };
}
