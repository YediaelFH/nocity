import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { entryArb } from './arbitraries';
import { entriesEqual, type Entry } from './entry';
import { parseEntry, type ParseResult } from './parse';
import { serializeEntry } from './serialize';

function expectEntry(result: ParseResult, text: string): Entry {
  if (!result.ok) {
    throw new Error(`Expected a parsed entry, got ${result.error.code}: ${result.error.message}\n${text}`);
  }
  return result.entry;
}

describe('serializeEntry', () => {
  // Feature: city-model, Property 1: For any valid Entry, serializing it and parsing the result returns an Entry that satisfies Structural_Equality with the original.
  it('round-trips every valid entry through parse and serialize', () => {
    fc.assert(
      fc.property(entryArb(), fc.boolean(), (entry, crlf) => {
        // Serialize then parse (Requirement 3.1).
        const text = serializeEntry(entry);
        const parsed = expectEntry(parseEntry(text), text);
        expect(entriesEqual(parsed, entry)).toBe(true);

        // Parse a valid note, serialize, and parse again (Requirement 3.2). The note
        // optionally uses CRLF line endings, so it is not byte-identical to serializer output.
        const note = crlf ? text.replace(/\n/g, '\r\n') : text;
        const first = expectEntry(parseEntry(note), note);
        const again = serializeEntry(first);
        const second = expectEntry(parseEntry(again), again);
        expect(entriesEqual(second, first)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
