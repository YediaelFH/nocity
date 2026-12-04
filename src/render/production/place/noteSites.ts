/**
 * Note-host seam for the production renderer.
 *
 * Pure data and pure functions: no PlayCanvas, DOM, clock or unseeded
 * randomness. A thread claims an ordered subset of existing frontage masses;
 * this module owns that mapping, the deterministic per-thread seed, and the
 * growth a note applies, so the scene can rebuild one mass without inventing a
 * second place spec.
 *
 * Growth uses only the existing `GROWTH` hooks from `../contract`. The café may
 * extend one bay east and the apartment may gain two storeys; every other
 * promoted frontage keeps its authored footprint.
 */
import { fnv1a32 } from '../../../core/hash';
import { GROWTH } from '../contract';
import type { BuildingSpec, PlacePlan } from '../contract';

/** What kind of existing mass a note site claims. */
export type NoteSiteKind = 'cafe' | 'apartment' | 'frontage';

/** One available note site and the plan mass it replaces. */
export interface NoteSiteDefinition {
  readonly siteKey: string;
  readonly massId: string;
  readonly kind: NoteSiteKind;
}

/**
 * Fixed assignment order; index 0 gets the earliest-placed thread.
 *
 * The eight keys are the note-capable entries of the district `SITES`, in the
 * same order. `massId` names the existing plan mass the note replaces; none of
 * the promoted masses carries `BuildingSpec.site`, so clearance and site-volume
 * bookkeeping stay unchanged.
 */
export const NOTE_SITE_ORDER: readonly NoteSiteDefinition[] = [
  { siteKey: 'production:cafe', massId: 'cafe', kind: 'cafe' },
  { siteKey: 'production:apartment', massId: 'apartment-west', kind: 'apartment' },
  { siteKey: 'production:right-neighbour', massId: 'right-neighbour', kind: 'frontage' },
  { siteKey: 'production:neighbour-inn', massId: 'neighbour-inn', kind: 'frontage' },
  { siteKey: 'production:neighbour-townhouse', massId: 'neighbour-townhouse', kind: 'frontage' },
  { siteKey: 'production:neighbour-arcade', massId: 'neighbour-arcade', kind: 'frontage' },
  { siteKey: 'production:neighbour-tower', massId: 'neighbour-tower', kind: 'frontage' },
  { siteKey: 'production:west-seam-house', massId: 'west-seam-house', kind: 'frontage' },
];

/** A thread ready to claim a site: title and the reducer's floor count. */
export interface NotePlacementInput {
  readonly threadId: string;
  readonly title: string;
  readonly floors: number;
}

/** One resolved thread→site assignment with the growth it applies. */
export interface NotePlacement {
  threadId: string;
  title: string;
  siteKey: string;
  massId: string;
  kind: NoteSiteKind;
  /** `fnv1a32(threadId)`, reused by the core hash. */
  seed: number;
  /** Café frontage growth to add; 0 for every other kind. */
  bays: number;
  /** Apartment storey growth to add; 0 for every other kind. */
  storeys: number;
}

/**
 * Growth caps chosen for the real footprints.
 *
 * Café: the east edge starts at x 3.5 and `right-neighbour` starts at x 7, so
 * one 2.8 m bay lands at 6.3 and a second would reach 9.1 through the neighbour.
 * Apartment: two storeys take the 11.4 m ridge to exactly the pinned 17 m
 * landmark crown, so a taller note would break the reviewed skyline.
 */
const CAFE_BAY_CAP = 1;
const APARTMENT_STOREY_CAP = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function growthFor(kind: NoteSiteKind, floors: number): { bays: number; storeys: number } {
  if (kind === 'cafe') return { bays: clamp(floors - 1, 0, CAFE_BAY_CAP), storeys: 0 };
  if (kind === 'apartment') return { bays: 0, storeys: clamp(floors - 1, 0, APARTMENT_STOREY_CAP) };
  return { bays: 0, storeys: 0 };
}

/**
 * Assign threads (already in Placement_Order) to the fixed site order.
 *
 * Index i claims `NOTE_SITE_ORDER[i]`; threads beyond the eighth site are
 * reported in `unplaced` in input order. Pure and deterministic: the input is
 * never mutated and each call owns fresh objects.
 */
export function assignNoteSites(threads: readonly NotePlacementInput[]): {
  placements: NotePlacement[];
  unplaced: string[];
} {
  const placements: NotePlacement[] = [];
  const unplaced: string[] = [];
  for (let index = 0; index < threads.length; index++) {
    const thread = threads[index]!;
    const site = NOTE_SITE_ORDER[index];
    if (site === undefined) {
      unplaced.push(thread.threadId);
      continue;
    }
    const growth = growthFor(site.kind, thread.floors);
    placements.push({
      threadId: thread.threadId,
      title: thread.title,
      siteKey: site.siteKey,
      massId: site.massId,
      kind: site.kind,
      seed: fnv1a32(thread.threadId),
      bays: growth.bays,
      storeys: growth.storeys,
    });
  }
  return { placements, unplaced };
}

/** Deep copy of a template mass; keeps arrays and nested records independent. */
function copyMass(mass: BuildingSpec): BuildingSpec {
  return {
    ...mass,
    features: [...mass.features],
    ...(mass.growth ? { growth: { ...mass.growth } } : {}),
    ...(mass.entrance ? { entrance: { ...mass.entrance } } : {}),
  };
}

/**
 * Build the replacement mass for one placed note.
 *
 * The template mass is found by id across `plan.buildings` and
 * `plan.background`, then deep-copied. The result keeps the template's own
 * footprint, style, roof, height, ridge, floors, features and setback, takes its
 * id from the thread and its palette/accent from the seed, and drops `site`
 * (a note replaces a mass instead of claiming a reserved site). Growth is
 * applied last through the contract hook.
 */
export function noteBuildingSpec(plan: PlacePlan, placement: NotePlacement): BuildingSpec {
  const mass = [...plan.buildings, ...plan.background].find((spec) => spec.id === placement.massId);
  if (mass === undefined) {
    throw new Error(`noteBuildingSpec: no plan mass with id "${placement.massId}"`);
  }

  const spec = copyMass(mass);
  delete spec.site;
  spec.id = placement.threadId;
  // Keep the template's own footprint; growth moves only the grown edge.
  spec.x = mass.x;
  spec.z = mass.z;
  spec.width = mass.width;
  spec.depth = mass.depth;
  spec.palette = (placement.seed % 6) as BuildingSpec['palette'];
  spec.accent = (placement.seed % 5) as BuildingSpec['accent'];

  if (placement.kind === 'cafe') {
    spec.grow = 'east';
    return GROWTH.extendFrontage(spec, placement.bays);
  }
  if (placement.kind === 'apartment') {
    return GROWTH.addStoreys(spec, placement.storeys);
  }
  return spec;
}
