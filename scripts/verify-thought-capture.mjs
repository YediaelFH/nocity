#!/usr/bin/env node
/**
 * End-to-end browser check for thought-capture task 3.2.
 *
 * `node scripts/verify-thought-capture.mjs` starts its own Vite dev server on
 * an ephemeral loopback port, launches headless Chromium, and exercises the
 * primary page against real, native IndexedDB (`nocity-markdown` /
 * `markdown`). The developer's own Vite process is never used or stopped.
 *
 * The renderer failure is deterministic: the production live module request is aborted
 * through Playwright and the intercepted request count is asserted. Pending,
 * race, and failed writes are sequenced with a small Chromium-only init script
 * that wraps native IDB request/transaction handlers and can abort one native
 * transaction. IndexedDB itself is never replaced by a fake.
 *
 * The browser tests cover the documented property outcomes P3, P4, and P5 in
 * addition to the user-facing acceptance criteria. Existing Vitest PBT is not
 * touched. There is no test-only application hook.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGE_TIMEOUT = 15_000;
const STARTUP_TIMEOUT = 60_000;
const FAILURE_BANNER = '3D view unavailable — your notes still work.';
const DB_NAME = 'nocity-markdown';
const STORE_NAME = 'markdown';

const results = [];
let currentEvidence = [];
let server = null;
let browser = null;

// ---------------------------------------------------------------------------
// Small assertion and reporting helpers
// ---------------------------------------------------------------------------

function evidence(message) {
  currentEvidence.push(message);
}

function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function checkEqual(actual, expected, message) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${message}\n  actual:   ${format(actual)}\n  expected: ${format(expected)}`);
  }
}

function format(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

async function runScenario(name, fn) {
  currentEvidence = [];
  const startedAt = performance.now();
  try {
    await fn();
    const ms = Math.round(performance.now() - startedAt);
    results.push({ name, ok: true, ms });
    console.log(`PASS ${name} (${ms} ms)`);
    for (const line of currentEvidence) console.log(`  · ${line}`);
  } catch (error) {
    const ms = Math.round(performance.now() - startedAt);
    results.push({ name, ok: false, ms, error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL ${name} (${ms} ms)`);
    for (const line of currentEvidence) console.error(`  · ${line}`);
    console.error(`  ! ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------------------
// Native IndexedDB instrumentation (runs in Chromium before page scripts)
// ---------------------------------------------------------------------------

/**
 * Installs the instrumentation used to sequence native IndexedDB events.
 *
 * - `gateWriteCommit`: holds the application's `transaction.oncomplete` handler
 *   after the native transaction has committed. This makes a pending save
 *   observable without reimplementing IndexedDB.
 * - `failNextAdd`: aborts one real readwrite transaction just after `add`.
 * - `gateReadResults`: holds the `onsuccess` handlers of the native `getAll`
 *   and `getAllKeys` requests used by `entries()`, freezing the read snapshot
 *   so a later save can race it.
 * - `failReadOnce`: aborts one real readonly transaction during `entries()`.
 *
 * The browser sets `window.__tc` before application modules execute. The init
 * script never replaces `indexedDB`, a store, a request, or a transaction.
 */
function installInstrumentation(options) {
  const opts = options || {};
  const state = {
    addCalls: 0,
    gateWriteCommit: false,
    releaseCommits: false,
    commitHolds: 0,
    pendingCommits: [],
    failNextAdd: false,
    failedAdds: 0,
    gateReadResults: false,
    releaseReads: false,
    readHolds: 0,
    pendingReads: [],
    failNextRead: false,
    failedReads: 0,
  };
  if (opts.failReadOnce === true) state.failNextRead = true;
  try {
    if (localStorage.getItem('__tcGateReads') === '1') state.gateReadResults = true;
    if (localStorage.getItem('__tcFailReadOnce') === '1') {
      localStorage.removeItem('__tcFailReadOnce');
      state.failNextRead = true;
    }
  } catch {
    // localStorage is unavailable on about:blank; real navigations still work.
  }
  globalThis.__tc = state;

  state.releaseCommit = () => {
    state.releaseCommits = true;
    for (const run of state.pendingCommits.splice(0)) run();
  };
  state.releaseRead = () => {
    state.releaseReads = true;
    for (const run of state.pendingReads.splice(0)) run();
  };

  const isMarkdownStore = (store) => {
    const tx = store.transaction;
    return store.name === 'markdown' && tx.db && tx.db.name === 'nocity-markdown';
  };

  // Native write request observation and one-off abort.
  const nativeAdd = IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add = function addWithObservation(...args) {
    const request = nativeAdd.apply(this, args);
    if (!isMarkdownStore(this)) return request;
    state.addCalls += 1;
    if (state.failNextAdd) {
      state.failNextAdd = false;
      state.failedAdds += 1;
      const tx = this.transaction;
      queueMicrotask(() => {
        try {
          tx.abort();
        } catch {
          // A concurrent abort already reached the same native outcome.
        }
      });
    }
    return request;
  };

  // Hold the application's completion handler after a real commit.
  const txProto = IDBTransaction.prototype;
  const completeDescriptor = Object.getOwnPropertyDescriptor(txProto, 'oncomplete');
  if (completeDescriptor && completeDescriptor.get && completeDescriptor.set) {
    const handlers = new WeakMap();
    Object.defineProperty(txProto, 'oncomplete', {
      configurable: true,
      enumerable: completeDescriptor.enumerable,
      get() {
        return handlers.get(this)?.value ?? completeDescriptor.get.call(this);
      },
      set(value) {
        if (typeof value !== 'function') {
          handlers.delete(this);
          completeDescriptor.set.call(this, value);
          return;
        }
        const transaction = this;
        const holder = { value };
        holder.wrapper = (event) => {
          const run = () => value.call(transaction, event);
          if (state.gateWriteCommit && !state.releaseCommits) {
            state.commitHolds += 1;
            state.pendingCommits.push(run);
          } else {
            run();
          }
        };
        handlers.set(this, holder);
        completeDescriptor.set.call(this, holder.wrapper);
      },
    });
  }

  // Observe the native read requests used by idb-keyval `entries()`.
  const gatedReadRequests = new WeakSet();
  for (const method of ['getAllKeys', 'getAll']) {
    const native = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function readWithObservation(...args) {
      const request = native.apply(this, args);
      if (!isMarkdownStore(this)) return request;
      if (state.failNextRead) {
        state.failNextRead = false;
        state.failedReads += 1;
        const tx = this.transaction;
        queueMicrotask(() => {
          try {
            tx.abort();
          } catch {
            // The same native read failure is already in flight.
          }
        });
        return request;
      }
      if (state.gateReadResults) gatedReadRequests.add(request);
      return request;
    };
  }

  // Hold the read result after the native request has produced its snapshot.
  const requestProto = IDBRequest.prototype;
  const successDescriptor = Object.getOwnPropertyDescriptor(requestProto, 'onsuccess');
  if (successDescriptor && successDescriptor.get && successDescriptor.set) {
    const handlers = new WeakMap();
    Object.defineProperty(requestProto, 'onsuccess', {
      configurable: true,
      enumerable: successDescriptor.enumerable,
      get() {
        return handlers.get(this)?.value ?? successDescriptor.get.call(this);
      },
      set(value) {
        if (typeof value !== 'function') {
          handlers.delete(this);
          successDescriptor.set.call(this, value);
          return;
        }
        const request = this;
        const holder = { value };
        holder.wrapper = (event) => {
          const run = () => value.call(request, event);
          if (gatedReadRequests.has(request) && !state.releaseReads) {
            state.readHolds += 1;
            state.pendingReads.push(run);
          } else {
            run();
          }
        };
        handlers.set(this, holder);
        successDescriptor.set.call(this, holder.wrapper);
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Vite server lifecycle
// ---------------------------------------------------------------------------

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(address.port));
    });
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not respond within ${timeoutMs} ms: ${lastError?.message ?? 'no answer'}`);
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 5_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

async function startVite() {
  const port = await freePort();
  const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  const child = spawn(
    process.execPath,
    [
      viteBin,
      '--config',
      'vite.config.ts',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
      '--bypass-lock',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const baseUrl = `http://127.0.0.1:${port}/nocity/`;
  try {
    await Promise.race([
      waitForHttp(baseUrl, STARTUP_TIMEOUT),
      new Promise((_, reject) => {
        child.once('exit', (code) => reject(new Error(`Vite exited with code ${code}:\n${output}`)));
      }),
    ]);
  } catch (error) {
    await stopChild(child);
    throw error;
  }
  return { baseUrl, stop: () => stopChild(child) };
}

// ---------------------------------------------------------------------------
// Playwright helpers
// ---------------------------------------------------------------------------

async function withContext(browserInstance, contextOptions, fn) {
  const context = await browserInstance.newContext(contextOptions);
  try {
    return await fn(context);
  } finally {
    await context.close().catch(() => {});
  }
}

async function preparePage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_TIMEOUT);
  page.setDefaultNavigationTimeout(PAGE_TIMEOUT);
  return page;
}

/** Aborts the dynamic production live module and returns a live interception counter. */
async function failRenderer(page) {
  const counter = { count: 0 };
  await page.route('**/src/render/production/live*', (route) => {
    counter.count += 1;
    return route.abort('failed');
  });
  return counter;
}

async function waitForFailureBanner(page, { formUsable = false } = {}) {
  await page.waitForFunction(
    (expected) => {
      const status = document.querySelector('#status');
      return (
        status !== null && status.classList.contains('notes-status-failure') && status.textContent?.trim() === expected
      );
    },
    FAILURE_BANNER,
    { timeout: PAGE_TIMEOUT },
  );
  await waitVisible(page.locator('#status.notes-status-failure'), 'renderer failure banner');

  const layout = await page.evaluate(() => {
    const status = document.querySelector('#status');
    const root = document.querySelector('#thought-capture');
    const panel = document.querySelector('.notes-panel');
    const body = document.querySelector('.notes-body');
    const style = getComputedStyle(status);
    const rootStyle = getComputedStyle(root);
    const rect = status.getBoundingClientRect();
    const panelRect = panel?.getBoundingClientRect();
    const centerX = (rect.left + rect.right) / 2;
    const centerY = (rect.top + rect.bottom) / 2;
    const hit = document.elementFromPoint(centerX, centerY);
    return {
      visible:
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0,
      rect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      position: style.position,
      pointerEvents: style.pointerEvents,
      zIndex: Number.parseInt(style.zIndex, 10),
      rootZIndex: Number.parseInt(rootStyle.zIndex, 10),
      rootContainsStatus: root.contains(status),
      hitIsStatus: hit === status,
      overlapsPanel:
        panelRect !== undefined &&
        Math.min(rect.right, panelRect.right) > Math.max(rect.left, panelRect.left) &&
        Math.min(rect.bottom, panelRect.bottom) > Math.max(rect.top, panelRect.top),
      bodyEditable: body !== null && !body.disabled && !body.readOnly,
    };
  });

  check(layout.visible, 'renderer failure banner was not rendered visibly');
  check(
    layout.rect.top >= 0 &&
      layout.rect.left >= 0 &&
      layout.rect.right <= layout.viewport.width + 0.5 &&
      layout.rect.bottom <= layout.viewport.height + 0.5,
    `renderer failure banner escaped the ${layout.viewport.width}x${layout.viewport.height} viewport`,
  );
  check(
    Math.abs((layout.rect.left + layout.rect.right) / 2 - layout.viewport.width / 2) <= 1.5,
    'renderer failure banner was not horizontally centered',
  );
  check(layout.rect.top <= 24, 'renderer failure banner was not at the top of the viewport');
  checkEqual(layout.position, 'fixed', 'renderer failure banner is not positioned above the page');
  checkEqual(layout.pointerEvents, 'none', 'renderer failure banner can block pointer input');
  check(
    Number.isFinite(layout.zIndex) && layout.zIndex > layout.rootZIndex,
    `renderer failure banner z-index ${layout.zIndex} is not above the note root ${layout.rootZIndex}`,
  );
  check(layout.rootContainsStatus === false, 'renderer failure banner was placed inside the note root');
  check(layout.hitIsStatus === false, 'renderer failure banner blocks hit testing at its center');
  check(layout.overlapsPanel === false, 'renderer failure banner overlaps the note panel at this viewport');

  if (formUsable) {
    await waitVisible(page.locator('.notes-form'), 'capture form with the failure banner');
    check(await page.locator('.notes-body').isEditable(), 'capture body was not editable with the failure banner');
    check(layout.bodyEditable, 'capture body was not editable in the failure-banner layout check');
  }
}

async function waitForListState(page, state) {
  await page.waitForFunction(
    (expected) => document.querySelector('#thought-capture')?.dataset.listState === expected,
    state,
    { timeout: PAGE_TIMEOUT },
  );
}

async function waitVisible(locator, label) {
  try {
    await locator.waitFor({ state: 'visible', timeout: PAGE_TIMEOUT });
  } catch {
    throw new Error(`${label} was not visible`);
  }
}

async function waitHidden(locator, label) {
  try {
    await locator.waitFor({ state: 'hidden', timeout: PAGE_TIMEOUT });
  } catch {
    throw new Error(`${label} was not hidden`);
  }
}

async function openComposer(page) {
  await page.click('[data-action="open-capture"]');
  await waitVisible(page.locator('.notes-composer'), 'capture form');
}

async function fillDraft(page, { body, title }) {
  if (title !== undefined) await page.fill('.notes-title', title);
  await page.fill('.notes-body', body);
}

async function submitDraft(page) {
  await page.click('.notes-save');
}

async function saveDraft(page, draft) {
  await openComposer(page);
  await fillDraft(page, draft);
  await submitDraft(page);
}

async function waitForFormError(page, expected) {
  await page.waitForFunction(
    (message) => {
      const alert = document.querySelector('.notes-form-error');
      return alert !== null && !alert.hidden && alert.textContent?.trim() === message;
    },
    expected,
    { timeout: PAGE_TIMEOUT },
  );
}

/** Waits for success feedback and returns the committed thought ID. */
async function waitForSuccess(page) {
  const success = page.locator('.notes-success');
  await waitVisible(success, 'save confirmation');
  const openButton = page.locator('.notes-open-thought');
  await waitVisible(openButton, 'Open thought control');
  const text = (await success.textContent()).replace(/\s+/g, ' ').trim();
  check(text.startsWith('Thought saved.'), `unexpected save confirmation: ${JSON.stringify(text)}`);
  const id = await openButton.getAttribute('data-thought-id');
  check(typeof id === 'string' && id.length > 0, 'Open thought did not carry the committed ID');
  return id;
}

async function listRows(page) {
  return page.$$eval('.notes-list .notes-row', (rows) =>
    rows.map((row) => ({
      id: row.dataset.id ?? '',
      title: row.querySelector('.notes-row-title')?.textContent ?? '',
    })),
  );
}

async function clickRow(page, id) {
  const clicked = await page.evaluate((target) => {
    const row = [...document.querySelectorAll('.notes-row')].find((node) => node.dataset.id === target);
    if (!row) return false;
    row.click();
    return true;
  }, id);
  check(clicked, `row ${id} could not be clicked`);
  await page.waitForFunction(() => document.querySelector('#thought-capture')?.dataset.view === 'reader', null, {
    timeout: PAGE_TIMEOUT,
  });
  await waitVisible(page.locator('.notes-reader'), 'reader');
}

async function backToThoughts(page) {
  await page.click('[data-action="close-reader"]');
  await page.waitForFunction(() => document.querySelector('#thought-capture')?.dataset.view === 'list', null, {
    timeout: PAGE_TIMEOUT,
  });
}

function normalizeBodyText(body) {
  return body.replace(/\r\n?/g, '\n').trimEnd();
}

function firstNonBlankLine(body) {
  for (const line of body.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed !== '') return trimmed;
  }
  return '';
}

async function assertReader(page, { title, body }) {
  await page.waitForFunction(() => document.querySelector('#thought-capture')?.dataset.view === 'reader', null, {
    timeout: PAGE_TIMEOUT,
  });
  await waitVisible(page.locator('.notes-reader'), 'reader');
  const actualTitle = await page.textContent('.notes-reader-title');
  const actualBody = await page.textContent('.notes-reader-body');
  check(actualTitle === title, `reader title mismatch: ${JSON.stringify(actualTitle)}`);
  check(actualBody === normalizeBodyText(body), 'reader body did not preserve the saved content');
}

// ---------------------------------------------------------------------------
// Direct native IndexedDB helpers (no application hooks)
// ---------------------------------------------------------------------------

async function readRaw(page) {
  return page.evaluate(
    async ({ dbName, storeName }) => {
      const open = () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open(dbName);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await open();
      try {
        if (!db.objectStoreNames.contains(storeName)) return [];
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        return await new Promise((resolve, reject) => {
          const rows = [];
          const request = store.openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
              resolve(rows);
              return;
            }
            rows.push([cursor.key, cursor.value]);
            cursor.continue();
          };
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    },
    { dbName: DB_NAME, storeName: STORE_NAME },
  );
}

async function putRaw(page, key, value) {
  return page.evaluate(
    async ({ dbName, storeName, targetKey, targetValue }) => {
      const open = () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open(dbName);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await open();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error('seed transaction aborted'));
          tx.objectStore(storeName).put(targetValue, targetKey);
        });
      } finally {
        db.close();
      }
    },
    { dbName: DB_NAME, storeName: STORE_NAME, targetKey: key, targetValue: value },
  );
}

async function attemptDuplicateAdd(page, key, value) {
  return page.evaluate(
    async ({ dbName, storeName, targetKey, targetValue }) => {
      const open = () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open(dbName);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await open();
      try {
        return await new Promise((resolve) => {
          const tx = db.transaction(storeName, 'readwrite');
          const request = tx.objectStore(storeName).add(targetValue, targetKey);
          request.onsuccess = () => resolve({ ok: true, name: '', message: '' });
          request.onerror = () =>
            resolve({
              ok: false,
              name: request.error?.name ?? '',
              message: request.error?.message ?? '',
            });
          tx.onabort = () =>
            resolve({
              ok: false,
              name: tx.error?.name ?? 'AbortError',
              message: tx.error?.message ?? '',
            });
        });
      } finally {
        db.close();
      }
    },
    { dbName: DB_NAME, storeName: STORE_NAME, targetKey: key, targetValue: value },
  );
}

async function parseMarkdown(page, text) {
  return page.evaluate(async (markdown) => {
    const moduleUrl = new URL('src/core/index.ts', document.baseURI).href;
    const core = await import(moduleUrl);
    const parsed = core.parseEntry(markdown);
    return parsed.ok ? { ok: true, entry: parsed.entry } : { ok: false, error: parsed.error };
  }, text);
}

async function parseMarkdownList(page, values) {
  return page.evaluate(async (texts) => {
    const moduleUrl = new URL('src/core/index.ts', document.baseURI).href;
    const core = await import(moduleUrl);
    return texts.map((markdown) => {
      if (typeof markdown !== 'string') return { ok: false };
      const parsed = core.parseEntry(markdown);
      return parsed.ok ? { ok: true, entry: parsed.entry } : { ok: false, error: parsed.error };
    });
  }, values);
}

function rawMap(rows) {
  return new Map(rows.map(([key, value]) => [String(key), value]));
}

function buildMarkdown({ id, created, title, body, district = 'Loose thoughts' }) {
  return `---\nid: ${id}\nthread: ${id}\nevent: start\ntitle: ${title}\ndistrict: ${district}\ncreated: ${created}\n---\n\n${normalizeBodyText(body)}\n`;
}

function expectedOrder(entries) {
  return [...entries]
    .sort((a, b) => {
      const delta = Date.parse(b.created) - Date.parse(a.created);
      if (delta !== 0) return delta;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })
    .map((entry) => entry.id);
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

async function scenarioPrimaryFlow(browser, baseUrl) {
  await runScenario('renderer failure, empty store, body-only save, one-action open, reload', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      const page = await preparePage(context);
      const intercepted = await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      check(intercepted.count >= 1, 'the spike module request was not intercepted');
      evidence(`renderer failure: aborted ${intercepted.count} production live module request(s)`);
      evidence(`status banner: ${JSON.stringify(FAILURE_BANNER)}`);

      await waitVisible(page.locator('.notes-panel'), 'thought capture panel');
      await waitForListState(page, 'empty');
      await waitVisible(page.locator('.notes-empty'), 'empty state');
      check(await page.locator('.notes-list').isHidden(), 'saved-thought list was visible on an empty store');
      check(await page.locator('.notes-read-error').isHidden(), 'read failure was shown for an empty store');
      check(await page.locator('.notes-unreadable').isHidden(), 'unreadable warning was shown for an empty store');
      checkEqual(await readRaw(page), [], 'fresh profile did not start with an empty store');
      evidence('empty store: empty state shown, no sample notes, read failure hidden');

      await openComposer(page);
      await waitForFailureBanner(page, { formUsable: true });
      checkEqual(await page.inputValue('.notes-title'), '', 'title field was not empty');
      checkEqual(await page.inputValue('.notes-body'), '', 'body field was not empty');
      check((await page.locator('.notes-starter').count()) >= 1, 'capture form did not offer starters');
      check(
        (await page.getAttribute('.notes-starter', 'aria-pressed')) !== 'true',
        'a starter was selected before the user chose one',
      );
      evidence(
        'banner at 1366x768: visible, top-center, in viewport, pointer-events none, z-index above notes root, form editable',
      );

      const body = 'The first line becomes the title\n\nA second paragraph stays complete.';
      const expectedTitle = firstNonBlankLine(body);
      await fillDraft(page, { body });
      check(
        (await page.getAttribute('.notes-starter', 'aria-pressed')) !== 'true',
        'the pristine body-only form marked a starter as selected',
      );
      await submitDraft(page);
      const id = await waitForSuccess(page);
      await waitHidden(page.locator('.notes-composer'), 'composer after save');
      evidence(`body-only save: committed ${id}`);

      const rows = await readRaw(page);
      checkEqual(rows.length, 1, 'body-only save did not write exactly one record');
      checkEqual(String(rows[0][0]), id, 'stored key is not the committed Entry ID');
      check(typeof rows[0][1] === 'string', 'stored Markdown is not a string');
      const markdown = rows[0][1];
      const parsed = await parseMarkdown(page, markdown);
      check(parsed.ok === true, 'stored Markdown did not parse with city-model');
      const entry = parsed.entry;
      checkEqual(entry.id, id, 'stored Entry ID differs from the key');
      checkEqual(entry.thread, id, 'stored thread ID is not the new thread');
      checkEqual(entry.event, 'start', 'stored Entry is not a start event');
      checkEqual(entry.title, expectedTitle, 'fallback title is not the first non-blank line');
      checkEqual(entry.district, 'Loose thoughts', 'stored district is not Loose thoughts');
      checkEqual(entry.body, normalizeBodyText(body), 'stored body differs from the submitted body');
      check(entry.kind === undefined && entry.lot === undefined, 'body-only capture wrote kind or lot');
      check(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(entry.created),
        'stored creation time is not a timezone-qualified timestamp',
      );
      check(!/^kind:/m.test(markdown) && !/^lot:/m.test(markdown), 'raw Markdown contains kind or lot');
      evidence('P3: raw Markdown parses as one Start_Entry with the expected metadata and body');

      await page.locator('.notes-open-thought').press('Enter');
      await assertReader(page, { title: expectedTitle, body });
      evidence('one-action keyboard open: Enter on the success control opened the committed thought');

      await backToThoughts(page);
      await page.reload();
      await waitForFailureBanner(page);
      await waitForListState(page, 'ready');
      const reloadedRows = await listRows(page);
      checkEqual(reloadedRows.length, 1, 'reload did not list exactly one thought');
      checkEqual(reloadedRows[0].id, id, 'reload listed a different thought ID');
      const reloadedRow = page.locator(`.notes-row[data-id="${id}"]`);
      await waitVisible(reloadedRow, 'reloaded note row');
      checkEqual(
        await reloadedRow.locator('.notes-row-title').textContent(),
        expectedTitle,
        'list title changed after reload',
      );
      await clickRow(page, id);
      await assertReader(page, { title: expectedTitle, body });
      evidence('reload: same profile found the note and read the complete body');
    });
  });
}

async function scenarioPendingAndFailure(browser, baseUrl) {
  await runScenario('pending save guard, deferred success, failed save retention, retry', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      await context.addInitScript(installInstrumentation, {});
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');
      await page.waitForFunction(() => Boolean(window.__tc), null, { timeout: PAGE_TIMEOUT });

      await page.evaluate(() => {
        window.__tc.gateWriteCommit = true;
      });
      await openComposer(page);
      const pendingBody = 'Pending thought must not report early';
      await fillDraft(page, { body: pendingBody });
      await page.evaluate(() => {
        const form = document.querySelector('.notes-form');
        const submit = new Event('submit', { bubbles: true, cancelable: true });
        form.dispatchEvent(submit);
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await page.waitForFunction(() => window.__tc.addCalls === 1 && window.__tc.commitHolds === 1, null, {
        timeout: PAGE_TIMEOUT,
      });
      const pendingState = await page.evaluate(() => ({
        successHidden: document.querySelector('.notes-success').hidden,
        saveDisabled: document.querySelector('.notes-save').disabled,
        saveText: document.querySelector('.notes-save').textContent,
        busy: document.querySelector('.notes-form').getAttribute('aria-busy'),
        body: document.querySelector('.notes-body').value,
      }));
      check(pendingState.successHidden, 'success was shown before the write was acknowledged');
      check(pendingState.saveDisabled, 'save control was not disabled while pending');
      checkEqual(pendingState.saveText, 'Saving…', 'save control did not show the pending label');
      checkEqual(pendingState.busy, 'true', 'form was not marked busy while pending');
      checkEqual(pendingState.body, pendingBody, 'draft was cleared while the save was pending');
      checkEqual((await readRaw(page)).length, 1, 'the native commit did not complete under the gate');
      evidence('pending: repeated submit produced one native add, no early success, draft retained');

      await page.evaluate(() => window.__tc.releaseCommit());
      const pendingId = await waitForSuccess(page);
      checkEqual(await page.evaluate(() => window.__tc.addCalls), 1, 'repeated submit started more than one write');
      checkEqual(await page.locator('.notes-row').count(), 1, 'pending save did not add exactly one row');
      evidence(`pending: released commit confirmed ${pendingId} once`);

      const failedBody = 'Failure keeps this draft for retry';
      await openComposer(page);
      await fillDraft(page, { body: failedBody });
      const beforeFailure = rawMap(await readRaw(page));
      await page.evaluate(() => {
        window.__tc.failNextAdd = true;
      });
      await submitDraft(page);
      await waitVisible(page.locator('.notes-form-error'), 'save failure alert');
      const failureText = (await page.textContent('.notes-form-error')).trim();
      checkEqual(
        failureText,
        'Your thought could not be saved. Your draft is still here, so you can try again.',
        'wrong failed-save message',
      );
      check(await page.locator('.notes-success').isHidden(), 'failed save showed success');
      check(await page.locator('.notes-composer').isVisible(), 'failed save closed the composer');
      checkEqual(await page.inputValue('.notes-body'), failedBody, 'failed save did not retain the draft');
      checkEqual(await page.locator('.notes-row').count(), 1, 'failed save was presented as a saved thought');
      checkEqual(rawMap(await readRaw(page)), beforeFailure, 'failed save changed stored records');
      await page.waitForFunction(() => window.__tc.failedAdds === 1, null, { timeout: PAGE_TIMEOUT });
      evidence('failed save: user-visible error, draft retained, no row and no stored change');

      await submitDraft(page);
      const retriedId = await waitForSuccess(page);
      check(await page.locator('.notes-form-error').isHidden(), 'retry kept the failure alert visible');
      checkEqual(await page.locator('.notes-row').count(), 2, 'retry did not add exactly one row');
      checkEqual((await readRaw(page)).length, 2, 'retry did not add exactly one record');
      checkEqual(await page.evaluate(() => window.__tc.addCalls), 3, 'unexpected native add count after retry');
      evidence(`retry: a fresh write committed ${retriedId} and preserved the failed draft body`);
    });
  });
}

async function scenarioDelayedReadMerge(browser, baseUrl) {
  await runScenario('successful save while the initial read is delayed and merged', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      await context.addInitScript(installInstrumentation, {});
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');

      const seedId = 'seed-before-read';
      const seedMarkdown = buildMarkdown({
        id: seedId,
        created: '2020-01-01T00:00:00Z',
        title: 'Seed before read',
        body: 'A note that existed before the delayed read.',
      });
      await putRaw(page, seedId, seedMarkdown);
      await page.evaluate(() => localStorage.setItem('__tcGateReads', '1'));
      await page.reload();
      await waitForFailureBanner(page);
      await page.waitForFunction(() => Boolean(window.__tc), null, { timeout: PAGE_TIMEOUT });
      await page.waitForFunction(() => window.__tc.readHolds >= 2, null, { timeout: PAGE_TIMEOUT });
      await waitForListState(page, 'loading');
      await waitVisible(page.locator('.notes-loading'), 'loading state');
      checkEqual(
        await page.evaluate(() => window.__tc.readHolds),
        2,
        'initial read did not freeze both native requests',
      );
      evidence('delayed read: getAllKeys and getAll snapshots are held after native success');

      const raceBody = 'Saved while the initial read is still delayed';
      await saveDraft(page, { body: raceBody });
      const raceId = await waitForSuccess(page);
      checkEqual(await page.evaluate(() => window.__tc.releaseReads), false, 'read gate released too early');
      const duringRace = rawMap(await readRaw(page));
      checkEqual(duringRace.size, 2, 'race save did not add exactly one record');
      checkEqual(duringRace.get(seedId), seedMarkdown, 'race save changed the prior record');
      evidence('delayed read: save confirmed while the stale read snapshot was frozen');

      await page.evaluate(() => window.__tc.releaseRead());
      await waitForListState(page, 'ready');
      const rows = await listRows(page);
      checkEqual(
        rows.map((row) => row.id),
        [raceId, seedId],
        'stale read removed or reordered the new note',
      );
      evidence('delayed read: stale result merged by ID and kept both notes newest first');
    });
  });
}

async function scenarioMatchingTitlesAndRaw(browser, baseUrl) {
  await runScenario('matching titles, separate reading, raw Markdown and occupied key', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');

      const sharedTitle = 'Same title';
      const olderBody = 'The older body under the shared title.';
      await saveDraft(page, { title: sharedTitle, body: olderBody });
      const olderId = await waitForSuccess(page);
      const afterFirst = rawMap(await readRaw(page));
      checkEqual(afterFirst.size, 1, 'first matching-title save did not write one record');

      const newerBody = 'The newer body under the shared title.';
      await saveDraft(page, { title: sharedTitle, body: newerBody });
      const newerId = await waitForSuccess(page);
      const afterSecond = rawMap(await readRaw(page));
      checkEqual(afterSecond.size, 2, 'second matching-title save did not append');
      checkEqual(afterSecond.get(olderId), afterFirst.get(olderId), 'second save changed the prior record');
      check(afterSecond.has(newerId), 'second save did not store the new record');

      const parsedList = await parseMarkdownList(page, [...afterSecond.values()]);
      const entries = parsedList.filter((item) => item.ok).map((item) => item.entry);
      checkEqual(entries.length, 2, 'stored matching-title records did not parse');
      const order = expectedOrder(entries);
      const rows = await listRows(page);
      checkEqual(
        rows.map((row) => row.id),
        order,
        'matching-title list is not newest first',
      );
      check(
        rows.every((row) => row.title === sharedTitle),
        'matching-title rows differ in title',
      );
      checkEqual(new Set(rows.map((row) => row.id)).size, 2, 'matching-title rows are not distinct');
      evidence('matching titles: two distinct rows, same title, newest-first order');

      await clickRow(page, olderId);
      await assertReader(page, { title: sharedTitle, body: olderBody });
      await backToThoughts(page);
      await clickRow(page, newerId);
      await assertReader(page, { title: sharedTitle, body: newerBody });
      await backToThoughts(page);
      evidence('matching titles: each thought opens and reads its own body');

      const beforeDuplicate = rawMap(await readRaw(page));
      const duplicate = await attemptDuplicateAdd(page, olderId, '--- overwrite attempt ---');
      checkEqual(duplicate.ok, false, 'native add with an occupied key was accepted');
      checkEqual(duplicate.name, 'ConstraintError', `native duplicate add failed with ${duplicate.name}`);
      const afterDuplicate = rawMap(await readRaw(page));
      checkEqual(afterDuplicate, beforeDuplicate, 'rejected duplicate add changed stored data');
      evidence('P4: occupied key rejected with ConstraintError; every prior key/value unchanged');
    });
  });
}

async function scenarioEmptyState(browser, baseUrl) {
  await runScenario('successful empty read and invalid drafts without writes', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');
      checkEqual(await page.getAttribute('#thought-capture', 'data-list-state'), 'empty', 'wrong empty list state');
      await waitVisible(page.locator('.notes-empty'), 'empty state');
      check(await page.locator('.notes-list').isHidden(), 'list was visible on an empty read');
      check(await page.locator('.notes-read-error').isHidden(), 'empty read was reported as a read failure');
      check(await page.locator('.notes-unreadable').isHidden(), 'empty read showed an unreadable warning');
      const emptySnapshot = await readRaw(page);
      checkEqual(emptySnapshot, [], 'empty read created sample notes');
      evidence('empty read: empty state only, no read failure, no unreadable warning, no records');

      await openComposer(page);
      await page.fill('.notes-body', '   \n\t ');
      await submitDraft(page);
      await waitForFormError(page, 'Add a thought before saving.');
      checkEqual(await readRaw(page), emptySnapshot, 'whitespace-only draft wrote a record');
      await page.click('.notes-starter');
      checkEqual(
        await page.getAttribute('.notes-starter', 'aria-pressed'),
        'true',
        'the chosen starter was not reflected on its control',
      );
      await submitDraft(page);
      await waitForFormError(page, 'Replace or extend the starter before saving.');
      checkEqual(await readRaw(page), emptySnapshot, 'unchanged starter draft wrote a record');
      evidence('invalid drafts: whitespace and unchanged starter explained, raw store snapshot unchanged');
    });
  });
}

async function scenarioReadFailure(browser, baseUrl) {
  await runScenario('store-wide read failure is not an empty collection', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      await context.addInitScript(installInstrumentation, { failReadOnce: true });
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'error');
      await page.waitForFunction(() => window.__tc?.failedReads === 1, null, { timeout: PAGE_TIMEOUT });
      const readErrorText = (await page.textContent('.notes-read-error')).trim();
      checkEqual(
        readErrorText,
        "Saved thoughts couldn't be loaded. Writing still works; reload the page to try again.",
        'wrong store-wide read failure message',
      );
      check(await page.locator('.notes-empty').isHidden(), 'read failure presented an empty collection');
      check(await page.locator('.notes-unreadable').isHidden(), 'read failure was reported as unreadable records');
      checkEqual(await page.getAttribute('#thought-capture', 'data-list-state'), 'error', 'wrong read failure state');
      checkEqual(await readRaw(page), [], 'read failure occurred with records present');
      evidence('read failure: native read transaction aborted, distinct error shown, empty state hidden');

      await saveDraft(page, { body: 'Capture works even when the list cannot load' });
      await waitForSuccess(page);
      checkEqual((await readRaw(page)).length, 1, 'capture did not commit while the list read had failed');
      evidence('read failure: capture remained usable while the list stayed failed');
    });
  });
}

async function scenarioUnreadableRecord(browser, baseUrl) {
  await runScenario('unreadable records beside a valid note are reported and untouched', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');

      const validId = 'readable-note';
      const validMarkdown = buildMarkdown({
        id: validId,
        created: '2026-12-01T10:00:00+07:00',
        title: 'Readable thought',
        body: 'This valid body must remain readable.',
      });
      const malformedKey = 'broken-record';
      const malformedValue = 'this is not a Markdown note';
      const mismatchKey = 'mismatched-key';
      const mismatchValue = buildMarkdown({
        id: 'a-different-id',
        created: '2026-12-01T11:00:00+07:00',
        title: 'Mismatched ID',
        body: 'The parsed ID does not match this key.',
      });
      await putRaw(page, validId, validMarkdown);
      await putRaw(page, malformedKey, malformedValue);
      await putRaw(page, mismatchKey, mismatchValue);
      const before = rawMap(await readRaw(page));
      checkEqual(before.size, 3, 'test records were not seeded');

      await page.reload();
      await waitForFailureBanner(page);
      await waitForListState(page, 'ready');
      await waitVisible(page.locator('.notes-unreadable'), 'unreadable warning');
      check(await page.locator('.notes-read-error').isHidden(), 'unreadable records were reported as a store failure');
      check(await page.locator('.notes-empty').isHidden(), 'unreadable records presented the empty state');
      const warning = (await page.textContent('.notes-unreadable')).trim();
      checkEqual(
        warning,
        "2 saved records couldn't be read and were left untouched. Other thoughts are still shown.",
        'wrong unreadable-record warning',
      );
      const rows = await listRows(page);
      checkEqual(
        rows.map((row) => row.id),
        [validId],
        'readable notes were hidden or unreadable notes listed',
      );
      checkEqual(rows[0].title, 'Readable thought', 'readable note title changed');
      await clickRow(page, validId);
      await assertReader(page, { title: 'Readable thought', body: 'This valid body must remain readable.' });
      await backToThoughts(page);
      const after = rawMap(await readRaw(page));
      checkEqual(after, before, 'reading unreadable records modified stored data');
      evidence('mixed read: warning separate from store failure, valid note readable, all records unchanged');
    });
  });
}

async function scenarioNarrowLongAndLiteral(browser, baseUrl) {
  await runScenario('390x844 long title truncates only in the list and HTML stays literal', async () => {
    await withContext(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }, async (context) => {
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');

      const title = `<em>curiosity</em> ${'Long title '.repeat(14)}end`;
      const body = `A literal <em>curiosity</em> stays text.\n\n${'unbroken'.repeat(44)}\nFinal line.`;
      await openComposer(page);
      await waitForFailureBanner(page, { formUsable: true });
      evidence(
        'banner at 390x844: visible, top-center, in viewport, pointer-events none, z-index above notes root, form editable',
      );
      await fillDraft(page, { title, body });
      await submitDraft(page);
      const id = await waitForSuccess(page);
      await waitVisible(page.locator(`.notes-row[data-id="${id}"]`), 'long-title row');

      const listLayout = await page.evaluate(() => {
        const row = document.querySelector('.notes-row');
        const titleNode = row?.querySelector('.notes-row-title');
        const panel = document.querySelector('.notes-panel');
        const style = getComputedStyle(titleNode);
        return {
          text: titleNode.textContent,
          overflowX: style.overflowX,
          textOverflow: style.textOverflow,
          whiteSpace: style.whiteSpace,
          titleClient: titleNode.clientWidth,
          titleScroll: titleNode.scrollWidth,
          rowRight: row.getBoundingClientRect().right,
          panelRight: panel.getBoundingClientRect().right,
          documentScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          hasElement: titleNode.querySelector('em') !== null,
        };
      });
      checkEqual(listLayout.text, title, 'list row did not keep the full title text');
      checkEqual(listLayout.overflowX, 'hidden', 'list title is not clipped');
      checkEqual(listLayout.textOverflow, 'ellipsis', 'list title does not use an ellipsis');
      checkEqual(listLayout.whiteSpace, 'nowrap', 'list title is not single-line');
      check(listLayout.titleScroll > listLayout.titleClient, 'long title did not overflow the list row');
      check(listLayout.rowRight <= listLayout.panelRight + 0.5, 'list row escaped the panel width');
      check(
        listLayout.documentScrollWidth <= listLayout.viewportWidth + 1,
        'long title caused horizontal page overflow',
      );
      checkEqual(listLayout.hasElement, false, 'HTML-like title became an element in the list');
      evidence('390x844 list: long title is clipped with ellipsis inside the panel, no HTML element');

      await clickRow(page, id);
      const readerLayout = await page.evaluate(() => {
        const titleNode = document.querySelector('.notes-reader-title');
        const bodyNode = document.querySelector('.notes-reader-body');
        const titleStyle = getComputedStyle(titleNode);
        const bodyStyle = getComputedStyle(bodyNode);
        return {
          title: titleNode.textContent,
          body: bodyNode.textContent,
          titleEm: titleNode.querySelector('em') !== null,
          bodyEm: bodyNode.querySelector('em') !== null,
          titleOverflowWrap: titleStyle.overflowWrap,
          titleTextOverflow: titleStyle.textOverflow,
          bodyWhiteSpace: bodyStyle.whiteSpace,
          bodyOverflowWrap: bodyStyle.overflowWrap,
          titleClient: titleNode.clientWidth,
          titleScroll: titleNode.scrollWidth,
          bodyClient: bodyNode.clientWidth,
          bodyScroll: bodyNode.scrollWidth,
        };
      });
      checkEqual(readerLayout.title, title, 'reader did not show the full long title');
      checkEqual(readerLayout.body, normalizeBodyText(body), 'reader did not show the complete body');
      checkEqual(readerLayout.titleEm, false, 'HTML-like title became an element in the reader');
      checkEqual(readerLayout.bodyEm, false, 'HTML-like body became an element in the reader');
      checkEqual(readerLayout.titleTextOverflow, 'clip', 'reader title is still ellipsized');
      checkEqual(readerLayout.bodyWhiteSpace, 'pre-wrap', 'reader body does not preserve line breaks');
      check(readerLayout.titleOverflowWrap !== 'normal', 'reader title does not wrap long text');
      check(readerLayout.bodyOverflowWrap !== 'normal', 'reader body does not wrap long text');
      check(readerLayout.titleScroll <= readerLayout.titleClient + 1, 'reader title overflows horizontally');
      check(readerLayout.bodyScroll <= readerLayout.bodyClient + 1, 'reader body overflows horizontally');
      evidence('390x844 reader: full title and body wrap; <em>curiosity</em> remains literal text');
    });
  });
}

async function scenarioOrderingProperty(browser, baseUrl) {
  await runScenario('P5 browser fixture orders by creation instant, not native key order', async () => {
    await withContext(browser, { viewport: { width: 1366, height: 768 } }, async (context) => {
      const page = await preparePage(context);
      await failRenderer(page);
      await page.goto(baseUrl);
      await waitForFailureBanner(page);
      await waitForListState(page, 'empty');

      const records = [
        {
          id: 'key-a-oldest',
          created: '2026-11-30T10:00:00+07:00',
          title: 'Oldest',
          body: 'The oldest thought.',
        },
        {
          id: 'key-b-tie',
          created: '2026-12-01T10:00:00+07:00',
          title: 'Tie B',
          body: 'Tied instant, lower ID.',
        },
        {
          id: 'key-c-tie',
          created: '2026-12-01T10:00:00+07:00',
          title: 'Tie C',
          body: 'Tied instant, higher ID.',
        },
        {
          id: 'key-d-newest',
          created: '2026-12-02T10:00:00+07:00',
          title: 'Newest',
          body: 'The newest thought.',
        },
      ];
      const nativeKeyOrder = ['key-a-oldest', 'key-b-tie', 'key-c-tie', 'key-d-newest'];
      const creationOrder = ['key-d-newest', 'key-b-tie', 'key-c-tie', 'key-a-oldest'];

      // Deliberately seed out of key order; native IndexedDB still enumerates
      // by key, so this fixture proves the UI does not follow that order.
      for (const id of ['key-d-newest', 'key-b-tie', 'key-a-oldest', 'key-c-tie']) {
        const record = records.find((item) => item.id === id);
        await putRaw(page, id, buildMarkdown(record));
      }
      const actualNativeOrder = (await readRaw(page)).map(([key]) => String(key));
      checkEqual(actualNativeOrder, nativeKeyOrder, 'native cursor did not enumerate by key order');
      check(
        actualNativeOrder.join('|') !== creationOrder.join('|'),
        'fixture did not distinguish key and creation order',
      );

      await page.reload();
      await waitForFailureBanner(page);
      await waitForListState(page, 'ready');
      const uiOrder = (await listRows(page)).map((row) => row.id);
      checkEqual(uiOrder, creationOrder, 'list did not order by creation instant with ties by Entry ID');
      check(
        uiOrder.join('|') !== actualNativeOrder.join('|'),
        'list followed native key order instead of creation order',
      );
      evidence(`P5 browser fixture: native cursor [${actualNativeOrder.join(', ')}] -> UI [${uiOrder.join(', ')}]`);
      evidence('P5 full input-permutation independence is covered by the Wave 2 fast-check property test');
    });
  });
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  console.log('Thought capture browser verification (real IndexedDB, fresh profiles)');
  const wallStart = performance.now();

  server = await startVite();
  console.log(`Owned Vite server: ${server.baseUrl}`);

  browser = await chromium.launch({ channel: 'chromium', headless: true });
  console.log(`Chromium: ${browser.version()}`);
  console.log('');

  await scenarioPrimaryFlow(browser, server.baseUrl);
  await scenarioPendingAndFailure(browser, server.baseUrl);
  await scenarioDelayedReadMerge(browser, server.baseUrl);
  await scenarioMatchingTitlesAndRaw(browser, server.baseUrl);
  await scenarioEmptyState(browser, server.baseUrl);
  await scenarioReadFailure(browser, server.baseUrl);
  await scenarioUnreadableRecord(browser, server.baseUrl);
  await scenarioNarrowLongAndLiteral(browser, server.baseUrl);
  await scenarioOrderingProperty(browser, server.baseUrl);

  const wallMs = Math.round(performance.now() - wallStart);
  const passed = results.filter((item) => item.ok).length;
  const failed = results.length - passed;
  console.log('');
  console.log(
    `Summary: ${passed}/${results.length} scenarios passed, ${failed} failed; wall ${(wallMs / 1000).toFixed(1)} s`,
  );
  if (failed > 0) {
    for (const item of results.filter((entry) => !entry.ok)) {
      console.log(`  FAILED ${item.name}: ${item.error}`);
    }
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error('');
  console.error(`VERIFICATION ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await server.stop();
}
