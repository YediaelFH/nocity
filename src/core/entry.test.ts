import { describe, expect, it } from 'vitest';
import { createdTime, entriesEqual, normalizeBody, type Entry } from './entry';

const base: Entry = {
  id: '2026-11-30-k3f9',
  thread: '2026-11-30-k3f9',
  event: 'start',
  created: '2026-11-30T19:42:00+07:00',
  body: "I don't get why orders went up.\n\n## What's your best guess right now?\nMaybe the discount.",
  title: 'Orders up, revenue down',
  district: 'Work',
  kind: 'question',
  lot: [3, -2],
};

describe('normalizeBody', () => {
  it('turns CRLF and CR line endings into LF', () => {
    expect(normalizeBody('one\r\ntwo\rthree\nfour')).toBe('one\ntwo\nthree\nfour');
  });

  it('drops trailing spaces and newlines at the end of the body', () => {
    expect(normalizeBody('line one\nline two  \n\n \t\n')).toBe('line one\nline two');
  });

  it('keeps leading whitespace and inner blank lines', () => {
    expect(normalizeBody('  indented\n\n\nafter')).toBe('  indented\n\n\nafter');
  });
});

describe('entriesEqual', () => {
  it('ignores line-ending and trailing-whitespace differences in the body', () => {
    const other: Entry = {
      ...base,
      body: base.body.replace(/\n/g, '\r\n') + '  \r\n\r\n',
    };
    expect(entriesEqual(base, other)).toBe(true);
  });

  it('treats a missing optional field and an undefined one as equal', () => {
    const { kind: _kind, ...withoutKind } = base;
    expect(entriesEqual(withoutKind, { ...base, kind: undefined })).toBe(true);
  });

  it('compares lots element by element, not by reference', () => {
    expect(entriesEqual(base, { ...base, lot: [3, -2] })).toBe(true);
  });

  it('detects a changed front matter field', () => {
    expect(entriesEqual(base, { ...base, title: 'Orders down' })).toBe(false);
    expect(entriesEqual(base, { ...base, event: 'continue' })).toBe(false);
    expect(entriesEqual(base, { ...base, lot: [3, -1] })).toBe(false);
    expect(entriesEqual(base, { ...base, lot: undefined })).toBe(false);
  });

  it('detects a changed body', () => {
    expect(entriesEqual(base, { ...base, body: base.body + ' Or shipping.' })).toBe(false);
  });

  it('compares created as the raw string', () => {
    const utc: Entry = { ...base, created: '2026-11-30T12:42:00Z' };
    expect(entriesEqual(base, utc)).toBe(false);
  });
});

describe('createdTime', () => {
  it('gives equal values for the same instant written with Z and with +07:00', () => {
    const local: Entry = { ...base, created: '2026-11-30T19:42:00+07:00' };
    const utc: Entry = { ...base, created: '2026-11-30T12:42:00Z' };
    expect(createdTime(local)).toBe(createdTime(utc));
    expect(createdTime(utc)).toBe(Date.UTC(2026, 10, 30, 12, 42, 0));
  });
});
