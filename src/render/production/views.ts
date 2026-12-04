/**
 * Ordinary player view controls for the production live preview (`?city2&live`).
 *
 * The controls only offer anchors the scene handle already publishes through
 * `anchors()`, and every change is dispatched through `showAnchor(id)` so the
 * scene controller keeps its clearance guard. This module never computes a
 * camera pose, never selects the opening candidate on load, and never touches
 * the initial `view` flag or the matched poses. The pressed state is published
 * only after the guarded transition settles; a failed transition keeps the
 * previous view and reports the failure instead of claiming success.
 */
import './views.css';

export interface ViewOption {
  id: string;
  /** Player-facing label; native controls keep English labels. */
  label: string;
}

/**
 * Offered order for the live preview. Only these anchors are exposed; the
 * handle's `anchors()` decides which ones actually exist, so comparison routes
 * and incomplete scenes keep their existing camera behavior.
 */
const OFFERED_VIEWS: readonly ViewOption[] = [
  { id: 'opening', label: 'Home' },
  { id: 'overview', label: 'Map' },
  { id: 'street', label: 'Street' },
  { id: 'canal', label: 'Canal' },
  { id: 'plaza', label: 'Plaza' },
];

/** The offered views supported by `anchors`, in offered order. */
export function availableViews(anchors: readonly string[]): ViewOption[] {
  const supported = new Set(anchors);
  return OFFERED_VIEWS.filter((view) => supported.has(view.id)).map((view) => ({ ...view }));
}

/** The slice of the scene handle the view controls need. */
export interface ViewAnchorHandle {
  anchors(): string[];
  showAnchor(id: string): Promise<void>;
}

export interface ViewSelectionState {
  views: ViewOption[];
  /** Last guarded view the scene applied; never set before the guard settles. */
  activeId: string | null;
  /** View currently going through the scene guard, if any. */
  pendingId: string | null;
  /** Player-facing failure text; cleared when a new transition starts. */
  error: string | null;
}

export interface ViewSelection {
  state(): ViewSelectionState;
  /** Requests one guarded view; resolves true only when it became active. */
  select(id: string): Promise<boolean>;
  subscribe(listener: (state: ViewSelectionState) => void): () => void;
  dispose(): void;
}

/**
 * Bounded selection state for the guarded anchors.
 *
 * Only one transition is in flight at a time: a click while another view is
 * pending is ignored, so two guarded poses can never settle out of order and
 * leave the pressed state disagreeing with the camera. A rejected transition
 * keeps the previous active view and surfaces an error.
 */
export function createViewSelection(handle: ViewAnchorHandle): ViewSelection {
  const views = availableViews(handle.anchors());
  const listeners = new Set<(state: ViewSelectionState) => void>();
  let activeId: string | null = null;
  let pendingId: string | null = null;
  let error: string | null = null;
  let disposed = false;

  const snapshot = (): ViewSelectionState => ({
    views: views.map((view) => ({ ...view })),
    activeId,
    pendingId,
    error,
  });

  const emit = (): void => {
    const state = snapshot();
    for (const listener of [...listeners]) listener(state);
  };

  const labelOf = (id: string): string => views.find((view) => view.id === id)?.label ?? id;

  const select = async (id: string): Promise<boolean> => {
    if (disposed || pendingId !== null) return false;
    if (!views.some((view) => view.id === id)) return false;
    pendingId = id;
    error = null;
    emit();
    try {
      await handle.showAnchor(id);
    } catch (reason) {
      if (disposed || pendingId !== id) return false;
      pendingId = null;
      error = `Could not show the ${labelOf(id).toLowerCase()} view. Try again.`;
      console.warn(`city2: view "${id}" failed`, reason);
      emit();
      return false;
    }
    if (disposed || pendingId !== id) return false;
    pendingId = null;
    activeId = id;
    emit();
    return true;
  };

  return {
    state: snapshot,
    select,
    subscribe(listener: (state: ViewSelectionState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose(): void {
      disposed = true;
      listeners.clear();
    },
  };
}

export interface ViewControls {
  selection: ViewSelection;
  dispose(): void;
}

/**
 * Mounts the native, keyboard-reachable view bar into `doc`.
 *
 * Returns `null` when the handle supports none of the offered anchors, so the
 * preview keeps its existing camera-only presentation. Buttons are never
 * disabled during a transition (disabling the focused button would drop focus);
 * the selection state ignores competing clicks instead.
 */
export function mountViewControls(doc: Document, handle: ViewAnchorHandle): ViewControls | null {
  const selection = createViewSelection(handle);
  if (selection.state().views.length === 0) {
    selection.dispose();
    return null;
  }

  const root = doc.createElement('div');
  root.className = 'views-bar';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'City views');

  const label = doc.createElement('span');
  label.className = 'views-label';
  label.textContent = 'Look around';
  label.setAttribute('aria-hidden', 'true');
  root.append(label);

  const buttons = new Map<string, HTMLButtonElement>();
  for (const view of selection.state().views) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'views-button';
    button.dataset.view = view.id;
    button.textContent = view.label;
    button.setAttribute('aria-label', `Show ${view.label.toLowerCase()} view`);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      void selection.select(view.id);
    });
    buttons.set(view.id, button);
    root.append(button);
  }

  const status = doc.createElement('p');
  status.className = 'views-status visually-hidden';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Choose a view';

  const errorNode = doc.createElement('p');
  errorNode.className = 'views-error';
  errorNode.setAttribute('role', 'alert');
  errorNode.textContent = '';

  root.append(status, errorNode);
  doc.body.append(root);

  const render = (state: ViewSelectionState): void => {
    root.setAttribute('aria-busy', state.pendingId === null ? 'false' : 'true');
    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', state.activeId === id ? 'true' : 'false');
    }
    const active = state.views.find((view) => view.id === state.activeId);
    const pending = state.views.find((view) => view.id === state.pendingId);
    if (pending !== undefined) {
      status.textContent = `Changing to ${pending.label.toLowerCase()} view…`;
    } else if (active !== undefined) {
      status.textContent = `${active.label} view`;
    } else {
      status.textContent = 'Choose a view';
    }
    errorNode.textContent = state.error ?? '';
  };

  const unsubscribe = selection.subscribe(render);
  render(selection.state());

  return {
    selection,
    dispose(): void {
      unsubscribe();
      selection.dispose();
      root.remove();
    },
  };
}
