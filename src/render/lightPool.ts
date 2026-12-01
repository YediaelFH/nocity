/**
 * The Real_Light pool: a fixed number of real lights handed to the Lamps that
 * matter most, with fades (render-pipeline design, decision D1).
 *
 * Pure logic: no PlayCanvas, no DOM. `lamps.ts` owns the light entities and
 * the decals and reads the weights computed here.
 *
 * Every Lamp that is on stays lit through its emissive bulb and its ground
 * glow decal; only the Lamps in the pool also light walls and ground with a
 * Real_Light.
 *
 * Invariant: at most `budget` Lamps have a weight above zero at any time. A
 * hand-over fades the outgoing Lamp to zero first, and only then may the
 * incoming Lamp fade in, so a light never pops and the budget is never
 * exceeded (Requirements 5.1, 5.3).
 */

/** Every kind of Lamp in the city. `lamps.ts` uses the same names. */
export type LampKind = 'street' | 'wall' | 'lantern' | 'string' | 'shop' | 'beacon';

/**
 * Score bonus per Lamp kind, in world units. It is subtracted from the
 * distance, so beacons and shop lights near the view rank higher.
 *
 * The beacon bonus is small (2, down from 6 after render-pipeline checkpoint
 * 4): with 6, beacons in the city center held most Real_Lights in the
 * overview and the lane, away from the lamps near the camera target. A
 * beacon's beam is kit geometry and its roof has a glow decal, so neither
 * depends on a Real_Light (Requirement 4.1).
 */
export const LAMP_BONUS: Readonly<Record<LampKind, number>> = {
  street: 0,
  wall: 0,
  lantern: 0,
  string: 0,
  shop: 1,
  beacon: 2,
};

export function lampBonus(kind: LampKind): number {
  return LAMP_BONUS[kind];
}

/** One Lamp, as the pool sees it. */
export interface PoolLamp {
  /** Stable, unique id of the Lamp. */
  id: number;
  x: number;
  y: number;
  z: number;
  /** Subtracted from the distance score; see `LAMP_BONUS`. */
  bonus: number;
  /** False while the Lamp is switched off by the time of day. */
  on: boolean;
}

/** The point the pool ranks Lamps against: the camera target. */
export interface Focus {
  x: number;
  y: number;
  z: number;
}

export interface PoolOptions {
  /** Maximum number of Lamps holding a Real_Light (the Real_Light_Budget). */
  budget: number;
  /** Seconds a fade from 0 to 1 (or 1 to 0) takes. */
  fadeSeconds: number;
  /** A Lamp in the pool is replaced only by one that scores better by more than this margin, in world units. */
  hold: number;
}

export const POOL_HIGH: Readonly<PoolOptions> = { budget: 16, fadeSeconds: 0.35, hold: 2 };
export const POOL_LOW: Readonly<PoolOptions> = { budget: 6, fadeSeconds: 0.35, hold: 2 };

/** Distance from the Lamp to the focus minus the Lamp's bonus; lower is better. */
export function score(lamp: PoolLamp, focus: Focus): number {
  const dx = lamp.x - focus.x;
  const dy = lamp.y - focus.y;
  const dz = lamp.z - focus.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - lamp.bonus;
}

/**
 * The Lamps that should hold a Real_Light: the `budget` best-scoring Lamps
 * that are on. Lamps in `wanted` (the previous choice) get `hold` subtracted
 * from their score, so a newcomer replaces one only when it scores better by
 * more than `hold`. Ties break by the smaller id, so the result is
 * deterministic and independent of the input order.
 */
export function chooseLamps(
  lamps: readonly PoolLamp[],
  focus: Focus,
  wanted: ReadonlySet<number>,
  options: PoolOptions,
): Set<number> {
  const budget = Math.max(0, Math.floor(options.budget));
  const ranked = lamps
    .filter((l) => l.on)
    .map((l) => ({ id: l.id, s: score(l, focus) - (wanted.has(l.id) ? options.hold : 0) }))
    .sort((a, b) => a.s - b.s || a.id - b.id);
  return new Set(ranked.slice(0, budget).map((r) => r.id));
}

export class LightPool {
  /** Current weight of each Lamp holding a Real_Light, in (0, 1]. Lamps not listed have weight 0. */
  private readonly weights = new Map<number, number>();
  private wanted = new Set<number>();
  /** The wanted Lamps in score order, best first, so the best ones fade in first. */
  private order: number[] = [];

  constructor(readonly options: Readonly<PoolOptions> = POOL_HIGH) {}

  /** Picks the Lamps that should hold a Real_Light. The stage calls this every 0.25 s. */
  choose(lamps: readonly PoolLamp[], focus: Focus): void {
    this.wanted = chooseLamps(lamps, focus, this.wanted, this.options);
    const scores = new Map<number, number>();
    for (const l of lamps) if (this.wanted.has(l.id)) scores.set(l.id, score(l, focus));
    this.order = [...this.wanted].sort((a, b) => scores.get(a)! - scores.get(b)! || a - b);
  }

  /**
   * Advances the fades by `dt` seconds. Each weight moves by at most
   * `dt / fadeSeconds`. Wanted Lamps fade in, others fade out; a wanted Lamp
   * without a Real_Light starts only while fewer than `budget` Lamps hold one.
   */
  step(dt: number): void {
    const rate =
      this.options.fadeSeconds > 0 ? Math.max(0, dt) / this.options.fadeSeconds : Infinity;
    if (!(rate > 0)) return;
    for (const [id, w] of this.weights) {
      if (this.wanted.has(id)) this.weights.set(id, Math.min(1, w + rate));
      else if (w - rate <= 0) this.weights.delete(id);
      else this.weights.set(id, w - rate);
    }
    const budget = Math.max(0, Math.floor(this.options.budget));
    for (const id of this.order) {
      if (this.weights.size >= budget) break;
      if (!this.weights.has(id)) this.weights.set(id, Math.min(1, rate));
    }
  }

  /** The Lamp's Real_Light weight in [0, 1]; 0 when it holds no Real_Light. */
  weight(id: number): number {
    return this.weights.get(id) ?? 0;
  }

  /** Ids of the Lamps whose weight is above zero, in no particular order. */
  active(): number[] {
    return [...this.weights.keys()];
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Strength of a Lamp's ground glow decal. It dims to 40% while the Lamp's
 * Real_Light fades in, so a hand-over is a crossfade, and it never reaches
 * zero, so an on-Lamp always looks lit (Requirement 5.2).
 */
export function decalStrength(lampStrength: number, weight: number): number {
  return Math.max(0, lampStrength) * (1 - 0.6 * clamp01(weight));
}

/**
 * Strength of a Lamp's vertical rain streak decal on the wet ground: the glow
 * decal's strength scaled by the street wetness in [0, 1], so streaks appear
 * only in rain and are zero when the ground is dry (Requirement 3.7).
 */
export function streakStrength(lampStrength: number, weight: number, wetness: number): number {
  return decalStrength(lampStrength, weight) * clamp01(wetness);
}
