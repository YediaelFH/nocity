/**
 * Scene-level ground design on top of `production/place/ground.ts`.
 *
 * The composition builder owns the paving/drain meshes and the one kerb strip
 * per edge (`buildProductionKerbs`). This module binds that strip to the
 * `warmJoints` mid-tone surface — a stone band between the dark setts and the
 * light footway paving, so the road edge reads as a kerb instead of a black
 * seam — and adds the designed rooms and street definition the district needs.
 * There is deliberately no second, raised curb ring: one builder, one strip per
 * edge. The rendered baseline keeps its raised public-space discs with a stone
 * room ring and two paving overlay bands. The composed preview plan opts into a
 * plan-local treatment: no room discs and one paving-seated pocket fountain.
 * Pure: `BuiltMesh[]` out, no PlayCanvas and no DOM.
 */
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';
import { isInnerDistrictPlan } from '../place/district';
import { buildProductionKerbs } from '../place/ground';

export interface DesignGroundGroup {
  name: string;
  meshes: BuiltMesh[];
  /** Which scene material the group resolves to. */
  surface: 'room' | 'warmJoints' | 'coolJoints' | 'stone' | 'water';
}

const PLATE = 0.12;
const ROOM_Y = PLATE + 0.11;
const OVERLAY_Y = PLATE + 0.012;

/**
 * The one inland pocket that gets a real focal treatment instead of the
 * generic disc-plus-planter. Everything new stays inside this room's already
 * declared focus envelope so the plan and its approaches are unchanged.
 */
const FOUNTAIN_ROOM = 'corner-pocket';

/**
 * Integrated-plan frontage passages. Each gets a warm stone band along both
 * long edges so the slot reads as frontage with a floor edge rather than a
 * bare void. Only these new streets change; the baseline and the existing
 * inner lanes keep their previous warm strip.
 */
const PASSAGE_STREET_IDS: ReadonlySet<string> = new Set([
  'street-west-seam-passage',
  'street-apartment-passage',
  'street-cafe-terrace',
  'street-promenade-court',
]);

type Point = readonly [number, number, number];
type Rect = { x0: number; z0: number; x1: number; z1: number };

function bake(builder: MeshBuilder): BuiltMesh[] {
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/** Flat annulus at `y`; `up` picks the visible face for top/bottom rings. */
function ring(
  builder: MeshBuilder,
  key: MaterialKey,
  cx: number,
  cz: number,
  y: number,
  inner: number,
  outer: number,
  sides: number,
  up: boolean,
): void {
  const expected: Point = [0, up ? 1 : -1, 0];
  for (let i = 0; i < sides; i++) {
    const t0 = (i / sides) * Math.PI * 2;
    const t1 = ((i + 1) / sides) * Math.PI * 2;
    const a: Point = [cx + Math.cos(t0) * inner, y, cz + Math.sin(t0) * inner];
    const b: Point = [cx + Math.cos(t1) * inner, y, cz + Math.sin(t1) * inner];
    const c: Point = [cx + Math.cos(t1) * outer, y, cz + Math.sin(t1) * outer];
    const d: Point = [cx + Math.cos(t0) * outer, y, cz + Math.sin(t0) * outer];
    builder.quad(key, a, b, c, d, expected);
  }
}

/** Inward-facing basin wall, so the water sits inside stone rather than on it. */
function innerWall(
  builder: MeshBuilder,
  key: MaterialKey,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  radius: number,
  sides: number,
): void {
  for (let i = 0; i < sides; i++) {
    const t0 = (i / sides) * Math.PI * 2;
    const t1 = ((i + 1) / sides) * Math.PI * 2;
    const mid = (t0 + t1) / 2;
    const a: Point = [cx + Math.cos(t0) * radius, y0, cz + Math.sin(t0) * radius];
    const b: Point = [cx + Math.cos(t1) * radius, y0, cz + Math.sin(t1) * radius];
    const c: Point = [cx + Math.cos(t1) * radius, y1, cz + Math.sin(t1) * radius];
    const d: Point = [cx + Math.cos(t0) * radius, y1, cz + Math.sin(t0) * radius];
    builder.quad(key, a, b, c, d, [-Math.cos(mid), 0, -Math.sin(mid)]);
  }
}

interface FountainScale {
  /** Base height of the stepped plinth. */
  y: number;
  plinth: number;
  wall: number;
  rim: number;
  inner: number;
  /** Inner radius of the upper rim ring; the baseline lip is slightly wider. */
  lip: number;
  basin: number;
  water: number;
}

/** The original room-scale fountain used by the rendered baseline. */
const LEGACY_FOUNTAIN: FountainScale = {
  y: ROOM_Y,
  plinth: 1.28,
  wall: 1.02,
  rim: 1.18,
  inner: 0.78,
  lip: 0.74,
  basin: 0.78,
  water: 0.76,
};

/** The smaller paving-seated fountain used by the composed inner district. */
const INNER_FOUNTAIN: FountainScale = {
  y: PLATE + 0.01,
  plinth: 1.14,
  wall: 0.92,
  rim: 1.04,
  inner: 0.72,
  lip: 0.72,
  basin: 0.72,
  water: 0.7,
};

/**
 * A small tiered stone fountain with a broad seating rim, centred on the
 * supplied focus. Water uses the existing `water` role; stone uses the room's
 * existing `stone` role. No new material, asset, or stage is introduced.
 */
function fountain(
  stone: MeshBuilder,
  water: MeshBuilder,
  cx: number,
  cz: number,
  scale: FountainScale,
): void {
  const sides = 32;
  const { y } = scale;

  // Stepped plinth: reads as a place you can walk up to and sit on.
  stone.cylinder('stone', cx, cz, y, y + 0.07, scale.plinth, scale.plinth, sides, true);

  // Basin outer wall, wide seating rim, and the underside of the overhang.
  stone.cylinder('stone', cx, cz, y + 0.07, y + 0.4, scale.wall, scale.wall, sides, false);
  stone.cylinder('stone', cx, cz, y + 0.4, y + 0.46, scale.rim, scale.rim, sides, false);
  ring(stone, 'stone', cx, cz, y + 0.4, scale.wall, scale.rim, sides, false);
  ring(stone, 'stone', cx, cz, y + 0.46, scale.lip, scale.rim, sides, true);
  innerWall(stone, 'stone', cx, cz, y + 0.1, y + 0.46, scale.inner, sides);

  // Basin floor and a water surface just below the seat rim.
  stone.cylinder('stone', cx, cz, y + 0.08, y + 0.09, scale.basin, scale.basin, sides, true);
  water.cylinder('water', cx, cz, y + 0.1, y + 0.115, scale.water, scale.water, sides, true);

  // Central pedestal, lower bowl and upper bowl: the readable fountain stack.
  stone.cylinder('stone', cx, cz, y + 0.115, y + 0.72, 0.16, 0.16, 12, false);
  stone.cylinder('stone', cx, cz, y + 0.72, y + 0.8, 0.34, 0.48, 20, true);
  water.cylinder('water', cx, cz, y + 0.805, y + 0.815, 0.4, 0.4, 20, true);
  stone.cylinder('stone', cx, cz, y + 0.815, y + 1.06, 0.08, 0.08, 10, false);
  stone.cylinder('stone', cx, cz, y + 1.06, y + 1.12, 0.18, 0.3, 16, true);
  water.cylinder('water', cx, cz, y + 1.125, y + 1.135, 0.24, 0.24, 16, true);

  // A still, thin jet with a small crown so the focus reads at gameplay range.
  water.cylinder('water', cx, cz, y + 1.135, y + 1.46, 0.018, 0.018, 8, false);
  water.ellipsoid('water', [cx, y + 1.46, cz], [0.06, 0.025, 0.06], 10, 3, 0);
}

/**
 * The rendered baseline rooms: a raised disc plus a low stone kerb at every
 * public-space focus, an edge planter, and the original fountain in the one
 * focal room. Kept unchanged for non-composed comparison plans.
 */
function legacyRooms(plan: PlacePlan): {
  room: BuiltMesh[];
  kerb: BuiltMesh[];
  fountainStone: BuiltMesh[];
  water: BuiltMesh[];
} {
  const room = new MeshBuilder();
  const kerb = new MeshBuilder();
  const fountainStone = new MeshBuilder();
  const water = new MeshBuilder();
  for (const space of plan.publicSpaces) {
    const cx = space.focus?.x ?? (space.x0 + space.x1) / 2;
    const cz = space.focus?.z ?? (space.z0 + space.z1) / 2;
    const span = Math.min(space.x1 - space.x0, space.z1 - space.z0);
    const radius = Math.max(1.8, Math.min(3.4, space.focus?.radius !== undefined ? space.focus.radius + 1.1 : span * 0.3));
    // Low stone kerb ring, then the warm room disc sits on top of it.
    kerb.cylinder('stone', cx, cz, PLATE, ROOM_Y - 0.02, radius + 0.12, radius + 0.1, 28, true);
    room.cylinder('stone', cx, cz, ROOM_Y - 0.04, ROOM_Y, radius, radius, 28, true);

    if (space.id === FOUNTAIN_ROOM) {
      // Replace the generic offset planter with the room's one real focus.
      fountain(fountainStone, water, cx, cz, LEGACY_FOUNTAIN);
      continue;
    }

    // A planter near the room edge, offset deterministically by id.
    const offsetX = radius * 0.55;
    const offsetZ = radius * 0.4;
    const px = cx - offsetX;
    const pz = cz + offsetZ;
    kerb.cylinder('stone', px, pz, PLATE, PLATE + 0.36, 0.52, 0.46, 16, true);
    room.cylinder('stone', px, pz, PLATE + 0.34, PLATE + 0.4, 0.42, 0.42, 16, true);
  }
  return {
    room: bake(room),
    kerb: bake(kerb),
    fountainStone: bake(fountainStone),
    water: bake(water),
  };
}

/**
 * The composed corner-pocket fountain, seated directly on the paving. There is
 * no raised room disc: the old 5 m stone cylinder dominated the foreground and
 * read as a second route surface. The fountain's own stepped stone plinth is
 * the focal treatment.
 */
function innerRooms(plan: PlacePlan): {
  fountainStone: BuiltMesh[];
  water: BuiltMesh[];
} {
  const fountainStone = new MeshBuilder();
  const water = new MeshBuilder();
  for (const space of plan.publicSpaces) {
    if (space.id !== FOUNTAIN_ROOM) continue;
    const cx = space.focus?.x ?? (space.x0 + space.x1) / 2;
    const cz = space.focus?.z ?? (space.z0 + space.z1) / 2;
    fountain(fountainStone, water, cx, cz, INNER_FOUNTAIN);
  }
  return {
    fountainStone: bake(fountainStone),
    water: bake(water),
  };
}

/**
 * Warm frontage strips along every declared street boundary.
 *
 * The kerb itself is not re-emitted here: `buildProductionKerbs` owns the one
 * strip per edge, and a second raised curb ring on top of it is what read as a
 * black seam against the light paving.
 */
function legacyStreets(plan: PlacePlan): BuiltMesh[] {
  const warm = new MeshBuilder();
  for (const street of plan.streets) {
    const rect = { x0: street.x0, z0: street.z0, x1: street.x1, z1: street.z1 };

    // A warm stone strip along the street's frontage keeps it distinct from the
    // pavement and gives the eye a band between sett and slab.
    if (street.kind === 'street' || street.kind === 'lane') {
      const depth = Math.min(2.4, rect.z1 - rect.z0);
      warm.box('stone', [(rect.x0 + rect.x1) / 2, OVERLAY_Y, rect.z1 - depth / 2], [rect.x1 - rect.x0, 0.02, depth]);
    }
  }
  return bake(warm);
}

/**
 * Kerb lines along the long edges of the declared streets and lanes, plus a
 * narrow warm frontage strip. Footways are deliberately not ringed: their
 * outer edge stays flush with the public room so the room reads as connected.
 * Lanes keep only their long edges, so an alley mouth never lays a transverse
 * kerb across the footway it joins. The kerb strip itself comes from
 * `buildProductionKerbs`; this pass only owns the frontage bands.
 */
function passageFrontage(warm: MeshBuilder, rect: Rect): void {
  const width = rect.x1 - rect.x0;
  const band = Math.min(0.34, width * 0.24);
  const inset = Math.min(0.2, width * 0.18);
  const z0 = rect.z0 + 0.08;
  const z1 = rect.z1 - 0.08;
  if (band <= 0.04 || z1 - z0 <= 0.1) return;
  const depth = z1 - z0;
  warm.box('stone', [rect.x0 + inset + band / 2, OVERLAY_Y, (z0 + z1) / 2], [band, 0.02, depth]);
  warm.box('stone', [rect.x1 - inset - band / 2, OVERLAY_Y, (z0 + z1) / 2], [band, 0.02, depth]);
}

function innerStreets(plan: PlacePlan): BuiltMesh[] {
  const warm = new MeshBuilder();
  for (const street of plan.streets) {
    if (street.kind === 'sidewalk') continue;
    const rect = { x0: street.x0, z0: street.z0, x1: street.x1, z1: street.z1 };

    // A narrow warm stone strip along the street's frontage keeps it distinct
    // from the pavement without narrowing the carriageway. Frontage passages
    // instead carry a band down each long edge, so the slot reads as a paved
    // side street rather than a bare gap between masses.
    const passage = PASSAGE_STREET_IDS.has(street.id);
    if ((street.kind === 'street' || street.kind === 'lane') && !passage) {
      const depth = Math.min(0.8, rect.z1 - rect.z0);
      warm.box('stone', [(rect.x0 + rect.x1) / 2, OVERLAY_Y, rect.z1 - depth / 2], [rect.x1 - rect.x0, 0.02, depth]);
    }
    if (passage) passageFrontage(warm, rect);
  }
  return bake(warm);
}

/** Cool inner bands around the public rooms, so rooms read cooler than streets. */
function roomBands(plan: PlacePlan): BuiltMesh[] {
  const cool = new MeshBuilder();
  for (const space of plan.publicSpaces) {
    const band = Math.min(2.2, (space.x1 - space.x0) / 4, (space.z1 - space.z0) / 4);
    if (!(band > 0.1)) continue;
    const y = OVERLAY_Y + 0.004;
    cool.box('paving', [(space.x0 + space.x1) / 2, y, space.z0 + band / 2], [space.x1 - space.x0, 0.02, band]);
    cool.box('paving', [(space.x0 + space.x1) / 2, y, space.z1 - band / 2], [space.x1 - space.x0, 0.02, band]);
    cool.box('paving', [space.x0 + band / 2, y, (space.z0 + space.z1) / 2], [band, 0.02, space.z1 - space.z0]);
    cool.box('paving', [space.x1 - band / 2, y, (space.z0 + space.z1) / 2], [band, 0.02, space.z1 - space.z0]);
  }
  return bake(cool);
}

/**
 * Warm cross-paths through the large garden rooms. A wide open room with only
 * an edge band still reads as one slab; two narrow bands parse it into beds and
 * walks without adding a new surface or a per-tile pattern.
 */
function gardenPaths(plan: PlacePlan): BuiltMesh[] {
  const warm = new MeshBuilder();
  for (const space of plan.publicSpaces) {
    const width = space.x1 - space.x0;
    const depth = space.z1 - space.z0;
    if (space.kind !== 'plaza' || width < 8 || depth < 4) continue;
    const y = OVERLAY_Y + 0.008;
    const cx = (space.x0 + space.x1) / 2;
    const cz = (space.z0 + space.z1) / 2;
    warm.box('stone', [cx, y, cz], [width, 0.02, 1.2]);
    warm.box('stone', [cx, y, cz], [1.2, 0.02, depth]);
  }
  return bake(warm);
}

/** All designed-ground groups, in a stable order. */
export function buildDesignGround(plan: PlacePlan): DesignGroundGroup[] {
  const cool = roomBands(plan);
  const paths = gardenPaths(plan);
  // One kerb strip per edge, bound once to the mid-tone kerb surface.
  const kerb = buildProductionKerbs(plan);

  if (isInnerDistrictPlan(plan)) {
    const { fountainStone, water } = innerRooms(plan);
    const warm = innerStreets(plan);
    const groups: DesignGroundGroup[] = [
      { name: 'ground-fountain-stone', meshes: fountainStone, surface: 'stone' },
      { name: 'ground-fountain-water', meshes: water, surface: 'water' },
      { name: 'ground-kerb', meshes: kerb, surface: 'warmJoints' },
      { name: 'ground-warm-strip', meshes: warm, surface: 'warmJoints' },
      { name: 'ground-garden-path', meshes: paths, surface: 'warmJoints' },
      { name: 'ground-cool-band', meshes: cool, surface: 'coolJoints' },
    ];
    return groups.filter((group) => group.meshes.length > 0);
  }

  const { room, kerb: roomKerb, fountainStone, water } = legacyRooms(plan);
  const warm = legacyStreets(plan);
  const groups: DesignGroundGroup[] = [
    { name: 'ground-curb', meshes: roomKerb, surface: 'stone' },
    { name: 'ground-fountain-stone', meshes: fountainStone, surface: 'stone' },
    { name: 'ground-fountain-water', meshes: water, surface: 'water' },
    { name: 'ground-kerb', meshes: kerb, surface: 'warmJoints' },
    { name: 'ground-room', meshes: room, surface: 'room' },
    { name: 'ground-warm-strip', meshes: warm, surface: 'warmJoints' },
    { name: 'ground-garden-path', meshes: paths, surface: 'warmJoints' },
    { name: 'ground-cool-band', meshes: cool, surface: 'coolJoints' },
  ];
  return groups.filter((group) => group.meshes.length > 0);
}

/** Convenience for callers that only need the material keys used. */
export const DESIGN_KEYS: readonly MaterialKey[] = ['stone', 'paving', 'water'];
