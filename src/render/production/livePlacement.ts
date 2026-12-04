/**
 * Live note placement for the production page (`?city2&live`).
 *
 * Pure data and pure functions: no PlayCanvas, DOM, clock or randomness. It
 * joins the unchanged projection, thread reducer and note-site seam so the
 * production scene can host saved notes on existing frontage masses without a
 * second placement model.
 *
 * The placed thread order is `projectPlacement`'s Placement_Order, the floor
 * count is `reduceThreads`' existing value, and the site claim is
 * `assignNoteSites`' fixed order. Nothing here writes or mutates its input.
 */
import type { Entry } from '../../core';
import { reduceThreads } from '../../core';
import { projectPlacement } from '../cityProjection';
import { assignNoteSites } from './place/noteSites';
import type { NotePlacement } from './place/noteSites';

/** What a stored snapshot projects to on the live production page. */
export interface LivePlacements {
  /** One placement per placed thread, in placement order, on the fixed sites. */
  placements: NotePlacement[];
  /** Placed threads beyond the available sites, in placement order. */
  unplaced: string[];
  /** Threads with entries but no start entry; they create no building. */
  waiting: number;
}

/**
 * Projects stored entries to note placements on the production note sites.
 *
 * Thread identity and order come from `projectPlacement`; the reducer's floor
 * count selects the existing growth stage. A thread already placed keeps its
 * site as long as its placement is unchanged, which is what makes a reload
 * reproduce the same buildings.
 */
export function placementsForEntries(entries: readonly Entry[]): LivePlacements {
  const projection = projectPlacement(entries);
  const floorsByThread = new Map(
    reduceThreads(entries).map((thread) => [thread.thread, thread.floors] as const),
  );
  const inputs = projection.placed.map((placed) => ({
    threadId: placed.threadId,
    title: placed.title,
    floors: floorsByThread.get(placed.threadId) ?? 1,
  }));
  const { placements, unplaced } = assignNoteSites(inputs);
  return { placements, unplaced, waiting: projection.waiting.length };
}
