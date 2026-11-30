import { describe, expect, it } from 'vitest';
import type { Entry } from './entry';
import { parseEntry, type ParseError, type ParseResult } from './parse';

/** The example note from the design document, including its YAML comments. */
const DESIGN_EXAMPLE = `---
id: 2026-11-30-k3f9
thread: 2026-11-30-k3f9
event: start            # start | continue | explained | reopen
kind: question          # question | opinion | idea (start only, optional)
title: Orders up, revenue down
district: Work
lot: [3, -2]            # start only, optional; tile coordinates [x, y]
created: 2026-11-30T19:42:00+07:00
---
I don't get why orders went up but revenue went down.

## What's your best guess right now?
Maybe the discount campaign.
`;

function expectEntry(result: ParseResult): Entry {
  if (!result.ok) {
    throw new Error(`Expected a parsed entry, got ${result.error.code}: ${result.error.message}`);
  }
  return result.entry;
}

function expectError(result: ParseResult): ParseError {
  if (result.ok) {
    throw new Error(`Expected a parse error, got entry ${JSON.stringify(result.entry)}`);
  }
  return result.error;
}

/** Builds a note from front matter lines and a body. */
function note(lines: string[], body = 'A short body.'): string {
  return `---\n${lines.join('\n')}\n---\n\n${body}\n`;
}

const CONTINUE_LINES = [
  'id: 2026-12-01-a1b2',
  'thread: 2026-11-30-k3f9',
  'event: continue',
  'created: 2026-12-01T08:15:00+07:00',
];

describe('parseEntry: valid notes', () => {
  it('parses the design example start note with every field and its ## section', () => {
    const entry = expectEntry(parseEntry(DESIGN_EXAMPLE));
    expect(entry).toEqual({
      id: '2026-11-30-k3f9',
      thread: '2026-11-30-k3f9',
      event: 'start',
      kind: 'question',
      title: 'Orders up, revenue down',
      district: 'Work',
      lot: [3, -2],
      created: '2026-11-30T19:42:00+07:00',
      body:
        "I don't get why orders went up but revenue went down.\n\n" +
        "## What's your best guess right now?\nMaybe the discount campaign.",
    });
  });

  it('parses a continue note without title and district', () => {
    const entry = expectEntry(parseEntry(note(CONTINUE_LINES, 'Checked the numbers again.')));
    expect(entry).toEqual({
      id: '2026-12-01-a1b2',
      thread: '2026-11-30-k3f9',
      event: 'continue',
      created: '2026-12-01T08:15:00+07:00',
      body: 'Checked the numbers again.',
    });
  });

  it('reads title and district on a continue note when present', () => {
    const entry = expectEntry(
      parseEntry(note([...CONTINUE_LINES, 'title: Orders up', 'district: Work'])),
    );
    expect(entry.title).toBe('Orders up');
    expect(entry.district).toBe('Work');
  });

  it('drops kind and lot from a continue note', () => {
    const entry = expectEntry(parseEntry(note([...CONTINUE_LINES, 'kind: idea', 'lot: [4, 5]'])));
    expect(entry).not.toHaveProperty('kind');
    expect(entry).not.toHaveProperty('lot');
    expect(entry.event).toBe('continue');
  });
});

describe('parseEntry: errors', () => {
  it('reports missing front matter when the note has no --- block', () => {
    const error = expectError(parseEntry("I don't get why orders went up.\n"));
    expect(error.code).toBe('missing-front-matter');
    expect(error.message).toMatch(/front matter is missing/i);
  });

  it('reports missing front matter when the --- block is never closed', () => {
    const error = expectError(parseEntry('---\nid: x\nthread: x\n\nNo closing line.\n'));
    expect(error.code).toBe('missing-front-matter');
    expect(error.message).toMatch(/front matter is missing/i);
  });

  it('lists every missing required field, including title and district on start', () => {
    const error = expectError(parseEntry(note(['id: 2026-11-30-k3f9', 'event: start'])));
    expect(error.code).toBe('missing-fields');
    expect(error.fields).toEqual(['thread', 'created', 'title', 'district']);
    for (const field of ['thread', 'created', 'title', 'district']) {
      expect(error.message).toContain(field);
    }
  });

  it('names the invalid event value', () => {
    const lines = CONTINUE_LINES.map((line) => (line.startsWith('event:') ? 'event: nope' : line));
    const error = expectError(parseEntry(note(lines)));
    expect(error.code).toBe('invalid-event');
    expect(error.message).toContain('"nope"');
  });

  it('names a created value that has no time-zone offset', () => {
    const lines = CONTINUE_LINES.map((line) =>
      line.startsWith('created:') ? 'created: 2026-11-30T12:42:00' : line,
    );
    const error = expectError(parseEntry(note(lines)));
    expect(error.code).toBe('invalid-created');
    expect(error.message).toContain('2026-11-30T12:42:00');
  });

  it.each([
    ['[1.5, 2]', '1.5'],
    ['[1]', '[1]'],
  ])('names the invalid lot value %s on a start note', (lot, offending) => {
    const lines = DESIGN_EXAMPLE.split('\n')
      .slice(1, 9)
      .map((line) => (line.startsWith('lot:') ? `lot: ${lot}` : line));
    const error = expectError(parseEntry(note(lines)));
    expect(error.code).toBe('invalid-lot');
    expect(error.message).toContain(offending);
  });
});
