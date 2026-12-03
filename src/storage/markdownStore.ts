import { createStore, entries, type UseStore } from 'idb-keyval';

/** Database that holds the raw Markdown records for local notes. */
export const MARKDOWN_DB_NAME = 'nocity-markdown';

/** Dedicated object store for raw Markdown, keyed by Entry ID. */
export const MARKDOWN_STORE_NAME = 'markdown';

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
  /** Reads every stored key/value pair without validating or filtering it. */
  listRaw(): Promise<ReadonlyArray<readonly [IDBValidKey, unknown]>>;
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

    async listRaw() {
      // `entries` returns every pair in the object store. Read failures reject
      // and are not turned into an empty result.
      return entries<IDBValidKey, unknown>(useStore);
    },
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
