import { FLOOR_CAP, createdTime } from './entry';
import type { Entry } from './entry';
import { serializeEntry } from './serialize';

/** One line of thinking, rebuilt from every Entry that shares a `thread` id. */
export interface Thread {
  thread: string;
  /** Ordered by (Created_Time, id) ascending. */
  entries: Entry[];
  /** First start entry in order. Absent on a Waiting_Thread. */
  startEntry?: Entry;
  /** min(entries.length, FLOOR_CAP). */
  floors: number;
  /** Set by the last `explained` (true) or `reopen` (false); false if neither. */
  beacon: boolean;
  /** Ordered indices of `reopen` entries within `entries`. */
  reopenedFloors: number[];
  /** True when the thread has entries but no start entry. */
  waiting: boolean;
  /** From startEntry. Absent on a Waiting_Thread. */
  title?: string;
  /** From startEntry. Absent on a Waiting_Thread. */
  district?: string;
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

/** Entry order within a thread: Created_Time ascending, then `id` ascending. */
function compareEntries(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA < timeB ? -1 : 1;
  }
  return compareStrings(a.id, b.id);
}

/**
 * A string covering every raw Entry field in a fixed order. Used only to break a
 * tie between two entries whose serialized text is equal but whose in-memory
 * values differ (for example a CRLF body, or `kind` on a non-start entry, which
 * the serializer normalizes or drops). This keeps the pick independent of input
 * order in every case.
 */
function rawKey(entry: Entry): string {
  return JSON.stringify([
    entry.id,
    entry.thread,
    entry.event,
    entry.created,
    entry.body,
    entry.title ?? null,
    entry.district ?? null,
    entry.kind ?? null,
    entry.lot === undefined ? null : [entry.lot[0], entry.lot[1]],
  ]);
}

/**
 * Keeps exactly one entry per `id`: the one whose `serializeEntry` output is
 * smallest by code-unit order (Requirement 4.12).
 */
function dedupeById(entries: readonly Entry[]): Entry[] {
  const kept = new Map<string, { entry: Entry; text: string }>();
  for (const entry of entries) {
    const text = serializeEntry(entry);
    const current = kept.get(entry.id);
    if (current === undefined) {
      kept.set(entry.id, { entry, text });
      continue;
    }
    const order = compareStrings(text, current.text);
    if (order < 0 || (order === 0 && compareStrings(rawKey(entry), rawKey(current.entry)) < 0)) {
      kept.set(entry.id, { entry, text });
    }
  }
  return Array.from(kept.values(), (item) => item.entry);
}

function buildThread(thread: string, group: Entry[]): Thread {
  const entries = [...group].sort(compareEntries);

  let startEntry: Entry | undefined;
  let beacon = false;
  const reopenedFloors: number[] = [];
  entries.forEach((entry, index) => {
    if (entry.event === 'start' && startEntry === undefined) {
      startEntry = entry;
    } else if (entry.event === 'explained') {
      beacon = true;
    } else if (entry.event === 'reopen') {
      beacon = false;
      reopenedFloors.push(index);
    }
  });

  const result: Thread = {
    thread,
    entries,
    floors: Math.min(entries.length, FLOOR_CAP),
    beacon,
    reopenedFloors,
    waiting: startEntry === undefined,
  };
  // Optional keys are omitted, never set to undefined, so deep equality stays simple.
  if (startEntry !== undefined) {
    result.startEntry = startEntry;
    if (startEntry.title !== undefined) {
      result.title = startEntry.title;
    }
    if (startEntry.district !== undefined) {
      result.district = startEntry.district;
    }
  }
  return result;
}

/**
 * Groups entries into Threads and derives floor count, beacon state, reopened
 * floor indices, and waiting status. The result is sorted by `thread` ascending
 * and does not depend on input order. The input array and entries are not mutated.
 */
export function reduceThreads(entries: readonly Entry[]): Thread[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of dedupeById(entries)) {
    const group = groups.get(entry.thread);
    if (group === undefined) {
      groups.set(entry.thread, [entry]);
    } else {
      group.push(entry);
    }
  }

  return Array.from(groups.keys())
    .sort(compareStrings)
    .map((thread) => buildThread(thread, groups.get(thread) ?? []));
}
