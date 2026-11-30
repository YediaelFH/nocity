/**
 * Shared fast-check arbitraries for City Model property tests.
 *
 * Test-only: this module imports fast-check, so only `*.test.ts` files may
 * import it, and `index.ts` never re-exports it. The arbitraries are small
 * building blocks so later tests can compose entry sets, shared thread pools,
 * and explicit lots from the same pieces.
 */
import fc from 'fast-check';
import { normalizeBody } from './entry';
import type { Entry, EventKind, Kind, Lot } from './entry';

export const EVENT_KINDS: readonly EventKind[] = ['start', 'continue', 'explained', 'reopen'];
export const KINDS: readonly Kind[] = ['question', 'opinion', 'idea'];

/**
 * Non-empty strings that are easy to mangle in YAML: numeric-looking values,
 * booleans and nulls under older YAML rules, `:` and `#`, quotes, flow and block
 * indicators, surrounding spaces, non-ASCII text, and an embedded line break.
 */
export const TRICKY_TEXT: readonly string[] = [
  '007',
  '42',
  '-3',
  '1e3',
  '0x1F',
  '3.14',
  '.inf',
  'yes',
  'no',
  'true',
  'null',
  '~',
  'key: value',
  'a:b',
  ':colon first',
  '# not a comment',
  'tag #hash',
  "it's",
  '"double"',
  "'single'",
  '[1, 2]',
  '{a: 1}',
  '- dash',
  '? question',
  '| pipe',
  '> fold',
  '&anchor',
  '*alias',
  '!tag',
  '@at',
  '%percent',
  '---',
  ' leading space',
  'trailing space ',
  'Café 🌃',
  '2026-11-30',
  'line\nbreak',
];

/** Printable ASCII strings, which include YAML indicator characters. */
const plainTextArb = fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 16 });

/** A non-empty single-value text field (`title`, `district`), mixing tricky and random strings. */
export const textArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...TRICKY_TEXT),
  plainTextArb,
  fc
    .tuple(fc.constantFrom(...TRICKY_TEXT), plainTextArb)
    .map(([tricky, plain]) => `${tricky} ${plain}`),
);

/** A non-empty identifier (`id`, `thread`): slug-like values plus tricky strings. */
export const idArb: fc.Arbitrary<string> = fc.oneof(
  fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,15}$/),
  fc.constantFrom(...TRICKY_TEXT),
  plainTextArb,
);

export const eventArb: fc.Arbitrary<EventKind> = fc.constantFrom(...EVENT_KINDS);
export const kindArb: fc.Arbitrary<Kind> = fc.constantFrom(...KINDS);

/** One lot coordinate: mostly small grid values, sometimes the edges of the safe-integer range. */
export const coordArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: -50, max: 50 }) },
  { weight: 1, arbitrary: fc.maxSafeInteger() },
);

export const lotArb: fc.Arbitrary<Lot> = fc.tuple(coordArb, coordArb);

const EPOCH_MIN = Date.UTC(2000, 0, 1);
const EPOCH_MAX = Date.UTC(2100, 0, 1) - 1;

/** Epoch milliseconds between 2000 and 2100, so formatted years always have four digits. */
export const epochArb: fc.Arbitrary<number> = fc.integer({ min: EPOCH_MIN, max: EPOCH_MAX });

/** A time-zone offset in minutes: whole hours and the common quarter-hour zones. */
export const offsetMinutesArb: fc.Arbitrary<number> = fc
  .tuple(fc.integer({ min: -12, max: 14 }), fc.constantFrom(0, 15, 30, 45))
  .map(([hours, minutes]) => (hours < 0 ? hours * 60 - minutes : hours * 60 + minutes))
  .filter((total) => total >= -12 * 60 && total <= 14 * 60);

export type CreatedPrecision = 'minutes' | 'seconds' | 'millis';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats an instant as an ISO 8601 date-time in the given offset, for example
 * `2026-11-30T19:42:00+07:00`. An offset of zero is written as `Z` unless
 * `zeroAsZ` is false.
 */
export function formatCreated(
  epochMs: number,
  offsetMinutes: number,
  precision: CreatedPrecision = 'seconds',
  zeroAsZ = true,
): string {
  const local = new Date(epochMs + offsetMinutes * 60_000).toISOString();
  const length = precision === 'minutes' ? 16 : precision === 'seconds' ? 19 : 23;
  const stamp = local.slice(0, length);
  if (offsetMinutes === 0 && zeroAsZ) {
    return `${stamp}Z`;
  }
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `${stamp}${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** A `created` value: random instant, random offset (`Z` or `±HH:MM`), random precision. */
export const createdArb: fc.Arbitrary<string> = fc
  .tuple(
    epochArb,
    offsetMinutesArb,
    fc.constantFrom<CreatedPrecision>('minutes', 'seconds', 'millis'),
    fc.boolean(),
  )
  .map(([epoch, offset, precision, zeroAsZ]) => formatCreated(epoch, offset, precision, zeroAsZ));

const PRECISION_MS: Record<CreatedPrecision, number> = { minutes: 60_000, seconds: 1_000, millis: 1 };

/** Largest gap `laterCreatedArb` adds after the reference instant: one week. */
const LATER_MAX_DELTA_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A `created` value whose Created_Time is strictly later than `afterMs`, written
 * in a random offset and precision. The instant is rounded up to the chosen
 * precision so truncation in `formatCreated` never moves it back to `afterMs`.
 * Offsets are whole minutes, so rounding in UTC equals rounding in local time.
 * With `afterMs` before 2100 the year keeps four digits.
 */
export function laterCreatedArb(afterMs: number): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.integer({ min: 1, max: LATER_MAX_DELTA_MS }),
      offsetMinutesArb,
      fc.constantFrom<CreatedPrecision>('minutes', 'seconds', 'millis'),
      fc.boolean(),
    )
    .map(([delta, offset, precision, zeroAsZ]) => {
      const step = PRECISION_MS[precision];
      const epoch = Math.ceil((afterMs + delta) / step) * step;
      return formatCreated(epoch, offset, precision, zeroAsZ);
    });
}

/** Body lines that exercise headings, delimiter look-alikes, and trailing whitespace. */
export const BODY_LINES: readonly string[] = [
  "I don't get why orders went up but revenue went down.",
  "## What's your best guess right now?",
  'Maybe the discount campaign.',
  '## What would change your mind?',
  '## What\'s the smallest way to test it?',
  '---',
  '--- not a delimiter',
  'id: looks-like-front-matter',
  '# A top-level heading',
  '- a list item',
  'trailing spaces   ',
  'trailing tab\t',
  '',
  '   ',
];

const lineBreakArb = fc.constantFrom('\n', '\r\n', '\r');
const bodyLineArb = fc.oneof(fc.constantFrom(...BODY_LINES), fc.string({ unit: 'grapheme-ascii', maxLength: 30 }));

/**
 * A Markdown body built from lines joined by mixed LF, CRLF, and CR line endings,
 * with optional trailing whitespace at the end. The empty body is included.
 */
export const bodyArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.array(fc.tuple(bodyLineArb, lineBreakArb), { maxLength: 8 }),
    fc.constantFrom('', '\n', '\r\n', '  ', ' \n\t\r\n', '\n\n'),
  )
  .map(([lines, tail]) => lines.map(([line, br]) => line + br).join('') + tail);

export interface EntryOverrides {
  id?: fc.Arbitrary<string>;
  thread?: fc.Arbitrary<string>;
  event?: fc.Arbitrary<EventKind>;
  created?: fc.Arbitrary<string>;
  body?: fc.Arbitrary<string>;
  title?: fc.Arbitrary<string>;
  district?: fc.Arbitrary<string>;
  lot?: fc.Arbitrary<Lot>;
}

/**
 * A valid Entry. `title` and `district` are always present on start entries and
 * optional on follow-ups; `kind` and `lot` appear only on start entries, and only
 * sometimes. Absent optional fields are omitted rather than set to `undefined`.
 * Any field arbitrary can be replaced, for example to draw `thread` from a small pool.
 */
export function entryArb(overrides: EntryOverrides = {}): fc.Arbitrary<Entry> {
  const titleArb = overrides.title ?? textArb;
  const districtArb = overrides.district ?? textArb;
  return fc
    .record({
      id: overrides.id ?? idArb,
      thread: overrides.thread ?? idArb,
      event: overrides.event ?? eventArb,
      created: overrides.created ?? createdArb,
      body: overrides.body ?? bodyArb,
      title: fc.option(titleArb, { nil: undefined }),
      district: fc.option(districtArb, { nil: undefined }),
      requiredTitle: titleArb,
      requiredDistrict: districtArb,
      kind: fc.option(kindArb, { nil: undefined }),
      lot: fc.option(overrides.lot ?? lotArb, { nil: undefined }),
    })
    .map((r) => {
      const entry: Entry = {
        id: r.id,
        thread: r.thread,
        event: r.event,
        created: r.created,
        body: r.body,
      };
      const isStart = r.event === 'start';
      const title = isStart ? r.requiredTitle : r.title;
      const district = isStart ? r.requiredDistrict : r.district;
      if (title !== undefined) {
        entry.title = title;
      }
      if (district !== undefined) {
        entry.district = district;
      }
      if (isStart && r.kind !== undefined) {
        entry.kind = r.kind;
      }
      if (isStart && r.lot !== undefined) {
        entry.lot = r.lot;
      }
      return entry;
    });
}

/** A body that is already normalized (LF only, no trailing whitespace). */
export const normalizedBodyArb: fc.Arbitrary<string> = bodyArb.map(normalizeBody);

/** Lots on a 5×5 block around the origin, so lots drawn for several threads often repeat a tile. */
export const smallLotArb: fc.Arbitrary<Lot> = fc.tuple(
  fc.integer({ min: -2, max: 2 }),
  fc.integer({ min: -2, max: 2 }),
);

/** A small fixed pool of district names, so several threads share a district and its areas. */
export const DISTRICT_POOL: readonly string[] = ['Work', 'Learning', 'Life'];

export const smallDistrictArb: fc.Arbitrary<string> = fc.constantFrom(...DISTRICT_POOL);

/** A few fixed instants, some equal and some one minute or one hour apart. */
const TIED_INSTANTS: readonly number[] = [
  Date.UTC(2026, 10, 30, 12, 0, 0),
  Date.UTC(2026, 10, 30, 12, 1, 0),
  Date.UTC(2026, 10, 30, 13, 0, 0),
];

/**
 * A `created` value drawn from a few instants, each written in one of several
 * offsets. Different strings often name the same Created_Time, which forces ties
 * in entry order and in Placement_Order.
 */
export const tiedCreatedArb: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom(...TIED_INSTANTS), fc.constantFrom(0, 420, -300, 330))
  .map(([epoch, offset]) => formatCreated(epoch, offset, 'seconds'));

/**
 * Lots on the 3×3 block around tile (1, 1), the first tile area (0, 0) fills.
 * Explicit lots drawn here collide often with each other and with auto-placed threads.
 */
export const tightLotArb: fc.Arbitrary<Lot> = fc.tuple(
  fc.integer({ min: 0, max: 2 }),
  fc.integer({ min: 0, max: 2 }),
);

export interface EntrySetOptions {
  /** Smallest thread pool size. Default 1. */
  minThreads?: number;
  /** Largest thread pool size. Default 5. */
  maxThreads?: number;
  /** Smallest number of entries. Default 0. */
  minEntries?: number;
  /** Largest number of entries. Default 20. */
  maxEntries?: number;
  /** Event arbitrary, for example one without `start` to build orphan follow-ups. */
  event?: fc.Arbitrary<EventKind>;
  /** `created` arbitrary, for example a few fixed instants to force ties. */
  created?: fc.Arbitrary<string>;
  /** Lot arbitrary for start entries, for example `smallLotArb` to force repeated tiles. */
  lot?: fc.Arbitrary<Lot>;
  /** Body arbitrary. Default `bodyArb` (raw, mixed line endings). */
  body?: fc.Arbitrary<string>;
  /** District arbitrary, for example `smallDistrictArb` so districts share areas. Default `textArb`. */
  district?: fc.Arbitrary<string>;
}

export interface EntrySet {
  /** The distinct thread ids entries were drawn from. Some may have no entries. */
  threadPool: string[];
  /** Valid entries with unique `id` values, each on a thread from `threadPool`. */
  entries: Entry[];
}

/**
 * A set of valid entries with unique ids whose `thread` values come from a small
 * pool, so several entries share a thread. Options narrow the events, times,
 * lots, or bodies for a specific property.
 */
export function entrySetArb(options: EntrySetOptions = {}): fc.Arbitrary<EntrySet> {
  const {
    minThreads = 1,
    maxThreads = 5,
    minEntries = 0,
    maxEntries = 20,
    event,
    created,
    lot,
    body,
    district,
  } = options;
  return fc
    .uniqueArray(idArb, { minLength: minThreads, maxLength: maxThreads })
    .chain((threadPool) =>
      fc
        .uniqueArray(
          entryArb({ thread: fc.constantFrom(...threadPool), event, created, lot, body, district }),
          { minLength: minEntries, maxLength: maxEntries, selector: (entry) => entry.id },
        )
        .map((entries) => ({ threadPool, entries })),
    );
}
