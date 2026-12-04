/**
 * Production ground builder: C2-material paving, kerbs and drainage.
 *
 * Pure data in (`PlacePlan`), `BuiltMesh[]` out. No PlayCanvas and no DOM;
 * `bakeMeshes` is a pure geometry pass. The integration maps the returned
 * material keys to its C2 surface family and creates one entity per bucket.
 *
 * Material rules:
 * - street / lane / courtyard / crossing  -> `stone` (dark setts)
 * - sidewalk / plaza / promenade / towpath -> `paving` (light paving)
 * - drainage lines -> `metal`
 * No wood/soil/cloth/plant/trim materials and no per-tile alternation, so a
 * patch never reads as a checkerboard.
 *
 * Kerbs are built by `buildProductionKerbs`, not by `buildProductionGround`.
 * They carry the `stone` mesh key like any other geometry, but the integration
 * binds that group to its own mid-tone surface: the dark sett clone against
 * light paving reads as a black seam at gameplay distance, not as a kerb.
 */
import { MeshBuilder, bakeMeshes } from '../buildings/kit';
import { PLATE } from '../../layout';
import type { BuiltMesh, MaterialKey, PlaceGroundPlan, PlacePlan } from '../contract';
import { isInnerDistrictPlan } from './district';

/**
 * The production contract currently re-exports `PlaceGroundPlan` but not the
 * paving-kind alias. Derive it from the contract shape so this module does not
 * introduce a competing place spec.
 */
export type PlacePavingKind = PlaceGroundPlan['patches'][number]['kind'];
type StreetKind = PlacePlan['streets'][number]['kind'];
type Rect = { x0: number; z0: number; x1: number; z1: number };

export const GROUND_MATERIAL: Readonly<Record<PlacePavingKind, MaterialKey>> = {
  street: 'stone',
  lane: 'stone',
  courtyard: 'stone',
  crossing: 'stone',
  sidewalk: 'paving',
  plaza: 'paving',
  promenade: 'paving',
  towpath: 'paving',
};

/**
 * Mesh key for kerb geometry. The integration binds the kerb mesh group to a
 * mid-tone stone surface between the setts and the footway paving, so this key
 * never resolves to the dark sett clone.
 */
export const GROUND_KERB_MATERIAL: MaterialKey = 'stone';
export const GROUND_DRAIN_MATERIAL: MaterialKey = 'metal';

/** Top of the public-space paving slab; court edge bands sit on it. */
const PUBLIC_SPACE_TOP = PLATE + 0.006;

/**
 * Integrated-plan frontage passages whose paving kind does not imply a kerb
 * (the café terrace is a plaza). They still get long-edge kerbs so the slot
 * reads as a paved passage with a floor edge rather than a void; the street
 * mouth stays flush with the footway.
 */
const PASSAGE_KERB_IDS: ReadonlySet<string> = new Set(['cafe-terrace']);

export function groundMaterialFor(kind: PlacePavingKind): MaterialKey {
  return GROUND_MATERIAL[kind];
}

/** Sunken setts sit 0.02 m below the pedestrian plate. */
function patchTop(kind: PlacePavingKind): number {
  return kind === 'street' || kind === 'lane' || kind === 'courtyard' || kind === 'crossing'
    ? PLATE - 0.02
    : PLATE;
}

function box(b: MeshBuilder, key: MaterialKey, rect: Rect, y0: number, y1: number): void {
  b.box(
    key,
    [(rect.x0 + rect.x1) / 2, (y0 + y1) / 2, (rect.z0 + rect.z1) / 2],
    [rect.x1 - rect.x0, y1 - y0, rect.z1 - rect.z0],
  );
}

function footprintKey(rect: Rect): string {
  return `${rect.x0}:${rect.z0}:${rect.x1}:${rect.z1}`;
}

function streetMaterial(kind: StreetKind): MaterialKey {
  return kind === 'street' || kind === 'lane' || kind === 'court' ? 'stone' : 'paving';
}

function streetKind(kind: StreetKind): PlacePavingKind {
  switch (kind) {
    case 'court':
      return 'courtyard';
    case 'sidewalk':
      return 'sidewalk';
    case 'plaza':
      return 'plaza';
    case 'promenade':
      return 'promenade';
    case 'lane':
      return 'lane';
    default:
      return 'street';
  }
}

/** Gaps in a z-running kerb where a crossing (bridge mouth) interrupts it. */
function zIntervals(z0: number, z1: number, crossings: readonly Rect[]): [number, number][] {
  const gaps = crossings
    .map((crossing) => [crossing.z0, crossing.z1] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cursor = z0;
  for (const [gap0, gap1] of gaps) {
    if (gap1 <= cursor || gap0 >= z1) continue;
    if (gap0 > cursor) out.push([cursor, Math.min(gap0, z1)]);
    cursor = Math.max(cursor, gap1);
  }
  if (cursor < z1) out.push([cursor, z1]);
  return out;
}

/**
 * Long edges of a patch: an x-running patch keeps its north/south edges, a
 * z-running one keeps west/east. Used for lanes so an alley mouth never gets a
 * cap kerb across the footway or carriageway it joins.
 */
function longEdges(rect: Rect): readonly ('north' | 'south' | 'west' | 'east')[] {
  return rect.x1 - rect.x0 >= rect.z1 - rect.z0 ? ['north', 'south'] : ['west', 'east'];
}

/**
 * A kerb on one edge. Z-running edges are cut by crossings so a bridge mouth
 * is not walled off; x-running edges stay continuous.
 */
function kerbEdge(
  b: MeshBuilder,
  rect: Rect,
  edge: 'north' | 'south' | 'west' | 'east',
  top: number,
  crossings: readonly Rect[],
): void {
  const width = 0.14;
  if (edge === 'north' || edge === 'south') {
    const z0 = edge === 'north' ? rect.z0 : rect.z1 - width;
    box(b, GROUND_KERB_MATERIAL, { x0: rect.x0, z0, x1: rect.x1, z1: z0 + width }, 0, top);
    return;
  }
  const x0 = edge === 'west' ? rect.x0 : rect.x1 - width;
  for (const [z0, z1] of zIntervals(rect.z0, rect.z1, crossings)) {
    if (z1 - z0 <= 0.01) continue;
    box(b, GROUND_KERB_MATERIAL, { x0, z0, x1: x0 + width, z1 }, 0, top);
  }
}

function addKerbs(b: MeshBuilder, plan: PlacePlan): void {
  const crossings: Rect[] = plan.ground.crossings.map((crossing) => ({
    x0: crossing.x0,
    z0: crossing.z0,
    x1: crossing.x1,
    z1: crossing.z1,
  }));
  const composed = isInnerDistrictPlan(plan);
  for (const patch of plan.ground.patches) {
    const rect: Rect = patch;
    if (patch.kind === 'street' || (patch.kind === 'lane' && !composed) || patch.kind === 'courtyard') {
      for (const edge of ['north', 'south', 'west', 'east'] as const) kerbEdge(b, rect, edge, PLATE, crossings);
    } else if (patch.kind === 'lane') {
      // The composed plan keeps lane long kerbs only; lane mouths stay flush
      // with the footway or carriageway they open onto.
      for (const edge of longEdges(rect)) kerbEdge(b, rect, edge, PLATE, crossings);
    } else if (patch.kind === 'promenade') {
      kerbEdge(b, rect, 'east', PLATE + 0.04, crossings);
      kerbEdge(b, rect, 'west', PLATE + 0.04, crossings);
    } else if (patch.kind === 'towpath') {
      kerbEdge(b, rect, 'west', PLATE + 0.04, crossings);
    } else if (PASSAGE_KERB_IDS.has(patch.id)) {
      for (const edge of longEdges(rect)) kerbEdge(b, rect, edge, PLATE, crossings);
    }
  }
}

const DRAINS: readonly { x0: number; z0: number; x1: number; z1: number }[] = [
  { x0: 5.44, z0: -13.4, x1: 5.56, z1: 6.8 }, // side lane
  { x0: -34, z0: -14.76, x1: 15.65, z1: -14.64 }, // north lane
  { x0: -14.46, z0: -6, x1: -14.34, z1: 0 }, // mews passage
  { x0: 16.44, z0: -33, x1: 16.56, z1: 14 }, // promenade
  { x0: 23.5, z0: -33, x1: 23.62, z1: 14 }, // towpath, clear of the bowed bank
];

/**
 * Drain lines follow the paving they serve. The side-lane run ends where the
 * lane itself ends, so the composed plan's alley mouth at z 0 never draws a
 * metal line across the primary carriageway. The baseline lane still reaches
 * 6.8, so its drain keeps its checkpoint length byte-for-byte.
 */
function addDrains(b: MeshBuilder, plan: PlacePlan): void {
  const sideLane = plan.ground.patches.find((patch) => patch.id === 'side-lane');
  for (const [index, drain] of DRAINS.entries()) {
    const z1 = index === 0 && sideLane !== undefined ? Math.min(drain.z1, sideLane.z1) : drain.z1;
    b.box(
      GROUND_DRAIN_MATERIAL,
      [(drain.x0 + drain.x1) / 2, PLATE + 0.012, (drain.z0 + z1) / 2],
      [drain.x1 - drain.x0, 0.02, z1 - drain.z0],
    );
  }
}

function addPublicSpaces(b: MeshBuilder, plan: PlacePlan): void {
  for (const space of plan.publicSpaces) {
    const rect: Rect = space;
    box(b, 'paving', rect, 0, PUBLIC_SPACE_TOP);
  }
}

/**
 * The low stone edge ring around a court room. It sits on the court paving, so
 * it belongs with the kerb group rather than with the paving slabs.
 */
function addCourtEdges(b: MeshBuilder, plan: PlacePlan): void {
  const edge = 0.14;
  const edgeTop = PUBLIC_SPACE_TOP + 0.014;
  for (const space of plan.publicSpaces) {
    if (space.kind !== 'court') continue;
    const rect: Rect = space;
    box(
      b,
      GROUND_KERB_MATERIAL,
      { x0: rect.x0, z0: rect.z0, x1: rect.x1, z1: rect.z0 + edge },
      PUBLIC_SPACE_TOP,
      edgeTop,
    );
    box(
      b,
      GROUND_KERB_MATERIAL,
      { x0: rect.x0, z0: rect.z1 - edge, x1: rect.x1, z1: rect.z1 },
      PUBLIC_SPACE_TOP,
      edgeTop,
    );
    box(
      b,
      GROUND_KERB_MATERIAL,
      { x0: rect.x0, z0: rect.z0, x1: rect.x0 + edge, z1: rect.z1 },
      PUBLIC_SPACE_TOP,
      edgeTop,
    );
    box(
      b,
      GROUND_KERB_MATERIAL,
      { x0: rect.x1 - edge, z0: rect.z0, x1: rect.x1, z1: rect.z1 },
      PUBLIC_SPACE_TOP,
      edgeTop,
    );
  }
}

/**
 * The café's reserved 2.8 m strip is a future building footprint, so it gets a
 * designed terrace read from paving only: two flush border bands on the open
 * north (z = site.z0) and east (x = site.x1) edges, plus a matching inset
 * course. Everything is 0.02 m proud, in the same `paving` material group, and
 * inside the site rect; a grown café bay simply covers it. No prop or solid
 * edge is created, so the growth envelope and entrance path are untouched.
 */
function addCafeTerraceBorder(b: MeshBuilder, plan: PlacePlan): void {
  const patch = plan.ground.patches.find((entry) => entry.id === 'cafe-terrace');
  const site = plan.sites.find((entry) => entry.key === 'production:cafe');
  if (!patch || !site) return;
  const top = PLATE + 0.02;
  const thick = top - PLATE;
  const width = 0.16;
  const inset = 0.45;
  const north = (z: number): void => {
    b.box(
      'paving',
      [(patch.x0 + site.x1) / 2, (PLATE + top) / 2, z + width / 2],
      [site.x1 - patch.x0, thick, width],
    );
  };
  const east = (x: number): void => {
    b.box('paving', [x - width / 2, (PLATE + top) / 2, (site.z0 + site.z1) / 2], [width, thick, site.z1 - site.z0]);
  };
  north(site.z0);
  east(site.x1);
  north(site.z0 + inset);
  east(site.x1 - inset);
}

/**
 * All kerb geometry as its own mesh group: street/lane/court edges cut at
 * crossings, the promenade and towpath quay edges, the café passage edges, and
 * the court room edge rings. `buildProductionGround` never emits kerbs, so an
 * edge carries one strip and the integration binds it once.
 */
export function buildProductionKerbs(plan: PlacePlan): BuiltMesh[] {
  const builder = new MeshBuilder();
  addKerbs(builder, plan);
  addCourtEdges(builder, plan);
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/**
 * Build all paving and drains in world space, grouped by C2 material. Kerbs are
 * a separate group (`buildProductionKerbs`); the integration owns the base
 * plate; this function never emits one.
 */
export function buildProductionGround(plan: PlacePlan): BuiltMesh[] {
  const builder = new MeshBuilder();
  const covered = new Set<string>();

  for (const patch of plan.ground.patches) {
    // A crossing is a bridge deck, not a paving slab: the canal integration
    // renders it with an opening so the water stays continuous underneath.
    // Mark it covered so the duplicate `plan.streets` entry is not re-emitted.
    covered.add(footprintKey(patch));
    if (patch.kind === 'crossing') continue;
    const top = patchTop(patch.kind);
    box(builder, GROUND_MATERIAL[patch.kind], patch, 0, top);
  }

  // Public rooms are paved even when they sit over a street patch. The service
  // court stays a stone `ground.patch`; the court edge ring is a kerb.
  addPublicSpaces(builder, plan);
  addCafeTerraceBorder(builder, plan);

  // Streets declared separately from ground patches, deduped by footprint.
  for (const street of plan.streets) {
    if (covered.has(footprintKey(street))) continue;
    const kind = streetKind(street.kind);
    const top = patchTop(kind);
    box(builder, streetMaterial(street.kind), street, 0, top);
    covered.add(footprintKey(street));
  }

  addDrains(builder, plan);

  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}
