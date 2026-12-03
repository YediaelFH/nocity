import { entriesEqual } from './entry';
import type { Entry, Lot } from './entry';
import { resolveLots } from './lots';
import type { LotAssignment } from './lots';
import { parseEntry } from './parse';
import { reduceThreads } from './reduce';
import { areaCoordSpiral, areaSpiralTiles } from './spiral';

/** One raw storage pair from a store snapshot: `[key, raw value]`. */
export type StoredPair = readonly [unknown, unknown];

/** A valid start entry together with the raw Markdown it was read from. */
export interface StoredStart {
  /** Storage key; equal to `entry.id`. */
  id: string;
  /** Raw Markdown exactly as stored. */
  raw: string;
  entry: Entry;
}

/** The valid part of one raw snapshot, plus the unreadable-record count. */
export interface StoredSnapshot {
  /** Every valid entry, including non-start events, in snapshot order. */
  entries: Entry[];
  /** Every valid start entry, including noncanonical starts. */
  starts: StoredStart[];
  /** Records that could not be read; they are left untouched. */
  unreadable: number;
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

function lotsEqual(a: Lot | undefined, b: Lot | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a[0] === b[0] && a[1] === b[1];
}

function lotKey(lot: Lot): string {
  return `${String(lot[0])},${String(lot[1])}`;
}

function flowLot(lot: Lot): string {
  return `[${String(lot[0])}, ${String(lot[1])}]`;
}

/**
 * Reads one raw snapshot using the same validity rules as `listNotes`: the key
 * must be a string, the value a string that parses, and the parsed Entry ID must
 * equal the key. Invalid records are counted and never returned. Order is the
 * snapshot order, so callers that need determinism sort their own output.
 */
export function readStoredSnapshot(records: readonly StoredPair[]): StoredSnapshot {
  const entries: Entry[] = [];
  const starts: StoredStart[] = [];
  let unreadable = 0;

  for (const [key, value] of records) {
    if (typeof key !== 'string' || typeof value !== 'string') {
      unreadable += 1;
      continue;
    }
    const parsed = parseEntry(value);
    if (!parsed.ok || parsed.entry.id !== key) {
      unreadable += 1;
      continue;
    }
    entries.push(parsed.entry);
    if (parsed.entry.event === 'start') {
      starts.push({ id: key, raw: value, entry: parsed.entry });
    }
  }

  return { entries, starts, unreadable };
}

/** Why a raw record could not be patched without touching unrelated text. */
export type LotPatchErrorReason =
  'missing-front-matter' | 'not-a-start' | 'ambiguous-lot' | 'unsupported-empty-lot' | 'invalid-patch';

export type LotPatchResult =
  { ok: true; raw: string; entry: Entry } | { ok: false; reason: LotPatchErrorReason; message: string };

/** Opening delimiter: `---` on the first line (an optional BOM is allowed), LF or CRLF. */
const OPENING = /^\uFEFF?---[ \t]*(\r?\n)/;
/** Closing delimiter: the first later line that is exactly `---`. */
const CLOSING = /^---[ \t]*(?:\r?\n|$)/m;
/** A top-level `lot` key. Only column-zero keys are considered top level. */
const LOT_KEY = /^lot[ \t]*:/;

interface LineSpan {
  /** Index in the block where the line text starts. */
  textStart: number;
  /** Index in the block where the line text ends, before its line ending. */
  textEnd: number;
}

/** Splits a front matter block into line text spans, preserving every byte. */
function lineSpans(block: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let start = 0;
  while (start < block.length) {
    let index = start;
    while (index < block.length && block[index] !== '\n' && block[index] !== '\r') {
      index += 1;
    }
    spans.push({ textStart: start, textEnd: index });
    if (index < block.length) {
      index += block[index] === '\r' && block[index + 1] === '\n' ? 2 : 1;
    }
    start = index;
  }
  return spans;
}

/** The last line ending inside the block, falling back to the opening line ending. */
function trailingLineEnding(block: string, fallback: string): string {
  if (block.endsWith('\r\n')) {
    return '\r\n';
  }
  if (block.endsWith('\n')) {
    return '\n';
  }
  if (block.endsWith('\r')) {
    return '\r';
  }
  return fallback;
}

/**
 * Finds a YAML comment start in the text after a `lot:` colon. A `#` begins a
 * comment only at the start of a token, so `lot:#x` is not treated as a comment.
 */
function commentIndex(rest: string): number {
  for (let index = 0; index < rest.length; index += 1) {
    const previous = index === 0 ? undefined : rest[index - 1];
    if (rest[index] === '#' && (previous === ' ' || previous === '\t')) {
      return index;
    }
  }
  return -1;
}

function fail(reason: LotPatchErrorReason, message: string): LotPatchResult {
  return { ok: false, reason, message };
}

/**
 * Writes one resolved lot into a record's raw front matter without serializing
 * the Entry.
 *
 * If a top-level empty `lot` field exists, only its value is filled: the key,
 * its comment, and the surrounding whitespace stay byte-identical. Otherwise one
 * `lot: [x, y]` line is inserted immediately before the closing delimiter using
 * the record's local line ending. Everything outside that insertion or value
 * span is preserved. The patch is reparsed and compared field by field; an
 * ambiguous or unrepresentable location fails instead of falling back to
 * serialization.
 */
export function patchLotFrontMatter(raw: string, lot: Lot): LotPatchResult {
  const opening = OPENING.exec(raw);
  if (!opening) {
    return fail('missing-front-matter', 'Front matter is missing.');
  }
  const blockStart = opening[0].length;
  const afterOpening = raw.slice(blockStart);
  const closing = CLOSING.exec(afterOpening);
  if (!closing) {
    return fail('missing-front-matter', 'No closing "---" line was found.');
  }
  const block = afterOpening.slice(0, closing.index);
  const closingStart = blockStart + closing.index;

  const spans = lineSpans(block);
  const lotLines = spans.filter((span) => LOT_KEY.test(block.slice(span.textStart, span.textEnd)));
  if (lotLines.length > 1) {
    return fail('ambiguous-lot', 'The front matter contains more than one top-level lot line.');
  }

  const original = parseEntry(raw);
  if (!original.ok) {
    return fail('invalid-patch', `The record does not parse: ${original.error.message}`);
  }
  if (original.entry.event !== 'start') {
    return fail('not-a-start', 'Only start entries carry a lot.');
  }

  let patchedBlock: string;
  const only = lotLines[0];
  if (only === undefined) {
    const ending = trailingLineEnding(block, opening[1] ?? '\n');
    patchedBlock = `${block}lot: ${flowLot(lot)}${ending}`;
  } else {
    const line = block.slice(only.textStart, only.textEnd);
    const colon = line.indexOf(':');
    const rest = line.slice(colon + 1);
    const commentAt = commentIndex(rest);
    const valueRegion = commentAt === -1 ? rest : rest.slice(0, commentAt);
    const trimmed = valueRegion.trim();
    let patchedLine: string;
    if (trimmed === '') {
      // Keep the comment and any spacing after the colon; only add the value.
      patchedLine = `${line.slice(0, colon + 1)} ${flowLot(lot)}${rest}`;
    } else if (trimmed === "''" || trimmed === '""') {
      const leading = valueRegion.length - valueRegion.trimStart().length;
      const tokenStart = colon + 1 + leading;
      patchedLine = line.slice(0, tokenStart) + flowLot(lot) + line.slice(tokenStart + trimmed.length);
    } else {
      return fail(
        'unsupported-empty-lot',
        `The lot value ${JSON.stringify(trimmed)} is not an empty value this patcher can replace.`,
      );
    }
    patchedBlock = block.slice(0, only.textStart) + patchedLine + block.slice(only.textEnd);
  }

  const patchedRaw = raw.slice(0, blockStart) + patchedBlock + raw.slice(closingStart);

  const expected: Entry = { ...original.entry, lot: [lot[0], lot[1]] };
  const reparsed = parseEntry(patchedRaw);
  if (!reparsed.ok) {
    return fail('invalid-patch', `The patched record does not parse: ${reparsed.error.message}`);
  }
  if (!entriesEqual(expected, reparsed.entry)) {
    return fail('invalid-patch', 'The patched record changed a field other than its lot.');
  }
  return { ok: true, raw: patchedRaw, entry: reparsed.entry };
}

/** One byte-preserving replacement planned for a start entry without a lot. */
export interface BackfillPatch {
  entryId: string;
  thread: string;
  lot: Lot;
  expectedRaw: string;
  newRaw: string;
}

/** Why a planned patch could not be produced, or why the plan is unsafe. */
export type LotPatchFailureReason = LotPatchErrorReason | 'no-assignment' | 'assignment-changed';

export interface LotPatchFailure {
  /** Entry ID, or `''` for a plan-wide failure. */
  entryId: string;
  thread: string;
  reason: LotPatchFailureReason;
  message: string;
}

/** What kind of placement conflict an explicit claim has. */
export type LotConflictReason = 'cross-thread' | 'within-thread' | 'differs-from-resolved';

/** One explicit-lot conflict. Raw claims are reported, never rewritten. */
export interface LotConflict {
  reason: LotConflictReason;
  entryId: string;
  thread: string;
  /** The lot the record explicitly declares. */
  storedLot: Lot;
  /** The thread's resolver-backed lot. */
  resolvedLot: Lot;
  /** For `cross-thread`, the other threads explicitly claiming `storedLot`. */
  otherThreads: string[];
}

export interface LotBackfillPlan {
  /** Byte-preserving replacements for every missing-lot start that could be patched. */
  patches: BackfillPatch[];
  /** Resolver-backed assignments from the input snapshot, in Placement_Order. */
  assignments: LotAssignment[];
  /** Explicit claims that conflict with each other or with the resolver. */
  conflicts: LotConflict[];
  /** Valid start entry IDs that still lack a lot after planning. */
  missingLotEntryIds: string[];
  /** Records that could not be patched, or a plan-wide verification failure. */
  failures: LotPatchFailure[];
  /** Valid entries after applying the planned patches. */
  entries: Entry[];
  /** Valid start entries after applying the planned patches. */
  starts: Entry[];
  /** Records that could not be read. */
  unreadable: number;
}

function conflictOrder(a: LotConflict, b: LotConflict): number {
  return (
    compareStrings(a.entryId, b.entryId) ||
    compareStrings(a.reason, b.reason) ||
    compareStrings(lotKey(a.storedLot), lotKey(b.storedLot)) ||
    compareStrings(a.otherThreads.join(','), b.otherThreads.join(','))
  );
}

/**
 * Compares every valid start entry with its thread's resolver-backed lot.
 *
 * Explicit lots are never rewritten. Reports a cross-thread collision when two
 * different threads explicitly claim one tile, a within-thread disagreement when
 * one thread's starts declare different explicit lots, and a mismatch when an
 * explicit claim differs from the resolver's assignment (for example a
 * noncanonical start the reducer does not read). Multiple starts of one thread
 * with the same lot are not a conflict.
 */
export function auditStoredLots(starts: readonly Entry[], assignments: readonly LotAssignment[]): LotConflict[] {
  const resolvedByThread = new Map<string, Lot>();
  for (const assignment of assignments) {
    resolvedByThread.set(assignment.thread, assignment.lot);
  }

  const explicit = starts.filter(
    (entry): entry is Entry & { lot: Lot } => entry.event === 'start' && entry.lot !== undefined,
  );
  const conflicts: LotConflict[] = [];

  const byLot = new Map<string, { lot: Lot; threads: Set<string>; starts: Entry[] }>();
  for (const start of explicit) {
    const key = lotKey(start.lot);
    const group = byLot.get(key);
    if (group === undefined) {
      byLot.set(key, { lot: start.lot, threads: new Set([start.thread]), starts: [start] });
    } else {
      group.threads.add(start.thread);
      group.starts.push(start);
    }
  }
  for (const group of byLot.values()) {
    if (group.threads.size < 2) {
      continue;
    }
    for (const start of group.starts) {
      const others = [...group.threads].filter((thread) => thread !== start.thread).sort(compareStrings);
      conflicts.push({
        reason: 'cross-thread',
        entryId: start.id,
        thread: start.thread,
        storedLot: group.lot,
        resolvedLot: resolvedByThread.get(start.thread) ?? group.lot,
        otherThreads: others,
      });
    }
  }

  const byThread = new Map<string, Array<Entry & { lot: Lot }>>();
  for (const start of explicit) {
    const group = byThread.get(start.thread);
    if (group === undefined) {
      byThread.set(start.thread, [start]);
    } else {
      group.push(start);
    }
  }
  for (const group of byThread.values()) {
    if (new Set(group.map((entry) => lotKey(entry.lot))).size < 2) {
      continue;
    }
    for (const start of group) {
      conflicts.push({
        reason: 'within-thread',
        entryId: start.id,
        thread: start.thread,
        storedLot: start.lot,
        resolvedLot: resolvedByThread.get(start.thread) ?? start.lot,
        otherThreads: [],
      });
    }
  }

  for (const start of explicit) {
    const resolved = resolvedByThread.get(start.thread);
    if (resolved !== undefined && !lotsEqual(start.lot, resolved)) {
      conflicts.push({
        reason: 'differs-from-resolved',
        entryId: start.id,
        thread: start.thread,
        storedLot: start.lot,
        resolvedLot: resolved,
        otherThreads: [],
      });
    }
  }

  return conflicts.sort(conflictOrder);
}

function sameAssignments(a: readonly LotAssignment[], b: readonly LotAssignment[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const mapA = new Map(a.map((assignment) => [assignment.thread, assignment.lot] as const));
  const mapB = new Map(b.map((assignment) => [assignment.thread, assignment.lot] as const));
  if (mapA.size !== mapB.size) {
    return false;
  }
  for (const [thread, lot] of mapA) {
    const other = mapB.get(thread);
    if (other === undefined || !lotsEqual(lot, other)) {
      return false;
    }
  }
  return true;
}

function entryOrder(a: Entry, b: Entry): number {
  return compareStrings(a.id, b.id);
}

/**
 * Plans one byte-preserving lot backfill from a raw snapshot.
 *
 * Parses valid records, reduces the unchanged threads, and resolves the
 * unchanged lots. Every valid start entry without a lot receives its thread's
 * resolved lot; explicit lots and unreadable records are never touched. The
 * patched snapshot is re-reduced and re-resolved to prove the thread-to-lot map
 * did not change, and remaining missing lots are reported. The plan performs no
 * I/O; the store layer queues the returned replacements inside one transaction.
 */
export function planLotBackfill(records: readonly StoredPair[]): LotBackfillPlan {
  const snapshot = readStoredSnapshot(records);
  const assignments = resolveLots(reduceThreads(snapshot.entries));
  const lotByThread = new Map(assignments.map((assignment) => [assignment.thread, assignment.lot] as const));

  const patches: BackfillPatch[] = [];
  const failures: LotPatchFailure[] = [];
  const patchedById = new Map<string, Entry>();

  for (const start of snapshot.starts) {
    if (start.entry.lot !== undefined) {
      continue;
    }
    const lot = lotByThread.get(start.entry.thread);
    if (lot === undefined) {
      failures.push({
        entryId: start.id,
        thread: start.entry.thread,
        reason: 'no-assignment',
        message: 'The resolver produced no lot for this start entry.',
      });
      continue;
    }
    const patched = patchLotFrontMatter(start.raw, lot);
    if (!patched.ok) {
      failures.push({
        entryId: start.id,
        thread: start.entry.thread,
        reason: patched.reason,
        message: patched.message,
      });
      continue;
    }
    patches.push({
      entryId: start.id,
      thread: start.entry.thread,
      lot,
      expectedRaw: start.raw,
      newRaw: patched.raw,
    });
    patchedById.set(start.id, patched.entry);
  }

  const candidateEntries = snapshot.entries.map((entry) => patchedById.get(entry.id) ?? entry);
  const candidateAssignments = resolveLots(reduceThreads(candidateEntries));
  if (!sameAssignments(assignments, candidateAssignments)) {
    failures.push({
      entryId: '',
      thread: '',
      reason: 'assignment-changed',
      message: 'Backfilling the missing lots would change the resolved thread-to-lot map.',
    });
  }

  const candidateById = new Map(candidateEntries.map((entry) => [entry.id, entry] as const));
  const starts = snapshot.starts.map((start) => candidateById.get(start.id) ?? start.entry).sort(entryOrder);
  const missingLotEntryIds = starts
    .filter((entry) => entry.event === 'start' && entry.lot === undefined)
    .map((entry) => entry.id);

  const conflicts = auditStoredLots(
    snapshot.starts.map((start) => start.entry),
    assignments,
  );

  return {
    patches: patches.sort((a, b) => compareStrings(a.entryId, b.entryId)),
    assignments,
    conflicts,
    missingLotEntryIds,
    failures,
    entries: [...candidateEntries].sort(entryOrder),
    starts,
    unreadable: snapshot.unreadable,
  };
}

/** Why a Save cannot be allocated or verified. */
export type SavePlacementFailureReason =
  'backfill-failed' | 'no-free-lot' | 'assignment-changed' | 'new-thread-mismatch';

/** One reason a Save must abort before inserting anything. */
export interface SavePlacementFailure {
  reason: SavePlacementFailureReason;
  message: string;
  /** Entry or thread IDs relevant to the failure; empty for a plan-wide failure. */
  entryIds: string[];
}

/** The pure plan for one Save: prior backfill replacements plus a verified lot for the new start. */
export interface SavePlacementPlan {
  /** Byte-preserving replacements for prior starts missing a lot. Never queued when `failures` is nonempty. */
  patches: BackfillPatch[];
  /** The chosen tile; absent when the plan failed or could not be verified. */
  lot?: Lot;
  /** The new start Entry with `lot` set; absent when the plan failed or could not be verified. */
  entry?: Entry;
  /** Resolver-backed assignments of the backfilled snapshot before the new entry. */
  priorAssignments: LotAssignment[];
  /** Resolver-backed assignments of the candidate snapshot including the new entry. */
  assignments: LotAssignment[];
  /** True only when every prior assignment is unchanged and the new thread holds `lot`. */
  verified: boolean;
  /** Explicit claims reported for review; never rewritten. */
  conflicts: LotConflict[];
  /** Failures that must abort the Save. A nonempty list blocks every write. */
  failures: SavePlacementFailure[];
  /** Valid entries in the candidate snapshot, sorted by Entry ID. */
  entries: Entry[];
  /** Valid start entries in the candidate snapshot, sorted by Entry ID. */
  starts: Entry[];
  /** Records that could not be read. */
  unreadable: number;
}

/**
 * The first tile absent from `occupied` in Area_Spiral_Order, then
 * Area_Tile_Spiral_Order. The tile space is infinite, so any finite occupied set
 * leaves a free tile.
 */
function firstFreeLot(occupied: ReadonlySet<string>): Lot | undefined {
  for (const [a, b] of areaCoordSpiral()) {
    for (const tile of areaSpiralTiles(a, b)) {
      if (!occupied.has(lotKey(tile))) {
        return tile;
      }
    }
  }
  return undefined;
}

/** A failed plan with no allocation; no backfill patch can reach the store. */
function failedPlacementPlan(backfill: LotBackfillPlan, failures: SavePlacementFailure[]): SavePlacementPlan {
  return {
    patches: [],
    priorAssignments: [],
    assignments: [],
    verified: false,
    conflicts: backfill.conflicts,
    failures,
    entries: backfill.entries,
    starts: backfill.starts,
    unreadable: backfill.unreadable,
  };
}

/**
 * Plans one Save as a single verified insertion.
 *
 * The missing-lot backfill runs first on the raw snapshot. The new lot is the
 * first tile, in Area_Spiral_Order then Area_Tile_Spiral_Order, absent from both
 * the resolver-backed occupied set and every valid start's explicit lot. The new
 * start carries that explicit lot, and the candidate snapshot is reduced and
 * resolved again. The plan verifies only when every prior thread keeps its
 * assignment and the new thread resolves to the chosen lot; otherwise it reports
 * a failure and leaves no patch to write. The plan performs no I/O; the store
 * layer queues the returned replacements and insert inside one transaction and
 * publishes the result only after it commits.
 *
 * Avoiding every explicit claim, not just the resolved occupied set, keeps a
 * losing claim from winning against a backdated Save: a backdated Save is
 * processed earlier, so a raw claim the resolver overrode could otherwise become
 * contested in its favour.
 */
export function planSavePlacement(records: readonly StoredPair[], newEntry: Entry): SavePlacementPlan {
  const backfill = planLotBackfill(records);

  if (backfill.failures.length > 0 || backfill.missingLotEntryIds.length > 0) {
    const entryIds = [
      ...backfill.failures.map((failure) => failure.entryId).filter((id) => id !== ''),
      ...backfill.missingLotEntryIds,
    ];
    const detail = [
      ...backfill.failures.map((failure) => failure.message),
      ...(backfill.missingLotEntryIds.length > 0
        ? [`${String(backfill.missingLotEntryIds.length)} start entry or entries still lack a lot.`]
        : []),
    ].join(' ');
    return failedPlacementPlan(backfill, [
      {
        reason: 'backfill-failed',
        message: `Save backfill could not complete: ${detail}`,
        entryIds,
      },
    ]);
  }

  const priorAssignments = resolveLots(reduceThreads(backfill.entries));
  const occupied = new Set<string>();
  for (const assignment of priorAssignments) {
    occupied.add(lotKey(assignment.lot));
  }
  for (const start of backfill.starts) {
    if (start.lot !== undefined) {
      occupied.add(lotKey(start.lot));
    }
  }

  const lot = firstFreeLot(occupied);
  if (lot === undefined) {
    return failedPlacementPlan(backfill, [
      { reason: 'no-free-lot', message: 'No free lot was found for the new start.', entryIds: [] },
    ]);
  }

  const candidate: Entry = { ...newEntry, lot: [lot[0], lot[1]] };
  const candidateEntries = [...backfill.entries, candidate].sort(entryOrder);
  const candidateStarts = [...backfill.starts, candidate].sort(entryOrder);
  const assignments = resolveLots(reduceThreads(candidateEntries));

  const priorByThread = new Map(priorAssignments.map((assignment) => [assignment.thread, assignment.lot] as const));
  const candidateByThread = new Map(assignments.map((assignment) => [assignment.thread, assignment.lot] as const));

  const moved: string[] = [];
  for (const [thread, priorLot] of priorByThread) {
    const nextLot = candidateByThread.get(thread);
    if (nextLot === undefined || !lotsEqual(priorLot, nextLot)) {
      moved.push(thread);
    }
  }
  const resolvedNewLot = candidateByThread.get(newEntry.thread);
  const newResolved = resolvedNewLot !== undefined && lotsEqual(resolvedNewLot, lot);

  const failures: SavePlacementFailure[] = [];
  if (moved.length > 0) {
    failures.push({
      reason: 'assignment-changed',
      message: `Save would move ${String(moved.length)} prior thread(s): ${moved.join(', ')}.`,
      entryIds: moved,
    });
  }
  if (!newResolved) {
    failures.push({
      reason: 'new-thread-mismatch',
      message: `The new thread did not resolve to the chosen lot [${String(lot[0])}, ${String(lot[1])}].`,
      entryIds: [newEntry.id],
    });
  }

  return {
    patches: failures.length === 0 ? backfill.patches : [],
    lot,
    entry: candidate,
    priorAssignments,
    assignments,
    verified: moved.length === 0 && newResolved,
    conflicts: backfill.conflicts,
    failures,
    entries: candidateEntries,
    starts: candidateStarts,
    unreadable: backfill.unreadable,
  };
}
