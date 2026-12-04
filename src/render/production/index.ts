/**
 * `?city2` production page entry.
 *
 * Query:
 *   source=auto|production|place|c2   plan source (default auto)
 *   light=neutral|warm               material/lighting state (default warm)
 *   view=gameplay|topdown            opening camera (default gameplay)
 *   clearance=off                    disable the camera clearance policy
 *
 * Publishes `window.nocityCity2` for the capture harness and future real-flow
 * wiring. The note UI is not mounted on this route.
 */
import type { CameraAnchor, PlanSource, SceneStats } from './contract';
import { createProductionScene, publishOccupiedSite } from './scene';
import type { ProductionSceneHandle } from './scene';
import { previewPresetFor } from './performance/presets';
import type { ProductionRenderSettings } from './performance/presets';
import type { SliceLight } from '../slice/c2/contract';

export interface City2Api {
  ready: boolean;
  deviceType: string;
  source: 'production' | 'place' | 'c2';
  show(anchorId: string): Promise<void>;
  /** Review-only: jump to an arbitrary orbit pose through the clearance guard. */
  setReviewPose(pose: CameraAnchor): Promise<void>;
  cameraState(): CameraAnchor | null;
  anchors(): string[];
  stats(): SceneStats;
  clearance(): { enabled: boolean; volumes: number; clear: boolean; adjusted: boolean };
  /** Reversible `?preset=` preview state, or `null` on unflagged/C2/place routes. */
  preset(): { readonly id: string; readonly settings: ProductionRenderSettings } | null;
  /** Live render settings regardless of flag, or `null` on the C2 slice shim. */
  renderSettings(): ProductionRenderSettings | null;
  publishOccupiedSite(site: Parameters<ProductionSceneHandle['publishOccupiedSite']>[0]): Promise<boolean>;
}

function readChoice<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(name);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export async function createProductionPage(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const source = readChoice<PlanSource>(params, 'source', ['auto', 'production', 'place', 'c2'], 'auto');
  const light = readChoice<SliceLight>(params, 'light', ['neutral', 'warm'], 'warm');
  const view = readChoice<'gameplay' | 'topdown'>(params, 'view', ['gameplay', 'topdown'], 'gameplay');
  const clearance = params.get('clearance') !== 'off';
  // Preview flag: only `source=production` may select a preset; other sources
  // resolve to `null` and keep the shipped rendering exactly.
  const preset = previewPresetFor(source, params.get('preset'));

  // The route never mounts the note UI; hide the containers so a capture never
  // picks up UI text.
  const thoughtRoot = document.querySelector<HTMLElement>('#thought-capture');
  if (thoughtRoot !== null) thoughtRoot.style.display = 'none';
  const statusRoot = document.querySelector<HTMLElement>('#status');
  if (statusRoot !== null) statusRoot.style.display = 'none';

  // `source=c2` mounts the C2 slice itself: C2 architecture, environment,
  // ground, vegetation and lighting exactly. This is the component proof, not
  // the production integration.
  if (source === 'c2') {
    return mountC2Slice(canvas, light);
  }

  const handle = await createProductionScene(
    canvas,
    preset === null ? { source, light, view, clearance } : { source, light, view, clearance, preset },
  );

  let ready = false;
  const api: City2Api = {
    get ready() {
      return ready;
    },
    deviceType: handle.deviceType,
    source: handle.source,
    show: async (anchorId: string): Promise<void> => {
      if (!handle.anchors().includes(anchorId)) {
        console.warn(`nocityCity2: unknown anchor "${anchorId}"`);
        return;
      }
      await handle.showAnchor(anchorId);
    },
    setReviewPose: async (pose: CameraAnchor): Promise<void> => {
      await handle.setReviewPose(pose);
    },
    cameraState: () => handle.cameraState(),
    anchors: () => handle.anchors(),
    stats: () => handle.stats(),
    clearance: () => handle.clearance(),
    preset: () => handle.presetState(),
    renderSettings: () => handle.renderSettings(),
    publishOccupiedSite: (site) => publishOccupiedSite(handle, site),
  };
  (window as unknown as { nocityCity2: City2Api }).nocityCity2 = api;

  await handle.ready;
  await nextFrame();
  ready = true;
  return { deviceType: handle.deviceType };
}

/** Minimal `?city2&source=c2` API over the C2 slice's own handle. */
async function mountC2Slice(canvas: HTMLCanvasElement, light: SliceLight): Promise<{ deviceType: string }> {
  const { createSliceC2 } = await import('../slice/c2/index');
  const handle = await createSliceC2(canvas, light);

  const readStats = (): SceneStats => {
    let perf: { drawCalls?: number; triangles?: number; lights?: number } = {};
    try {
      const raw = canvas.dataset.c2Stats;
      if (raw) perf = JSON.parse(raw) as typeof perf;
    } catch {
      // Fall through with the empty estimate; the dataset is diagnostic only.
    }
    return {
      source: 'c2',
      buildings: 0,
      boxes: 0,
      meshes: 0,
      drawCalls: perf.drawCalls ?? 0,
      triangles: perf.triangles ?? 0,
      lights: perf.lights ?? 0,
      volumes: 0,
      siteVolumes: 0,
      poseClear: true,
      clearance: false,
    };
  };

  let ready = false;
  const api: City2Api = {
    get ready() {
      return ready;
    },
    deviceType: handle.deviceType,
    source: 'c2',
    show: async (anchorId: string): Promise<void> => {
      // The slice exposes one fixed review camera; the shim has no anchors.
      if (anchorId !== 'gameplay') console.warn(`nocityCity2: c2 source has no anchor "${anchorId}"`);
    },
    setReviewPose: async (): Promise<void> => {
      // The slice exposes one fixed review camera; the shim has no orbit pose.
      console.warn('nocityCity2: c2 source has no review pose');
    },
    cameraState: () => null,
    anchors: () => ['gameplay'],
    stats: readStats,
    clearance: () => ({ enabled: false, volumes: 0, clear: true, adjusted: false }),
    preset: () => null,
    renderSettings: () => null,
    publishOccupiedSite: async () => true,
  };
  (window as unknown as { nocityCity2: City2Api }).nocityCity2 = api;

  await handle.ready;
  await nextFrame();
  ready = true;
  return { deviceType: handle.deviceType };
}
