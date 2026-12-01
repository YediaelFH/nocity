/**
 * Pure rules behind `batching.ts` (render-pipeline design, "Batching"):
 * the batch group size and names, the detail level for a camera distance and
 * tier, which entities stay unbatched, and the batch split check.
 *
 * Pure: no PlayCanvas, no DOM.
 */
import type { DetailLevel } from '../core/kit';
import { BLOCK_X, BLOCK_Z, STREET } from './layout';
import type { TierSettings } from './tiers';

export type { DetailLevel } from '../core/kit';

/** Both detail levels, in the order their batch groups are created. */
export const DETAIL_LEVELS: readonly DetailLevel[] = ['high', 'low'];

/**
 * The level of a batch group: one detail level; `shared` for a district's
 * ground and props, which look the same at both detail levels and are always
 * shown; or `close-up` for small props shown only when the camera is close.
 *
 * Close-up props are batched too, although they toggle: the engine compiles a
 * separate shader variant for batched meshes, so an unbatched mesh that shares
 * a material with batched ones would compile a new shader the first time it
 * appears.
 */
export type BatchLevel = DetailLevel | 'shared' | 'close-up';

/** Every batch group level of a district, in creation order. */
export const BATCH_LEVELS: readonly BatchLevel[] = [...DETAIL_LEVELS, 'shared', 'close-up'];

/** Camera distance below which close-up props are shown. */
export const CLOSE_UP_DISTANCE = 32;

/** Whether the batch groups of a level are shown at a detail level, with or without close-up props. */
export function levelShown(level: BatchLevel, detail: DetailLevel, closeUp: boolean): boolean {
  if (level === 'shared') return true;
  if (level === 'close-up') return closeUp;
  return level === detail;
}

/**
 * `maxAabbSize` of a district batch group: the district block plus a street on
 * each side, along its longer edge. The engine starts a new batch when the
 * merged bounds would exceed half of it from the center on any axis, so all
 * of one district's meshes of one material fit in one batch.
 */
export const DISTRICT_BATCH_SIZE = Math.max(BLOCK_X, BLOCK_Z) + 2 * STREET;

/** Name of the batch group of one district and level. */
export function batchGroupName(district: string, level: BatchLevel): string {
  return `district:${district}:${level}`;
}

/**
 * The detail level shown at a camera distance on a tier: low from
 * `lowDetailFromDistance` on (never on High, where it is `Infinity`).
 */
export function detailFor(tier: Pick<TierSettings, 'lowDetailFromDistance'>, cameraDistance: number): DetailLevel {
  return cameraDistance >= tier.lowDetailFromDistance ? 'low' : 'high';
}

/**
 * Entities that keep their own draw calls: title signs (one material per
 * building, with a per-instance pulse phase), blob shadows, puddles, the
 * scene-wide street plane, decals and pooled lights (`lamps`, `pool-*`), and
 * rain. Matching is by entity name, and a match excludes the whole subtree.
 */
export function isUnbatched(name: string): boolean {
  return (
    name.endsWith(':sign') ||
    name === 'fake-shadow' ||
    name.startsWith('puddle') ||
    name === 'ground:street' ||
    name === 'lamps' ||
    name.startsWith('pool-') ||
    name === 'rain'
  );
}

/** Items that occur more than once, each listed once, in order of first repeat. */
export function duplicates<T>(items: readonly T[]): T[] {
  const seen = new Set<T>();
  const repeated = new Set<T>();
  for (const item of items) {
    if (seen.has(item)) repeated.add(item);
    else seen.add(item);
  }
  return [...repeated];
}
