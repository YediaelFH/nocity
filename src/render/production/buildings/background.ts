/**
 * Surrounding-fabric data for the production architecture.
 *
 * Eight muted masses in two stepped depth layers behind the reviewed frontage,
 * in the same local row space as `neighbours.ts`:
 *
 * - `x` is the footprint centre, running east as the running sum of widths
 *   within each layer (the first building is centred at `width / 2`);
 * - `z` is the row's frontage depth offset: `-11` is the near fabric layer and
 *   `-20` the backdrop layer. The row is authored on straight build-to lines,
 *   so `z` is not yet a world footprint centre; `placeBackgroundRow` resolves
 *   it;
 * - `facing = 2` (south) keeps the layers oriented with the neighbour row.
 *
 * The near layer is deliberately lower (6.0..7.1 m eaves) than the far layer
 * (8.4..10.8 m), so the two rows read as depth instead of one pale slab wall:
 * a low varied roofline in front, taller roofs and a staggered rear plane
 * behind. Between them the two layers use gable, flat, hip, mansard, sawtooth
 * and terrace roofs, four eave heights and steeper/shallower ridges, so no two
 * adjacent masses share a silhouette.
 *
 * Fabric is intentionally quieter than the frontage: muted palettes only
 * (2, 3, 4, 5), minimal features and no awnings, so it closes the frame
 * without competing with the named buildings. The table is deterministic data
 * plus pure functions: no PlayCanvas, DOM, clock or randomness.
 */
import type { BuildingSpec } from '../contract';

export const BACKGROUND_SPECS: readonly BuildingSpec[] = [
  {
    id: 'fabric-near-01',
    x: 4.2,
    z: -11,
    width: 8.4,
    depth: 7.5,
    height: 6.2,
    ridge: 6.9,
    floors: 2,
    facing: 2,
    style: 'townhouse',
    roof: 'gable',
    palette: 2,
    accent: 1,
    features: [],
    setback: 0,
  },
  {
    id: 'fabric-far-01',
    x: 5.1,
    z: -20,
    width: 10.2,
    depth: 8.5,
    height: 8.4,
    ridge: 9.2,
    floors: 3,
    facing: 2,
    style: 'warehouse',
    roof: 'hip',
    palette: 3,
    accent: 0,
    features: [],
    setback: 0.2,
  },
  {
    id: 'fabric-near-02',
    x: 12,
    z: -11,
    width: 7.2,
    depth: 6.5,
    height: 7.1,
    ridge: 7.8,
    floors: 2,
    facing: 2,
    style: 'garden-house',
    roof: 'flat',
    palette: 4,
    accent: 2,
    features: [],
    setback: 0.35,
  },
  {
    id: 'fabric-far-02',
    x: 16.2,
    z: -20,
    width: 12,
    depth: 9,
    height: 9.6,
    ridge: 10.8,
    floors: 3,
    facing: 2,
    style: 'townhouse',
    roof: 'mansard',
    palette: 5,
    accent: 3,
    features: ['dormer'],
    setback: 0.15,
  },
  {
    id: 'fabric-near-03',
    x: 22.2,
    z: -11,
    width: 13.2,
    depth: 10,
    height: 6.4,
    ridge: 9.5,
    floors: 2,
    facing: 2,
    style: 'workshop',
    roof: 'hip',
    palette: 3,
    accent: 4,
    features: [],
    setback: 0,
  },
  {
    id: 'fabric-far-03',
    x: 26.7,
    z: -20,
    width: 9,
    depth: 7,
    height: 8.8,
    ridge: 9.6,
    floors: 3,
    facing: 2,
    style: 'workshop',
    roof: 'sawtooth',
    palette: 2,
    accent: 4,
    features: [],
    setback: 0.25,
  },
  {
    id: 'fabric-near-04',
    x: 32.1,
    z: -11,
    width: 6.6,
    depth: 6.2,
    height: 6.0,
    ridge: 6.7,
    floors: 2,
    facing: 2,
    style: 'garden-house',
    roof: 'terrace',
    palette: 4,
    accent: 0,
    features: ['roof-terrace'],
    setback: 0.4,
  },
  {
    id: 'fabric-far-04',
    x: 36.9,
    z: -20,
    width: 11.4,
    depth: 11,
    height: 10.8,
    ridge: 12.0,
    floors: 3,
    facing: 2,
    style: 'arcade',
    roof: 'hip',
    palette: 5,
    accent: 2,
    features: [],
    setback: 0,
  },
];

/** The two stepped fabric layers, so a composition can budget them separately. */
export const FABRIC_LAYERS: readonly { z: number; ids: readonly string[] }[] = [
  {
    z: -11,
    ids: ['fabric-near-01', 'fabric-near-02', 'fabric-near-03', 'fabric-near-04'],
  },
  {
    z: -20,
    ids: ['fabric-far-01', 'fabric-far-02', 'fabric-far-03', 'fabric-far-04'],
  },
];

/** A point on a target frontage line plus the direction the row should face. */
export interface FabricRowOrigin {
  x: number;
  z: number;
  facing: 0 | 1 | 2 | 3;
}

/**
 * Rotate a local row point clockwise about the origin, matching the building
 * pose yaw: south-facing rows keep +x, then the run turns +z, -x, -z.
 */
function rotateRow(x: number, z: number, facing: 0 | 1 | 2 | 3): { x: number; z: number } {
  switch (facing) {
    case 0:
      return { x: -x, z: -z };
    case 1:
      return { x: z, z: -x };
    case 3:
      return { x: -z, z: x };
    case 2:
    default:
      return { x, z };
  }
}

/**
 * Place the authored fabric on a target frontage line.
 *
 * The near layer's front plane lands 11 m behind `origin` and the far layer
 * 20 m behind it, so the two-layer spacing survives placement. For `facing = 2`
 * the runs grow +x from `origin.x`; other facings rotate the whole block
 * clockwise about `origin`. Inputs are never mutated and every returned spec is
 * a fresh object.
 */
export function placeBackgroundRow(specs: readonly BuildingSpec[], origin: FabricRowOrigin): BuildingSpec[] {
  return specs.map((spec) => {
    const local = rotateRow(spec.x, spec.z - spec.depth / 2, origin.facing);
    const entrance =
      spec.entrance === undefined ? undefined : rotateRow(spec.entrance.x, spec.entrance.z, origin.facing);
    return {
      ...spec,
      x: origin.x + local.x,
      z: origin.z + local.z,
      facing: origin.facing,
      features: [...spec.features],
      ...(entrance === undefined ? {} : { entrance: { x: origin.x + entrance.x, z: origin.z + entrance.z } }),
    };
  });
}
