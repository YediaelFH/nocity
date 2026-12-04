/**
 * Fixed shared contract for the visual-reset "place" composition.
 *
 * Pure data shapes only: no PlayCanvas, no DOM, no other place modules at
 * runtime. `composition.ts` implements the builder and imports these types
 * type-only, so the re-export below introduces no runtime cycle.
 */

export interface PlacePoint {
  x: number;
  z: number;
}

export type PlaceAnchorId = 'overview' | 'street' | 'plaza' | 'canal' | 'cafe' | 'apartment' | 'landmark';

export interface PlaceCameraAnchor {
  /** Orbit rig target in world space. */
  target: [number, number, number];
  /** Degrees; 0 = camera south of target looking north. */
  yaw: number;
  pitch: number;
  distance: number;
}

export type PlacePavingKind =
  'street' | 'sidewalk' | 'lane' | 'plaza' | 'promenade' | 'courtyard' | 'towpath' | 'crossing';

export interface PlacePavingPatch {
  id: string;
  kind: PlacePavingKind;
  /** World-space axis-aligned footprint; later patches overprint earlier ones. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Raise above the plate for steps/terraces; 0 by default. */
  lift?: number;
}

export interface PlaceFeatureSeed {
  id: string;
  kind: 'fountain' | 'well' | 'kiosk' | 'stage' | 'monument' | 'market-stall';
  x: number;
  z: number;
  radius: number;
  yaw: number;
}

export interface PlaceCanalBridge {
  id: string;
  /** 0..1 along the canal centreline. */
  at: number;
  width: number;
  kind: 'stone-arch' | 'iron' | 'timber';
  deckY: number;
}

export interface PlaceCanalPlan {
  /** North-to-south centreline in world space, at least 6 points. */
  points: PlacePoint[];
  /** Water width for each segment between consecutive points. */
  widths: number[];
  waterY: number;
  /** Stone bank width from water edge to promenade edge. */
  bankWidth: number;
  promenadeWidth: number;
  bridges: PlaceCanalBridge[];
  /** Segment indexes with stepped/terraced banks instead of a wall. */
  steppedBanks: number[];
  /** Segment indexes with mooring rings/boats. */
  moorings: number[];
}

export interface PlaceRailwayPlan {
  points: PlacePoint[];
  width: number;
  /** Deck top above the plate. Must stay below the opening roofline. */
  deckY: number;
  pierEvery: number;
  /** Retaining wall at the street edge; 0 disables. */
  wallHeight: number;
  /** 0..1 along the path for the ambient train silhouette. */
  trainAt: number;
}

export type PlacePropKind =
  | 'tree'
  | 'blossom-tree'
  | 'shrub'
  | 'planter'
  | 'lamp-post'
  | 'lamp-string'
  | 'bench'
  | 'cafe-table'
  | 'cafe-chair'
  | 'umbrella'
  | 'stall'
  | 'signboard'
  | 'bollard'
  | 'bicycle'
  | 'flower-cart'
  | 'laundry-line'
  | 'cat';

export interface PlacePropSeed {
  id: string;
  kind: PlacePropKind;
  x: number;
  z: number;
  /** Degrees about +y, quantized to 15. */
  yaw: number;
  /** Uniform scale 0.7..1.7, human scale by default. */
  scale: number;
  /** Second endpoint for lamp strings and laundry lines. */
  to?: PlacePoint;
}

export interface PlaceVegetationSeed {
  id: string;
  kind: 'tree' | 'blossom' | 'shrub' | 'vine' | 'flower-bed';
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface PlaceGroundPlan {
  patches: PlacePavingPatch[];
  features: PlaceFeatureSeed[];
  /** Street/railway/canal crossings that need a deck. */
  crossings: {
    id: string;
    kind: 'bridge' | 'viaduct';
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    deckY: number;
  }[];
}

export interface PlaceComposition {
  anchors: Record<PlaceAnchorId, PlaceCameraAnchor>;
  ground: PlaceGroundPlan;
  canal: PlaceCanalPlan;
  railway: PlaceRailwayPlan;
  props: PlacePropSeed[];
  vegetation: PlaceVegetationSeed[];
}

/**
 * The one builder. Declared in `composition.ts` (type-only import of the
 * shapes above) and re-exported here so every workstream has a single import.
 */
export { buildPlaceComposition } from './composition';
