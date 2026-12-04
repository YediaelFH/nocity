/**
 * Entry for the temporary district review page.
 *
 * URL: `review.html?anchor=<id>&light=neutral|warm&device=webgl2`. `device` is
 * read by `Stage.create` through `devSwitches.ts`; this entry does not forward
 * it. The page exposes `window.nocityComposition` before boot so a capture tool
 * can wait on `ready` and then on two more rendered frames.
 */
import { createReviewScene } from './review-scene';
import type { ReviewLight, ReviewSceneHandle } from './review-scene';

interface CompositionApi {
  ready: Promise<void>;
  sceneReady: boolean;
  renderedFrames: number;
  deviceType: string;
  anchors: string[];
  showAnchor(id: string): Promise<void>;
  view: string;
}

declare global {
  interface Window {
    nocityComposition?: CompositionApi;
  }
}

function readLight(params: URLSearchParams): ReviewLight {
  return params.get('light') === 'neutral' ? 'neutral' : 'warm';
}

let renderedFrames = 0;
function countFrame(): void {
  renderedFrames += 1;
  requestAnimationFrame(countFrame);
}
requestAnimationFrame(countFrame);

function waitFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let seen = 0;
    const step = () => {
      seen += 1;
      if (seen >= count) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

const params = new URLSearchParams(window.location.search);
const anchor = params.get('anchor') ?? 'street';
const light = readLight(params);

let sceneReady = false;
let deviceType = 'unknown';
let supportedAnchors: string[] = [];
let handle: ReviewSceneHandle | null = null;

let resolveReady!: () => void;
let rejectReady!: (error: unknown) => void;
const ready = new Promise<void>((resolve, reject) => {
  resolveReady = resolve;
  rejectReady = reject;
});
// The capture tool inspects the rejection; this handler keeps the browser from
// also reporting the same rejection as unhandled.
void ready.catch(() => undefined);

async function showAnchor(id: string): Promise<void> {
  if (!supportedAnchors.includes(id)) {
    console.warn(`nocity-composition: unknown anchor "${id}"; has ${supportedAnchors.join(', ')}`);
    return;
  }
  const active = handle;
  if (!active) throw new Error(`nocity-composition: showAnchor("${id}") called before the scene is mounted`);
  sceneReady = false;
  active.showAnchor(id);
  await waitFrames(2);
  sceneReady = true;
  document.documentElement.dataset.compositionSceneReady = 'true';
}

const api = {
  ready,
  get sceneReady(): boolean {
    return sceneReady;
  },
  get renderedFrames(): number {
    return renderedFrames;
  },
  get deviceType(): string {
    return deviceType;
  },
  get anchors(): string[] {
    return supportedAnchors;
  },
  showAnchor,
  view: anchor,
} satisfies CompositionApi;
window.nocityComposition = api;

function fail(error: Error): void {
  document.documentElement.dataset.compositionError = error.message;
  console.error(error);
  rejectReady(error);
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  if (!canvas) throw new Error('composition review page is missing the #city canvas');

  handle = await createReviewScene(canvas, { light, anchor });
  deviceType = handle.deviceType;
  supportedAnchors = [...handle.anchors];
  window.addEventListener('pagehide', () => handle?.dispose(), { once: true });

  await handle.ready;
  await waitFrames(2);
  sceneReady = true;
  document.documentElement.dataset.compositionReady = 'true';
  document.documentElement.dataset.compositionSceneReady = 'true';
  resolveReady();
}

void boot().catch((error: unknown) => fail(error instanceof Error ? error : new Error(String(error))));

export {};
