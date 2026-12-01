/**
 * Pure bookkeeping behind `lamps.ts`: the registered Lamps, their on state,
 * the Real_Light pools per light type, the pooled light slots, and the decal
 * instance layout (render-pipeline design, "Lamps and the light pool").
 *
 * Pure: no PlayCanvas, no DOM. `lamps.ts` owns the light entities and the
 * decal meshes and reads the slots and weights computed here.
 *
 * Light types: a pooled Real_Light entity is either an omni or a spot light,
 * and a Lamp only gets a light of its own type. The budget is split into one
 * `LightPool` per type (`splitBudget`: omni gets the odd one), so each pool
 * keeps its own fade and budget invariant and the sum never exceeds the
 * Real_Light_Budget (Requirement 5.1).
 *
 * Budget switch (Quality_Tier change): the current pools are retired, their
 * lights fade to zero, and only then do the new pools start fading in. The
 * light count never exceeds the larger of the two budgets, no light pops
 * (Requirement 5.3), and no light entity is created or destroyed.
 */
import { LightPool, decalStrength, lampBonus, streakStrength } from './lightPool';
import type { Focus, LampKind, PoolLamp, PoolOptions } from './lightPool';
import type { Rgb } from './environment';

export type { LampKind } from './lightPool';

/** The kind of Real_Light entity a Lamp needs. */
export type LightType = 'omni' | 'spot';

export const LIGHT_TYPES: readonly LightType[] = ['omni', 'spot'];

/** Seconds between two light pool selections (design: every 0.25 s). */
export const CHOOSE_INTERVAL = 0.25;

/** A Lamp counts as on above this strength; the spike used the same threshold. */
export const LAMP_ON_THRESHOLD = 0.02;

/** Splits a Real_Light_Budget into omni and spot slots; omni gets the odd one. */
export function splitBudget(budget: number): Record<LightType, number> {
  const b = Math.max(0, Math.floor(budget));
  return { omni: Math.ceil(b / 2), spot: Math.floor(b / 2) };
}

/**
 * How strongly a Lamp shines in [0, 1]. Beacons stay on at every time of day;
 * every other Lamp follows the environment's `lamps` value.
 */
export function lampStrength(kind: LampKind, envLamps: number): number {
  if (kind === 'beacon') return 1;
  return envLamps < 0 ? 0 : envLamps > 1 ? 1 : envLamps;
}

/** What `LampState` needs to know about a Lamp. */
export interface LampInput {
  x: number;
  y: number;
  z: number;
  kind: LampKind;
  type: LightType;
}

export interface LampEntry extends LampInput {
  readonly id: number;
  /** Set by `remove`; the Lamp fades out and is deleted once dark. */
  removed: boolean;
  /** 1 while registered, fades to 0 after `remove`; scales the decals. */
  presence: number;
  /** `lampStrength` at the last update. */
  strength: number;
  /** Whether the Lamp takes part in the light pool. */
  on: boolean;
}

type Pools = Record<LightType, LightPool>;

const ORIGIN: Focus = { x: 0, y: 0, z: 0 };

export class LampState {
  /** Lamp id held by each pooled light slot, or null when the slot is dark. */
  readonly slots: Readonly<Record<LightType, (number | null)[]>>;
  private readonly entries = new Map<number, LampEntry>();
  private pools: Pools;
  /** Pools of the previous budget, fading out after `setBudget`. */
  private retiring: Pools | null = null;
  private budgetValue: number;
  private nextId = 1;
  private sinceChoose = 0;
  private dirty = true;

  /**
   * @param maxBudget Number of light slots, fixed for the lifetime (the High budget, 16).
   * @param budget Initial Real_Light_Budget, at most `maxBudget`.
   * @param options Fade time and hold margin of the pools.
   */
  constructor(
    readonly maxBudget: number,
    budget: number,
    readonly options: Readonly<Omit<PoolOptions, 'budget'>>,
  ) {
    const slots = splitBudget(maxBudget);
    this.slots = {
      omni: new Array<number | null>(slots.omni).fill(null),
      spot: new Array<number | null>(slots.spot).fill(null),
    };
    this.budgetValue = this.clampBudget(budget);
    this.pools = this.makePools(this.budgetValue);
  }

  get budget(): number {
    return this.budgetValue;
  }

  /** Number of registered Lamps, including removed ones still fading out. */
  get size(): number {
    return this.entries.size;
  }

  /** True while a budget switch is fading the old pool's lights out. */
  get switching(): boolean {
    return this.retiring !== null;
  }

  /** Changes the Real_Light_Budget (clamped to `maxBudget`) without popping a light. */
  setBudget(budget: number): void {
    const b = this.clampBudget(budget);
    if (b === this.budgetValue) return;
    this.budgetValue = b;
    // Pools that have not stepped yet hold no weights and can simply be replaced.
    if (!this.retiring) {
      this.retiring = this.pools;
      for (const type of LIGHT_TYPES) this.retiring[type].choose([], ORIGIN);
    }
    this.pools = this.makePools(b);
    this.dirty = true;
  }

  add(input: LampInput): number {
    const id = this.nextId++;
    this.entries.set(id, { ...input, id, removed: false, presence: 1, strength: 0, on: false });
    this.dirty = true;
    return id;
  }

  /** Fades the Lamp out; its light slot is freed and the Lamp deleted once dark. */
  remove(id: number): void {
    const e = this.entries.get(id);
    if (!e || e.removed) return;
    e.removed = true;
    e.on = false;
    this.dirty = true;
  }

  entry(id: number): Readonly<LampEntry> | undefined {
    return this.entries.get(id);
  }

  lamps(): IterableIterator<Readonly<LampEntry>> {
    return this.entries.values();
  }

  /** The Lamp's Real_Light weight in [0, 1]. */
  weight(id: number): number {
    const e = this.entries.get(id);
    if (!e) return 0;
    return (this.retiring ?? this.pools)[e.type].weight(id);
  }

  /** Number of slots holding a Lamp whose weight is above zero. */
  activeCount(): number {
    let n = 0;
    for (const type of LIGHT_TYPES) for (const id of this.slots[type]) if (id !== null && this.weight(id) > 0) n++;
    return n;
  }

  /** Advances selection, fades, slot assignment, and removals by `dt` seconds. */
  update(dt: number, envLamps: number, focus: Focus): void {
    const step = Math.max(0, dt);
    const fade = this.options.fadeSeconds > 0 ? step / this.options.fadeSeconds : Infinity;
    for (const e of this.entries.values()) {
      e.strength = lampStrength(e.kind, envLamps);
      e.on = !e.removed && e.strength > LAMP_ON_THRESHOLD;
      if (e.removed) e.presence = Math.max(0, e.presence - fade);
    }

    this.sinceChoose += step;
    if (this.dirty || this.sinceChoose >= CHOOSE_INTERVAL) {
      for (const type of LIGHT_TYPES) this.pools[type].choose(this.poolLamps(type), focus);
      this.sinceChoose = 0;
      this.dirty = false;
    }

    if (this.retiring) {
      for (const type of LIGHT_TYPES) this.retiring[type].step(step);
      if (LIGHT_TYPES.every((type) => this.retiring![type].active().length === 0)) this.retiring = null;
    }
    // The new pools start only once every retired light is dark, so the
    // light count never exceeds the budget of either tier.
    if (!this.retiring) for (const type of LIGHT_TYPES) this.pools[type].step(step);

    this.assignSlots();

    for (const e of [...this.entries.values()]) {
      if (e.removed && e.presence <= 0 && this.weight(e.id) === 0 && !this.inSlot(e)) this.entries.delete(e.id);
    }
  }

  private assignSlots(): void {
    const source = this.retiring ?? this.pools;
    for (const type of LIGHT_TYPES) {
      const slots = this.slots[type];
      const active = new Set(source[type].active());
      for (let i = 0; i < slots.length; i++) {
        const id = slots[i];
        if (id !== null && id !== undefined && !active.has(id)) slots[i] = null;
      }
      for (const id of slots) if (id !== null && id !== undefined) active.delete(id);
      // Deterministic order: smaller ids take the lower slots.
      for (const id of [...active].sort((a, b) => a - b)) {
        const free = slots.indexOf(null);
        if (free < 0) break; // Cannot happen: a pool's budget never exceeds its slots.
        slots[free] = id;
      }
    }
  }

  private inSlot(e: LampEntry): boolean {
    return this.slots[e.type].includes(e.id);
  }

  private poolLamps(type: LightType): PoolLamp[] {
    const out: PoolLamp[] = [];
    for (const e of this.entries.values()) {
      if (e.type === type) out.push({ id: e.id, x: e.x, y: e.y, z: e.z, bonus: lampBonus(e.kind), on: e.on });
    }
    return out;
  }

  private makePools(budget: number): Pools {
    const split = splitBudget(budget);
    return {
      omni: new LightPool({ ...this.options, budget: split.omni }),
      spot: new LightPool({ ...this.options, budget: split.spot }),
    };
  }

  private clampBudget(budget: number): number {
    return Math.min(this.maxBudget, Math.max(0, Math.floor(budget)));
  }
}

// ---------------------------------------------------------------------------
// Decals

/** Floats per decal instance: position xyz, size, linear rgb, strength. */
export const DECAL_FLOATS = 8;

/** Ground glow brightness on dry ground and on fully wet ground. */
export const GLOW_DRY = 1;
export const GLOW_WET = 1.25;
/** Brightness of the rain streak decal at full wetness (scaled per instance by `streakStrength`). */
export const STREAK_INTENSITY = 1.1;
/** Height falloff of the volumetric fog (the stage's `fog.heightFalloff`). */
export const FOG_HEIGHT_FALLOFF = 0.12;

/** A world point as an `[x, y, z]` triple. */
export type Point3 = readonly [number, number, number];

/** What `decalAnchors` reads from a Lamp's spec. */
export interface DecalInput {
  /** World position of the light. */
  position: { x: number; y: number; z: number };
  /** Side length of each ground glow decal; 0 or less draws no decals for this Lamp. */
  glowSize: number;
  /** World height of the surface the decals lie on. Default 0. */
  groundY?: number;
  /**
   * Ground glow centers in world x and z. Default: one decal under `position`.
   * A lantern string lists one point per lantern, so its glow follows the string.
   */
  glowPoints?: readonly { x: number; z: number }[];
  /** Multiplier of each glow decal's strength, so overlapping decals do not add up to white. Default 1. */
  glowScale?: number;
  /** Side length of the rain streak decal under `position`. Default `glowSize`; 0 draws no streak. */
  streakSize?: number;
}

/** Where a Lamp's decals lie, computed once when the Lamp is registered. */
export interface DecalAnchors {
  /** Ground glow centers, each `glowSize` wide. Empty when the Lamp draws no glow. */
  glow: readonly Point3[];
  glowSize: number;
  /** Strength multiplier of every glow decal, at least 0. */
  glowScale: number;
  /** Rain streak center, or null when the Lamp draws no streak. */
  streak: Point3 | null;
  streakSize: number;
}

/**
 * The decal anchors of a Lamp. All of a Lamp's decals share its strength and
 * Real_Light weight, so a hand-over crossfades every decal of the Lamp at once
 * (Requirement 5.2) and extra glow points never take a Real_Light of their own.
 */
export function decalAnchors(spec: DecalInput): DecalAnchors {
  const size = spec.glowSize > 0 ? spec.glowSize : 0;
  const y = spec.groundY ?? 0;
  if (size === 0) return { glow: [], glowSize: 0, glowScale: 0, streak: null, streakSize: 0 };
  const points = spec.glowPoints ?? [{ x: spec.position.x, z: spec.position.z }];
  const streakSize = spec.streakSize ?? size;
  return {
    glow: points.map((p): Point3 => [p.x, y, p.z]),
    glowSize: size,
    glowScale: Math.max(0, spec.glowScale ?? 1),
    streak: streakSize > 0 ? [spec.position.x, y, spec.position.z] : null,
    streakSize: streakSize > 0 ? streakSize : 0,
  };
}

/** Ground glow brightness for a street wetness in [0, 1]. */
export function glowIntensity(wetness: number): number {
  const w = wetness < 0 ? 0 : wetness > 1 ? 1 : wetness;
  return GLOW_DRY + (GLOW_WET - GLOW_DRY) * w;
}

/** One sRGB channel in [0, 1] to linear. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgbToLinear(c: Rgb): [number, number, number] {
  return [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
}

/** Writes one decal instance at `index` (in instances, not floats). */
export function writeDecal(
  out: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  size: number,
  rgb: readonly [number, number, number],
  strength: number,
): void {
  const o = index * DECAL_FLOATS;
  out[o] = x;
  out[o + 1] = y;
  out[o + 2] = z;
  out[o + 3] = size;
  out[o + 4] = rgb[0];
  out[o + 5] = rgb[1];
  out[o + 6] = rgb[2];
  out[o + 7] = strength;
}

/** Ground glow and rain streak strengths of one Lamp, before the per-mesh brightness. */
export function lampDecalStrengths(
  entry: Readonly<Pick<LampEntry, 'strength' | 'presence'>>,
  weight: number,
  wetness: number,
): { glow: number; streak: number } {
  return {
    glow: decalStrength(entry.strength, weight) * entry.presence,
    streak: streakStrength(entry.strength, weight, wetness) * entry.presence,
  };
}

/**
 * Share of a decal's light that reaches the camera through exponential height
 * fog of ground density `density` and height falloff `falloff`. The decal
 * shaders compute the same value per vertex, so additive glow does not shine
 * through fog.
 */
export function fogTransmittance(
  camera: Focus,
  point: Focus,
  density: number,
  falloff: number = FOG_HEIGHT_FALLOFF,
): number {
  const dx = point.x - camera.x;
  const dy = point.y - camera.y;
  const dz = point.z - camera.z;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const k = Math.max(falloff, 1e-4);
  const h0 = Math.max(point.y, 0);
  const h1 = Math.max(camera.y, 0);
  const dh = h1 - h0;
  // Mean of exp(-k h) along the ray, from the point up to the camera.
  const mean = Math.abs(dh) < 1e-3 ? Math.exp(-k * h0) : (Math.exp(-k * h0) - Math.exp(-k * h1)) / (k * dh);
  return Math.exp(-Math.max(density, 0) * length * mean);
}
