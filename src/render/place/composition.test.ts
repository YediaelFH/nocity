/**
 * Composition invariants for the visual-reset opening.
 *
 * The camera projection helpers below mirror `src/render/cameraRig.ts`
 * (fovFor, minPitchFor, forward/right/up, 1366x768 aspect) so the anchors are
 * checked against the real rig maths rather than a second opinion.
 */
import { describe, expect, it } from 'vitest';
import type { PlaceCameraAnchor, PlaceComposition, PlacePoint, PlacePropKind } from './contract';
import { buildPlaceComposition, PLACE_FIXTURE_SITES } from './composition';
import { canalWaterQuads } from './ground';
import {
  ambientForArea,
  areaOffset,
  publicRoomsForArea,
  rectContains,
  rectsOverlap,
  sitesForArea,
} from '../reservedSites';
import type { AreaAddress, Rect } from '../reservedSites';

const D2R = Math.PI / 180;
const ASPECT = 1366 / 768;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Vertical FOV in degrees for a camera at `distance` (cameraRig.fovFor). */
function fovFor(distance: number): number {
  return 40 + (18 - 40) * smoothstep(8, 60, distance);
}

/** Lowest pitch the rig allows at `distance` (cameraRig.minPitchFor). */
function minPitchFor(distance: number): number {
  return 10 + 10 * smoothstep(12, 45, distance);
}

interface Pose {
  camera: { x: number; y: number; z: number };
  forward: { x: number; y: number; z: number };
  right: { x: number; y: number; z: number };
  up: { x: number; y: number; z: number };
  project(px: number, py: number, pz: number): { x: number; y: number; depth: number };
}

/** The orbit rig pose for an anchor, with an NDC projector. */
function pose(anchor: PlaceCameraAnchor): Pose {
  const yaw = anchor.yaw * D2R;
  const pitch = anchor.pitch * D2R;
  const [tx, ty, tz] = anchor.target;
  const camera = {
    x: tx + anchor.distance * Math.sin(yaw) * Math.cos(pitch),
    y: ty + anchor.distance * Math.sin(pitch),
    z: tz + anchor.distance * Math.cos(yaw) * Math.cos(pitch),
  };
  const forward = { x: -Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const tan = Math.tan((fovFor(anchor.distance) * D2R) / 2);
  const project = (px: number, py: number, pz: number): { x: number; y: number; depth: number } => {
    const vx = px - camera.x;
    const vy = py - camera.y;
    const vz = pz - camera.z;
    const depth = vx * forward.x + vy * forward.y + vz * forward.z;
    const r = vx * right.x + vy * right.y + vz * right.z;
    const u = vx * up.x + vy * up.y + vz * up.z;
    return { x: r / depth / (tan * ASPECT), y: u / depth / tan, depth };
  };
  return { camera, forward, right, up, project };
}

const WORLD_BOUNDS = { x0: -40, x1: 40, z0: -20, z1: 45 };
const AREAS = [
  [0, 0],
  [1, 0],
] as const;

function worldRects(kind: 'footprint' | 'frontage' | 'sidewalk'): Rect[] {
  const out: Rect[] = [];
  for (const area of AREAS) {
    const offset = areaOffset(area);
    for (const site of sitesForArea(area)) {
      const rect =
        kind === 'footprint'
          ? site.envelope.footprint
          : kind === 'frontage'
            ? site.envelope.frontage
            : site.approach.sidewalkRect;
      out.push({ x0: rect.x0 + offset.x, z0: rect.z0 + offset.z, x1: rect.x1 + offset.x, z1: rect.z1 + offset.z });
    }
  }
  return out;
}

function entryPoints(): PlacePoint[] {
  const out: PlacePoint[] = [];
  for (const area of AREAS) {
    const offset = areaOffset(area);
    for (const site of sitesForArea(area)) {
      out.push({ x: site.approach.entry.x + offset.x, z: site.approach.entry.z + offset.z });
      out.push({ x: site.approach.sidewalk.x + offset.x, z: site.approach.sidewalk.z + offset.z });
    }
  }
  return out;
}

/** True when `(x, z)` is inside one of the canal water quads. */
function inWater(composition: PlaceComposition, x: number, z: number): boolean {
  return canalWaterQuads(composition.canal).some((quad) => {
    let inside = false;
    for (let i = 0, j = quad.length - 1; i < quad.length; j = i++) {
      const a = quad[i];
      const b = quad[j];
      if (a === undefined || b === undefined) continue;
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  });
}

/** Deck rects where only a lamp-post, bollard or planter may stand. */
function deckRects(composition: PlaceComposition): Rect[] {
  return composition.ground.crossings.map((crossing) => ({
    x0: crossing.x0,
    z0: crossing.z0,
    x1: crossing.x1,
    z1: crossing.z1,
  }));
}

/** Euclidean distance from a point to an axis-aligned rect (0 when inside). */
function rectDistance(rect: Rect, x: number, z: number): number {
  const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
  const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
  return Math.hypot(dx, dz);
}

/** World-space ambient volume footprints for the given areas. */
function ambientWorldRects(areas: readonly AreaAddress[]): Rect[] {
  const out: Rect[] = [];
  for (const area of areas) {
    const offset = areaOffset(area);
    for (const volume of ambientForArea(area)) {
      out.push({
        x0: volume.footprint.x0 + offset.x,
        z0: volume.footprint.z0 + offset.z,
        x1: volume.footprint.x1 + offset.x,
        z1: volume.footprint.z1 + offset.z,
      });
    }
  }
  return out;
}

/** World-space buildable site footprints for the given areas. */
function siteWorldFootprints(areas: readonly AreaAddress[]): Rect[] {
  const out: Rect[] = [];
  for (const area of areas) {
    const offset = areaOffset(area);
    for (const site of sitesForArea(area)) {
      const footprint = site.envelope.footprint;
      out.push({
        x0: footprint.x0 + offset.x,
        z0: footprint.z0 + offset.z,
        x1: footprint.x1 + offset.x,
        z1: footprint.z1 + offset.z,
      });
    }
  }
  return out;
}

/** The two permanent fixture buildings the integration places (café, apartment). */
function fixtureFootprints(): Rect[] {
  const sites = sitesForArea([0, 0]);
  return Object.values(PLACE_FIXTURE_SITES).flatMap((key) => {
    const site = sites.find((candidate) => candidate.key === key);
    if (site === undefined) return [];
    const footprint = site.envelope.footprint;
    return [{ x0: footprint.x0, z0: footprint.z0, x1: footprint.x1, z1: footprint.z1 }];
  });
}

function walkNumbers(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => walkNumbers(entry, `${path}[${index}]`, out));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) walkNumbers(entry, `${path}.${key}`, out);
  }
}

describe('place composition', () => {
  const composition = buildPlaceComposition();

  it('is deterministic and finite', () => {
    expect(buildPlaceComposition()).toEqual(buildPlaceComposition());
    const bad: string[] = [];
    walkNumbers(composition, 'composition', bad);
    expect(bad).toEqual([]);
  });

  it('has seven distinct, plausible anchors', () => {
    const ids = ['overview', 'street', 'plaza', 'canal', 'cafe', 'apartment', 'landmark'] as const;
    for (const id of ids) {
      const anchor = composition.anchors[id];
      expect(anchor).toBeDefined();
      expect(anchor.pitch).toBeGreaterThanOrEqual(10);
      expect(anchor.pitch).toBeLessThanOrEqual(45);
      expect(anchor.distance).toBeGreaterThanOrEqual(12);
      expect(anchor.distance).toBeLessThanOrEqual(90);
      // The rig clamps pitch; every anchor must already sit above the clamp.
      expect(anchor.pitch).toBeGreaterThanOrEqual(minPitchFor(anchor.distance) - 1e-9);
      expect(anchor.target.every((value) => Number.isFinite(value))).toBe(true);
    }
    const poses = ids.map((id) => JSON.stringify(composition.anchors[id]));
    expect(new Set(poses).size).toBe(ids.length);
  });

  it('overview: canal right third, landmark upper third, viaduct out of the central third', () => {
    const anchor = composition.anchors.overview;
    expect(anchor.yaw).toBeGreaterThanOrEqual(15);
    expect(anchor.yaw).toBeLessThanOrEqual(30);
    expect(anchor.pitch).toBeGreaterThanOrEqual(24);
    expect(anchor.pitch).toBeLessThanOrEqual(30);
    expect(anchor.distance).toBeGreaterThanOrEqual(54);
    expect(anchor.distance).toBeLessThanOrEqual(64);
    const view = pose(anchor);

    // The canal runs through the right third at both ends of the visible run.
    const canalXAt = (z: number): number => {
      const points = composition.canal.points;
      for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (a === undefined || b === undefined) continue;
        if (z >= Math.min(a.z, b.z) && z <= Math.max(a.z, b.z)) {
          const t = (z - a.z) / (b.z - a.z);
          return a.x + (b.x - a.x) * t;
        }
      }
      return points[0]?.x ?? 0;
    };
    for (const z of [15, -6]) {
      expect(view.project(canalXAt(z), -0.35, z).x).toBeGreaterThanOrEqual(0.15);
    }

    const crown = view.project(8.5, 12.6, 11);
    expect(crown.y).toBeGreaterThanOrEqual(0.15);
    expect(crown.y).toBeLessThanOrEqual(0.92);
    expect(crown.x).toBeGreaterThanOrEqual(-0.3);
    expect(crown.x).toBeLessThanOrEqual(0.4);
    expect(view.project(8.5, 0.5, 11).y).toBeLessThan(0.25);

    // The railway band is high in the frame and stays behind the north frontage.
    expect(view.project(8, 3.8, -6.3).y).toBeGreaterThan(0.3);
    for (const point of composition.railway.points) {
      expect(point.z).toBeLessThan(0);
    }
  });

  it('street: shopfronts across the plaza from the extension lane void', () => {
    const anchor = composition.anchors.street;
    const view = pose(anchor);
    expect(anchor.distance).toBeGreaterThanOrEqual(28);
    expect(anchor.distance).toBeLessThanOrEqual(38);
    expect(anchor.pitch).toBeGreaterThanOrEqual(12);
    expect(anchor.pitch).toBeLessThanOrEqual(20);
    expect(view.camera.y).toBeLessThanOrEqual(13);
    // Four row-2 shopfronts face the plaza; at least three must be framed.
    const storefronts: PlacePoint[] = [
      { x: 2, z: 17 },
      { x: 6, z: 17 },
      { x: 10, z: 17 },
      { x: 14, z: 17 },
    ];
    const visible = storefronts.filter((site) => {
      const projected = view.project(site.x, 2.5, site.z);
      return projected.depth > 0 && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1;
    });
    expect(visible.length).toBeGreaterThanOrEqual(3);
    // The camera must stand in a lane void, clear of permanent masses.
    const camera = { x: view.camera.x, z: view.camera.z };
    const permanent = [
      ...ambientWorldRects([
        [0, 0],
        [1, 0],
        [0, 1],
      ]),
      ...siteWorldFootprints([
        [0, 0],
        [1, 0],
        [0, 1],
      ]),
    ];
    const problems = permanent
      .filter((rect) => rectDistance(rect, camera.x, camera.z) < 1)
      .map((rect) => `street camera too close to ${JSON.stringify(rect)}`);
    expect(problems).toEqual([]);
  });

  it('plaza: fountain foreground, market hall and tower body behind', () => {
    const view = pose(composition.anchors.plaza);
    // The plaza shot is human-height, not a second overview; the crown belongs to the landmark anchor.
    expect(view.camera.y).toBeLessThanOrEqual(5);
    const fountain = view.project(6, 0.4, 19.45);
    expect(Math.abs(fountain.x)).toBeLessThanOrEqual(0.35);
    expect(fountain.y).toBeLessThanOrEqual(0.05);
    const market = view.project(11, 3.5, 11.5);
    expect(market.y).toBeGreaterThanOrEqual(-0.1);
    expect(market.y).toBeLessThanOrEqual(0.7);
    const towerBody = view.project(8.5, 6, 11);
    expect(towerBody.y).toBeGreaterThanOrEqual(0.2);
    expect(towerBody.y).toBeLessThanOrEqual(0.9);
  });

  it('canal: low and along the water, not a top-down rectangle', () => {
    const anchor = composition.anchors.canal;
    const view = pose(anchor);
    expect(view.camera.y).toBeLessThanOrEqual(4);
    expect(anchor.pitch).toBeLessThanOrEqual(14);
    expect(anchor.distance).toBeGreaterThanOrEqual(12);
    expect(anchor.distance).toBeLessThanOrEqual(20);
    // Looking along the canal: the view direction is within 25 degrees of north/south.
    const alongZ = Math.abs(Math.cos((anchor.yaw * Math.PI) / 180));
    expect(alongZ).toBeGreaterThan(0.9);
    // Water is in the near frame, not a screen-wide band.
    const near = view.project(20.2, -0.35, 24);
    expect(near.depth).toBeGreaterThan(0);
    expect(Math.abs(near.x)).toBeLessThan(0.8);
  });

  it('cafe and apartment: close enough, from the front side', () => {
    for (const id of ['cafe', 'apartment'] as const) {
      const anchor = composition.anchors[id];
      expect(anchor.distance).toBeGreaterThanOrEqual(15);
      expect(anchor.distance).toBeLessThanOrEqual(25);
      expect(anchor.pitch).toBeGreaterThanOrEqual(10);
      expect(anchor.pitch).toBeLessThanOrEqual(25);
      const view = pose(anchor);
      // Both fixture sites face south (front at z 8), so the camera must be south of the target.
      const frontDot = (view.camera.z - anchor.target[2]) * 1;
      expect(frontDot).toBeGreaterThan(0);
      // The camera stays out of the row-1 building volumes.
      expect(view.camera.z).toBeGreaterThan(8);
    }
    expect(PLACE_FIXTURE_SITES).toEqual({ cafe: '0:0:0:1', apartment: '0:0:3:1' });
    const sites = sitesForArea([0, 0]);
    const cafeSite = sites.find((site) => site.key === PLACE_FIXTURE_SITES.cafe);
    const apartmentSite = sites.find((site) => site.key === PLACE_FIXTURE_SITES.apartment);
    expect(cafeSite).toBeDefined();
    expect(apartmentSite).toBeDefined();
    if (cafeSite === undefined || apartmentSite === undefined) return;
    // The anchor targets sit on the fixture footprints the integration uses.
    const cafeTarget = composition.anchors.cafe.target;
    const apartmentTarget = composition.anchors.apartment.target;
    // The targets sit on the facade line of the fixture sites, on the public side.
    for (const [site, target] of [
      [cafeSite, cafeTarget],
      [apartmentSite, apartmentTarget],
    ] as const) {
      const footprint = site.envelope.footprint;
      expect(target[0]).toBeGreaterThanOrEqual(footprint.x0);
      expect(target[0]).toBeLessThanOrEqual(footprint.x1);
      expect(target[2]).toBeGreaterThanOrEqual(footprint.z1);
      expect(target[2]).toBeLessThanOrEqual(footprint.z1 + 1.8);
    }
    expect(cafeSite.approach.front).toEqual({ x: 0, z: 1 });
    expect(apartmentSite.approach.front).toEqual({ x: 0, z: 1 });
  });

  it('landmark: looks up from the plaza with the crown in frame', () => {
    const anchor = composition.anchors.landmark;
    expect(anchor.distance).toBeGreaterThanOrEqual(18);
    expect(anchor.distance).toBeLessThanOrEqual(28);
    expect(anchor.pitch).toBeGreaterThanOrEqual(10);
    expect(anchor.pitch).toBeLessThanOrEqual(16);
    const view = pose(anchor);
    expect(view.camera.y).toBeLessThan(13);
    const crown = view.project(8.5, 12.6, 11);
    expect(crown.depth).toBeGreaterThan(0);
    expect(Math.abs(crown.x)).toBeLessThan(1);
    expect(Math.abs(crown.y)).toBeLessThan(1);
  });

  it('anchor cameras clear permanent volumes', () => {
    // Ambient masses and the two fixture buildings are permanent; empty reserved
    // sites carry no geometry at zero notes, so the café/plaza cameras may stand
    // over them by design. Every anchor still has to sit clear of what is built.
    const areas: AreaAddress[] = [];
    for (let a = -2; a <= 2; a++) {
      for (let b = -1; b <= 1; b++) areas.push([a, b]);
    }
    const ambient = ambientWorldRects(areas);
    const fixtures = fixtureFootprints();
    expect(fixtures).toHaveLength(2);
    const ids = ['overview', 'street', 'plaza', 'canal', 'cafe', 'apartment', 'landmark'] as const;
    const problems: string[] = [];
    for (const id of ids) {
      const anchor = composition.anchors[id];
      const view = pose(anchor);
      for (const rect of ambient) {
        const distance = rectDistance(rect, view.camera.x, view.camera.z);
        if (distance < 1) problems.push(`${id} is ${distance.toFixed(2)} from an ambient volume`);
      }
      if (id === 'cafe' || id === 'apartment') {
        for (const rect of fixtures) {
          const distance = rectDistance(rect, view.camera.x, view.camera.z);
          if (distance < 1) problems.push(`${id} is ${distance.toFixed(2)} from a fixture building`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('canal plan is designed, not a straight green line', () => {
    const canal = composition.canal;
    expect(canal.points.length).toBeGreaterThanOrEqual(6);
    expect(canal.widths.length).toBe(canal.points.length - 1);
    expect(canal.waterY).toBe(-0.35);
    expect(canal.bankWidth).toBeGreaterThanOrEqual(0.8);
    expect(canal.bankWidth).toBeLessThanOrEqual(1.1);
    expect(canal.promenadeWidth).toBeGreaterThanOrEqual(2);
    expect(canal.promenadeWidth).toBeLessThanOrEqual(2.6);
    for (const width of canal.widths) {
      expect(width).toBeGreaterThanOrEqual(3.2);
      expect(width).toBeLessThanOrEqual(4.6);
    }
    expect(Math.max(...canal.widths) - Math.min(...canal.widths)).toBeGreaterThanOrEqual(0.4);
    const xs = canal.points.map((point) => point.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(0.4);
    expect(canal.points[0]?.z).toBeLessThanOrEqual(-29);
    const last = canal.points[canal.points.length - 1];
    expect(last?.z).toBeGreaterThanOrEqual(44);

    expect(canal.bridges.length).toBeGreaterThanOrEqual(2);
    expect(canal.bridges.length).toBeGreaterThanOrEqual(3);
    expect(new Set(canal.bridges.map((bridge) => bridge.at)).size).toBe(canal.bridges.length);
    for (const bridge of canal.bridges) {
      expect(bridge.at).toBeGreaterThan(0);
      expect(bridge.at).toBeLessThan(1);
      expect(bridge.deckY).toBeGreaterThanOrEqual(0.35);
      expect(bridge.deckY).toBeLessThanOrEqual(0.8);
      expect(bridge.width).toBeGreaterThanOrEqual(7);
    }
    // The bridges land on the north street, the lane and the south street.
    const bridgeZ = canal.bridges.map((bridge) => {
      const at = bridge.at;
      const segment = Math.min(canal.widths.length - 1, Math.floor(at * canal.widths.length));
      const a = canal.points[segment];
      const b = canal.points[segment + 1];
      const local = at * canal.widths.length - segment;
      return (a?.z ?? 0) + ((b?.z ?? 0) - (a?.z ?? 0)) * local;
    });
    expect(bridgeZ[0]).toBeCloseTo(-3.5, 1);
    expect(bridgeZ[1]).toBeCloseTo(12.5, 1);
    expect(bridgeZ[2]).toBeCloseTo(28.5, 1);

    expect(canal.steppedBanks.length).toBeGreaterThanOrEqual(2);
    expect(canal.moorings.length).toBeGreaterThanOrEqual(2);
    for (const index of [...canal.steppedBanks, ...canal.moorings]) {
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(canal.widths.length);
    }
  });

  it('canal and railway clear every site footprint, frontage, entry and sidewalk', () => {
    const footprints = worldRects('footprint');
    const frontages = worldRects('frontage');
    const sidewalks = worldRects('sidewalk');
    const points = entryPoints();
    const canal = composition.canal;

    const samples: PlacePoint[] = [];
    for (let i = 0; i + 1 < canal.points.length; i++) {
      const a = canal.points[i];
      const b = canal.points[i + 1];
      const width = canal.widths[i];
      if (a === undefined || b === undefined || width === undefined) continue;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const nx = -(b.z - a.z) / length;
      const nz = (b.x - a.x) / length;
      for (let step = 0; step <= 25; step++) {
        const t = step / 25;
        const cx = a.x + (b.x - a.x) * t;
        const cz = a.z + (b.z - a.z) * t;
        for (const offset of [-width / 2, width / 2, -(width / 2 + canal.bankWidth), width / 2 + canal.bankWidth]) {
          samples.push({ x: cx + nx * offset, z: cz + nz * offset });
        }
      }
    }
    const barred = [...footprints, ...frontages, ...sidewalks];
    const problems: string[] = [];
    for (const sample of samples) {
      for (const rect of barred) {
        if (rectContains(rect, sample.x, sample.z)) {
          problems.push(`canal water/bank at ${sample.x.toFixed(2)},${sample.z.toFixed(2)}`);
        }
      }
      for (const point of points) {
        if (Math.hypot(point.x - sample.x, point.z - sample.z) <= 1e-6) {
          problems.push(`canal water/bank on entry ${point.x.toFixed(2)},${point.z.toFixed(2)}`);
        }
      }
    }

    const railway = composition.railway;
    for (let i = 0; i + 1 < railway.points.length; i++) {
      const a = railway.points[i];
      const b = railway.points[i + 1];
      if (a === undefined || b === undefined) continue;
      for (let step = 0; step <= 40; step++) {
        const t = step / 40;
        const cx = a.x + (b.x - a.x) * t;
        const cz = a.z + (b.z - a.z) * t;
        for (const offset of [-railway.width / 2, railway.width / 2, railway.width / 2 + 0.37]) {
          const z = cz + offset;
          for (const rect of barred) {
            if (rectContains(rect, cx, z)) problems.push(`railway at ${cx.toFixed(2)},${z.toFixed(2)}`);
          }
          for (const point of points) {
            if (Math.hypot(point.x - cx, point.z - z) <= 1e-6) {
              problems.push(`railway on entry ${point.x.toFixed(2)},${point.z.toFixed(2)}`);
            }
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('railway plan stays behind the north frontage and low enough', () => {
    const railway = composition.railway;
    expect(railway.points.length).toBeGreaterThanOrEqual(2);
    expect(railway.width).toBeGreaterThanOrEqual(2.2);
    expect(railway.width).toBeLessThanOrEqual(2.6);
    expect(railway.deckY).toBeGreaterThanOrEqual(3.4);
    expect(railway.deckY).toBeLessThanOrEqual(4.0);
    expect(railway.pierEvery).toBeGreaterThanOrEqual(6);
    expect(railway.pierEvery).toBeLessThanOrEqual(8);
    expect(railway.wallHeight).toBeGreaterThanOrEqual(0.7);
    expect(railway.wallHeight).toBeLessThanOrEqual(1.0);
    expect(railway.trainAt).toBeGreaterThanOrEqual(0.65);
    expect(railway.trainAt).toBeLessThanOrEqual(0.8);
    for (const point of railway.points) {
      expect(point.z - railway.width / 2).toBeGreaterThanOrEqual(-7.5);
      expect(point.z + railway.width / 2).toBeLessThanOrEqual(-5);
    }
  });

  it('paving, features and seeds stay in the world bounds', () => {
    const within = (x: number, z: number): boolean =>
      x >= WORLD_BOUNDS.x0 && x <= WORLD_BOUNDS.x1 && z >= WORLD_BOUNDS.z0 && z <= WORLD_BOUNDS.z1;
    for (const patch of composition.ground.patches) {
      expect(within(patch.x0, patch.z0) && within(patch.x1, patch.z1)).toBe(true);
      expect(patch.x0).toBeLessThan(patch.x1);
      expect(patch.z0).toBeLessThan(patch.z1);
    }
    for (const feature of composition.ground.features) {
      expect(within(feature.x, feature.z)).toBe(true);
      expect(feature.radius).toBeGreaterThan(0);
      expect(feature.radius).toBeLessThanOrEqual(2.5);
    }
    for (const crossing of composition.ground.crossings) {
      expect(within(crossing.x0, crossing.z0) && within(crossing.x1, crossing.z1)).toBe(true);
    }
    for (const seed of [...composition.props, ...composition.vegetation]) {
      expect(within(seed.x, seed.z)).toBe(true);
    }
  });

  it('no two overlapping paving patches share a surface height', () => {
    const patches = composition.ground.patches;
    const problems: string[] = [];
    for (let i = 0; i < patches.length; i++) {
      for (let j = i + 1; j < patches.length; j++) {
        const a = patches[i];
        const b = patches[j];
        if (a === undefined || b === undefined) continue;
        const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const overlapZ = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
        if (overlapX <= 0 || overlapZ <= 0) continue;
        const delta = Math.abs((a.lift ?? 0) - (b.lift ?? 0));
        if (delta < 0.005) problems.push(`${a.id} and ${b.id} are coplanar (${delta})`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('seed counts, yaw and scale follow the brief', () => {
    const { props, vegetation } = composition;
    expect(props.length).toBeGreaterThanOrEqual(90);
    expect(props.length).toBeLessThanOrEqual(120);
    expect(vegetation.length).toBeGreaterThanOrEqual(32);
    expect(vegetation.length).toBeLessThanOrEqual(48);
    for (const seed of [...props, ...vegetation]) {
      expect(seed.scale).toBeGreaterThanOrEqual(0.7);
      expect(seed.scale).toBeLessThanOrEqual(1.7);
      expect(seed.yaw % 15).toBeCloseTo(0, 9);
      expect(seed.id.length).toBeGreaterThan(0);
      const finite = Number.isFinite(seed.x) && Number.isFinite(seed.z) && Number.isFinite(seed.scale);
      expect(finite).toBe(true);
    }
    // At least six large canopy trees frame the overview edges.
    const canopy = vegetation.filter(
      (seed) => seed.kind === 'tree' && seed.scale >= 1.4 && seed.z >= 22 && seed.z <= 38,
    );
    expect(canopy.length).toBeGreaterThanOrEqual(6);
    expect(canopy.length).toBeLessThanOrEqual(10);
  });

  it('no prop or vegetation stands in water, in a site footprint or on a deck', () => {
    const footprints = worldRects('footprint');
    const decks = deckRects(composition);
    const deckSafe: ReadonlySet<PlacePropKind> = new Set(['lamp-post', 'bollard', 'planter']);
    const problems: string[] = [];
    const checkProp = (seed: { id: string; x: number; z: number; kind: PlacePropKind }, label: string): void => {
      if (inWater(composition, seed.x, seed.z)) problems.push(`${label} ${seed.id} in water`);
      if (footprints.some((rect) => rectContains(rect, seed.x, seed.z)))
        problems.push(`${label} ${seed.id} in footprint`);
      if (!deckSafe.has(seed.kind) && decks.some((rect) => rectContains(rect, seed.x, seed.z))) {
        problems.push(`${label} ${seed.id} on a deck`);
      }
    };
    for (const seed of composition.props) {
      checkProp(seed, 'prop');
      const to = seed.to;
      if (to !== undefined) {
        if (inWater(composition, to.x, to.z)) problems.push(`prop ${seed.id} endpoint in water`);
        if (footprints.some((rect) => rectContains(rect, to.x, to.z))) {
          problems.push(`prop ${seed.id} endpoint in footprint`);
        }
      }
    }
    for (const seed of composition.vegetation) {
      if (inWater(composition, seed.x, seed.z)) problems.push(`vegetation ${seed.id} in water`);
      if (footprints.some((rect) => rectContains(rect, seed.x, seed.z))) {
        problems.push(`vegetation ${seed.id} in footprint`);
      }
      if (decks.some((rect) => rectContains(rect, seed.x, seed.z))) problems.push(`vegetation ${seed.id} on a deck`);
    }
    // Vines live only against building edges, inside a frontage strip.
    const frontages = worldRects('frontage');
    for (const vine of composition.vegetation.filter((seed) => seed.kind === 'vine')) {
      if (!frontages.some((rect) => rectContains(rect, vine.x, vine.z))) problems.push(`vine ${vine.id} off frontage`);
    }
    expect(problems).toEqual([]);
  });

  it('covers the opening and gives every room a feature', () => {
    const patches = composition.ground.patches;
    expect(patches.length).toBeGreaterThan(0);
    const kinds = new Set(patches.map((patch) => patch.kind));
    for (const kind of ['street', 'sidewalk', 'lane', 'plaza', 'promenade', 'courtyard', 'towpath', 'crossing']) {
      expect(kinds.has(kind as never)).toBe(true);
    }
    const covered = (x: number, z: number): boolean =>
      patches.some(
        (patch) => x >= patch.x0 - 1e-9 && x <= patch.x1 + 1e-9 && z >= patch.z0 - 1e-9 && z <= patch.z1 + 1e-9,
      );
    const gaps: string[] = [];
    for (let x = 0; x <= 16; x += 0.25) {
      for (let z = 0; z <= 25; z += 0.25) {
        if (!covered(x, z)) gaps.push(`${x.toFixed(2)},${z.toFixed(2)}`);
      }
    }
    expect(gaps).toEqual([]);

    const sites = sitesForArea([0, 0]);
    const rooms = publicRoomsForArea([0, 0]);
    expect(rooms.length).toBe(4);
    for (const room of rooms) {
      const members = sites.filter((site) => room.siteKeys.includes(site.key));
      const feature = composition.ground.features.find((seed) =>
        members.some((site) => rectContains(site.envelope.footprint, seed.x, seed.z)),
      );
      expect(feature, `room ${room.id} needs a feature`).toBeDefined();
    }
    // Every feature sits inside some empty site footprint (removed on occupancy).
    for (const feature of composition.ground.features) {
      expect(sites.some((site) => rectContains(site.envelope.footprint, feature.x, feature.z))).toBe(true);
    }
  });

  it('keeps the crossing decks clear of the site rows', () => {
    const footprints = worldRects('footprint');
    const frontages = worldRects('frontage');
    for (const crossing of composition.ground.crossings) {
      const rect: Rect = { x0: crossing.x0, z0: crossing.z0, x1: crossing.x1, z1: crossing.z1 };
      for (const other of [...footprints, ...frontages]) expect(rectsOverlap(rect, other)).toBe(false);
    }
  });
});
