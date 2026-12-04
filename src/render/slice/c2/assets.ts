/**
 * C2 props: B's curated CC0 set, reused read-only.
 *
 * The four GLBs under `public/slice-assets/poly/` are the Poly Pizza /
 * Quaternius props validated by approach B. C2 does not own them and does not
 * re-scale or retexture them here: it only loads, caches, and hands out clones.
 * Provenance, licence, and per-file notes live in
 * `/tmp/opencode/visual-reset/feasibility-b-attribution.md`.
 *
 * Loading never throws. A missing file, a loader without the glTF handlers, or
 * a stalled fetch resolves to `null` after `LOAD_TIMEOUT_MS`, and the scene
 * modules fall back to procedural props so a capture cannot hang on assets.
 */
import type { AppBase, Entity } from 'playcanvas';
import { SLICE_ASSETS, loadSliceAsset } from '../bAssets';
import type { C2AssetKey, C2Assets } from './contract';

/** Whole-set budget; the per-asset loader has its own, longer, guard. */
const LOAD_TIMEOUT_MS = 20_000;

const KEYS: readonly C2AssetKey[] = ['tree', 'lamp', 'table', 'chair'];

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`C2 prop set did not load within ${ms} ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * Loads the four shared props once and returns a clone source.
 *
 * Each call to `clone()` is a fresh entity in its own hierarchy, so one prop can
 * appear several times and each instance can be freely placed. Materials and
 * meshes are still shared between clones, which is what keeps the slice within
 * its draw-call budget.
 */
export async function loadC2Assets(app: AppBase): Promise<C2Assets | null> {
  try {
    const loaded = await withTimeout(
      Promise.all(KEYS.map((key) => loadSliceAsset(app, SLICE_ASSETS[key]))),
      LOAD_TIMEOUT_MS,
    );
    const sources = new Map<C2AssetKey, Entity>();
    KEYS.forEach((key, index) => sources.set(key, loaded[index]!));
    return {
      loaded: true,
      clone(key: C2AssetKey): Entity {
        const source = sources.get(key);
        if (!source) throw new Error(`C2 prop "${key}" is not loaded`);
        return source.clone();
      },
    };
  } catch (error) {
    console.warn(
      `slice-c2: CC0 props unavailable, using procedural fallback: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}
