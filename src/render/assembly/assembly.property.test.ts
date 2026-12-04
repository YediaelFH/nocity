/**
 * Property 5 for the approved B assembly boundary (city-renderer Task 5.2).
 *
 * `assembleProofData` is the pure entry point of the approved proof contract.
 * This test generates site placements, thread identity, a seed and an
 * authoritative thread-state snapshot, then shows that changing only the
 * architectural intent changes the form while preserving what the thread means:
 * identity, family, placement, facing, anchors and the state snapshot.
 *
 * The property is exercised only now that Task 4 selected B; the legacy probe in
 * `docs/city-renderer/reviews/02-contract-feasibility/` is decision evidence,
 * not this proof.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import type { SitePlacement } from '../reservedSites';
import { assembleProofData, round } from './proof';
import type { AssemblyProofData, ThreadStateSnapshot } from './proof';
import type { AssemblyOutput } from './types';

const EPSILON = 1e-6;

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/** Any signed tile in and around the composed city, including negative areas. */
const lotArb = fc.tuple(fc.integer({ min: -40, max: 40 }), fc.integer({ min: -40, max: 40 }));

/**
 * A real resolved site from the layout mapping. Every site keeps the contract:
 * north/south facing, entry on the footprint front edge, and the approach on
 * the sidewalk beyond the frontage.
 */
const realSiteArb: fc.Arbitrary<SitePlacement> = lotArb.map(([x, y]) => placementForSite(siteForLot([x, y])));

/**
 * Re-shape a real site's envelope while preserving the site contract. The entry
 * stays on the front edge and the sidewalk approach stays on the street side.
 *
 * The envelope can be too small for the café on purpose: a site that does not
 * fit is a valid contract input and must report `bothFitEnvelope: false`, not be
 * silently skipped by the generator.
 */
function withEnvelope(base: SitePlacement, width: number, depth: number): SitePlacement {
  const outward: 1 | -1 = base.facing === 'south' ? 1 : -1;
  const frontZ = base.entry.z;
  const backZ = frontZ + outward * depth;
  const footprint = {
    x0: base.entry.x - width / 2,
    z0: Math.min(frontZ, backZ),
    x1: base.entry.x + width / 2,
    z1: Math.max(frontZ, backZ),
  };
  const frontageDepth = Math.abs(base.frontage.z1 - base.frontage.z0);
  const frontage =
    base.facing === 'north'
      ? { x0: footprint.x0, z0: frontZ - frontageDepth, x1: footprint.x1, z1: frontZ }
      : { x0: footprint.x0, z0: frontZ, x1: footprint.x1, z1: frontZ + frontageDepth };
  return {
    ...base,
    position: { x: base.entry.x, z: (footprint.z0 + footprint.z1) / 2 },
    footprint,
    frontage,
    envelopeWidth: width,
    envelopeDepth: depth,
  };
}

/** Real sites plus resized sites whose envelope ranges from too small to large. */
const siteArb: fc.Arbitrary<SitePlacement> = fc.oneof(
  realSiteArb,
  fc
    .tuple(realSiteArb, fc.double({ min: 1.5, max: 6.5, noNaN: true }), fc.double({ min: 1.5, max: 6.5, noNaN: true }))
    .map(([site, width, depth]) => withEnvelope(site, width, depth)),
);

const threadIdArb = fc.string({ minLength: 1, maxLength: 40 });
const seedArb = fc.integer({ min: 0, max: 0xffffffff });

/** An arbitrary authoritative thread state. It is data under test, not geometry. */
const stateArb: fc.Arbitrary<ThreadStateSnapshot> = fc.record({
  threadId: fc.string({ maxLength: 32 }),
  title: fc.string({ maxLength: 48 }),
  district: fc.string({ maxLength: 24 }),
  entryCount: fc.integer({ min: 0, max: 100000 }),
  reopened: fc.array(fc.integer({ min: 0, max: 100000 }), { maxLength: 8 }),
  beacon: fc.boolean(),
});

// ---------------------------------------------------------------------------
// Reference models
// ---------------------------------------------------------------------------

/** The documented site summary shape, reconstructed independently of the proof. */
function expectedSiteSummary(site: SitePlacement): AssemblyProofData['site'] {
  return {
    siteKey: site.siteKey,
    facing: site.facing,
    yaw: site.yaw,
    entry: { x: round(site.entry.x), y: 0, z: round(site.entry.z) },
    approach: { x: round(site.approach.x), y: PLATE, z: round(site.approach.z) },
    footprint: {
      x0: round(site.footprint.x0),
      z0: round(site.footprint.z0),
      x1: round(site.footprint.x1),
      z1: round(site.footprint.z1),
    },
    envelope: { width: round(site.envelopeWidth), depth: round(site.envelopeDepth) },
  };
}

/** Independent test of whether one assembled form stays inside the site footprint. */
function fitsFootprint(output: AssemblyOutput, site: SitePlacement): boolean {
  const { min, max } = output.bounds;
  return (
    min.x >= site.footprint.x0 - EPSILON &&
    max.x <= site.footprint.x1 + EPSILON &&
    min.z >= site.footprint.z0 - EPSILON &&
    max.z <= site.footprint.z1 + EPSILON
  );
}

/** States that differ from `state` in exactly one authoritative field. */
function oneFieldChanges(state: ThreadStateSnapshot): ThreadStateSnapshot[] {
  return [
    { ...state, title: `${state.title}~` },
    { ...state, district: `${state.district}~` },
    { ...state, entryCount: state.entryCount + 1 },
    { ...state, reopened: [...state.reopened, 424242] },
    { ...state, beacon: !state.beacon },
  ];
}

// ---------------------------------------------------------------------------
// Property 5
// ---------------------------------------------------------------------------

describe('city-renderer approved assembly proof (Task 5.2)', () => {
  // Feature: city-renderer, Property 5: Architectural proof does not change knowledge
  it('Property 5: architectural proof does not change knowledge', () => {
    /** **Validates: Requirements 4.1, 4.2, 4.3, 4.4** */
    fc.assert(
      fc.property(siteArb, threadIdArb, seedArb, stateArb, (site, threadId, seed, state) => {
        const input = { threadId, family: 'cafe' as const, site, seed, state };
        const first = assembleProofData(input);
        const second = assembleProofData(input);

        // --- Repeats reproduce every form, measurement and anchor ---
        expect(second).toEqual(first);
        expect(second.initial).toEqual(first.initial);
        expect(second.developed).toEqual(first.developed);
        expect(second.comparison).toEqual(first.comparison);
        expect(second.invariants).toEqual(first.invariants);
        expect(first.repeatable).toBe(true);

        // --- Identity, family, site, facing and entrance survive the intent change ---
        expect(first.threadId).toBe(threadId);
        expect(first.seed).toBe(seed);
        expect(first.family).toBe('cafe');
        for (const output of [first.initial, first.developed]) {
          expect(output.threadId).toBe(threadId);
          expect(output.family).toBe('cafe');
          expect(output.siteKey).toBe(site.siteKey);
          expect(output.facing).toBe(site.facing);
        }
        expect(first.initial.intent).toBe('initial');
        expect(first.developed.intent).toBe('developed');

        // Placement and facing are echoed from the resolved site, unchanged.
        expect(first.site).toEqual(expectedSiteSummary(site));

        // Stable anchors: entry on the site entry line, approach on the sidewalk.
        const expectedApproach = { x: site.approach.x, y: PLATE, z: site.approach.z };
        for (const output of [first.initial, first.developed]) {
          expect(output.anchors.approach).toEqual(expectedApproach);
          expect(output.anchors.entry.x).toBe(site.entry.x);
          expect(output.anchors.entry.z).toBe(site.entry.z);
          expect(output.anchors.entry.y).toBeGreaterThan(PLATE);
        }
        expect(first.initial.anchors).toEqual(first.developed.anchors);

        // The exact thread-state snapshot is echoed and reported as unchanged.
        expect(first.state).toEqual(state);
        expect(first.invariants.stateUnchanged).toBe(true);

        // --- The developed form is a structural change, not a scale swap ---
        expect(first.initial.parts.map((part) => part.id)).not.toContain('wing');
        expect(first.developed.parts.map((part) => part.id)).toContain('wing');
        expect(first.developed.boxes.length).toBeGreaterThan(first.initial.boxes.length);
        expect(first.developed.bounds).not.toEqual(first.initial.bounds);
        expect(first.comparison.delta.width).toBeGreaterThan(0);
        expect(first.comparison.delta.boxCount).not.toBe(0);

        // --- Invariants the contract guarantees for any site ---
        const guaranteed = [
          'sameThreadId',
          'sameFamily',
          'sameSiteKey',
          'sameFacing',
          'sameEntryAnchor',
          'sameApproachAnchor',
          'sameSignAnchor',
          'keepsFoundationCore',
          'sameEntranceBoxes',
          'entranceOnEntryLine',
          'signOnFrontage',
          'frontageFixed',
          'horizontalGrowth',
          'notSecondStorey',
          'stateUnchanged',
        ] as const;
        for (const flag of guaranteed) {
          expect(first.invariants[flag], flag).toBe(true);
        }

        // Fit is conditional: the proof must report the truth for this site.
        const independentlyFits = fitsFootprint(first.initial, site) && fitsFootprint(first.developed, site);
        expect(first.invariants.bothFitEnvelope).toBe(independentlyFits);
        if (!independentlyFits) {
          // Declared failure behavior: keep the form and anchors, report the miss.
          expect(first.initial.boxes.length).toBeGreaterThan(0);
          expect(first.developed.boxes.length).toBeGreaterThan(0);
          expect(first.initial.anchors).toEqual(first.developed.anchors);
        }

        // --- Thread-state values never reach geometry ---
        for (const variant of oneFieldChanges(state)) {
          const changed = assembleProofData({ ...input, state: variant });
          expect(changed.state).toEqual(variant);
          expect(changed.site).toEqual(first.site);
          expect(changed.initial).toEqual(first.initial);
          expect(changed.developed).toEqual(first.developed);
          expect(changed.comparison).toEqual(first.comparison);
          expect(changed.invariants).toEqual(first.invariants);
        }
      }),
      { numRuns: 100 },
    );
  }, 120000);
});
