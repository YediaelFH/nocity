/**
 * Focused checks for the pure city projection and add-only diff (city-renderer
 * Task 10.2) and the placement/scene properties 1–4 (Task 10.3).
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { planSavePlacement, readStoredSnapshot, serializeEntry } from '../core';
import type { Entry, EventKind, Lot } from '../core';
import { entrySetArb, idArb, kindArb, laterCreatedArb, textArb, tiedCreatedArb } from '../core/arbitraries';
import type { AssemblyFamily } from './assembly/types';
import {
  assembleInitial,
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
import type { SceneAabb, SceneProjection } from './cityProjection';
import {
  compositionForArea,
  layersForSites,
  placementForSite,
  rectContains,
  siteForLot,
  siteKeyForLot,
} from './reservedSites';
import type { SitePlacement } from './reservedSites';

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

// ---------------------------------------------------------------------------
// Property 1–4 generators (Task 10.3)
// ---------------------------------------------------------------------------

/**
 * A stored snapshot with unique Entry IDs. Start entries dominate so most runs
 * place a thread; ties in Created_Time, repeated explicit lots and waiting
 * threads all stay in the sample. An explicit lot is still optional, so the
 * snapshot also exercises resolver-assigned addresses.
 */
const storedEventArb: fc.Arbitrary<EventKind> = fc.oneof(
  { weight: 6, arbitrary: fc.constant<EventKind>('start') },
  { weight: 2, arbitrary: fc.constant<EventKind>('continue') },
  { weight: 1, arbitrary: fc.constant<EventKind>('explained') },
  { weight: 1, arbitrary: fc.constant<EventKind>('reopen') },
);

const snapshotArb = entrySetArb({
  minThreads: 1,
  maxThreads: 4,
  minEntries: 2,
  maxEntries: 10,
  event: storedEventArb,
  created: tiedCreatedArb,
  district: fc.constantFrom('Work', 'Learning', 'Life', 'Loose thoughts'),
});

/** Any signed tile in and around the composed city, including negative areas. */
const siteLotArb: fc.Arbitrary<Lot> = fc.tuple(fc.integer({ min: -40, max: 40 }), fc.integer({ min: -40, max: 40 }));

const familyArb: fc.Arbitrary<AssemblyFamily> = fc.constantFrom<AssemblyFamily>('cafe', 'apartment');

/** A new local Save whose Created_Time is strictly after the snapshot. */
const saveCaseArb = snapshotArb.chain((set) =>
  fc.record({
    entries: fc.constant(set.entries),
    threadPool: fc.constant(set.threadPool),
    id: idArb,
    thread: idArb,
    title: textArb,
    district: textArb,
    kind: kindArb,
    created: laterCreatedArb(set.entries.reduce((latest, entry) => Math.max(latest, Date.parse(entry.created)), 0)),
  }),
);

/** The projected snapshot for the given entries. */
function sceneOf(entries: readonly Entry[]): SceneProjection {
  return projectScene(projectPlacement(entries));
}

/** World-space footprint box used to bind a click ray to one building's thread. */
function footprintBox(site: SitePlacement): SceneAabb {
  return {
    minX: site.footprint.x0,
    minY: 0,
    minZ: site.footprint.z0,
    maxX: site.footprint.x1,
    maxY: 6,
    maxZ: site.footprint.z1,
  };
}

// ---------------------------------------------------------------------------
// Properties 1–4 (Task 10.3)
// ---------------------------------------------------------------------------

describe('city-renderer placement and scene properties (Task 10.3)', () => {
  // Feature: city-renderer, Property 1: Fixed inputs reproduce form and placement
  it('Property 1: fixed inputs reproduce form and placement', () => {
    /** **Validates: Requirements 2.7, 3.4** */
    fc.assert(
      fc.property(snapshotArb, (set) => {
        const placement = projectPlacement(set.entries);
        fc.pre(placement.placed.length > 0);

        const first = projectScene(placement);
        const repeated = sceneOf(set.entries);
        expect(repeated).toEqual(first);

        // Reordering the same stored entries changes nothing.
        const reversed = sceneOf([...set.entries].reverse());
        expect(reversed).toEqual(first);

        // A reload through the raw Markdown store reproduces the same city.
        const reloaded = readStoredSnapshot(set.entries.map((entry) => [entry.id, serializeEntry(entry)] as const));
        expect(reloaded.unreadable).toBe(0);
        const reloadedScene = sceneOf(reloaded.entries);
        expect(reloadedScene).toEqual(first);

        for (const [threadId, building] of first.buildings) {
          expect(building.threadId).toBe(threadId);
          // The fixed layout maps the resolved lot to exactly one reserved site.
          expect(siteKeyForLot(building.lot)).toBe(building.site.siteKey);
          expect(building.site).toEqual(placementForSite(siteForLot(building.lot)));

          for (const scene of [repeated, reversed, reloadedScene]) {
            const again = scene.buildings.get(threadId);
            expect(again?.family).toBe(building.family);
            expect(again?.seed).toBe(building.seed);
            expect(again?.lot).toEqual(building.lot);
            expect(again?.site.siteKey).toBe(building.site.siteKey);
            expect(again?.site.facing).toBe(building.site.facing);
            expect(again?.output).toEqual(building.output);
            expect(again?.output.anchors.entry).toEqual(building.output.anchors.entry);
            expect(again?.output.anchors.approach).toEqual(building.output.anchors.approach);
          }
        }

        // A waiting thread still has no building and no site.
        for (const waiting of first.waiting) {
          expect(first.buildings.has(waiting)).toBe(false);
          expect(reversed.buildings.has(waiting)).toBe(false);
          expect(reloadedScene.buildings.has(waiting)).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  }, 60000);

  // Feature: city-renderer, Property 2: Identical titles do not merge identities
  it('Property 2: identical titles do not merge identities', () => {
    /** **Validates: Requirements 2.2, 2.5, 2.7** */
    const twoThreadsArb = fc.uniqueArray(idArb, { minLength: 2, maxLength: 2 });

    fc.assert(
      fc.property(twoThreadsArb, textArb, (threads, sharedTitle) => {
        const threadA = threads[0]!;
        const threadB = threads[1]!;
        const entries = [
          start('prop2-entry-a', threadA, '2026-01-01T00:00:00Z', [0, 0], sharedTitle),
          start('prop2-entry-b', threadB, '2026-01-02T00:00:00Z', [1, 0], sharedTitle),
        ];
        const scene = projectScene(projectPlacement(entries));

        // Two placed threads are two instances, not one merged building.
        expect(scene.buildings.size).toBe(2);
        const a = scene.buildings.get(threadA);
        const b = scene.buildings.get(threadB);
        expect(a).toBeDefined();
        expect(b).toBeDefined();
        expect(a).not.toBe(b);
        expect(a?.threadId).toBe(threadA);
        expect(b?.threadId).toBe(threadB);
        expect(a?.entryId).toBe('prop2-entry-a');
        expect(b?.entryId).toBe('prop2-entry-b');
        expect(a?.site.siteKey).not.toBe(b?.site.siteKey);

        // Each sign reads only its own thread's literal stored title.
        expect(a?.title).toBe(displayTitle(sharedTitle));
        expect(b?.title).toBe(displayTitle(sharedTitle));

        // A click on either building selects that building's own thread ID.
        const candidates = [...scene.buildings.values()].map((building) => ({
          threadId: building.threadId,
          bounds: footprintBox(building.site),
        }));
        for (const building of scene.buildings.values()) {
          const { footprint } = building.site;
          const picked = pickKnowledgeThread(
            {
              x: (footprint.x0 + footprint.x1) / 2,
              y: 20,
              z: (footprint.z0 + footprint.z1) / 2,
            },
            { x: 0, y: -20, z: 0 },
            candidates,
            [],
          );
          expect(picked).toBe(building.threadId);
        }
      }),
      { numRuns: 100 },
    );
  }, 30000);

  // Feature: city-renderer, Property 3: Every resolved lot has a site in both occupancy states
  it('Property 3: every resolved lot has a site in both occupancy states', () => {
    /** **Validates: Requirements 1.3, 1.4, 1.5, 2.3, 2.7** */
    fc.assert(
      fc.property(siteLotArb, familyArb, (lot, family) => {
        const site = siteForLot(lot);
        expect(site.lot).toEqual(lot);
        expect(site.key).toBe(siteKeyForLot(lot));
        expect(siteForLot(lot)).toEqual(site);

        // One distinct reserved site per tile, including across area boundaries.
        expect(siteForLot([lot[0] + 1, lot[1]]).key).not.toBe(site.key);
        expect(siteForLot([lot[0], lot[1] + 1]).key).not.toBe(site.key);

        const composition = compositionForArea(site.area);
        expect(composition.sites.find((candidate) => candidate.key === site.key)).toEqual(site);

        const empty = layersForSites(composition.sites);
        const occupied = layersForSites(composition.sites, new Set([site.key]));
        const emptyLayer = empty.find((layer) => layer.siteKey === site.key)!;
        const occupiedLayer = occupied.find((layer) => layer.siteKey === site.key)!;

        // Empty: the site exists with its replaceable treatment and no building.
        expect(emptyLayer.occupancy).toBe('empty');
        expect(emptyLayer.emptyTreatment).toBe(site.emptyTreatment);
        expect(emptyLayer.building).toBeNull();

        // Occupied: only the treatment is replaced; anchors, route and approach stay.
        expect(occupiedLayer.occupancy).toBe('occupied');
        expect(occupiedLayer.emptyTreatment).toBeNull();
        expect(occupiedLayer.building).toEqual(placementForSite(site));
        expect(occupiedLayer.placement).toEqual(emptyLayer.placement);
        expect(occupiedLayer.placement.route).toBe(emptyLayer.placement.route);

        // Occupying one interior treatment changes no other site's anchors.
        for (const before of empty) {
          if (before.siteKey === site.key) continue;
          const after = occupied.find((layer) => layer.siteKey === before.siteKey)!;
          expect(after).toEqual(before);
        }

        // The public network, landmark and rooms are independent of occupancy.
        const replayed = compositionForArea(site.area);
        expect(replayed.routes).toEqual(composition.routes);
        expect(replayed.ambient).toEqual(composition.ambient);
        expect(replayed.publicRooms).toEqual(composition.publicRooms);
        expect(replayed.landmark).toEqual(composition.landmark);

        // The entrance meets the connected sidewalk approach in either state.
        const { footprint, frontage } = site.envelope;
        const { entry, sidewalk, front, sidewalkRect } = site.approach;
        expect(rectContains(footprint, entry.x, entry.z)).toBe(true);
        expect(rectContains(frontage, entry.x, entry.z)).toBe(true);
        expect(rectContains(sidewalkRect, sidewalk.x, sidewalk.z)).toBe(true);
        if (site.facing === 'north') {
          expect(entry.z).toBe(footprint.z0);
          expect(front).toEqual({ x: 0, z: -1 });
          expect(sidewalk.z).toBeLessThan(entry.z);
        } else {
          expect(entry.z).toBe(footprint.z1);
          expect(front).toEqual({ x: 0, z: 1 });
          expect(sidewalk.z).toBeGreaterThan(entry.z);
        }

        // The initial form of either supported family uses that same entry and approach.
        const output = assembleInitial({
          threadId: 'property-three-thread',
          family,
          site: placementForSite(site),
          seed: 20261204,
        });
        expect(output.threadId).toBe('property-three-thread');
        expect(output.family).toBe(family);
        expect(output.siteKey).toBe(site.key);
        expect(output.facing).toBe(site.facing);
        expect(output.anchors.entry.x).toBe(entry.x);
        expect(output.anchors.entry.z).toBe(entry.z);
        expect(output.anchors.approach.x).toBe(sidewalk.x);
        expect(output.anchors.approach.z).toBe(sidewalk.z);

        // An empty city has no building and no occupied site, so no thread binding.
        const emptyCity = sceneOf([]);
        expect(emptyCity.buildings.size).toBe(0);
        expect(emptyCity.occupiedSiteKeys.size).toBe(0);

        // Occupying the resolved lot publishes one building on that same site.
        const occupiedCity = sceneOf([
          {
            id: 'property-three-start',
            thread: 'property-three-thread',
            event: 'start',
            created: '2026-12-04T00:00:00Z',
            body: 'A stored body.',
            title: 'A settled thought',
            district: 'Loose thoughts',
            lot: [lot[0], lot[1]],
          },
        ]);
        expect(occupiedCity.buildings.size).toBe(1);
        const occupiedBuilding = occupiedCity.buildings.get('property-three-thread');
        expect(occupiedBuilding?.lot).toEqual(lot);
        expect(occupiedBuilding?.site.siteKey).toBe(site.key);
        expect(occupiedBuilding?.site.facing).toBe(site.facing);
        expect(occupiedCity.occupiedSiteKeys.has(site.key)).toBe(true);
        expect(occupiedBuilding?.output.anchors.entry.x).toBe(entry.x);
        expect(occupiedBuilding?.output.anchors.entry.z).toBe(entry.z);
        expect(occupiedBuilding?.output.anchors.approach.x).toBe(sidewalk.x);
        expect(occupiedBuilding?.output.anchors.approach.z).toBe(sidewalk.z);
      }),
      { numRuns: 100 },
    );
  }, 30000);

  // Feature: city-renderer, Property 4: A committed Save is an insertion
  it('Property 4: a committed Save is an insertion', () => {
    /** **Validates: Requirements 2.7, 2.8, 3.4** */
    fc.assert(
      fc.property(saveCaseArb, (saveCase) => {
        const { entries, threadPool, id, thread, title, district, kind, created } = saveCase;
        fc.pre(!threadPool.includes(thread));
        fc.pre(!entries.some((entry) => entry.id === id));
        fc.pre(!entries.some((entry) => entry.thread === thread));
        fc.pre(projectPlacement(entries).placed.length > 0);

        const records = entries.map((entry) => [entry.id, serializeEntry(entry)] as const);
        const newStart: Entry = {
          id,
          thread,
          event: 'start',
          created,
          body: 'A new stored start.',
          title,
          district,
          kind,
        };

        const plan = planSavePlacement(records, newStart);
        expect(plan.failures).toEqual([]);
        expect(plan.verified).toBe(true);
        const lot = plan.lot!;
        expect(plan.entry).toBeDefined();
        expect(plan.entry?.id).toBe(id);
        expect(plan.entry?.thread).toBe(thread);
        expect(plan.entry?.lot).toEqual(lot);

        const before = sceneOf(entries);
        const after = sceneOf(plan.entries);
        const diff = diffScene(before, after);

        // Exactly one insertion at the new resolved address, and no replacement.
        expect(diff.additions.map((building) => building.threadId)).toEqual([thread]);
        expect(diff.changed).toEqual([]);
        expect([...diff.retained].sort()).toEqual([...before.buildings.keys()].sort());
        expect(after.buildings.size).toBe(before.buildings.size + 1);

        for (const [threadId, prior] of before.buildings) {
          const kept = after.buildings.get(threadId);
          expect(kept).toBeDefined();
          expect(kept?.entryId).toBe(prior.entryId);
          expect(kept?.lot).toEqual(prior.lot);
          expect(kept?.site).toEqual(prior.site);
          expect(kept?.family).toBe(prior.family);
          expect(kept?.seed).toBe(prior.seed);
          expect(kept?.output).toEqual(prior.output);
        }

        const added = after.buildings.get(thread);
        expect(added).toBeDefined();
        expect(added?.entryId).toBe(id);
        expect(added?.lot).toEqual(lot);
        expect(added?.site.siteKey).toBe(siteKeyForLot(lot));
        expect(added?.site).toEqual(placementForSite(siteForLot(lot)));
        expect(added?.title).toBe(displayTitle(title));

        // Replaying the post-commit notification cannot duplicate the instance.
        const replayed = mergeCommittedEntry(plan.entries, plan.entry!);
        expect(replayed).toHaveLength(plan.entries.length);
        expect(replayed.filter((entry) => entry.id === id)).toHaveLength(1);
        const replayedScene = sceneOf(replayed);
        expect(replayedScene.buildings.size).toBe(after.buildings.size);
        expect(diffScene(after, replayedScene).additions).toEqual([]);
        expect(mergeCommittedEntry(replayed, plan.entry!)).toHaveLength(plan.entries.length);

        // A reload from serialized records retains every address, including the new one.
        const reloaded = readStoredSnapshot(plan.entries.map((entry) => [entry.id, serializeEntry(entry)] as const));
        expect(reloaded.unreadable).toBe(0);
        const reloadedScene = sceneOf(reloaded.entries);
        expect(reloadedScene.buildings.size).toBe(after.buildings.size);
        for (const [threadId, building] of after.buildings) {
          const reloadedBuilding = reloadedScene.buildings.get(threadId);
          expect(reloadedBuilding?.lot).toEqual(building.lot);
          expect(reloadedBuilding?.site).toEqual(building.site);
        }
        expect(reloadedScene.buildings.get(thread)?.lot).toEqual(lot);
      }),
      { numRuns: 100 },
    );
  }, 60000);
});
