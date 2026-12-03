/**
 * Focused checks for the pure city projection and add-only diff (city-renderer
 * Task 10.2). The fast-check properties (1–4) stay in Task 10.3.
 */
import { describe, expect, it } from 'vitest';
import type { Entry } from '../core';
import {
  diffScene,
  displayTitle,
  familyForThread,
  mergeCommittedEntry,
  missingAreas,
  OPENING_CONTEXT_AREAS,
  pickKnowledgeThread,
  projectPlacement,
  projectScene,
  segmentAabbT,
  seedForThread,
} from './cityProjection';
import type { SceneAabb } from './cityProjection';

function start(
  id: string,
  thread: string,
  created: string,
  lot?: readonly [number, number],
  title = 'A thought',
): Entry {
  const entry: Entry = {
    id,
    thread,
    event: 'start',
    created,
    body: 'A stored body.',
    title,
    district: 'Loose thoughts',
  };
  if (lot !== undefined) entry.lot = [lot[0], lot[1]];
  return entry;
}

function continuation(id: string, thread: string, created: string): Entry {
  return { id, thread, event: 'continue', created, body: 'A later line.' };
}

describe('city projection placement (Task 10.2)', () => {
  it('renders one building per placed thread and none for a waiting thread', () => {
    const entries = [
      start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0], 'Same title'),
      continuation('b', 'thread-b', '2026-01-02T00:00:00Z'),
    ];
    const placement = projectPlacement(entries);
    expect(placement.placed.map((placed) => placed.threadId)).toEqual(['thread-a']);
    expect(placement.waiting).toEqual(['thread-b']);

    const scene = projectScene(placement);
    expect([...scene.buildings.keys()]).toEqual(['thread-a']);
    expect(scene.buildings.has('thread-b')).toBe(false);
    expect(scene.waiting).toEqual(['thread-b']);
  });

  it('keeps identical titles as distinct identities and entry IDs', () => {
    const entries = [
      start('id-a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0], 'Same title'),
      start('id-b', 'thread-b', '2026-01-02T00:00:00Z', [1, 0], 'Same title'),
    ];
    const scene = projectScene(projectPlacement(entries));
    expect(scene.buildings.size).toBe(2);
    const a = scene.buildings.get('thread-a');
    const b = scene.buildings.get('thread-b');
    expect(a?.title).toBe('Same title');
    expect(b?.title).toBe('Same title');
    expect(a?.entryId).toBe('id-a');
    expect(b?.entryId).toBe('id-b');
    expect(a?.site.siteKey).not.toBe(b?.site.siteKey);
  });

  it('maps each resolved lot to exactly one occupied site and leaves other sites unbound', () => {
    const entries = [start('a', 'thread-a', '2026-01-01T00:00:00Z', [2, 1])];
    const scene = projectScene(projectPlacement(entries));
    expect(scene.occupiedSiteKeys.size).toBe(1);
    expect([...scene.occupiedSiteKeys]).toEqual(['0:0:2:1']);
    // Nothing outside the placed thread is bound; ambient and empty sites are
    // not representable as buildings here.
    for (const building of scene.buildings.values()) {
      expect(building.threadId).toBe('thread-a');
    }
  });

  it('reports a stored conflict but renders the resolver-assigned lots', () => {
    const entries = [
      start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0]),
      start('b', 'thread-b', '2026-01-02T00:00:00Z', [0, 0]),
    ];
    const placement = projectPlacement(entries);
    expect(placement.conflicts.length).toBeGreaterThan(0);
    const lots = placement.placed.map((placed) => placed.lot.join(','));
    expect(new Set(lots).size).toBe(2);
    expect(placement.placed.map((placed) => placed.site.siteKey)).toHaveLength(2);
  });

  it('uses stable thread-derived seeds and families independent of title or order', () => {
    expect(seedForThread('thread-a')).toBe(seedForThread('thread-a'));
    expect(familyForThread('thread-a')).toBe(familyForThread('thread-a'));
    const forward = projectScene(
      projectPlacement([
        start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0], 'Alpha'),
        start('b', 'thread-b', '2026-01-02T00:00:00Z', [1, 0], 'Beta'),
      ]),
    );
    const reversed = projectScene(
      projectPlacement([
        start('b', 'thread-b', '2026-01-02T00:00:00Z', [1, 0], 'Renamed'),
        start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0], 'Changed'),
      ]),
    );
    for (const threadId of ['thread-a', 'thread-b']) {
      expect(forward.buildings.get(threadId)?.family).toBe(reversed.buildings.get(threadId)?.family);
      expect(forward.buildings.get(threadId)?.seed).toBe(reversed.buildings.get(threadId)?.seed);
      expect(forward.buildings.get(threadId)?.site.siteKey).toBe(reversed.buildings.get(threadId)?.site.siteKey);
    }
  });

  it('falls back to the reader label for a blank stored title', () => {
    expect(displayTitle(undefined)).toBe('Untitled thought');
    expect(displayTitle('   ')).toBe('Untitled thought');
    expect(displayTitle('  A title  ')).toBe('A title');
  });
});

describe('scene picking respects the nearest visible hit (Task 10.2 repair)', () => {
  const origin = { x: 0, y: 1, z: 0 };
  const direction = { x: 0, y: 0, z: 100 };
  const building: SceneAabb = { minX: -1, minY: 0, minZ: 9, maxX: 1, maxY: 3, maxZ: 11 };
  const inFront: SceneAabb = { minX: -1, minY: 0, minZ: 4, maxX: 1, maxY: 3, maxZ: 6 };
  const beside: SceneAabb = { minX: 5, minY: 0, minZ: 4, maxX: 6, maxY: 3, maxZ: 6 };
  const behind: SceneAabb = { minX: -1, minY: 0, minZ: 12, maxX: 1, maxY: 3, maxZ: 14 };
  const candidates = [{ threadId: 'thread-a', bounds: building }];

  it('returns the segment parameter for a hit and null for a miss', () => {
    expect(segmentAabbT(origin, direction, building)).toBeCloseTo(0.09);
    expect(segmentAabbT({ x: 5, y: 1, z: 0 }, direction, building)).toBeNull();
  });

  it('selects a building when nothing is in front of it', () => {
    expect(pickKnowledgeThread(origin, direction, candidates, [])).toBe('thread-a');
    expect(pickKnowledgeThread(origin, direction, candidates, [beside, behind])).toBe('thread-a');
  });

  it('does not select a building hidden behind an ambient mass', () => {
    expect(pickKnowledgeThread(origin, direction, candidates, [inFront])).toBeNull();
  });

  it('selects the nearest visible building and still honors a closer occluder', () => {
    const nearer: SceneAabb = { minX: -1, minY: 0, minZ: 2, maxX: 1, maxY: 3, maxZ: 3 };
    const between: SceneAabb = { minX: -1, minY: 0, minZ: 7, maxX: 1, maxY: 3, maxZ: 8 };
    const nearest = [
      { threadId: 'thread-a', bounds: building },
      { threadId: 'thread-b', bounds: nearer },
    ];
    expect(pickKnowledgeThread(origin, direction, nearest, [])).toBe('thread-b');
    // The near building is in front of the occluder and stays visible.
    expect(pickKnowledgeThread(origin, direction, nearest, [inFront])).toBe('thread-b');
    expect(pickKnowledgeThread(origin, direction, nearest, [behind])).toBe('thread-b');
    // The farther building alone is hidden behind the occluder.
    expect(pickKnowledgeThread(origin, direction, [candidates[0]!], [between])).toBeNull();
  });
});

describe('add-only scene diff (Task 10.2)', () => {
  it('treats the first projection as additions and a replay as no change', () => {
    const scene = projectScene(projectPlacement([start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0])]));
    const first = diffScene(null, scene);
    expect(first.additions.map((building) => building.threadId)).toEqual(['thread-a']);

    const replay = diffScene(scene, scene);
    expect(replay.additions).toEqual([]);
    expect(replay.retained).toEqual(['thread-a']);
    expect(replay.changed).toEqual([]);
  });

  it('adds only the new thread and never re-adds an existing one', () => {
    const one = projectScene(projectPlacement([start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0])]));
    const two = projectScene(
      projectPlacement([
        start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0]),
        start('b', 'thread-b', '2026-01-02T00:00:00Z', [1, 0]),
      ]),
    );
    const diff = diffScene(one, two);
    expect(diff.additions.map((building) => building.threadId)).toEqual(['thread-b']);
    expect(diff.retained).toEqual(['thread-a']);
    expect(diff.changed).toEqual([]);
  });

  it('does not move a thread whose lot changed; it reports it instead', () => {
    const before = projectScene(projectPlacement([start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0])]));
    const after = projectScene(projectPlacement([start('a', 'thread-a', '2026-01-01T00:00:00Z', [2, 2])]));
    const diff = diffScene(before, after);
    expect(diff.additions).toEqual([]);
    expect(diff.retained).toEqual([]);
    expect(diff.changed).toEqual(['thread-a']);
  });

  it('reports the composed area a placed thread needs, including a distant address', () => {
    const scene = projectScene(projectPlacement([start('a', 'thread-a', '2026-01-01T00:00:00Z', [9, 9])]));
    expect(scene.areas).toContainEqual([0, 0]);
    expect(scene.areas).toContainEqual([2, 2]);
    const diff = diffScene(null, scene);
    expect(diff.areas).toContainEqual([2, 2]);
    expect(diff.additions).toHaveLength(1);
  });

  it('requires a non-context area block before publishing its building', () => {
    const built = new Set(OPENING_CONTEXT_AREAS.map(([a, b]) => `${a},${b}`));
    expect(built.has('1,1')).toBe(false);

    const scene = projectScene(projectPlacement([start('far', 'thread-far', '2026-01-01T00:00:00Z', [5, 5])]));
    expect(scene.buildings.get('thread-far')?.site.area).toEqual([1, 1]);
    // [1,1] is outside the opening context, so applySnapshot must build it
    // before publish(diff.additions) adds the building.
    expect(missingAreas(built, scene.areas)).toEqual([[1, 1]]);
    const diff = diffScene(null, scene);
    expect(missingAreas(built, diff.areas)).toEqual([[1, 1]]);
    expect(diff.additions.map((building) => building.threadId)).toEqual(['thread-far']);
  });

  it('merges a committed entry by Entry ID so a replay cannot duplicate it', () => {
    const first = start('a', 'thread-a', '2026-01-01T00:00:00Z', [0, 0], 'Before');
    const merged = mergeCommittedEntry([], first);
    expect(merged).toHaveLength(1);
    const replayed = mergeCommittedEntry(merged, first);
    expect(replayed).toHaveLength(1);
    expect(projectScene(projectPlacement(replayed)).buildings.size).toBe(1);

    const updated: Entry = { ...first, title: 'After', lot: [1, 1] };
    const replaced = mergeCommittedEntry(replayed, updated);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.title).toBe('After');
    expect(replaced[0]?.lot).toEqual([1, 1]);
  });
});
