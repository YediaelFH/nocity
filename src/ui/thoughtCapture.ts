/**
 * Thought capture on the primary page: form, saved-thought list, and reader.
 *
 * The component only talks to the note operations and the raw storage
 * contract; it never imports the renderer, so the note flow mounts before (and
 * independently of) graphics initialization. Every title and body value is
 * inserted with `textContent`, never as HTML.
 */
import { createdTime } from '../core';
import type { Entry } from '../core';
import {
  InvalidDraftError,
  MissingStartError,
  listContinuations,
  listNotes,
  saveContinuation,
  saveNote,
} from '../notes';
import type { NoteDraft, RawMarkdownStore } from '../notes';
import './thoughtCapture.css';

/** Browser dependencies supplied by the entry point. */
export interface ThoughtCaptureOptions {
  /** Raw Markdown storage; the component never touches IndexedDB directly. */
  store: RawMarkdownStore;
  /** Returns an ISO 8601 date-time with an explicit offset. */
  now: () => string;
  /** Returns a fresh entry identifier. */
  createId: () => string;
  /** Called after a Save commits, with the committed Entry. */
  onCommit?: (entry: Entry) => void;
  /**
   * Enables follow-up history and the Continue control in the reader.
   *
   * The primary page omits this option; only the `?city2&live` preview passes
   * `true`, so default capture and reading keep their existing behavior.
   */
  continuation?: boolean;
  /** Optional; the export button is hidden when absent. */
  onExport?: () => Promise<void>;
}

/**
 * Public handoff from the city scene to the existing reader.
 *
 * Selection is by thread ID, not geometry or text. The controller resolves the
 * thread's canonical start entry (the same first start the reducer selects) and
 * opens it with the existing reader; it never substitutes another thread, even
 * when titles match.
 */
export interface ThoughtCaptureController {
  /** Opens the reader for `threadId`. Returns false when the thread is not loaded. */
  openThought(threadId: string): boolean;
  /**
   * Registers a listener for committed saves. Entries committed before the
   * listener was registered are replayed by Entry ID, so a Save during graphics
   * initialization is not lost. Returns an unsubscribe function.
   */
  onCommitted(listener: (entry: Entry) => void): () => void;
  /**
   * Supplies a short, caller-owned confirmation for a committed Entry.
   *
   * The live route calls it from its post-storage listener with the actual
   * place or growth. A visible confirmation for the same Entry is updated in
   * place; the primary route never calls it and keeps the truthful fallback.
   */
  noteFeedback?(entryId: string, text: string): void;
  /**
   * Optional; the live route supplies places known to the scene. Omitting it
   * leaves the panel without place destinations.
   */
  setPlaces?(places: ReadonlyArray<{ threadId: string; label: string; detail?: string }>): void;
}

/** Controllers by mounted root; re-mounting returns the original one. */
const controllers = new WeakMap<HTMLElement, ThoughtCaptureController>();

/** Sentence starters are optional: they never block writing or saving. */
const STARTERS: ReadonlyArray<{ label: string; text: string }> = [
  { label: 'I keep thinking about…', text: 'I keep thinking about ' },
  { label: 'Today I noticed…', text: 'Today I noticed ' },
  { label: 'What if…', text: 'What if ' },
];

const timeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Human-readable creation time; an unparseable value falls back to the stored text. */
function formatCreated(created: string): string {
  const instant = Date.parse(created);
  if (Number.isNaN(instant)) {
    return created;
  }
  return timeFormatter.format(new Date(instant));
}

/** Newest first by creation instant, ties by ascending Entry ID (the list order). */
function compareNewestFirst(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA > timeB ? -1 : 1;
  }
  if (a.id < b.id) {
    return -1;
  }
  if (a.id > b.id) {
    return 1;
  }
  return 0;
}

/** Oldest first by creation instant, ties by ascending Entry ID (follow-up history). */
function compareOldestFirst(a: Entry, b: Entry): number {
  const timeA = createdTime(a);
  const timeB = createdTime(b);
  if (timeA !== timeB) {
    return timeA < timeB ? -1 : 1;
  }
  if (a.id < b.id) {
    return -1;
  }
  if (a.id > b.id) {
    return 1;
  }
  return 0;
}

function titleOf(entry: Entry): string {
  const title = entry.title?.trim() ?? '';
  return title === '' ? 'Untitled thought' : title;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/**
 * Mounts the note UI into `root`. Reading starts immediately and is independent
 * of graphics; the first read is merged by Entry ID so a note committed while
 * the read is pending is never dropped.
 */
export function mountThoughtCapture(root: HTMLElement, options: ThoughtCaptureOptions): ThoughtCaptureController {
  const existing = controllers.get(root);
  if (existing !== undefined) {
    return existing;
  }
  if (root.dataset.mounted === 'true') {
    // Defensive: a root mounted by another path cannot hand off to a controller
    // it did not create. Keep callers type-safe without pretending a reader exists.
    return { openThought: () => false, onCommitted: () => () => undefined };
  }
  root.dataset.mounted = 'true';
  root.classList.add('notes-root');

  const panel = element('section', 'notes-panel');
  panel.setAttribute('aria-label', 'Thought capture');

  const header = element('header', 'notes-header');
  const heading = element('h1', 'notes-heading');
  heading.textContent = 'Thoughts';
  const newButton = element('button', 'notes-new');
  newButton.type = 'button';
  newButton.dataset.action = 'open-capture';
  newButton.textContent = 'New thought';
  newButton.setAttribute('aria-expanded', 'false');
  header.append(heading, newButton);

  const listView = element('div', 'notes-view notes-list-view');

  // Capture form ---------------------------------------------------------
  const composer = element('section', 'notes-composer');
  composer.hidden = true;
  const form = element('form', 'notes-form');
  form.noValidate = true;

  const titleField = element('label', 'notes-field');
  const titleLabel = element('span', 'notes-field-label');
  titleLabel.textContent = 'Title (optional)';
  const titleInput = element('input', 'notes-title');
  titleInput.type = 'text';
  titleInput.name = 'title';
  titleInput.autocomplete = 'off';
  titleInput.placeholder = 'Left blank: the first line is used';
  titleField.append(titleLabel, titleInput);

  const bodyField = element('label', 'notes-field');
  const bodyLabel = element('span', 'notes-field-label');
  bodyLabel.textContent = 'Your thought';
  const bodyInput = element('textarea', 'notes-body');
  bodyInput.name = 'body';
  bodyInput.rows = 5;
  bodyInput.placeholder = 'Write a thought…';
  bodyField.append(bodyLabel, bodyInput);

  const starters = element('div', 'notes-starters');
  starters.setAttribute('role', 'group');
  starters.setAttribute('aria-label', 'Sentence starters');

  const formError = element('p', 'notes-form-error');
  formError.setAttribute('role', 'alert');
  formError.hidden = true;

  const formActions = element('div', 'notes-form-actions');
  const saveButton = element('button', 'notes-save');
  saveButton.type = 'submit';
  saveButton.dataset.action = 'save';
  saveButton.textContent = 'Save thought';
  const cancelButton = element('button', 'notes-cancel');
  cancelButton.type = 'button';
  cancelButton.dataset.action = 'close-capture';
  cancelButton.textContent = 'Cancel';
  formActions.append(saveButton, cancelButton);

  form.append(titleField, bodyField, starters, formError, formActions);
  composer.appendChild(form);

  // Success feedback -----------------------------------------------------
  const success = element('p', 'notes-success');
  success.setAttribute('role', 'status');
  success.hidden = true;
  const successText = element('span', 'notes-success-text');
  successText.textContent = 'Your thought is saved in this browser. ';
  const openThoughtButton = element('button', 'notes-open-thought');
  openThoughtButton.type = 'button';
  openThoughtButton.dataset.action = 'open-thought';
  openThoughtButton.textContent = 'Open thought';
  success.append(successText, openThoughtButton);

  // Saved-thought list ---------------------------------------------------
  const listRegion = element('section', 'notes-list-region');
  listRegion.setAttribute('aria-label', 'Saved thoughts');

  const loading = element('p', 'notes-loading');
  loading.setAttribute('role', 'status');
  loading.textContent = 'Loading saved thoughts…';

  const empty = element('p', 'notes-empty');
  empty.textContent = 'No saved thoughts yet. Use New thought to write the first one.';
  empty.hidden = true;

  const readError = element('p', 'notes-read-error');
  readError.setAttribute('role', 'alert');
  readError.textContent = "Saved thoughts couldn't be loaded. Writing still works; reload the page to try again.";
  readError.hidden = true;

  const unreadable = element('p', 'notes-unreadable');
  unreadable.setAttribute('role', 'status');
  unreadable.hidden = true;

  const list = element('ul', 'notes-list');
  list.setAttribute('aria-label', 'Saved thoughts');
  list.hidden = true;

  listRegion.append(loading, empty, readError, unreadable, list);

  // Reader ---------------------------------------------------------------
  const readerView = element('section', 'notes-view notes-reader');
  readerView.hidden = true;
  readerView.tabIndex = -1;
  readerView.setAttribute('aria-label', 'Saved thought');
  const backButton = element('button', 'notes-back');
  backButton.type = 'button';
  backButton.dataset.action = 'close-reader';
  backButton.textContent = 'Back to thoughts';
  const readerTitle = element('h2', 'notes-reader-title');
  const readerTime = element('time', 'notes-reader-time');
  const readerBody = element('div', 'notes-reader-body');

  // Reader continuation -------------------------------------------------
  // Built for every mount but only appended and wired when the mounting route
  // explicitly enables continuations, so the primary preview is unchanged.
  const continuationSection = element('section', 'notes-continuation');
  continuationSection.setAttribute('aria-label', 'Continue this thought');
  const continuationHeading = element('h3', 'notes-continuation-heading');
  continuationHeading.textContent = 'Continue this thought';

  const continuationForm = element('form', 'notes-continuation-form');
  continuationForm.noValidate = true;
  const continuationField = element('label', 'notes-field');
  const continuationLabel = element('span', 'notes-field-label');
  continuationLabel.textContent = 'Follow-up';
  const continuationBody = element('textarea', 'notes-body notes-continuation-body');
  continuationBody.name = 'continuation';
  continuationBody.rows = 3;
  continuationBody.placeholder = 'Add a follow-up to this thought…';
  continuationField.append(continuationLabel, continuationBody);

  const continuationError = element('p', 'notes-continuation-error');
  continuationError.setAttribute('role', 'alert');
  continuationError.hidden = true;

  const continuationStatus = element('p', 'notes-continuation-status');
  continuationStatus.setAttribute('role', 'status');
  continuationStatus.hidden = true;

  const continuationActions = element('div', 'notes-form-actions');
  const continuationSubmit = element('button', 'notes-save notes-continue');
  continuationSubmit.type = 'submit';
  continuationSubmit.dataset.action = 'save-continuation';
  continuationSubmit.textContent = 'Add follow-up';
  continuationActions.append(continuationSubmit);

  continuationForm.append(continuationField, continuationError, continuationActions);

  const historyHeading = element('h3', 'notes-history-heading');
  historyHeading.textContent = 'Follow-ups';
  const historyLoading = element('p', 'notes-history-loading');
  historyLoading.setAttribute('role', 'status');
  historyLoading.textContent = 'Loading follow-ups…';
  const historyError = element('p', 'notes-history-error');
  historyError.setAttribute('role', 'alert');
  historyError.textContent = "Earlier follow-ups couldn't be loaded. Reload the page to try again.";
  historyError.hidden = true;
  const historyEmpty = element('p', 'notes-history-empty');
  historyEmpty.textContent = 'No follow-ups yet.';
  historyEmpty.hidden = true;
  const historyList = element('ol', 'notes-history');
  historyList.setAttribute('aria-label', 'Follow-ups');

  continuationSection.append(
    continuationHeading,
    continuationForm,
    continuationStatus,
    historyHeading,
    historyLoading,
    historyError,
    historyEmpty,
    historyList,
  );

  readerView.append(backButton, readerTitle, readerTime, readerBody);
  if (options.continuation === true) {
    readerView.append(continuationSection);
  } else {
    continuationSection.hidden = true;
  }

  listView.append(composer, success, listRegion);
  panel.append(header, listView, readerView);
  root.replaceChildren(panel);

  // State ----------------------------------------------------------------
  const notes = new Map<string, Entry>();
  const committed: Entry[] = [];
  const commitListeners = new Set<(entry: Entry) => void>();
  let readState: 'loading' | 'ready' | 'error' = 'loading';
  let unreadableCount = 0;
  let pending = false;
  let insertedStarter: string | null = null;
  let lastOpenButton: HTMLButtonElement | null = null;

  // Continuation state is only touched when `continuationEnabled` is true.
  const continuationEnabled = options.continuation === true;
  /** The thread whose reader is currently visible; null when it is closed. */
  let activeThread: string | null = null;
  /** Incremented whenever the reader opens or closes; stale reads compare it. */
  let readerEpoch = 0;
  /** The thread the in-memory history belongs to. */
  let historyThread: string | null = null;
  let history: Entry[] = [];
  let historyState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  let continuationPending = false;
  /** Uncommitted follow-up text by thread; navigation never discards it. */
  const drafts = new Map<string, string>();
  /** Unsaved follow-up errors by thread; shown only while that thread is open. */
  const draftErrors = new Map<string, string>();
  /** Caller-supplied confirmations by committed Entry ID (live route only). */
  const commitFeedback = new Map<string, string>();
  let lastSaveId: string | null = null;
  let lastContinuationId: string | null = null;

  /** Truthful primary-page fallback: the note is local, not a city claim. */
  const SAVE_FALLBACK = 'Your thought is saved in this browser.';
  const CONTINUATION_FALLBACK = 'Your follow-up is saved in this browser.';

  function updateStarterButtons(): void {
    for (const button of starters.querySelectorAll<HTMLButtonElement>('[data-starter]')) {
      button.setAttribute(
        'aria-pressed',
        String(insertedStarter !== null && insertedStarter === button.dataset.starter),
      );
    }
  }

  function showFormError(message: string): void {
    formError.textContent = message;
    formError.hidden = false;
  }

  function hideFormError(): void {
    if (!formError.hidden) {
      formError.textContent = '';
      formError.hidden = true;
    }
  }

  function setPending(next: boolean): void {
    pending = next;
    saveButton.disabled = next;
    cancelButton.disabled = next;
    saveButton.textContent = next ? 'Saving…' : 'Save thought';
    form.setAttribute('aria-busy', String(next));
  }

  function openComposer(): void {
    if (!readerView.hidden) {
      readerView.hidden = true;
      listView.hidden = false;
      root.dataset.view = 'list';
    }
    hideFormError();
    success.hidden = true;
    composer.hidden = false;
    newButton.setAttribute('aria-expanded', 'true');
    root.dataset.form = 'open';
    bodyInput.focus();
  }

  function closeComposer(): void {
    composer.hidden = true;
    newButton.setAttribute('aria-expanded', 'false');
    root.dataset.form = 'closed';
  }

  function applyStarter(text: string): void {
    const current = bodyInput.value;
    const blank = current.trim() === '';
    const unchangedStarter = insertedStarter !== null && current === insertedStarter;
    if (!blank && !unchangedStarter) {
      // Never replace text the user wrote; just keep it in focus.
      bodyInput.focus();
      return;
    }
    bodyInput.value = text;
    insertedStarter = text;
    hideFormError();
    updateStarterButtons();
    bodyInput.focus();
    bodyInput.setSelectionRange(text.length, text.length);
  }

  for (const starter of STARTERS) {
    const button = element('button', 'notes-starter');
    button.type = 'button';
    button.dataset.starter = starter.text;
    button.textContent = starter.label;
    button.addEventListener('click', () => applyStarter(starter.text));
    starters.appendChild(button);
  }

  bodyInput.addEventListener('input', () => {
    // Once the text differs from the inserted starter it is the user's text.
    if (insertedStarter !== null && bodyInput.value !== insertedStarter) {
      insertedStarter = null;
      updateStarterButtons();
    }
    hideFormError();
  });

  titleInput.addEventListener('input', hideFormError);

  function renderList(): void {
    const entries = [...notes.values()].sort(compareNewestFirst);
    list.replaceChildren();
    for (const entry of entries) {
      const item = element('li', 'notes-item');
      const row = element('button', 'notes-row');
      row.type = 'button';
      row.dataset.id = entry.id;
      const rowTitle = element('span', 'notes-row-title');
      rowTitle.textContent = titleOf(entry);
      const rowTime = element('time', 'notes-row-time');
      rowTime.dateTime = entry.created;
      rowTime.textContent = formatCreated(entry.created);
      row.append(rowTitle, rowTime);
      row.addEventListener('click', () => {
        lastOpenButton = row;
        openNote(entry.id);
      });
      item.appendChild(row);
      list.appendChild(item);
    }

    list.hidden = entries.length === 0;
    loading.hidden = readState !== 'loading';
    readError.hidden = readState !== 'error';
    empty.hidden = !(readState === 'ready' && entries.length === 0 && unreadableCount === 0);
    unreadable.hidden = unreadableCount === 0;
    if (unreadableCount > 0) {
      const noun = unreadableCount === 1 ? 'record' : 'records';
      const verb = unreadableCount === 1 ? 'was' : 'were';
      unreadable.textContent = `${unreadableCount} saved ${noun} couldn't be read and ${verb} left untouched. Other thoughts are still shown.`;
    }

    if (readState === 'loading') {
      root.dataset.listState = 'loading';
    } else if (readState === 'error') {
      root.dataset.listState = 'error';
    } else if (entries.length > 0) {
      root.dataset.listState = 'ready';
    } else if (unreadableCount > 0) {
      root.dataset.listState = 'unreadable';
    } else {
      root.dataset.listState = 'empty';
    }
  }

  /** Adds entries without removing anything already shown, then keeps chronology. */
  function mergeHistory(entries: ReadonlyArray<Entry>): void {
    const seen = new Set(history.map((entry) => entry.id));
    for (const entry of entries) {
      if (!seen.has(entry.id)) {
        history.push(entry);
        seen.add(entry.id);
      }
    }
    history.sort(compareOldestFirst);
  }

  function renderHistory(): void {
    if (!continuationEnabled) {
      return;
    }
    historyList.replaceChildren();
    for (const entry of history) {
      const item = element('li', 'notes-history-item');
      const time = element('time', 'notes-history-time');
      time.dateTime = entry.created;
      time.textContent = formatCreated(entry.created);
      const body = element('p', 'notes-history-body');
      // Stored Markdown is untrusted: show it as text, never as markup.
      body.textContent = entry.body;
      item.append(time, body);
      historyList.appendChild(item);
    }

    historyList.hidden = history.length === 0;
    historyLoading.hidden = !(historyState === 'loading' && history.length === 0);
    historyError.hidden = historyState !== 'error';
    historyEmpty.hidden = !(historyState === 'ready' && history.length === 0);
  }

  function showContinuationError(message: string): void {
    continuationError.textContent = message;
    continuationError.hidden = false;
    continuationStatus.hidden = true;
  }

  function hideContinuationError(): void {
    if (!continuationError.hidden) {
      continuationError.textContent = '';
      continuationError.hidden = true;
    }
  }

  function setContinuationPending(next: boolean): void {
    continuationPending = next;
    continuationSubmit.disabled = next;
    continuationBody.readOnly = next;
    continuationSubmit.textContent = next ? 'Adding…' : 'Add follow-up';
    continuationForm.setAttribute('aria-busy', String(next));
  }

  /**
   * Loads one thread's history. A read that resolves after the reader closed,
   * moved to another thread, or reopened the same thread is ignored; a read that
   * resolves after a save committed is merged by ID instead of replacing the
   * confirmed entry.
   */
  async function loadHistory(threadId: string, epoch: number): Promise<void> {
    historyState = 'loading';
    renderHistory();
    try {
      const entries = await listContinuations(threadId, options.store);
      if (epoch !== readerEpoch || activeThread !== threadId) {
        return;
      }
      mergeHistory(entries);
      historyState = 'ready';
    } catch (error) {
      if (epoch !== readerEpoch || activeThread !== threadId) {
        return;
      }
      console.error(error);
      historyState = 'error';
    }
    renderHistory();
  }

  function openNote(id: string): void {
    const entry = notes.get(id);
    if (entry === undefined) {
      return;
    }
    if (continuationEnabled) {
      const threadChanged = entry.thread !== historyThread;
      if (threadChanged) {
        history = [];
        historyThread = entry.thread;
        historyState = 'idle';
      }
      // Drafts and errors belong to their thread: leaving and returning keeps a
      // rejected follow-up available to retry without showing it on another thread.
      continuationBody.value = drafts.get(entry.thread) ?? '';
      const savedError = draftErrors.get(entry.thread);
      if (savedError === undefined) {
        hideContinuationError();
      } else {
        showContinuationError(savedError);
      }
      continuationStatus.hidden = true;
      activeThread = entry.thread;
      const epoch = ++readerEpoch;
      renderHistory();
      void loadHistory(entry.thread, epoch);
    }
    readerTitle.textContent = titleOf(entry);
    readerTime.dateTime = entry.created;
    readerTime.textContent = formatCreated(entry.created);
    readerBody.textContent = entry.body;
    listView.hidden = true;
    readerView.hidden = false;
    root.dataset.view = 'reader';
    readerView.focus();
  }

  /** Canonical start order inside one thread: Created_Time ascending, then ID. */
  function compareStartEntries(a: Entry, b: Entry): number {
    const timeA = createdTime(a);
    const timeB = createdTime(b);
    if (timeA !== timeB) {
      return timeA < timeB ? -1 : 1;
    }
    if (a.id < b.id) {
      return -1;
    }
    if (a.id > b.id) {
      return 1;
    }
    return 0;
  }

  /** The first start the reducer would select for a thread. */
  function canonicalStart(threadId: string): Entry | undefined {
    let best: Entry | undefined;
    for (const entry of notes.values()) {
      if (entry.thread !== threadId || entry.event !== 'start') {
        continue;
      }
      if (best === undefined || compareStartEntries(entry, best) < 0) {
        best = entry;
      }
    }
    return best;
  }

  function openThought(threadId: string): boolean {
    const entry = canonicalStart(threadId);
    if (entry === undefined) {
      return false;
    }
    // No list row opened this reader, so closing it returns to the New thought control.
    lastOpenButton = null;
    openNote(entry.id);
    return true;
  }

  function onCommitted(listener: (entry: Entry) => void): () => void {
    for (const entry of committed) {
      try {
        listener(entry);
      } catch (error) {
        // A subscriber (the 3D scene) must never break the note flow.
        console.error(error);
      }
    }
    commitListeners.add(listener);
    return () => {
      commitListeners.delete(listener);
    };
  }

  /**
   * Announces one committed Entry through the same subscription as a Save.
   * Only called after storage has committed, so no listener sees an attempt.
   */
  function publishCommitted(entry: Entry): void {
    committed.push(entry);
    try {
      options.onCommit?.(entry);
    } catch (error) {
      console.error(error);
    }
    for (const listener of commitListeners) {
      try {
        listener(entry);
      } catch (error) {
        // The write already committed; a scene subscriber failure must not be
        // reported as a failed note.
        console.error(error);
      }
    }
  }

  /**
   * Caller-supplied confirmation for one committed Entry. The live listener
   * runs inside `publishCommitted`, before the submit handler displays success,
   * so this normally sets the line it is about to show. A later call updates a
   * still-visible confirmation for the same Entry in place.
   */
  function noteFeedback(entryId: string, text: string): void {
    const message = text.trim();
    if (message === '') return;
    commitFeedback.set(entryId, message);
    if (lastSaveId === entryId && !success.hidden) {
      successText.textContent = `${message} `;
    }
    if (lastContinuationId === entryId && !continuationStatus.hidden) {
      continuationStatus.textContent = message;
    }
  }

  function closeReader(): void {
    readerView.hidden = true;
    listView.hidden = false;
    root.dataset.view = 'list';
    activeThread = null;
    // Any read still in flight now belongs to a closed reader.
    readerEpoch += 1;
    if (lastOpenButton?.isConnected) {
      lastOpenButton.focus();
    } else {
      newButton.focus();
    }
  }

  async function submit(): Promise<void> {
    if (pending) {
      return;
    }
    hideFormError();
    success.hidden = true;
    setPending(true);
    const id = options.createId();
    const draft: NoteDraft = {
      body: bodyInput.value,
      title: titleInput.value,
      starter: insertedStarter !== null && bodyInput.value === insertedStarter ? insertedStarter : undefined,
    };
    try {
      const entry = await saveNote(draft, { id, thread: id, created: options.now() }, options.store);
      notes.set(entry.id, entry);
      publishCommitted(entry);
      renderList();
      bodyInput.value = '';
      titleInput.value = '';
      insertedStarter = null;
      updateStarterButtons();
      closeComposer();
      openThoughtButton.dataset.thoughtId = entry.id;
      lastSaveId = entry.id;
      successText.textContent = `${commitFeedback.get(entry.id) ?? SAVE_FALLBACK} `;
      success.hidden = false;
      newButton.focus();
    } catch (error) {
      if (error instanceof InvalidDraftError) {
        showFormError(error.message);
        bodyInput.focus();
      } else {
        console.error(error);
        showFormError('Your thought could not be saved. Your draft is still here, so you can try again.');
      }
    } finally {
      setPending(false);
    }
  }

  /**
   * Appends a follow-up to the thread whose reader is open. The draft is only
   * cleared after the store commits; every failure keeps it for retry.
   */
  async function submitContinuation(): Promise<void> {
    if (!continuationEnabled || continuationPending) {
      return;
    }
    const threadAtSubmit = activeThread;
    if (threadAtSubmit === null) {
      return;
    }
    hideContinuationError();
    continuationStatus.hidden = true;
    draftErrors.delete(threadAtSubmit);
    setContinuationPending(true);
    const submittedBody = continuationBody.value;
    try {
      const entry = await saveContinuation(
        submittedBody,
        { id: options.createId(), thread: threadAtSubmit, created: options.now() },
        options.store,
      );
      if (historyThread === entry.thread) {
        mergeHistory([entry]);
      }
      if (activeThread === entry.thread) {
        renderHistory();
      }
      publishCommitted(entry);
      // Clear the draft for the thread that committed. Another thread opened
      // while the write was pending keeps its own text and feedback.
      draftErrors.delete(entry.thread);
      if (drafts.get(entry.thread) === submittedBody) {
        drafts.delete(entry.thread);
        if (activeThread === entry.thread) {
          continuationBody.value = '';
        }
      }
      if (activeThread === entry.thread) {
        hideContinuationError();
        lastContinuationId = entry.id;
        continuationStatus.textContent = commitFeedback.get(entry.id) ?? CONTINUATION_FALLBACK;
        continuationStatus.hidden = false;
      }
    } catch (error) {
      let message: string;
      if (error instanceof InvalidDraftError) {
        message = error.message;
      } else if (error instanceof MissingStartError) {
        message = "This thought's saved start is missing, so it can't be continued.";
      } else {
        console.error(error);
        message = 'Your follow-up could not be saved. Your draft is still here, so you can try again.';
      }
      // Retain the failure with its own thread and draft, so returning restores
      // both and another open thread never shows this error.
      draftErrors.set(threadAtSubmit, message);
      if (activeThread === threadAtSubmit) {
        showContinuationError(message);
      }
    } finally {
      setContinuationPending(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  if (continuationEnabled) {
    continuationForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void submitContinuation();
    });
    continuationBody.addEventListener('input', () => {
      if (activeThread !== null) {
        if (continuationBody.value === '') {
          drafts.delete(activeThread);
        } else {
          drafts.set(activeThread, continuationBody.value);
        }
        draftErrors.delete(activeThread);
      }
      hideContinuationError();
      continuationStatus.hidden = true;
    });
  }
  newButton.addEventListener('click', openComposer);
  cancelButton.addEventListener('click', closeComposer);
  openThoughtButton.addEventListener('click', () => {
    const id = openThoughtButton.dataset.thoughtId;
    if (id !== undefined) {
      openNote(id);
    }
  });
  backButton.addEventListener('click', closeReader);
  readerView.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeReader();
    }
  });

  root.dataset.view = 'list';
  root.dataset.form = 'closed';
  renderList();

  async function loadInitial(): Promise<void> {
    try {
      const result = await listNotes(options.store);
      // Merge by ID and keep notes committed while the read was pending: a
      // stale read must never remove a locally confirmed thought.
      for (const entry of result.entries) {
        if (!notes.has(entry.id)) {
          notes.set(entry.id, entry);
        }
      }
      unreadableCount = result.unreadable;
      readState = 'ready';
    } catch (error) {
      console.error(error);
      readState = 'error';
      unreadableCount = 0;
    }
    renderList();
  }

  void loadInitial();

  const controller: ThoughtCaptureController = { openThought, onCommitted, noteFeedback };
  controllers.set(root, controller);
  return controller;
}
