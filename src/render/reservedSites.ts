/**
 * Reserved-site mapping and the blockout's public composition.
 *
 * Pure data and math: no PlayCanvas, no DOM. Every signed integer tile maps to
 * exactly one site. The area address is `[floor(x / 4), floor(y / 4)]`; the
 * local index is the tile's position in `0…3`. The opening template is the
 * block at `[0, 0]`; every other area uses the extension template. A site
 * keeps its facing, envelope, entry anchor, sidewalk approach and route in
 * area-local coordinates, so a distant address never collapses two sites
 * through floating-point rounding.
 *
 * The block grid matches `layout.ts`: rows 0 and 1 stand back to back, rows 2
 * and 3 stand back to back, and the primary lane runs between rows 1 and 2.
 * Sites face the north street, the primary lane or the south street. The
 * permanent public structures live in the lane's service strip, outside every
 * reservable envelope.
 */

import { TILE_SIZE } from '../core/kit';
import { fnv1a32 } from '../core/hash';
import { mulberry32 } from '../core/prng';
import { BLOCK_TILES, BLOCK_X, BLOCK_Z, LANE, PERIOD_X, PERIOD_Z, SIDEWALK, STREET } from './layout';

export { BLOCK_TILES, BLOCK_X, BLOCK_Z, LANE, PERIOD_X, PERIOD_Z, SIDEWALK, STREET };

/** World units per site slot edge (matches the kit tile). */
export const SITE_TILE = TILE_SIZE;
/** Sites along one area edge. */
export const AREA_TILES = BLOCK_TILES;
/** Local row 0 starts at the north edge of the block. */
export const PRIMARY_LANE_Z = 2 * SITE_TILE;
/** Local south edge of the block. */
export const BLOCK_SOUTH_Z = BLOCK_Z;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type AreaAddress = readonly [number, number];
export type Lot = readonly [number, number];
export type SiteFacing = 'north' | 'south';
export type EmptyTreatment = 'planted-edge' | 'pocket-court' | 'noticeboard' | 'service-yard';
export type RouteId = 'primary-lane' | 'north-street' | 'south-street' | 'east-crossing';
export type RouteKind = 'primary' | 'street' | 'crossing';
export type AreaEdge = 'north' | 'east' | 'south' | 'west';
export type AmbientKind =
  | 'landmark'
  | 'focal-point'
  | 'market'
  | 'workshop'
  | 'garden'
  | 'service'
  | 'context'
  | 'shophouse'
  | 'inn'
  | 'arcade';
export type Occupancy = 'empty' | 'occupied';

/**
 * A composed piece of public space. Empty reserved sites belong to one room,
 * share its paving and planting, and only the room's feature site carries a
 * distinct object. The room rect is area-local and its member sites stay
 * replaceable when occupied.
 */
export type PublicRoomId = 'fountain-plaza' | 'market-terrace' | 'pocket-park' | 'canal-promenade';

export interface PublicRoom {
  id: PublicRoomId;
  area: AreaAddress;
  /** Union of the member site footprints plus frontage, area-local. */
  rect: Rect;
  /** Member site keys, row-major. */
  siteKeys: string[];
  /** The one member site that carries the room's distinct feature. */
  featureSiteKey: string;
}

/** The buildable part of a site and the public strip that stays in front of it. */
export interface SiteEnvelope {
  width: number;
  depth: number;
  /** Area-local center of the buildable footprint. */
  center: Vec2;
  /** Area-local buildable footprint. */
  footprint: Rect;
  /** Public frontage strip between the footprint and the sidewalk. */
  frontage: Rect;
}

/** How a site meets the public network in either occupancy state. */
export interface SiteApproach {
  /** Area-local entry point on the footprint's front edge. */
  entry: Vec2;
  /** Area-local point on the sidewalk the approach meets. */
  sidewalk: Vec2;
  /** Unit front direction in area-local coordinates. */
  front: Vec2;
  route: RouteId;
  /** Sidewalk strip this approach connects to. */
  sidewalkRect: Rect;
}

export interface Site {
  /** Deterministic identifier: `<area a>:<area b>:<local x>:<local y>`. */
  key: string;
  lot: Lot;
  area: AreaAddress;
  local: readonly [number, number];
  facing: SiteFacing;
  /** Rotation about +y that turns the kit's south front to `facing`. */
  yaw: number;
  envelope: SiteEnvelope;
  approach: SiteApproach;
  emptyTreatment: EmptyTreatment;
  /** The composed public room this site belongs to while unoccupied. */
  publicRoom: PublicRoomId;
}

/** The anchor contract a review-only mass or a production building mounts with. */
export interface SitePlacement {
  siteKey: string;
  area: AreaAddress;
  facing: SiteFacing;
  yaw: number;
  /** Area-local envelope center. */
  position: Vec2;
  /** Area-local entry point. */
  entry: Vec2;
  /** Area-local sidewalk approach point. */
  approach: Vec2;
  footprint: Rect;
  frontage: Rect;
  route: RouteId;
  envelopeWidth: number;
  envelopeDepth: number;
}

/**
 * One site in the empty/occupied layer contract. The base ground, frontage and
 * approach belong to the reserved site and stay in both states. Exactly one of
 * `emptyTreatment` and `building` is present.
 */
export interface SiteLayer {
  siteKey: string;
  occupancy: Occupancy;
  placement: SitePlacement;
  emptyTreatment: EmptyTreatment | null;
  building: SitePlacement | null;
}

export interface Route {
  id: RouteId;
  kind: RouteKind;
  /** Area-local rectangle. */
  rect: Rect;
  /** Area edges this route reaches, for seam alignment checks. */
  edges: readonly AreaEdge[];
}

export interface Sidewalk {
  id: string;
  /** Area-local strip. */
  rect: Rect;
  route: RouteId;
  /** Which site frontage the strip serves. */
  serves: 'north-row' | 'lane-north-row' | 'lane-south-row' | 'south-row';
}

export interface AmbientVolume {
  id: string;
  kind: AmbientKind;
  area: AreaAddress;
  /** Area-local footprint, outside every reservable site envelope. */
  footprint: Rect;
  height: number;
  /** Plain-language apparent use, for the review record. */
  use: string;
}

export interface AreaComposition {
  area: AreaAddress;
  sites: Site[];
  routes: Route[];
  sidewalks: Sidewalk[];
  ambient: AmbientVolume[];
  publicRooms: PublicRoom[];
  landmark: AmbientVolume | null;
  focalPoint: AmbientVolume | null;
}

export interface SeamPair {
  west: AreaComposition;
  east: AreaComposition;
}

const EMPTY_TREATMENTS: readonly EmptyTreatment[] = ['planted-edge', 'pocket-court', 'noticeboard', 'service-yard'];

/** The public routes are identical in every area, so matching edges align. */
const ROUTE_DEFS: readonly Route[] = [
  {
    id: 'primary-lane',
    kind: 'primary',
    rect: { x0: 0, z0: PRIMARY_LANE_Z, x1: BLOCK_X, z1: PRIMARY_LANE_Z + LANE },
    edges: ['west', 'east'],
  },
  {
    id: 'north-street',
    kind: 'street',
    rect: { x0: 0, z0: -STREET, x1: BLOCK_X, z1: 0 },
    edges: ['north'],
  },
  {
    id: 'south-street',
    kind: 'street',
    rect: { x0: 0, z0: BLOCK_SOUTH_Z, x1: BLOCK_X, z1: BLOCK_SOUTH_Z + STREET },
    edges: ['south'],
  },
  {
    id: 'east-crossing',
    kind: 'crossing',
    rect: { x0: BLOCK_X, z0: -STREET, x1: BLOCK_X + STREET, z1: BLOCK_SOUTH_Z + STREET },
    edges: ['east'],
  },
];

const SIDEWALK_DEFS: readonly Sidewalk[] = [
  {
    id: 'north-sidewalk',
    rect: { x0: 0, z0: -SIDEWALK, x1: BLOCK_X, z1: 0 },
    route: 'north-street',
    serves: 'north-row',
  },
  {
    id: 'lane-north-sidewalk',
    rect: { x0: 0, z0: PRIMARY_LANE_Z, x1: BLOCK_X, z1: PRIMARY_LANE_Z + SIDEWALK },
    route: 'primary-lane',
    serves: 'lane-north-row',
  },
  {
    id: 'lane-south-sidewalk',
    rect: {
      x0: 0,
      z0: PRIMARY_LANE_Z + LANE - SIDEWALK,
      x1: BLOCK_X,
      z1: PRIMARY_LANE_Z + LANE,
    },
    route: 'primary-lane',
    serves: 'lane-south-row',
  },
  {
    id: 'south-sidewalk',
    rect: { x0: 0, z0: BLOCK_SOUTH_Z, x1: BLOCK_X, z1: BLOCK_SOUTH_Z + SIDEWALK },
    route: 'south-street',
    serves: 'south-row',
  },
];

export function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

export function areaForLot(lot: Lot): [number, number] {
  return [floorDiv(lot[0], AREA_TILES), floorDiv(lot[1], AREA_TILES)];
}

export function siteKeyForLot(lot: Lot): string {
  const [a, b] = areaForLot(lot);
  const localX = lot[0] - a * AREA_TILES;
  const localY = lot[1] - b * AREA_TILES;
  return `${a}:${b}:${localX}:${localY}`;
}

export function areaOffset(area: AreaAddress): Vec2 {
  return { x: area[0] * PERIOD_X, z: area[1] * PERIOD_Z };
}

export function rect(x0: number, z0: number, x1: number, z1: number): Rect {
  return { x0, z0, x1, z1 };
}

export function rectCenter(r: Rect): Vec2 {
  return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
}

export function rectContains(r: Rect, x: number, z: number): boolean {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

/** True when two rectangles share interior area. Touching edges do not count. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}

function localRowStart(row: number): number {
  return row < 2 ? row * SITE_TILE : 2 * SITE_TILE + LANE + (row - 2) * SITE_TILE;
}

function routeForRow(row: number): RouteId {
  if (row === 0) return 'north-street';
  if (row === 3) return 'south-street';
  return 'primary-lane';
}

function sidewalkForRow(row: number): Sidewalk {
  const def =
    row === 0 ? SIDEWALK_DEFS[0] : row === 1 ? SIDEWALK_DEFS[1] : row === 2 ? SIDEWALK_DEFS[2] : SIDEWALK_DEFS[3];
  if (def === undefined) throw new Error('unreachable: sidewalk row outside 0..3');
  return { ...def, rect: { ...def.rect } };
}

function emptyTreatmentFor(column: number, row: number): EmptyTreatment {
  const index = (column + row * 2) % EMPTY_TREATMENTS.length;
  return EMPTY_TREATMENTS[index] ?? 'planted-edge';
}

/**
 * Quadrant order is NW, NE, SW, SE. The opening block reads as a pocket park
 * behind the north frontage, a market terrace on the north-east corner, a
 * fountain plaza on the south-west, and a canal-side promenade on the south-east
 * corner beside the canal. Other areas rotate the same four rooms so the city
 * continues without an obvious repeated pattern.
 */
const ROOM_QUADRANTS: readonly PublicRoomId[] = ['pocket-park', 'market-terrace', 'fountain-plaza', 'canal-promenade'];

export function publicRoomForSite(area: AreaAddress, localX: number, localY: number): PublicRoomId {
  const quadrant = (localY < 2 ? 0 : 2) + (localX < 2 ? 0 : 1);
  const shift = (((area[0] * 3 + area[1] * 5) % 4) + 4) % 4;
  return ROOM_QUADRANTS[(quadrant + shift) % 4] ?? 'pocket-park';
}

/** Four composed rooms for one area, in quadrant order. */
export function publicRoomsForArea(area: AreaAddress): PublicRoom[] {
  const groups = new Map<PublicRoomId, Site[]>();
  for (const site of sitesForArea(area)) {
    const room = site.publicRoom;
    let list = groups.get(room);
    if (!list) groups.set(room, (list = []));
    list.push(site);
  }
  const rooms: PublicRoom[] = [];
  for (const [id, sites] of groups) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const site of sites) {
      const { footprint, frontage } = site.envelope;
      x0 = Math.min(x0, footprint.x0, frontage.x0);
      z0 = Math.min(z0, footprint.z0, frontage.z0);
      x1 = Math.max(x1, footprint.x1, frontage.x1);
      z1 = Math.max(z1, footprint.z1, frontage.z1);
    }
    // Reach the block edge so adjacent rooms meet without a pad seam.
    const rectX0 = Math.max(0, x0 - 0.35);
    const rectX1 = Math.min(BLOCK_X, x1 + 0.35);
    const blockCenterX = BLOCK_X / 2;
    const blockCenterZ = BLOCK_Z / 2;
    let featureSiteKey = sites[0]?.key ?? '';
    let best = Infinity;
    for (const site of sites) {
      const siteCenterX = (site.envelope.footprint.x0 + site.envelope.footprint.x1) / 2;
      const siteCenterZ = (site.envelope.footprint.z0 + site.envelope.footprint.z1) / 2;
      const distance = (siteCenterX - blockCenterX) ** 2 + (siteCenterZ - blockCenterZ) ** 2;
      if (distance < best - 1e-9 || (Math.abs(distance - best) < 1e-9 && site.key < featureSiteKey)) {
        best = distance;
        featureSiteKey = site.key;
      }
    }
    rooms.push({
      id,
      area: [area[0], area[1]],
      rect: rect(rectX0, z0, rectX1, z1),
      siteKeys: sites.map((site) => site.key),
      featureSiteKey,
    });
  }
  return rooms;
}

function siteForLocal(area: AreaAddress, localX: number, localY: number, lot: Lot): Site {
  const facing: SiteFacing = localY % 2 === 0 ? 'north' : 'south';
  const frontageDepth = localY === 0 || localY === 3 ? 1.0 : 1.2;
  const rearSetback = 0.3;
  const sideSetback = 0.35;
  const width = SITE_TILE - sideSetback * 2;
  const depth = SITE_TILE - frontageDepth - rearSetback;
  const centerX = localX * SITE_TILE + SITE_TILE / 2;
  const rowStart = localRowStart(localY);
  const frontEdgeZ = facing === 'north' ? rowStart + frontageDepth : rowStart + SITE_TILE - frontageDepth;
  const centerZ = facing === 'north' ? frontEdgeZ + depth / 2 : frontEdgeZ - depth / 2;
  const footprint = rect(centerX - width / 2, centerZ - depth / 2, centerX + width / 2, centerZ + depth / 2);
  const frontage =
    facing === 'north'
      ? rect(footprint.x0, rowStart, footprint.x1, frontEdgeZ)
      : rect(footprint.x0, frontEdgeZ, footprint.x1, rowStart + SITE_TILE);
  const sidewalk = sidewalkForRow(localY);
  const sidewalkZ = facing === 'north' ? rowStart - SIDEWALK / 2 : rowStart + SITE_TILE + SIDEWALK / 2;
  const approach: SiteApproach = {
    entry: { x: centerX, z: frontEdgeZ },
    sidewalk: { x: centerX, z: sidewalkZ },
    front: facing === 'north' ? { x: 0, z: -1 } : { x: 0, z: 1 },
    route: routeForRow(localY),
    sidewalkRect: sidewalk.rect,
  };

  return {
    key: `${area[0]}:${area[1]}:${localX}:${localY}`,
    lot,
    area: [area[0], area[1]],
    local: [localX, localY],
    facing,
    yaw: facing === 'south' ? 0 : 180,
    envelope: {
      width,
      depth,
      center: { x: centerX, z: centerZ },
      footprint,
      frontage,
    },
    approach,
    emptyTreatment: emptyTreatmentFor(localX, localY),
    publicRoom: publicRoomForSite(area, localX, localY),
  };
}

/** The one site for a signed integer tile. No clamping, no fixed lot cap. */
export function siteForLot(lot: Lot): Site {
  const [a, b] = areaForLot(lot);
  const localX = lot[0] - a * AREA_TILES;
  const localY = lot[1] - b * AREA_TILES;
  return siteForLocal([a, b], localX, localY, lot);
}

/** All 16 sites of an area, in local row-major order. */
export function sitesForArea(area: AreaAddress): Site[] {
  const sites: Site[] = [];
  for (let localY = 0; localY < AREA_TILES; localY++) {
    for (let localX = 0; localX < AREA_TILES; localX++) {
      const lot: Lot = [area[0] * AREA_TILES + localX, area[1] * AREA_TILES + localY];
      sites.push(siteForLocal(area, localX, localY, lot));
    }
  }
  return sites;
}

export function routesForArea(): Route[] {
  return ROUTE_DEFS.map((route) => ({ ...route, rect: { ...route.rect } }));
}

export function sidewalksForArea(): Sidewalk[] {
  return SIDEWALK_DEFS.map((sidewalk) => ({ ...sidewalk, rect: { ...sidewalk.rect } }));
}

export function placementForSite(site: Site): SitePlacement {
  return {
    siteKey: site.key,
    area: site.area,
    facing: site.facing,
    yaw: site.yaw,
    position: site.envelope.center,
    entry: site.approach.entry,
    approach: site.approach.sidewalk,
    footprint: site.envelope.footprint,
    frontage: site.envelope.frontage,
    route: site.approach.route,
    envelopeWidth: site.envelope.width,
    envelopeDepth: site.envelope.depth,
  };
}

/**
 * The empty/occupied layer contract for one area. Base frontage and approach
 * are implicit in every layer's placement; the caller renders an empty
 * treatment or a building at the same anchors.
 */
export function layersForSites(sites: readonly Site[], occupied: ReadonlySet<string> = new Set<string>()): SiteLayer[] {
  return sites.map((site) => {
    const isOccupied = occupied.has(site.key);
    const placement = placementForSite(site);
    return {
      siteKey: site.key,
      occupancy: isOccupied ? 'occupied' : 'empty',
      placement,
      emptyTreatment: isOccupied ? null : site.emptyTreatment,
      building: isOccupied ? placement : null,
    };
  });
}

function openingAmbient(area: AreaAddress): AmbientVolume[] {
  // A continuous, varied row along the lane's north edge. The fronts face the
  // lane; every footprint stays inside the lane's non-lot strip (z 9.4…13.2),
  // clear of the site envelopes, frontages and sidewalks. The row is the
  // continuous city edge that the first blockout lacked.
  return [
    {
      id: 'opening-workshop',
      kind: 'workshop',
      area,
      footprint: rect(0.4, 9.6, 2.8, 12.0),
      height: 3.0,
      use: 'Repair workshop and loading frontage onto the lane',
    },
    {
      id: 'opening-garden',
      kind: 'garden',
      area,
      footprint: rect(2.8, 9.8, 4.8, 12.2),
      height: 2.8,
      use: 'Raised garden pergola between the workshop and the inn',
    },
    {
      id: 'opening-inn',
      kind: 'inn',
      area,
      footprint: rect(4.8, 9.5, 7.4, 12.4),
      height: 6.6,
      use: 'Three-storey inn with balconies and a corner sign',
    },
    {
      id: 'opening-landmark',
      kind: 'landmark',
      area,
      footprint: rect(7.4, 9.4, 9.6, 12.6),
      height: 12.5,
      use: 'Clock tower orienting the lane from both approaches',
    },
    {
      id: 'opening-shophouse',
      kind: 'shophouse',
      area,
      footprint: rect(9.6, 9.6, 11.6, 12.2),
      height: 4.4,
      use: 'Shophouse with an awninged shopfront and roof flat',
    },
    {
      id: 'opening-focal-point',
      kind: 'focal-point',
      area,
      footprint: rect(11.6, 9.4, 14.6, 13.2),
      height: 4.2,
      use: 'Covered market hall and service court at the lane destination',
    },
    {
      id: 'opening-arcade',
      kind: 'arcade',
      area,
      footprint: rect(14.6, 9.6, 15.8, 12.4),
      height: 3.4,
      use: 'Open colonnade and awning turning toward the canal bridge',
    },
  ];
}

function extensionAmbient(area: AreaAddress): AmbientVolume[] {
  // The same continuous lane edge with a different rhythm, so neighbouring
  // blocks look composed without repeating the opening row.
  return [
    {
      id: 'extension-mill',
      kind: 'context',
      area,
      footprint: rect(0.4, 9.5, 3.4, 12.3),
      height: 6.8,
      use: 'Small mill with lofts above the lane',
    },
    {
      id: 'extension-shop-row',
      kind: 'shophouse',
      area,
      footprint: rect(3.4, 9.6, 5.8, 12.2),
      height: 4.0,
      use: 'Shophouse row opening onto the lane',
    },
    {
      id: 'extension-workshop-row',
      kind: 'workshop',
      area,
      footprint: rect(5.8, 9.6, 8.4, 12.0),
      height: 3.4,
      use: 'Row of small workshops and a loading bay',
    },
    {
      id: 'extension-inn',
      kind: 'inn',
      area,
      footprint: rect(8.4, 9.5, 11.0, 12.4),
      height: 5.8,
      use: 'Lane inn with a balcony frontage',
    },
    {
      id: 'extension-arcade',
      kind: 'arcade',
      area,
      footprint: rect(11.0, 9.6, 13.4, 12.2),
      height: 3.6,
      use: 'Market arcade and covered service space',
    },
    {
      id: 'extension-market-arcade',
      kind: 'market',
      area,
      footprint: rect(13.4, 9.4, 15.8, 13.2),
      height: 4.4,
      use: 'Market hall with awninged stalls onto the lane',
    },
  ];
}

export function ambientForArea(area: AreaAddress): AmbientVolume[] {
  const isOpening = area[0] === 0 && area[1] === 0;
  return isOpening ? openingAmbient([area[0], area[1]]) : extensionAmbient([area[0], area[1]]);
}

/** One area's sites, public network, empty treatments and permanent ambient mass. */
export function compositionForArea(area: AreaAddress): AreaComposition {
  const ambient = ambientForArea(area);
  return {
    area: [area[0], area[1]],
    sites: sitesForArea(area),
    routes: routesForArea(),
    sidewalks: sidewalksForArea(),
    ambient,
    publicRooms: publicRoomsForArea(area),
    landmark: ambient.find((volume) => volume.kind === 'landmark') ?? null,
    focalPoint: ambient.find((volume) => volume.kind === 'focal-point') ?? null,
  };
}

/** The reviewed opening-to-extension seam: `[0, 0]` beside `[1, 0]`. */
export function representativeSeam(): SeamPair {
  return { west: compositionForArea([0, 0]), east: compositionForArea([1, 0]) };
}

/**
 * The canal runs north–south through the opening's east crossing, between the
 * opening and the extension. It consumes no reservable site envelope and its
 * bridge keeps the primary lane connected across the seam.
 */
export const CANAL_X0 = BLOCK_X;
export const CANAL_X1 = PERIOD_X;

/** The elevated railway runs east–west inside the opening's north street. */
export const RAILWAY_Z0 = -STREET;
export const RAILWAY_Z1 = 0;

/** Opening-local canal strip: east crossing beside the block. */
export function canalStrip(): Rect {
  return rect(CANAL_X0, -STREET, CANAL_X1, BLOCK_Z + STREET);
}

/** Opening-local railway strip: north street behind the north frontage. */
export function railwayStrip(): Rect {
  return rect(-STREET, RAILWAY_Z0, BLOCK_X + STREET, RAILWAY_Z1);
}

/** World-space extent of the continuous canal trench. */
export const CANAL_WORLD_Z0 = -220;
export const CANAL_WORLD_Z1 = 240;

/** World-space canal footprint, outside every reservable envelope. */
export function canalWorldRect(): Rect {
  return rect(CANAL_X0, CANAL_WORLD_Z0, CANAL_X1, CANAL_WORLD_Z1);
}

/**
 * World-space geometry of the elevated railway. The deck and pier caps are the
 * actual occupied volumes on the ground plane; the train and catenary stay
 * inside the deck footprint. Set back toward the far side of the north street.
 */
export const RAILWAY_WORLD = {
  x0: -80,
  x1: 96,
  // The viaduct sits in the south half of the north street, clearing the
  // neighbouring block's south sidewalk and approach (z −7…−5.8).
  cz: RAILWAY_Z0 + 2.2,
  deckY: 6.6,
  deckDepth: 2.0,
  pierStep: 8,
  pierWidth: 0.8,
  pierDepth: 1.0,
  capWidth: 1.2,
  capDepth: 1.6,
} as const;

/** Every world-space footprint the viaduct occupies at ground level. */
export function railwayVolumeRects(): Rect[] {
  const g = RAILWAY_WORLD;
  const rects: Rect[] = [rect(g.x0, g.cz - g.deckDepth / 2, g.x1, g.cz + g.deckDepth / 2)];
  for (let x = g.x0 + 3; x < g.x1; x += g.pierStep) {
    rects.push(rect(x - g.capWidth / 2, g.cz - g.capDepth / 2, x + g.capWidth / 2, g.cz + g.capDepth / 2));
  }
  return rects;
}

export interface GreaterCityBuilding {
  axis: 'x' | 'z';
  x: number;
  z: number;
  /** Frontage length along the row direction. */
  width: number;
  /** Depth across the row direction. */
  depth: number;
  height: number;
  /** Palette group index. */
  group: number;
  pitched: boolean;
  tankOffset: number;
  frontage: 'glass' | 'door';
  /** Front direction toward the composed city. */
  sign: 1 | -1;
  /** Row advance to the next footprint. */
  advance: number;
}

/**
 * Deterministic greater-city blocks in the periodic street bands beyond the
 * composed grid. Two rows per band with a back lane; pure data so the renderer
 * and the invariant tests share one definition.
 */
export function greaterCityBuildings(): GreaterCityBuilding[] {
  const rows: { axis: 'x' | 'z'; at: number; from: number; to: number; key: string }[] = [];
  for (const b of [-5, -4, -3, 3, 4]) {
    rows.push({ axis: 'z', at: b * PERIOD_Z - STREET / 2, from: -160, to: 180, key: `z-${b}` });
  }
  for (const a of [-6, -5, -4, 4, 5]) {
    rows.push({ axis: 'x', at: a * PERIOD_X - STREET / 2, from: -160, to: 180, key: `x-${a}` });
  }

  const out: GreaterCityBuilding[] = [];
  for (const row of rows) {
    const rng = mulberry32(fnv1a32(`greater-city:${row.key}`));
    const sign: 1 | -1 = row.at < 0 ? 1 : -1;
    for (const bandCenter of [row.at + sign * 1.0, row.at - sign * 1.0]) {
      const length = row.to - row.from;
      let offset = 0;
      while (offset < length) {
        const width = 3 + rng() * 4.5;
        const height = 3 + rng() * 9;
        const along = row.from + offset + width / 2;
        const group = Math.floor(rng() * 3);
        const pitched = rng() < 0.55;
        const tankOffset = rng() - 0.5;
        const frontage: 'glass' | 'door' = rng() < 0.55 ? 'glass' : 'door';
        const advance = width + 0.4 + rng() * 1.2;
        out.push({
          axis: row.axis,
          x: row.axis === 'x' ? bandCenter : along,
          z: row.axis === 'x' ? along : bandCenter,
          width,
          depth: 1.7,
          height,
          group,
          pitched,
          tankOffset,
          frontage,
          sign,
          advance,
        });
        offset += advance;
      }
    }
  }
  return out;
}

/** World-space footprint of every greater-city block, with an awning margin. */
export function greaterCityVolumeRects(): Rect[] {
  return greaterCityBuildings().map((building) => {
    // 0.35 covers the body plus the projecting awning (0.03 face inset + 0.29).
    const margin = 0.35;
    if (building.axis === 'z') {
      return rect(
        building.x - building.width / 2 - margin,
        building.z - building.depth / 2 - margin,
        building.x + building.width / 2 + margin,
        building.z + building.depth / 2 + margin,
      );
    }
    return rect(
      building.x - building.depth / 2 - margin,
      building.z - building.width / 2 - margin,
      building.x + building.depth / 2 + margin,
      building.z + building.width / 2 + margin,
    );
  });
}
