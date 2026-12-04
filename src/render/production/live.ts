/**
 * Real note flow on the flagged production preview (`?city2&live`).
 *
 * Mounts the existing note controller and the production scene on one page:
 * saved threads claim the production note sites on load, a Save adds its
 * building without a rebuild, a placed building opens the existing reader in
 * place, a reload reproduces the same placements, and the thread length selects
 * the existing growth stage. This route is the production plan only; the
 * `source`/`preset` comparison flags are deliberately ignored.
 */
import type { Entry } from '../../core';
import { readStoredSnapshot } from '../../core';
import type { RawMarkdownStore } from '../../notes';
import type { ThoughtCaptureController } from '../../ui/thoughtCapture';
import { mergeCommittedEntries } from '../cityProjection';
import type { SliceLight } from '../slice/c2/contract';
import { placementsForEntries } from './livePlacement';
import type { NotePlacement } from './place/noteSites';
import { createProductionScene } from './scene';

export interface ProductionLiveOptions {
  thoughts: ThoughtCaptureController;
  store: RawMarkdownStore;
  onStatus?: (text: string) => void;
}

/** Diagnostic only; published for verification, never used by the UI. */
export interface ProductionLiveApi {
  ready: boolean;
  noteCount(): number;
  placements(): { threadId: string; siteKey: string; bays: number; storeys: number }[];
}

function readChoice<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(name);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Read-only projection input for the live page. */
export interface LiveSnapshot {
  /** Every valid stored Entry in snapshot order, including stored follow-ups. */
  entries: Entry[];
  /** Malformed or mismatched records; they are counted and left untouched. */
  unreadable: number;
}

/**
 * Reads the live projection snapshot without opening a write transaction.
 *
 * `readStoredSnapshot` is the canonical record-validity helper: the key and
 * value must be strings, the value must parse, and the Entry ID must equal the
 * key. Valid `continue`/`reopen` records are kept so a reload reproduces stored
 * growth on the same site, while malformed records are only counted. The
 * store's own read rejection propagates unchanged; nothing is repaired here.
 */
export async function readLiveSnapshot(store: RawMarkdownStore): Promise<LiveSnapshot> {
  const records = await store.listRaw();
  const snapshot = readStoredSnapshot(records);
  return { entries: snapshot.entries, unreadable: snapshot.unreadable };
}

export async function createProductionLivePage(
  canvas: HTMLCanvasElement,
  options: ProductionLiveOptions,
): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const light = readChoice<SliceLight>(params, 'light', ['neutral', 'warm'], 'warm');
  const view = readChoice<'gameplay' | 'topdown'>(params, 'view', ['gameplay', 'topdown'], 'gameplay');
  const clearance = params.get('clearance') !== 'off';
  // `source` and `preset` are ignored here: the live route always renders the
  // production plan, not a comparison source or a reversible preset preview.

  let baselineEntries: Entry[] = [];
  // Commits merged by Entry ID before (and after) graphics initialize.
  let buffered: Entry[] = [];
  let handle: Awaited<ReturnType<typeof createProductionScene>> | null = null;
  let sceneReady = false;
  let storageUnavailable = false;
  let failedAdds = 0;
  const addedThreads = new Set<string>();
  const attempted = new Set<string>();
  let currentPlacements: NotePlacement[] = [];
  let unplaced: string[] = [];

  const report = (): void => {
    if (options.onStatus === undefined) return;
    const device = handle?.deviceType ?? 'Production';
    const notes = handle?.noteCount() ?? 0;
    const waitingOnSite = unplaced.length + failedAdds;
    let line = `Production live · ${device} · ${notes} notes`;
    if (waitingOnSite > 0) line += ` · ${waitingOnSite} waiting on a free site`;
    if (storageUnavailable) line += ' · saved placements unavailable';
    options.onStatus(line);
  };

  /** Recompute placements and add only threads the scene has not hosted yet. */
  const applyPlacements = (): void => {
    const scene = handle;
    if (scene === null) return;
    const merged = mergeCommittedEntries(baselineEntries, buffered);
    const live = placementsForEntries(merged);
    currentPlacements = live.placements;
    unplaced = live.unplaced;
    for (const placement of live.placements) {
      // Never rebuild or move an existing building, and never retry a failed
      // placement on another site.
      if (addedThreads.has(placement.threadId) || attempted.has(placement.threadId)) continue;
      attempted.add(placement.threadId);
      if (scene.addNote(placement)) {
        addedThreads.add(placement.threadId);
      } else {
        failedAdds += 1;
      }
    }
    report();
  };

  // Register before the first await so a Save during loading is retained. The
  // controller replays entries committed before this listener too.
  options.thoughts.onCommitted((entry) => {
    buffered = mergeCommittedEntries(buffered, [entry]);
    if (sceneReady) applyPlacements();
  });

  try {
    // One read-only snapshot of every valid stored entry, including stored
    // `continue`/`reopen` follow-ups, so initial-load growth is reproduced on
    // the same site without writing a note. This route only adds note buildings
    // from Save commits; it has no mid-session continuation event of its own.
    const read = await readLiveSnapshot(options.store);
    baselineEntries = read.entries;
  } catch (error) {
    // A rejected store read leaves the note UI working; only the saved
    // placements are unavailable.
    console.error(error);
    storageUnavailable = true;
    baselineEntries = [];
  }

  const initial = placementsForEntries(mergeCommittedEntries(baselineEntries, buffered));
  currentPlacements = initial.placements;
  unplaced = initial.unplaced;

  const scene = await createProductionScene(canvas, {
    light,
    view,
    clearance,
    notes: initial.placements,
    onPickThread: (threadId) => {
      options.thoughts.openThought(threadId);
    },
  });
  handle = scene;

  // The initial placements were built by the scene itself; never add them again.
  for (const placement of initial.placements) {
    addedThreads.add(placement.threadId);
    attempted.add(placement.threadId);
  }

  sceneReady = true;
  // Replay anything committed while the scene was building.
  applyPlacements();

  const api: ProductionLiveApi = {
    ready: false,
    noteCount: () => handle?.noteCount() ?? 0,
    placements: () =>
      currentPlacements
        .filter((placement) => addedThreads.has(placement.threadId))
        .map((placement) => ({
          threadId: placement.threadId,
          siteKey: placement.siteKey,
          bays: placement.bays,
          storeys: placement.storeys,
        })),
  };
  (window as unknown as { nocityCity2Live: ProductionLiveApi }).nocityCity2Live = api;

  await scene.ready;
  report();
  api.ready = true;

  return { deviceType: scene.deviceType };
}
