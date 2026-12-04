/**
 * Scene-level ground design on top of `production/place/ground.ts`.
 *
 * The composition builder owns the paving/kerb/drain meshes. This module adds
 * the designed rooms and street definition the district needs to read:
 * raised public-space discs with a stone kerb ring, curb lines along declared
 * streets, and two paving overlay bands so the ground is not one flat beige.
 * Pure: `BuiltMesh[]` out, no PlayCanvas and no DOM.
 */
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';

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

type Point = readonly [number, number, number];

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
): void {
  const sides = 32;
  const y = ROOM_Y;

  // Stepped plinth: reads as a place you can walk up to and sit on.
  stone.cylinder('stone', cx, cz, y, y + 0.07, 1.28, 1.28, sides, true);

  // Basin outer wall, wide seating rim, and the underside of the overhang.
  stone.cylinder('stone', cx, cz, y + 0.07, y + 0.4, 1.02, 1.02, sides, false);
  stone.cylinder('stone', cx, cz, y + 0.4, y + 0.46, 1.18, 1.18, sides, false);
  ring(stone, 'stone', cx, cz, y + 0.4, 1.02, 1.18, sides, false);
  ring(stone, 'stone', cx, cz, y + 0.46, 0.74, 1.18, sides, true);
  innerWall(stone, 'stone', cx, cz, y + 0.1, y + 0.46, 0.78, sides);

  // Basin floor and a water surface just below the seat rim.
  stone.cylinder('stone', cx, cz, y + 0.08, y + 0.09, 0.78, 0.78, sides, true);
  water.cylinder('water', cx, cz, y + 0.1, y + 0.115, 0.76, 0.76, sides, true);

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

/** Raised rooms at each public-space focus, with a low stone kerb ring. */
function rooms(plan: PlacePlan): {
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
      fountain(fountainStone, water, cx, cz);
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

/** Curb lines along every declared street boundary, and warm frontage strips. */
function streets(plan: PlacePlan): { curb: BuiltMesh[]; warm: BuiltMesh[] } {
  const curb = new MeshBuilder();
  const warm = new MeshBuilder();
  for (const street of plan.streets) {
    const width = 0.12;
    const height = 0.09;
    const midY = PLATE + height / 2;
    const rect = { x0: street.x0, z0: street.z0, x1: street.x1, z1: street.z1 };
    const edge = (x0: number, z0: number, x1: number, z1: number): void => {
      curb.box(
        'stone',
        [(x0 + x1) / 2, midY, (z0 + z1) / 2],
        [Math.max(0.02, x1 - x0), height, Math.max(0.02, z1 - z0)],
      );
    };
    edge(rect.x0, rect.z0, rect.x1, rect.z0 + width);
    edge(rect.x0, rect.z1 - width, rect.x1, rect.z1);
    edge(rect.x0, rect.z0, rect.x0 + width, rect.z1);
    edge(rect.x1 - width, rect.z0, rect.x1, rect.z1);

    // A warm stone strip along the street's frontage keeps it distinct from the
    // pavement and gives the eye a band between sett and slab.
    if (street.kind === 'street' || street.kind === 'lane') {
      const depth = Math.min(2.4, rect.z1 - rect.z0);
      warm.box('stone', [(rect.x0 + rect.x1) / 2, OVERLAY_Y, rect.z1 - depth / 2], [rect.x1 - rect.x0, 0.02, depth]);
    }
  }
  return { curb: bake(curb), warm: bake(warm) };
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
  const { room, kerb, fountainStone, water } = rooms(plan);
  const { curb, warm } = streets(plan);
  const cool = roomBands(plan);
  const paths = gardenPaths(plan);
  const groups: DesignGroundGroup[] = [
    { name: 'ground-curb', meshes: kerb, surface: 'stone' },
    { name: 'ground-fountain-stone', meshes: fountainStone, surface: 'stone' },
    { name: 'ground-fountain-water', meshes: water, surface: 'water' },
    { name: 'ground-street-curb', meshes: curb, surface: 'stone' },
    { name: 'ground-room', meshes: room, surface: 'room' },
    { name: 'ground-warm-strip', meshes: warm, surface: 'warmJoints' },
    { name: 'ground-garden-path', meshes: paths, surface: 'warmJoints' },
    { name: 'ground-cool-band', meshes: cool, surface: 'coolJoints' },
  ];
  return groups.filter((group) => group.meshes.length > 0);
}

/** Convenience for callers that only need the material keys used. */
export const DESIGN_KEYS: readonly MaterialKey[] = ['stone', 'paving', 'water'];
