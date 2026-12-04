/**
 * Real note flow on the flagged production preview (`?city2&live`).
 *
 * Mounts the existing note controller and the production scene on one page:
 * saved threads claim the production note sites on load, a Save adds its
 * building without a rebuild, a committed continuation of an already hosted
 * café or apartment rebuilds only that thread's bound mesh, a placed building
 * opens the existing reader in place, and a reload reproduces the same
 * placements. The thread length selects the existing growth stage. This route
 * is the production plan only; the `source`/`preset` comparison flags are
 * deliberately ignored.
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
import { mountViewControls } from './views';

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

type CommitmentOutcome = 'added' | 'updated' | 'unchanged' | 'failed' | 'unplaced';

interface CommitmentResult {
  outcome: CommitmentOutcome;
  placement: NotePlacement | null;
}

interface CommitmentFeedback {
  text: string;
  /** A real scene change happened, so acknowledge the building and replace the status line. */
  acknowledge: boolean;
}

/** The place name used by the note-panel confirmation. */
function placeName(kind: NotePlacement['kind']): string {
  if (kind === 'cafe') return 'café';
  if (kind === 'apartment') return 'apartment';
  return 'street frontage';
}

/** Player-facing place label for the note panel's destination chip. */
function placeLabel(kind: NotePlacement['kind']): string {
  if (kind === 'cafe') return 'café';
  if (kind === 'apartment') return 'apartment';
  return 'street house';
}

/** The growth a placed building shows, or undefined when it has not grown. */
function placeDetail(placement: NotePlacement): string | undefined {
  if (placement.kind === 'cafe' && placement.bays > 0) return 'grown by a bay';
  if (placement.kind === 'apartment' && placement.storeys > 0) {
    const floors = placement.storeys;
    return `grown by ${floors} ${floors === 1 ? 'floor' : 'floors'}`;
  }
  return undefined;
}

/**
 * Human confirmation for one committed entry, or null when the commit made no
 * city change worth naming. A Save names the placed form; an updated
 * continuation names the growth; a capped continuation still confirms the save
 * in the panel but does not claim the scene changed.
 */
function commitmentFeedback(entry: Entry, result: CommitmentResult): CommitmentFeedback | null {
  const placement = result.placement;
  if (placement === null) return null;
  if (entry.event === 'start') {
    if (result.outcome !== 'added') return null;
    return {
      text: `Thought saved. It now lives in the ${placeName(placement.kind)}.`,
      acknowledge: true,
    };
  }
  if (result.outcome === 'updated') {
    if (placement.kind === 'cafe') {
      return { text: 'Follow-up saved. The café opened a new bay.', acknowledge: true };
    }
    if (placement.kind === 'apartment') {
      return { text: 'Follow-up saved. The apartment gained a floor.', acknowledge: true };
    }
    return { text: `Follow-up saved. The ${placeName(placement.kind)} grew.`, acknowledge: true };
  }
  if (result.outcome === 'unchanged') {
    return {
      text: `Follow-up saved. The ${placeName(placement.kind)} keeps its shape.`,
      acknowledge: false,
    };
  }
  return null;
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

  /**
   * Actual hosted state, not the planned projection. `bound` keeps the stage
   * that rendered, so a failed rebuild stays out of the diagnostic placements
   * and a later committed stage can retry from the visible form.
   */
  const bound = new Map<string, NotePlacement>();
  const attempted = new Set<string>();
  const failedUpdates = new Set<string>();
  let currentPlacements: NotePlacement[] = [];
  let unplaced: string[] = [];
  let failedAdds = 0;

  /** Growth stage changed? Frontage notes have no stage and never rebuild. */
  const stageChanged = (previous: NotePlacement, next: NotePlacement): boolean =>
    previous.bays !== next.bays || previous.storeys !== next.storeys;

  /**
   * Publishes the panel's place chips and the status line.
   *
   * The status line is reserved for exceptions, so normal conditions send an
   * empty string and `#status:empty` hides it. The place report is sent on
   * every call, including the unplaced threads, so a chip never lags the plan.
   */
  const report = (): void => {
    const waitingOnSite = unplaced.length + failedAdds;
    let line = '';
    if (waitingOnSite === 1) {
      line = '1 thought is saved and waiting for room in the city.';
    } else if (waitingOnSite > 1) {
      line = `${waitingOnSite} thoughts are saved and waiting for room in the city.`;
    } else if (failedUpdates.size > 0) {
      line = "A building couldn't update. Your follow-up is saved.";
    } else if (storageUnavailable) {
      line = "Saved places couldn't be loaded. Your notes are safe.";
    }
    options.onStatus?.(line);
    options.thoughts.setPlaces?.([
      ...currentPlacements.map((placement) => ({
        threadId: placement.threadId,
        label: placeLabel(placement.kind),
        detail: placeDetail(placement),
      })),
      ...unplaced.map((threadId) => ({ threadId, label: 'waiting for room' })),
    ]);
  };

  /**
   * Recompute placements, add new threads, and evolve only bound stages.
   *
   * With `focusThread`, returns what happened to that one thread so the caller
   * can acknowledge a real city change and report a specific status line.
   */
  const applyPlacements = (focusThread?: string): CommitmentResult | null => {
    const scene = handle;
    if (scene === null) return null;
    const isFocus = (threadId: string): boolean => focusThread === threadId;
    let focus: CommitmentResult | null = null;
    const merged = mergeCommittedEntries(baselineEntries, buffered);
    const live = placementsForEntries(merged);
    unplaced = live.unplaced;
    const next: NotePlacement[] = [];
    for (const placement of live.placements) {
      const previous = bound.get(placement.threadId);
      if (previous === undefined) {
        // Never retry a failed placement on another site.
        if (attempted.has(placement.threadId)) continue;
        attempted.add(placement.threadId);
        if (scene.addNote(placement)) {
          bound.set(placement.threadId, placement);
          next.push(placement);
          if (isFocus(placement.threadId)) focus = { outcome: 'added', placement };
        } else {
          failedAdds += 1;
          if (isFocus(placement.threadId)) focus = { outcome: 'failed', placement: null };
        }
        continue;
      }
      if (!stageChanged(previous, placement)) {
        // Capped or no-growth follow-up: saved history, same building.
        next.push(previous);
        if (isFocus(placement.threadId)) focus = { outcome: 'unchanged', placement: previous };
        continue;
      }
      const result = scene.updateNote(placement);
      if (result === 'updated' || result === 'unchanged') {
        bound.set(placement.threadId, placement);
        failedUpdates.delete(placement.threadId);
        next.push(placement);
        if (isFocus(placement.threadId)) {
          focus = { outcome: result === 'updated' ? 'updated' : 'unchanged', placement };
        }
      } else {
        if (result === 'failed') failedUpdates.add(placement.threadId);
        // The visible stage did not change; do not publish the planned one.
        next.push(previous);
        if (isFocus(placement.threadId)) focus = { outcome: 'failed', placement: previous };
      }
    }
    currentPlacements = next;
    report();
    if (focusThread !== undefined && focus === null) {
      // No site, or an already-attempted placement: keep the saved history.
      focus = { outcome: 'unplaced', placement: null };
    }
    return focus;
  };

  // Register before the first await so a Save during loading is retained. The
  // controller replays entries committed before this listener too.
  options.thoughts.onCommitted((entry) => {
    buffered = mergeCommittedEntries(buffered, [entry]);
    if (!sceneReady) return;
    const scene = handle;
    if (scene === null) return;
    const result = applyPlacements(entry.thread);
    if (result === null) return;
    const feedback = commitmentFeedback(entry, result);
    if (feedback === null) return;
    // The panel may already have shown its fallback; supply the site-aware
    // line before the caller displays its own confirmation when possible.
    options.thoughts.noteFeedback?.(entry.id, feedback.text);
    if (feedback.acknowledge) {
      scene.acknowledgeNote(entry.thread);
    }
  });

  try {
    // One read-only snapshot of every valid stored entry, including stored
    // `continue`/`reopen` follow-ups, so initial-load growth is reproduced on
    // the same site without writing a note. Later Save and continuation commits
    // arrive through the controller's post-storage callback.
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
  unplaced = initial.unplaced;

  const scene = await createProductionScene(canvas, {
    light,
    view,
    clearance,
    notes: initial.placements,
    // The main page opens in the blue-hour look with a fixed camera heading,
    // so the player pans and zooms over the composed front of the district.
    blueHourByDefault: true,
    lockRotation: true,
    onPickThread: (threadId) => {
      options.thoughts.openThought(threadId);
    },
  });
  handle = scene;

  // The initial placements were built by the scene itself; never add them again.
  for (const placement of initial.placements) {
    bound.set(placement.threadId, placement);
    attempted.add(placement.threadId);
  }
  currentPlacements = [...initial.placements];

  sceneReady = true;
  // Replay anything committed while the scene was building.
  applyPlacements();

  const api: ProductionLiveApi = {
    ready: false,
    noteCount: () => handle?.noteCount() ?? 0,
    placements: () =>
      currentPlacements.map((placement) => ({
        threadId: placement.threadId,
        siteKey: placement.siteKey,
        bays: placement.bays,
        storeys: placement.storeys,
      })),
  };
  (window as unknown as { nocityCity2Live: ProductionLiveApi }).nocityCity2Live = api;

  await scene.ready;

  // Ordinary player controls for the guarded anchors the scene publishes. The
  // initial `view` flag, the matched poses and the canvas picking stay as they
  // were; no view is selected until the player asks for one. The note panel is
  // mounted in the same document, so the bar mounts there too; a detached
  // canvas (focused tests) simply has no document and no controls.
  const document = canvas.ownerDocument;
  if (document !== null && document !== undefined) {
    // Only the composed Home view is offered; the other anchors turned the
    // camera onto unfinished backs of the district.
    mountViewControls(document, {
      anchors: () => scene.anchors().filter((id) => id === 'opening'),
      showAnchor: (id) => scene.showAnchor(id),
    });
  }

  report();
  api.ready = true;

  return { deviceType: scene.deviceType };
}
