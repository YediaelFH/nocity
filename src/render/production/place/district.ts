/**
 * Deterministic urban composition plan for the C2-hybrid district.
 *
 * One café street extended into a compact district: a primary street, secondary
 * lanes, a mews, a service court, a canal edge, four public rooms, 12 reusable
 * building sites, second-row fabric that closes the frame, and west/east/north
 * continuation seams.
 *
 * Contract-shaped: every type comes from `../contract`, and
 * `buildPlacePlan()` returns the rendered baseline `PlacePlan`.
 * `buildIntegratedPlacePlan()` opts that baseline into the inner-district
 * composition (two continuous footways, market-side pocket room) and adds the
 * pinned flagged-preview tower, approach and north railway. The baseline is
 * never mutated, so the legacy comparison route keeps its checkpoint layout and
 * no named pose changes. The local `LotSource` /
 * `FabricSource` tables are source-only footprint helpers (metres); they are
 * not exported and are widened into `BuildingSpec` here, so there is no
 * competing place spec.
 *
 * Layout revision: the proven ground builders own the canal corridor at
 * x 15.65..23.35, so the canal sits there (water centre 19.9..20.6, width 3.2)
 * and the apartment moved to the west frontage (x -27.6..-21.4). The former
 * east-of-canal building site became the promenade/towpath, and the east
 * terrace was replaced by a fifth north-row terrace so the plan keeps 12 sites.
 * The centreline bows gently east and continues past the bounds so the east
 * edge reads as a through-channel, not a closed pond.
 */
import {
  ACCENT_TINTS,
  GAMEPLAY,
  PALETTE_TINTS,
  TOPDOWN,
  anchorFromPose,
} from '../contract';
import { BACKGROUND_SPECS, placeBackgroundRow } from '../buildings/background';
import { NEIGHBOUR_VARIANTS, placeNeighbourRow } from '../buildings/neighbours';
import type {
  AnchorMap,
  BuildingSpec,
  PlaceCanalPlan,
  PlaceGroundPlan,
  PlacePlan,
  PlacePropSeed,
  PlaceRailwayPlan,
  PlaceVegetationSeed,
  PublicSpaceSpec,
  SiteSpec,
  StreetKind,
  StreetSpec,
} from '../contract';

type PavingKind = PlaceGroundPlan['patches'][number]['kind'];
type FeatureSeed = PlaceGroundPlan['features'][number];

/** Clamp the canal corridor used by `src/render/place/ground.ts`. */
const CANAL = { corridorX0: 15.65, corridorX1: 23.35, centreX: 19.9, width: 3.2, bankWidth: 0.9, waterY: -1.15 } as const;

const BOUNDS = { x0: -46, z0: -34, x1: 44, z1: 15 } as const;

/** Source-only lot table; widened to centre/size `BuildingSpec` below. */
interface LotSource {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  eave: number;
  ridge: number;
  floors: number;
  style: BuildingSpec['style'];
  roof: BuildingSpec['roof'];
  setback: number;
  palette: BuildingSpec['palette'];
  accent: BuildingSpec['accent'];
  features: readonly BuildingSpec['features'][number][];
  site?: string;
  growth?: BuildingSpec['growth'];
  entrance?: { x: number; z: number };
}

/**
 * 12 reusable sites. Frontage row faces the café street; the north row faces
 * the back lane. Palette indices: 0 warm-cream, 1 terracotta, 2 sage,
 * 3 slate-blue, 4 warm-stone, 5 dusty-rose. Accent indices: 0 dusty-red,
 * 1 deep-green, 2 amber, 3 coral, 4 cream.
 */
/**
 * Hand-authored sites that Architecture B does not own: the west seam house,
 * the two identity buildings, the right neighbour, and the rear lane house.
 * The four-building west frontage row comes from `placeNeighbourRow` below.
 */
const HAND_LOTS: readonly LotSource[] = [
  {
    id: 'west-seam-house',
    x0: -45,
    x1: -37.4,
    z0: -5.6,
    z1: -0.2,
    eave: 6.8,
    ridge: 8.2,
    floors: 2,
    style: 'townhouse',
    roof: 'gable',
    setback: 0,
    palette: 4,
    accent: 1,
    features: ['storefront', 'shutters'],
  },
  {
    id: 'apartment-west',
    x0: -36.4,
    x1: -30.2,
    z0: -6,
    z1: -0.1,
    eave: 9.8,
    ridge: 11.4,
    floors: 4,
    style: 'apartment',
    roof: 'mansard',
    setback: 0,
    palette: 1,
    accent: 3,
    features: ['balcony', 'bay', 'flower-box', 'roof-terrace'],
    site: 'production:apartment',
    growth: { bays: 0, storeys: 0 },
  },
  {
    // Narrowed café: the built frontage is 4.2 m (x -3.5..0.7) and the rest of
    // the reserved site (x 0.7..3.5) is the 2.8 m terrace kept for one east
    // growth bay. The site rect, lane, facing, id and entrance anchor do not move.
    id: 'cafe',
    x0: -3.5,
    x1: 0.7,
    z0: -4.5,
    z1: 0,
    eave: 6.4,
    ridge: 7.8,
    floors: 2,
    style: 'cafe',
    roof: 'gable',
    setback: 0,
    palette: 0,
    accent: 0,
    features: ['storefront', 'awning', 'sign', 'balcony', 'flower-box'],
    site: 'production:cafe',
    // Explicit world anchor: narrowing the built frontage must not move the
    // reviewed café entrance (x -1.50), and growth must keep it there.
    entrance: { x: -1.5, z: -0.35 },
    growth: { bays: 0, storeys: 0 },
  },
  {
    id: 'right-neighbour',
    x0: 7,
    x1: 13.5,
    z0: -6,
    z1: -0.8,
    eave: 4.9,
    ridge: 6.2,
    floors: 2,
    style: 'shophouse',
    roof: 'gable',
    setback: 0.8,
    palette: 2,
    accent: 1,
    features: ['storefront', 'awning', 'sign'],
  },
  {
    id: 'lane-house-east',
    x0: 9.5,
    x1: 15.4,
    // Pulled 0.9 m north so its porch clears the right neighbour's rear.
    z0: -12.9,
    z1: -7.4,
    eave: 8,
    ridge: 9.4,
    floors: 3,
    style: 'townhouse',
    roof: 'gable',
    setback: 0.15,
    palette: 2,
    accent: 1,
    features: ['shutters', 'flower-box'],
  },
];

/**
 * Architecture B's ambient frontage row: tower, arcade, townhouse, inn.
 *
 * `NEIGHBOUR_VARIANTS` x values are cumulative in the full six-variant row, so
 * a four-variant subset must be re-packed to its own running widths before
 * placement. The row then runs -29..-3.5 and ends exactly at the café's west
 * edge, with the taller masses receding west.
 */
const ROW_ORDER = [NEIGHBOUR_VARIANTS[5]!, NEIGHBOUR_VARIANTS[4]!, NEIGHBOUR_VARIANTS[3]!, NEIGHBOUR_VARIANTS[2]!];
let rowCursor = 0;
const ROW_PACKED: BuildingSpec[] = ROW_ORDER.map((spec) => {
  const packed = { ...spec, x: rowCursor + spec.width / 2 };
  rowCursor += spec.width;
  return packed;
});
const NEIGHBOUR_ROW: readonly BuildingSpec[] = placeNeighbourRow(ROW_PACKED, { x: -29, z: 0, facing: 2 });

interface FabricSource {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  eave: number;
  ridge: number;
  palette: BuildingSpec['palette'];
}

/** Second-row masses. Muted, no storefront detail, gable/hip roofs. */
/** Architecture B's eight-mass, two-layer backdrop. */
const BACKDROP: readonly BuildingSpec[] = placeBackgroundRow(BACKGROUND_SPECS, { x: -33, z: -6.2, facing: 2 });

/**
 * Side closure that Architecture B's north backdrop does not cover: the west
 * seam beyond x -56 and the greater city across the canal. Kept hand-authored
 * because the B row is a north layer, not a west/east enclosure.
 */
const SIDE_FABRIC: readonly FabricSource[] = [
  { id: 'west-seam-fabric-a', x0: -64, x1: -56, z0: -26, z1: -6, eave: 10, ridge: 12, palette: 3 },
  { id: 'west-seam-fabric-b', x0: -64, x1: -56, z0: -4, z1: 4, eave: 8, ridge: 10, palette: 4 },
  { id: 'east-bank-fabric-a', x0: 24, x1: 34, z0: -20, z1: -16.6, eave: 9, ridge: 11, palette: 3 },
  { id: 'east-bank-fabric-b', x0: 24, x1: 34, z0: -12.8, z1: -4, eave: 8, ridge: 10, palette: 4 },
  { id: 'east-bank-fabric-c', x0: 24, x1: 34, z0: -2, z1: 2.4, eave: 7.5, ridge: 9.5, palette: 3 },
  { id: 'east-bank-fabric-d', x0: 24, x1: 34, z0: 7, z1: 14, eave: 8, ridge: 10, palette: 4 },
  { id: 'east-city-fabric', x0: 42, x1: 52, z0: -20, z1: 10, eave: 10, ridge: 12, palette: 3 },
];

function toBuilding(site: LotSource): BuildingSpec {
  return {
    id: site.id,
    x: (site.x0 + site.x1) / 2,
    z: (site.z0 + site.z1) / 2,
    width: site.x1 - site.x0,
    depth: site.z1 - site.z0,
    height: site.eave,
    ridge: site.ridge,
    floors: site.floors,
    facing: 2,
    style: site.style,
    roof: site.roof,
    palette: site.palette,
    accent: site.accent,
    features: [...site.features],
    setback: site.setback,
    ...(site.site ? { site: site.site } : {}),
    ...(site.growth ? { growth: { ...site.growth } } : {}),
    ...(site.entrance ? { entrance: { ...site.entrance } } : {}),
  };
}

function toFabric(mass: FabricSource): BuildingSpec {
  return {
    id: mass.id,
    x: (mass.x0 + mass.x1) / 2,
    z: (mass.z0 + mass.z1) / 2,
    width: mass.x1 - mass.x0,
    depth: mass.z1 - mass.z0,
    height: mass.eave,
    ridge: mass.ridge,
    floors: Math.max(2, Math.round((mass.eave - 1) / 2.8)),
    facing: 2,
    style: 'townhouse',
    roof: 'gable',
    palette: mass.palette,
    accent: 1,
    features: [],
    setback: 0,
  };
}

/**
 * Paving after the canal revision. The promenade reaches 18.2 so it always
 * meets the bowed west bank (bank outer 17.4..18.1); the towpath runs 22.4..24
 * and the bank overlaps its first 0.7 where the channel bows east. Neither
 * paving rectangle reaches the water; only a crossing may overprint it, and
 * crossings are rendered as real decks by the canal integration.
 */
const PATCHES: readonly PlaceGroundPlan['patches'][number][] = [
  { id: 'primary-street', kind: 'street', x0: -46, z0: 2.6, x1: 17.4, z1: 6.8, lift: 0 },
  { id: 'north-sidewalk', kind: 'sidewalk', x0: -46, z0: 0, x1: 17.4, z1: 2.6, lift: 0.14 },
  { id: 'south-plaza', kind: 'plaza', x0: -46, z0: 6.8, x1: 17.4, z1: 15, lift: 0.14 },
  { id: 'side-lane', kind: 'lane', x0: 4.2, z0: -13.4, x1: 6.8, z1: 6.8, lift: 0 },
  { id: 'service-court', kind: 'courtyard', x0: 4.2, z0: -7.5, x1: 9.5, z1: -4.5, lift: 0 },
  { id: 'north-lane', kind: 'lane', x0: -34, z0: -16, x1: 15.65, z1: -13.4, lift: 0 },
  { id: 'north-sidewalk-s', kind: 'sidewalk', x0: -34, z0: -13.4, x1: 15.65, z1: -12, lift: 0.14 },
  { id: 'north-sidewalk-n', kind: 'sidewalk', x0: -34, z0: -17.6, x1: 15.65, z1: -16, lift: 0.14 },
  { id: 'mews-passage', kind: 'lane', x0: -15.6, z0: -6, x1: -13.2, z1: 0, lift: 0.14 },
  { id: 'mews-court', kind: 'courtyard', x0: -21, z0: -10.6, x1: -9, z1: -6, lift: 0.14 },
  // The promenade and towpath follow the whole in-bounds channel and tuck
  // under the stone bank, so a bend never opens an apron gap at the water edge.
  { id: 'canal-promenade', kind: 'promenade', x0: 15.65, z0: -34, x1: 18.2, z1: 15, lift: 0.12 },
  { id: 'canal-terrace', kind: 'plaza', x0: 15.65, z0: 1, x1: 18.2, z1: 8, lift: 0.14 },
  { id: 'east-towpath', kind: 'towpath', x0: 22.4, z0: -34, x1: 24, z1: 15, lift: 0.12 },
  { id: 'canal-bridge', kind: 'crossing', x0: 17.4, z0: 2.6, x1: 22.4, z1: 6.8, lift: 0.02 },
  // Metadata for the north-lane crossing; the rendered deck is built by the
  // canal integration so the water passes under it.
  { id: 'north-lane-bridge', kind: 'crossing', x0: 17.4, z0: -16.5, x1: 22.4, z1: -12.9, lift: 0.02 },
  { id: 'west-cross-street', kind: 'street', x0: -56, z0: -12, x1: -54, z1: 8, lift: 0 },
  { id: 'west-seam-street', kind: 'street', x0: -54, z0: 2.6, x1: -46, z1: 6.8, lift: 0 },
  { id: 'west-seam-sidewalk', kind: 'sidewalk', x0: -54, z0: 0, x1: -46, z1: 2.6, lift: 0.14 },
  { id: 'north-lane-west-seam', kind: 'lane', x0: -40, z0: -16, x1: -34, z1: -13.4, lift: 0 },
  { id: 'north-lane-east-seam', kind: 'lane', x0: 22.4, z0: -16, x1: 28, z1: -13.4, lift: 0 },
  { id: 'east-continuation', kind: 'street', x0: 22.4, z0: 2.6, x1: 42, z1: 6.8, lift: 0 },
];

const GROUND_FEATURES: readonly FeatureSeed[] = [
  { id: 'pocket-planter', kind: 'monument', x: 9.8, z: 3.8, radius: 1.5, yaw: 0 },
  { id: 'mews-well', kind: 'well', x: -15, z: -8.3, radius: 1, yaw: 0 },
  { id: 'terrace-kiosk', kind: 'kiosk', x: 16.5, z: 5.6, radius: 1, yaw: 0 },
];

const PUBLIC_SPACES: readonly PublicSpaceSpec[] = [
  {
    id: 'corner-pocket',
    kind: 'pocket',
    x0: 7,
    z0: 1.6,
    x1: 12.5,
    z1: 6.8,
    focus: { x: 9.8, z: 3.8, radius: 1.5 },
  },
  {
    id: 'mews-court',
    kind: 'court',
    x0: -21,
    z0: -10.6,
    x1: -9,
    z1: -6,
    focus: { x: -15, z: -8.3, radius: 1 },
  },
  {
    id: 'canal-terrace',
    kind: 'terrace',
    x0: 15.65,
    z0: 1,
    x1: 17.4,
    z1: 8,
    focus: { x: 16.5, z: 5.6, radius: 1 },
  },
  {
    // Programmes the former bare south apron: a garden room that gives the
    // street shot a used left side and the overview a near-ground focus.
    id: 'south-garden',
    kind: 'plaza',
    x0: -33,
    z0: 8.2,
    x1: -9,
    z1: 13.6,
    focus: { x: -17, z: 10.9, radius: 1.6 },
  },
];

/**
 * Inner-district paving for the flagged composition only. The carriageway is
 * flanked by two continuous footways, the near-side market room starts south of
 * the walk, and the side lane stops at the building line. Kept local so the
 * rendered `buildPlacePlan()` baseline stays byte-identical to its checkpoint.
 */
const INNER_PATCHES: readonly PlaceGroundPlan['patches'][number][] = [
  { id: 'primary-street', kind: 'street', x0: -46, z0: 2.6, x1: 17.4, z1: 6.8, lift: 0 },
  { id: 'north-sidewalk', kind: 'sidewalk', x0: -46, z0: 0, x1: 17.4, z1: 2.6, lift: 0.14 },
  // The carriageway is flanked by two continuous footways: the proven north
  // walk (café/inn side) and this south walk (market side). The near-side
  // market and pocket room start south of the walk, so the through-street is
  // never a widening of the plaza.
  { id: 'south-sidewalk', kind: 'sidewalk', x0: -46, z0: 6.8, x1: 17.4, z1: 8.8, lift: 0.14 },
  { id: 'south-plaza', kind: 'plaza', x0: -46, z0: 8.8, x1: 17.4, z1: 15, lift: 0.14 },
  // The side lane is an alley mouth onto the north footway; it ends at the
  // building line instead of cutting a transverse kerb across the street.
  { id: 'side-lane', kind: 'lane', x0: 4.2, z0: -13.4, x1: 6.8, z1: 0, lift: 0 },
  { id: 'service-court', kind: 'courtyard', x0: 4.2, z0: -7.5, x1: 9.5, z1: -4.5, lift: 0 },
  { id: 'north-lane', kind: 'lane', x0: -34, z0: -16, x1: 15.65, z1: -13.4, lift: 0 },
  { id: 'north-sidewalk-s', kind: 'sidewalk', x0: -34, z0: -13.4, x1: 15.65, z1: -12, lift: 0.14 },
  { id: 'north-sidewalk-n', kind: 'sidewalk', x0: -34, z0: -17.6, x1: 15.65, z1: -16, lift: 0.14 },
  { id: 'mews-passage', kind: 'lane', x0: -15.6, z0: -6, x1: -13.2, z1: 0, lift: 0.14 },
  { id: 'mews-court', kind: 'courtyard', x0: -21, z0: -10.6, x1: -9, z1: -6, lift: 0.14 },
  // The four unpaved frontage slots were holes in the street wall. They become
  // paved passages/courts with an edge, and the café's reserved 2.8 m bay plus
  // the 3.5..4.2 sliver becomes a terrace floor. All four reach the north
  // footway at z 0, so they read as openings off the primary street. Integrated
  // plan only: `buildPlacePlan()` keeps its checkpoint paving verbatim.
  { id: 'west-seam-passage', kind: 'lane', x0: -37.4, z0: -6, x1: -36.4, z1: 0, lift: 0 },
  { id: 'apartment-passage', kind: 'lane', x0: -30.2, z0: -6, x1: -29, z1: 0, lift: 0 },
  { id: 'cafe-terrace', kind: 'plaza', x0: 0.7, z0: -4.5, x1: 4.2, z1: 0, lift: 0.14 },
  { id: 'promenade-court', kind: 'lane', x0: 13.5, z0: -6, x1: 15.65, z1: 0, lift: 0 },
  { id: 'canal-promenade', kind: 'promenade', x0: 15.65, z0: -34, x1: 18.2, z1: 15, lift: 0.12 },
  { id: 'canal-terrace', kind: 'plaza', x0: 15.65, z0: 1, x1: 18.2, z1: 8, lift: 0.14 },
  { id: 'east-towpath', kind: 'towpath', x0: 22.4, z0: -34, x1: 24, z1: 15, lift: 0.12 },
  { id: 'canal-bridge', kind: 'crossing', x0: 17.4, z0: 2.6, x1: 22.4, z1: 6.8, lift: 0.02 },
  { id: 'north-lane-bridge', kind: 'crossing', x0: 17.4, z0: -16.5, x1: 22.4, z1: -12.9, lift: 0.02 },
  { id: 'west-cross-street', kind: 'street', x0: -56, z0: -12, x1: -54, z1: 8, lift: 0 },
  { id: 'west-seam-street', kind: 'street', x0: -54, z0: 2.6, x1: -46, z1: 6.8, lift: 0 },
  { id: 'west-seam-sidewalk', kind: 'sidewalk', x0: -54, z0: 0, x1: -46, z1: 2.6, lift: 0.14 },
  { id: 'north-lane-west-seam', kind: 'lane', x0: -40, z0: -16, x1: -34, z1: -13.4, lift: 0 },
  { id: 'north-lane-east-seam', kind: 'lane', x0: 22.4, z0: -16, x1: 28, z1: -13.4, lift: 0 },
  { id: 'east-continuation', kind: 'street', x0: 22.4, z0: 2.6, x1: 42, z1: 6.8, lift: 0 },
];

const INNER_GROUND_FEATURES: readonly FeatureSeed[] = [
  { id: 'pocket-fountain', kind: 'fountain', x: 11, z: 10.1, radius: 1.15, yaw: 0 },
  { id: 'mews-well', kind: 'well', x: -15, z: -8.3, radius: 1, yaw: 0 },
];

const INNER_PUBLIC_SPACES: readonly PublicSpaceSpec[] = [
  {
    // The inland pocket: a market-side room off the south walk, connected east
    // to the canal promenade at x 15.65. Its focus sits well south of the
    // carriageway so the primary route stays clear.
    id: 'corner-pocket',
    kind: 'pocket',
    x0: 6,
    z0: 8.8,
    x1: 15.65,
    z1: 13.4,
    focus: { x: 11, z: 10.1, radius: 1.15 },
  },
  {
    id: 'mews-court',
    kind: 'court',
    x0: -21,
    z0: -10.6,
    x1: -9,
    z1: -6,
    focus: { x: -15, z: -8.3, radius: 1 },
  },
  {
    id: 'canal-terrace',
    kind: 'terrace',
    x0: 15.65,
    z0: 1,
    x1: 17.4,
    z1: 8,
    focus: { x: 16.5, z: 5.6, radius: 1 },
  },
  {
    // West garden room: planting, picnic table and the market row's west end.
    id: 'south-garden',
    kind: 'plaza',
    x0: -33,
    z0: 8.8,
    x1: -9,
    z1: 13.6,
    focus: { x: -20, z: 11.2, radius: 1.6 },
  },
];

/**
 * Reserved note sites, in fixed assignment order. The two identity buildings
 * come first; the six after them promote existing frontage masses without
 * moving any geometry, so each rect is that mass's final plan footprint. The
 * café site is the exception: its rect spans the narrowed 4.2 m built mass plus
 * the reserved 2.8 m east terrace, so one growth bay stays inside the site. The
 * site→mass mapping and growth caps live in `./noteSites`; none of the promoted
 * masses carries `BuildingSpec.site`, so clearance and site-volume bookkeeping
 * stay on the two identity masses.
 */
const SITES: readonly SiteSpec[] = [
  { key: 'production:cafe', x0: -3.5, z0: -4.5, x1: 3.5, z1: 0, facing: 2, note: true },
  // Footprint repair: the old x -27.6..-21.4 rect did not cover the mass it
  // names (`apartment-west`, x -36.4..-30.2) and sat over `neighbour-tower`.
  // No building, camera anchor or site key moved.
  { key: 'production:apartment', x0: -36.4, z0: -6, x1: -30.2, z1: -0.1, facing: 2, note: true },
  { key: 'production:right-neighbour', x0: 7, z0: -6, x1: 13.5, z1: -0.8, facing: 2, note: true },
  { key: 'production:neighbour-inn', x0: -9.1, z0: -6.2, x1: -3.5, z1: 0, facing: 2, note: true },
  { key: 'production:neighbour-townhouse', x0: -15.2, z0: -5.6, x1: -9.1, z1: 0, facing: 2, note: true },
  { key: 'production:neighbour-arcade', x0: -21.9, z0: -7, x1: -15.2, z1: 0, facing: 2, note: true },
  { key: 'production:neighbour-tower', x0: -29, z0: -6.6, x1: -21.9, z1: 0, facing: 2, note: true },
  { key: 'production:west-seam-house', x0: -45, z0: -5.6, x1: -37.4, z1: -0.2, facing: 2, note: true },
];

const STREET_KIND: Record<PavingKind, StreetKind> = {
  street: 'street',
  sidewalk: 'sidewalk',
  plaza: 'plaza',
  lane: 'lane',
  courtyard: 'court',
  promenade: 'promenade',
  towpath: 'promenade',
  crossing: 'street',
};

/**
 * Canal centreline: it bows gently east through the middle (peak x 20.6) and
 * continues past the district bounds at both ends, so the review never sees a
 * closed basin. The bow stays inside the proven corridor: the water plus banks
 * never reach the promenade or towpath paving (checked by tests).
 */
interface CanalPoint {
  x: number;
  z: number;
}

const CANAL_POINTS: readonly CanalPoint[] = [
  { x: 19.9, z: -40 },
  { x: 20.1, z: -26 },
  { x: 20.5, z: -16 },
  { x: 20.6, z: -6 },
  { x: 20.2, z: 4 },
  { x: 19.9, z: 15 },
  { x: 19.9, z: 20 },
];

function canalLength(points: readonly CanalPoint[]): number {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

/**
 * Distance from the north end to the point on the (z-monotonic) centreline at
 * `z`. Bridge `at` is a fraction of the total centerline length, not a segment
 * index, so the plan derives it from the generated centreline.
 */
function canalDistanceAtZ(points: readonly CanalPoint[], z: number): number {
  let covered = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (z <= b.z + 1e-9) {
      const span = b.z - a.z;
      const t = span === 0 ? 0 : Math.min(1, Math.max(0, (z - a.z) / span));
      return covered + Math.hypot(b.x - a.x, b.z - a.z) * t;
    }
    covered += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return covered;
}

const CANAL_TOTAL = canalLength(CANAL_POINTS);
/** Primary street crossing centre z 4.7, north lane centre z -14.7. */
const bridgeAt = (z: number): number => canalDistanceAtZ(CANAL_POINTS, z) / CANAL_TOTAL;

const CANAL_PLAN: PlaceCanalPlan = {
  points: CANAL_POINTS.map((point) => ({ ...point })),
  widths: [3.2, 3.2, 3.2, 3.2, 3.2, 3.2],
  // Sunken channel: the water plane sits ~1.27 m below the paving so the stone
  // quay wall and the bridge arches read as real vertical relief.
  waterY: -1.15,
  bankWidth: 0.9,
  promenadeWidth: 1.75,
  bridges: [
    { id: 'primary-street-bridge', at: bridgeAt(4.7), width: 4.2, kind: 'stone-arch', deckY: 0.36 },
    // Second crossing where the north lane resumes on the east bank.
    { id: 'north-lane-bridge', at: bridgeAt(-14.7), width: 3.6, kind: 'stone-arch', deckY: 0.36 },
  ],
  steppedBanks: [],
  moorings: [],
};

const RAILWAY_PLAN: PlaceRailwayPlan = {
  // Intentionally empty for the first composition render: the proven flat
  // viaduct slab was rejected. A short, tall, pier-supported segment may land
  // later without changing the contract.
  points: [],
  width: 0,
  deckY: 0,
  pierEvery: 0,
  wallHeight: 0,
  trainAt: 0,
};

const GROUND: PlaceGroundPlan = {
  patches: [...PATCHES],
  features: [...GROUND_FEATURES],
  crossings: [
    { id: 'primary-street-bridge', kind: 'bridge', x0: 17.4, z0: 2.6, x1: 22.4, z1: 6.8, deckY: 0.36 },
    { id: 'north-lane-bridge', kind: 'bridge', x0: 17.4, z0: -16.5, x1: 22.4, z1: -12.9, deckY: 0.36 },
  ],
};

const PROPS: readonly PlacePropSeed[] = [
  { id: 'lamp-street-west', kind: 'lamp-post', x: -8.6, z: 2.2, yaw: 0, scale: 1 },
  { id: 'lamp-street-pocket', kind: 'lamp-post', x: 7.6, z: 2.0, yaw: 0, scale: 1 },
  { id: 'lamp-street-far-west', kind: 'lamp-post', x: -24.8, z: 2.2, yaw: 0, scale: 1 },
  { id: 'lamp-street-east', kind: 'lamp-post', x: 14.6, z: 2.2, yaw: 0, scale: 1 },
  { id: 'lamp-mews', kind: 'lamp-post', x: -12.9, z: -5.7, yaw: 0, scale: 0.85 },
  { id: 'lamp-promenade', kind: 'lamp-post', x: 15.95, z: -4.0, yaw: 0, scale: 1 },
  { id: 'lamp-terrace', kind: 'lamp-post', x: 16.5, z: 3.2, yaw: 0, scale: 0.9 },
  { id: 'lamp-towpath', kind: 'lamp-post', x: 22.9, z: -6.0, yaw: 0, scale: 1 },
  { id: 'lamp-court', kind: 'lamp-post', x: 7.8, z: -7.0, yaw: 0, scale: 0.85 },
  { id: 'bench-mews-a', kind: 'bench', x: -17.8, z: -7.0, yaw: 0, scale: 1 },
  { id: 'bench-mews-b', kind: 'bench', x: -10.6, z: -7.0, yaw: 0, scale: 1 },
  { id: 'bench-terrace-a', kind: 'bench', x: 16.2, z: 3.4, yaw: 90, scale: 1 },
  { id: 'bench-terrace-b', kind: 'bench', x: 16.2, z: 6.6, yaw: 90, scale: 1 },
  { id: 'bench-plaza', kind: 'bench', x: -14.0, z: 9.4, yaw: 180, scale: 1 },
  { id: 'bench-plaza-b', kind: 'bench', x: 5.0, z: 10.2, yaw: 180, scale: 1 },
  { id: 'bench-pocket', kind: 'bench', x: 10.8, z: 5.8, yaw: 180, scale: 0.9 },
  { id: 'bench-mews-c', kind: 'bench', x: -13.0, z: -6.8, yaw: 0, scale: 1 },
  { id: 'bench-towpath', kind: 'bench', x: 22.9, z: 1.5, yaw: 270, scale: 1 },
  { id: 'pocket-focus', kind: 'planter', x: 9.8, z: 3.8, yaw: 0, scale: 1 },
  { id: 'planter-pocket-edge', kind: 'planter', x: 8.2, z: 5.9, yaw: 0, scale: 0.7 },
  { id: 'planter-street-west', kind: 'planter', x: -20.0, z: 1.6, yaw: 0, scale: 0.8 },
  { id: 'planter-street-east', kind: 'planter', x: 5.5, z: 1.6, yaw: 0, scale: 0.8 },
  { id: 'planter-mews', kind: 'planter', x: -19.2, z: -6.6, yaw: 0, scale: 0.75 },
  { id: 'planter-terrace', kind: 'planter', x: 16.9, z: 1.8, yaw: 0, scale: 0.7 },
  { id: 'court-bin-a', kind: 'bollard', x: 5.1, z: -6.4, yaw: 0, scale: 1 },
  { id: 'court-bin-b', kind: 'bollard', x: 6.3, z: -4.95, yaw: 0, scale: 1 },
  { id: 'mews-laundry', kind: 'laundry-line', x: -19.8, z: -9.0, yaw: 0, scale: 1, to: { x: -10.2, z: -9.0 } },
  { id: 'street-lights-west', kind: 'lamp-string', x: -2.0, z: 2.4, yaw: 0, scale: 1, to: { x: -2.0, z: 7.4 } },
  { id: 'street-lights-east', kind: 'lamp-string', x: 12.0, z: 2.4, yaw: 0, scale: 1, to: { x: 12.0, z: 7.4 } },
  { id: 'cafe-table-a', kind: 'cafe-table', x: -2.2, z: 1.4, yaw: 0, scale: 1 },
  { id: 'cafe-table-b', kind: 'cafe-table', x: -0.6, z: 2.0, yaw: 0, scale: 1 },
  { id: 'cafe-chair-a', kind: 'cafe-chair', x: -2.8, z: 1.6, yaw: 90, scale: 1 },
  { id: 'cafe-chair-b', kind: 'cafe-chair', x: -1.6, z: 1.2, yaw: 270, scale: 1 },
  { id: 'cafe-chair-c', kind: 'cafe-chair', x: -1.2, z: 2.3, yaw: 90, scale: 1 },
  { id: 'cafe-chair-d', kind: 'cafe-chair', x: 0.0, z: 1.7, yaw: 270, scale: 1 },
  // South garden terrace spill-out and lamps: the street shot's left flank is
  // used public space, not a bare pad.
  { id: 'lamp-garden-west', kind: 'lamp-post', x: -24.2, z: 8.3, yaw: 0, scale: 1 },
  { id: 'lamp-garden-east', kind: 'lamp-post', x: -9.6, z: 8.5, yaw: 0, scale: 0.95 },
  { id: 'lamp-garden-far-west', kind: 'lamp-post', x: -31.2, z: 8.6, yaw: 0, scale: 1 },
  { id: 'garden-table-a', kind: 'cafe-table', x: -16.2, z: 11.2, yaw: 0, scale: 1 },
  { id: 'garden-chair-a', kind: 'cafe-chair', x: -16.9, z: 11.5, yaw: 90, scale: 1 },
  { id: 'garden-chair-b', kind: 'cafe-chair', x: -15.5, z: 11.0, yaw: 270, scale: 1 },
  { id: 'garden-table-b', kind: 'cafe-table', x: -14.0, z: 9.6, yaw: 0, scale: 1 },
  { id: 'garden-chair-c', kind: 'cafe-chair', x: -14.6, z: 9.9, yaw: 90, scale: 1 },
  { id: 'garden-chair-d', kind: 'cafe-chair', x: -13.4, z: 9.4, yaw: 270, scale: 1 },
];

/**
 * Inner-district prop deltas for the flagged composition only: the pocket
 * fountain replaces the old planter focus and a lamp anchors the room's east
 * edge. Everything else stays the baseline table.
 */
const INNER_PROPS: readonly PlacePropSeed[] = PROPS.flatMap((prop): PlacePropSeed[] => {
  if (prop.id === 'bench-pocket') {
    return [
      { id: 'lamp-pocket', kind: 'lamp-post', x: 13.6, z: 9.2, yaw: 0, scale: 1 },
      { ...prop, x: 13.9, z: 12.4 },
    ];
  }
  if (prop.id === 'pocket-focus') return [{ ...prop, x: 11, z: 10.1 }];
  return [{ ...prop, ...(prop.to ? { to: { ...prop.to } } : {}) }];
});

function scaleFor(height: number): number {
  return Math.min(1.7, Math.max(0.7, Math.round((height / 5.5) * 100) / 100));
}

const VEGETATION: readonly PlaceVegetationSeed[] = [
  { id: 'tree-front-west-a', kind: 'tree', x: -6.4, z: 1.9, yaw: 205, scale: scaleFor(5.4) },
  { id: 'tree-front-west-b', kind: 'tree', x: -14.8, z: 1.2, yaw: 15, scale: scaleFor(7.2) },
  { id: 'tree-front-far-west', kind: 'tree', x: -24.8, z: 1.4, yaw: 90, scale: scaleFor(6.4) },
  { id: 'tree-front-east', kind: 'tree', x: 14.6, z: 1.4, yaw: 140, scale: scaleFor(6.0) },
  { id: 'tree-pocket-a', kind: 'tree', x: 9.5, z: 5.0, yaw: 110, scale: scaleFor(5.2) },
  { id: 'tree-pocket-b', kind: 'tree', x: 11.6, z: 3.2, yaw: 250, scale: scaleFor(4.8) },
  { id: 'tree-mews', kind: 'tree', x: -18.5, z: -8.0, yaw: 30, scale: scaleFor(5.6) },
  { id: 'tree-canal-a', kind: 'tree', x: 16.5, z: 2.2, yaw: 90, scale: scaleFor(5.0) },
  { id: 'tree-canal-b', kind: 'tree', x: 16.5, z: 7.0, yaw: 270, scale: scaleFor(5.2) },
  { id: 'tree-frame-a', kind: 'blossom', x: -20.0, z: 12.5, yaw: 0, scale: scaleFor(7.4) },
  { id: 'tree-frame-b', kind: 'blossom', x: 3.0, z: 13.4, yaw: 180, scale: scaleFor(7.8) },
  { id: 'tree-frame-c', kind: 'tree', x: 15.0, z: 12.8, yaw: 45, scale: scaleFor(7.0) },
  { id: 'tree-frame-d', kind: 'tree', x: -6.0, z: 11.8, yaw: 300, scale: scaleFor(7.2) },
  { id: 'tree-row-west', kind: 'tree', x: -31.0, z: 1.4, yaw: 30, scale: scaleFor(6.6) },
  { id: 'tree-row-mid', kind: 'tree', x: -18.5, z: 1.2, yaw: 210, scale: scaleFor(5.8) },
  { id: 'tree-north-lane', kind: 'tree', x: -5.2, z: -16.8, yaw: 120, scale: scaleFor(5.0) },
  { id: 'blossom-plaza', kind: 'blossom', x: -16.0, z: 10.5, yaw: 120, scale: scaleFor(5.0) },
  { id: 'potted-tree-service', kind: 'tree', x: 7.8, z: -6.0, yaw: 0, scale: 0.45 },
  { id: 'shrub-mews-west', kind: 'shrub', x: -20.0, z: -7.0, yaw: 0, scale: 1 },
  { id: 'flower-bed-mews', kind: 'flower-bed', x: -10.0, z: -9.8, yaw: 0, scale: 1 },
  { id: 'flower-bed-terrace', kind: 'flower-bed', x: 16.9, z: 4.5, yaw: 0, scale: 1 },
  { id: 'flower-bed-pocket', kind: 'flower-bed', x: 11.2, z: 5.6, yaw: 0, scale: 0.8 },
  // South garden: canopies and blossom that occupy the former bare apron and
  // fill the left side of the street shot. Kept west of the café frontage so the
  // gameplay and café sightlines stay open.
  { id: 'tree-garden-a', kind: 'tree', x: -23.0, z: 9.4, yaw: 40, scale: scaleFor(6.4) },
  { id: 'tree-garden-b', kind: 'tree', x: -19.6, z: 12.4, yaw: 220, scale: scaleFor(7.0) },
  { id: 'tree-garden-c', kind: 'tree', x: -13.4, z: 9.2, yaw: 130, scale: scaleFor(5.8) },
  { id: 'tree-garden-d', kind: 'tree', x: -9.2, z: 12.6, yaw: 300, scale: scaleFor(6.2) },
  { id: 'tree-garden-e', kind: 'tree', x: -27.4, z: 13.4, yaw: 15, scale: scaleFor(6.6) },
  { id: 'blossom-garden', kind: 'blossom', x: -15.4, z: 13.2, yaw: 180, scale: scaleFor(5.4) },
  { id: 'tree-garden-east', kind: 'tree', x: 6.4, z: 12.9, yaw: 250, scale: scaleFor(6.0) },
  // South edge row: breaks the near-foreground apron in the overview.
  { id: 'tree-garden-f', kind: 'tree', x: -29.4, z: 9.8, yaw: 70, scale: scaleFor(6.0) },
  { id: 'tree-garden-g', kind: 'tree', x: -31.6, z: 13.0, yaw: 190, scale: scaleFor(6.8) },
  { id: 'tree-garden-h', kind: 'tree', x: -23.4, z: 14.2, yaw: 340, scale: scaleFor(6.2) },
  { id: 'tree-garden-i', kind: 'tree', x: -17.8, z: 14.5, yaw: 100, scale: scaleFor(5.8) },
  { id: 'tree-garden-j', kind: 'tree', x: -11.6, z: 14.3, yaw: 260, scale: scaleFor(6.4) },
  { id: 'tree-garden-k', kind: 'tree', x: -5.6, z: 14.1, yaw: 25, scale: scaleFor(6.0) },
  { id: 'shrub-garden-a', kind: 'shrub', x: -21.6, z: 12.9, yaw: 0, scale: 1 },
  { id: 'shrub-garden-b', kind: 'shrub', x: -11.2, z: 8.8, yaw: 0, scale: 0.9 },
];

/** Orbit anchors for the production page; review-only poses stay in the scene. */
const ANCHORS: AnchorMap = {
  gameplay: anchorFromPose(GAMEPLAY),
  topdown: anchorFromPose(TOPDOWN),
  overview: anchorFromPose({ eye: [22, 18, 30], target: [0, 2, -6], fov: 42, near: 0.1, far: 300 }),
  street: anchorFromPose({ eye: [14, 4.2, 4.7], target: [-20, 2.2, 4.7], fov: 44, near: 0.1, far: 300 }),
  // Plaza: fountain at centre, pocket benches/trees, canal terrace right and
  // the café street behind. The canal anchor looks north along the water to
  // the arch's south portal, quay walls on both sides.
  // 5.56: both public-space views are high-angle. A pedestrian-height pose on
  // a 3.2 m canal or a pocket plaza is always dominated by paving and decks.
  plaza: anchorFromPose({ eye: [4.0, 12.0, 18.5], target: [5.5, 0.5, 4.5], fov: 44, near: 0.1, far: 300 }),
  canal: anchorFromPose({ eye: [10.0, 13.0, 12.0], target: [19.5, 0.0, -10.0], fov: 44, near: 0.1, far: 300 }),
  cafe: anchorFromPose({ eye: [5.2, 3.2, 8.2], target: [0, 2.4, 0.2], fov: 40, near: 0.1, far: 300 }),
  apartment: anchorFromPose({ eye: [-27.5, 4.4, 9.8], target: [-33.3, 3.6, -2.5], fov: 40, near: 0.1, far: 300 }),
};

/** Non-competing seam metadata: which paving carries each believable exit. */
const SEAMS = [
  {
    id: 'west-crossing',
    side: 'west' as const,
    paving: ['west-cross-street', 'west-seam-street', 'west-seam-sidewalk'],
    note: 'Primary street continues west into a cross street; the block edge reads as the next block, not a plate.',
  },
  {
    id: 'north-west-lane',
    side: 'north' as const,
    paving: ['north-lane-west-seam', 'north-lane'],
    note: 'The back lane runs past the west terrace row behind the north frontage.',
  },
  {
    id: 'north-east-lane',
    side: 'north' as const,
    paving: ['north-lane-east-seam', 'east-towpath'],
    note: 'The back lane resumes on the east bank and continues toward the greater city.',
  },
  {
    id: 'east-canal-crossing',
    side: 'east' as const,
    paving: ['east-continuation', 'east-towpath', 'canal-bridge'],
    note: 'The bridge lands on the east towpath and the street continues beyond the canal.',
  },
];

function copySpec(spec: BuildingSpec): BuildingSpec {
  return {
    ...spec,
    features: [...spec.features],
    ...(spec.growth ? { growth: { ...spec.growth } } : {}),
    ...(spec.entrance ? { entrance: { ...spec.entrance } } : {}),
  };
}

/**
 * Total gap (m) left between packed neighbours. The rows are packed edge to
 * edge, and facade features (awnings, balconies, pergolas) protrude past the
 * footprint, so neighbours interpenetrated. Each packed mass keeps its centre
 * and loses half the gap per side; placement, ids and site rects are unchanged.
 */
export const PACKED_ROW_GAP = 1.4;

function withGap(spec: BuildingSpec): BuildingSpec {
  const copy = copySpec(spec);
  copy.width = Math.max(1, copy.width - PACKED_ROW_GAP);
  return copy;
}

/** A fresh deep-equal copy; deterministic and side-effect free. */
export function buildPlacePlan(): PlacePlan {
  return {
    id: 'production-district-c2hybrid',
    bounds: { ...BOUNDS },
    buildings: [...HAND_LOTS.map(toBuilding), ...NEIGHBOUR_ROW.map(withGap)],
    background: [...BACKDROP.map(withGap), ...SIDE_FABRIC.map(toFabric)],
    streets: PATCHES.map(
      (patch): StreetSpec => ({
        id: `street-${patch.id}`,
        kind: STREET_KIND[patch.kind],
        x0: patch.x0,
        z0: patch.z0,
        x1: patch.x1,
        z1: patch.z1,
      }),
    ),
    publicSpaces: PUBLIC_SPACES.map((space) => ({
      ...space,
      ...(space.focus ? { focus: { ...space.focus } } : {}),
    })),
    sites: SITES.map((site) => ({ ...site })),
    ground: {
      patches: PATCHES.map((patch) => ({ ...patch })),
      features: GROUND_FEATURES.map((feature) => ({ ...feature })),
      crossings: GROUND.crossings.map((crossing) => ({ ...crossing })),
    },
    canal: {
      points: CANAL_PLAN.points.map((point) => ({ ...point })),
      widths: [...CANAL_PLAN.widths],
      waterY: CANAL_PLAN.waterY,
      bankWidth: CANAL_PLAN.bankWidth,
      promenadeWidth: CANAL_PLAN.promenadeWidth,
      bridges: CANAL_PLAN.bridges.map((bridge) => ({ ...bridge })),
      steppedBanks: [...CANAL_PLAN.steppedBanks],
      moorings: [...CANAL_PLAN.moorings],
    },
    railway: {
      points: RAILWAY_PLAN.points.map((point) => ({ ...point })),
      width: RAILWAY_PLAN.width,
      deckY: RAILWAY_PLAN.deckY,
      pierEvery: RAILWAY_PLAN.pierEvery,
      wallHeight: RAILWAY_PLAN.wallHeight,
      trainAt: RAILWAY_PLAN.trainAt,
    },
    props: PROPS.map((prop) => ({ ...prop, ...(prop.to ? { to: { ...prop.to } } : {}) })),
    vegetation: VEGETATION.map((seed) => ({ ...seed })),
    anchors: Object.fromEntries(
      Object.entries(ANCHORS).map(([id, anchor]) => [
        id,
        { ...anchor, target: [...anchor.target] as [number, number, number] },
      ]),
    ) as AnchorMap,
  };
}

// ---------------------------------------------------------------------------
// Additive integrated-preview candidate (flagged C2 hybrid follow-up)
// ---------------------------------------------------------------------------

/**
 * Pinned Nocity Tower envelope from the design: the north-east gap behind the
 * frontage, world footprint centre `(12.7, -30.7)`, 4.8 m square, 11.5 m eave,
 * 17 m planned crown, facing south.
 */
const TOWER = {
  id: 'nocity-tower',
  x: 12.7,
  z: -30.7,
  width: 4.8,
  depth: 4.8,
  eave: 11.5,
  ridge: 17,
  facing: 2,
} as const;

/**
 * Explicit world front threshold: the south face the approach must land on.
 * The tower stays world-footprint-centred; a later wiring task translates this
 * to the kit's local front-plane origin without changing the number.
 */
const TOWER_FRONT_Z = TOWER.z + TOWER.depth / 2; // -28.3

/**
 * The one additive pedestrian corridor: the reserved x 11.55..13.85 strip from
 * the north sidewalk outer edge (z -17.6) to the tower threshold (z -28.3).
 * It touches the existing sidewalk along an edge and adds no new feature.
 */
const TOWER_APPROACH = {
  id: 'tower-approach',
  kind: 'sidewalk',
  x0: 11.55,
  z0: TOWER_FRONT_Z,
  x1: 13.85,
  z1: -17.6,
  lift: 0.14,
} as const;

/**
 * Single ambient tower spec, placed in the background row. It is not a note
 * site, has no growth contract, and reserves no camera anchor; the entrance is
 * the world front threshold so the approach and the kit agree.
 */
const TOWER_SPEC: BuildingSpec = {
  id: TOWER.id,
  x: TOWER.x,
  z: TOWER.z,
  width: TOWER.width,
  depth: TOWER.depth,
  height: TOWER.eave,
  ridge: TOWER.ridge,
  floors: 4,
  facing: TOWER.facing,
  style: 'landmark',
  roof: 'flat',
  palette: 4,
  accent: 2,
  features: [],
  setback: 0.5,
  entrance: { x: TOWER.x, z: TOWER_FRONT_Z },
};

/**
 * Pinned north railway fields. The raised deck is geometry for a later task;
 * this module publishes only the existing `PlaceRailwayPlan` shape. The
 * 3.7 m nominal cadence fits the 11.1 m run exactly three times, so plausible
 * support stations land at x 3.6, 7.3, 11.0 and 14.7 and stay clear of the
 * 11.55..13.85 approach strip. The train sits at 0.56 of that path.
 */
const INTEGRATED_RAILWAY: PlaceRailwayPlan = {
  points: [
    { x: 3.6, z: -24.6 },
    { x: 14.7, z: -24.6 },
  ],
  width: 1.9,
  deckY: 4.0,
  pierEvery: 3.7,
  wallHeight: 0,
  trainAt: 0.56,
};

/**
 * Plan-local opt-in marker for the inner-district composition. The rendered
 * baseline (`buildPlacePlan()`) never carries it, so shared ground and dressing
 * builders keep their previous output for the legacy comparison route.
 */
export const INNER_DISTRICT_MARKER = 'inner-district-v1' as const;

type InnerDistrictMarkedPlan = PlacePlan & { readonly composition?: typeof INNER_DISTRICT_MARKER };

/** True only for the composed preview plan, never for the rendered baseline. */
export function isInnerDistrictPlan(plan: PlacePlan): boolean {
  return (plan as InnerDistrictMarkedPlan).composition === INNER_DISTRICT_MARKER;
}

function streetsFrom(patches: readonly PlaceGroundPlan['patches'][number][]): StreetSpec[] {
  return patches.map((patch) => ({
    id: `street-${patch.id}`,
    kind: STREET_KIND[patch.kind],
    x0: patch.x0,
    z0: patch.z0,
    x1: patch.x1,
    z1: patch.z1,
  }));
}

function copyPublicSpaces(spaces: readonly PublicSpaceSpec[]): PublicSpaceSpec[] {
  return spaces.map((space) => ({
    ...space,
    ...(space.focus ? { focus: { ...space.focus } } : {}),
  }));
}

function copyProps(props: readonly PlacePropSeed[]): PlacePropSeed[] {
  return props.map((prop) => ({ ...prop, ...(prop.to ? { to: { ...prop.to } } : {}) }));
}

/**
 * The composed plan the flagged preview wires in.
 *
 * `buildPlacePlan()` keeps the rendered before-state verbatim, including its
 * empty railway; this function opts into the inner district's two-footway
 * layout and pocket room, then adds the pinned tower, corridor and railway.
 * Buildings, frontage, backdrop, reserved sites, canal, crossings, vegetation
 * and named anchors stay deep-equal to the baseline.
 *
 * Pure and side-effect free: every call returns freshly owned data, and
 * mutating the result cannot touch the baseline or another call.
 */
export function buildIntegratedPlacePlan(): PlacePlan {
  const baseline = buildPlacePlan();
  return {
    ...baseline,
    ...({ composition: INNER_DISTRICT_MARKER } as const),
    background: [...baseline.background, copySpec(TOWER_SPEC)],
    streets: [
      ...streetsFrom(INNER_PATCHES),
      {
        id: `street-${TOWER_APPROACH.id}`,
        kind: TOWER_APPROACH.kind,
        x0: TOWER_APPROACH.x0,
        z0: TOWER_APPROACH.z0,
        x1: TOWER_APPROACH.x1,
        z1: TOWER_APPROACH.z1,
      },
    ],
    publicSpaces: copyPublicSpaces(INNER_PUBLIC_SPACES),
    ground: {
      patches: [...INNER_PATCHES.map((patch) => ({ ...patch })), { ...TOWER_APPROACH }],
      features: INNER_GROUND_FEATURES.map((feature) => ({ ...feature })),
      crossings: baseline.ground.crossings.map((crossing) => ({ ...crossing })),
    },
    props: copyProps(INNER_PROPS),
    railway: {
      points: INTEGRATED_RAILWAY.points.map((point) => ({ ...point })),
      width: INTEGRATED_RAILWAY.width,
      deckY: INTEGRATED_RAILWAY.deckY,
      pierEvery: INTEGRATED_RAILWAY.pierEvery,
      wallHeight: INTEGRATED_RAILWAY.wallHeight,
      trainAt: INTEGRATED_RAILWAY.trainAt,
    },
  };
}

/**
 * Ordered site→mass mapping for the production renderer. The composition owns
 * the footprints above; `noteSites` owns which existing mass each note site
 * replaces, in the same order as `SITES`.
 */
export { NOTE_SITE_ORDER } from './noteSites';
export type { NoteSiteDefinition, NoteSiteKind } from './noteSites';

/** Export data that the review scene and tests need without a second spec. */
export const DISTRICT = {
  canalCorridor: CANAL,
  paletteCount: PALETTE_TINTS.length,
  accentCount: ACCENT_TINTS.length,
  seams: SEAMS,
} as const;
