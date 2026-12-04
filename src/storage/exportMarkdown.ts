import { strToU8, zipSync } from 'fflate';

/**
 * Read-only source of raw Markdown records for an archive export.
 *
 * Only `listRaw` is required: the export never writes, so a full
 * `MarkdownStore` conforms structurally without exposing mutations here.
 */
export interface MarkdownArchiveSource {
  /** Every stored pair as `[key, raw value]`, without validating either. */
  listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>>;
}

/** One generated archive and how many Markdown records it contains. */
export interface MarkdownArchive {
  /** ZIP archive bytes, one `.md` file per exported record. */
  zip: Uint8Array<ArrayBuffer>;
  /** Number of records included; non-string pairs are not counted. */
  count: number;
}

/** Delay before the object URL is revoked, in milliseconds. */
const REVOKE_DELAY_MS = 1000;

/** Replaces everything outside the safe filename alphabet with `_`. */
function sanitizeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/gu, '_');
}

/**
 * Builds a ZIP archive holding one Markdown file per raw string record.
 *
 * Pairs whose key or value is not a string are skipped, because only string
 * values can be written verbatim as Markdown text. Each entry is named
 * `${sanitized key}.md`; characters outside `[A-Za-z0-9._-]` become `_`.
 * Sanitized names that collide get `-2`, `-3`, and so on before the extension,
 * so the archive never contains duplicate paths.
 */
export function buildMarkdownArchive(records: ReadonlyArray<readonly [unknown, unknown]>): MarkdownArchive {
  const files: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  let count = 0;

  for (const [key, value] of records) {
    if (typeof key !== 'string' || typeof value !== 'string') {
      continue;
    }

    const stem = sanitizeKey(key);
    let name = `${stem}.md`;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${stem}-${suffix}.md`;
      suffix += 1;
    }

    usedNames.add(name);
    files[name] = strToU8(value);
    count += 1;
  }

  return { zip: zipSync(files), count };
}

/** Formats a local calendar date as `YYYY-MM-DD` for the download name. */
function downloadDate(now: Date): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Downloads every raw string record as a ZIP of Markdown files.
 *
 * Reads only through `listRaw`; it never calls `add`, `replace`, or
 * `transact`, so storage is left untouched. The archive is offered as
 * `nocity-notes-YYYY-MM-DD.zip` through a temporary anchor, and its object URL
 * is revoked after one second.
 */
export async function downloadMarkdownArchive(store: MarkdownArchiveSource): Promise<void> {
  const records = await store.listRaw();
  const { zip } = buildMarkdownArchive(records);

  const blob = new Blob([zip], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `nocity-notes-${downloadDate(new Date())}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
