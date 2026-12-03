/**
 * Minimal assembly boundary for city-renderer Task 5.1 (decision B, #53).
 *
 * The boundary keeps only what architecture needs: thread identity, family,
 * the resolved site anchors, a deterministic seed and an explicit architectural
 * intent. Labels, selection, note text, history, reopen events and explicit
 * explanation state stay outside the assembler.
 *
 * Coordinates are site space: area-local x and z (the same space as
 * `SitePlacement`) with absolute y measured from the ground. The renderer adds
 * the area offset; the pure assembler never sees the scene.
 *
 * Pure data and math: no PlayCanvas, no DOM, no IndexedDB, no clock and no
 * unseeded randomness.
 */
import type { Box } from '../../core/kit';
import type { SiteFacing, SitePlacement } from '../reservedSites';

export type AssemblyFamily = 'cafe' | 'apartment';
export type AssemblyIntent = 'initial' | 'developed';

export interface AssemblyInput {
  /** Stable thread identity; carried through, never used as geometry. */
  threadId: string;
  family: AssemblyFamily;
  site: SitePlacement;
  /** Deterministic seed from the thread id, used only for small detail. */
  seed: number;
  /** The only architectural input that differs in the growth proof. */
  intent: AssemblyIntent;
}

export interface AssemblyPoint {
  x: number;
  y: number;
  z: number;
}

export interface AssemblyBounds {
  min: AssemblyPoint;
  max: AssemblyPoint;
}

export interface AssemblySignAnchor extends AssemblyPoint {
  w: number;
  h: number;
}

/** Stable anchors shared by every intent of the same building. */
export interface AssemblyAnchors {
  /** Door centre on the site entry line. */
  entry: AssemblyPoint;
  /** Sidewalk point the main entrance faces. */
  approach: AssemblyPoint;
  /** Title sign centre and size on the frontage plane. */
  sign: AssemblySignAnchor;
}

export type AssemblyPartId = 'foundation' | 'core' | 'wing' | 'roof' | 'frontage' | 'entrance' | 'sign' | 'interior' | 'detail';

/** A named slice of the structural output, so invariance can be checked by role. */
export interface AssemblyPart {
  id: AssemblyPartId;
  boxes: Box[];
}

export interface AssemblyOutput {
  schema: 'city-renderer/assembly@1';
  threadId: string;
  family: AssemblyFamily;
  intent: AssemblyIntent;
  siteKey: string;
  facing: SiteFacing;
  /** Every part flattened, in a deterministic order. */
  boxes: Box[];
  parts: AssemblyPart[];
  /** Conservative site-space bounds of `boxes`. */
  bounds: AssemblyBounds;
  anchors: AssemblyAnchors;
}

/** Axis-aligned bounds of a box list. An empty list yields inverted infinities. */
export function boundsOfBoxes(boxes: readonly Box[]): AssemblyBounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const b of boxes) {
    min.x = Math.min(min.x, b.x - b.w / 2);
    min.y = Math.min(min.y, b.y - b.h / 2);
    min.z = Math.min(min.z, b.z - b.d / 2);
    max.x = Math.max(max.x, b.x + b.w / 2);
    max.y = Math.max(max.y, b.y + b.h / 2);
    max.z = Math.max(max.z, b.z + b.d / 2);
  }
  return { min, max };
}

/** The boxes of one named part, empty when the part is absent. */
export function partBoxes(output: AssemblyOutput, id: AssemblyPartId): Box[] {
  return output.parts.find((candidate) => candidate.id === id)?.boxes ?? [];
}
