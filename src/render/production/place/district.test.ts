/**
 * Deterministic plan invariants for the composition seam.
 *
 * Pure data only: no PlayCanvas and no DOM. These tests pin the contract shape
 * (`PlacePlan`), the 12-site variety, street connectivity, the three public
 * rooms, background closure, seams, anchors, and the canal corridor.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GAMEPLAY, TOPDOWN, anchorFromPose } from '../contract';
import type { BuildingSpec, CameraAnchor, PlacePlan, PlaceRailwayPlan, PublicSpaceSpec } from '../contract';
import { DISTRICT, NOTE_SITE_ORDER, PACKED_ROW_GAP, buildIntegratedPlacePlan, buildPlacePlan, isInnerDistrictPlan } from './district';

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const EPS = 1e-6;
/** Minimum clear footway width the inner composition keeps. */
const DRESSING_MIN_WALK = 1.6;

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

/** Plan-view distance between two rectangles; 0 when they touch or overlap. */
function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0);
  return Math.hypot(dx, dz);
}

/** Exactly one background mass with this stable id. */
function findBackground(plan: PlacePlan, id: string): BuildingSpec {
  const matches = plan.background.filter((spec) => spec.id === id);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

/**
 * Exact plan envelope of the pinned axial railway corridor: points span x and
 * the half-width expands z. The corridor is authored straight along z -24.6.
 */
function railEnvelope(rail: PlaceRailwayPlan): Rect {
  const zs = rail.points.map((point) => point.z);
  return {
    x0: Math.min(...rail.points.map((point) => point.x)),
    x1: Math.max(...rail.points.map((point) => point.x)),
    z0: Math.min(...zs) - rail.width / 2,
    z1: Math.max(...zs) + rail.width / 2,
  };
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
    expect(plan.sites.map((s) => s.key).sort()).toEqual(
      [
        'production:apartment',
        'production:cafe',
        'production:neighbour-arcade',
        'production:neighbour-inn',
        'production:neighbour-tower',
        'production:neighbour-townhouse',
        'production:right-neighbour',
        'production:west-seam-house',
      ].sort(),
    );
    expect(plan.sites.every((s) => s.note)).toBe(true);
  });

  it('promotes the ordered note sites onto their exact existing mass rects', () => {
    const plan = buildPlacePlan();
    const masses = [...plan.buildings, ...plan.background];

    expect(NOTE_SITE_ORDER).toHaveLength(8);
    expect(plan.sites.map((site) => site.key)).toEqual(NOTE_SITE_ORDER.map((definition) => definition.siteKey));
    expect(new Set(plan.sites.map((site) => site.key)).size).toBe(8);
    expect(new Set(NOTE_SITE_ORDER.map((definition) => definition.massId)).size).toBe(8);

    for (const definition of NOTE_SITE_ORDER) {
      const site = plan.sites.find((candidate) => candidate.key === definition.siteKey);
      expect(site).toBeDefined();
      expect(site!.facing).toBe(2);
      expect(site!.note).toBe(true);

      const matches = masses.filter((mass) => mass.id === definition.massId);
      expect(matches).toHaveLength(1);
      const mass = matches[0]!;
      // Packed neighbour-row masses are inset by half the row gap per side.
      const inset = definition.massId.startsWith('neighbour-') ? PACKED_ROW_GAP / 2 : 0;
      expect(site!.x0).toBeCloseTo(mass.x - mass.width / 2 - inset, 6);
      expect(site!.z0).toBeCloseTo(mass.z - mass.depth / 2, 6);
      expect(site!.z1).toBeCloseTo(mass.z + mass.depth / 2, 6);
      if (definition.kind === 'cafe') {
        // The café site is its mass rect plus the reserved 2.8 m east terrace,
        // so the mass sits at the west edge and one whole bay still fits inside.
        expect(mass.width).toBeCloseTo(4.2, 6);
        expect(site!.x1).toBeCloseTo(mass.x + mass.width / 2 + 2.8, 6);
        expect(site!.x1 - (mass.x + mass.width / 2)).toBeCloseTo(2.8, 6);
      } else {
        expect(site!.x1).toBeCloseTo(mass.x + mass.width / 2 + inset, 6);
      }
    }

    // The café site rect is untouched by the narrowing; only its built mass
    // moved inside the rect (x 0.7..3.5 is the reserved growth terrace).
    const cafe = plan.sites.find((site) => site.key === 'production:cafe')!;
    expect([cafe.x0, cafe.z0, cafe.x1, cafe.z1]).toEqual([-3.5, -4.5, 3.5, 0]);
    const cafeMass = masses.find((mass) => mass.id === 'cafe')!;
    expect(cafeMass.x - cafeMass.width / 2).toBeCloseTo(-3.5, 6);
    expect(cafeMass.x + cafeMass.width / 2).toBeCloseTo(0.7, 6);
    expect(cafeMass.z - cafeMass.depth / 2).toBeCloseTo(-4.5, 6);
    expect(cafeMass.z + cafeMass.depth / 2).toBeCloseTo(0, 6);
    const apartmentSite = plan.sites.find((site) => site.key === 'production:apartment')!;
    expect([apartmentSite.x0, apartmentSite.z0, apartmentSite.x1, apartmentSite.z1]).toEqual([-36.4, -6, -30.2, -0.1]);
    expect(plan.anchors.apartment!.target[0]).toBe(-33.3);

    // Promotion never claims a reserved site on a frontage mass; only the two
    // identity masses keep `BuildingSpec.site`.
    for (const definition of NOTE_SITE_ORDER.filter((entry) => entry.kind === 'frontage')) {
      const mass = masses.find((candidate) => candidate.id === definition.massId)!;
      expect(mass.site).toBeUndefined();
    }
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

  it('keeps the checkpoint baseline layout for the legacy comparison route', () => {
    const plan = buildPlacePlan();
    const patch = (id: string) => plan.ground.patches.find((entry) => entry.id === id)!;

    // The old review route still sees one south plaza from the kerb line, a
    // side lane that crosses the street, and its original ground features.
    expect(patch('south-plaza').z0).toBeCloseTo(6.8, 9);
    expect(patch('side-lane').z1).toBeCloseTo(6.8, 9);
    expect(plan.ground.patches.some((entry) => entry.id === 'south-sidewalk')).toBe(false);
    expect(plan.ground.features.map((feature) => feature.id)).toEqual(['pocket-planter', 'mews-well', 'terrace-kiosk']);

    const pocket = plan.publicSpaces.find((space) => space.id === 'corner-pocket')!;
    expect(pocket).toMatchObject({ x0: 7, z0: 1.6, x1: 12.5, z1: 6.8 });
    expect(pocket.focus).toEqual({ x: 9.8, z: 3.8, radius: 1.5 });
    expect(plan.props.find((prop) => prop.id === 'bench-pocket')).toMatchObject({ x: 10.8, z: 5.8 });
    expect(isInnerDistrictPlan(plan)).toBe(false);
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
    // Sunken channel: the plan level must clear a real quay wall depth, not a
    // puddle flush with the paving.
    expect(plan.canal.waterY).toBeLessThan(-1.0);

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

describe('buildIntegratedPlacePlan', () => {
  it('pins the approved Plaza and Canal framing', () => {
    const plan = buildIntegratedPlacePlan();
    const cases = [
      { id: 'plaza', eye: [4.0, 12.0, 18.5], target: [5.5, 0.5, 4.5] },
      { id: 'canal', eye: [10.0, 13.0, 12.0], target: [19.5, 0.0, -10.0] },
    ] as const;
    for (const expected of cases) {
      const anchor = plan.anchors[expected.id]!;
      expect(anchor.target).toEqual(expected.target);
      const eye = eyeOf(anchor);
      for (let axis = 0; axis < 3; axis++) {
        expect(eye[axis]).toBeCloseTo(expected.eye[axis]!, 6);
      }
    }
  });

  it('opts only the composed plan into the inner district and keeps the baseline intact', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();

    expect(isInnerDistrictPlan(baseline)).toBe(false);
    expect(isInnerDistrictPlan(plan)).toBe(true);

    // Identity, buildings, notes, vegetation, canal, crossings and poses are
    // shared with the baseline; the composition only changes the inner layout.
    expect(plan.id).toBe(baseline.id);
    expect(plan.bounds).toEqual(baseline.bounds);
    expect(plan.buildings).toEqual(baseline.buildings);
    expect(plan.sites).toEqual(baseline.sites);
    expect(plan.sites.map((site) => site.key)).toEqual(NOTE_SITE_ORDER.map((definition) => definition.siteKey));
    expect(plan.anchors).toEqual(baseline.anchors);
    expect(plan.vegetation).toEqual(baseline.vegetation);
    expect(plan.canal).toEqual(baseline.canal);
    expect(plan.ground.crossings).toEqual(baseline.ground.crossings);

    // The baseline keeps its historical south plaza and lane crossing; only
    // the composed plan gets the second footway and the alley mouth at z 0.
    expect(baseline.ground.patches.some((patch) => patch.id === 'south-sidewalk')).toBe(false);
    expect(plan.ground.patches.find((patch) => patch.id === 'south-sidewalk')!.z1).toBeCloseTo(8.8, 9);
    expect(plan.ground.patches.find((patch) => patch.id === 'south-plaza')!.z0).toBeCloseTo(8.8, 9);
    expect(plan.ground.patches.find((patch) => patch.id === 'side-lane')!.z1).toBeCloseTo(0, 9);
    expect(baseline.ground.patches.find((patch) => patch.id === 'side-lane')!.z1).toBeCloseTo(6.8, 9);

    // Rooms, props and features are deliberately recomposed, not shared.
    expect(plan.publicSpaces).not.toEqual(baseline.publicSpaces);
    expect(plan.props).not.toEqual(baseline.props);
    expect(plan.ground.features).not.toEqual(baseline.ground.features);

    // The pinned additions remain: tower background, approach and railway.
    expect(plan.background.slice(0, baseline.background.length)).toEqual(baseline.background);
    expect(plan.background).toHaveLength(baseline.background.length + 1);
    expect(plan.streets[plan.streets.length - 1]!.id).toBe('street-tower-approach');
    expect(plan.ground.patches[plan.ground.patches.length - 1]!.id).toBe('tower-approach');
    expect(plan.railway.points).toEqual([
      { x: 3.6, z: -24.6 },
      { x: 14.7, z: -24.6 },
    ]);

    // The rendered baseline still shows no tower and an empty rail field, so
    // the rejected legacy slab renderer cannot activate from `buildPlacePlan`.
    expect(baseline.background.some((spec) => spec.id === 'nocity-tower')).toBe(false);
    expect(baseline.ground.patches.some((patch) => patch.id === 'tower-approach')).toBe(false);
    expect(baseline.railway.points).toHaveLength(0);
    expect(plan.ground.crossings.some((crossing) => crossing.kind === 'viaduct')).toBe(false);
  });

  it('keeps the primary carriageway clear between two continuous footways', () => {
    const plan = buildIntegratedPlacePlan();
    const patch = (id: string) => plan.ground.patches.find((entry) => entry.id === id)!;
    const street = patch('primary-street') as Rect;
    const north = patch('north-sidewalk') as Rect;
    const south = patch('south-sidewalk') as Rect;

    // Two uninterrupted footways flank the carriageway over its whole run.
    expect(north.x0).toBe(street.x0);
    expect(north.x1).toBe(street.x1);
    expect(north.z1).toBeCloseTo(street.z0, 9);
    expect(south.x0).toBe(street.x0);
    expect(south.x1).toBe(street.x1);
    expect(south.z0).toBeCloseTo(street.z1, 9);
    for (const footway of [north, south]) {
      expect(footway.x1 - footway.x0).toBeGreaterThanOrEqual(DRESSING_MIN_WALK);
      expect(footway.z1 - footway.z0).toBeGreaterThanOrEqual(DRESSING_MIN_WALK);
    }

    // No inland room, reserved site or building envelope sits on the route.
    // (The canal terrace shares the bridge landing at the street's east end and
    // is the promenade connection, not part of the carriageway run.)
    for (const room of plan.publicSpaces) {
      if (room.id !== 'corner-pocket' && room.id !== 'south-garden') continue;
      expect(overlaps(roomRect(room), street)).toBe(false);
    }
    for (const room of plan.publicSpaces) {
      if (!room.focus || room.id === 'canal-terrace') continue;
      expect(containsPoint(street, room.focus.x, room.focus.z)).toBe(false);
    }
    for (const site of plan.sites) expect(overlaps(site, street)).toBe(false);
    for (const building of plan.buildings) expect(overlaps(buildingRect(building), street)).toBe(false);
    for (const mass of plan.background) expect(overlaps(buildingRect(mass), street)).toBe(false);

    // The alley mouth ends at the north footway instead of crossing the street.
    const sideLane = patch('side-lane') as Rect;
    expect(sideLane.z1).toBeLessThanOrEqual(street.z0 + EPS);

    // The pocket focus and its fountain stay south of the south footway, and
    // the west garden room shares the same south walk.
    const pocket = plan.publicSpaces.find((room) => room.id === 'corner-pocket')!;
    const focus = pocket.focus!;
    expect(focus.z - focus.radius).toBeGreaterThanOrEqual(south.z1 - EPS);
    expect(pocket.x1).toBeCloseTo(patch('canal-promenade').x0, 9);
    const garden = plan.publicSpaces.find((room) => room.id === 'south-garden')!;
    expect(garden.z0).toBeCloseTo(south.z1, 9);
  });

  it('paves the four frontage gaps as passages and a café terrace, baseline untouched', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();
    const patch = (source: PlacePlan, id: string) => source.ground.patches.find((entry) => entry.id === id);

    const expected = {
      'west-seam-passage': { kind: 'lane', x0: -37.4, z0: -6, x1: -36.4, z1: 0 },
      'apartment-passage': { kind: 'lane', x0: -30.2, z0: -6, x1: -29, z1: 0 },
      'cafe-terrace': { kind: 'plaza', x0: 0.7, z0: -4.5, x1: 4.2, z1: 0 },
      'promenade-court': { kind: 'lane', x0: 13.5, z0: -6, x1: 15.65, z1: 0 },
    } as const;

    for (const [id, rect] of Object.entries(expected)) {
      // The rendered baseline is the before-state: none of the gap paving may
      // leak into it.
      expect(patch(baseline, id)).toBeUndefined();
      expect(patch(plan, id)).toMatchObject(rect);
      expect(plan.streets.filter((street) => street.id === `street-${id}`)).toHaveLength(1);
    }

    // The café contract is unchanged: site, built mass, lane and entrance stay
    // exactly where the growth envelope pinned them.
    const site = plan.sites.find((entry) => entry.key === 'production:cafe')!;
    expect([site.x0, site.z0, site.x1, site.z1]).toEqual([-3.5, -4.5, 3.5, 0]);
    const cafe = plan.buildings.find((entry) => entry.id === 'cafe')!;
    expect(cafe.x - cafe.width / 2).toBeCloseTo(-3.5, 9);
    expect(cafe.x + cafe.width / 2).toBeCloseTo(0.7, 9);
    expect(patch(plan, 'side-lane')).toMatchObject({ x0: 4.2, x1: 6.8, z1: 0 });
    expect(cafe.entrance).toEqual({ x: -1.5, z: -0.35 });

    // Every new patch opens onto the north footway and is in the same paved
    // component as the primary street.
    const component = mainComponent(plan);
    for (const id of Object.keys(expected)) {
      expect(patch(plan, id)!.z1).toBeCloseTo(0, 9);
      expect(component.has(id)).toBe(true);
    }

    // The café's front seating stays on the sidewalk side (z > 0); nothing is
    // moved into the reserved growth strip.
    const cafeSeating = plan.props.filter((prop) => prop.id.startsWith('cafe-'));
    expect(cafeSeating.length).toBeGreaterThan(0);
    for (const prop of cafeSeating) expect(prop.z).toBeGreaterThan(0);
  });


  it('is deterministic and placement-preserving for any repeated build count', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 16 }), (repeats) => {
        const first = buildIntegratedPlacePlan();
        const baseline = buildPlacePlan();
        for (let i = 0; i < repeats; i++) expect(buildIntegratedPlacePlan()).toEqual(first);

        // Reserved sites, frontage and poses are preserved exactly.
        expect(first.sites).toEqual(baseline.sites);
        expect(first.buildings).toEqual(baseline.buildings);
        expect(first.anchors).toEqual(baseline.anchors);
        for (const site of first.sites) {
          expect(site).toEqual(baseline.sites.find((candidate) => candidate.key === site.key));
        }
      }),
      { numRuns: 100 },
    );
  });

  it('returns fresh, independently owned output that cannot mutate another plan', () => {
    const first = buildIntegratedPlacePlan();
    const second = buildIntegratedPlacePlan();
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.background).not.toBe(first.background);
    expect(second.ground.patches).not.toBe(first.ground.patches);
    expect(second.railway.points).not.toBe(first.railway.points);
    expect(second.anchors.overview).not.toBe(first.anchors.overview);

    // Mutating one candidate must not leak into later calls or the baseline.
    first.background[first.background.length - 1]!.x = -999;
    first.ground.patches[0]!.x0 = -999;
    first.railway.points[0]!.x = -999;
    first.anchors.overview!.target[0] = -999;

    const third = buildIntegratedPlacePlan();
    expect(findBackground(third, 'nocity-tower').x).toBeCloseTo(12.7, 9);
    expect(third.ground.patches[0]!.x0).toBe(-46);
    expect(third.railway.points[0]!.x).toBe(3.6);
    expect(third.anchors.overview!.target[0]).toBe(0);

    const baseline = buildPlacePlan();
    expect(baseline.background.some((spec) => spec.id === 'nocity-tower')).toBe(false);
    expect(baseline.railway.points).toHaveLength(0);
  });

  it('places one world-centred south-facing tower in the north-east background gap', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();
    const tower = findBackground(plan, 'nocity-tower');
    const rect = buildingRect(tower);

    expect(plan.background.filter((spec) => spec.id === 'nocity-tower')).toHaveLength(1);
    expect(plan.buildings.some((spec) => spec.id === 'nocity-tower')).toBe(false);
    expect(plan.sites.some((site) => site.key === tower.id)).toBe(false);
    expect(tower.facing).toBe(2);
    expect(tower.x).toBeCloseTo(12.7, 9);
    expect(tower.z).toBeCloseTo(-30.7, 9);
    expect(tower.width).toBeCloseTo(4.8, 9);
    expect(tower.depth).toBeCloseTo(4.8, 9);
    expect(tower.height).toBeCloseTo(11.5, 9);
    expect(tower.ridge).toBeCloseTo(17, 9);
    expect(rect.x0).toBeCloseTo(10.3, 9);
    expect(rect.x1).toBeCloseTo(15.1, 9);
    expect(rect.z0).toBeCloseTo(-33.1, 9);
    expect(rect.z1).toBeCloseTo(-28.3, 9);

    // Explicit front threshold: the south face doubles as the entrance anchor.
    const threshold = tower.z + tower.depth / 2;
    expect(threshold).toBeCloseTo(-28.3, 9);
    expect(tower.entrance).toEqual({ x: tower.x, z: threshold });

    // Bounds, existing frontage, reserved sites, rooms and background fabric.
    expect(containsPoint(plan.bounds, tower.x, tower.z)).toBe(true);
    for (const building of baseline.buildings) expect(overlaps(rect, buildingRect(building))).toBe(false);
    for (const mass of baseline.background) expect(overlaps(rect, buildingRect(mass))).toBe(false);
    for (const site of plan.sites) expect(overlaps(rect, site)).toBe(false);
    for (const room of plan.publicSpaces) expect(overlaps(rect, roomRect(room))).toBe(false);
    for (const segment of canalSegments(plan)) {
      const banks = segmentPolygon(segment, segment.half + plan.canal.bankWidth + 0.02);
      expect(polygonIntersectsRect(banks, rect)).toBe(false);
    }

    // Near/far fabric gap: the tower sits 0.7 m east of the east-most far-layer
    // mass and north of the near-layer east end, not inside either row.
    const farEast = baseline.background.find((mass) => mass.id === 'fabric-far-04')!;
    const nearEast = baseline.background.find((mass) => mass.id === 'fabric-near-04')!;
    expect(rectGap(rect, buildingRect(farEast))).toBeCloseTo(0.7 + PACKED_ROW_GAP / 2, 9);
    expect(rectGap(rect, buildingRect(nearEast))).toBeGreaterThan(0);
    expect(rect.z1).toBeLessThan(buildingRect(nearEast).z0);
  });

  it('adds one connected sidewalk corridor from the north sidewalk to the threshold', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();
    const tower = findBackground(plan, 'nocity-tower');
    const matches = plan.ground.patches.filter((patch) => patch.id === 'tower-approach');
    expect(matches).toHaveLength(1);
    const entry = matches[0]!;
    const approach: Rect = { x0: entry.x0, z0: entry.z0, x1: entry.x1, z1: entry.z1 };

    expect(entry.kind).toBe('sidewalk');
    expect(approach.x0).toBeCloseTo(11.55, 9);
    expect(approach.x1).toBeCloseTo(13.85, 9);
    expect(approach.x1 - approach.x0).toBeCloseTo(2.3, 9);
    expect((approach.x0 + approach.x1) / 2).toBeCloseTo(tower.x, 9);
    expect(approach.z0).toBeCloseTo(tower.z + tower.depth / 2, 9);
    expect(approach.z0).toBeCloseTo(-28.3, 9);
    expect(approach.z1).toBeCloseTo(-17.6, 9);
    expect(approach.z1).toBeGreaterThan(approach.z0);
    expect(containsPoint(plan.bounds, approach.x0, approach.z0)).toBe(true);
    expect(containsPoint(plan.bounds, approach.x1, approach.z1)).toBe(true);

    // Edge contact with the existing north sidewalk, never an overprint.
    const northSidewalk = baseline.ground.patches.find((patch) => patch.id === 'north-sidewalk-n')!;
    expect(northSidewalk.z0).toBeCloseTo(approach.z1, 9);
    expect(overlaps(approach, northSidewalk as Rect)).toBe(false);
    for (const patch of baseline.ground.patches) expect(overlaps(approach, patch as Rect)).toBe(false);
    for (const site of plan.sites) expect(overlaps(approach, site)).toBe(false);
    for (const building of plan.buildings) expect(overlaps(approach, buildingRect(building))).toBe(false);
    for (const room of plan.publicSpaces) expect(overlaps(approach, roomRect(room))).toBe(false);

    // One corridor in the same component as every paved patch and room.
    const component = mainComponent(plan);
    expect(component.has('tower-approach')).toBe(true);
    for (const patch of plan.ground.patches) expect(component.has(patch.id)).toBe(true);
    for (const room of plan.publicSpaces) expect(component.has(room.id)).toBe(true);

    // The matching street declaration mirrors the baseline plan's pattern.
    const street = plan.streets.filter((candidate) => candidate.id === 'street-tower-approach');
    expect(street).toHaveLength(1);
    expect(street[0]).toEqual({
      id: 'street-tower-approach',
      kind: 'sidewalk',
      x0: approach.x0,
      z0: approach.z0,
      x1: approach.x1,
      z1: approach.z1,
    });
  });

  it('pins the north railway fields and keeps it clear of the tower and existing frontage', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();
    const rail = plan.railway;

    expect(rail.points).toEqual([
      { x: 3.6, z: -24.6 },
      { x: 14.7, z: -24.6 },
    ]);
    expect(rail.width).toBeCloseTo(1.9, 9);
    expect(rail.deckY).toBeCloseTo(4.0, 9);
    expect(rail.pierEvery).toBeCloseTo(3.7, 9);
    expect(rail.wallHeight).toBe(0);
    expect(rail.trainAt).toBeCloseTo(0.56, 9);

    const corridor = railEnvelope(rail);
    const tower = buildingRect(findBackground(plan, 'nocity-tower'));
    const approach = plan.ground.patches.find((patch) => patch.id === 'tower-approach')! as Rect;
    expect(rectGap(tower, corridor)).toBeCloseTo(2.75, 9);

    // The raised deck crosses the pedestrian strip at 4.0 m; no viaduct
    // crossing (solid slab) is added to the ground plan.
    expect(overlaps(corridor, approach)).toBe(true);
    expect(rail.deckY).toBeGreaterThanOrEqual(2.5);
    expect(plan.ground.crossings.some((crossing) => crossing.kind === 'viaduct')).toBe(false);

    for (const building of baseline.buildings) expect(overlaps(corridor, buildingRect(building))).toBe(false);
    for (const mass of baseline.background) expect(overlaps(corridor, buildingRect(mass))).toBe(false);
    for (const site of plan.sites) expect(overlaps(corridor, site)).toBe(false);
    for (const room of plan.publicSpaces) expect(overlaps(corridor, roomRect(room))).toBe(false);
    for (const patch of baseline.ground.patches) expect(overlaps(corridor, patch as Rect)).toBe(false);
    for (const crossing of plan.ground.crossings) expect(overlaps(corridor, crossing)).toBe(false);
    for (const segment of canalSegments(plan)) {
      const banks = segmentPolygon(segment, segment.half + plan.canal.bankWidth + 0.02);
      expect(polygonIntersectsRect(banks, corridor)).toBe(false);
    }
    expect(containsPoint(plan.bounds, corridor.x0, corridor.z0)).toBe(true);
    expect(containsPoint(plan.bounds, corridor.x1, corridor.z1)).toBe(true);

    // Requirement 5.9: no reserved site, existing frontage or canal approach
    // depends on the railway footprint.
    expect(plan.sites).toEqual(baseline.sites);
  });

  it('leaves the designed approach free under a plausible pier cadence', () => {
    const plan = buildIntegratedPlacePlan();
    const rail = plan.railway;
    const approach = plan.ground.patches.find((patch) => patch.id === 'tower-approach')! as Rect;
    const a = rail.points[0]!;
    const b = rail.points[1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    expect(rail.points.every((point) => point.z === a.z)).toBe(true);
    expect(rail.pierEvery).toBeGreaterThan(0);
    expect(length / rail.pierEvery).toBeCloseTo(3, 6);

    // Cadence-anchored supports land at 3.6, 7.3, 11.0 and 14.7. The future
    // railway task owns actual piers; this proves the pinned cadence leaves
    // room even with a 0.25 m pier half-width.
    const stations: number[] = [];
    for (let travelled = 0; travelled <= length + 1e-9; travelled += rail.pierEvery) {
      stations.push(travelled);
    }
    expect(stations).toHaveLength(4);
    for (const travelled of stations) {
      const x = a.x + ((b.x - a.x) * travelled) / length;
      expect(x + 0.25 <= approach.x0 || x - 0.25 >= approach.x1).toBe(true);
    }
  });

  it('preserves the canal, note sites and named camera anchors through the recomposition', () => {
    const baseline = buildPlacePlan();
    const plan = buildIntegratedPlacePlan();

    expect(plan.canal).toEqual(baseline.canal);
    expect(plan.ground.crossings).toEqual(baseline.ground.crossings);
    expect(plan.sites).toEqual(baseline.sites);
    expect(plan.sites.map((site) => site.key)).toEqual(baseline.sites.map((site) => site.key));
    expect(plan.buildings).toEqual(baseline.buildings);

    // The inner rooms and streets intentionally change, but only on the
    // composed plan; the baseline names and order stay as they were.
    expect(plan.streets.map((street) => street.id)).toContain('street-south-sidewalk');
    expect(baseline.streets.map((street) => street.id)).not.toContain('street-south-sidewalk');
    const corner = plan.publicSpaces.find((space) => space.id === 'corner-pocket')!;
    const baselineCorner = baseline.publicSpaces.find((space) => space.id === 'corner-pocket')!;
    expect(corner.focus).not.toEqual(baselineCorner.focus);
    expect(corner.focus).toEqual({ x: 11, z: 10.1, radius: 1.15 });
    expect(plan.publicSpaces.map((space) => space.id)).toEqual(baseline.publicSpaces.map((space) => space.id));

    const required = ['gameplay', 'topdown', 'overview', 'street', 'plaza', 'canal', 'cafe', 'apartment'] as const;
    expect(Object.keys(plan.anchors).sort()).toEqual([...required].sort());
    expect(Object.keys(plan.anchors).sort()).toEqual(Object.keys(baseline.anchors).sort());
    expect(plan.anchors.gameplay).toEqual(anchorFromPose(GAMEPLAY));
    expect(plan.anchors.topdown).toEqual(anchorFromPose(TOPDOWN));
    for (const id of required) {
      expect(plan.anchors[id]).toEqual(baseline.anchors[id]);
      expect(containsPoint(plan.bounds, plan.anchors[id]!.target[0], plan.anchors[id]!.target[2])).toBe(true);
    }
    // No camera anchor is reserved for the new tower, rail or approach.
    expect((plan.anchors as Record<string, unknown>).landmark).toBeUndefined();
    expect((plan.anchors as Record<string, unknown>)['north-rail']).toBeUndefined();
  });
});
