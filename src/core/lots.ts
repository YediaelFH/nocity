import { createdTime } from './entry';
import type { Lot } from './entry';
import type { Thread } from './reduce';
import { areaCoordSpiral, areaSpiralTiles, spiral } from './spiral';

/** The resolved tile of one thread. */
export interface LotAssignment {
  thread: string;
  lot: Lot;
}

/** A District_Area coordinate `(a, b)`. */
type AreaCoord = readonly [number, number];

/** A thread with a start entry, with the values the resolver reads from it. */
interface PlacedThread {
  thread: string;
  time: number;
  district: string;
  lot: Lot | undefined;
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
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

/** Placement_Order: start entry Created_Time ascending, then `thread` ascending. */
function comparePlacement(a: PlacedThread, b: PlacedThread): number {
  if (a.time !== b.time) {
    return a.time < b.time ? -1 : 1;
  }
  return compareStrings(a.thread, b.thread);
}

/**
 * Assigns a Lot to every thread that has a start entry and returns one
 * assignment per such thread, in Placement_Order. Waiting threads are skipped
 * and claim no tiles (Requirement 5.2). The input is not mutated.
 *
 * Threads are placed one at a time in Placement_Order: an explicit lot is kept
 * when free and otherwise moved along a spiral around it; a thread without a lot
 * gets the first free tile in its district's areas.
 */
export function resolveLots(threads: readonly Thread[]): LotAssignment[] {
  const order: PlacedThread[] = [];
  for (const thread of threads) {
    const start = thread.startEntry;
    if (start === undefined) {
      continue;
    }
    order.push({
      thread: thread.thread,
      time: createdTime(start),
      // A start entry always has a district after parsing; '' is a defensive fallback.
      district: thread.district ?? '',
      lot: start.lot,
    });
  }
  order.sort(comparePlacement);

  /** Tile key "x,y" -> owning thread id. */
  const occupied = new Map<string, string>();
  /** District -> claimed areas, in claim order. */
  const claimedAreas = new Map<string, AreaCoord[]>();
  /** Area keys "a,b" claimed by any district. */
  const claimedAreaKeys = new Set<string>();
  /** Thread id -> resolved lot. */
  const resolved = new Map<string, Lot>();

  const isFree = (x: number, y: number): boolean => !occupied.has(tileKey(x, y));
  const occupy = (thread: string, x: number, y: number): void => {
    occupied.set(tileKey(x, y), thread);
    resolved.set(thread, [x, y]);
  };
  const firstFreeInArea = (a: number, b: number): Lot | undefined =>
    areaSpiralTiles(a, b).find(([x, y]) => isFree(x, y));

  /**
   * Claims the first Unclaimed_District_Area in Spiral_Order for `district`.
   * With `needsFreeTile`, areas without a Free_Tile are skipped (Requirement 5.7);
   * the first claim of a district takes the first unclaimed area (Requirement 5.3).
   */
  const claimNextArea = (district: string, needsFreeTile: boolean): AreaCoord => {
    for (const [a, b] of areaCoordSpiral()) {
      const key = tileKey(a, b);
      if (claimedAreaKeys.has(key)) {
        continue;
      }
      if (needsFreeTile && firstFreeInArea(a, b) === undefined) {
        continue;
      }
      claimedAreaKeys.add(key);
      const area: AreaCoord = [a, b];
      const list = claimedAreas.get(district);
      if (list === undefined) {
        claimedAreas.set(district, [area]);
      } else {
        list.push(area);
      }
      return area;
    }
    // areaCoordSpiral() is infinite and only finitely many areas are claimed or full.
    throw new Error('unreachable: area spiral ended');
  };

  // Single pass in Placement_Order (decision #22). Every decision depends only on
  // threads processed earlier, so adding a strictly later thread changes no
  // earlier result.
  for (const item of order) {
    // Every processed thread ensures its district has an area, including a
    // thread that keeps its explicit lot (Requirement 5.3).
    if (!claimedAreas.has(item.district)) {
      claimNextArea(item.district, false);
    }

    if (item.lot !== undefined) {
      const [lx, ly] = item.lot;
      if (isFree(lx, ly)) {
        occupy(item.thread, lx, ly);
        continue;
      }
      // The tile is held by an earlier thread in Placement_Order (earliest start
      // Created_Time, ties by smallest thread id), so that thread wins and this
      // one moves to the first Free_Tile in Spiral_Order around the claimed tile
      // (decision #19, Requirement 5.5).
      for (const [x, y] of spiral(lx, ly)) {
        if (isFree(x, y)) {
          occupy(item.thread, x, y);
          break;
        }
      }
      continue;
    }

    // No lot: first Free_Tile of the earliest-claimed area that has one (5.6),
    // otherwise claim the next unclaimed area that has a Free_Tile (5.7).
    let tile: Lot | undefined;
    for (const [a, b] of claimedAreas.get(item.district) ?? []) {
      tile = firstFreeInArea(a, b);
      if (tile !== undefined) {
        break;
      }
    }
    if (tile === undefined) {
      const [a, b] = claimNextArea(item.district, true);
      tile = firstFreeInArea(a, b);
    }
    if (tile === undefined) {
      throw new Error('unreachable: claimed area has no free tile');
    }
    occupy(item.thread, tile[0], tile[1]);
  }

  return order.map((item) => {
    const lot = resolved.get(item.thread);
    if (lot === undefined) {
      throw new Error(`unreachable: no lot resolved for thread ${item.thread}`);
    }
    return { thread: item.thread, lot };
  });
}
