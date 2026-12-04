/**
 * Entry of the focused slice feasibility page (`/nocity/slice.html`).
 *
 * The page renders exactly one approach (A, B, C, C2) under one light state
 * (neutral, warm). Each approach owns its own module under `src/render/slice/`,
 * so A, B, and C land independently: the module is imported lazily with a
 * per-approach dynamic import, and a missing or broken module rejects only that
 * page's `ready` promise. It never prevents the other approaches from loading.
 *
 * URL: `?approach=A|B|C|C2&light=neutral|warm&device=webgl2|webgpu`. The device
 * switch is read by `Stage.create` through `devSwitches.ts`; this entry does not
 * need to forward it.
 *
 * `window.nocitySlice` is assigned before the module loads so the capture tool
 * can wait on it:
 *
 *   window.nocitySlice = {
 *     ready: Promise<void>;
 *     sceneReady: boolean;
 *     renderedFrames: number;
 *     deviceType: string;
 *     approach: 'A' | 'B' | 'C' | 'C2';
 *     light: 'neutral' | 'warm';
 *     cameras: string[];
 *     showCamera(name: string): Promise<void>;
 *     view: string;
 *   };
 *
 * `sceneReady` becomes true only after the module's `ready` (its assets and
 * scene modules settled) and two further rendered frames, so the light, time,
 * and textures of the last change have reached the screen. A camera switch runs
 * through the optional `SliceHandle.showCamera` hook and repeats the same
 * two-frame rule. Approaches without camera support report `['default']` and a
 * `showCamera('default')` no-op.
 *
 * On failure `ready` rejects with a message that names the approach and, for a
 * module that cannot be loaded, says `module missing` so the capture report can
 * skip it. The same message is logged with `console.error` and recorded in
 * `<html data-slice-error>`. There is no visible UI.
 */

type Approach = 'A' | 'B' | 'C' | 'C2';
type Light = 'neutral' | 'warm';

/** The module contract of `src/render/slice/{a,b,c,c2}.ts`. */
interface SliceHandle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
  /** Cameras the approach supports; absent means only `default`. */
  cameras?: readonly string[];
  /** Switches the pose; the entry re-runs the two-frame settle after it settles. */
  showCamera?: (name: string) => void | Promise<void>;
}

interface SliceModule {
  createSlice?: (canvas: HTMLCanvasElement, light: Light) => Promise<SliceHandle>;
}

/** The `window.nocitySlice` contract. */
interface SliceApi {
  ready: Promise<void>;
  sceneReady: boolean;
  renderedFrames: number;
  deviceType: string;
  approach: Approach;
  light: Light;
  cameras: string[];
  showCamera(name: string): Promise<void>;
  /** The camera view requested through `?view=` (C2); `default` elsewhere. */
  view: string;
}

declare global {
  interface Window {
    nocitySlice?: SliceApi;
  }
}

/** Approach to module file name. The modules are owned by other implementers. */
const MODULE_FILES: Record<Approach, string> = { A: 'a', B: 'b', C: 'c', C2: 'c2' };

function readApproach(params: URLSearchParams): Approach {
  const value = (params.get('approach') ?? 'A').toUpperCase();
  if (value === 'A' || value === 'B' || value === 'C') return value;
  if (value === 'C2') return 'C2';
  throw new Error(`slice approach "${value}" is not one of A, B, C, C2`);
}

function readLight(params: URLSearchParams): Light {
  const value = params.get('light') ?? 'neutral';
  if (value === 'neutral' || value === 'warm') return value;
  throw new Error(`slice light "${value}" is not one of neutral, warm`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const params = new URLSearchParams(window.location.search);
const approach = readApproach(params);
const light = readLight(params);
const view = params.get('view') ?? 'default';

// Every rendered frame, counted from the first paint. The capture tool reads
// this to prove the scene advanced after the last change.
let renderedFrames = 0;
function countFrame(): void {
  renderedFrames += 1;
  requestAnimationFrame(countFrame);
}
requestAnimationFrame(countFrame);

/** Resolves after `count` further rendered frames. */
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

let sceneReady = false;
let deviceType = 'unknown';
let supportedCameras: string[] = ['default'];
let activeHandle: SliceHandle | null = null;

let resolveReady!: () => void;
let rejectReady!: (error: unknown) => void;
const ready = new Promise<void>((resolve, reject) => {
  resolveReady = resolve;
  rejectReady = reject;
});
// The capture tool inspects the rejection. This handler stops the browser from
// also reporting the same rejection as unhandled; the exposed promise still
// rejects for every consumer.
void ready.catch(() => undefined);

async function showCamera(name: string): Promise<void> {
  if (!supportedCameras.includes(name)) {
    console.warn(`slice approach ${approach}: unknown camera "${name}"; has ${supportedCameras.join(', ')}`);
    return;
  }
  const handle = activeHandle;
  if (!handle) throw new Error(`slice approach ${approach}: showCamera("${name}") called before the scene is mounted`);
  sceneReady = false;
  try {
    await handle.showCamera?.(name);
  } finally {
    await waitFrames(2);
    sceneReady = true;
    document.documentElement.dataset.sliceSceneReady = 'true';
  }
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
  approach,
  light,
  get cameras(): string[] {
    return supportedCameras;
  },
  showCamera,
  view,
} satisfies SliceApi;
window.nocitySlice = api;

function fail(error: Error): void {
  document.documentElement.dataset.sliceError = error.message;
  console.error(error);
  rejectReady(error);
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  if (!canvas) throw new Error('slice page is missing the #city canvas');

  const file = MODULE_FILES[approach];
  // A computed URL with `@vite-ignore` keeps Vite from eagerly resolving all
  // modules. Each approach page loads only its own file, so a module that does
  // not exist yet cannot break the page of an approach that does.
  // Do not use `new URL(..., import.meta.url)`: Vite rewrites that pattern as a
  // static asset reference and would replace this dynamic path with `undefined`.
  const entryUrl = import.meta.url;
  const moduleUrl = `${entryUrl.slice(0, entryUrl.lastIndexOf('/') + 1)}render/slice/${file}.ts`;

  // Preflight distinguishes a module that does not exist yet (404, the runner
  // skips it) from one that exists but fails to transform or execute (reported
  // as a failure, so a broken approach is never silently skipped).
  const source = await fetch(moduleUrl, { cache: 'no-store', headers: { accept: 'text/javascript' } }).catch(
    () => null,
  );
  if (source?.status === 404) {
    throw new Error(`slice approach ${approach} module missing: src/render/slice/${file}.ts does not exist`);
  }

  let module: SliceModule;
  try {
    module = (await import(/* @vite-ignore */ moduleUrl)) as SliceModule;
  } catch (error) {
    const hint = source && !source.ok ? ` (source responded HTTP ${source.status})` : '';
    throw new Error(
      `slice approach ${approach} failed: src/render/slice/${file}.ts could not load${hint}: ${messageOf(error)}`,
    );
  }

  const createSlice = module.createSlice;
  if (typeof createSlice !== 'function') {
    throw new Error(`slice approach ${approach} failed: src/render/slice/${file}.ts does not export createSlice`);
  }

  let handle: SliceHandle;
  try {
    handle = await createSlice(canvas, light);
  } catch (error) {
    throw new Error(`slice approach ${approach} failed: ${messageOf(error)}`);
  }

  activeHandle = handle;
  deviceType = handle.deviceType;
  supportedCameras =
    handle.cameras && handle.cameras.length > 0
      ? [...handle.cameras]
      : approach === 'C2'
        ? ['gameplay', 'topdown']
        : ['default'];
  window.addEventListener('pagehide', () => handle.dispose(), { once: true });

  // The module resolves after its assets and scene modules settled; two more
  // frames put the applied light/time on screen before the capture may read.
  await handle.ready;
  await waitFrames(2);
  sceneReady = true;
  document.documentElement.dataset.sliceReady = 'true';
  document.documentElement.dataset.sliceSceneReady = 'true';
  resolveReady();
}

void boot().catch((error: unknown) => fail(error instanceof Error ? error : new Error(messageOf(error))));

export {};
