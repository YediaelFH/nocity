/**
 * Deterministic prop and vegetation seeds for the opening composition.
 *
 * The tables are hand-placed so the public realm reads as a lived-in place
 * (lamps, benches, café spill-out, stalls, bikes, cats, blossoms). Every seed is
 * filtered against the real exclusions before it is kept: canal water, the
 * buildable footprints of areas [0,0] and [1,0], and the bridge decks (only a
 * lamp-post, bollard or planter may stand on a deck).
 */
import { areaOffset, sitesForArea } from '../reservedSites';
import type { Rect } from '../reservedSites';
import type { PlaceCanalPlan, PlacePoint, PlacePropKind, PlacePropSeed, PlaceVegetationSeed } from './contract';
import { canalWaterQuads } from './ground';

/** Props that may stand on a crossing deck. */
const DECK_SAFE: ReadonlySet<PlacePropKind> = new Set<PlacePropKind>(['lamp-post', 'bollard', 'planter']);

/** The two areas whose site footprints the place may not fill. */
const AREAS = [
  [0, 0],
  [1, 0],
] as const;

/** Buildable footprints of the two areas, in world coordinates. */
export function placeFootprints(): Rect[] {
  const out: Rect[] = [];
  for (const area of AREAS) {
    const offset = areaOffset(area);
    for (const site of sitesForArea(area)) {
      const f = site.envelope.footprint;
      out.push({ x0: f.x0 + offset.x, z0: f.z0 + offset.z, x1: f.x1 + offset.x, z1: f.z1 + offset.z });
    }
  }
  return out;
}

/** Frontage strips of the two areas, in world coordinates. */
export function placeFrontages(): Rect[] {
  const out: Rect[] = [];
  for (const area of AREAS) {
    const offset = areaOffset(area);
    for (const site of sitesForArea(area)) {
      const f = site.envelope.frontage;
      out.push({ x0: f.x0 + offset.x, z0: f.z0 + offset.z, x1: f.x1 + offset.x, z1: f.z1 + offset.z });
    }
  }
  return out;
}

/** Street, sidewalk and crossing bands of the composition (bridge decks). */
export function placeDecks(): Rect[] {
  return [
    { x0: 16, z0: -7, x1: 23, z1: 0 },
    { x0: 16, z0: 8, x1: 23, z1: 17 },
    { x0: 16, z0: 25, x1: 23, z1: 32 },
  ];
}

function inside(rect: Rect, x: number, z: number): boolean {
  return x >= rect.x0 && x <= rect.x1 && z >= rect.z0 && z <= rect.z1;
}

/** Ray-cast point-in-quad, so water exclusion does not depend on the builder. */
export function insideQuad(quad: readonly PlacePoint[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = quad.length - 1; i < quad.length; j = i++) {
    const a = quad[i];
    const b = quad[j];
    if (a === undefined || b === undefined) continue;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function insideCanalWater(canal: PlaceCanalPlan, x: number, z: number): boolean {
  return canalWaterQuads(canal).some((quad) => insideQuad(quad, x, z));
}

interface Spot {
  kind: PlacePropKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  to?: PlacePoint;
}

/** Compact tables: kind, x, z, yaw (degrees, multiple of 15), scale. */
const PROP_SPOTS: readonly Spot[] = (() => {
  const spots: Spot[] = [];
  const lamp = (x: number, z: number): void => {
    spots.push({ kind: 'lamp-post', x, z, yaw: 0, scale: 1 });
  };
  const bench = (x: number, z: number, yaw: number): void => {
    spots.push({ kind: 'bench', x, z, yaw, scale: 1 });
  };
  const planter = (x: number, z: number): void => {
    spots.push({ kind: 'planter', x, z, yaw: 0, scale: 1 });
  };

  // Lamp rows: both lane sidewalks, both streets, the promenade and the ledge.
  for (const x of [-6, -2, 2, 6, 10, 14]) lamp(x, 8.6);
  for (const x of [-4, 0, 4, 8, 12, 16]) lamp(x, 16.2);
  for (const x of [-6, -1, 4, 9, 14]) lamp(x, -0.6);
  for (const x of [-2, 3, 8, 13, 18]) lamp(x, 25.7);
  for (const z of [-6, 2, 10, 18, 26, 34]) lamp(16.5, z);
  for (const z of [-2, 6, 14, 22, 30, 38]) lamp(22.6, z);

  // Benches along the sidewalks, the streets and the promenade.
  for (const x of [5.2, 9.4]) bench(x, 9.0, 0);
  for (const x of [2.0, 7.0, 11.5]) bench(x, 16.4, 180);
  for (const x of [3.0, 8.0, 13.0]) bench(x, -0.9, 0);
  for (const x of [5.0, 15.5]) bench(x, 26.0, 180);
  for (const z of [5, 22, 34, 40]) bench(16.6, z, 270);
  // Frontage benches, so the reserved rows read as planted edges.
  for (const x of [1.5, 6.5, 10.5]) bench(x, 0.55, 0);
  for (const x of [2.0, 6.0, 10.0, 14.0]) bench(x, 24.5, 180);
  for (const x of [1.0, 4.2, 7.6]) bench(x, 17.65, 0);

  // Café spill-out in front of the café fixture site (0:0:0:1).
  for (const [x, z] of [
    [0.9, 7.5],
    [2.0, 7.35],
    [3.1, 7.55],
  ] as const) {
    spots.push({ kind: 'cafe-table', x, z, yaw: 0, scale: 0.95 });
  }
  for (const [x, z] of [
    [0.6, 7.2],
    [1.25, 7.7],
    [1.7, 7.2],
    [2.35, 7.6],
    [2.85, 7.2],
    [3.4, 7.7],
  ] as const) {
    spots.push({ kind: 'cafe-chair', x, z, yaw: 0, scale: 0.95 });
  }
  spots.push({ kind: 'umbrella', x: 1.5, z: 7.45, yaw: 0, scale: 1 });
  spots.push({ kind: 'umbrella', x: 3.0, z: 7.45, yaw: 15, scale: 1 });
  spots.push({ kind: 'signboard', x: 0.55, z: 8.6, yaw: 30, scale: 0.95 });

  // Market stalls in the lane's south half, clear of the ambient lane row.
  for (const x of [2.5, 6.5, 10.5, 14.5]) {
    spots.push({ kind: 'stall', x, z: 14.2, yaw: 0, scale: 1 });
  }

  // Bollards: bridge approaches and the east bank ledge.
  for (const z of [-4, 2, 10, 18, 26, 34]) {
    spots.push({ kind: 'bollard', x: 22.5, z, yaw: 0, scale: 1 });
  }
  for (const z of [7.4, 17.6, 24.4, 32.6]) {
    spots.push({ kind: 'bollard', x: 16.15, z, yaw: 0, scale: 1 });
  }

  // Bicycles, carts, cats and signs.
  spots.push({ kind: 'bicycle', x: 16.3, z: 5.5, yaw: 75, scale: 1 });
  spots.push({ kind: 'bicycle', x: 16.3, z: 19.0, yaw: 105, scale: 1 });
  spots.push({ kind: 'bicycle', x: 4.5, z: 16.5, yaw: 90, scale: 1 });
  spots.push({ kind: 'bicycle', x: 11.0, z: 9.0, yaw: 270, scale: 1 });
  spots.push({ kind: 'flower-cart', x: 6.5, z: -0.9, yaw: 0, scale: 1 });
  spots.push({ kind: 'flower-cart', x: 8.5, z: 26.1, yaw: 180, scale: 1 });
  spots.push({ kind: 'flower-cart', x: 16.5, z: 21.5, yaw: 270, scale: 1 });
  spots.push({ kind: 'cat', x: 14.5, z: 16.5, yaw: 15, scale: 0.8 });
  spots.push({ kind: 'cat', x: 16.7, z: 19.5, yaw: 105, scale: 0.8 });
  spots.push({ kind: 'cat', x: 3.5, z: 26.6, yaw: 330, scale: 0.8 });
  spots.push({ kind: 'cat', x: 9.0, z: 7.5, yaw: 240, scale: 0.8 });
  spots.push({ kind: 'signboard', x: 11.5, z: -0.8, yaw: 15, scale: 1 });
  spots.push({ kind: 'signboard', x: 5.5, z: 9.0, yaw: 345, scale: 1 });
  spots.push({ kind: 'signboard', x: 12.0, z: 16.4, yaw: 180, scale: 1 });

  // Strings and laundry: both endpoints stay on public ground.
  spots.push({ kind: 'lamp-string', x: 0.5, z: 9.0, yaw: 90, scale: 1, to: { x: 8.5, z: 9.0 } });
  spots.push({ kind: 'lamp-string', x: 9.5, z: 9.0, yaw: 90, scale: 1, to: { x: 15.5, z: 9.0 } });
  spots.push({ kind: 'laundry-line', x: 4.5, z: 7.6, yaw: 90, scale: 1, to: { x: 7.6, z: 7.6 } });
  spots.push({ kind: 'laundry-line', x: 9.0, z: 7.6, yaw: 90, scale: 1, to: { x: 11.5, z: 7.6 } });

  // Planters on every frontage strip.
  for (const x of [3.4, 7.6, 11.4, 15.5]) planter(x, 0.5);
  for (const x of [0.6, 7.5, 11.0, 15.4]) planter(x, 17.6);
  for (const x of [1.5, 5.5, 9.5, 13.5]) planter(x, 24.6);
  // The promenade keeps its own planters, and two seeds carry the seam east.
  planter(16.6, 6.5);
  planter(17.0, 20.5);
  spots.push({ kind: 'lamp-post', x: 23.5, z: 0.6, yaw: 0, scale: 1 });
  spots.push({ kind: 'bench', x: 24.2, z: 7.4, yaw: 0, scale: 1 });

  return spots;
})();

/** Vegetation: canopy trees frame the overview, blossom accents plaza and canal. */
const VEGETATION_SPOTS: readonly {
  kind: PlaceVegetationSeed['kind'];
  x: number;
  z: number;
  yaw: number;
  scale: number;
}[] = [
  // Large canopy trees at the frame edges (south street and canal promenade).
  { kind: 'tree', x: 1.5, z: 27.0, yaw: 0, scale: 1.6 },
  { kind: 'tree', x: 7.5, z: 28.5, yaw: 45, scale: 1.5 },
  { kind: 'tree', x: 13.5, z: 27.5, yaw: 15, scale: 1.7 },
  { kind: 'tree', x: 5.0, z: 30.5, yaw: 60, scale: 1.45 },
  { kind: 'tree', x: 11.0, z: 30.0, yaw: 30, scale: 1.55 },
  { kind: 'tree', x: 16.4, z: 23.0, yaw: 90, scale: 1.5 },
  { kind: 'tree', x: 16.4, z: 37.0, yaw: 270, scale: 1.6 },
  // Blossom around the fountain plaza and the canal.
  { kind: 'blossom', x: 1.2, z: 17.6, yaw: 0, scale: 1.2 },
  { kind: 'blossom', x: 6.8, z: 17.6, yaw: 30, scale: 1.15 },
  { kind: 'blossom', x: 15.2, z: 17.6, yaw: 345, scale: 1.25 },
  { kind: 'blossom', x: 16.5, z: 3.0, yaw: 90, scale: 1.2 },
  { kind: 'blossom', x: 16.5, z: 42.0, yaw: 270, scale: 1.3 },
  { kind: 'blossom', x: 10.5, z: 24.4, yaw: 180, scale: 1.1 },
  { kind: 'blossom', x: 5.5, z: 0.45, yaw: 0, scale: 1.15 },
  // Shrubs in the room corners and frontage edges.
  { kind: 'shrub', x: 0.6, z: 0.45, yaw: 0, scale: 1 },
  { kind: 'shrub', x: 15.5, z: 7.5, yaw: 90, scale: 0.9 },
  { kind: 'shrub', x: 9.0, z: 17.6, yaw: 0, scale: 1 },
  { kind: 'shrub', x: 13.0, z: 17.6, yaw: 30, scale: 0.95 },
  { kind: 'shrub', x: 3.0, z: 24.6, yaw: 180, scale: 1.05 },
  { kind: 'shrub', x: 7.0, z: 24.6, yaw: 210, scale: 0.95 },
  { kind: 'shrub', x: 16.9, z: 5.5, yaw: 270, scale: 1 },
  { kind: 'shrub', x: 22.3, z: 19.5, yaw: 270, scale: 0.9 },
  // Vines, only against the building edges inside frontage strips.
  { kind: 'vine', x: 0.6, z: 6.95, yaw: 0, scale: 1.1 },
  { kind: 'vine', x: 4.5, z: 6.95, yaw: 0, scale: 1.2 },
  { kind: 'vine', x: 8.4, z: 6.95, yaw: 0, scale: 1 },
  { kind: 'vine', x: 12.5, z: 6.95, yaw: 0, scale: 1.15 },
  { kind: 'vine', x: 2.0, z: 0.95, yaw: 180, scale: 1.1 },
  { kind: 'vine', x: 9.5, z: 0.95, yaw: 180, scale: 1.05 },
  // Flower beds edging the plaza, the terrace and the south row.
  { kind: 'flower-bed', x: 2.5, z: 17.5, yaw: 0, scale: 1 },
  { kind: 'flower-bed', x: 5.5, z: 17.5, yaw: 0, scale: 0.9 },
  { kind: 'flower-bed', x: 9.5, z: 17.5, yaw: 0, scale: 1 },
  { kind: 'flower-bed', x: 14.0, z: 17.5, yaw: 0, scale: 0.95 },
  { kind: 'flower-bed', x: 2.5, z: 24.6, yaw: 180, scale: 1 },
  { kind: 'flower-bed', x: 6.5, z: 24.6, yaw: 180, scale: 0.9 },
  { kind: 'flower-bed', x: 10.5, z: 24.6, yaw: 180, scale: 1.05 },
  { kind: 'flower-bed', x: 14.5, z: 24.6, yaw: 180, scale: 0.95 },
  { kind: 'flower-bed', x: 1.0, z: 0.4, yaw: 0, scale: 0.9 },
  { kind: 'flower-bed', x: 14.0, z: 0.4, yaw: 0, scale: 1 },
  { kind: 'flower-bed', x: 16.6, z: 39.5, yaw: 270, scale: 0.9 },
  { kind: 'flower-bed', x: 16.6, z: 33.0, yaw: 270, scale: 0.95 },
];

function allowed(x: number, z: number, kind: PlacePropKind | null, canal: PlaceCanalPlan): boolean {
  if (insideCanalWater(canal, x, z)) return false;
  if (placeFootprints().some((rect) => inside(rect, x, z))) return false;
  if (kind !== null && !DECK_SAFE.has(kind) && placeDecks().some((rect) => inside(rect, x, z))) {
    return false;
  }
  return true;
}

export function buildProps(canal: PlaceCanalPlan): PlacePropSeed[] {
  const out: PlacePropSeed[] = [];
  PROP_SPOTS.forEach((spot, index) => {
    if (!allowed(spot.x, spot.z, spot.kind, canal)) return;
    if (spot.to !== undefined && !allowed(spot.to.x, spot.to.z, spot.kind, canal)) return;
    const seed: PlacePropSeed = {
      id: `place-prop-${index.toString().padStart(3, '0')}`,
      kind: spot.kind,
      x: spot.x,
      z: spot.z,
      yaw: spot.yaw,
      scale: spot.scale,
    };
    if (spot.to !== undefined) seed.to = { x: spot.to.x, z: spot.to.z };
    out.push(seed);
  });
  return out;
}

export function buildVegetation(canal: PlaceCanalPlan): PlaceVegetationSeed[] {
  const out: PlaceVegetationSeed[] = [];
  VEGETATION_SPOTS.forEach((spot, index) => {
    if (!allowed(spot.x, spot.z, null, canal)) return;
    out.push({
      id: `place-veg-${index.toString().padStart(3, '0')}`,
      kind: spot.kind,
      x: spot.x,
      z: spot.z,
      yaw: spot.yaw,
      scale: spot.scale,
    });
  });
  return out;
}
