/**
 * Note cue curve: bounded, deterministic and zero outside its window.
 *
 * The curve is pure, so it needs no PlayCanvas device. The scene applies the
 * values to cloned per-instance materials; these tests pin the duration,
 * boundedness and fade shape.
 */
import { describe, expect, it } from 'vitest';
import { NOTE_CUE_ATTACK, NOTE_CUE_DURATION, NOTE_CUE_PEAK, NOTE_CUE_COLOR, noteCueStrength } from './noteCue';

describe('noteCueStrength', () => {
  it('is zero at the start, at the duration, after it, and for invalid input', () => {
    expect(noteCueStrength(0)).toBe(0);
    expect(noteCueStrength(NOTE_CUE_DURATION)).toBe(0);
    expect(noteCueStrength(NOTE_CUE_DURATION + 0.5)).toBe(0);
    expect(noteCueStrength(-0.1)).toBe(0);
    expect(noteCueStrength(Number.NaN)).toBe(0);
    expect(noteCueStrength(Number.POSITIVE_INFINITY)).toBe(0);
    expect(noteCueStrength(0.5, 0)).toBe(0);
  });

  it('reaches its peak exactly at the attack and stays inside the bound', () => {
    expect(noteCueStrength(NOTE_CUE_ATTACK)).toBeCloseTo(NOTE_CUE_PEAK, 12);
    for (let step = 0; step <= 220; step++) {
      const strength = noteCueStrength((NOTE_CUE_DURATION * step) / 220);
      expect(strength).toBeGreaterThanOrEqual(0);
      expect(strength).toBeLessThanOrEqual(NOTE_CUE_PEAK + 1e-12);
    }
  });

  it('rises through the attack and fades monotonically afterwards', () => {
    let previous = noteCueStrength(0);
    for (let step = 1; step <= 12; step++) {
      const strength = noteCueStrength((NOTE_CUE_ATTACK * step) / 12);
      expect(strength).toBeGreaterThanOrEqual(previous);
      previous = strength;
    }
    let falling = noteCueStrength(NOTE_CUE_ATTACK);
    for (let step = 1; step <= 60; step++) {
      const elapsed = NOTE_CUE_ATTACK + ((NOTE_CUE_DURATION - NOTE_CUE_ATTACK) * step) / 60;
      const strength = noteCueStrength(elapsed);
      expect(strength).toBeLessThanOrEqual(falling + 1e-12);
      falling = strength;
    }
  });

  it('returns exactly zero at the duration boundary and for negative elapsed', () => {
    expect(noteCueStrength(NOTE_CUE_DURATION)).toBe(0);
    expect(noteCueStrength(-1e-12)).toBe(0);
    expect(noteCueStrength(-0.1)).toBe(0);
    expect(noteCueStrength(-NOTE_CUE_DURATION)).toBe(0);
  });

  it('is deterministic across two independently generated frame sequences', () => {
    // A fresh frame list per call: no shared array, no shared accumulator.
    const frameDurations = (seed: number): number[] => {
      let state = seed >>> 0;
      return Array.from({ length: 120 }, () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return 0.002 + (state / 0xffffffff) * 0.03;
      });
    };
    const strengthsFor = (durations: readonly number[]): number[] => {
      let elapsed = 0;
      return durations.map((dt) => {
        elapsed += dt;
        return noteCueStrength(elapsed);
      });
    };

    const first = strengthsFor(frameDurations(0x1234));
    const second = strengthsFor(frameDurations(0x1234));

    expect(first).toHaveLength(120);
    expect(second).toHaveLength(first.length);
    expect(second).toEqual(first);
    // The sequence really samples the curve, not a constant zero.
    expect(Math.max(...first)).toBeGreaterThan(NOTE_CUE_PEAK * 0.9);
    // The sequence outlives the cue, so the tail is exactly zero.
    expect(first.at(-1)).toBe(0);
  });

  it('uses a warm additive colour', () => {
    expect(NOTE_CUE_COLOR[0]).toBeGreaterThan(NOTE_CUE_COLOR[1]);
    expect(NOTE_CUE_COLOR[1]).toBeGreaterThan(NOTE_CUE_COLOR[2]);
  });
});
