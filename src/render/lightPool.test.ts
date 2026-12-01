import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  LAMP_BONUS,
  LightPool,
  POOL_HIGH,
  POOL_LOW,
  chooseLamps,
  decalStrength,
  score,
  streakStrength,
  type Focus,
  type PoolLamp,
  type PoolOptions,
} from './lightPool';

// ---------------------------------------------------------------------------
// Shared arbitraries (reused by the Property 1-3 tests and the decal examples)
// ---------------------------------------------------------------------------

/** A world coordinate in and around a city of a few districts. */
const coordArb = fc.double({ min: -120, max: 120, noNaN: true, noDefaultInfinity: true });

/** Bonuses that occur in `LAMP_BONUS` plus arbitrary small values. */
const bonusArb = fc.oneof(fc.constantFrom(...new Set(Object.values(LAMP_BONUS))), fc.double({ min: 0, max: 8, noNaN: true }));

/** One lamp with the given id. */
function lampArb(id: number): fc.Arbitrary<PoolLamp> {
  return fc.record({
    id: fc.constant(id),
    x: coordArb,
    y: fc.double({ min: 0, max: 30, noNaN: true }),
    z: coordArb,
    bonus: bonusArb,
    on: fc.boolean(),
  });
}

/** A set of lamps with unique ids drawn from a small id range, so ids recur across sets. */
const lampSetArb: fc.Arbitrary<PoolLamp[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: 40 }), { maxLength: 30 })
  .chain((ids) => (ids.length === 0 ? fc.constant([]) : fc.tuple(...ids.map(lampArb))));

/** The camera target the pool ranks lamps against. */
const focusArb: fc.Arbitrary<Focus> = fc.record({
  x: coordArb,
  y: fc.double({ min: 0, max: 20, noNaN: true }),
  z: coordArb,
});

/** Frame times: typical frames, long stalls, zero, and a few negative values. */
const dtArb = fc.oneof(
  fc.double({ min: 0.001, max: 0.05, noNaN: true }),
  fc.double({ min: 0, max: 2, noNaN: true }),
  fc.constantFrom(0, -0.016, 1 / 60, 0.25),
);

/** The two tier pools and random small pools, including a zero fade time and a zero budget. */
const optionsArb: fc.Arbitrary<PoolOptions> = fc.oneof(
  fc.constantFrom<PoolOptions>(POOL_HIGH, POOL_LOW),
  fc.record({
    budget: fc.integer({ min: 0, max: 8 }),
    fadeSeconds: fc.oneof(fc.constant(0), fc.double({ min: 0.01, max: 1, noNaN: true })),
    hold: fc.double({ min: 0, max: 4, noNaN: true }),
  }),
);

type PoolOp =
  | { kind: 'choose'; lamps: PoolLamp[]; focus: Focus }
  | { kind: 'step'; dt: number };

/**
 * A sequence of pool operations. Each `choose` gets a fresh lamp set, so lamps
 * appear, disappear, move, and turn on or off between choices; runs of `step`
 * in between let fades progress.
 */
const opsArb: fc.Arbitrary<PoolOp[]> = fc.array(
  fc.oneof(
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('choose' as const), lamps: lampSetArb, focus: focusArb }) },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('step' as const), dt: dtArb }) },
  ),
  { minLength: 1, maxLength: 60 },
);

/** Every lamp id an operation sequence can mention. */
function idsOf(ops: readonly PoolOp[]): Set<number> {
  const ids = new Set<number>();
  for (const op of ops) if (op.kind === 'choose') for (const l of op.lamps) ids.add(l.id);
  return ids;
}

// ---------------------------------------------------------------------------
// LightPool
// ---------------------------------------------------------------------------

describe('LightPool', () => {
  // Feature: render-pipeline, Property 1: For all sequences of lamp sets, focus points, and time steps fed to LightPool, the number of lamps whose weight is above zero after any step is at most budget.
  it('Property 1: never gives more than budget lamps a Real_Light', () => {
    /** **Validates: Requirements 5.1** */
    fc.assert(
      fc.property(optionsArb, opsArb, (options, ops) => {
        const pool = new LightPool(options);
        const ids = idsOf(ops);
        for (const op of ops) {
          if (op.kind === 'choose') {
            pool.choose(op.lamps, op.focus);
            continue;
          }
          pool.step(op.dt);
          const active = pool.active();
          expect(active.length).toBeLessThanOrEqual(options.budget);
          const lit = [...ids].filter((id) => pool.weight(id) > 0);
          expect(lit.length).toBeLessThanOrEqual(options.budget);
          for (const id of active) {
            const w = pool.weight(id);
            expect(w).toBeGreaterThan(0);
            expect(w).toBeLessThanOrEqual(1);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: render-pipeline, Property 2: For all lamps and time steps, a lamp's weight changes by at most dt / fadeSeconds per step, so a light never jumps from off to full (or full to off) in less than fadeSeconds.
  it('Property 2: changes every weight by at most dt / fadeSeconds per step', () => {
    /** **Validates: Requirements 5.3** */
    // fadeSeconds = 0 is excluded: the pool documents it as an instant switch
    // (rate Infinity), so the bound dt / fadeSeconds is unbounded there. Both
    // tier pools use 0.35 s, which meets the 0.3 s minimum of Requirement 5.3.
    const fadingOptionsArb = optionsArb.filter((o) => o.fadeSeconds > 0);
    const EPS = 1e-9;
    fc.assert(
      fc.property(fadingOptionsArb, opsArb, (options, ops) => {
        const pool = new LightPool(options);
        const ids = idsOf(ops);
        const snapshot = () => new Map([...ids].map((id) => [id, pool.weight(id)]));
        let before = snapshot();
        for (const op of ops) {
          if (op.kind === 'choose') {
            pool.choose(op.lamps, op.focus);
            // Choosing only changes which lamps are wanted; it never moves a weight.
            for (const id of ids) expect(pool.weight(id)).toBe(before.get(id));
            continue;
          }
          pool.step(op.dt);
          const maxChange = Math.max(0, op.dt) / options.fadeSeconds;
          const after = snapshot();
          for (const id of ids) {
            expect(Math.abs(after.get(id)! - before.get(id)!)).toBeLessThanOrEqual(maxChange + EPS);
          }
          before = after;
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: render-pipeline, Property 3: For all lamp sets and focus points, chooseLamps returns at most budget lamps, all of which are on, and the result does not depend on the order of the input lamps (ties break by id); and no excluded on-lamp scores better than an included one by more than the hold margin.
  it('Property 3: chooses lamps deterministically, ranked by distance to the focus', () => {
    /** **Validates: Requirements 5.1, 3.4** */
    // The lamps and a permutation of them, so order independence is checked on the same set.
    const lampsAndShuffledArb = lampSetArb.chain((lamps) =>
      fc.tuple(
        fc.constant(lamps),
        fc.shuffledSubarray(lamps, { minLength: lamps.length, maxLength: lamps.length }),
      ),
    );
    // The previous choice: ids from a wider range than the lamp ids, so it can
    // name lamps that are off, absent from the set, or not chosen any more.
    const wantedArb = fc
      .uniqueArray(fc.integer({ min: 0, max: 50 }), { maxLength: 20 })
      .map((ids) => new Set(ids));
    const EPS = 1e-9;
    const sorted = (s: ReadonlySet<number>) => [...s].sort((a, b) => a - b);

    fc.assert(
      fc.property(
        optionsArb,
        lampsAndShuffledArb,
        focusArb,
        wantedArb,
        (options, [lamps, shuffled], focus, wanted) => {
          const chosen = chooseLamps(lamps, focus, wanted, options);
          const byId = new Map(lamps.map((l) => [l.id, l]));
          const onLamps = lamps.filter((l) => l.on);

          // At most budget lamps, and the budget is filled when enough lamps are on.
          expect(chosen.size).toBeLessThanOrEqual(options.budget);
          expect(chosen.size).toBe(Math.min(options.budget, onLamps.length));

          // Every chosen lamp exists in the set and is on.
          for (const id of chosen) expect(byId.get(id)?.on).toBe(true);

          // The input order does not change the result.
          expect(sorted(chooseLamps(shuffled, focus, wanted, options))).toEqual(sorted(chosen));

          // No excluded on-lamp beats an included one by more than the hold margin.
          for (const out of onLamps) {
            if (chosen.has(out.id)) continue;
            const outScore = score(out, focus);
            for (const id of chosen) {
              expect(outScore).toBeGreaterThanOrEqual(score(byId.get(id)!, focus) - options.hold - EPS);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('gives a street lamp near the focus the light before a farther beacon (checkpoint 4)', () => {
    const focus = { x: 0, y: 1.5, z: 0 };
    // A street lamp 5.2 units away and a beacon on a roof 8.2 units away; the
    // former beacon bonus of 6 would have given the light to the beacon.
    const lamps: PoolLamp[] = [
      { id: 1, x: 0, y: 8, z: 5, bonus: LAMP_BONUS.beacon, on: true },
      { id: 2, x: 5, y: 3.4, z: 0, bonus: LAMP_BONUS.street, on: true },
    ];
    expect(chooseLamps(lamps, focus, new Set(), { ...POOL_HIGH, budget: 1 })).toEqual(new Set([2]));
  });
});

// ---------------------------------------------------------------------------
// Decal strength
// ---------------------------------------------------------------------------

describe('decal strength', () => {
  const WEIGHTS = [0, 0.25, 0.5, 0.75, 1];
  const LAMP_STRENGTHS = [0.05, 0.5, 1, 2.5];

  it('keeps an on-lamp glow decal above zero for every Real_Light weight in [0, 1]', () => {
    /** **Validates: Requirements 5.2** */
    for (const strength of LAMP_STRENGTHS) {
      for (const weight of WEIGHTS) {
        expect(decalStrength(strength, weight)).toBeGreaterThan(0);
      }
    }
  });

  it('dims the glow decal as the Real_Light fades in, down to 40% at full weight', () => {
    /** **Validates: Requirements 5.2** */
    expect(decalStrength(1, 0)).toBeCloseTo(1);
    expect(decalStrength(1, 1)).toBeCloseTo(0.4);
    expect(decalStrength(2, 0.5)).toBeCloseTo(1.4);
  });

  it('shows no rain streak when the ground is dry', () => {
    /** **Validates: Requirements 3.7** */
    for (const strength of LAMP_STRENGTHS) {
      for (const weight of WEIGHTS) {
        expect(streakStrength(strength, weight, 0)).toBe(0);
      }
    }
  });

  it('shows a rain streak above zero on wet ground', () => {
    /** **Validates: Requirements 3.7** */
    for (const strength of LAMP_STRENGTHS) {
      for (const weight of WEIGHTS) {
        expect(streakStrength(strength, weight, 1)).toBeCloseTo(decalStrength(strength, weight));
        expect(streakStrength(strength, weight, 0.5)).toBeGreaterThan(0);
      }
    }
  });
});
