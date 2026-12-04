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
 * promoted frontage keeps its authored footprint. Each grown footprint is
 * clamped to, and then asserted against, the authored site rect, so the site
 * rect — not a comment — is the hard envelope.
 */
import { fnv1a32 } from '../../../core/hash';
import { BAY_WIDTH, GROWTH } from '../contract';
import type { BuildingSpec, PlacePlan, SiteSpec } from '../contract';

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
 * Café: the authored mass now spans x -3.5..0.7 and the site rect is the full
 * x -3.5..3.5 growth envelope, so the 2.8 m strip x 0.7..3.5 is a reserved
 * terrace. One 2.8 m bay fills it exactly, leaving the site and the side lane
 * (x 4.2..6.8) alone; a second bay would leave the site and reach the
 * `right-neighbour`. Apartment: two storeys take the 11.4 m ridge to exactly the
 * pinned 17 m landmark crown, so a taller note would break the reviewed skyline.
 *
 * These caps are exported for the growth-envelope property: its stage counts
 * and the documented-cap test derive from them instead of hard-coding 1 and 2.
 */
export const CAFE_BAY_CAP = 1;
export const APARTMENT_STOREY_CAP = 2;

/** Tolerance for whole-bay arithmetic against authored site edges. */
const SITE_EPS = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Axis-aligned footprint rect of a mass; the same convention as the plan. */
function footprintRect(spec: BuildingSpec): { x0: number; z0: number; x1: number; z1: number } {
  return {
    x0: spec.x - spec.width / 2,
    z0: spec.z - spec.depth / 2,
    x1: spec.x + spec.width / 2,
    z1: spec.z + spec.depth / 2,
  };
}

/**
 * Whole bays that keep a frontage footprint inside its authored site rect.
 *
 * Growth pins the edge opposite `grow`, so the available run is measured from
 * that pinned edge to the matching site edge. The design cap still applies; this
 * is the structural hard limit behind it. If the base mass already exceeds the
 * site, the clamp returns 0 and `assertInsideSite` fails loudly instead of
 * clipping geometry.
 */
function baysInsideSite(mass: BuildingSpec, site: SiteSpec, bays: number): number {
  if (bays <= 0) return 0;
  const direction = mass.grow === 'west' ? -1 : 1;
  const pinned = direction > 0 ? mass.x - mass.width / 2 : mass.x + mass.width / 2;
  const limit = direction > 0 ? site.x1 : site.x0;
  const available = (limit - pinned) * direction - mass.width;
  return clamp(Math.floor(available / BAY_WIDTH + SITE_EPS), 0, bays);
}

/** Loud site-envelope check: growth may fill the site, never leave it. */
function assertInsideSite(spec: BuildingSpec, site: SiteSpec): void {
  const rect = footprintRect(spec);
  const inside =
    rect.x0 >= site.x0 - SITE_EPS &&
    rect.x1 <= site.x1 + SITE_EPS &&
    rect.z0 >= site.z0 - SITE_EPS &&
    rect.z1 <= site.z1 + SITE_EPS;
  if (!inside) {
    throw new Error(
      `noteBuildingSpec: "${spec.id}" footprint [${rect.x0}, ${rect.z0}, ${rect.x1}, ${rect.z1}] ` +
        `exceeds site "${site.key}" [${site.x0}, ${site.z0}, ${site.x1}, ${site.z1}]`,
    );
  }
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
 * (a note replaces a mass instead of claiming a reserved site).
 *
 * Growth is applied last through the contract hook, and the site rect found by
 * `placement.siteKey` is the hard envelope: frontage bays are clamped to whole
 * bays that fit inside it, then the grown footprint is asserted inside it. The
 * café therefore fills its reserved 2.8 m terrace strip with one bay and stops
 * exactly at the site edge instead of reaching the side lane.
 */
export function noteBuildingSpec(plan: PlacePlan, placement: NotePlacement): BuildingSpec {
  const mass = [...plan.buildings, ...plan.background].find((spec) => spec.id === placement.massId);
  if (mass === undefined) {
    throw new Error(`noteBuildingSpec: no plan mass with id "${placement.massId}"`);
  }
  const site = plan.sites.find((candidate) => candidate.key === placement.siteKey);
  if (site === undefined) {
    throw new Error(`noteBuildingSpec: no plan site with key "${placement.siteKey}"`);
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
    const grown = GROWTH.extendFrontage(spec, baysInsideSite(spec, site, placement.bays));
    assertInsideSite(grown, site);
    return grown;
  }
  if (placement.kind === 'apartment') {
    const grown = GROWTH.addStoreys(spec, placement.storeys);
    assertInsideSite(grown, site);
    return grown;
  }
  assertInsideSite(spec, site);
  return spec;
}
