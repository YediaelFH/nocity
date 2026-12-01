/**
 * Benchmark_City fixture notes (render-pipeline, Task 1.4). Pure: no PlayCanvas, no DOM.
 *
 * `benchCity(count, seed)` generates the Markdown notes of a deterministic city
 * with `count` buildings. The notes are written by the core serializer, so they
 * are exactly the `city-model` note format, and the bench page runs them through
 * the real pipeline (parse, reduce, lots, descriptors, kit) like user notes.
 *
 * Layout of the generated city:
 * - Threads are split over `ceil(count / 15)` districts as evenly as possible, so
 *   no district holds more than 15 buildings and each fits one 4 × 4 District_Area
 *   with at least one empty tile left as a park. Notes carry no `lot`, so the lot
 *   resolver places them.
 * - In every district the first slots are fixed shapes so every Benchmark_View has
 *   a target: slot 0 is tall (12 floors in the first district) and explained,
 *   slot 1 is explained (beacon), slot 2 has a reopened floor, and slot 3 was
 *   explained and then reopened. Other slots get 1–8 entries with random events.
 * - All randomness comes from `mulberry32` seeded with `fnv1a32` of the seed and
 *   the thread id. Timestamps are fixed offsets from a constant date.
 */
import { FLOOR_CAP, serializeEntry } from '../../core';
import type { Entry, EventKind, Kind } from '../../core';
import { fnv1a32 } from '../../core/hash';
import { mulberry32 } from '../../core/prng';

/** The Benchmark_City sizes named by the requirements. */
export type BenchCitySize = 15 | 50 | 150;
export const BENCH_CITY_SIZES: readonly BenchCitySize[] = [15, 50, 150];

/** Most buildings in one bench district: one District_Area (16 tiles) minus a park tile. */
export const BENCH_DISTRICT_MAX = 15;

/** One generated note file. */
export interface BenchNote {
  /** File name, unique within the city, for example `bench-1a2b3c-00-03-01-start.md`. */
  path: string;
  /** Markdown note text: front matter plus body. */
  text: string;
}

const DISTRICTS = [
  'Work',
  'Learning',
  'Life',
  'Reading',
  'Health',
  'Money',
  'Craft',
  'Travel',
  'Music',
  'Garden',
] as const;

const KINDS: readonly Kind[] = ['question', 'opinion', 'idea'];

const STARTERS: Readonly<Record<Kind, readonly string[]>> = {
  question: ["I don't get why", 'I wonder why'],
  opinion: ['I disagree with the idea that', 'I think'],
  idea: ['What if', 'I noticed that'],
};

const DEEPEN: Readonly<Record<Kind, string>> = {
  question: "What's your best guess right now?",
  opinion: 'What would change your mind?',
  idea: "What's the smallest way to test it?",
};

/** Short title parts; titles stay short enough for a sign. */
const TITLE_SUBJECTS = [
  'Night buses',
  'Morning pages',
  'Team standups',
  'Rent bills',
  'Rust lifetimes',
  'Slow dinners',
  'Rainy walks',
  'Old maps',
  'Price cuts',
  'Bike repairs',
  'Small gardens',
  'Shared notes',
  'Quiet cafes',
  'Long emails',
  'Study breaks',
  'Paper books',
] as const;

const TITLE_ANGLES = [
  'run late',
  'feel calm',
  'cost more',
  'work better',
  'stay messy',
  'help focus',
  'need rules',
  'save time',
] as const;

const CONTINUE_LINES = [
  'I tried it again today and noticed a new detail.',
  'A friend pointed out a case I had not thought about.',
  'I wrote down two examples that fit and one that does not.',
  'Reading more about it made the first part clearer.',
  'I tested a small version and it partly worked.',
] as const;

const EXPLAIN_LINES = [
  'It comes down to one cause that shows up in every example I found.',
  'The pattern holds because the cheap step hides the expensive one.',
  'Each case follows the same two steps, so I can say why it happens.',
] as const;

const DOUBT_LINES = [
  'A new example broke my explanation.',
  'I could not explain it to a friend without hand-waving.',
  'The numbers from last week point the other way.',
] as const;

/** Constant start of the fixture timeline; never the current clock. */
const BASE_TIME_MS = Date.UTC(2026, 10, 1, 2, 0, 0);
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Fixed building shapes used for the first slots of each district. */
type Shape = 'tall' | 'beacon' | 'reopened' | 'explained-reopened' | 'random';

const FIXED_SHAPES: readonly Shape[] = ['tall', 'beacon', 'reopened', 'explained-reopened'];

function pick<T>(rng: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) {
    throw new Error('unreachable: pick from an empty list');
  }
  return item;
}

/** Integer in [min, max], inclusive. */
function intBetween(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** ISO 8601 date-time in UTC with a `Z` offset and whole seconds. */
function isoTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/** Splits `count` into `ceil(count / max)` near-equal district sizes, larger ones first. */
export function districtSizes(count: number, max: number = BENCH_DISTRICT_MAX): number[] {
  const districts = Math.ceil(count / max);
  const base = Math.floor(count / districts);
  const extra = count % districts;
  return Array.from({ length: districts }, (_, index) => base + (index < extra ? 1 : 0));
}

function districtName(index: number): string {
  const name = DISTRICTS[index % DISTRICTS.length] ?? 'District';
  const round = Math.floor(index / DISTRICTS.length);
  return round === 0 ? name : `${name} ${String(round + 1)}`;
}

/** The follow-up events of one thread, after its start entry. */
function followUpEvents(shape: Shape, firstDistrict: boolean, rng: () => number): EventKind[] {
  switch (shape) {
    case 'tall': {
      const entries = firstDistrict ? FLOOR_CAP : intBetween(rng, 7, FLOOR_CAP);
      return [...Array<EventKind>(entries - 2).fill('continue'), 'explained'];
    }
    case 'beacon':
      return [...Array<EventKind>(intBetween(rng, 1, 3)).fill('continue'), 'explained'];
    case 'reopened':
      return ['continue', 'explained', 'reopen', ...Array<EventKind>(intBetween(rng, 0, 2)).fill('continue')];
    case 'explained-reopened':
      return [...Array<EventKind>(intBetween(rng, 0, 2)).fill('continue'), 'explained', 'reopen'];
    case 'random': {
      const followUps = intBetween(rng, 0, 7);
      return Array.from({ length: followUps }, (): EventKind => {
        const roll = rng();
        if (roll < 0.7) return 'continue';
        return roll < 0.85 ? 'explained' : 'reopen';
      });
    }
  }
}

function startBody(kind: Kind, subject: string, angle: string, rng: () => number): string {
  const starter = pick(rng, STARTERS[kind]);
  const mark = starter === 'What if' ? '?' : '.';
  const line = `${starter} ${subject.toLowerCase()} ${angle}${mark}`;
  if (rng() < 0.5) {
    return line;
  }
  return `${line}\n\n## ${DEEPEN[kind]}\n${pick(rng, CONTINUE_LINES)}`;
}

function followUpBody(event: EventKind, rng: () => number): string {
  switch (event) {
    case 'explained':
      return pick(rng, EXPLAIN_LINES);
    case 'reopen':
      return `## What made you doubt it?\n${pick(rng, DOUBT_LINES)}`;
    default:
      return pick(rng, CONTINUE_LINES);
  }
}

/** All entries of one thread, start first, in created order. */
function threadEntries(
  thread: string,
  district: string,
  shape: Shape,
  firstDistrict: boolean,
  startMs: number,
  seed: number,
): Entry[] {
  const rng = mulberry32(fnv1a32(`${String(seed)}:${thread}`));
  const kind = pick(rng, KINDS);
  const subject = pick(rng, TITLE_SUBJECTS);
  const angle = pick(rng, TITLE_ANGLES);

  const entries: Entry[] = [
    {
      id: `${thread}-01-start`,
      thread,
      event: 'start',
      kind,
      title: `${subject} ${angle}`,
      district,
      created: isoTime(startMs),
      body: startBody(kind, subject, angle, rng),
    },
  ];

  let time = startMs;
  followUpEvents(shape, firstDistrict, rng).forEach((event, index) => {
    // Follow-ups land one to two days apart, at a whole minute.
    time += DAY_MS + intBetween(rng, 0, 24 * 60) * MINUTE_MS;
    entries.push({
      id: `${thread}-${pad2(index + 2)}-${event}`,
      thread,
      event,
      created: isoTime(time),
      body: followUpBody(event, rng),
    });
  });
  return entries;
}

/**
 * Generates the fixture notes of a Benchmark_City with `count` buildings.
 *
 * The same `count` and `seed` always return the same notes in the same order.
 * The seed changes thread ids (and with them every building's seeded shape),
 * titles, floor counts, and bodies, but never the number of buildings or the
 * district split.
 *
 * @param count Number of buildings, a positive integer (the requirements use 15, 50, and 150).
 * @param seed Any number; coerced to an unsigned 32-bit integer.
 */
export function benchCity(count: number, seed: number): BenchNote[] {
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new RangeError(`Benchmark_City size must be a positive integer, got ${String(count)}.`);
  }
  const seed32 = seed >>> 0;
  const tag = fnv1a32(`nocity-bench:${String(seed32)}`).toString(36);

  const notes: BenchNote[] = [];
  let global = 0;
  districtSizes(count).forEach((size, districtIndex) => {
    const district = districtName(districtIndex);
    for (let slot = 0; slot < size; slot += 1) {
      const thread = `bench-${tag}-${pad2(districtIndex)}-${pad2(slot)}`;
      const shape = FIXED_SHAPES[slot] ?? 'random';
      // Starts are 37 minutes apart, so Placement_Order follows the generation order.
      const startMs = BASE_TIME_MS + global * 37 * MINUTE_MS;
      for (const entry of threadEntries(thread, district, shape, districtIndex === 0, startMs, seed32)) {
        notes.push({ path: `${entry.id}.md`, text: serializeEntry(entry) });
      }
      global += 1;
    }
  });
  return notes;
}
