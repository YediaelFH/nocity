import { fnv1a32 } from './hash';
import { mulberry32 } from './prng';

export type RoofStyle = 'flat' | 'pitched' | 'stepped' | 'antenna';

/** Roof styles in draw order. The index drawn from the PRNG picks one. */
export const ROOF_STYLES: readonly [RoofStyle, RoofStyle, RoofStyle, RoofStyle] = [
  'flat',
  'pitched',
  'stepped',
  'antenna',
];

// The exact palette and accent table sizes are a renderer concern. They can be
// tuned without affecting determinism, because the draw order stays fixed.
/** Number of base structure colors the renderer provides. */
export const PALETTE_COUNT = 6;
/** Number of neon accent colors the renderer provides. */
export const ACCENT_COUNT = 5;

/** The stable thread properties a building is built from. */
export interface ThreadShapeInput {
  thread: string;
  floors: number;
  reopenedFloors: number[];
  beacon: boolean;
  title: string;
  district: string;
}

/** A plain data record describing one building's shape and labels for the renderer. */
export interface Descriptor {
  threadId: string;

  // Shape fields: seeded only from the thread id hash. Stable across body edits.
  footprintWidth: number; // sub-tile units, 0.60..0.92
  footprintDepth: number; // sub-tile units, 0.60..0.92
  floorHeight: number; // world units per floor, 0.9..1.3
  paletteIndex: number; // 0..PALETTE_COUNT-1, base structure color
  accentIndex: number; // 0..ACCENT_COUNT-1, neon accent
  roofStyle: RoofStyle;

  // Content fields: from thread state. Change as entries are added.
  floors: number; // 1..12
  isScaffold: boolean; // floors === 1
  reopenedFloors: number[]; // violet marked floors
  beacon: boolean; // rooftop beacon lit

  // Label fields.
  title: string; // neon sign label (short title only)
  district: string;
}

/**
 * Builds the Descriptor of one building.
 *
 * Shape fields come only from a mulberry32 PRNG seeded with the FNV-1a hash of
 * the thread id, drawn in a fixed order. Editing body text therefore never
 * changes a building's shape. Content and label fields are copied from the
 * input, which is not mutated.
 */
export function generateDescriptor(input: ThreadShapeInput): Descriptor {
  const rng = mulberry32(fnv1a32(input.thread));

  // Draw order is part of the determinism contract. Do not reorder.
  const footprintWidth = 0.6 + rng() * 0.32;
  const footprintDepth = 0.6 + rng() * 0.32;
  const floorHeight = 0.9 + rng() * 0.4;
  const paletteIndex = Math.floor(rng() * PALETTE_COUNT);
  const accentIndex = Math.floor(rng() * ACCENT_COUNT);
  // rng() is in [0, 1), so the index is always in range; the fallback only satisfies the type checker.
  const roofStyle = ROOF_STYLES[Math.floor(rng() * ROOF_STYLES.length)] ?? ROOF_STYLES[0];

  return {
    threadId: input.thread,
    footprintWidth,
    footprintDepth,
    floorHeight,
    paletteIndex,
    accentIndex,
    roofStyle,
    floors: input.floors,
    isScaffold: input.floors === 1,
    reopenedFloors: [...input.reopenedFloors],
    beacon: input.beacon,
    title: input.title,
    district: input.district,
  };
}
