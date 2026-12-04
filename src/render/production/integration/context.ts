/**
 * Outer district composition for the flagged production preview.
 *
 * This module is the outer-fabric counterpart of the inner district plan. It is
 * a pure consumer of `PlacePlan`: it never mutates the input, never touches the
 * inner plan's buildings, streets, sites, ground, canal, props, vegetation or
 * anchors, and it never imports a scene, a renderer or the inner district
 * helper. It returns
 *
 * - a revised plan whose only changed field is the ambient `railway` (the
 *   tower, background fabric and every inner field stay deep-equal), and
 * - grouped, economical perimeter meshes that replace the scene-level context
 *   rows removed by the integration task.
 *
 * Railway. The pinned 4.0 m deck is invisible from the opening: the lane-house
 * and right-neighbour roofs sit between the camera and the train. The owner
 * authorized a reversible north relocation/extension/elevation for legibility,
 * so the deck rises to 7.2 m (train roof 8.84 m) while staying below the tower
 * crown and the opening roofline. The path is anchored to the tower's actual
 * entrance: it runs 3.7 m in front of the tower frontage, starts west of the
 * tower, and its east end sits inside the tower's x-envelope but still south of
 * the tower frontage, so a southern camera sees it against rather than behind
 * the tower. The piers keep the 11.55..13.85 approach strip clear. `buildRailwayMeshes`,
 * `railwayProtection` and the `PlaceRailwayPlan` shape are unchanged; the
 * scene integration keeps applying protection from the composed plan.
 *
 * Context fabric. The replaced scene rows were ~28 full-kit buildings on a
 * fixed 12-14 m cadence. These context meshes are staggered, varied blocks on
 * two depth layers per side, with a dedicated West/East street outlet, a north
 * lane outlet and a south mews outlet, a canal gap that lets the water continue
 * out of the district, and a layered skyline that steps up behind the frontage.
 * The west outlet carries a short grouped paving continuation from the authored
 * cross-street to the flank face, so the street does not end in a blank apron.
 * They are grouped per material by `bakeMeshes`, so the whole perimeter is a
 * handful of draw calls and a few thousand triangles, cheaper than the rows it
 * replaces.
 *
 * Height convention. Blocks are authored at local y 0; the scene integrator
 * stands the whole outer mesh on the production plate (`PLATE`). The west
 * paving is authored from `-PLATE` to 0 / -0.02 so that lift lands its surface at
 * the same height as the approach paving rather than on top of it.
 *
 * Pure: no PlayCanvas, DOM, clock, storage or randomness.
 */
import { PLATE } from '../../layout';
import { MeshBuilder, bakeMeshes } from '../buildings/kit';
import type { BuiltMesh, MaterialKey, PlacePlan, PlaceRailwayPlan } from '../contract';

/** The ambient tower that orients the production preview. */
const TOWER_ID = 'nocity-tower';

/**
 * Deck top for the north viaduct. Chosen from the opening sightline: the train
 * roof clears the right-neighbour ridge and the deck clears the lane-house
 * eave, while the tower crown (17 m) still dominates.
 */
const RAIL_DECK_Y = 7.2;
/** In front of the tower's south frontage; preserves the pinned 3.7 m relation. */
const RAIL_FRONT_OFFSET = 3.7;
/** Distance west of the tower centre at which the viaduct starts. */
const RAIL_WEST_OFFSET = 8.9;
/** The east end tucks behind the tower's west silhouette. */
const RAIL_EAST_TUCK = 0.3;
/** Rail values that are not legibility-driven stay at the pinned functional values. */
const RAIL_WIDTH = 1.9;
const RAIL_PIER_EVERY = 3.7;
/** Train centre as a fraction of the path; keeps the whole train visible west of the lane-house. */
const RAIL_TRAIN_AT = 0.34;
/** Sky enclosure limit; anything outside cannot be seen and is not worth paying for. */
const SKY_WEST = -85;
const SKY_EAST = 95;
const SKY_NORTH = -70;
const SKY_SOUTH = 75;
/** Extra clearance kept between outer fabric and the canal channel. */
const CANAL_MARGIN = 2.5;
/** West row frontage setback from the plan's west bound. */
const WEST_NEAR_SETBACK = 22;
const WEST_FAR_SETBACK = 30;
/**
 * Local paving tops for the west continuation. The integration stands the whole
 * outer mesh on the production plate, so these land the continuation flush with
 * the approach paving (walk top `PLATE`, street top `PLATE - 0.02`).
 */
const JOIN_WALK_TOP = 0;
const JOIN_STREET_TOP = -0.02;

type Side = 'north' | 'south' | 'west' | 'east';
type RoofKind = 'gable' | 'hip' | 'flat';

export interface OuterDistrictComposition {
  /** A revised plan; only `railway` differs from the input. */
  plan: PlacePlan;
  /**
   * Grouped perimeter geometry. Fabric is authored at plate y 0; the west paving
   * spans local -PLATE..0 so the production plate lift lands it flush with the
   * approach.
   */
  meshes: BuiltMesh[];
}

interface BlockDef {
  /** Start along the band axis, relative to the band origin. */
  at: number;
  width: number;
  eave: number;
  ridge: number;
  roof: RoofKind;
  /** Material variation index; wraps over `BODY_MATERIALS`. */
  palette: number;
}

interface OuterBlock extends BlockDef {
  side: Side;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface RowDef {
  side: Side;
  /** City-facing plane: z for north/south, x for west/east. */
  front: number;
  depth: number;
  /** Axis origin (bounds x for north/south, bounds z for west/east). */
  origin: number;
  blocks: readonly BlockDef[];
}

/** Quiet context walls; roof/stone trim carries the rest of the silhouette. */
const BODY_MATERIALS: readonly MaterialKey[] = ['plaster', 'stone', 'paintedWood', 'plaster', 'stone'];

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** The tower's world entrance, or a neutral centre for plans without the landmark. */
function towerAnchor(plan: PlacePlan): { x: number; frontZ: number } {
  const tower = plan.background.find((spec) => spec.id === TOWER_ID);
  if (tower) {
    return {
      x: tower.entrance?.x ?? tower.x,
      frontZ: tower.entrance?.z ?? tower.z + tower.depth / 2,
    };
  }
  return {
    x: (plan.bounds.x0 + plan.bounds.x1) / 2,
    frontZ: plan.bounds.z0,
  };
}

/**
 * The revised north railway: a straight, supported, elevated deck anchored to
 * the tower entrance, with the static train kept fully west of the lane-house.
 * Fresh objects on every call.
 */
export function outerRailwayPlan(plan: PlacePlan): PlaceRailwayPlan {
  const tower = towerAnchor(plan);
  const start = round(tower.x - RAIL_WEST_OFFSET);
  const end = round(tower.x + RAIL_EAST_TUCK);
  const z = round(tower.frontZ + RAIL_FRONT_OFFSET);
  return {
    points: [
      { x: start, z },
      { x: end, z },
    ],
    width: RAIL_WIDTH,
    deckY: RAIL_DECK_Y,
    pierEvery: RAIL_PIER_EVERY,
    wallHeight: 0,
    trainAt: RAIL_TRAIN_AT,
  };
}

// ---------------------------------------------------------------------------
// Authored fabric bands (relative to the plan bounds; no random variation)
// ---------------------------------------------------------------------------

/**
 * North fabric, near layer: staggered eave/ridge pairs, roof variety and two
 * canal-adjacent gaps. The middle gap is also where the elevated deck is seen
 * from the opening, so this layer stays low enough not to cap the viaduct.
 */
const NORTH_NEAR: readonly BlockDef[] = [
  { at: -12, width: 8, eave: 7.2, ridge: 8.4, roof: 'gable', palette: 0 },
  { at: -2, width: 6, eave: 8.6, ridge: 9.6, roof: 'hip', palette: 1 },
  { at: 6, width: 7, eave: 6.6, ridge: 7.4, roof: 'flat', palette: 2 },
  { at: 15, width: 7, eave: 9.0, ridge: 10.2, roof: 'gable', palette: 3 },
  { at: 24, width: 6, eave: 7.8, ridge: 8.9, roof: 'gable', palette: 0 },
  { at: 32, width: 6, eave: 8.8, ridge: 9.8, roof: 'flat', palette: 1 },
  { at: 40, width: 8, eave: 6.9, ridge: 8.0, roof: 'hip', palette: 4 },
  { at: 50, width: 8, eave: 9.4, ridge: 10.6, roof: 'gable', palette: 2 },
  { at: 73, width: 7, eave: 7.6, ridge: 8.8, roof: 'gable', palette: 0 },
  { at: 82, width: 4, eave: 8.4, ridge: 9.9, roof: 'flat', palette: 1 },
];

/** North fabric, far layer: the taller, offset skyline mass. */
const NORTH_FAR: readonly BlockDef[] = [
  { at: -16, width: 12, eave: 11.5, ridge: 13.2, roof: 'gable', palette: 1 },
  { at: -1, width: 11, eave: 13.2, ridge: 14.8, roof: 'hip', palette: 3 },
  { at: 10, width: 9, eave: 10.4, ridge: 12.0, roof: 'flat', palette: 0 },
  { at: 22, width: 12, eave: 14.0, ridge: 15.6, roof: 'gable', palette: 4 },
  { at: 36, width: 12, eave: 12.1, ridge: 13.6, roof: 'hip', palette: 2 },
  { at: 73, width: 12, eave: 13.6, ridge: 15.2, roof: 'gable', palette: 1 },
  { at: 87, width: 12, eave: 10.8, ridge: 12.4, roof: 'flat', palette: 0 },
];

/** South fabric, near layer, with a mews outlet at the authored gap. */
const SOUTH_NEAR: readonly BlockDef[] = [
  { at: -8, width: 8, eave: 6.5, ridge: 7.7, roof: 'gable', palette: 4 },
  { at: 2, width: 8, eave: 8.2, ridge: 9.4, roof: 'hip', palette: 1 },
  { at: 12, width: 8, eave: 5.8, ridge: 6.8, roof: 'flat', palette: 3 },
  { at: 22, width: 6, eave: 7.4, ridge: 8.6, roof: 'gable', palette: 0 },
  { at: 35, width: 7, eave: 8.8, ridge: 9.9, roof: 'gable', palette: 2 },
  { at: 44, width: 8, eave: 6.7, ridge: 7.9, roof: 'hip', palette: 4 },
  { at: 54, width: 6, eave: 7.9, ridge: 9.1, roof: 'flat', palette: 1 },
  { at: 73, width: 8, eave: 6.4, ridge: 7.6, roof: 'gable', palette: 0 },
  { at: 83, width: 7, eave: 8.6, ridge: 9.8, roof: 'hip', palette: 3 },
];

/** South fabric, far layer. */
const SOUTH_FAR: readonly BlockDef[] = [
  { at: -12, width: 12, eave: 10.5, ridge: 12.0, roof: 'gable', palette: 2 },
  { at: 2, width: 12, eave: 12.6, ridge: 14.2, roof: 'hip', palette: 0 },
  { at: 16, width: 10, eave: 9.8, ridge: 11.4, roof: 'flat', palette: 4 },
  { at: 28, width: 12, eave: 13.4, ridge: 15.0, roof: 'gable', palette: 1 },
  { at: 41, width: 12, eave: 11.2, ridge: 12.8, roof: 'hip', palette: 3 },
  { at: 72, width: 12, eave: 12.8, ridge: 14.4, roof: 'gable', palette: 2 },
  { at: 86, width: 12, eave: 10.2, ridge: 11.6, roof: 'flat', palette: 0 },
];

/** West fabric, near layer: two flank rows with the primary street gap. */
const WEST_NEAR: readonly BlockDef[] = [
  { at: 2, width: 8, eave: 7.5, ridge: 8.8, roof: 'gable', palette: 1 },
  { at: 12, width: 8, eave: 9.0, ridge: 10.1, roof: 'hip', palette: 4 },
  { at: 22, width: 6, eave: 6.4, ridge: 7.4, roof: 'flat', palette: 0 },
  { at: 30, width: 4, eave: 8.2, ridge: 9.2, roof: 'gable', palette: 2 },
  { at: 42, width: 6, eave: 7.0, ridge: 8.2, roof: 'gable', palette: 3 },
  { at: 50, width: 8, eave: 8.8, ridge: 9.9, roof: 'hip', palette: 1 },
];

/** West fabric, far layer: the street closes on a cross-street terminus. */
const WEST_FAR: readonly BlockDef[] = [
  { at: 0, width: 12, eave: 11.0, ridge: 12.6, roof: 'gable', palette: 0 },
  { at: 14, width: 12, eave: 13.2, ridge: 14.8, roof: 'hip', palette: 2 },
  { at: 28, width: 4, eave: 10.4, ridge: 11.4, roof: 'flat', palette: 4 },
  { at: 34, width: 8, eave: 9.5, ridge: 11.2, roof: 'gable', palette: 1 },
  { at: 44, width: 10, eave: 12.8, ridge: 14.2, roof: 'gable', palette: 3 },
  { at: 56, width: 10, eave: 10.6, ridge: 12.0, roof: 'flat', palette: 0 },
];

/** East fabric, near layer: the east continuation street gap is kept open. */
const EAST_NEAR: readonly BlockDef[] = [
  { at: 2, width: 8, eave: 7.4, ridge: 8.7, roof: 'gable', palette: 3 },
  { at: 12, width: 8, eave: 8.8, ridge: 9.9, roof: 'hip', palette: 1 },
  { at: 22, width: 8, eave: 6.6, ridge: 7.8, roof: 'flat', palette: 4 },
  { at: 43, width: 7, eave: 8.2, ridge: 9.3, roof: 'gable', palette: 0 },
  { at: 52, width: 8, eave: 6.9, ridge: 8.0, roof: 'hip', palette: 2 },
];

/** East fabric, far layer. */
const EAST_FAR: readonly BlockDef[] = [
  { at: 1, width: 12, eave: 11.6, ridge: 13.2, roof: 'gable', palette: 2 },
  { at: 15, width: 12, eave: 13.8, ridge: 15.4, roof: 'hip', palette: 0 },
  { at: 29, width: 7, eave: 10.6, ridge: 12.0, roof: 'flat', palette: 4 },
  { at: 43, width: 10, eave: 12.4, ridge: 13.8, roof: 'gable', palette: 1 },
  { at: 55, width: 9, eave: 9.4, ridge: 10.8, roof: 'hip', palette: 3 },
];

function blockRect(
  side: Side,
  front: number,
  depth: number,
  origin: number,
  block: BlockDef,
): { x0: number; x1: number; z0: number; z1: number } {
  const start = origin + block.at;
  switch (side) {
    case 'north':
      return { x0: start, x1: start + block.width, z0: front - depth, z1: front };
    case 'south':
      return { x0: start, x1: start + block.width, z0: front, z1: front + depth };
    case 'west':
      return { x0: front - depth, x1: front, z0: start, z1: start + block.width };
    case 'east':
    default:
      return { x0: front, x1: front + depth, z0: start, z1: start + block.width };
  }
}

/** Widest canal envelope plus a margin; north/south fabric must not straddle it. */
function canalExclusion(plan: PlacePlan): { min: number; max: number } {
  const points = plan.canal.points;
  if (points.length === 0) return { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY };
  const half = (Math.max(...plan.canal.widths, 0) || 0) / 2;
  const edge = half + Math.max(0, plan.canal.bankWidth) + CANAL_MARGIN;
  return {
    min: Math.min(...points.map((point) => point.x)) - edge,
    max: Math.max(...points.map((point) => point.x)) + edge,
  };
}

/** The authored rows resolved against the plan's own bounds. */
function outerRows(plan: PlacePlan): OuterBlock[] {
  const bounds = plan.bounds;
  const rows: RowDef[] = [
    { side: 'north', front: bounds.z0 - 8, depth: 7, origin: bounds.x0, blocks: NORTH_NEAR },
    { side: 'north', front: bounds.z0 - 18, depth: 8, origin: bounds.x0, blocks: NORTH_FAR },
    { side: 'south', front: bounds.z1 + 6, depth: 7, origin: bounds.x0, blocks: SOUTH_NEAR },
    { side: 'south', front: bounds.z1 + 16, depth: 8, origin: bounds.x0, blocks: SOUTH_FAR },
    { side: 'west', front: bounds.x0 - WEST_NEAR_SETBACK, depth: 6, origin: bounds.z0, blocks: WEST_NEAR },
    { side: 'west', front: bounds.x0 - WEST_FAR_SETBACK, depth: 7, origin: bounds.z0, blocks: WEST_FAR },
    { side: 'east', front: bounds.x1 + 10, depth: 7, origin: bounds.z0, blocks: EAST_NEAR },
    { side: 'east', front: bounds.x1 + 22, depth: 8, origin: bounds.z0, blocks: EAST_FAR },
  ];
  const canal = canalExclusion(plan);
  const out: OuterBlock[] = [];
  for (const row of rows) {
    for (const block of row.blocks) {
      const rect = blockRect(row.side, row.front, row.depth, row.origin, block);
      // The canal leaves the district north and south; keep its sight line open.
      if ((row.side === 'north' || row.side === 'south') && rect.x1 > canal.min && rect.x0 < canal.max) {
        continue;
      }
      // Sky enclosure: do not pay for geometry behind the painted backdrop.
      if (rect.x0 < SKY_WEST || rect.x1 > SKY_EAST || rect.z0 < SKY_NORTH || rect.z1 > SKY_SOUTH) {
        continue;
      }
      out.push({ ...block, side: row.side, ...rect });
    }
  }
  return out;
}

interface Footprint {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface WestStreetJoin {
  /** Carriageway continuation from the authored cross-street to the flank terminus. */
  street: Footprint;
  /** Footways that fill the flank gap on both sides of the carriageway. */
  sidewalks: readonly Footprint[];
  /** Union of the carriageway and both footways. */
  footprint: Footprint;
}

/** Resolved outer block footprints, for join and clearance proofs. */
export function outerFootprints(plan: PlacePlan): Footprint[] {
  return outerRows(plan).map(({ x0, x1, z0, z1 }) => ({ x0, x1, z0, z1 }));
}

/**
 * Short continuation of the authored west street across the outer setback.
 *
 * Dimensions come from the plan's own west patches (`west-cross-street` and
 * `west-seam-street`/`west-seam-sidewalk`) and from the resolved WEST_NEAR gap:
 * the paving starts at the cross-street's west edge, fills the opening between
 * the two near blocks and stops at the far row's facade. It therefore joins the
 * existing paving at both ends without entering the plan bounds or any outer
 * block footprint.
 */
export function westStreetJoin(plan: PlacePlan): WestStreetJoin | null {
  const cross = plan.ground.patches.find((patch) => patch.id === 'west-cross-street');
  const street = plan.ground.patches.find((patch) => patch.id === 'west-seam-street');
  if (!cross || !street) return null;

  const blocks = outerRows(plan);
  const nearFront = plan.bounds.x0 - WEST_NEAR_SETBACK;
  const farFront = plan.bounds.x0 - WEST_FAR_SETBACK;
  const near = blocks.filter((block) => block.side === 'west' && Math.abs(block.x1 - nearFront) < 1e-6);
  const far = blocks.filter((block) => block.side === 'west' && Math.abs(block.x1 - farFront) < 1e-6);
  if (near.length === 0) return null;

  // The flank opening is the gap between the near blocks flanking the street.
  const z0 = near
    .filter((block) => block.z1 <= street.z0)
    .reduce((edge, block) => Math.max(edge, block.z1), Number.NEGATIVE_INFINITY);
  const z1 = near
    .filter((block) => block.z0 >= street.z1)
    .reduce((edge, block) => Math.min(edge, block.z0), Number.POSITIVE_INFINITY);
  if (!Number.isFinite(z0) || !Number.isFinite(z1) || z1 - z0 <= 0.01) return null;

  // The far row closes the vista; stop at its face nearest the street.
  const terminus = far
    .filter((block) => block.z1 > z0 && block.z0 < z1)
    .reduce((face, block) => Math.max(face, block.x1), farFront);

  const x0 = Math.min(terminus, nearFront);
  const x1 = cross.x0;
  if (x1 - x0 <= 0.01 || x1 >= plan.bounds.x0) return null;

  const sidewalks = [
    { x0, x1, z0, z1: street.z0 },
    { x0, x1, z0: street.z1, z1 },
  ].filter((rect) => rect.z1 - rect.z0 > 0.01);

  return {
    street: { x0, x1, z0: street.z0, z1: street.z1 },
    sidewalks,
    footprint: { x0, x1, z0, z1 },
  };
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Roof overhang past the eave. */
const ROOF_OVERHANG = 0.35;
/** Cornice depth and thickness. */
const CORNICE_DEPTH = 0.25;
const CORNICE_HEIGHT = 0.16;
/** Ridge inset for a hipped roof. */
const HIP_INSET = 0.22;

function emitGableOrHipRoof(builder: MeshBuilder, block: OuterBlock, hip: boolean): void {
  const x0 = block.x0 - ROOF_OVERHANG;
  const x1 = block.x1 + ROOF_OVERHANG;
  const z0 = block.z0 - ROOF_OVERHANG;
  const z1 = block.z1 + ROOF_OVERHANG;
  const eave = block.eave + 0.06;
  const ridge = Math.max(block.ridge, eave + 0.4);
  const zm = (z0 + z1) / 2;
  const inset = hip ? Math.min(HIP_INSET * (x1 - x0), (x1 - x0) / 2 - 0.1) : 0;
  const rx0 = x0 + inset;
  const rx1 = x1 - inset;
  const up = 0.55;
  const strong = 0.84;

  // Two long slopes. Origami expected normals keep the winding correct.
  builder.quad('roof', [x0, eave, z0], [x1, eave, z0], [rx1, ridge, zm], [rx0, ridge, zm], [0, up, -strong]);
  builder.quad('roof', [x1, eave, z1], [x0, eave, z1], [rx0, ridge, zm], [rx1, ridge, zm], [0, up, strong]);
  // Hip ends; a gable keeps a vertical triangular tympanum.
  if (hip) {
    builder.flat('roof', [x0, eave, z1], [x0, eave, z0], [rx0, ridge, zm], [-1, up, 0]);
    builder.flat('roof', [x1, eave, z0], [x1, eave, z1], [rx1, ridge, zm], [1, up, 0]);
  } else {
    builder.flat('plaster', [x0, eave, z0], [x0, eave, z1], [rx0, ridge, zm], [-1, 0, 0]);
    builder.flat('plaster', [x1, eave, z1], [x1, eave, z0], [rx1, ridge, zm], [1, 0, 0]);
  }
}

function emitWindows(builder: MeshBuilder, block: OuterBlock, index: number): void {
  if (block.eave < 5.4 || block.width < 4) return;
  const key: MaterialKey = index % 3 === 0 ? 'windowGlow' : 'glass';
  const rows = [2.1, 4.4];
  const columns = 3;
  const margin = 1.1;
  const usable = block.width - margin * 2;
  const spacing = usable / columns;
  const windowWidth = Math.min(0.9, spacing * 0.55);
  const windowHeight = 1.0;
  const proud = 0.02;

  for (const y of rows) {
    for (let c = 0; c < columns; c++) {
      const along = margin + spacing * (c + 0.5);
      const y0 = y;
      const y1 = y + windowHeight;
      if (y1 > block.eave - 0.5) continue;
      switch (block.side) {
        case 'north': {
          const z = block.z1 + proud;
          const x = block.x0 + along - windowWidth / 2;
          builder.quad(key, [x, y0, z], [x + windowWidth, y0, z], [x + windowWidth, y1, z], [x, y1, z], [0, 0, 1]);
          break;
        }
        case 'south': {
          const z = block.z0 - proud;
          const x = block.x0 + along - windowWidth / 2;
          builder.quad(key, [x + windowWidth, y0, z], [x, y0, z], [x, y1, z], [x + windowWidth, y1, z], [0, 0, -1]);
          break;
        }
        case 'west': {
          const x = block.x1 + proud;
          const z = block.z0 + along - windowWidth / 2;
          builder.quad(key, [x, y0, z + windowWidth], [x, y0, z], [x, y1, z], [x, y1, z + windowWidth], [1, 0, 0]);
          break;
        }
        case 'east': {
          const x = block.x0 - proud;
          const z = block.z0 + along - windowWidth / 2;
          builder.quad(key, [x, y0, z], [x, y0, z + windowWidth], [x, y1, z + windowWidth], [x, y1, z], [-1, 0, 0]);
          break;
        }
        default:
          break;
      }
    }
  }
}

function emitBlock(builder: MeshBuilder, block: OuterBlock, index: number): void {
  const cx = (block.x0 + block.x1) / 2;
  const cz = (block.z0 + block.z1) / 2;
  const w = block.x1 - block.x0;
  const d = block.z1 - block.z0;
  const body = BODY_MATERIALS[block.palette % BODY_MATERIALS.length]!;

  builder.box(body, [cx, block.eave / 2, cz], [w, block.eave, d]);
  // Plinth and cornice read at distance even without facade detail.
  builder.box('stone', [cx, 0.25, cz], [w + 0.18, 0.5, d + 0.18]);
  builder.box('stone', [cx, block.eave - 0.02, cz], [w + CORNICE_DEPTH * 2, CORNICE_HEIGHT, d + CORNICE_DEPTH * 2]);

  if (block.roof === 'flat') {
    builder.box('roof', [cx, block.eave + 0.19, cz], [w + ROOF_OVERHANG * 2, 0.24, d + ROOF_OVERHANG * 2]);
  } else {
    emitGableOrHipRoof(builder, block, block.roof === 'hip');
  }

  // One roof furniture note in three: stack, lift overrun or water tank.
  if (index % 3 === 0) {
    const base = block.roof === 'flat' ? block.eave + 0.31 : block.ridge - 0.2;
    const height = block.roof === 'flat' ? 1.5 : 1.1;
    builder.box('stone', [block.x0 + w * 0.28, base + height / 2, cz], [0.8, height, 0.8]);
  }

  emitWindows(builder, block, index);
}

/** One paving slab whose authored top is `top` in the outer mesh's local space. */
function emitSlab(builder: MeshBuilder, key: MaterialKey, rect: Footprint, top: number): void {
  const bottom = -PLATE;
  builder.box(
    key,
    [(rect.x0 + rect.x1) / 2, (bottom + top) / 2, (rect.z0 + rect.z1) / 2],
    [rect.x1 - rect.x0, top - bottom, rect.z1 - rect.z0],
  );
}

/**
 * Carry the authored west street into the outer flank. The scene stands the
 * outer mesh on the production plate, so the street/walk tops authored at 0 and
 * -0.02 land flush with the approach paving instead of floating above it.
 */
function emitWestStreetJoin(builder: MeshBuilder, plan: PlacePlan): void {
  const join = westStreetJoin(plan);
  if (!join) return;
  for (const walk of join.sidewalks) emitSlab(builder, 'paving', walk, JOIN_WALK_TOP);
  emitSlab(builder, 'stone', join.street, JOIN_STREET_TOP);
}

/** Grouped perimeter meshes; empty plan bounds still return a valid empty set. */
function buildOuterMeshes(plan: PlacePlan): BuiltMesh[] {
  const builder = new MeshBuilder();
  const blocks = outerRows(plan);
  blocks.forEach((block, index) => emitBlock(builder, block, index));
  emitWestStreetJoin(builder, plan);
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/**
 * Compose the outer district around an existing `PlacePlan`.
 *
 * Deterministic and side-effect free: repeated calls return deeply equal data,
 * the input is never mutated, and every returned railway point/array is fresh.
 */
export function composeOuterDistrict(plan: PlacePlan): OuterDistrictComposition {
  const railway = outerRailwayPlan(plan);
  return {
    plan: { ...plan, railway },
    meshes: buildOuterMeshes(plan),
  };
}
