import { createStore, entries, type UseStore } from 'idb-keyval';

/** Database that holds the raw Markdown records for local notes. */
export const MARKDOWN_DB_NAME = 'nocity-markdown';

/** Dedicated object store for raw Markdown, keyed by Entry ID. */
export const MARKDOWN_STORE_NAME = 'markdown';

/** Why a compare-and-set replacement did not match the stored record. */
export type MarkdownReplaceReason = 'missing' | 'changed';

/**
 * Raised when `replace` finds no record under the key or a raw value different
 * from the expected one.
 *
 * The transaction that raised it is aborted, so no request from the same plan
 * becomes visible. Callers can recover by reading a fresh snapshot and
 * replanning; retrying with the same stale snapshot will keep failing.
 */
export class MarkdownReplaceError extends Error {
  /** Entry ID the caller tried to replace. */
  readonly id: string;
  /** Whether the record was missing or its raw string had changed. */
  readonly reason: MarkdownReplaceReason;

  constructor(id: string, reason: MarkdownReplaceReason) {
    super(
      reason === 'missing'
        ? `Cannot replace "${id}": the record is missing.`
        : `Cannot replace "${id}": the stored Markdown changed.`,
    );
    this.name = 'MarkdownReplaceError';
    this.id = id;
    this.reason = reason;
  }
}

/**
 * Plan-scoped view of one `readwrite` transaction.
 *
 * `records` is the snapshot read when the transaction opened; the `add` and
 * `replace` methods queue requests on that same transaction. A plan must be
 * synchronous: every request it queues stays inside the transaction, which is
 * what makes read, plan, and write atomic against other tabs.
 */
export interface MarkdownTransaction {
  /**
   * Every stored pair as read in this transaction, in IndexedDB key order.
   *
   * Values are raw and unfiltered, exactly as `listRaw` returns them. The
   * snapshot does not change while the plan runs: a `readwrite` transaction
   * holds the object store, so no other tab can write until it commits.
   */
  readonly records: ReadonlyArray<readonly [IDBValidKey, unknown]>;
  /**
   * Queues an insert on this transaction. Rejects the whole transaction when
   * the key is already occupied; it never overwrites.
   */
  add(id: string, markdown: string): void;
  /**
   * Queues a compare-and-set replacement on this transaction.
   *
   * The current raw string must still equal `expectedRaw`; a missing key or a
   * different value aborts the transaction with `MarkdownReplaceError`. A
   * missing key is never created.
   */
  replace(id: string, expectedRaw: string, newRaw: string): void;
}

/**
 * Raw storage boundary: one Markdown string per Entry ID.
 *
 * The store treats values as opaque text. It does not parse notes, filter
 * records, or assume that a stored value is valid Markdown.
 */
export interface MarkdownStore {
  /**
   * Inserts one raw Markdown string under an Entry ID.
   *
   * Resolves only after the IndexedDB transaction commits. An occupied key is
   * rejected with the IndexedDB error and is never overwritten.
   */
  add(id: string, markdown: string): Promise<void>;
  /**
   * Replaces one raw Markdown string only if it still equals `expectedRaw`.
   *
   * Rejects with `MarkdownReplaceError` when the key is missing or the stored
   * value differs, and resolves only after the transaction commits. It never
   * inserts a missing key. This is the single-record form of
   * `transaction.replace`, sharing the same transaction boundary.
   */
  replace(id: string, expectedRaw: string, newRaw: string): Promise<void>;
  /** Reads every stored key/value pair without validating or filtering it. */
  listRaw(): Promise<ReadonlyArray<readonly [IDBValidKey, unknown]>>;
  /**
   * Runs one read-plan-write cycle inside a single `readwrite` transaction.
   *
   * The store reads every record, calls `plan` synchronously with that
   * snapshot, and commits the requests the plan queued. The promise resolves
   * with the plan's return value only after the transaction commits, so a
   * caller can publish the planned outcome knowing it is durable.
   *
   * The transaction aborts and the promise rejects with the first failure when
   * the plan throws, a request fails, or a replacement does not match. Nothing
   * from that plan becomes visible, including replacements issued before the
   * failure.
   *
   * `plan` must not await: an awaited promise would let the transaction go
   * inactive and another tab could write between the read and the write. A plan
   * that returns a thenable is rejected instead of being awaited.
   *
   * ```ts
   * const patches = await store.transact((transaction) => {
   *   const planned = planBackfill(transaction.records); // synchronous
   *   for (const patch of planned) {
   *     transaction.replace(patch.id, patch.expectedRaw, patch.newRaw);
   *   }
   *   return planned; // published only after commit
   * });
   * ```
   */
  transact<T>(plan: (transaction: MarkdownTransaction) => T): Promise<T>;
}

/** True when a value looks like the result of an `async` function. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    ((typeof value === 'object' && value !== null) || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Builds the raw store over a custom `idb-keyval` store.
 *
 * The `idb-keyval` dependency is reachable only at this boundary. Passing a
 * store keeps the module importable in tests without a real IndexedDB.
 */
export function createMarkdownStore(
  useStore: UseStore = createStore(MARKDOWN_DB_NAME, MARKDOWN_STORE_NAME),
): MarkdownStore {
  function transact<T>(plan: (transaction: MarkdownTransaction) => T): Promise<T> {
    return useStore('readwrite', (store) => {
      return new Promise<T>((resolve, reject) => {
        const transaction = store.transaction;
        const keys: IDBValidKey[] = [];
        const values: unknown[] = [];
        let unfinishedReads = 2;
        let failure: unknown;
        let failed = false;
        let outcome: { value: T } | undefined;

        /** Records the first failure and aborts, so nothing queued can commit. */
        const fail = (error: unknown): void => {
          if (!failed) {
            failed = true;
            failure = error;
          }
          try {
            transaction.abort();
          } catch {
            // The transaction already finished or was aborting for another
            // reason; the recorded failure still drives the rejection.
          }
        };

        const watchWrite = (request: IDBRequest<IDBValidKey>, fallback: string): void => {
          request.onerror = () => {
            fail(request.error ?? transaction.error ?? new Error(fallback));
          };
        };

        /** Runs the plan once both snapshot requests have produced their arrays. */
        const runPlan = (): void => {
          unfinishedReads -= 1;
          if (unfinishedReads > 0) {
            return;
          }
          const records: Array<readonly [IDBValidKey, unknown]> = keys.map(
            (key, index) => [key, values[index]] as const,
          );
          const context: MarkdownTransaction = {
            records,
            add(id, markdown) {
              watchWrite(store.add(markdown, id), 'Markdown insert failed');
            },
            replace(id, expectedRaw, newRaw) {
              // Read inside this transaction rather than trusting the snapshot,
              // so the comparison and the write share the store lock.
              const read = store.get(id);
              read.onerror = () => {
                fail(read.error ?? transaction.error ?? new Error('Markdown read failed'));
              };
              read.onsuccess = () => {
                const current: unknown = read.result;
                if (current === undefined) {
                  fail(new MarkdownReplaceError(id, 'missing'));
                  return;
                }
                if (current !== expectedRaw) {
                  fail(new MarkdownReplaceError(id, 'changed'));
                  return;
                }
                // The key exists in this transaction, so `put` can only update
                // the record; it cannot create the missing key a replacement
                // must not insert.
                watchWrite(store.put(newRaw, id), 'Markdown replace failed');
              };
            },
          };
          try {
            const planned = plan(context);
            if (isThenable(planned)) {
              fail(new TypeError('A Markdown transaction plan must stay synchronous.'));
              return;
            }
            outcome = { value: planned };
          } catch (error) {
            fail(error);
          }
        };

        const watchRead = <R>(request: IDBRequest<R>): void => {
          request.onerror = () => {
            fail(request.error ?? transaction.error ?? new Error('Markdown read failed'));
          };
        };

        const keysRequest = store.getAllKeys();
        const valuesRequest = store.getAll();
        watchRead(keysRequest);
        watchRead(valuesRequest);
        keysRequest.onsuccess = () => {
          keys.push(...keysRequest.result);
          runPlan();
        };
        valuesRequest.onsuccess = () => {
          values.push(...valuesRequest.result);
          runPlan();
        };

        transaction.oncomplete = () => {
          if (failed) {
            reject(failure);
            return;
          }
          if (outcome === undefined) {
            reject(new Error('The Markdown transaction completed without a plan.'));
            return;
          }
          resolve(outcome.value);
        };
        transaction.onerror = () => {
          reject(failed ? failure : (transaction.error ?? new Error('Markdown transaction failed')));
        };
        transaction.onabort = () => {
          reject(failed ? failure : (transaction.error ?? new Error('Markdown transaction aborted')));
        };
      });
    });
  }

  return {
    add(id, markdown) {
      return useStore('readwrite', (store) => {
        return new Promise<void>((resolve, reject) => {
          // `add` is insert-only: an existing key raises ConstraintError
          // instead of replacing the stored Markdown.
          const request = store.add(markdown, id);
          const transaction = store.transaction;

          request.onerror = () => {
            reject(request.error ?? transaction.error ?? new Error('Markdown write failed'));
          };
          transaction.oncomplete = () => {
            resolve();
          };
          transaction.onerror = () => {
            reject(request.error ?? transaction.error ?? new Error('Markdown write failed'));
          };
          transaction.onabort = () => {
            reject(transaction.error ?? request.error ?? new Error('Markdown write aborted'));
          };
        });
      });
    },

    replace(id, expectedRaw, newRaw) {
      // Reads the record set so the comparison runs in the same transaction as
      // the write. The record count is the number of stored notes, and keeping
      // one transaction implementation is worth that read.
      return transact((transaction) => {
        transaction.replace(id, expectedRaw, newRaw);
      });
    },

    async listRaw() {
      // `entries` returns every pair in the object store. Read failures reject
      // and are not turned into an empty result.
      return entries<IDBValidKey, unknown>(useStore);
    },

    transact,
  };
}

/** Default store used by the application. */
export const markdownStore: MarkdownStore = createMarkdownStore();

/** Inserts one raw Markdown string through the default store. */
export function add(id: string, markdown: string): Promise<void> {
  return markdownStore.add(id, markdown);
}

/** Reads every raw record through the default store. */
export function listRaw(): Promise<ReadonlyArray<readonly [IDBValidKey, unknown]>> {
  return markdownStore.listRaw();
}
