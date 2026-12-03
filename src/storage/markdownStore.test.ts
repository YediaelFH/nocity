import { describe, expect, it } from 'vitest';
import type { UseStore } from 'idb-keyval';
import { serializeEntry } from '../core';
import type { Entry } from '../core';
import { backfillLots } from '../notes';
import { createMarkdownStore, MarkdownReplaceError, type MarkdownStore } from './markdownStore';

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
  abortCount = 0;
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

  abort(error?: DOMException): void {
    this.abortCount += 1;
    this.error = error ?? this.error;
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
  readonly getCalls: Array<{ key: IDBValidKey; request: FakeRequest<unknown> }> = [];
  readonly request = new FakeRequest<IDBValidKey>();
  keys: IDBValidKey[] = [];
  values: unknown[] = [];
  keysError: DOMException | null = null;
  getError: DOMException | null = null;
  putError: DOMException | null = null;

  add(value: unknown, key: IDBValidKey): IDBRequest<IDBValidKey> {
    this.addCalls.push([value, key]);
    return this.request as unknown as IDBRequest<IDBValidKey>;
  }

  get(key: IDBValidKey): IDBRequest<unknown> {
    const request = new FakeRequest<unknown>();
    this.getCalls.push({ key, request });
    queueMicrotask(() => {
      if (this.getError !== null) {
        request.fail(this.getError);
        return;
      }
      // Markdown keys are strings in these tests, so strict lookup is enough to
      // mirror what the object store would return for the key.
      const index = this.keys.indexOf(key);
      request.succeed(index === -1 ? undefined : this.values[index]);
    });
    return request as unknown as IDBRequest<unknown>;
  }

  put(value: unknown, key: IDBValidKey): IDBRequest<IDBValidKey> {
    this.putCalls.push([value, key]);
    const request = new FakeRequest<IDBValidKey>();
    if (this.putError !== null) {
      const error = this.putError;
      queueMicrotask(() => request.fail(error));
    }
    return request as unknown as IDBRequest<IDBValidKey>;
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

/** Lets the fake's queued snapshot and replacement callbacks run. */
async function flushRequests(): Promise<void> {
  for (let remaining = 10; remaining > 0; remaining -= 1) {
    await Promise.resolve();
  }
}

/** A valid raw start note that lacks a lot, so backfill must replace it. */
function startRaw(id: string): string {
  const entry: Entry = {
    id,
    thread: id,
    event: 'start',
    created: '2026-12-01T09:00:00+07:00',
    title: id,
    district: 'Loose thoughts',
    body: 'Body.',
  };
  return serializeEntry(entry);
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

  it('replaces a matching record in one readwrite transaction and resolves only after commit', async () => {
    const { backend, store, modes } = createFixture();
    backend.keys = ['entry-1'];
    backend.values = ['# Before'];
    let resolved = false;

    const pending = store
      .transact((transaction) => {
        expect(transaction.records).toEqual([['entry-1', '# Before']]);
        transaction.replace('entry-1', '# Before', '# After');
        return 'committed';
      })
      .then((value) => {
        resolved = true;
        return value;
      });

    await flushRequests();
    expect(backend.getCalls).toHaveLength(1);
    expect(backend.putCalls).toEqual([['# After', 'entry-1']]);
    // The write request is queued, but the plan is not published yet.
    expect(resolved).toBe(false);

    backend.transaction.complete();
    await expect(pending).resolves.toBe('committed');
    expect(resolved).toBe(true);
    expect(modes).toEqual(['readwrite']);
    expect(backend.transaction.abortCount).toBe(0);
  });

  it('replaces through the single-record convenience and resolves after commit', async () => {
    const { backend, store } = createFixture();
    backend.keys = ['entry-1'];
    backend.values = ['old'];

    const pending = store.replace('entry-1', 'old', 'new');
    await flushRequests();
    expect(backend.putCalls).toEqual([['new', 'entry-1']]);

    backend.transaction.complete();
    await expect(pending).resolves.toBeUndefined();
  });

  it('rejects a missing key and never inserts or writes it', async () => {
    const { backend, store } = createFixture();

    const error = await store
      .transact((transaction) => {
        transaction.replace('entry-1', 'anything', 'new value');
      })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MarkdownReplaceError);
    expect((error as MarkdownReplaceError).id).toBe('entry-1');
    expect((error as MarkdownReplaceError).reason).toBe('missing');
    expect(backend.putCalls).toEqual([]);
    expect(backend.addCalls).toEqual([]);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects a stale expected value, aborts the transaction, and writes nothing', async () => {
    const { backend, store } = createFixture();
    backend.keys = ['entry-1'];
    backend.values = ['current'];

    const error = await store
      .transact((transaction) => {
        transaction.replace('entry-1', 'stale', 'new value');
      })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MarkdownReplaceError);
    expect((error as MarkdownReplaceError).id).toBe('entry-1');
    expect((error as MarkdownReplaceError).reason).toBe('changed');
    expect(backend.putCalls).toEqual([]);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('aborts the whole transaction when one replacement in a plan mismatches', async () => {
    const { backend, store } = createFixture();
    backend.keys = ['entry-1', 'entry-2'];
    backend.values = ['one', 'two'];

    const error = await store
      .transact((transaction) => {
        transaction.replace('entry-1', 'one', 'one-patched');
        transaction.replace('entry-2', 'stale', 'two-patched');
      })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MarkdownReplaceError);
    expect((error as MarkdownReplaceError).id).toBe('entry-2');
    expect((error as MarkdownReplaceError).reason).toBe('changed');
    // The first replacement was queued, but the abort discards it; nothing from
    // the plan becomes visible.
    expect(backend.putCalls).toEqual([['one-patched', 'entry-1']]);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects with the original request error when the replacement read fails', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The read failed.', 'UnknownError');
    backend.keys = ['entry-1'];
    backend.values = ['before'];
    backend.getError = error;

    const outcome = await store
      .transact((transaction) => {
        transaction.replace('entry-1', 'before', 'after');
      })
      .catch((reason: unknown) => reason);

    expect(outcome).toBe(error);
    expect(backend.putCalls).toEqual([]);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects with the original request error when a replacement write fails', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The write failed.', 'UnknownError');
    backend.keys = ['entry-1'];
    backend.values = ['before'];
    backend.putError = error;

    const outcome = await store
      .transact((transaction) => {
        transaction.replace('entry-1', 'before', 'after');
      })
      .catch((reason: unknown) => reason);

    expect(outcome).toBe(error);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects with the original transaction error when the read-plan-write transaction fails', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The transaction failed.', 'UnknownError');

    const pending = store.transact(() => 'planned');
    backend.transaction.fail(error);

    await expect(pending).rejects.toBe(error);
  });

  it('rejects with the original transaction error when the read-plan-write transaction aborts', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The transaction aborted.', 'AbortError');

    const pending = store.transact(() => 'planned');
    backend.transaction.abort(error);

    await expect(pending).rejects.toBe(error);
  });

  it('rejects with the plan error and aborts when the plan throws', async () => {
    const { backend, store } = createFixture();
    const error = new Error('unresolved placement conflict');
    backend.keys = ['entry-1'];
    backend.values = ['x'];

    await expect(
      store.transact(() => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects a plan that returns a promise instead of awaiting it inside the transaction', async () => {
    const { backend, store } = createFixture();

    await expect(store.transact(async () => 'late')).rejects.toBeInstanceOf(TypeError);
    expect(backend.transaction.abortCount).toBe(1);
    expect(backend.putCalls).toEqual([]);
  });

  it('keeps inserts insert-only inside the transaction', async () => {
    const { backend, store } = createFixture();
    backend.keys = ['entry-1'];
    backend.values = ['Existing'];

    const pending = store.transact((transaction) => {
      expect(transaction.records).toEqual([['entry-1', 'Existing']]);
      transaction.add('entry-2', '# New thought');
      return 'inserted';
    });

    await flushRequests();
    expect(backend.addCalls).toEqual([['# New thought', 'entry-2']]);
    expect(backend.putCalls).toEqual([]);

    backend.transaction.complete();
    await expect(pending).resolves.toBe('inserted');
  });

  it('rejects and aborts when an insert request fails inside the transaction', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The key already exists.', 'ConstraintError');

    const pending = store.transact((transaction) => {
      transaction.add('entry-1', 'duplicate');
    });

    await flushRequests();
    backend.request.fail(error);

    await expect(pending).rejects.toBe(error);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('rejects instead of planning when the snapshot read fails', async () => {
    const { backend, store } = createFixture();
    const error = new DOMException('The read failed.', 'UnknownError');
    backend.keysError = error;
    let planned = false;

    const outcome = await store
      .transact(() => {
        planned = true;
      })
      .catch((reason: unknown) => reason);

    expect(outcome).toBe(error);
    expect(planned).toBe(false);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('aborts a backfill and writes nothing when a raw value changed after the snapshot', async () => {
    const { backend, store } = createFixture();
    const raw = startRaw('entry-1');
    backend.keys = ['entry-1'];
    backend.values = [raw];

    const pending = backfillLots(store);
    // A second writer replaces the value after this transaction read its
    // snapshot but before its compare-and-set replacement runs.
    backend.keys = ['entry-1'];
    backend.values = [`${raw}\n`];

    const error = await pending.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MarkdownReplaceError);
    expect((error as MarkdownReplaceError).id).toBe('entry-1');
    expect((error as MarkdownReplaceError).reason).toBe('changed');
    expect(backend.putCalls).toEqual([]);
    expect(backend.addCalls).toEqual([]);
    expect(backend.transaction.abortCount).toBe(1);
  });

  it('aborts a backfill and writes nothing when the raw record disappeared after the snapshot', async () => {
    const { backend, store } = createFixture();
    const raw = startRaw('entry-1');
    backend.keys = ['entry-1'];
    backend.values = [raw];

    const pending = backfillLots(store);
    // A second writer removes the record between the snapshot and replacement.
    backend.keys = [];
    backend.values = [];

    const error = await pending.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MarkdownReplaceError);
    expect((error as MarkdownReplaceError).id).toBe('entry-1');
    expect((error as MarkdownReplaceError).reason).toBe('missing');
    expect(backend.putCalls).toEqual([]);
    expect(backend.addCalls).toEqual([]);
    expect(backend.transaction.abortCount).toBe(1);
  });
});
