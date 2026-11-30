import { describe, expect, it } from 'vitest';
import { parseEntry, reduceThreads, resolveLots } from './index';
import type { Entry, Thread } from './index';

// Vite resolves this glob at compile time. It is used only in this test file,
// so the pure core never touches the file system. The pattern is not
// recursive, so files in `samples/demo/` are not picked up.
const sampleFiles = import.meta.glob<string>('/samples/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function parseAll(): Entry[] {
  return Object.entries(sampleFiles).map(([path, text]) => {
    const result = parseEntry(text);
    if (!result.ok) {
      throw new Error(`${path}: ${result.error.message}`);
    }
    return result.entry;
  });
}

function threadById(threads: Thread[], id: string): Thread {
  const thread = threads.find((t) => t.thread === id);
  if (thread === undefined) throw new Error(`thread ${id} not found`);
  return thread;
}

describe('sample city fixtures', () => {
  it('finds about ten sample notes', () => {
    expect(Object.keys(sampleFiles).length).toBeGreaterThanOrEqual(9);
  });

  it('parses every sample note with no error', () => {
    for (const [path, text] of Object.entries(sampleFiles)) {
      const result = parseEntry(text);
      expect(result.ok, `${path} should parse`).toBe(true);
    }
  });

  it('spans exactly three districts across start entries', () => {
    const districts = new Set(
      parseAll()
        .filter((e) => e.event === 'start')
        .map((e) => e.district),
    );
    expect([...districts].sort()).toEqual(['Learning', 'Life', 'Work']);
  });

  it('includes continue, explained, and reopen events', () => {
    const events = new Set(parseAll().map((e) => e.event));
    expect(events.has('continue')).toBe(true);
    expect(events.has('explained')).toBe(true);
    expect(events.has('reopen')).toBe(true);
  });

  it('reduces to the expected thread states and lots', () => {
    const threads = reduceThreads(parseAll());

    const mystery = threadById(threads, 'mystery-thread');
    expect(mystery.waiting).toBe(true);
    expect(mystery.startEntry).toBeUndefined();

    expect(threadById(threads, 'work-orders').beacon).toBe(true);

    const rust = threadById(threads, 'learn-rust');
    expect(rust.beacon).toBe(false);
    expect(rust.reopenedFloors).toHaveLength(1);

    const lots = resolveLots(threads);
    expect(lots.some((a) => a.thread === 'mystery-thread')).toBe(false);
    const budget = lots.find((a) => a.thread === 'life-budget');
    expect(budget?.lot).toEqual([-6, 9]);
  });
});
