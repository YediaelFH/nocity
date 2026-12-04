import { describe, expect, it } from 'vitest';
import { assemble } from './assemble';
import { assembleCafe } from './cafe';
import { PROOF_LOT, PROOF_SEED, PROOF_STATE, PROOF_THREAD, assembleProofData, buildAssemblyProof } from './proof';
import type { ThreadStateSnapshot } from './proof';
import { boundsOfBoxes, partBoxes } from './types';
import { placementForSite, siteForLot } from '../reservedSites';
import { PLATE } from '../layout';

const EPSILON = 1e-6;
const AREA_SITES = (() => {
  const sites = [];
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) sites.push(siteForLot([x, y]));
  }
  return sites;
})();

function proofWith(state: ThreadStateSnapshot) {
  const site = siteForLot(PROOF_LOT);
  return assembleProofData({
    threadId: PROOF_THREAD,
    family: 'cafe',
    site: placementForSite(site),
    seed: PROOF_SEED,
    state,
  });
}

describe('city-renderer assembly boundary (Task 5.1)', () => {
  const fixture = buildAssemblyProof();
  const { site } = fixture;

  it('assembles the café at the approved site through the shared boundary', () => {
    expect(fixture.schema).toBe('city-renderer/assembly-proof@1');
    expect(site.siteKey).toBe('0:0:0:0');
    expect(fixture.threadId).toBe(PROOF_THREAD);
    expect(fixture.family).toBe('cafe');
    expect(fixture.initial.intent).toBe('initial');
    expect(fixture.developed.intent).toBe('developed');
    // The changed input is a boundary intent, not a staged second mesh.
    expect(fixture.initial.boxes).not.toEqual(fixture.developed.boxes);
    expect(fixture.developed.parts.map((part) => part.id)).toContain('wing');
    expect(fixture.initial.parts.map((part) => part.id)).not.toContain('wing');
  });

  it('reproduces both forms and their anchors for repeated inputs', () => {
    const again = buildAssemblyProof();
    expect(fixture.repeatable).toBe(true);
    expect(again).toEqual(fixture);
    expect(again.initial.boxes).toEqual(fixture.initial.boxes);
    expect(again.developed.boxes).toEqual(fixture.developed.boxes);
  });

  it('keeps the thread state constant and independent of geometry', () => {
    expect(fixture.state).toEqual({
      threadId: PROOF_THREAD,
      title: 'Assembly proof cafe',
      district: 'Work',
      entryCount: 1,
      reopened: [],
      beacon: false,
    });

    const changedState: ThreadStateSnapshot = {
      ...PROOF_STATE,
      title: 'A different title',
      district: 'Home',
      entryCount: 12,
      reopened: [2, 5],
      beacon: true,
    };
    const changed = proofWith(changedState);
    expect(changed.state).toEqual(changedState);
    expect(changed.initial.boxes).toEqual(fixture.initial.boxes);
    expect(changed.developed.boxes).toEqual(fixture.developed.boxes);
    expect(changed.initial.anchors).toEqual(fixture.initial.anchors);
    expect(changed.developed.anchors).toEqual(fixture.developed.anchors);
    expect(changed.invariants.stateUnchanged).toBe(true);
  });

  it('puts the door and sign on the site entry line in both intents', () => {
    for (const output of [fixture.initial, fixture.developed]) {
      const doors = partBoxes(output, 'entrance').filter((box) => box.material === 'door');
      const door = doors.find((box) => Math.abs(box.x - site.entry.x) <= EPSILON) ?? doors[0];
      const sign = partBoxes(output, 'sign')[0];
      expect(door).toBeDefined();
      expect(sign).toBeDefined();
      if (!door || !sign) continue;
      const doorBottom = Math.min(...doors.map((box) => box.y - box.h / 2));
      const doorTop = Math.max(...doors.map((box) => box.y + box.h / 2));
      // North-facing site: the street is the -z side, so the door's outer face
      // is its minimum z and must land on the entry line.
      expect(door.x).toBeCloseTo(site.entry.x, 6);
      expect(door.z - door.d / 2).toBeCloseTo(site.entry.z, 6);
      expect(sign.x).toBeCloseTo(site.entry.x, 6);
      // The sign is centred on the façade plane, inset by the shared face offset.
      expect(sign.z).toBeCloseTo(site.entry.z + 0.04, 6);
      expect(output.anchors.entry.x).toBe(site.entry.x);
      expect(output.anchors.entry.z).toBe(site.entry.z);
      expect(output.anchors.entry.y).toBeCloseTo((doorBottom + doorTop) / 2, 6);
      expect(output.anchors.approach).toEqual({ x: site.approach.x, y: PLATE, z: site.approach.z });
      expect(output.anchors.sign).toEqual({
        x: site.entry.x,
        y: sign.y,
        z: sign.z,
        w: sign.w,
        h: sign.h,
      });
    }
    expect(fixture.initial.anchors.sign).toEqual(fixture.developed.anchors.sign);
    expect(fixture.initial.anchors.approach).toEqual(fixture.developed.anchors.approach);
    expect(fixture.invariants.sameEntryAnchor).toBe(true);
    expect(fixture.invariants.sameApproachAnchor).toBe(true);
    expect(fixture.invariants.sameSignAnchor).toBe(true);
    expect(fixture.invariants.entranceOnEntryLine).toBe(true);
    expect(fixture.invariants.signOnFrontage).toBe(true);
    expect(fixture.invariants.frontageFixed).toBe(true);
  });

  it('preserves the foundation core and the entrance while the walls widen horizontally', () => {
    expect(fixture.invariants.keepsFoundationCore).toBe(true);
    expect(fixture.invariants.sameEntranceBoxes).toBe(true);
    expect(fixture.invariants.horizontalGrowth).toBe(true);
    expect(fixture.invariants.notSecondStorey).toBe(true);

    const initial = fixture.comparison.initial;
    const developed = fixture.comparison.developed;
    // Approved reference: ~31% wider and ~10% taller, but the wall footprint
    // (not the foundation) is what proves the growth.
    expect(fixture.comparison.delta.width).toBeCloseTo(0.77, 3);
    expect(developed.width / initial.width).toBeGreaterThan(1.28);
    // Both intents are two storeys; growth is overwhelmingly horizontal.
    expect(developed.height).toBeCloseTo(6.99, 3);
    expect(initial.height).toBeCloseTo(6.87, 3);
    expect(fixture.comparison.delta.height).toBeCloseTo(0.12, 3);
    expect(developed.height / initial.height).toBeLessThan(1.3);
    expect(fixture.comparison.delta.height).toBeLessThan(1.0);
    expect(initial.walls.width).toBeCloseTo(2.35, 3);
    expect(developed.walls.width).toBeCloseTo(3.08, 3);
    expect(fixture.comparison.delta.wallWidth).toBeCloseTo(0.73, 3);
    expect(fixture.invariants.wallWidthDelta).toBeCloseTo(0.73, 3);
    expect(developed.walls.width - initial.walls.width).toBeGreaterThanOrEqual(0.5);
    expect(developed.groundFloor.area).toBeGreaterThan(initial.groundFloor.area);
    expect(developed.roof.top).toBeGreaterThan(initial.roof.top);
    // No new storey: every developed wall level already exists in the initial
    // form, so growth cannot hide a second storey in the wing.
    const roundLevel = (y: number): number => Math.round(y * 1000) / 1000;
    const initialLevels = new Set(
      [...partBoxes(fixture.initial, 'core'), ...partBoxes(fixture.initial, 'wing')].map((wall) =>
        roundLevel(wall.y - wall.h / 2),
      ),
    );
    const developedWalls = [...partBoxes(fixture.developed, 'core'), ...partBoxes(fixture.developed, 'wing')];
    expect(developedWalls.length).toBeGreaterThan(0);
    for (const wall of developedWalls) {
      const level = roundLevel(wall.y - wall.h / 2);
      expect(initialLevels.has(level), `developed wall level ${level} is new`).toBe(true);
    }
  });

  it('supports every wall footprint on the plinth, including the developed rear strip', () => {
    expect(fixture.invariants.foundationSupportsWalls).toBe(true);
    const foundation = partBoxes(fixture.developed, 'foundation');
    const walls = [...partBoxes(fixture.developed, 'core'), ...partBoxes(fixture.developed, 'wing')];
    // Initial core plinth + two wing extensions + the rear strip.
    expect(foundation).toHaveLength(4);
    const foundationBounds = boundsOfBoxes(foundation);
    const wallBounds = boundsOfBoxes(walls);
    expect(foundationBounds.max.z).toBeCloseTo(wallBounds.max.z, 6);
    const rearStrip = foundation.find((box) => Math.abs(box.w - 2.39) < EPSILON && Math.abs(box.d - 0.25) < EPSILON);
    expect(rearStrip).toBeDefined();
    if (!rearStrip) return;
    expect(rearStrip.z - rearStrip.d / 2).toBeCloseTo(3.04, 6);
    expect(rearStrip.z + rearStrip.d / 2).toBeCloseTo(3.29, 6);
  });

  it('keeps glazing volumes clear of the fixed door volume', () => {
    expect(fixture.invariants.frontageClearOfDoor).toBe(true);
    for (const output of [fixture.initial, fixture.developed]) {
      const door = partBoxes(output, 'entrance').find((box) => box.material === 'door');
      expect(door).toBeDefined();
      if (!door) continue;
      for (const pane of partBoxes(output, 'frontage').filter((box) => box.material === 'glass')) {
        const overlapX = (pane.w + door.w) / 2 - Math.abs(pane.x - door.x);
        const overlapY = (pane.h + door.h) / 2 - Math.abs(pane.y - door.y);
        const overlapZ = (pane.d + door.d) / 2 - Math.abs(pane.z - door.z);
        expect(Math.min(overlapX, overlapY, overlapZ)).toBeLessThanOrEqual(EPSILON);
      }
    }
  });

  it('fits the envelope and keeps every invariant on every site of the opening area', () => {
    for (const site of AREA_SITES) {
      const placement = placementForSite(site);
      const proof = assembleProofData({
        threadId: 'site-probe',
        family: 'cafe',
        site: placement,
        seed: 99,
        state: PROOF_STATE,
      });
      expect(proof.invariants.bothFitEnvelope).toBe(true);
      expect(proof.invariants.foundationSupportsWalls).toBe(true);
      expect(proof.invariants.frontageClearOfDoor).toBe(true);
      expect(proof.invariants.entranceOnEntryLine).toBe(true);
      expect(proof.invariants.horizontalGrowth).toBe(true);
      expect(proof.invariants.notSecondStorey).toBe(true);
      expect(proof.invariants.stateUnchanged).toBe(true);
      expect(proof.repeatable).toBe(true);
      for (const output of [proof.initial, proof.developed]) {
        const { x0, z0, x1, z1 } = placement.footprint;
        expect(output.bounds.min.x).toBeGreaterThanOrEqual(x0 - EPSILON);
        expect(output.bounds.max.x).toBeLessThanOrEqual(x1 + EPSILON);
        expect(output.bounds.min.z).toBeGreaterThanOrEqual(z0 - EPSILON);
        expect(output.bounds.max.z).toBeLessThanOrEqual(z1 + EPSILON);
        expect(output.bounds.min.y).toBeCloseTo(PLATE, 6);

        const door = partBoxes(output, 'entrance').find((box) => box.material === 'door');
        expect(door).toBeDefined();
        if (!door) continue;
        const outward = placement.facing === 'south' ? 1 : -1;
        expect(door.x).toBeCloseTo(placement.entry.x, 6);
        expect(door.z + outward * (door.d / 2)).toBeCloseTo(placement.entry.z, 6);
        expect(output.anchors.approach.x).toBeCloseTo(placement.approach.x, 6);
        expect(output.anchors.approach.z).toBeCloseTo(placement.approach.z, 6);
      }
    }
  });

  it('varies only seeded detail, never identity, anchors or form', () => {
    const site = placementForSite(siteForLot(PROOF_LOT));
    const make = (seed: number, intent: 'initial' | 'developed') =>
      assembleCafe({ threadId: 'seeded', family: 'cafe', site, seed, intent });
    const a = make(1, 'developed');
    const b = make(2, 'developed');
    expect(b.anchors).toEqual(a.anchors);
    expect(b.bounds).toEqual(a.bounds);
    expect(partBoxes(b, 'detail')).not.toEqual(partBoxes(a, 'detail'));
    expect(partBoxes(b, 'entrance')).toEqual(partBoxes(a, 'entrance'));
    expect(partBoxes(b, 'sign')).toEqual(partBoxes(a, 'sign'));
  });

  it('rejects apartment growth instead of silently scaling the initial form', () => {
    const placement = placementForSite(siteForLot(PROOF_LOT));
    expect(() =>
      assemble({ threadId: 'x', family: 'apartment', site: placement, seed: 1, intent: 'developed' }),
    ).toThrow(/apartment growth is not implemented/);
    expect(assemble({ threadId: 'x', family: 'apartment', site: placement, seed: 1, intent: 'initial' }).family).toBe(
      'apartment',
    );
  });
});
