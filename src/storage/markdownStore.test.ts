import { describe, expect, it } from 'vitest';
import type { UseStore } from 'idb-keyval';
import { createMarkdownStore, type MarkdownStore } from './markdownStore';

/** Controllable `IDBRequest`: handlers fire only when the test says so. */
class FakeRequest<T> {
  result: T | undefined = undefined;
  error: DOMException | null = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  oncomplete: (() => void) | null = null;
  onabort: (() => void) | null = null;

  succeed(result: T): void {
    this.result = result;
    this.onsuccess?.();
  }

  fail(error: DOMException): void {
    this.error = error;
    this.onerror?.();
  }
}

/** Transaction whose completion, failure, and abort are under test control. */
class FakeTransaction {
  error: DOMException | null = null;
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  complete(): void {
    this.oncomplete?.();
  }

  fail(error: DOMException): void {
    this.error = error;
    this.onerror?.();
  }

  abort(error: DOMException): void {
    this.error = error;
    this.onabort?.();
  }
}

/** Schedules a request outcome after `idb-keyval` has attached its handlers. */
function autoRequest<T>(result: T, error: DOMException | null): FakeRequest<T> {
  const request = new FakeRequest<T>();
  request.result = result;
  queueMicrotask(() => {
    if (error !== null) {
      request.fail(error);
    } else {
      request.succeed(result);
    }
  });
  return request;
}

/** In-memory stand-in for one object store; no IndexedDB or browser involved. */
class FakeObjectStore {
  readonly transaction = new FakeTransaction();
  readonly addCalls: Array<readonly [value: unknown, key: IDBValidKey]> = [];
  readonly putCalls: Array<readonly [value: unknown, key: IDBValidKey]> = [];
  readonly request = new FakeRequest<IDBValidKey>();
  keys: IDBValidKey[] = [];
  values: unknown[] = [];
  keysError: DOMException | null = null;

  add(value: unknown, key: IDBValidKey): IDBRequest<IDBValidKey> {
    this.addCalls.push([value, key]);
    return this.request as unknown as IDBRequest<IDBValidKey>;
  }

  put(value: unknown, key: IDBValidKey): IDBRequest<IDBValidKey> {
    this.putCalls.push([value, key]);
    return new FakeRequest<IDBValidKey>() as unknown as IDBRequest<IDBValidKey>;
  }

  getAllKeys(): IDBRequest<IDBValidKey[]> {
    return autoRequest(this.keys, this.keysError) as unknown as IDBRequest<IDBValidKey[]>;
  }

  getAll(): IDBRequest<unknown[]> {
    return autoRequest(this.values, null) as unknown as IDBRequest<unknown[]>;
  }
}

interface Fixture {
  backend: FakeObjectStore;
  store: MarkdownStore;
  modes: IDBTransactionMode[];
}

/**
 * Builds the adapter over a controllable `UseStore`. When `rejectWith` is set,
 * opening the store fails before the callback runs, like an unavailable database.
 */
function createFixture(rejectWith?: unknown): Fixture {
  const backend = new FakeObjectStore();
  const modes: IDBTransactionMode[] = [];
  const useStore: UseStore = (mode, callback) => {
    modes.push(mode);
    if (rejectWith !== undefined) {
      return Promise.reject(rejectWith);
    }
    return Promise.resolve(callback(backend as unknown as IDBObjectStore));
  };
  return { backend, store: createMarkdownStore(useStore), modes };
}

describe('createMarkdownStore', () => {
  it('inserts with add, not put, and resolves only after the transaction commits', async () => {
    const { backend, store, modes } = createFixture();
    let resolved = false;

    const pending = store.add('entry-1', '# First thought').then(() => {
      resolved = true;
    });

    expect(modes).toEqual(['readwrite']);
    expect(backend.addCalls).toEqual([['# First thought', 'entry-1']]);
    expect(backend.putCalls).toEqual([]);

    // A successful request is not enough: the adapter waits for the commit.
    backend.request.succeed('entry-1');
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);

    backend.transaction.complete();
    await pending;
    expect(resolved).toBe(true);
  });

  it('rejects an occupied key with the original request error and never overwrites', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The key already exists.', 'ConstraintError');

    const pending = store.add('entry-1', 'new text');
    backend.request.fail(error);

    await expect(pending).rejects.toBe(error);
    expect(backend.addCalls).toHaveLength(1);
    expect(backend.putCalls).toEqual([]);
  });

  it('rejects with the original transaction error when the transaction fails', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The transaction failed.', 'UnknownError');

    const pending = store.add('entry-1', 'text');
    backend.transaction.fail(error);

    await expect(pending).rejects.toBe(error);
  });

  it('rejects with the original transaction error when the transaction aborts', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The transaction aborted.', 'AbortError');

    const pending = store.add('entry-1', 'text');
    backend.transaction.abort(error);

    await expect(pending).rejects.toBe(error);
  });

  it('reads raw pairs in a readonly transaction without filtering them', async () => {
    const { backend, store, modes } = createFixture();
    const pairs: Array<[IDBValidKey, unknown]> = [
      ['entry-1', '# Markdown'],
      [42, { not: 'a string' }],
    ];
    backend.keys = pairs.map(([key]) => key);
    backend.values = pairs.map(([, value]) => value);

    await expect(store.listRaw()).resolves.toStrictEqual(pairs);
    expect(modes).toEqual(['readonly']);
  });

  it('surfaces a store-wide read failure instead of an empty list', async () => {
    const error = new Error('database unavailable');
    const { store } = createFixture(error);

    const outcome = await store.listRaw().then(
      () => 'resolved' as const,
      (reason: unknown) => reason,
    );

    expect(outcome).toBe(error);
  });

  it('surfaces a failed read request instead of an empty list', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The read failed.', 'UnknownError');
    backend.keysError = error;

    const outcome = await store.listRaw().then(
      () => 'resolved' as const,
      (reason: unknown) => reason,
    );

    expect(outcome).toBe(error);
  });
});
