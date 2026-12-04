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
 */
function mountNotes(): ThoughtCaptureController | null {
  const root = document.querySelector<HTMLElement>('#thought-capture');
  if (!root) {
    console.error('Missing #thought-capture element in index.html');
    return null;
  }
  return mountThoughtCapture(root, {
    store: markdownStore,
    now: () => new Date().toISOString(),
    createId: newEntryId,
  });
}

async function main(): Promise<void> {
  // `?gallery` shows every building kit module for review instead of the city.
  // `?bench` shows a Benchmark_City for the Benchmark_Tool, without any overlay.
  // `?blockout` shows the review-only city-renderer blockout.
  // `?place` renders the production scene with review fixtures and anchors.
  // `?city2` renders the C2-hybrid production district behind a flag.
  // All review routes keep their existing precedence and do not mount the note UI.
  const params = new URLSearchParams(window.location.search);
  const showGallery = params.has('gallery');
  const showBench = !showGallery && params.has('bench');
  const showBlockout = !showGallery && !showBench && params.has('blockout');
  const showPlace = !showGallery && !showBench && !showBlockout && params.has('place');
  const showCity2 = !showGallery && !showBench && !showBlockout && !showPlace && params.has('city2');
  const showPrimary = !showGallery && !showBench && !showBlockout && !showPlace && !showCity2;

  const thoughts = showPrimary ? mountNotes() : null;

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
