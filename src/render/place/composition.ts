/**
 * The opening composition: camera anchors, ground plan, canal and railway
 * plans, and the prop/vegetation seed sets.
 *
 * World coordinates for area [0,0] (opening) equal area-local coordinates.
 * +x east, +y up, +z south. Pure data: no PlayCanvas, no DOM, no randomness
 * beyond the fixed tables, so two calls are deep-equal.
 */
import type {
  PlaceAnchorId,
  PlaceCameraAnchor,
  PlaceCanalPlan,
  PlaceComposition,
  PlaceFeatureSeed,
  PlacePavingPatch,
  PlaceGroundPlan,
  PlaceRailwayPlan,
} from './contract';
import { buildProps, buildVegetation } from './seeds';

/** Fixture sites the integration lead places the café and apartment on. */
export const PLACE_FIXTURE_SITES = { cafe: '0:0:0:1', apartment: '0:0:3:1' } as const;

/**
 * Verified anchor table. The overview ranges and projection invariants are
 * asserted in `composition.test.ts` against the real rig formulas.
 */
const ANCHOR_TABLE: Record<PlaceAnchorId, PlaceCameraAnchor> = {
  overview: { target: [8, 5, 12], yaw: 28, pitch: 30, distance: 63 },
  street: { target: [8, 2.2, 17], yaw: 6, pitch: 18, distance: 32 },
  plaza: { target: [6, 1.4, 19], yaw: 6, pitch: 10.5, distance: 16 },
  canal: { target: [19.6, 0.5, 16.5], yaw: 2, pitch: 11, distance: 15 },
  cafe: { target: [2, 2.2, 8.4], yaw: 2, pitch: 13, distance: 15 },
  apartment: { target: [13, 3.2, 8.4], yaw: 350, pitch: 15, distance: 16 },
  landmark: { target: [8.6, 7.0, 11], yaw: 2, pitch: 12, distance: 20 },
};

/** The paved bands of the opening and the extension seam. */
const PATCH_TABLE: readonly PlacePavingPatch[] = [
  { id: 'north-street', kind: 'street', x0: -16, z0: -7, x1: 32, z1: 0 },
  { id: 'south-street', kind: 'street', x0: -16, z0: 25, x1: 32, z1: 32 },
  { id: 'primary-lane', kind: 'lane', x0: -16, z0: 8, x1: 32, z1: 17 },
  // Distinct lifts keep overlapping surfaces out of the same plane (no z-fighting).
  { id: 'north-sidewalk', kind: 'sidewalk', x0: -16, z0: -1.2, x1: 32, z1: 0, lift: 0.04 },
  { id: 'lane-north-sidewalk', kind: 'sidewalk', x0: -16, z0: 8, x1: 32, z1: 9.2, lift: 0.04 },
  { id: 'lane-south-sidewalk', kind: 'sidewalk', x0: -16, z0: 15.8, x1: 32, z1: 17, lift: 0.04 },
  { id: 'south-sidewalk', kind: 'sidewalk', x0: -16, z0: 25, x1: 32, z1: 26.2, lift: 0.04 },
  // The four public rooms. They tile the block around the lane.
  { id: 'pocket-park', kind: 'courtyard', x0: 0, z0: 0, x1: 8, z1: 8, lift: 0.04 },
  { id: 'market-terrace', kind: 'courtyard', x0: 8, z0: 0, x1: 16, z1: 8, lift: 0.04 },
  { id: 'fountain-plaza', kind: 'plaza', x0: 0, z0: 17, x1: 8, z1: 25, lift: 0.04 },
  { id: 'canal-court', kind: 'plaza', x0: 8, z0: 17, x1: 16, z1: 25, lift: 0.04 },
  // The designed canal edge: west promenade and east towpath ledge.
  { id: 'canal-promenade', kind: 'promenade', x0: 15.65, z0: -20, x1: 17.65, z1: 45, lift: 0.03 },
  { id: 'canal-towpath', kind: 'towpath', x0: 22.05, z0: -20, x1: 23, z1: 45, lift: 0.03 },
  // Crossing patches carry the streets over the canal.
  { id: 'north-crossing', kind: 'crossing', x0: 16, z0: -7, x1: 23, z1: 0, lift: 0.02 },
  { id: 'lane-crossing', kind: 'crossing', x0: 16, z0: 8, x1: 23, z1: 17, lift: 0.02 },
  { id: 'south-crossing', kind: 'crossing', x0: 16, z0: 25, x1: 23, z1: 32, lift: 0.02 },
];

/** Room features, each inside an empty site footprint of its own room. */
const FEATURE_TABLE: readonly PlaceFeatureSeed[] = [
  { id: 'plaza-fountain', kind: 'fountain', x: 6, z: 19.45, radius: 1.35, yaw: 0 },
  { id: 'market-stage', kind: 'stage', x: 9.6, z: 2.35, radius: 1.4, yaw: 0 },
  { id: 'market-stall-west', kind: 'market-stall', x: 10.4, z: 5.55, radius: 0.9, yaw: 0 },
  { id: 'market-stall-east', kind: 'market-stall', x: 14.0, z: 2.35, radius: 0.9, yaw: 15 },
  { id: 'pocket-well', kind: 'well', x: 6, z: 2.35, radius: 0.8, yaw: 0 },
  { id: 'canal-monument', kind: 'monument', x: 10.2, z: 19.45, radius: 0.9, yaw: 0 },
  { id: 'canal-kiosk', kind: 'kiosk', x: 13.6, z: 22.4, radius: 1.0, yaw: 345 },
];

/** Water level and bank geometry of the canal. */
const CANAL_POINTS = [
  { x: 20.02, z: -30 },
  { x: 20.2, z: -17.5 },
  { x: 20.08, z: -5 },
  { x: 20.46, z: 7.5 },
  { x: 20.46, z: 20 },
  { x: 20.22, z: 32.5 },
  { x: 20.02, z: 45 },
];
const CANAL_WIDTHS = [3.62, 3.4, 3.2, 3.25, 3.2, 3.45];

/** The railway sits in the north street, behind the north frontage. */
const RAILWAY_POINTS = [
  { x: -40, z: -6.3 },
  { x: -26.5, z: -6.32 },
  { x: -13, z: -6.28 },
  { x: 0.5, z: -6.31 },
  { x: 14, z: -6.29 },
  { x: 27.5, z: -6.32 },
  { x: 40, z: -6.28 },
];

function anchors(): Record<PlaceAnchorId, PlaceCameraAnchor> {
  const out = {} as Record<PlaceAnchorId, PlaceCameraAnchor>;
  for (const id of Object.keys(ANCHOR_TABLE) as PlaceAnchorId[]) {
    const anchor = ANCHOR_TABLE[id];
    out[id] = {
      target: [anchor.target[0], anchor.target[1], anchor.target[2]],
      yaw: anchor.yaw,
      pitch: anchor.pitch,
      distance: anchor.distance,
    };
  }
  return out;
}

function groundPlan(): PlaceGroundPlan {
  return {
    patches: PATCH_TABLE.map((patch) => ({ ...patch })),
    features: FEATURE_TABLE.map((feature) => ({ ...feature })),
    crossings: [
      { id: 'north-bridge', kind: 'bridge', x0: 16, z0: -7, x1: 23, z1: 0, deckY: 0.55 },
      { id: 'lane-bridge', kind: 'bridge', x0: 16, z0: 8, x1: 23, z1: 17, deckY: 0.55 },
      { id: 'south-bridge', kind: 'bridge', x0: 16, z0: 25, x1: 23, z1: 32, deckY: 0.55 },
      { id: 'rail-viaduct', kind: 'viaduct', x0: 16, z0: -7.3, x1: 23, z1: -5.2, deckY: 3.7 },
    ],
  };
}

/**
 * Canal plan. The 7.7-wide band (x 15.65..23.35) cannot hold a 1.9 promenade,
 * two 0.9 banks, 3.2..4.6 water and a 0.35 setback at once, so the water stays
 * 3.2..3.62 wide, hugs the east ledge, and the derived west promenade is
 * 1.66..2.30. The centreline meanders 20.02..20.46 (kink 0.44).
 */
function canalPlan(): PlaceCanalPlan {
  return {
    points: CANAL_POINTS.map((point) => ({ ...point })),
    widths: [...CANAL_WIDTHS],
    waterY: -0.35,
    bankWidth: 0.9,
    promenadeWidth: 2.2,
    bridges: [
      { id: 'canal-north-bridge', at: 0.3533, width: 7, kind: 'timber', deckY: 0.55 },
      { id: 'canal-lane-bridge', at: 0.5667, width: 9, kind: 'stone-arch', deckY: 0.55 },
      { id: 'canal-south-bridge', at: 0.78, width: 7, kind: 'iron', deckY: 0.55 },
    ],
    steppedBanks: [1, 4],
    moorings: [2, 5],
  };
}

function railwayPlan(): PlaceRailwayPlan {
  return {
    points: RAILWAY_POINTS.map((point) => ({ ...point })),
    width: 2.3,
    deckY: 3.7,
    pierEvery: 7,
    wallHeight: 0.85,
    trainAt: 0.72,
  };
}

/** The composed opening. Deterministic: every call returns the same data. */
export function buildPlaceComposition(): PlaceComposition {
  const canal = canalPlan();
  return {
    anchors: anchors(),
    ground: groundPlan(),
    canal,
    railway: railwayPlan(),
    props: buildProps(canal),
    vegetation: buildVegetation(canal),
  };
}
