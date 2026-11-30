/**
 * Public surface of the building kit. `arbitraries.ts` is test-only and is not
 * re-exported.
 */
export { buildBlueprint, allBoxes } from './blueprint';
export { registry, buildRegistry, archetypeFor, decorationsFor, FALLBACK_ARCHETYPE } from './registry';
export type { Registry } from './registry';
export { box, boxFromMin, slab, within, clampToSlot, slotPlacer } from './boxes';
export type { SlotPlacer } from './boxes';
export {
  TILE_SIZE,
  FLOOR_BOX_BUDGET,
  ROOF_BOX_BUDGET,
  OVERLAY_BOX_BUDGET,
  ROOF_MAX_HEIGHT,
  SLOT_FILL_RATE,
  LOW_DETAIL_KEEP,
  RESERVED_MATERIALS,
  BEACON_BEAM_HEIGHT,
} from './constants';
export { MATERIAL_IDS, SLOT_KINDS } from './types';
export type {
  ArchetypeModule,
  Blueprint,
  Box,
  DecorationModule,
  DetailLevel,
  Facing,
  FloorContext,
  Frame,
  GroundPart,
  MaterialId,
  Part,
  Rng,
  RoofContext,
  RoofPart,
  SignAnchor,
  Slot,
  SlotKind,
  Vec3,
} from './types';
