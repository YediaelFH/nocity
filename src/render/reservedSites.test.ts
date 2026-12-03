import { describe, expect, it } from 'vitest';
import {
  AREA_TILES,
  BLOCK_X,
  BLOCK_Z,
  LANE,
  PERIOD_X,
  PERIOD_Z,
  SIDEWALK,
  STREET,
  areaForLot,
  areaOffset,
  canalStrip,
  canalWorldRect,
  compositionForArea,
  greaterCityVolumeRects,
  layersForSites,
  placementForSite,
  publicRoomForSite,
  publicRoomsForArea,
  railwayStrip,
  railwayVolumeRects,
  rectContains,
  rectsOverlap,
  representativeSeam,
  siteForLot,
  siteKeyForLot,
  sitesForArea,
  sidewalksForArea,
} from './reservedSites';
import type { AreaAddress, EmptyTreatment, Lot, Rect, Site, Vec2 } from './reservedSites';

const OPENING: AreaAddress = [0, 0];
const EXTENSION: AreaAddress = [1, 0];

/** The composed areas the blockout renders, for the infrastructure invariant. */
const RENDERED_AREAS: AreaAddress[] = [];
for (let b = -2; b <= 2; b++) {
  for (let a = -3; a <= 3; a++) RENDERED_AREAS.push([a, b]);
}

function shiftedRect(r: Rect, off: Vec2): Rect {
  return { x0: r.x0 + off.x, z0: r.z0 + off.z, x1: r.x1 + off.x, z1: r.z1 + off.z };
}

function shiftedPoint(p: Vec2, off: Vec2): Vec2 {
  return { x: p.x + off.x, z: p.z + off.z };
}

function sitesOf(area: AreaAddress): Site[] {
  return sitesForArea(area);
}

function expectAllSitesMapped(area: AreaAddress): void {
  const sites = sitesOf(area);
  expect(sites).toHaveLength(AREA_TILES * AREA_TILES);
  expect(new Set(sites.map((site) => site.key)).size).toBe(sites.length);

  for (const site of sites) {
    const [localX, localY] = site.local;
    expect(site.area).toEqual(area);
    expect(site.lot).toEqual([area[0] * AREA_TILES + localX, area[1] * AREA_TILES + localY]);
    expect(site.key).toBe(siteKeyForLot(site.lot));
    expect(site.facing).toBe(localY % 2 === 0 ? 'north' : 'south');
    expect(site.yaw).toBe(site.facing === 'south' ? 0 : 180);
    expect(site.envelope.center.x).toBe(localX * 4 + 2);
    expect(site.envelope.width).toBeGreaterThan(0);
    expect(site.envelope.depth).toBeGreaterThan(0);
    expect(site.envelope.width).toBeLessThanOrEqual(4);
    expect(site.envelope.depth).toBeLessThanOrEqual(4);
    expect(rectsOverlap(site.envelope.footprint, site.envelope.frontage)).toBe(false);
  }
}

describe('reserved site mapping', () => {
  it('maps all 16 opening and extension slots with distinct keys and preserved facing', () => {
    expectAllSitesMapped(OPENING);
    expectAllSitesMapped(EXTENSION);

    const opening = sitesOf(OPENING);
    const extension = sitesOf(EXTENSION);
    expect(new Set([...opening, ...extension].map((site) => site.key)).size).toBe(32);

    for (let index = 0; index < opening.length; index++) {
      const west = opening[index]!;
      const east = extension[index]!;
      expect(east.local).toEqual(west.local);
      expect(east.facing).toBe(west.facing);
      expect(east.yaw).toBe(west.yaw);
      expect(east.approach).toEqual(west.approach);
      expect(east.envelope).toEqual(west.envelope);
      expect(east.emptyTreatment).toBe(west.emptyTreatment);
    }
  });

  it('maps negative boundaries with floor division instead of clamping', () => {
    const cases: { lot: Lot; area: [number, number]; local: [number, number] }[] = [
      { lot: [-1, 0], area: [-1, 0], local: [3, 0] },
      { lot: [-4, 0], area: [-1, 0], local: [0, 0] },
      { lot: [0, -1], area: [0, -1], local: [0, 3] },
      { lot: [-5, -1], area: [-2, -1], local: [3, 3] },
      { lot: [-1, -1], area: [-1, -1], local: [3, 3] },
    ];

    for (const { lot, area, local } of cases) {
      expect(areaForLot(lot)).toEqual(area);
      const site = siteForLot(lot);
      expect(site.area).toEqual(area);
      expect(site.local).toEqual(local);
      expect(site.lot).toEqual(lot);
      expect(site.key).toBe(siteKeyForLot(lot));
    }

    expect(siteKeyForLot([-1, 0])).toBe('-1:0:3:0');
    expect(siteKeyForLot([-4, 0])).toBe('-1:0:0:0');
    expect(siteForLot([-1, 0]).key).not.toBe(siteForLot([-1, 0 - 4]).key);
  });

  it('keeps distant coordinates distinct and reproducible', () => {
    const lot: Lot = [4 * 1000 + 2, 4 * -250 + 3];
    const site = siteForLot(lot);
    expect(site.area).toEqual([1000, -250]);
    expect(site.local).toEqual([2, 3]);
    expect(site.lot).toEqual(lot);
    expect(site.key).toBe('1000:-250:2:3');

    const neighbourX = siteForLot([lot[0] + 1, lot[1]]);
    const neighbourZ = siteForLot([lot[0], lot[1] + 1]);
    expect(neighbourX.key).not.toBe(site.key);
    expect(neighbourZ.key).not.toBe(site.key);

    expect(siteForLot(lot)).toEqual(site);
    expect(siteForLot(lot).approach).toEqual(siteForLot([2, 3]).approach);
    expect(areaOffset([1000, -250]).x).toBe(1000 * PERIOD_X);
    expect(areaOffset([1000, -250]).z).toBe(-250 * PERIOD_Z);
  });

  it('keeps entry, frontage, sidewalk and route anchors consistent', () => {
    const sidewalks = sidewalksForArea();
    for (const area of [OPENING, EXTENSION]) {
      for (const site of sitesOf(area)) {
        const { footprint, frontage } = site.envelope;
        const { entry, sidewalk, route, front, sidewalkRect } = site.approach;

        expect(entry.x).toBe(site.envelope.center.x);
        expect(frontage.x0).toBe(footprint.x0);
        expect(frontage.x1).toBe(footprint.x1);

        if (site.facing === 'north') {
          expect(entry.z).toBe(footprint.z0);
          expect(frontage.z1).toBe(footprint.z0);
          expect(frontage.z0).toBeLessThan(footprint.z0);
          expect(front).toEqual({ x: 0, z: -1 });
          expect(sidewalk.z).toBeLessThan(entry.z);
        } else {
          expect(entry.z).toBe(footprint.z1);
          expect(frontage.z0).toBe(footprint.z1);
          expect(frontage.z1).toBeGreaterThan(footprint.z1);
          expect(front).toEqual({ x: 0, z: 1 });
          expect(sidewalk.z).toBeGreaterThan(entry.z);
        }

        expect(rectContains(sidewalkRect, sidewalk.x, sidewalk.z)).toBe(true);
        expect(sidewalks.some((candidate) => candidate.route === route && candidate.rect.x0 === sidewalkRect.x0)).toBe(
          true,
        );
        expect(rectContains(footprint, entry.x, entry.z)).toBe(true);
        expect(rectContains(frontage, entry.x, entry.z)).toBe(true);
      }
    }
  });

  it('shows all four composed empty treatments in the opening block', () => {
    const treatments = new Set<EmptyTreatment>(sitesOf(OPENING).map((site) => site.emptyTreatment));
    expect(treatments).toEqual(new Set(['planted-edge', 'pocket-court', 'noticeboard', 'service-yard']));
  });

  it('aligns the opening and extension seam without moving site anchors', () => {
    const seam = representativeSeam();
    expect(seam.west.area).toEqual(OPENING);
    expect(seam.east.area).toEqual(EXTENSION);
    expect(areaOffset(seam.east.area).x).toBe(PERIOD_X);

    const westLane = seam.west.routes.find((route) => route.id === 'primary-lane');
    const eastLane = seam.east.routes.find((route) => route.id === 'primary-lane');
    expect(westLane).toBeDefined();
    expect(eastLane).toBeDefined();
    expect(eastLane!.rect.z0).toBe(westLane!.rect.z0);
    expect(eastLane!.rect.z1).toBe(westLane!.rect.z1);
    expect(westLane!.rect.z0).toBe(2 * 4);
    expect(westLane!.rect.z1).toBe(2 * 4 + LANE);

    const westNorth = seam.west.routes.find((route) => route.id === 'north-street');
    const eastNorth = seam.east.routes.find((route) => route.id === 'north-street');
    expect(eastNorth!.rect).toEqual(westNorth!.rect);
    const westSouth = seam.west.routes.find((route) => route.id === 'south-street');
    const eastSouth = seam.east.routes.find((route) => route.id === 'south-street');
    expect(eastSouth!.rect).toEqual(westSouth!.rect);

    const crossing = seam.west.routes.find((route) => route.id === 'east-crossing');
    expect(crossing!.rect.x0).toBe(BLOCK_X);
    expect(crossing!.rect.x1).toBe(PERIOD_X);
    expect(crossing!.rect.z0).toBe(-STREET);
    expect(crossing!.rect.z1).toBe(BLOCK_Z + STREET);

    const westSite = seam.west.sites[5]!;
    const eastSite = seam.east.sites[5]!;
    expect(eastSite.facing).toBe(westSite.facing);
    expect(eastSite.approach).toEqual(westSite.approach);
    expect(eastSite.envelope).toEqual(westSite.envelope);
  });

  it('keeps landmark, focal point and permanent ambient mass outside site envelopes', () => {
    for (const area of [OPENING, EXTENSION]) {
      const composition = compositionForArea(area);
      expect(composition.sites).toHaveLength(16);
      for (const volume of composition.ambient) {
        for (const site of composition.sites) {
          expect(rectsOverlap(volume.footprint, site.envelope.footprint)).toBe(false);
          expect(rectsOverlap(volume.footprint, site.envelope.frontage)).toBe(false);
        }
        for (const sidewalk of composition.sidewalks) {
          expect(rectsOverlap(volume.footprint, sidewalk.rect)).toBe(false);
        }
      }
    }

    const opening = compositionForArea(OPENING);
    expect(opening.landmark?.kind).toBe('landmark');
    expect(opening.focalPoint?.kind).toBe('focal-point');
    expect(opening.ambient.some((volume) => volume.kind === 'workshop')).toBe(true);
    expect(opening.ambient.some((volume) => volume.kind === 'garden')).toBe(true);

    const extension = compositionForArea(EXTENSION);
    expect(extension.landmark).toBeNull();
    expect(extension.focalPoint).toBeNull();
    expect(extension.ambient.some((volume) => volume.kind === 'workshop')).toBe(true);
    expect(extension.ambient.some((volume) => volume.kind === 'market')).toBe(true);
    expect(extension.ambient.some((volume) => volume.kind === 'context')).toBe(true);
  });

  it('exposes an empty/occupied layer contract that preserves anchors', () => {
    const sites = sitesOf(OPENING);
    const empty = layersForSites(sites);
    expect(empty).toHaveLength(16);
    expect(new Set(empty.map((layer) => layer.siteKey)).size).toBe(16);
    for (const layer of empty) {
      const site = sites.find((candidate) => candidate.key === layer.siteKey);
      expect(site).toBeDefined();
      expect(layer.occupancy).toBe('empty');
      expect(layer.emptyTreatment).toBe(site!.emptyTreatment);
      expect(layer.building).toBeNull();
      expect(layer.placement).toEqual(placementForSite(site!));
    }

    const occupiedKeys = new Set([sites[0]!.key, sites[5]!.key]);
    const mixed = layersForSites(sites, occupiedKeys);
    for (const layer of mixed) {
      const site = sites.find((candidate) => candidate.key === layer.siteKey)!;
      const before = empty.find((candidate) => candidate.siteKey === layer.siteKey)!;
      expect(layer.placement).toEqual(before.placement);
      if (occupiedKeys.has(layer.siteKey)) {
        expect(layer.occupancy).toBe('occupied');
        expect(layer.emptyTreatment).toBeNull();
        expect(layer.building).toEqual(placementForSite(site));
      } else {
        expect(layer.occupancy).toBe('empty');
        expect(layer.emptyTreatment).toBe(site.emptyTreatment);
        expect(layer.building).toBeNull();
      }
    }

    expect(layersForSites(sites, occupiedKeys)).toEqual(mixed);
  });

  it('keeps the local template inside the public lane and street strips', () => {
    expect(SIDEWALK).toBeGreaterThan(0);
    expect(STREET).toBeGreaterThan(0);
    for (const area of [OPENING, EXTENSION]) {
      for (const site of sitesOf(area)) {
        for (const corner of [
          [site.envelope.footprint.x0, site.envelope.footprint.z0],
          [site.envelope.footprint.x1, site.envelope.footprint.z1],
        ] as const) {
          expect(corner[0]).toBeGreaterThanOrEqual(0);
          expect(corner[0]).toBeLessThanOrEqual(BLOCK_X);
          expect(corner[1]).toBeGreaterThanOrEqual(0);
          expect(corner[1]).toBeLessThanOrEqual(BLOCK_Z);
        }
      }
    }
  });

  it('groups every opening site into four composed public rooms', () => {
    const rooms = publicRoomsForArea(OPENING);
    expect(rooms).toHaveLength(4);
    expect(new Set(rooms.map((room) => room.id))).toEqual(
      new Set(['fountain-plaza', 'market-terrace', 'pocket-park', 'canal-promenade']),
    );

    const covered = rooms.flatMap((room) => room.siteKeys);
    expect(new Set(covered).size).toBe(16);
    for (const room of rooms) {
      expect(room.siteKeys).toHaveLength(4);
      expect(room.siteKeys).toContain(room.featureSiteKey);
      expect(rectContains(room.rect, room.rect.x0, room.rect.z0)).toBe(true);
      // Rooms stay out of the central lane strip between the two block plates.
      expect(room.rect.z0 === 0 || room.rect.z0 === 2 * 4 + LANE).toBe(true);
      expect(room.rect.z1 === 2 * 4 || room.rect.z1 === BLOCK_Z).toBe(true);
      for (const key of room.siteKeys) {
        const site = sitesOf(OPENING).find((candidate) => candidate.key === key);
        expect(site).toBeDefined();
        expect(site!.publicRoom).toBe(room.id);
        expect(rectContains(room.rect, site!.envelope.footprint.x0, site!.envelope.footprint.z0)).toBe(true);
        expect(rectContains(room.rect, site!.envelope.footprint.x1, site!.envelope.footprint.z1)).toBe(true);
      }
    }
  });

  it('keeps public room assignment deterministic and varied across areas', () => {
    for (const area of [OPENING, EXTENSION] as const) {
      for (const site of sitesOf(area)) {
        expect(site.publicRoom).toBe(publicRoomForSite(area, site.local[0], site.local[1]));
      }
      const rooms = publicRoomsForArea(area);
      expect(rooms).toHaveLength(4);
      expect(new Set(rooms.flatMap((room) => room.siteKeys)).size).toBe(16);
    }
    // The extension rotates the rooms, so the seam does not repeat the opening pattern.
    const opening = sitesOf(OPENING).map((site) => site.publicRoom);
    const extension = sitesOf(EXTENSION).map((site) => site.publicRoom);
    expect(extension).not.toEqual(opening);
    const shifted = sitesOf([2, 0]).map((site) => site.publicRoom);
    expect(shifted).not.toEqual(opening);
  });

  it('keeps the canal and railway outside every reserved envelope and approach', () => {
    const canal = canalStrip();
    const railway = railwayStrip();
    expect(canal.x0).toBe(BLOCK_X);
    expect(canal.x1).toBe(PERIOD_X);
    expect(railway.z0).toBe(-STREET);
    expect(railway.z1).toBe(0);

    for (const area of [OPENING, EXTENSION]) {
      for (const site of sitesOf(area)) {
        for (const strip of [canal, railway]) {
          expect(rectsOverlap(strip, site.envelope.footprint)).toBe(false);
          expect(rectsOverlap(strip, site.envelope.frontage)).toBe(false);
        }
        // The canal must not cover a street-level entry or sidewalk approach.
        expect(rectContains(canal, site.approach.entry.x, site.approach.entry.z)).toBe(false);
        expect(rectContains(canal, site.approach.sidewalk.x, site.approach.sidewalk.z)).toBe(false);
      }
      // The canal replaces the east crossing, so no sidewalk strip crosses it.
      for (const sidewalk of sidewalksForArea()) {
        expect(rectsOverlap(canal, sidewalk.rect)).toBe(false);
      }
    }
    // The viaduct is overhead: its piers sit in the north street, not on a
    // reservable envelope or its frontage (checked above).
    expect(railway.x0).toBeLessThan(0);
    expect(railway.x1).toBeGreaterThan(BLOCK_X);
  });

  it('keeps the continuous lane frontage out of the public rooms', () => {
    for (const area of [OPENING, EXTENSION]) {
      const composition = compositionForArea(area);
      for (const volume of composition.ambient) {
        for (const room of composition.publicRooms) {
          expect(rectsOverlap(volume.footprint, room.rect)).toBe(false);
        }
        // The lane frontage sits between the two lane sidewalks.
        expect(volume.footprint.z0).toBeGreaterThanOrEqual(2 * 4 + SIDEWALK - 0.01);
        expect(volume.footprint.z1).toBeLessThanOrEqual(2 * 4 + LANE - SIDEWALK + 0.01);
      }
      expect(composition.ambient.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('keeps every ambient volume outside all site surfaces, sidewalks and approaches', () => {
    const failures: string[] = [];
    for (const area of RENDERED_AREAS) {
      const composition = compositionForArea(area);
      for (const volume of composition.ambient) {
        for (const site of composition.sites) {
          if (rectsOverlap(volume.footprint, site.envelope.footprint)) {
            failures.push(`${volume.id} footprint ${site.key}`);
          }
          if (rectsOverlap(volume.footprint, site.envelope.frontage)) {
            failures.push(`${volume.id} frontage ${site.key}`);
          }
          if (rectContains(volume.footprint, site.approach.entry.x, site.approach.entry.z)) {
            failures.push(`${volume.id} entry ${site.key}`);
          }
          if (rectContains(volume.footprint, site.approach.sidewalk.x, site.approach.sidewalk.z)) {
            failures.push(`${volume.id} approach ${site.key}`);
          }
        }
        for (const sidewalk of composition.sidewalks) {
          if (rectsOverlap(volume.footprint, sidewalk.rect)) {
            failures.push(`${volume.id} ${sidewalk.id} ${area.join(',')}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('keeps canal, railway and greater-city volumes outside every world site surface and approach', () => {
    const volumes: { name: string; rect: Rect }[] = [
      { name: 'canal', rect: canalWorldRect() },
      ...railwayVolumeRects().map((r, index) => ({ name: `railway-${index}`, rect: r })),
      ...greaterCityVolumeRects().map((r, index) => ({ name: `greater-city-${index}`, rect: r })),
    ];
    const failures: string[] = [];
    for (const area of RENDERED_AREAS) {
      const off = areaOffset(area);
      const composition = compositionForArea(area);
      const sidewalks = composition.sidewalks.map((sidewalk) => ({
        id: sidewalk.id,
        rect: shiftedRect(sidewalk.rect, off),
      }));
      for (const site of composition.sites) {
        const footprint = shiftedRect(site.envelope.footprint, off);
        const frontage = shiftedRect(site.envelope.frontage, off);
        const entry = shiftedPoint(site.approach.entry, off);
        const approach = shiftedPoint(site.approach.sidewalk, off);
        for (const volume of volumes) {
          if (rectsOverlap(volume.rect, footprint)) failures.push(`${volume.name} footprint ${site.key}`);
          if (rectsOverlap(volume.rect, frontage)) failures.push(`${volume.name} frontage ${site.key}`);
          if (rectContains(volume.rect, entry.x, entry.z)) failures.push(`${volume.name} entry ${site.key}`);
          if (rectContains(volume.rect, approach.x, approach.z)) failures.push(`${volume.name} approach ${site.key}`);
          for (const sidewalk of sidewalks) {
            if (rectsOverlap(volume.rect, sidewalk.rect)) failures.push(`${volume.name} ${sidewalk.id} ${site.key}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
