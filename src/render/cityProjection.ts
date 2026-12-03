/**
 * Pure projection of stored threads into the city scene (city-renderer 10.2).
 *
 * The projection never touches the DOM, PlayCanvas, IndexedDB, the clock or
 * unseeded randomness. It reduces the unchanged stored entries, resolves the
 * unchanged lots, maps each placed thread to its reserved site, assembles the
 * approved initial form, and describes an add-only diff between two scene
 * snapshots.
 *
 * Thread identity is the only instance key. Titles, lots, sites and facing are
 * carried data, never identity: two threads with the same title stay two
 * buildings, and replaying the same committed entry cannot create a duplicate.
 * Ambient architecture and empty sites never appear here.
 */
import { auditStoredLots, reduceThreads, resolveLots } from '../core';
import type { Entry, Lot, LotAssignment, LotConflict } from '../core';
import { fnv1a32 } from '../core/hash';
import { placementForSite, siteForLot } from './reservedSites';
import type { AreaAddress, SitePlacement } from './reservedSites';
import { assemble } from './assembly/assemble';
import type { AssemblyFamily, AssemblyInput, AssemblyOutput } from './assembly/types';

/** The fallback label the reader uses when a stored title is blank. */
export const UNTITLED_THOUGHT = 'Untitled thought';

/** The label a list row or a sign shows for a stored title. */
export function displayTitle(title: string | undefined): string {
  const trimmed = title?.trim() ?? '';
  return trimmed === '' ? UNTITLED_THOUGHT : trimmed;
}

/** Stable seed for one thread. The same thread always builds the same form. */
export function seedForThread(threadId: string): number {
  return fnv1a32(threadId);
}

/**
 * Stable family choice for one thread. It depends only on the thread id, never
 * on title text, entry count, order, lighting or thread state.
 */
export function familyForThread(threadId: string): AssemblyFamily {
  return fnv1a32(`family:${threadId}`) % 2 === 0 ? 'cafe' : 'apartment';
}

/** One placed thread, before any assembly or scene state exists. */
export interface PlacedThread {
  /** Thread identity; the only instance key. */
  threadId: string;
  /** Canonical start entry chosen by the unchanged reducer. */
  entryId: string;
  /** Literal title text; a sign may show only this. */
  title: string;
  lot: Lot;
  site: SitePlacement;
}

/** Everything the placement stage knows before graphics are involved. */
export interface PlacementProjection {
  /** Exactly one entry per placed thread, in Placement_Order. */
  placed: PlacedThread[];
  /** Thread IDs with entries but no start entry; they create no building. */
  waiting: string[];
  assignments: LotAssignment[];
  /** Explicit-lot conflicts; the resolver-backed lots are still the ones used. */
  conflicts: LotConflict[];
}

/**
 * Projects valid stored entries to placed threads.
 *
 * Uses `reduceThreads`, `resolveLots`, `siteForLot` and `placementForSite`
 * unchanged. A thread with no start entry is waiting and receives no lot or
 * building. Stored conflicts are reported, never hidden and never substituted
 * for the resolver's assignment.
 */
export function projectPlacement(entries: readonly Entry[]): PlacementProjection {
  const threads = reduceThreads(entries);
  const assignments = resolveLots(threads);
  const threadById = new Map(threads.map((thread) => [thread.thread, thread] as const));

  const placed: PlacedThread[] = [];
  for (const assignment of assignments) {
    const thread = threadById.get(assignment.thread);
    const start = thread?.startEntry;
    if (thread === undefined || start === undefined) {
      // resolveLots only assigns threads with a start entry; be defensive so a
      // future resolver change cannot invent a building without a start.
      continue;
    }
    placed.push({
      threadId: thread.thread,
      entryId: start.id,
      title: displayTitle(start.title),
      lot: assignment.lot,
      site: placementForSite(siteForLot(assignment.lot)),
    });
  }

  const starts = entries.filter((entry) => entry.event === 'start');
  return {
    placed,
    waiting: threads.filter((thread) => thread.waiting).map((thread) => thread.thread),
    assignments,
    conflicts: auditStoredLots(starts, assignments),
  };
}

/** One knowledge building, keyed by thread ID at the scene boundary. */
export interface SceneBuilding {
  threadId: string;
  entryId: string;
  title: string;
  lot: Lot;
  site: SitePlacement;
  family: AssemblyFamily;
  seed: number;
  output: AssemblyOutput;
}

/** The areas a scene needs for the snapshot, opening `[0, 0]` first. */
export interface SceneProjection {
  /** One building per placed thread, keyed by thread ID. */
  buildings: Map<string, SceneBuilding>;
  /** Sites that a building occupies; used to hide their empty treatment. */
  occupiedSiteKeys: ReadonlySet<string>;
  /** Areas a scene needs for the snapshot, opening `[0, 0]` first. */
  areas: AreaAddress[];
  waiting: string[];
  conflicts: LotConflict[];
}

/**
 * Composed context the primary page instantiates before any note-derived block:
 * the opening, the east extension across the canal and the three near
 * neighbours. A committed placement outside this set must create its block as
 * part of the snapshot insertion, never on camera approach.
 */
export const OPENING_CONTEXT_AREAS: readonly AreaAddress[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Areas in `required` that are not in `built`, in order. */
export function missingAreas(built: ReadonlySet<string>, required: readonly AreaAddress[]): AreaAddress[] {
  return required.filter((area) => !built.has(`${area[0]},${area[1]}`));
}

/** Assembles exactly the production initial form through the approved B boundary. */
export function assembleInitial(input: Omit<AssemblyInput, 'intent'>): AssemblyOutput {
  return assemble({ ...input, intent: 'initial' });
}

function sameLot(a: Lot, b: Lot): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/**
 * Builds the scene projection for a placement snapshot.
 *
 * `assemblies` may supply the output keyed by thread ID (for tests or reuse);
 * a missing entry is assembled deterministically as the initial form. The
 * result is keyed by thread ID and contains nothing with a thread binding
 * except placed threads, so ambient and empty sites cannot be selected.
 */
export function projectScene(
  placement: PlacementProjection,
  assemblies?: ReadonlyMap<string, AssemblyOutput>,
): SceneProjection {
  const buildings = new Map<string, SceneBuilding>();
  const occupiedSiteKeys = new Set<string>();
  const areas: AreaAddress[] = [[0, 0]];
  const areaKeys = new Set<string>(['0,0']);

  for (const placed of placement.placed) {
    const seed = seedForThread(placed.threadId);
    const family = familyForThread(placed.threadId);
    const output =
      assemblies?.get(placed.threadId) ??
      assembleInitial({
        threadId: placed.threadId,
        family,
        site: placed.site,
        seed,
      });
    const [a, b] = placed.site.area;
    const areaKey = `${a},${b}`;
    if (!areaKeys.has(areaKey)) {
      areaKeys.add(areaKey);
      areas.push([a, b]);
    }
    occupiedSiteKeys.add(placed.site.siteKey);
    buildings.set(placed.threadId, {
      threadId: placed.threadId,
      entryId: placed.entryId,
      title: placed.title,
      lot: placed.lot,
      site: placed.site,
      family,
      seed,
      output,
    });
  }

  return {
    buildings,
    occupiedSiteKeys,
    areas,
    waiting: placement.waiting,
    conflicts: placement.conflicts,
  };
}

/** The add-only result of comparing two scene snapshots. */
export interface SceneDiff {
  /** Buildings in `next` whose thread was absent from `previous`, in stable order. */
  additions: SceneBuilding[];
  /** Thread IDs present in both snapshots and keeping the same lot/site. */
  retained: string[];
  /** Thread IDs present in both but with a different lot/site; never moved. */
  changed: string[];
  /** Every area `next` needs, opening first. */
  areas: AreaAddress[];
}

/**
 * Compares two snapshots add-only.
 *
 * A thread already present keeps its instance: the diff never removes or
 * replaces it and never reports an addition for it. Replaying the same
 * committed snapshot therefore produces no additions. A thread whose lot or
 * site changed (possible only after a store write outside the Save barrier) is
 * reported in `changed` and is not moved by this diff.
 */
export function diffScene(previous: SceneProjection | null, next: SceneProjection): SceneDiff {
  const additions: SceneBuilding[] = [];
  const retained: string[] = [];
  const changed: string[] = [];

  for (const [threadId, building] of next.buildings) {
    const prior = previous?.buildings.get(threadId);
    if (prior === undefined) {
      additions.push(building);
      continue;
    }
    if (prior.site.siteKey === building.site.siteKey && sameLot(prior.lot, building.lot)) {
      retained.push(threadId);
    } else {
      changed.push(threadId);
    }
  }

  return { additions, retained, changed, areas: next.areas };
}

/**
 * Merges one committed entry into a snapshot by Entry ID. A replay replaces the
 * same ID instead of appending, so a duplicate notification cannot duplicate a
 * building.
 */
export function mergeCommittedEntry(entries: readonly Entry[], committed: Entry): Entry[] {
  const index = entries.findIndex((entry) => entry.id === committed.id);
  if (index === -1) {
    return [...entries, committed];
  }
  const merged = entries.slice();
  merged[index] = committed;
  return merged;
}

/** Merges committed entries in arrival order, by Entry ID. */
export function mergeCommittedEntries(entries: readonly Entry[], committed: readonly Entry[]): Entry[] {
  let merged = [...entries];
  for (const entry of committed) {
    merged = mergeCommittedEntry(merged, entry);
  }
  return merged;
}

/** A world-space axis-aligned box used by scene picking. */
export interface SceneAabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** A point in world space. */
export interface PickPoint {
  x: number;
  y: number;
  z: number;
}

/** A knowledge building's pickable thread and world bounds. */
export interface KnowledgeCandidate {
  threadId: string;
  bounds: SceneAabb;
}

/**
 * Segment parameter in `0…1` where the segment first enters `bounds`, or null
 * when it misses. `direction` is the full near-plane to far-plane vector, so a
 * smaller value is closer to the camera.
 *
 * Pure math: no engine types and no allocation.
 */
export function segmentAabbT(origin: PickPoint, direction: PickPoint, bounds: SceneAabb): number | null {
  let tMin = 0;
  let tMax = 1;
  const axes: readonly [number, number, number, number][] = [
    [origin.x, direction.x, bounds.minX, bounds.maxX],
    [origin.y, direction.y, bounds.minY, bounds.maxY],
    [origin.z, direction.z, bounds.minZ, bounds.maxZ],
  ];
  for (const [originValue, directionValue, min, max] of axes) {
    if (Math.abs(directionValue) < 1e-9) {
      if (originValue < min || originValue > max) {
        return null;
      }
      continue;
    }
    let t1 = (min - originValue) / directionValue;
    let t2 = (max - originValue) / directionValue;
    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) {
      return null;
    }
  }
  return tMin;
}

/**
 * Resolves the nearest visible knowledge building for a click ray.
 *
 * Every occluder is ambient architecture, empty-site treatment, ground, canal,
 * railway or greater-city mass. When any occluder is closer than the nearest
 * knowledge building, the click is not a building selection: an ambient surface
 * must never present the hidden thread behind it (Requirement 2.3).
 */
export function pickKnowledgeThread(
  origin: PickPoint,
  direction: PickPoint,
  candidates: readonly KnowledgeCandidate[],
  occluders: readonly SceneAabb[],
): string | null {
  let nearestThread: string | null = null;
  let nearestT = Infinity;
  for (const candidate of candidates) {
    const t = segmentAabbT(origin, direction, candidate.bounds);
    if (t !== null && t < nearestT) {
      nearestT = t;
      nearestThread = candidate.threadId;
    }
  }
  if (nearestThread === null) {
    return null;
  }

  for (const occluder of occluders) {
    const t = segmentAabbT(origin, direction, occluder);
    if (t !== null && t < nearestT) {
      return null;
    }
  }
  return nearestThread;
}
