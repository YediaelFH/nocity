import { describe, expect, it } from 'vitest';
import { auditStoredLots, patchLotFrontMatter, planLotBackfill, planSavePlacement } from './backfill';
import type { Entry, Lot } from './entry';
import { parseEntry } from './parse';
import { serializeEntry } from './serialize';

const DISTRICT = 'Loose thoughts';

function startEntry(id: string, thread: string, created: string, overrides: Partial<Entry> = {}): Entry {
  return {
    id,
    thread,
    event: 'start',
    created,
    title: id,
    district: DISTRICT,
    body: `${id} body.`,
    ...overrides,
  };
}

function frontMatter(lines: readonly string[], ending = '\n', body = `Body.${ending}`): string {
  return ['---', ...lines, '---', '', body].join(ending);
}

function rawStart(id: string, extraLines: readonly string[] = [], body = '\n\nBody.\n'): string {
  return [
    '---',
    `id: ${id}`,
    `thread: ${id}`,
    'event: start',
    `title: ${id}`,
    `district: ${DISTRICT}`,
    'created: 2026-12-01T09:00:00+07:00',
    ...extraLines,
    '---',
    body,
  ].join('\n');
}

function lotOf(raw: string): Lot | undefined {
  const parsed = parseEntry(raw);
  return parsed.ok ? parsed.entry.lot : undefined;
}

describe('patchLotFrontMatter', () => {
  it('inserts one lot line before the closing delimiter and preserves every other byte', () => {
    const original = rawStart(
      'note-a',
      ['unknown: keep me', 'description: |', '  a block value'],
      '\n\nFirst line.\r\nSecond line.\rThird line.\n',
    );

    const result = patchLotFrontMatter(original, [3, -2]);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const expected = original.replace('\n---\n', '\nlot: [3, -2]\n---\n');
    expect(result.raw).toBe(expected);
    expect(result.entry.lot).toEqual([3, -2]);
    expect(result.raw.replace('lot: [3, -2]\n', '')).toBe(original);
  });

  it('uses the local CRLF line ending for the inserted line', () => {
    const original = frontMatter(
      [
        'id: note-crlf',
        'thread: note-crlf',
        'event: start',
        'title: CRLF note',
        `district: ${DISTRICT}`,
        'created: 2026-12-01T09:00:00+07:00',
      ],
      '\r\n',
      `Body line.\r\n`,
    );

    const result = patchLotFrontMatter(original, [1, 2]);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.raw).toBe(original.replace('\r\n---\r\n', '\r\nlot: [1, 2]\r\n---\r\n'));
    expect(result.raw.replace('\r\nlot: [1, 2]', '')).toBe(original);
  });

  it('keeps a mixed LF/CRLF/CR body byte-identical and inserts with the front-matter ending', () => {
    const body = 'First line.\r\nSecond line.\rThird line.\nFourth line.\r\n';
    const original = [
      '---',
      'id: note-mixed-endings',
      'thread: note-mixed-endings',
      'event: start',
      'title: Mixed endings',
      `district: ${DISTRICT}`,
      '# kept YAML comment',
      'x-unknown: preserved',
      'created: 2026-12-01T09:00:00+07:00',
      '---',
      '',
      body,
    ].join('\r\n');

    const result = patchLotFrontMatter(original, [3, -2]);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.raw).toBe(original.replace('\r\n---\r\n\r\n', '\r\nlot: [3, -2]\r\n---\r\n\r\n'));
    expect(result.raw).toContain('\r\nlot: [3, -2]\r\n');
    expect(result.raw.replace('\r\nlot: [3, -2]', '')).toBe(original);

    const separator = original.indexOf('\r\n\r\n') + 4;
    const patchedSeparator = result.raw.indexOf('\r\n\r\n') + 4;
    expect(result.raw.slice(patchedSeparator)).toBe(original.slice(separator));
    expect(result.raw.slice(patchedSeparator)).toBe(body);
  });

  it('fills only the value of an empty lot field and keeps its comment', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['lot:', 'lot: [4, 5]'],
      ['lot:   # keep this comment', 'lot: [4, 5]   # keep this comment'],
      ["lot: '' # keep this comment", 'lot: [4, 5] # keep this comment'],
      ['lot: ""', 'lot: [4, 5]'],
    ];

    for (const [line, expectedLine] of cases) {
      const original = rawStart('note-empty', [line]);
      const result = patchLotFrontMatter(original, [4, 5]);

      expect(result.ok).toBe(true);
      if (!result.ok) {
        continue;
      }
      expect(result.raw).toBe(original.replace(line, expectedLine));
      expect(result.raw.split('lot').length - 1).toBe(1);
      expect(result.entry.lot).toEqual([4, 5]);
    }
  });

  it('fails instead of guessing when an empty lot value cannot be replaced unambiguously', () => {
    for (const line of ['lot: &anchor', 'lot: !!str', 'lot: >-']) {
      const result = patchLotFrontMatter(rawStart('note-weird', [line]), [1, 1]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('unsupported-empty-lot');
        // A failure produces no patched text, so no duplicate key or body change
        // can reach the store.
        expect((result as { raw?: string }).raw).toBeUndefined();
      }
    }
  });

  it('fails rather than inserting a duplicate lot key when the key is quoted', () => {
    const result = patchLotFrontMatter(rawStart('note-quoted', [`"lot": ''`]), [1, 1]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid-patch');
      expect((result as { raw?: string }).raw).toBeUndefined();
    }
  });

  it('fails when more than one top-level lot line is present', () => {
    const result = patchLotFrontMatter(rawStart('note-dupes', ['lot:', 'lot:']), [1, 1]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('ambiguous-lot');
    }
  });
});

describe('planLotBackfill', () => {
  it('leaves an explicit lot untouched', () => {
    const entry = startEntry('note-explicit', 'thread-explicit', '2026-12-01T09:00:00+07:00', {
      lot: [7, 8],
    });
    const raw = serializeEntry(entry);

    const plan = planLotBackfill([[entry.id, raw]]);

    expect(plan.patches).toHaveLength(0);
    expect(plan.failures).toHaveLength(0);
    expect(plan.missingLotEntryIds).toHaveLength(0);
    expect(plan.conflicts).toHaveLength(0);
    expect(plan.entries[0]?.lot).toEqual([7, 8]);
  });

  it('gives every missing-lot start of one thread the same resolved lot', () => {
    const first = startEntry('note-first', 'thread-shared', '2026-12-01T09:00:00+07:00');
    const second = startEntry('note-second', 'thread-shared', '2026-12-02T09:00:00+07:00');

    const plan = planLotBackfill([
      [first.id, serializeEntry(first)],
      [second.id, serializeEntry(second)],
    ]);

    expect(plan.patches).toHaveLength(2);
    expect(plan.missingLotEntryIds).toHaveLength(0);
    expect(plan.failures).toHaveLength(0);
    const resolved = plan.assignments.find((assignment) => assignment.thread === 'thread-shared')?.lot;
    expect(resolved).toBeDefined();
    const parsedLots = plan.patches.map((patch) => lotOf(patch.newRaw));
    expect(parsedLots).toEqual([resolved, resolved]);
    expect(plan.starts.map((entry) => entry.lot)).toEqual([resolved, resolved]);
  });

  it('reports two threads claiming one explicit lot and keeps the resolver map distinct', () => {
    const earlier = startEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const later = startEntry('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', { lot: [1, 1] });

    const plan = planLotBackfill([
      [earlier.id, serializeEntry(earlier)],
      [later.id, serializeEntry(later)],
    ]);

    expect(plan.patches).toHaveLength(0);
    expect(plan.failures).toHaveLength(0);
    expect(plan.assignments).toHaveLength(2);
    const lots = plan.assignments.map((assignment) => assignment.lot.join(','));
    expect(new Set(lots).size).toBe(2);
    const collisions = plan.conflicts.filter((conflict) => conflict.reason === 'cross-thread');
    expect(collisions.map((conflict) => conflict.entryId).sort()).toEqual(['note-a', 'note-b']);
    expect(collisions.every((conflict) => conflict.storedLot.join(',') === '1,1')).toBe(true);
  });

  it('reports one thread with differing explicit lots', () => {
    const earlier = startEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const later = startEntry('note-b', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [5, 5] });

    const plan = planLotBackfill([
      [earlier.id, serializeEntry(earlier)],
      [later.id, serializeEntry(later)],
    ]);

    expect(plan.patches).toHaveLength(0);
    const within = plan.conflicts.filter((conflict) => conflict.reason === 'within-thread');
    expect(within.map((conflict) => conflict.entryId).sort()).toEqual(['note-a', 'note-b']);
    expect(plan.conflicts.some((conflict) => conflict.reason === 'differs-from-resolved')).toBe(true);
  });

  it('reports a noncanonical start whose stored lot differs from the resolved lot', () => {
    const canonical = startEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00');
    const noncanonical = startEntry('note-b', 'thread-a', '2026-12-02T09:00:00+07:00', {
      lot: [9, 9],
    });

    const plan = planLotBackfill([
      [canonical.id, serializeEntry(canonical)],
      [noncanonical.id, serializeEntry(noncanonical)],
    ]);

    expect(plan.patches).toHaveLength(1);
    expect(plan.patches[0]?.entryId).toBe(canonical.id);
    const resolved = plan.assignments.find((assignment) => assignment.thread === 'thread-a')?.lot;
    expect(resolved).toBeDefined();
    expect(resolved).not.toEqual([9, 9]);
    const mismatch = plan.conflicts.find(
      (conflict) => conflict.entryId === noncanonical.id && conflict.reason === 'differs-from-resolved',
    );
    expect(mismatch).toBeDefined();
    expect(mismatch?.storedLot).toEqual([9, 9]);
    expect(mismatch?.resolvedLot).toEqual(resolved);
    expect(
      plan.conflicts.some((conflict) => conflict.entryId === noncanonical.id && conflict.reason === 'within-thread'),
    ).toBe(false);
  });

  it('reports a failure for a record that cannot be patched and leaves the plan write-free', () => {
    const raw = rawStart('note-anchor', ['lot: &anchor']);

    const plan = planLotBackfill([['note-anchor', raw]]);

    expect(plan.patches).toHaveLength(0);
    expect(plan.failures).toHaveLength(1);
    expect(plan.failures[0]?.entryId).toBe('note-anchor');
    expect(plan.failures[0]?.reason).toBe('unsupported-empty-lot');
    expect(plan.missingLotEntryIds).toEqual(['note-anchor']);
    expect(raw).toContain('lot: &anchor');
  });

  it('treats a nonempty scalar lot as unreadable and never plans a rewrite', () => {
    const raw = rawStart('note-scalar', ['lot: foo']);

    const plan = planLotBackfill([['note-scalar', raw]]);
    const patch = patchLotFrontMatter(raw, [1, 1]);

    expect(plan.unreadable).toBe(1);
    expect(plan.patches).toHaveLength(0);
    expect(plan.failures).toHaveLength(0);
    expect(plan.entries).toHaveLength(0);
    expect(plan.starts).toHaveLength(0);
    expect(patch.ok).toBe(false);
  });

  it('keeps explicit claims out of the audit when they match the resolver', () => {
    const only = startEntry('note-only', 'thread-only', '2026-12-01T09:00:00+07:00');

    const plan = planLotBackfill([[only.id, serializeEntry(only)]]);

    expect(plan.conflicts).toEqual([]);
    expect(plan.starts[0]?.lot).toEqual(plan.assignments[0]?.lot);
  });
});

describe('auditStoredLots', () => {
  it('does not report multiple starts of one thread with the same explicit lot', () => {
    const first = startEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', { lot: [2, 3] });
    const second = startEntry('note-b', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [2, 3] });

    const conflicts = auditStoredLots([first, second], [{ thread: 'thread-a', lot: [2, 3] }]);

    expect(conflicts).toEqual([]);
  });
});

describe('planSavePlacement', () => {
  const newEntry = startEntry('note-new', 'thread-new', '2026-12-03T09:00:00+07:00');

  function assignmentsById(plan: ReturnType<typeof planSavePlacement>): Map<string, readonly [number, number]> {
    return new Map(plan.assignments.map((assignment) => [assignment.thread, assignment.lot] as const));
  }

  it('chooses the first free tile and verifies the new thread', () => {
    const prior = startEntry('note-prior', 'thread-prior', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });

    const plan = planSavePlacement([[prior.id, serializeEntry(prior)]], newEntry);

    expect(plan.failures).toEqual([]);
    expect(plan.verified).toBe(true);
    expect(plan.lot).toEqual([2, 1]);
    expect(plan.entry?.lot).toEqual([2, 1]);
    expect(plan.priorAssignments).toEqual([{ thread: 'thread-prior', lot: [1, 1] }]);
    const assigned = assignmentsById(plan);
    expect(assigned.get('thread-prior')).toEqual([1, 1]);
    expect(assigned.get('thread-new')).toEqual([2, 1]);
  });

  it('avoids a tile only claimed by a noncanonical prior start', () => {
    const canonical = startEntry('note-a', 'thread-a', '2026-12-01T09:00:00+07:00', { lot: [2, 2] });
    const extra = startEntry('note-a-extra', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [1, 1] });

    const plan = planSavePlacement(
      [
        [canonical.id, serializeEntry(canonical)],
        [extra.id, serializeEntry(extra)],
      ],
      newEntry,
    );

    expect(plan.verified).toBe(true);
    expect(plan.lot).not.toEqual([1, 1]);
    expect(plan.lot).toEqual([2, 1]);
  });

  it('keeps every prior assignment for a backdated Save and for a timestamp tie', () => {
    const priors = [
      startEntry('note-a', 'thread-a', '2026-12-02T09:00:00+07:00', { lot: [1, 1] }),
      startEntry('note-b', 'thread-b', '2026-12-02T09:00:00+07:00', { lot: [2, 2] }),
    ];
    const records = priors.map((entry) => [entry.id, serializeEntry(entry)] as const);
    const expected = new Map(priors.map((entry) => [entry.thread, entry.lot] as const));

    for (const candidate of [
      startEntry('note-back', 'thread-back', '2026-12-01T09:00:00+07:00'),
      // Tied with the priors but sorts before both thread ids.
      startEntry('note-tie', 'thread-0', '2026-12-02T09:00:00+07:00'),
    ]) {
      const plan = planSavePlacement(records, candidate);

      expect(plan.verified).toBe(true);
      expect(plan.failures).toEqual([]);
      const assigned = assignmentsById(plan);
      for (const [thread, lot] of expected) {
        expect(assigned.get(thread)).toEqual(lot);
      }
      expect(assigned.get(candidate.thread)).toEqual(plan.lot);
    }
  });

  it('crosses into the next area after the first 16 notes without moving prior threads', () => {
    const priors = Array.from({ length: 16 }, (_, index) =>
      startEntry(`note-${String(index)}`, `thread-${String(index).padStart(2, '0')}`, '2026-12-01T09:00:00+07:00'),
    );
    const records = priors.map((entry) => [entry.id, serializeEntry(entry)] as const);

    const plan = planSavePlacement(records, newEntry);

    expect(plan.verified).toBe(true);
    expect(plan.patches).toHaveLength(16);
    const lot = plan.lot;
    expect(lot).toBeDefined();
    if (lot === undefined) {
      return;
    }
    // Area (0, 0) is full, so the next Area_Spiral_Order address is (1, 0).
    expect([Math.floor(lot[0] / 4), Math.floor(lot[1] / 4)]).toEqual([1, 0]);
    const assigned = assignmentsById(plan);
    for (const prior of plan.priorAssignments) {
      expect(assigned.get(prior.thread)).toEqual(prior.lot);
    }
  });

  it('reports a new-thread mismatch instead of accepting a lot the thread does not resolve to', () => {
    const prior = startEntry('note-prior', 'thread-shared', '2026-12-01T09:00:00+07:00', { lot: [1, 1] });
    const reusedThread = startEntry('note-new', 'thread-shared', '2026-12-03T09:00:00+07:00');

    const plan = planSavePlacement([[prior.id, serializeEntry(prior)]], reusedThread);

    expect(plan.verified).toBe(false);
    expect(plan.failures.some((failure) => failure.reason === 'new-thread-mismatch')).toBe(true);
    expect(plan.priorAssignments).toEqual([{ thread: 'thread-shared', lot: [1, 1] }]);
  });

  it('returns no backfill patches when a prior record cannot be patched', () => {
    const raw = rawStart('note-anchor', ['lot: &anchor']);

    const plan = planSavePlacement([['note-anchor', raw]], newEntry);

    expect(plan.verified).toBe(false);
    expect(plan.patches).toEqual([]);
    expect(plan.failures.some((failure) => failure.reason === 'backfill-failed')).toBe(true);
    expect(plan.failures[0]?.entryIds).toContain('note-anchor');
  });
});
