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
 * - kerbs -> `stone`; drainage lines -> `metal`
 * No wood/soil/cloth/plant/trim materials and no per-tile alternation, so a
 * patch never reads as a checkerboard.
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

export const GROUND_KERB_MATERIAL: MaterialKey = 'stone';
export const GROUND_DRAIN_MATERIAL: MaterialKey = 'metal';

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

function addDrains(b: MeshBuilder): void {
  for (const drain of DRAINS) {
    b.box(
      GROUND_DRAIN_MATERIAL,
      [(drain.x0 + drain.x1) / 2, PLATE + 0.012, (drain.z0 + drain.z1) / 2],
      [drain.x1 - drain.x0, 0.02, drain.z1 - drain.z0],
    );
  }
}

function addPublicSpaces(b: MeshBuilder, plan: PlacePlan): void {
  for (const space of plan.publicSpaces) {
    const rect: Rect = space;
    const top = PLATE + 0.006;
    box(b, 'paving', rect, 0, top);
    if (space.kind === 'court') {
      const edge = 0.14;
      const edgeTop = top + 0.014;
      box(b, GROUND_KERB_MATERIAL, { x0: rect.x0, z0: rect.z0, x1: rect.x1, z1: rect.z0 + edge }, top, edgeTop);
      box(b, GROUND_KERB_MATERIAL, { x0: rect.x0, z0: rect.z1 - edge, x1: rect.x1, z1: rect.z1 }, top, edgeTop);
      box(b, GROUND_KERB_MATERIAL, { x0: rect.x0, z0: rect.z0, x1: rect.x0 + edge, z1: rect.z1 }, top, edgeTop);
      box(b, GROUND_KERB_MATERIAL, { x0: rect.x1 - edge, z0: rect.z0, x1: rect.x1, z1: rect.z1 }, top, edgeTop);
    }
  }
}

/**
 * Build all paving, kerbs and drains in world space, grouped by C2 material.
 * The integration owns the base plate; this function never emits one.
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

  // Public rooms are paved even when they sit over a street patch. The mews
  // court gets a stone edge; the service court stays a stone `ground.patch`.
  addPublicSpaces(builder, plan);

  // Streets declared separately from ground patches, deduped by footprint.
  for (const street of plan.streets) {
    if (covered.has(footprintKey(street))) continue;
    const kind = streetKind(street.kind);
    const top = patchTop(kind);
    box(builder, streetMaterial(street.kind), street, 0, top);
    covered.add(footprintKey(street));
  }

  addKerbs(builder, plan);
  addDrains(builder);

  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}
