import './style.css';
import { markdownStore } from './storage/markdownStore';
import { mountThoughtCapture } from './ui/thoughtCapture';
import type { ThoughtCaptureController } from './ui/thoughtCapture';

/** Entry IDs come from the browser; hex bytes are a fallback when `randomUUID` is unavailable. */
function newEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Mounts the note UI. It runs before any renderer import, so the capture flow
 * is usable while graphics are slow, unavailable, or fail to load entirely.
 *
 * `continuation` is an explicit mounting option: only the live preview passes
 * `true`, so the primary page reader keeps its existing controls.
 */
function mountNotes(continuation: boolean): ThoughtCaptureController | null {
  const root = document.querySelector<HTMLElement>('#thought-capture');
  if (!root) {
    console.error('Missing #thought-capture element in index.html');
    return null;
  }
  return mountThoughtCapture(root, {
    store: markdownStore,
    now: () => new Date().toISOString(),
    createId: newEntryId,
    continuation,
  });
}

async function main(): Promise<void> {
  // `?gallery` shows every building kit module for review instead of the city.
  // `?bench` shows a Benchmark_City for the Benchmark_Tool, without any overlay.
  // `?blockout` shows the review-only city-renderer blockout.
  // `?place` renders the production scene with review fixtures and anchors.
  // `?city2` renders the C2-hybrid production district behind a flag.
  // `?city2&live` runs the real note flow on the production scene.
  // Other review routes keep their precedence and do not mount the note UI;
  // only the primary page and `?city2&live` mount it.
  const params = new URLSearchParams(window.location.search);
  const showGallery = params.has('gallery');
  const showBench = !showGallery && params.has('bench');
  const showBlockout = !showGallery && !showBench && params.has('blockout');
  const showPlace = !showGallery && !showBench && !showBlockout && params.has('place');
  const showCity2 = !showGallery && !showBench && !showBlockout && !showPlace && params.has('city2');
  const showCity2Live = showCity2 && params.has('live');
  const showPrimary = !showGallery && !showBench && !showBlockout && !showPlace && !showCity2;

  const thoughts = showPrimary || showCity2Live ? mountNotes(showCity2Live) : null;

  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  const status = document.querySelector<HTMLElement>('#status');
  if (!canvas || !status) {
    console.error('Missing #city canvas or #status element in index.html');
    return;
  }

  try {
    if (showBench) {
      // Renderer modules load lazily so a renderer module failure cannot stop
      // the note UI from mounting on the primary page.
      const { createBenchPage } = await import('./render/bench/benchPage');
      await createBenchPage(canvas);
      return;
    }
    if (showGallery) {
      const { createGallery } = await import('./render/gallery');
      const { deviceType } = await createGallery(canvas);
      status.textContent = `Gallery · ${deviceType}`;
      return;
    }
    if (showBlockout) {
      const { createCityBlockout } = await import('./render/cityBlockout');
      const { deviceType } = await createCityBlockout(canvas);
      status.textContent = `Blockout · ${deviceType}`;
      return;
    }
    if (showPlace) {
      // The review route mounts the production scene, not the legacy blockout.
      const { createPlaceReview } = await import('./render/place/placeReview');
      const { deviceType } = await createPlaceReview(canvas);
      status.textContent = `Place · ${deviceType}`;
      return;
    }
    if (showCity2) {
      if (showCity2Live) {
        if (thoughts !== null) {
          // Real note flow: the existing note UI and the production scene on one
          // page, with saved threads claiming the production note sites.
          status.classList.add('notes-status');
          const { createProductionLivePage } = await import('./render/production/live');
          const { deviceType } = await createProductionLivePage(canvas, {
            thoughts,
            store: markdownStore,
            onStatus: (text) => {
              status.textContent = text;
            },
          });
          // The live page reports its own note/site status; keep a device line as
          // a fallback when it could not report one.
          if (status.textContent === '') {
            status.textContent = `Production live · ${deviceType}`;
          }
          return;
        }
        // The note UI failed to mount; keep the fixed preview usable and say so
        // instead of crashing.
        const { createProductionPage } = await import('./render/production');
        const { deviceType } = await createProductionPage(canvas);
        // `createProductionPage` hides the status line; restore it so this
        // fallback message is actually readable.
        status.style.display = '';
        status.classList.add('notes-status');
        status.textContent = `Production live notes unavailable · ${deviceType}`;
        return;
      }
      // Behind-flag C2-hybrid production district; the primary page is untouched.
      const { createProductionPage } = await import('./render/production');
      const { deviceType } = await createProductionPage(canvas);
      status.textContent = `Production · ${deviceType}`;
      return;
    }
    // The primary page loads its note-derived city independently of the note
    // UI. The note UI is already mounted above, so capture and reading keep
    // working if this module or the graphics device fails to initialize.
    status.classList.add('notes-status');
    const { createCityScene } = await import('./render/cityScene');
    await createCityScene(canvas, {
      store: markdownStore,
      thoughts: thoughts ?? null,
      onStatus: (text) => {
        status.textContent = text;
      },
    });
  } catch (error) {
    console.error(error);
    if (showPrimary) {
      // Keep the explanation readable above the notes panel on the primary
      // route. Gallery, benchmark, and blockout keep their existing failure status.
      status.classList.add('notes-status-failure');
      status.textContent = '3D view unavailable — your notes still work.';
    } else {
      status.textContent = 'Nocity needs a browser with WebGPU or WebGL 2.';
    }
  }
}

void main();
