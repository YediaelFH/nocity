/**
 * Player view controls for the live preview (`?city2&live`).
 *
 * These tests stay on the scene-handle boundary: the offered anchors are
 * filtered from `anchors()`, every change is dispatched through `showAnchor`,
 * and the pressed state is published only after the guarded transition
 * settles. A competing click is ignored, and a failed transition keeps the
 * previous view with an error instead of claiming success.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { availableViews, createViewSelection, mountViewControls } from './views';
import type { ViewAnchorHandle } from './views';

interface Deferred {
  promise: Promise<void>;
  resolve(): void;
  reject(reason: unknown): void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeScene {
  handle: ViewAnchorHandle;
  calls: string[];
  pending: Deferred[];
}

function fakeScene(anchors: readonly string[]): FakeScene {
  const calls: string[] = [];
  const pending: Deferred[] = [];
  const handle: ViewAnchorHandle = {
    anchors: () => [...anchors],
    showAnchor: (id: string) => {
      calls.push(id);
      const next = deferred();
      pending.push(next);
      return next.promise;
    },
  };
  return { handle, calls, pending };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('availableViews', () => {
  it('offers only supported anchors in the offered order', () => {
    const views = availableViews(['gameplay', 'topdown', 'street', 'canal', 'opening', 'cafe', 'apartment']);

    expect(views.map((view) => view.id)).toEqual(['opening', 'street', 'canal']);
    expect(views.map((view) => view.label)).toEqual(['Opening', 'Street', 'Canal']);
  });

  it('keeps opening first and never offers the baseline gameplay or topdown anchors', () => {
    const views = availableViews(['topdown', 'gameplay', 'overview', 'opening', 'street', 'canal', 'plaza']);

    expect(views.map((view) => view.id)).toEqual(['opening', 'overview', 'street', 'canal', 'plaza']);
    expect(views.some((view) => view.id === 'gameplay' || view.id === 'topdown')).toBe(false);
  });

  it('returns an empty list when the handle supports none of the offered views', () => {
    expect(availableViews([])).toEqual([]);
    expect(availableViews(['gameplay', 'topdown', 'cafe'])).toEqual([]);
  });

  it('returns fresh copies so callers cannot mutate the offered table', () => {
    const first = availableViews(['street']);
    first[0]!.label = 'Mutated';

    expect(availableViews(['street'])[0]!.label).toBe('Street');
  });
});

describe('createViewSelection', () => {
  it('does not select the opening candidate on load', () => {
    const scene = fakeScene(['opening', 'street']);
    const selection = createViewSelection(scene.handle);

    expect(selection.state()).toMatchObject({ activeId: null, pendingId: null, error: null });
    expect(scene.calls).toEqual([]);
  });

  it('dispatches through the scene handle and publishes the view only after the guard settles', async () => {
    const scene = fakeScene(['opening', 'street', 'canal']);
    const selection = createViewSelection(scene.handle);

    const request = selection.select('street');

    expect(scene.calls).toEqual(['street']);
    expect(selection.state()).toMatchObject({ activeId: null, pendingId: 'street', error: null });

    scene.pending[0]!.resolve();

    await expect(request).resolves.toBe(true);
    expect(selection.state()).toMatchObject({ activeId: 'street', pendingId: null, error: null });
    expect(scene.calls).toEqual(['street']);
  });

  it('ignores an unsupported or unknown view without dispatching', async () => {
    const scene = fakeScene(['opening', 'street']);
    const selection = createViewSelection(scene.handle);

    await expect(selection.select('gameplay')).resolves.toBe(false);
    await expect(selection.select('nope')).resolves.toBe(false);

    expect(scene.calls).toEqual([]);
    expect(selection.state()).toMatchObject({ activeId: null, pendingId: null, error: null });
  });

  it('ignores a competing click while a guarded transition is pending', async () => {
    const scene = fakeScene(['opening', 'street', 'canal']);
    const selection = createViewSelection(scene.handle);

    const first = selection.select('street');
    await expect(selection.select('canal')).resolves.toBe(false);

    expect(scene.calls).toEqual(['street']);

    scene.pending[0]!.resolve();
    await expect(first).resolves.toBe(true);
    expect(selection.state()).toMatchObject({ activeId: 'street', pendingId: null });

    // After the transition settles, the next view is accepted normally.
    const second = selection.select('canal');
    expect(scene.calls).toEqual(['street', 'canal']);
    scene.pending[1]!.resolve();
    await expect(second).resolves.toBe(true);
    expect(selection.state().activeId).toBe('canal');
  });

  it('keeps the previous view and reports a failed transition', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const scene = fakeScene(['opening', 'street']);
    const selection = createViewSelection(scene.handle);

    const opening = selection.select('opening');
    scene.pending[0]!.resolve();
    await opening;

    const failing = selection.select('street');
    scene.pending[1]!.reject(new Error('context lost'));

    await expect(failing).resolves.toBe(false);
    expect(selection.state()).toMatchObject({
      activeId: 'opening',
      pendingId: null,
      error: 'Could not show the street view. Try again.',
    });

    // The next attempt starts clean and can still succeed.
    const retry = selection.select('street');
    expect(selection.state().error).toBeNull();
    scene.pending[2]!.resolve();
    await expect(retry).resolves.toBe(true);
    expect(selection.state()).toMatchObject({ activeId: 'street', pendingId: null, error: null });
  });

  it('notifies subscribers for pending and settled states until they unsubscribe', async () => {
    const scene = fakeScene(['street']);
    const selection = createViewSelection(scene.handle);
    const seen: { activeId: string | null; pendingId: string | null }[] = [];
    const unsubscribe = selection.subscribe((state) => {
      seen.push({ activeId: state.activeId, pendingId: state.pendingId });
    });

    const request = selection.select('street');
    scene.pending[0]!.resolve();
    await request;

    expect(seen).toEqual([
      { activeId: null, pendingId: 'street' },
      { activeId: 'street', pendingId: null },
    ]);

    unsubscribe();
    const second = selection.select('street');
    scene.pending[1]!.resolve();
    await second;
    expect(seen).toHaveLength(2);
  });

  it('ignores a transition that settles after disposal', async () => {
    const scene = fakeScene(['street']);
    const selection = createViewSelection(scene.handle);

    const request = selection.select('street');
    selection.dispose();
    scene.pending[0]!.resolve();

    await expect(request).resolves.toBe(false);
    expect(selection.state()).toMatchObject({ activeId: null, pendingId: 'street' });
  });
});

describe('mountViewControls', () => {
  it('does not mount a bar when no offered anchor is supported', () => {
    const scene = fakeScene(['gameplay', 'topdown', 'cafe']);

    expect(mountViewControls({} as Document, scene.handle)).toBeNull();
  });
});
