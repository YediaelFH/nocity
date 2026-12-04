import './style.css';
import { PRODUCTION_ROOT_ENABLED, resolveRoute } from './routing';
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
 * `continuation` is an explicit mounting option: only the live production
 * routes pass `true`, so the primary page reader keeps its existing controls.
 */
function mountNotes(continuation: boolean): ThoughtCaptureController | null {
  const root = document.querySelector<HTMLElement>('#thought-capture');
  if (!root) {
    console.error('Missing #thought-capture element in index.html');
    return null;
  }
  // Only the live production routes opt into the bottom-left desktop sheet, so
  // their opening gameplay view stays visible; the primary page keeps the
  // original full-height left column.
  root.classList.toggle('notes-live-preview', continuation);
  return mountThoughtCapture(root, {
    store: markdownStore,
    now: () => new Date().toISOString(),
    createId: newEntryId,
    continuation,
  });
}

async function main(): Promise<void> {
  // Query precedence lives in `resolveRoute`: gallery, bench, blockout, place,
  // legacy, city2 (+live), then the root. Other review routes keep their
  // precedence and do not mount the note UI; only the primary page and the
  // live production routes mount it.
  const route = resolveRoute(window.location.search, PRODUCTION_ROOT_ENABLED);

  const mountsNotes =
    route.kind === 'primary' ||
    route.kind === 'legacy' ||
    route.kind === 'city2-live' ||
    route.kind === 'production-root';
  // `continuation: true` enables saved threads claiming production note sites.
  const continuation = route.kind === 'city2-live' || route.kind === 'production-root';
  const thoughts = mountsNotes ? mountNotes(continuation) : null;

  const canvas = document.querySelector<HTMLCanvasElement>('#city');
  const status = document.querySelector<HTMLElement>('#status');
  if (!canvas || !status) {
    console.error('Missing #city canvas or #status element in index.html');
    return;
  }

  try {
    switch (route.kind) {
      case 'bench': {
        // Renderer modules load lazily so a renderer module failure cannot stop
        // the note UI from mounting on the primary page.
        const { createBenchPage } = await import('./render/bench/benchPage');
        await createBenchPage(canvas);
        return;
      }
      case 'gallery': {
        const { createGallery } = await import('./render/gallery');
        const { deviceType } = await createGallery(canvas);
        status.textContent = `Gallery · ${deviceType}`;
        return;
      }
      case 'blockout': {
        const { createCityBlockout } = await import('./render/cityBlockout');
        const { deviceType } = await createCityBlockout(canvas);
        status.textContent = `Blockout · ${deviceType}`;
        return;
      }
      case 'place': {
        // The review route mounts the production scene, not the legacy blockout.
        const { createPlaceReview } = await import('./render/place/placeReview');
        const { deviceType } = await createPlaceReview(canvas);
        status.textContent = `Place · ${deviceType}`;
        return;
      }
      case 'city2':
      case 'city2-live':
      case 'production-root': {
        if (route.kind === 'city2') {
          // Behind-flag C2-hybrid production district; the primary page is untouched.
          const { createProductionPage } = await import('./render/production');
          const { deviceType } = await createProductionPage(canvas);
          status.textContent = `Production · ${deviceType}`;
          return;
        }
        // The promoted root reuses the exact `?city2&live` page and lifecycle.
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
      case 'primary':
      case 'legacy': {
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
        return;
      }
    }
  } catch (error) {
    console.error(error);
    if (route.kind === 'primary' || route.kind === 'legacy' || route.kind === 'production-root') {
      // Keep the explanation readable above the notes panel on the primary and
      // promoted-root routes. Gallery, benchmark, blockout, and place keep
      // their existing failure status.
      status.classList.add('notes-status-failure');
      status.textContent = '3D view unavailable — your notes still work.';
    } else {
      status.textContent = 'Nocity needs a browser with WebGPU or WebGL 2.';
    }
  }
}

void main();
