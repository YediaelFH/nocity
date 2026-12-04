/**
 * Growth data for the C2 slice.
 *
 * The two neighbours are one façade generator fed from two specs, so the pair
 * proves the pattern is reusable instead of being two copies. This module is
 * data and arithmetic only: no PlayCanvas import, no canvas, no DOM. The
 * geometry that consumes it lives in `architecture.ts`.
 *
 * The values mirror the approved place plan (café anchor at (3.5, 0), left
 * terrace set back 0.3 m, right corner set back 0.8 m across the lane).
 */

export type Rgb = readonly [number, number, number];

/** One upper window row, measured from the street surface. */
export interface WindowRow {
  readonly bottom: number;
  readonly height: number;
}

/** Visible side-wall articulation (only the right neighbour's +x side shows). */
export interface NeighbourSide {
  /** Window centres along z, on the +x side wall. */
  readonly windows: readonly number[];
  /** Service door centre along z. */
  readonly doorZ: number;
}

export interface NeighbourSpec {
  readonly id: 'left' | 'right';
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly eave: number;
  readonly ridge: number;
  readonly storeys: 2 | 3;
  /** Top of the shopfront header, where the upper wall starts. */
  readonly groundTop: number;
  readonly windowRows: readonly WindowRow[];
  readonly bays: number;
  readonly bayPitch: number;
  readonly windowWidth: number;
  readonly shopDoorX: number;
  /** Glazing setback behind the front line. */
  readonly shopRecess: number;
  readonly signWidth: number;
  readonly awning: { readonly halfWidth: number; readonly projection: number };
  readonly side: NeighbourSide | null;
  readonly plaster: Rgb;
  readonly stone: Rgb;
  readonly trim: Rgb;
}

/** The two neighbour variants: a taller ochre terrace and a lower sage corner. */
export const NEIGHBOUR_VARIANTS: Record<'left' | 'right', NeighbourSpec> = {
  left: {
    id: 'left',
    x0: -12.5,
    x1: -3.9,
    z0: -5.2,
    z1: -0.3,
    eave: 7.8,
    ridge: 9.6,
    storeys: 3,
    groundTop: 3.46,
    windowRows: [
      { bottom: 4.0, height: 1.03 },
      { bottom: 5.5, height: 1.03 },
    ],
    bays: 3,
    bayPitch: 1.95,
    windowWidth: 0.98,
    shopDoorX: -5.4,
    shopRecess: 0.55,
    signWidth: 5.2,
    awning: { halfWidth: 2.6, projection: 0.9 },
    side: null,
    plaster: [0.86, 0.7, 0.52],
    stone: [0.8, 0.77, 0.72],
    trim: [0.3, 0.4, 0.34],
  },
  right: {
    id: 'right',
    x0: 7.0,
    x1: 13.5,
    z0: -6.0,
    z1: -0.8,
    eave: 4.9,
    ridge: 6.2,
    storeys: 2,
    groundTop: 3.1,
    windowRows: [{ bottom: 3.62, height: 0.78 }],
    bays: 3,
    bayPitch: 1.7,
    windowWidth: 0.92,
    shopDoorX: 12.0,
    shopRecess: 0.42,
    signWidth: 4.2,
    awning: { halfWidth: 1.9, projection: 0.8 },
    side: { windows: [-2.2, -4.4], doorZ: -5.3 },
    plaster: [0.7, 0.79, 0.73],
    stone: [0.8, 0.77, 0.72],
    trim: [0.3, 0.44, 0.42],
  },
};

/** The café's frontage module width; future bays are the same module repeated. */
export const CAFE_BAY_WIDTH = 1.75;
/** The café eave the growth plan holds constant along the terrace. */
export const CAFE_EAVE = 6.4;

/**
 * Deterministic horizontal growth for the café frontage: bay centres run
 * left-to-right from the café's west corner, one fixed module wide, at one
 * eave height. No geometry, no randomness, no engine types.
 */
export function cafeGrowthPlan(bays: number): readonly { x: number; width: number; eave: number }[] {
  const count = Number.isFinite(bays) ? Math.max(0, Math.floor(bays)) : 0;
  const plan: { x: number; width: number; eave: number }[] = [];
  for (let index = 0; index < count; index++) {
    plan.push({
      x: -3.5 + CAFE_BAY_WIDTH * (index + 0.5),
      width: CAFE_BAY_WIDTH,
      eave: CAFE_EAVE,
    });
  }
  return plan;
}
