import { describe, expect, it } from 'vitest';
import {
  DECAL_FLOATS,
  GLOW_DRY,
  GLOW_WET,
  LIGHT_TYPES,
  LampState,
  decalAnchors,
  fogTransmittance,
  glowIntensity,
  lampDecalStrengths,
  lampStrength,
  splitBudget,
  srgbToLinear,
  writeDecal,
} from './lampState';
import type { LampInput, LightType } from './lampState';
import { mulberry32 } from '../core/prng';

const OPTIONS = { fadeSeconds: 0.35, hold: 2 };
const FOCUS = { x: 0, y: 0, z: 0 };
const DT = 1 / 60;

function lamp(x: number, type: LightType, kind: LampInput['kind'] = type === 'spot' ? 'street' : 'lantern'): LampInput {
  return { x, y: 3, z: 0, kind, type };
}

/** Checks the slot invariants after an update and returns the number of lit slots. */
function checkSlots(state: LampState, budgetCap: number): number {
  let lit = 0;
  for (const type of LIGHT_TYPES) {
    const ids = state.slots[type].filter((id): id is number => id !== null);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(state.entry(id)?.type).toBe(type);
      if (state.weight(id) > 0) lit++;
    }
  }
  expect(lit).toBeLessThanOrEqual(budgetCap);
  return lit;
}

describe('splitBudget', () => {
  it('splits the tier budgets into equal omni and spot halves', () => {
    expect(splitBudget(16)).toEqual({ omni: 8, spot: 8 });
    expect(splitBudget(6)).toEqual({ omni: 3, spot: 3 });
  });

  it('gives the odd light to omni and never exceeds the budget', () => {
    for (let b = 0; b <= 20; b++) {
      const s = splitBudget(b);
      expect(s.omni + s.spot).toBe(b);
      expect(s.omni - s.spot).toBeGreaterThanOrEqual(0);
      expect(s.omni - s.spot).toBeLessThanOrEqual(1);
    }
  });
});

describe('lampStrength', () => {
  it('keeps beacons on and makes other lamps follow the environment', () => {
    expect(lampStrength('beacon', 0)).toBe(1);
    expect(lampStrength('street', 0)).toBe(0);
    expect(lampStrength('lantern', 0.85)).toBe(0.85);
    expect(lampStrength('shop', 2)).toBe(1);
  });
});

describe('LampState', () => {
  it('lights only lamps of the matching type, within each half of the budget', () => {
    const state = new LampState(16, 16, OPTIONS);
    for (let i = 0; i < 20; i++) state.add(lamp(i, 'omni'));
    for (let i = 0; i < 20; i++) state.add(lamp(i, 'spot'));
    for (let f = 0; f < 60; f++) {
      state.update(DT, 1, FOCUS);
      checkSlots(state, 16);
    }
    expect(state.slots.omni.filter((id) => id !== null)).toHaveLength(8);
    expect(state.slots.spot.filter((id) => id !== null)).toHaveLength(8);
    expect(state.activeCount()).toBe(16);
  });

  it('gives the lights to the lamps nearest the focus', () => {
    const state = new LampState(4, 4, OPTIONS);
    const ids = [40, 1, 30, 2, 20].map((x) => state.add(lamp(x, 'omni')));
    for (let f = 0; f < 60; f++) state.update(DT, 1, FOCUS);
    // Budget 4 = 2 omni + 2 spot; the two nearest omni lamps are at x = 1 and x = 2.
    expect(new Set(state.slots.omni)).toEqual(new Set([ids[1], ids[3]]));
  });

  it('turns lamps off with the environment but keeps beacons lit', () => {
    const state = new LampState(4, 4, OPTIONS);
    const street = state.add(lamp(0, 'spot'));
    const beacon = state.add(lamp(1, 'spot', 'beacon'));
    for (let f = 0; f < 60; f++) state.update(DT, 1, FOCUS);
    expect(state.weight(street)).toBe(1);
    for (let f = 0; f < 60; f++) state.update(DT, 0, FOCUS);
    expect(state.weight(street)).toBe(0);
    expect(state.weight(beacon)).toBe(1);
  });

  it('fades a removed lamp out, frees its light for the next lamp, and deletes it', () => {
    const state = new LampState(2, 2, OPTIONS);
    const near = state.add(lamp(0, 'omni'));
    const far = state.add(lamp(10, 'omni'));
    for (let f = 0; f < 60; f++) state.update(DT, 1, FOCUS);
    expect(state.slots.omni).toEqual([near]);

    state.remove(near);
    state.update(DT, 1, FOCUS);
    // Still fading, not popped.
    expect(state.weight(near)).toBeGreaterThan(0);
    expect(state.weight(near)).toBeLessThan(1);
    expect(state.entry(near)?.presence).toBeLessThan(1);
    for (let f = 0; f < 60; f++) {
      state.update(DT, 1, FOCUS);
      checkSlots(state, 2);
    }
    expect(state.entry(near)).toBeUndefined();
    expect(state.slots.omni).toEqual([far]);
    expect(state.weight(far)).toBe(1);
    expect(state.size).toBe(1);
  });

  it('switches budget by fading out before fading in, never above the larger budget', () => {
    const state = new LampState(16, 16, OPTIONS);
    for (let i = 0; i < 30; i++) state.add(lamp(i, i % 2 === 0 ? 'omni' : 'spot'));
    for (let f = 0; f < 60; f++) state.update(DT, 1, FOCUS);
    expect(state.activeCount()).toBe(16);

    state.setBudget(6);
    expect(state.switching).toBe(true);
    let previous = state.activeCount();
    while (state.switching) {
      state.update(DT, 1, FOCUS);
      const lit = checkSlots(state, 16);
      // While the old lights fade out, nothing new lights up.
      expect(lit).toBeLessThanOrEqual(previous);
      previous = lit;
    }
    for (let f = 0; f < 60; f++) {
      state.update(DT, 1, FOCUS);
      checkSlots(state, 6);
    }
    expect(state.activeCount()).toBe(6);

    state.setBudget(99);
    expect(state.budget).toBe(16);
    for (let f = 0; f < 120; f++) {
      state.update(DT, 1, FOCUS);
      checkSlots(state, 16);
    }
    expect(state.activeCount()).toBe(16);
  });

  it('keeps every invariant through random adds, removes, focus moves, and budget switches', () => {
    const rng = mulberry32(12345);
    const state = new LampState(16, 16, OPTIONS);
    const ids: number[] = [];
    let cap = 16;
    let pendingCap = 16;
    for (let f = 0; f < 2000; f++) {
      const r = rng();
      if (r < 0.05) ids.push(state.add(lamp(rng() * 80 - 40, rng() < 0.5 ? 'omni' : 'spot')));
      else if (r < 0.07 && ids.length > 0) state.remove(ids.splice(Math.floor(rng() * ids.length), 1)[0]!);
      else if (r < 0.075) {
        pendingCap = rng() < 0.5 ? 6 : 16;
        cap = Math.max(state.budget, pendingCap);
        state.setBudget(pendingCap);
      }
      state.update(rng() * 0.05, rng() < 0.9 ? 1 : 0, { x: rng() * 40 - 20, y: 0, z: 0 });
      checkSlots(state, cap);
      if (!state.switching) cap = pendingCap;
    }
  });
});

describe('decals', () => {
  it('packs 8 floats per instance', () => {
    const out = new Float32Array(2 * DECAL_FLOATS);
    writeDecal(out, 1, 1, 2, 3, 4, [0.5, 0.25, 0.125], 0.75);
    expect(Array.from(out.slice(DECAL_FLOATS))).toEqual([1, 2, 3, 4, 0.5, 0.25, 0.125, 0.75]);
    expect(Array.from(out.slice(0, DECAL_FLOATS))).toEqual(new Array(DECAL_FLOATS).fill(0));
  });

  it('keeps an on-lamp glowing at every weight and draws streaks only on wet ground', () => {
    for (const weight of [0, 0.5, 1]) {
      const s = lampDecalStrengths({ strength: 1, presence: 1 }, weight, 0);
      expect(s.glow).toBeGreaterThan(0);
      expect(s.streak).toBe(0);
    }
    expect(lampDecalStrengths({ strength: 1, presence: 1 }, 0, 1).streak).toBeGreaterThan(0);
    expect(lampDecalStrengths({ strength: 1, presence: 0 }, 0, 1)).toEqual({ glow: 0, streak: 0 });
  });

  it('brightens the ground glow with wetness', () => {
    expect(glowIntensity(0)).toBe(GLOW_DRY);
    expect(glowIntensity(1)).toBe(GLOW_WET);
    expect(glowIntensity(0.5)).toBeGreaterThan(GLOW_DRY);
  });

  it('keeps the dry ground glow bright enough to stand in for a Real_Light (checkpoint 4)', () => {
    // At 0.35 the dry pools were lost; the dry glow stays close to the wet one.
    expect(GLOW_DRY).toBeGreaterThanOrEqual(0.9);
    expect(GLOW_DRY).toBeLessThanOrEqual(GLOW_WET);
  });

  it('puts one glow and one streak under the lamp by default', () => {
    const a = decalAnchors({ position: { x: 1, y: 3, z: 2 }, glowSize: 4, groundY: 0.12 });
    expect(a.glow).toEqual([[1, 0.12, 2]]);
    expect(a.glowSize).toBe(4);
    expect(a.glowScale).toBe(1);
    expect(a.streak).toEqual([1, 0.12, 2]);
    expect(a.streakSize).toBe(4);
  });

  it('puts a glow under every listed point and keeps the streak under the lamp', () => {
    const points = [
      { x: 0, z: 1 },
      { x: 0, z: 2 },
      { x: 0, z: 3 },
    ];
    const a = decalAnchors({
      position: { x: 0, y: 3, z: 2 },
      glowSize: 6,
      glowPoints: points,
      glowScale: 0.3,
      streakSize: 4.5,
    });
    expect(a.glow).toEqual(points.map((p) => [p.x, 0, p.z]));
    expect(a.glowScale).toBe(0.3);
    expect(a.streak).toEqual([0, 0, 2]);
    expect(a.streakSize).toBe(4.5);
  });

  it('draws no decals for a zero glow size, no streak for a zero streak size, and no negative scale', () => {
    const none = decalAnchors({ position: { x: 0, y: 0, z: 0 }, glowSize: 0, glowPoints: [{ x: 1, z: 1 }] });
    expect(none.glow).toEqual([]);
    expect(none.streak).toBeNull();
    const roof = decalAnchors({
      position: { x: 0, y: 9, z: 0 },
      glowSize: 3,
      streakSize: 0,
      glowScale: -1,
      groundY: 8.5,
    });
    expect(roof.glow).toEqual([[0, 8.5, 0]]);
    expect(roof.streak).toBeNull();
    expect(roof.glowScale).toBe(0);
  });

  it('converts sRGB to linear', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBeCloseTo(1, 6);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it('fades decals with fog density and distance', () => {
    const camera = { x: 0, y: 40, z: 60 };
    const near = { x: 0, y: 0, z: 40 };
    const far = { x: 0, y: 0, z: -60 };
    expect(fogTransmittance(camera, near, 0)).toBe(1);
    const thin = fogTransmittance(camera, far, 0.004);
    const thick = fogTransmittance(camera, far, 0.028);
    expect(thick).toBeLessThan(thin);
    expect(fogTransmittance(camera, near, 0.028)).toBeGreaterThan(thick);
    expect(thick).toBeGreaterThan(0);
    // Same height: the mean density is the ground density.
    expect(fogTransmittance({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.1)).toBeCloseTo(Math.exp(-1), 6);
  });
});
