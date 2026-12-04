/**
 * Neighbour-row data for the production architecture.
 *
 * Six distinct neighbour frontages on one build-to line, in local row space:
 *
 * - `x` is the footprint centre along the row, running east as the running sum
 *   of widths (the first building is centred at `width / 2`);
 * - `z` is the row's frontage depth offset, where `0` is the façade plane. The
 *   table is authored on a straight frontage, so `z` is not yet a world
 *   footprint centre; `placeNeighbourRow` resolves it;
 * - `facing = 2` (south) is the reviewed front.
 *
 * The row is deliberately a rhythm, not a repeated module: every adjacent pair
 * differs in eave height by at least 0.8 m, and roof, palette, accent, style,
 * setback and façade features vary across the row. Heights are sorted so a
 * composition can read the silhouette directly.
 *
 * This module is pure data and pure functions: no PlayCanvas, DOM, clock or
 * randomness. Types and feature vocabulary come from `../contract`.
 */
import type { BuildingSpec } from '../contract';

export const NEIGHBOUR_VARIANTS: readonly BuildingSpec[] = [
  {
    id: 'neighbour-workshop',
    x: 2.3,
    z: 0,
    width: 4.6,
    depth: 5.2,
    height: 5.2,
    ridge: 5.9,
    floors: 2,
    facing: 2,
    style: 'workshop',
    roof: 'sawtooth',
    palette: 3,
    accent: 1,
    features: ['storefront', 'sign'],
    setback: 0.15,
  },
  {
    id: 'neighbour-shophouse',
    x: 7.15,
    z: 0,
    width: 5.1,
    depth: 4.8,
    height: 6.2,
    ridge: 6.9,
    floors: 2,
    facing: 2,
    style: 'shophouse',
    roof: 'gable',
    palette: 1,
    accent: 0,
    features: ['storefront', 'awning', 'sign'],
    setback: 0,
  },
  {
    id: 'neighbour-inn',
    x: 12.5,
    z: 0,
    width: 5.6,
    depth: 6.2,
    height: 7.2,
    ridge: 8,
    floors: 2,
    facing: 2,
    style: 'inn',
    roof: 'hip',
    palette: 5,
    accent: 3,
    features: ['storefront', 'awning', 'balcony', 'shutters'],
    setback: 0.3,
  },
  {
    id: 'neighbour-townhouse',
    x: 18.35,
    z: 0,
    width: 6.1,
    depth: 5.6,
    height: 8.3,
    ridge: 9.1,
    floors: 3,
    facing: 2,
    style: 'townhouse',
    roof: 'mansard',
    palette: 0,
    accent: 2,
    features: ['bay', 'dormer', 'shutters'],
    setback: 0.45,
  },
  {
    id: 'neighbour-arcade',
    x: 24.75,
    z: 0,
    width: 6.7,
    depth: 7,
    height: 9.3,
    ridge: 10.1,
    floors: 3,
    facing: 2,
    style: 'arcade',
    roof: 'terrace',
    palette: 4,
    accent: 0,
    features: ['arcade', 'awning', 'string-lights', 'roof-terrace'],
    setback: 0,
  },
  {
    id: 'neighbour-tower',
    x: 31.65,
    z: 0,
    width: 7.1,
    depth: 6.6,
    height: 10.5,
    ridge: 11.3,
    floors: 4,
    facing: 2,
    style: 'corner-tower',
    roof: 'gable',
    palette: 2,
    accent: 4,
    features: ['sign', 'balcony', 'dormer'],
    setback: 0.6,
  },
];

/** Total frontage length of the row, in metres. */
export const NEIGHBOUR_ROW_WIDTH = NEIGHBOUR_VARIANTS.reduce((sum, spec) => sum + spec.width, 0);

/** A point on a target frontage line plus the direction the row should face. */
export interface RowOrigin {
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
 * Place the authored row on a target frontage line.
 *
 * The row's façade plane lands on `origin` and the footprint extends behind it
 * (opposite the facing normal). For `facing = 2` the run grows +x from
 * `origin.x` and every front plane stays at `origin.z`; other facings rotate
 * the whole row clockwise about `origin`. Inputs are never mutated and every
 * returned spec is a fresh object.
 */
export function placeNeighbourRow(specs: readonly BuildingSpec[], origin: RowOrigin): BuildingSpec[] {
  return specs.map((spec) => {
    // The authored `z` is the façade-plane offset; the footprint centre sits
    // half a depth behind that plane.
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
