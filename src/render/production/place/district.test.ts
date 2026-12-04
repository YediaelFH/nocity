/**
 * Deterministic plan invariants for the composition seam.
 *
 * Pure data only: no PlayCanvas and no DOM. These tests pin the contract shape
 * (`PlacePlan`), the 12-site variety, street connectivity, the three public
 * rooms, background closure, seams, anchors, and the canal corridor.
 */
import { describe, expect, it } from 'vitest';
import { GAMEPLAY, TOPDOWN, anchorFromPose } from '../contract';
import type { BuildingSpec, CameraAnchor, PlacePlan, PublicSpaceSpec } from '../contract';
import { DISTRICT, buildPlacePlan } from './district';

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const EPS = 1e-6;

function buildingRect(building: BuildingSpec): Rect {
  return {
    x0: building.x - building.width / 2,
    z0: building.z - building.depth / 2,
    x1: building.x + building.width / 2,
    z1: building.z + building.depth / 2,
  };
}

function roomRect(room: PublicSpaceSpec): Rect {
  return { x0: room.x0, z0: room.z0, x1: room.x1, z1: room.z1 };
}

/** Strict area overlap; touching edges are allowed. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 - EPS && a.x1 > b.x0 + EPS && a.z0 < b.z1 - EPS && a.z1 > b.z0 + EPS;
}

/** Area overlap or shared edge/corner. */
function touches(a: Rect, b: Rect): boolean {
  return a.x0 <= b.x1 + EPS && a.x1 >= b.x0 - EPS && a.z0 <= b.z1 + EPS && a.z1 >= b.z0 - EPS;
}

function containsPoint(rect: Rect, x: number, z: number): boolean {
  return x >= rect.x0 - EPS && x <= rect.x1 + EPS && z >= rect.z0 - EPS && z <= rect.z1 + EPS;
}

type Poly = readonly { x: number; z: number }[];

/** Separating-axis overlap between a convex footprint polygon and a rect. */
function polygonIntersectsRect(poly: Poly, rect: Rect): boolean {
  const corners = [
    { x: rect.x0, z: rect.z0 },
    { x: rect.x1, z: rect.z0 },
    { x: rect.x1, z: rect.z1 },
    { x: rect.x0, z: rect.z1 },
  ];
  const axes: { x: number; z: number }[] = [
    { x: 1, z: 0 },
    { x: 0, z: 1 },
  ];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const normal = { x: -(b.z - a.z), z: b.x - a.x };
    if (Math.hypot(normal.x, normal.z) > EPS) axes.push(normal);
  }
  for (const axis of axes) {
    let polyMin = Number.POSITIVE_INFINITY;
    let polyMax = Number.NEGATIVE_INFINITY;
    let rectMin = Number.POSITIVE_INFINITY;
    let rectMax = Number.NEGATIVE_INFINITY;
    for (const point of poly) {
      const value = point.x * axis.x + point.z * axis.z;
      polyMin = Math.min(polyMin, value);
      polyMax = Math.max(polyMax, value);
    }
    for (const point of corners) {
      const value = point.x * axis.x + point.z * axis.z;
      rectMin = Math.min(rectMin, value);
      rectMax = Math.max(rectMax, value);
    }
    if (polyMax <= rectMin + EPS || rectMax <= polyMin + EPS) return false;
  }
  return true;
}

interface SegmentFrame {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  nx: number;
  nz: number;
}

/** Per-segment water footprint frames, independent of the mesh builder. */
function canalSegments(plan: PlacePlan, inflate = 0): SegmentFrame[] {
  const out: SegmentFrame[] = [];
  for (let i = 0; i + 1 < plan.canal.points.length; i++) {
    const a = plan.canal.points[i]!;
    const b = plan.canal.points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (!(length > 0)) continue;
    out.push({
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      half: (plan.canal.widths[i] ?? plan.canal.widths[0] ?? 3.2) / 2 + inflate,
      nx: -(b.z - a.z) / length,
      nz: (b.x - a.x) / length,
    });
  }
  return out;
}

function segmentPolygon(segment: SegmentFrame, width: number): Poly {
  return [
    { x: segment.ax + segment.nx * width, z: segment.az + segment.nz * width },
    { x: segment.bx + segment.nx * width, z: segment.bz + segment.nz * width },
    { x: segment.bx - segment.nx * width, z: segment.bz - segment.nz * width },
    { x: segment.ax - segment.nx * width, z: segment.az - segment.nz * width },
  ];
}

/** Walk a fraction of the total centreline length; inverse of the plan's `at`. */
function pointAtFraction(plan: PlacePlan, fraction: number): { x: number; z: number } {
  const points = plan.canal.points;
  const total = points.reduce((sum, point, index) => {
    if (index === 0) return sum;
    const prev = points[index - 1]!;
    return sum + Math.hypot(point.x - prev.x, point.z - prev.z);
  }, 0);
  let walked = fraction * total;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (walked <= length + EPS) {
      const t = Math.min(1, Math.max(0, walked / length));
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    walked -= length;
  }
  return { ...points[points.length - 1]! };
}

function eyeOf(anchor: CameraAnchor): [number, number, number] {
  const yaw = (anchor.yaw * Math.PI) / 180;
  const pitch = (anchor.pitch * Math.PI) / 180;
  return [
    anchor.target[0] + anchor.distance * Math.sin(yaw) * Math.cos(pitch),
    anchor.target[1] + anchor.distance * Math.sin(pitch),
    anchor.target[2] + anchor.distance * Math.cos(yaw) * Math.cos(pitch),
  ];
}

/** Connected component containing the primary street, over patches + rooms. */
function mainComponent(plan: PlacePlan): Set<string> {
  const nodes = [
    ...plan.ground.patches.map((patch) => ({ id: patch.id, rect: patch as Rect })),
    ...plan.publicSpaces.map((room) => ({ id: room.id, rect: roomRect(room) })),
  ];
  const start = 'primary-street';
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const from = nodes.find((node) => node.id === id);
    if (!from) continue;
    for (const node of nodes) {
      if (seen.has(node.id) || !touches(from.rect, node.rect)) continue;
      seen.add(node.id);
      queue.push(node.id);
    }
  }
  return seen;
}

describe('buildPlacePlan', () => {
  it('is deterministic across calls', () => {
    expect(buildPlacePlan()).toEqual(buildPlacePlan());
  });

  it('has 9 unique, varied, non-overlapping building sites inside bounds', () => {
    const plan = buildPlacePlan();
    // Architecture B supplies the four-building west row; the hand-authored
    // sites are the west seam house, apartment, café, right neighbour and lane
    // house. The brief's 8–12 is a range, and 9 is the reviewed frontage count.
    expect(plan.buildings).toHaveLength(9);
    expect(new Set(plan.buildings.map((b) => b.id)).size).toBe(9);

    const bounds: Rect = plan.bounds;
    for (const building of plan.buildings) {
      const rect = buildingRect(building);
      expect(rect.x0).toBeGreaterThanOrEqual(bounds.x0 - EPS);
      expect(rect.x1).toBeLessThanOrEqual(bounds.x1 + EPS);
      expect(rect.z0).toBeGreaterThanOrEqual(bounds.z0 - EPS);
      expect(rect.z1).toBeLessThanOrEqual(bounds.z1 + EPS);
    }
    for (let i = 0; i < plan.buildings.length; i++) {
      for (let j = i + 1; j < plan.buildings.length; j++) {
        expect(overlaps(buildingRect(plan.buildings[i]!), buildingRect(plan.buildings[j]!))).toBe(false);
      }
    }

    expect(plan.buildings.filter((b) => b.style === 'cafe')).toHaveLength(1);
    const apartment = plan.buildings.find((b) => b.site === 'production:apartment');
    expect(apartment).toBeDefined();
    expect(apartment?.style).toBe('apartment');
    expect(apartment!.x).toBeLessThan(0);
    expect(plan.sites.map((s) => s.key).sort()).toEqual(['production:apartment', 'production:cafe']);
    expect(plan.sites.every((s) => s.note)).toBe(true);
  });

  it('has architectural variety in floors, eave, setback and roof', () => {
    const plan = buildPlacePlan();
    const distinct = <T>(values: T[]): number => new Set(values).size;
    expect(distinct(plan.buildings.map((b) => b.floors))).toBeGreaterThanOrEqual(3);
    expect(distinct(plan.buildings.map((b) => b.height))).toBeGreaterThanOrEqual(3);
    expect(distinct(plan.buildings.map((b) => b.setback))).toBeGreaterThanOrEqual(3);
    expect(distinct(plan.buildings.map((b) => b.roof))).toBeGreaterThanOrEqual(2);
  });

  it('keeps the street, lanes, canal crossing and four rooms in one component', () => {
    const plan = buildPlacePlan();
    const component = mainComponent(plan);
    const roomIds = plan.publicSpaces.map((room) => room.id);
    const required = [
      'primary-street',
      'west-cross-street',
      'east-continuation',
      'side-lane',
      'north-lane',
      'mews-passage',
      'canal-bridge',
      'canal-promenade',
      'east-towpath',
      'service-court',
      ...roomIds,
    ];
    for (const id of required) expect(component.has(id)).toBe(true);
    // Every paving patch and every room is in that one component.
    for (const patch of plan.ground.patches) expect(component.has(patch.id)).toBe(true);
    for (const room of plan.publicSpaces) expect(component.has(room.id)).toBe(true);
  });

  it('puts each room focus inside its room, clear of buildings, next to paving', () => {
    const plan = buildPlacePlan();
    for (const room of plan.publicSpaces) {
      expect(room.focus).toBeDefined();
      const focus = room.focus!;
      const rect = roomRect(room);
      expect(containsPoint(rect, focus.x, focus.z)).toBe(true);
      expect(focus.radius).toBeGreaterThan(0);
      for (const building of plan.buildings) {
        expect(containsPoint(buildingRect(building), focus.x, focus.z)).toBe(false);
      }
      const neighbour = plan.ground.patches.some((patch) => touches(rect, patch as Rect));
      expect(neighbour).toBe(true);
    }
  });

  it('closes the north, west and east views with background fabric that does not overlap', () => {
    const plan = buildPlacePlan();
    const buildings = plan.buildings.map(buildingRect);
    const rooms = plan.publicSpaces.map(roomRect);
    for (const mass of plan.background) {
      const rect = buildingRect(mass);
      for (const building of buildings) expect(overlaps(rect, building)).toBe(false);
      for (const room of rooms) expect(overlaps(rect, room)).toBe(false);
    }
    expect(plan.background.some((mass) => buildingRect(mass).z1 <= -24)).toBe(true);
    expect(plan.background.some((mass) => buildingRect(mass).x0 <= -56)).toBe(true);
    expect(plan.background.some((mass) => buildingRect(mass).x1 >= 42)).toBe(true);
  });

  it('has at least three seams, each carried by connected paving', () => {
    const plan = buildPlacePlan();
    const component = mainComponent(plan);
    const patches = new Map(plan.ground.patches.map((patch) => [patch.id, patch]));
    expect(DISTRICT.seams.length).toBeGreaterThanOrEqual(3);
    for (const seam of DISTRICT.seams) {
      expect(seam.paving.length).toBeGreaterThan(0);
      for (const id of seam.paving) {
        expect(patches.has(id)).toBe(true);
        expect(component.has(id)).toBe(true);
      }
    }
  });

  it('provides the contract anchors, with gameplay and topdown exact', () => {
    const plan = buildPlacePlan();
    const required = ['gameplay', 'topdown', 'overview', 'street', 'plaza', 'canal', 'cafe', 'apartment'];
    for (const id of required) expect(plan.anchors[id as keyof typeof plan.anchors]).toBeDefined();
    expect(plan.anchors.gameplay).toEqual(anchorFromPose(GAMEPLAY));
    expect(plan.anchors.topdown).toEqual(anchorFromPose(TOPDOWN));

    const bounds: Rect = plan.bounds;
    for (const id of required) {
      const anchor = plan.anchors[id as keyof typeof plan.anchors]!;
      expect(containsPoint(bounds, anchor.target[0], anchor.target[2])).toBe(true);
      const eye = eyeOf(anchor);
      expect(eye[1]).toBeGreaterThan(anchor.target[1]);
    }
  });

  it('keeps the canal a continuous through-channel clear of paving, sites and buildings', () => {
    const plan = buildPlacePlan();
    const corridor = { x0: 15.65, x1: 23.35 };
    expect(plan.canal.points.length).toBeGreaterThanOrEqual(6);
    expect(plan.canal.widths).toHaveLength(plan.canal.points.length - 1);
    expect(plan.canal.waterY).toBeLessThan(0);

    // Water, banks and coping stay inside the proven corridor.
    for (let i = 0; i < plan.canal.points.length; i++) {
      const point = plan.canal.points[i]!;
      expect(point.x).toBeGreaterThanOrEqual(corridor.x0);
      expect(point.x).toBeLessThanOrEqual(corridor.x1);
      if (i < plan.canal.widths.length) {
        const half = plan.canal.widths[i]! / 2;
        const outer = half + plan.canal.bankWidth;
        expect(point.x - outer).toBeGreaterThanOrEqual(corridor.x0);
        expect(point.x + outer).toBeLessThanOrEqual(corridor.x1);
      }
    }

    // The channel continues past both district bounds instead of ending in a basin.
    const first = plan.canal.points[0]!;
    const last = plan.canal.points[plan.canal.points.length - 1]!;
    expect(first.z).toBeLessThan(plan.bounds.z0);
    expect(last.z).toBeGreaterThan(plan.bounds.z1);

    // Per-segment footprints, not one conservative water rectangle: no paving,
    // building, background mass or reserved site may enter the water.
    const segments = canalSegments(plan);
    for (const segment of segments) {
      const water = segmentPolygon(segment, segment.half + 0.05);
      const banks = segmentPolygon(segment, segment.half + plan.canal.bankWidth + 0.02);
      for (const patch of plan.ground.patches) {
        if (patch.kind === 'crossing') continue;
        expect(polygonIntersectsRect(water, patch as Rect)).toBe(false);
      }
      for (const site of plan.sites) expect(polygonIntersectsRect(banks, site)).toBe(false);
      for (const building of plan.buildings) expect(polygonIntersectsRect(banks, buildingRect(building))).toBe(false);
      for (const mass of plan.background) expect(polygonIntersectsRect(banks, buildingRect(mass))).toBe(false);
    }

    const promenade = plan.ground.patches.find((patch) => patch.id === 'canal-promenade')!;
    const towpath = plan.ground.patches.find((patch) => patch.id === 'east-towpath')!;
    expect(promenade.z0).toBeLessThanOrEqual(plan.bounds.z0);
    expect(promenade.z1).toBeGreaterThanOrEqual(plan.bounds.z1);
    expect(towpath.z0).toBeLessThanOrEqual(plan.bounds.z0);
    expect(towpath.z1).toBeGreaterThanOrEqual(plan.bounds.z1);
    for (let i = 0; i < plan.canal.points.length; i++) {
      const point = plan.canal.points[i]!;
      const half = (plan.canal.widths[Math.min(i, plan.canal.widths.length - 1)] ?? 0) / 2;
      // The paving reaches under the bank on the bowed side but never into water.
      expect(promenade.x1).toBeGreaterThanOrEqual(point.x - half - plan.canal.bankWidth);
      expect(promenade.x1).toBeLessThanOrEqual(point.x - half);
      expect(towpath.x0).toBeLessThanOrEqual(point.x + half + plan.canal.bankWidth);
      expect(towpath.x0).toBeGreaterThanOrEqual(point.x + half);
    }

    // Both crossings span the water and meet the road approaches edge to edge.
    const primary = plan.ground.crossings.find((crossing) => crossing.id === 'primary-street-bridge')!;
    const north = plan.ground.crossings.find((crossing) => crossing.id === 'north-lane-bridge')!;
    expect(primary.kind).toBe('bridge');
    expect(north.kind).toBe('bridge');
    expect(primary.deckY).toBeGreaterThanOrEqual(0.3);
    expect(north.deckY).toBeGreaterThanOrEqual(0.3);
    const primaryCenter = pointAtFraction(plan, plan.canal.bridges[0]!.at);
    const northCenter = pointAtFraction(plan, plan.canal.bridges[1]!.at);
    expect(primaryCenter.z).toBeGreaterThanOrEqual(primary.z0);
    expect(primaryCenter.z).toBeLessThanOrEqual(primary.z1);
    expect(northCenter.z).toBeGreaterThanOrEqual(north.z0);
    expect(northCenter.z).toBeLessThanOrEqual(north.z1);

    const primaryStreet = plan.ground.patches.find((patch) => patch.id === 'primary-street')!;
    const eastContinuation = plan.ground.patches.find((patch) => patch.id === 'east-continuation')!;
    expect(primaryStreet.x1).toBeCloseTo(primary.x0, 6);
    expect(eastContinuation.x0).toBeCloseTo(primary.x1, 6);
    const northLane = plan.ground.patches.find((patch) => patch.id === 'north-lane')!;
    const northLaneEast = plan.ground.patches.find((patch) => patch.id === 'north-lane-east-seam')!;
    expect(northLane.z0).toBeLessThanOrEqual(northCenter.z);
    expect(northLane.z1).toBeGreaterThanOrEqual(northCenter.z);
    expect(northLaneEast.x0).toBeCloseTo(north.x1, 6);

    // Railway is intentionally empty for the first composition render: the
    // proven flat viaduct slab was rejected. The contract field stays present.
    expect(plan.railway.points).toHaveLength(0);
    expect(plan.ground.crossings.some((crossing) => crossing.kind === 'viaduct')).toBe(false);
  });

  it('derives every bridge fraction from total centreline distance and lands it on the approach', () => {
    const plan = buildPlacePlan();
    expect(plan.canal.bridges).toHaveLength(2);
    const expected = [
      { id: 'primary-street-bridge', z: 4.7, crossing: 'primary-street-bridge' },
      { id: 'north-lane-bridge', z: -14.7, crossing: 'north-lane-bridge' },
    ];
    for (let i = 0; i < plan.canal.bridges.length; i++) {
      const bridge = plan.canal.bridges[i]!;
      const target = expected[i]!;
      expect(bridge.id).toBe(target.id);
      expect(bridge.width).toBeGreaterThan(0);
      expect(bridge.at).toBeGreaterThan(0);
      expect(bridge.at).toBeLessThan(1);
      const point = pointAtFraction(plan, bridge.at);
      expect(point.z).toBeCloseTo(target.z, 6);
      expect(point.x).toBeGreaterThan(19.8);
      expect(point.x).toBeLessThan(20.7);
    }
    const z0 = plan.canal.points[0]!.z;
    const z1 = plan.canal.points[plan.canal.points.length - 1]!.z;
    for (const bridge of plan.canal.bridges) {
      const point = pointAtFraction(plan, bridge.at);
      expect(point.z).toBeGreaterThan(z0);
      expect(point.z).toBeLessThan(z1);
    }
  });
});
