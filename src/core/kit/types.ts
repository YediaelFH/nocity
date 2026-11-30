import type { Archetype, RoofStyle } from '../descriptor';

/** Surface roles. The renderer maps each one to a material. */
export type MaterialId =
  // Module materials
  | 'wall'
  | 'trim'
  | 'roof'
  | 'window'
  | 'glass'
  | 'door'
  | 'shutter'
  | 'metal'
  | 'wood'
  | 'fabric'
  | 'plant'
  | 'soil'
  | 'stone'
  | 'neon'
  | 'lamp'
  // Reserved materials: only the Assembler emits these.
  | 'scaffold'
  | 'reopen'
  | 'sign'
  | 'beacon';

/** Every Material_Id, in a fixed order. */
export const MATERIAL_IDS: readonly MaterialId[] = [
  'wall',
  'trim',
  'roof',
  'window',
  'glass',
  'door',
  'shutter',
  'metal',
  'wood',
  'fabric',
  'plant',
  'soil',
  'stone',
  'neon',
  'lamp',
  'scaffold',
  'reopen',
  'sign',
  'beacon',
];

/**
 * Axis-aligned box in Kit_Space. (x, y, z) is the center and (w, h, d) is the
 * full size along x, y, and z. Kit_Space: origin at the lot tile center on the
 * ground, +x east, +y up, +z south. The south facade (+z) is the front.
 */
export interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  material: MaterialId;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SlotKind = 'facade' | 'balcony' | 'ledge' | 'roof' | 'ground';
export type Facing = 'north' | 'south' | 'east' | 'west' | 'up';

export const SLOT_KINDS: readonly SlotKind[] = ['facade', 'balcony', 'ledge', 'roof', 'ground'];

/** A place for one decoration. Decorations must stay inside [min, max]. */
export interface Slot {
  kind: SlotKind;
  facing: Facing;
  min: Vec3;
  max: Vec3;
}

/** Where the sign goes: a rectangle on the south facade of the ground floor. (x, y, z) is its center. */
export interface SignAnchor {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/** Boxes and decoration slots for one floor or the roof. */
export interface Part {
  boxes: Box[];
  slots: Slot[];
}

export interface GroundPart extends Part {
  sign: SignAnchor;
}

export interface RoofPart extends Part {
  /** Bottom center of the beacon lantern: the highest point of the roof. */
  beacon: Vec3;
}

/** The building's main block, in world units. */
export interface Frame {
  width: number; // footprintWidth * TILE_SIZE, along x
  depth: number; // footprintDepth * TILE_SIZE, along z
  floorHeight: number;
  paletteIndex: number;
  accentIndex: number;
  roofStyle: RoofStyle;
}

/** A seeded random source. Each call returns a float in [0, 1). */
export type Rng = () => number;

export interface FloorContext {
  frame: Frame;
  floorIndex: number;
  rng: Rng;
}

export interface RoofContext {
  frame: Frame;
  /** Height of the top of the highest floor. */
  roofBase: number;
  rng: Rng;
}

export interface ArchetypeModule {
  id: Archetype;
  /** Floor 0. */
  groundFloor(ctx: FloorContext): GroundPart;
  /** Floors 1 and up. Receives no floor count, so it cannot change when a floor is added. */
  upperFloor(ctx: FloorContext): Part;
  roof(ctx: RoofContext): RoofPart;
}

export interface DecorationModule {
  id: string;
  fits: readonly SlotKind[];
  /** Relative chance against other fitting modules. Greater than zero. */
  weight: number;
  /** Omitted: the module fits every archetype. */
  archetypes?: readonly Archetype[];
  place(rng: Rng, slot: Slot): Box[];
}

export type DetailLevel = 'high' | 'low';

export interface Blueprint {
  threadId: string;
  /** The archetype module actually used, after the fallback. */
  archetype: Archetype;
  /** floors[i] holds the boxes of floor i, for i = 0 .. floors - 1. */
  floors: Box[][];
  roof: Box[];
  overlay: Box[];
}
