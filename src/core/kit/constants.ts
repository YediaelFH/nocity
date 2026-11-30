import type { MaterialId } from './types';

/** World units per lot tile edge. */
export const TILE_SIZE = 4;

/** Box budgets at high detail, decorations included. */
export const FLOOR_BOX_BUDGET = 48;
export const ROOF_BOX_BUDGET = 48;
export const OVERLAY_BOX_BUDGET = 32;

/** Roof boxes stay between the roof base and this height above it. */
export const ROOF_MAX_HEIGHT = 3;

/** Chance that a slot gets a decoration. */
export const SLOT_FILL_RATE = 0.8;

/** At low detail, a decoration is kept only when its priority draw is below this. */
export const LOW_DETAIL_KEEP = 0.5;

/** Materials only the Assembler may emit. */
export const RESERVED_MATERIALS: readonly MaterialId[] = ['scaffold', 'reopen', 'sign', 'beacon'];

/** Height of the beacon's vertical beam above the lantern. */
export const BEACON_BEAM_HEIGHT = 12;

/** Tolerance for floating-point bound checks. */
export const EPSILON = 1e-9;
