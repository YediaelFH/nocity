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
export type AmbientKind = 'landmark' | 'focal-point' | 'market' | 'workshop' | 'garden' | 'service' | 'context';
export type Occupancy = 'empty' | 'occupied';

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
  return [
    {
      id: 'opening-landmark',
      kind: 'landmark',
      area,
      footprint: rect(6.8, 11.5, 9.2, 13.5),
      height: 11.5,
      use: 'Clock tower orienting the lane from both approaches',
    },
    {
      id: 'opening-focal-point',
      kind: 'focal-point',
      area,
      footprint: rect(11.6, 9.4, 15.2, 12.0),
      height: 4.2,
      use: 'Covered market hall and service court at the lane destination',
    },
    {
      id: 'opening-workshop',
      kind: 'workshop',
      area,
      footprint: rect(0.8, 13.0, 3.8, 15.6),
      height: 3.0,
      use: 'Repair workshop and loading bay',
    },
    {
      id: 'opening-garden',
      kind: 'garden',
      area,
      footprint: rect(1.2, 9.4, 4.2, 10.6),
      height: 2.4,
      use: 'Raised garden and pergola',
    },
  ];
}

function extensionAmbient(area: AreaAddress): AmbientVolume[] {
  return [
    {
      id: 'extension-workshop-row',
      kind: 'workshop',
      area,
      footprint: rect(5.2, 9.4, 9.6, 11.6),
      height: 3.8,
      use: 'Row of small workshops opening onto the lane',
    },
    {
      id: 'extension-market-arcade',
      kind: 'market',
      area,
      footprint: rect(11.2, 13.2, 14.8, 15.6),
      height: 3.2,
      use: 'Market arcade and covered service space',
    },
    {
      id: 'extension-garden',
      kind: 'garden',
      area,
      footprint: rect(1.0, 11.2, 3.4, 13.2),
      height: 2.4,
      use: 'Garden pavilion and planted edge',
    },
    {
      id: 'extension-mill',
      kind: 'context',
      area,
      footprint: rect(12.0, 9.4, 15.4, 11.4),
      height: 6.4,
      use: 'Small mill with lofts above the lane',
    },
    {
      id: 'extension-transit',
      kind: 'service',
      area,
      footprint: rect(0.7, 9.4, 2.7, 10.6),
      height: 2.7,
      use: 'Transit shelter and utility kiosk',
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
    landmark: ambient.find((volume) => volume.kind === 'landmark') ?? null,
    focalPoint: ambient.find((volume) => volume.kind === 'focal-point') ?? null,
  };
}

/** The reviewed opening-to-extension seam: `[0, 0]` beside `[1, 0]`. */
export function representativeSeam(): SeamPair {
  return { west: compositionForArea([0, 0]), east: compositionForArea([1, 0]) };
}
