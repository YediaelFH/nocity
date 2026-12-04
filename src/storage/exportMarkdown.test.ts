import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, type Unzipped } from 'fflate';
import { buildMarkdownArchive, downloadMarkdownArchive } from './exportMarkdown';

/** Delay the implementation waits before revoking the object URL. */
const REVOKE_DELAY_MS = 1000;

/** Reads one entry, failing the test instead of returning `undefined`. */
function entryBytes(files: Unzipped, name: string): Uint8Array {
  const bytes = files[name];
  if (bytes === undefined) {
    throw new Error(`expected an archive entry named "${name}"`);
  }
  return bytes;
}

interface FakeAnchor {
  href: string;
  download: string;
  clicked: number;
  removed: number;
  click(): void;
  remove(): void;
}

/** Installs a minimal document so the download path can run without a browser. */
function installFakeDocument(): { anchor: FakeAnchor; appended: FakeAnchor[] } {
  const anchor: FakeAnchor = {
    href: '',
    download: '',
    clicked: 0,
    removed: 0,
    click() {
      this.clicked += 1;
    },
    remove() {
      this.removed += 1;
    },
  };
  const appended: FakeAnchor[] = [];
  vi.stubGlobal('document', {
    createElement: () => anchor,
    body: {
      appendChild: (node: FakeAnchor) => {
        appended.push(node);
      },
    },
  });
  return { anchor, appended };
}

/** Store that records every boundary call so mutations are visible to the test. */
class RecordingStore {
  listCalls = 0;
  addCalls = 0;
  replaceCalls = 0;
  transactCalls = 0;

  constructor(private readonly records: ReadonlyArray<readonly [unknown, unknown]>) {}

  async listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>> {
    this.listCalls += 1;
    return this.records;
  }

  async add(): Promise<void> {
    this.addCalls += 1;
    throw new Error('export must not call add');
  }

  async replace(): Promise<void> {
    this.replaceCalls += 1;
    throw new Error('export must not call replace');
  }

  async transact(): Promise<never> {
    this.transactCalls += 1;
    throw new Error('export must not call transact');
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('buildMarkdownArchive', () => {
  const markdown = [
    '# Café notes ☕',
    '',
    'Ünïcödé across lines — 東京 and 🚀.',
    '',
    '- first item',
    '- second item',
    '',
    '```ts',
    'const greeting = "halo";',
    '```',
  ].join('\n');

  it('stores Unicode and multi-line Markdown byte-for-byte', () => {
    const { zip, count } = buildMarkdownArchive([['café', markdown]]);

    expect(count).toBe(1);
    const files = unzipSync(zip);
    expect(Object.keys(files)).toStrictEqual(['caf_.md']);
    expect(entryBytes(files, 'caf_.md')).toStrictEqual(strToU8(markdown));
    expect(strFromU8(entryBytes(files, 'caf_.md'))).toBe(markdown);
  });

  it('skips records whose key or value is not a string', () => {
    const records: Array<readonly [unknown, unknown]> = [
      [42, 'numeric key'],
      ['number', 42],
      ['nil', null],
      ['missing', undefined],
      ['object', { body: 'not raw text' }],
      ['array', ['not raw text']],
      ['kept', '# kept'],
    ];

    const { zip, count } = buildMarkdownArchive(records);
    const files = unzipSync(zip);

    expect(count).toBe(1);
    expect(Object.keys(files)).toStrictEqual(['kept.md']);
    expect(strFromU8(entryBytes(files, 'kept.md'))).toBe('# kept');
  });

  it('produces an empty archive and count 0 for an empty store', () => {
    const { zip, count } = buildMarkdownArchive([]);

    expect(count).toBe(0);
    expect(zip).toBeInstanceOf(Uint8Array);
    expect(unzipSync(zip)).toStrictEqual({});
  });

  it('gives every sanitized filename a unique name', () => {
    const records: Array<readonly [unknown, unknown]> = [
      ['a b', 'space'],
      ['a/b', 'slash'],
      ['a:b', 'colon'],
      ['café', 'accent'],
      ['📝', 'memo'],
      ['📓', 'notebook'],
    ];

    const { zip, count } = buildMarkdownArchive(records);
    const names = Object.keys(unzipSync(zip)).sort();

    expect(count).toBe(6);
    expect(names).toStrictEqual(['a_b-2.md', 'a_b-3.md', 'a_b.md', 'caf_.md', '_-2.md', '_.md'].sort());
    expect(new Set(names).size).toBe(names.length);
    expect(strFromU8(entryBytes(unzipSync(zip), 'caf_.md'))).toBe('accent');
  });
});

describe('downloadMarkdownArchive', () => {
  it('downloads through a temporary anchor without mutating the store', async () => {
    const { anchor, appended } = installFakeDocument();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:nocity-test');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.useFakeTimers();

    const store = new RecordingStore([
      ['first', '# First'],
      ['second', '# Second'],
      ['ignored', 7],
    ]);

    const outcome = await downloadMarkdownArchive(store);

    expect(outcome).toBeUndefined();
    expect(store.listCalls).toBe(1);
    expect(store.addCalls).toBe(0);
    expect(store.replaceCalls).toBe(0);
    expect(store.transactCalls).toBe(0);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    if (!(blob instanceof Blob)) {
      throw new Error('expected an application/zip Blob');
    }
    expect(blob.type).toBe('application/zip');
    const archived = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(archived).sort()).toStrictEqual(['first.md', 'second.md']);
    expect(strFromU8(entryBytes(archived, 'first.md'))).toBe('# First');
    expect(strFromU8(entryBytes(archived, 'second.md'))).toBe('# Second');

    expect(appended).toStrictEqual([anchor]);
    expect(anchor.href).toBe('blob:nocity-test');
    expect(anchor.download).toMatch(/^nocity-notes-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(anchor.clicked).toBe(1);
    expect(anchor.removed).toBe(1);

    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:nocity-test');
  });
});
