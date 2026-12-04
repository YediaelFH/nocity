/**
 * Facade kit: pure local-space builders for the ambient architecture.
 *
 * Local space matches the kit: x east, z south, front at +z, ground at y 0,
 * parts centred on x = 0. Every builder returns axis-aligned `Box`es and uses
 * only the existing `MaterialId` vocabulary. `buildMass` composes a whole
 * building in local space, then rotates it about +y and translates it to the
 * seed's world footprint centre.
 *
 * The contract module (`src/render/place/contract.ts`) is owned by the
 * composition lead. It currently declares the composition shapes but not the
 * mass seed, so the two seed types below are the exact contract shapes and are
 * exported from here until the contract adds them; consumers should keep
 * importing them from `facadeKit.ts` / `architecture/index.ts` either way.
 */

import { box } from '../../../core/kit';
import type { Box, MaterialId } from '../../../core/kit';
import { fnv1a32 } from '../../../core/hash';
import { mulberry32 } from '../../../core/prng';

// ---------------------------------------------------------------------------
// Seed contract (local copy while ../contract is absent)
// ---------------------------------------------------------------------------

export type PlaceFacadeFeature =
  | 'awning'
  | 'balcony'
  | 'bay'
  | 'sign'
  | 'storefront'
  | 'arcade'
  | 'dormer'
  | 'roof-terrace'
  | 'string-lights'
  | 'vine'
  | 'shutters'
  | 'flower-box';

export type PlaceMassStyle =
  | 'shophouse'
  | 'townhouse'
  | 'arcade'
  | 'inn'
  | 'workshop'
  | 'warehouse'
  | 'garden-house'
  | 'market-hall'
  | 'corner-tower'
  | 'landmark';

export type PlaceRoofStyle = 'gable' | 'hip' | 'mansard' | 'flat' | 'terrace' | 'sawtooth';

export interface PlaceMassSeed {
  id: string;
  /** World footprint centre. */
  x: number;
  z: number;
  width: number;
  depth: number;
  /** Eave height; roofs and crowns go above it. */
  height: number;
  /** Front direction: 0 north, 1 east, 2 south, 3 west. */
  facing: 0 | 1 | 2 | 3;
  style: PlaceMassStyle;
  roof: PlaceRoofStyle;
  palette: number;
  accent: number;
  features: readonly PlaceFacadeFeature[];
  /** Upper-mass setback from the front, 0..1.2. */
  setback: number;
}

export interface MassResult {
  boxes: Box[];
  palette: number;
  accent: number;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const roundCount = (value: number, min: number, max: number): number => clamp(Math.round(value), min, max);

function add(out: Box[], x: number, y: number, z: number, w: number, h: number, d: number, material: MaterialId): void {
  out.push(box(x, y, z, Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d), material));
}

/** Translate a batch of boxes. Useful for placing a local builder at an x offset. */
export function offsetBoxes(boxes: readonly Box[], dx: number, dy = 0, dz = 0): Box[] {
  return boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy, z: b.z + dz }));
}

interface PartOptions {
  /** Local z of the wall plane. The front is +z. */
  z?: number;
  /** Base y of the part. */
  y?: number;
}

interface OpenableOptions extends PartOptions {
  /** Warm, inhabited glazing instead of dark glass. */
  lit?: boolean;
}

// ---------------------------------------------------------------------------
// Vocabulary builders
// ---------------------------------------------------------------------------

/** Recessed shop/workshop frontage with a stone threshold, mullions, sign band and warm lamps. */
export function storefront(width: number, height: number, options: OpenableOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const lit = options.lit ?? true;
  const out: Box[] = [];
  const w = Math.max(0.4, width);
  const h = Math.max(0.8, height);

  add(out, 0, y + 0.08, z + 0.06, w + 0.24, 0.16, 0.2, 'stone');
  add(out, 0, y + 0.18, z + 0.03, w + 0.14, 0.06, 0.14, 'trim');
  add(out, 0, y + 0.04, z + 0.22, w * 0.9, 0.08, 0.16, 'stone');

  // Recessed glazing, 0.08 behind the wall plane.
  add(out, 0, y + h / 2 + 0.08, z - 0.08, w - 0.08, h - 0.34, 0.05, lit ? 'window' : 'glass');
  const panes = roundCount(w / 0.5, 2, 5);
  for (let i = 1; i < panes; i++) {
    const x = -w / 2 + (i * w) / panes;
    add(out, x, y + h / 2 + 0.08, z - 0.04, 0.05, h - 0.34, 0.08, 'wood');
  }
  add(out, 0, y + h * 0.64, z - 0.03, w - 0.1, 0.05, 0.07, 'wood');
  add(out, 0, y + h * 0.32, z - 0.03, w - 0.1, 0.04, 0.07, 'wood');

  // Jambs, lintel and sign band.
  for (const side of [-1, 1]) {
    add(out, side * (w / 2 + 0.06), y + h / 2 + 0.06, z + 0.01, 0.14, h - 0.06, 0.18, 'wood');
    add(out, side * (w / 2 - 0.04), y + h - 0.34, z + 0.03, 0.09, 0.16, 0.09, 'lamp');
  }
  add(out, 0, y + h - 0.02, z + 0.03, w + 0.3, 0.18, 0.22, 'trim');
  add(out, 0, y + h + 0.16, z + 0.04, w + 0.22, 0.1, 0.18, 'stone');
  add(out, 0, y + h + 0.34, z + 0.03, w * 0.82, 0.24, 0.1, 'sign');

  // A door inside the shopfront for wider fronts.
  if (w > 1.1) {
    add(out, w * 0.3, y + 0.98, z - 0.02, w * 0.2, 1.86, 0.06, 'door');
    add(out, w * 0.3, y + 1.96, z + 0.01, w * 0.24, 0.08, 0.12, 'trim');
  }
  return out;
}

/** A framed window bay: recessed glazing, sill and lintel projecting 0.09..0.18. */
export function windowBay(width: number, height: number, options: OpenableOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const lit = options.lit ?? true;
  const out: Box[] = [];
  const w = Math.max(0.25, width);
  const h = Math.max(0.4, height);

  add(out, 0, y + h / 2, z - 0.075, w, h, 0.05, lit ? 'window' : 'glass');
  // The frame sits proud of the wall; the glass sits behind it.
  add(out, 0, y - 0.02, z + 0.05, w + 0.2, 0.1, 0.2, 'stone');
  add(out, 0, y + h + 0.02, z + 0.035, w + 0.16, 0.1, 0.15, 'trim');
  for (const side of [-1, 1]) {
    add(out, side * (w / 2 + 0.035), y + h / 2, z + 0.01, 0.07, h + 0.08, 0.13, 'trim');
  }
  add(out, 0, y + h / 2, z - 0.025, 0.045, h, 0.07, 'wood');
  add(out, 0, y + h * 0.62, z - 0.01, w, 0.04, 0.06, 'wood');
  if (lit) add(out, 0, y + h * 0.78, z - 0.12, w * 0.55, 0.06, 0.04, 'lamp');

  // Two lit/dark panes so the facade does not read as one flat pane.
  const paneW = (w - 0.08) / 2;
  for (let i = 0; i < 2; i++) {
    const x = -w / 2 + 0.04 + paneW * (i + 0.5);
    add(out, x, y + h * 0.8, z - 0.08, paneW - 0.04, h * 0.28, 0.04, lit && i === 0 ? 'window' : 'glass');
  }
  return out;
}

/** Projecting balcony: slab, fascia, iron balusters and side rails. */
export function balcony(width: number, out: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.6, width);
  const depth = clamp(out, 0.35, 0.8);

  add(boxes, 0, y + 0.08, z + depth / 2, w, 0.12, depth, 'stone');
  add(boxes, 0, y + 0.15, z + depth / 2, w - 0.04, 0.05, depth - 0.06, 'trim');
  add(boxes, 0, y + 0.08, z + depth - 0.04, w + 0.04, 0.16, 0.08, 'trim');

  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 0.14 + (i * (w - 0.28)) / 2;
    add(boxes, x, y - 0.16, z + depth * 0.55, 0.08, 0.36, 0.08, 'metal');
  }

  add(boxes, 0, y + 1.02, z + depth - 0.06, w, 0.05, 0.05, 'metal');
  add(boxes, 0, y + 0.24, z + depth - 0.06, w, 0.04, 0.04, 'metal');
  const bars = roundCount(w / 0.13, 5, 14);
  for (let i = 0; i < bars; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / bars;
    add(boxes, x, y + 0.64, z + depth - 0.06, 0.028, 0.8, 0.028, 'metal');
  }
  for (const side of [-1, 1]) {
    add(boxes, side * (w / 2 - 0.03), y + 1.02, z + depth / 2, 0.04, 0.05, depth, 'metal');
    for (let i = 0; i < 3; i++) {
      add(boxes, side * (w / 2 - 0.03), y + 0.64, z + depth * (0.2 + i * 0.3), 0.03, 0.8, 0.03, 'metal');
    }
  }
  return boxes;
}

/** Sloped canvas awning with a valance and support arms. Projects 0.5..0.8. */
export function awning(width: number, out: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.5, width);
  const depth = clamp(out, 0.45, 0.9);
  const segments = 3;
  for (let i = 0; i < segments; i++) {
    const t = (i + 0.5) / segments;
    add(boxes, 0, y - i * 0.055, z + depth * t, w - i * 0.04, 0.07, depth / segments + 0.03, 'fabric');
  }
  add(boxes, 0, y - 0.2, z + depth - 0.02, w, 0.18, 0.04, 'fabric');
  add(boxes, 0, y + 0.03, z + 0.04, w, 0.09, 0.09, 'metal');
  for (const side of [-1, 1]) {
    add(boxes, side * (w / 2 - 0.07), y - 0.3, z + depth * 0.42, 0.05, 0.62, 0.05, 'metal');
    add(boxes, side * (w / 2 - 0.07), y - 0.32, z + depth * 0.72, 0.05, 0.05, depth * 0.6, 'metal');
  }
  return boxes;
}

/** Projecting glazed bay window with a small capping roof. */
export function bayWindow(width: number, height: number, out: number, options: OpenableOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const lit = options.lit ?? true;
  const boxes: Box[] = [];
  const w = Math.max(0.5, width);
  const h = Math.max(0.8, height);
  const depth = clamp(out, 0.18, 0.42);

  for (const side of [-1, 1]) {
    add(boxes, side * (w / 2 - 0.045), y + h / 2, z + depth / 2, 0.09, h, depth, 'trim');
    add(boxes, side * (w / 2 - 0.1), y + h / 2, z + depth - 0.02, 0.06, h - 0.2, 0.04, lit ? 'glass' : 'glass');
  }
  add(boxes, 0, y + h / 2, z + depth, w - 0.14, h - 0.16, 0.06, lit ? 'window' : 'glass');
  add(boxes, 0, y + h / 2, z + depth + 0.02, 0.04, h - 0.16, 0.05, 'wood');
  add(boxes, 0, y + h * 0.62, z + depth + 0.03, w - 0.16, 0.04, 0.05, 'wood');
  add(boxes, 0, y - 0.04, z + depth * 0.6, w + 0.22, 0.12, depth + 0.16, 'stone');
  add(boxes, 0, y + h + 0.06, z + depth * 0.75, w + 0.16, 0.1, depth + 0.12, 'trim');
  add(boxes, 0, y + h + 0.16, z + depth * 0.72, w, 0.1, depth + 0.08, 'roof');
  return boxes;
}

/** Layered cornice around a body. Front/side overhang is explicit; the rear stays flush. */
export function cornice(
  width: number,
  depth: number,
  y: number,
  options: { overhang?: number; rearOverhang?: number } = {},
): Box[] {
  const boxes: Box[] = [];
  const w = Math.max(0.4, width);
  const d = Math.max(0.4, depth);
  const ov = clamp(options.overhang ?? 0.16, 0.08, 0.25);
  const rear = clamp(options.rearOverhang ?? 0.02, 0, 0.06);

  add(boxes, 0, y + 0.06, d / 2 + ov / 2, w + ov * 2, 0.12, ov, 'trim');
  add(boxes, 0, y + 0.17, d / 2 + ov * 0.7, w + ov * 1.5, 0.09, ov * 0.6, 'stone');
  add(boxes, 0, y + 0.06, -d / 2 - rear / 2, w + rear * 2, 0.12, rear, 'trim');
  for (const side of [-1, 1]) {
    const sideCz = (ov - rear) / 2;
    add(boxes, side * (w / 2 + ov / 2), y + 0.06, sideCz, ov, 0.12, d + ov + rear, 'trim');
    add(boxes, side * (w / 2 + ov * 0.55), y + 0.17, sideCz, ov * 0.6, 0.09, d - 0.08, 'stone');
  }
  const dentils = roundCount(w / 0.2, 6, 18);
  for (let i = 0; i < dentils; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / dentils;
    add(boxes, x, y - 0.03, d / 2 + ov * 0.55, 0.07, 0.09, 0.1, 'trim');
  }
  return boxes;
}

/** Floor string course: a thin projecting band with small dentils. */
export function stringCourse(width: number, y: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.4, width);
  add(boxes, 0, y, z + 0.05, w, 0.09, 0.13, 'trim');
  add(boxes, 0, y - 0.04, z + 0.03, w, 0.04, 0.15, 'stone');
  const n = roundCount(w / 0.22, 4, 14);
  for (let i = 0; i < n; i++) {
    add(boxes, -w / 2 + ((i + 0.5) * w) / n, y - 0.09, z + 0.06, 0.06, 0.07, 0.08, 'trim');
  }
  return boxes;
}

/** Vertical pilaster with a base and capital. */
export function pilaster(height: number, x: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const h = Math.max(0.5, height);
  const boxes: Box[] = [];
  add(boxes, x, y + h / 2, z + 0.06, 0.16, h, 0.15, 'trim');
  add(boxes, x, y + 0.1, z + 0.08, 0.26, 0.2, 0.21, 'stone');
  add(boxes, x, y + h - 0.09, z + 0.08, 0.23, 0.18, 0.22, 'trim');
  add(boxes, x, y + h * 0.5, z + 0.15, 0.05, h * 0.6, 0.04, 'stone');
  return boxes;
}

/** Flanking timber shutters with slats and hinges. */
export function shutter(width: number, height: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.2, width);
  const h = Math.max(0.4, height);
  const panelW = w * 0.46;
  for (const side of [-1, 1]) {
    const x = side * (w / 2 + panelW / 2 + 0.02);
    add(boxes, x, y + h / 2, z + 0.055, panelW, h, 0.07, 'shutter');
    for (let i = 0; i < 5; i++) {
      add(boxes, x, y + h * (0.16 + i * 0.17), z + 0.1, panelW - 0.05, 0.035, 0.035, 'trim');
    }
    add(boxes, x, y + h * 0.84, z + 0.095, 0.04, 0.08, 0.05, 'metal');
    add(boxes, x, y + h * 0.18, z + 0.095, 0.04, 0.08, 0.05, 'metal');
  }
  return boxes;
}

/** Sill flower box with soil and plant clusters. */
export function flowerBox(width: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.3, width);
  add(boxes, 0, y + 0.1, z + 0.12, w, 0.2, 0.22, 'wood');
  add(boxes, 0, y + 0.21, z + 0.12, w - 0.05, 0.04, 0.18, 'soil');
  const n = roundCount(w / 0.13, 3, 8);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    add(boxes, x, y + 0.33, z + 0.12, 0.18, 0.22 + (i % 3) * 0.04, 0.18, 'plant');
    if (i % 2 === 0) add(boxes, x, y + 0.44, z + 0.14, 0.1, 0.1, 0.1, 'plant');
  }
  return boxes;
}

/** Projecting bracket sign with a lit underside. Projects 0.55..0.7. */
export function hangingSign(width: number, height: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.35, width);
  const h = Math.max(0.3, height);
  const out = 0.62;
  add(boxes, 0, y + h + 0.3, z + 0.04, 0.1, 0.24, 0.1, 'metal');
  add(boxes, 0, y + h + 0.24, z + out / 2, 0.06, 0.06, out, 'metal');
  add(boxes, 0, y + h * 0.62, z + out * 0.44, 0.05, h * 0.8, 0.05, 'metal');
  add(boxes, 0, y + h / 2, z + out, w, h, 0.08, 'sign');
  add(boxes, 0, y + h - 0.03, z + out, w + 0.06, 0.06, 0.12, 'trim');
  add(boxes, 0, y + 0.03, z + out, w + 0.06, 0.06, 0.12, 'trim');
  add(boxes, 0, y + 0.1, z + out + 0.05, w * 0.8, 0.05, 0.03, 'neon');
  return boxes;
}

/** Roof dormer with glazing and a stepped gable cap. */
export function dormer(width: number, height: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.3, width);
  const h = Math.max(0.4, height);
  add(boxes, 0, y + h / 2, z, w, h, 0.6, 'wall');
  add(boxes, 0, y + h * 0.58, z + 0.32, w - 0.14, h * 0.5, 0.05, 'window');
  add(boxes, 0, y + h * 0.3, z + 0.34, w - 0.08, 0.05, 0.08, 'trim');
  add(boxes, 0, y + h * 0.9, z + 0.34, w - 0.08, 0.05, 0.08, 'trim');
  for (let i = 0; i < 3; i++) {
    add(boxes, 0, y + h + 0.06 + i * 0.09, z + 0.02, w * (1 - i * 0.22), 0.09, 0.56 - i * 0.12, 'roof');
  }
  add(boxes, 0, y + h + 0.34, z, 0.1, 0.08, 0.1, 'trim');
  return boxes;
}

/** Brick chimney with a cap and two pots. */
export function chimney(width: number, height: number, options: { x?: number; z?: number; y?: number } = {}): Box[] {
  const boxes: Box[] = [];
  const w = Math.max(0.2, width);
  const h = Math.max(0.4, height);
  const x = options.x ?? 0;
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  add(boxes, x, y + h / 2, z, w, h, w, 'roof');
  add(boxes, x, y + h + 0.05, z, w + 0.08, 0.1, w + 0.08, 'stone');
  add(boxes, x, y + h + 0.14, z, w - 0.02, 0.08, w - 0.02, 'trim');
  for (const side of [-1, 1]) {
    add(boxes, x + side * w * 0.22, y + h + 0.24, z, 0.09, 0.18, 0.09, 'metal');
  }
  add(boxes, x, y + h * 0.45, z + w / 2, w + 0.02, 0.07, 0.04, 'stone');
  return boxes;
}

/** Flat roof terrace: deck, parapet, railing, planters and optional pergola. */
export function roofTerrace(width: number, depth: number, options: PartOptions & { pergola?: boolean } = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.6, width);
  const d = Math.max(0.6, depth);
  add(boxes, 0, y + 0.04, z, w, 0.08, d, 'stone');
  // Parapet ring.
  add(boxes, 0, y + 0.22, z + d / 2 - 0.04, w, 0.36, 0.08, 'trim');
  add(boxes, 0, y + 0.22, z - d / 2 + 0.04, w, 0.36, 0.08, 'trim');
  for (const side of [-1, 1]) {
    add(boxes, side * (w / 2 - 0.04), y + 0.22, z, 0.08, 0.36, d, 'trim');
  }
  const n = roundCount(w / 0.28, 4, 12);
  for (let i = 0; i < n; i++) {
    add(boxes, -w / 2 + ((i + 0.5) * w) / n, y + 0.42, z + d / 2 - 0.04, 0.12, 0.07, 0.12, 'stone');
  }
  // Low railing across the front.
  add(boxes, 0, y + 0.78, z + d / 2 - 0.06, w - 0.2, 0.04, 0.04, 'metal');
  const bars = roundCount(w / 0.24, 4, 10);
  for (let i = 0; i < bars; i++) {
    add(boxes, -w / 2 + 0.1 + ((i + 0.5) * (w - 0.2)) / bars, y + 0.6, z + d / 2 - 0.06, 0.025, 0.34, 0.025, 'metal');
  }
  // Planters.
  for (const side of [-1, 1]) {
    add(boxes, side * w * 0.28, y + 0.3, z + d * 0.18, 0.44, 0.28, 0.34, 'wood');
    add(boxes, side * w * 0.28, y + 0.47, z + d * 0.18, 0.36, 0.18, 0.26, 'plant');
  }
  if (options.pergola) {
    for (const side of [-1, 1]) {
      for (const zs of [-1, 1]) {
        add(boxes, side * w * 0.32, y + 0.75, z + zs * d * 0.24, 0.08, 1.0, 0.08, 'wood');
      }
    }
    for (const zs of [-1, 1]) {
      add(boxes, 0, y + 1.24, z + zs * d * 0.24, w * 0.72, 0.08, 0.09, 'wood');
    }
    for (let i = 0; i < 6; i++) {
      add(boxes, -w * 0.3 + i * (w * 0.12), y + 1.31, z, 0.05, 0.05, d * 0.52, 'wood');
    }
  }
  return boxes;
}

/** Square-ish water tank with bands, legs, a stepped cap and a ladder. */
export function waterTank(radius: number, height: number, options: { x?: number; z?: number; y?: number } = {}): Box[] {
  const boxes: Box[] = [];
  const r = Math.max(0.2, radius);
  const h = Math.max(0.4, height);
  const x = options.x ?? 0;
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      add(boxes, x + sx * r * 0.55, y + 0.22, z + sz * r * 0.55, 0.08, 0.44, 0.08, 'metal');
    }
  }
  add(boxes, x, y + 0.44 + h / 2, z, r * 1.5, h, r * 1.5, 'metal');
  add(boxes, x, y + 0.44 + h * 0.28, z, r * 1.54, 0.06, r * 1.54, 'trim');
  add(boxes, x, y + 0.44 + h * 0.72, z, r * 1.54, 0.06, r * 1.54, 'trim');
  for (let i = 0; i < 3; i++) {
    add(boxes, x, y + 0.52 + h + i * 0.1, z, r * (1.3 - i * 0.25), 0.1, r * (1.3 - i * 0.25), 'metal');
  }
  for (let i = 0; i < 5; i++) {
    add(boxes, x + r * 0.82, y + 0.5 + i * 0.16, z, 0.03, 0.04, 0.3, 'metal');
    add(boxes, x + r * 0.88, y + 0.5 + i * 0.16, z - 0.14, 0.03, 0.04, 0.03, 'metal');
    add(boxes, x + r * 0.88, y + 0.5 + i * 0.16, z + 0.14, 0.03, 0.04, 0.03, 'metal');
  }
  return boxes;
}

/** Covered colonnade in front of a shopfront, with arches and a walkway roof. */
export function arcade(width: number, height: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.8, width);
  const h = Math.max(1.8, height);
  const out = clamp(0.72, 0.5, 0.9);
  const bays = roundCount(w / 0.62, 2, 6);
  const columns = bays + 1;
  for (let i = 0; i < columns; i++) {
    const x = -w / 2 + (i * w) / bays;
    add(boxes, x, y + 0.1, z + out - 0.12, 0.2, 0.2, 0.22, 'stone');
    add(boxes, x, y + h / 2 + 0.05, z + out - 0.12, 0.13, h - 0.2, 0.14, 'trim');
    add(boxes, x, y + h - 0.14, z + out - 0.12, 0.22, 0.14, 0.24, 'stone');
  }
  // Arches between columns: two shoulders and a keystone.
  for (let i = 0; i < bays; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / bays;
    add(boxes, x, y + h - 0.34, z + out - 0.12, (w / bays) * 0.32, 0.22, 0.16, 'trim');
    add(boxes, x, y + h - 0.52, z + out - 0.12, (w / bays) * 0.14, 0.16, 0.16, 'stone');
  }
  add(boxes, 0, y + h + 0.02, z + (out - 0.12) / 2, w + 0.12, 0.12, out - 0.08, 'trim');
  add(boxes, 0, y + h + 0.14, z + (out - 0.02) / 2, w + 0.18, 0.1, out + 0.02, 'roof');
  for (let i = 0; i < bays; i++) {
    add(
      boxes,
      -w / 2 + ((i + 0.5) * w) / bays,
      y + h + 0.24,
      z + out * 0.52,
      (w / bays) * 0.7,
      0.06,
      out * 0.8,
      'roof',
    );
  }
  // Ceiling joists, column rings and hanging lanterns make the walk read as a room.
  for (let i = 0; i < columns; i++) {
    const x = -w / 2 + (i * w) / bays;
    add(boxes, x, y + h * 0.72, z + out - 0.12, 0.18, 0.06, 0.18, 'stone');
    add(boxes, x, y + h * 0.32, z + out - 0.12, 0.18, 0.05, 0.18, 'trim');
  }
  for (let i = 0; i < bays; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / bays;
    for (let k = 0; k < 3; k++) {
      add(boxes, x, y + h - 0.02, z + 0.16 + (k * out) / 3, (w / bays) * 0.8, 0.05, 0.06, 'wood');
    }
    add(boxes, x, y + h - 0.18, z + out * 0.5, 0.09, 0.14, 0.09, 'lamp');
  }
  return boxes;
}

/** Climbing vine: a deterministic grid of plant clusters and tendrils. */
export function vine(width: number, height: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.3, width);
  const h = Math.max(0.5, height);
  const cols = roundCount(w / 0.24, 3, 9);
  const rows = roundCount(h / 0.34, 3, 10);
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      if ((i * 3 + j * 5) % 4 === 0) continue;
      const x = -w / 2 + ((i + 0.5) * w) / cols;
      const py = y + ((j + 0.5) * h) / rows;
      const s = 0.1 + ((i * 7 + j * 11) % 5) * 0.018;
      add(boxes, x, py, z + 0.06 + ((i + j) % 2) * 0.02, s * 1.7, s * 1.3, 0.1, 'plant');
    }
  }
  for (let i = 0; i < cols; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / cols;
    add(boxes, x, y + h * 0.5, z + 0.05, 0.025, h * 0.8, 0.04, 'soil');
  }
  return boxes;
}

/** A sagging string of warm bulbs between two posts. */
export function stringLights(width: number, options: PartOptions = {}): Box[] {
  const z = options.z ?? 0;
  const y = options.y ?? 0;
  const boxes: Box[] = [];
  const w = Math.max(0.6, width);
  const segments = 8;
  const sag = 0.22;
  for (const side of [-1, 1]) {
    add(boxes, side * (w / 2 - 0.03), y + 0.55, z, 0.06, 1.1, 0.06, 'metal');
  }
  for (let i = 0; i < segments; i++) {
    const t = (i + 0.5) / segments;
    const x = -w / 2 + t * w;
    const py = y + 1.1 - Math.sin(Math.PI * t) * sag;
    add(boxes, x, py, z, w / segments + 0.02, 0.02, 0.02, 'metal');
    add(boxes, x, py - 0.1, z, 0.08, 0.12, 0.08, 'lamp');
  }
  return boxes;
}

// ---------------------------------------------------------------------------
// Massing
// ---------------------------------------------------------------------------

interface FloorPlan {
  groundH: number;
  upperH: number;
  uppers: number;
  clerestoryH: number;
}

/** Floor rhythm: ground 2.8..3.6, uppers 2.4..2.9, leftover becomes a clerestory band. */
export function floorPlan(height: number): FloorPlan {
  if (height < 5.2) {
    const groundH = clamp(height, 2.8, 3.6);
    return { groundH, upperH: 0, uppers: 0, clerestoryH: Math.max(0, height - groundH) };
  }
  let uppers = clamp(Math.floor((height - 2.8) / 2.4), 1, 4);
  let upperH = clamp((height - 2.8) / uppers, 2.4, 2.9);
  let groundH = height - upperH * uppers;
  while (groundH < 2.8 && uppers > 1) {
    uppers -= 1;
    upperH = clamp((height - 2.8) / uppers, 2.4, 2.9);
    groundH = height - upperH * uppers;
  }
  let clerestoryH = 0;
  if (groundH > 3.6) {
    clerestoryH = groundH - 3.6;
    groundH = 3.6;
  }
  return { groundH, upperH, uppers, clerestoryH };
}

function has(seed: PlaceMassSeed, feature: PlaceFacadeFeature): boolean {
  return seed.features.includes(feature);
}

/** The roof mass above the cornice. Returns boxes in local space around z = cz. */
function addRoof(
  out: Box[],
  seed: PlaceMassSeed,
  width: number,
  depth: number,
  cz: number,
  baseY: number,
  topHasDormer: boolean,
): void {
  const roof = seed.roof;
  const w = Math.max(0.5, width);
  const d = Math.max(0.5, depth);
  if (roof === 'flat' || roof === 'terrace') {
    add(out, 0, baseY + 0.1, cz, w, 0.2, d, 'roof');
    add(out, 0, baseY + 0.21, cz, w - 0.1, 0.05, d - 0.1, 'stone');
    // Deck paving grid.
    const deckCols = roundCount(w / 0.34, 2, 6);
    const deckRows = roundCount(d / 0.42, 2, 4);
    for (let r = 0; r < deckRows; r++) {
      for (let c = 0; c < deckCols; c++) {
        add(
          out,
          -w / 2 + ((c + 0.5) * (w - 0.16)) / deckCols,
          baseY + 0.225,
          cz - d / 2 + 0.08 + ((r + 0.5) * (d - 0.16)) / deckRows,
          (w - 0.16) / deckCols - 0.04,
          0.03,
          (d - 0.16) / deckRows - 0.04,
          'stone',
        );
      }
    }
    // Parapet ring.
    add(out, 0, baseY + 0.36, cz + d / 2 - 0.05, w, 0.34, 0.1, 'trim');
    add(out, 0, baseY + 0.36, cz - d / 2 + 0.05, w, 0.34, 0.1, 'trim');
    for (const side of [-1, 1]) {
      add(out, side * (w / 2 - 0.05), baseY + 0.36, cz, 0.1, 0.34, d, 'trim');
    }
    const n = roundCount(w / 0.3, 4, 12);
    for (let i = 0; i < n; i++) {
      add(out, -w / 2 + ((i + 0.5) * w) / n, baseY + 0.54, cz + d / 2 - 0.05, 0.12, 0.06, 0.14, 'stone');
    }
    if (roof === 'terrace') {
      for (const side of [-1, 1]) {
        add(out, side * w * 0.26, baseY + 0.42, cz + d * 0.16, 0.4, 0.24, 0.3, 'wood');
        add(out, side * w * 0.26, baseY + 0.58, cz + d * 0.16, 0.32, 0.14, 0.22, 'plant');
      }
      add(out, 0, baseY + 0.3, cz - d * 0.18, w * 0.3, 0.22, d * 0.2, 'wall');
      add(out, 0, baseY + 0.44, cz - d * 0.18, w * 0.34, 0.08, d * 0.24, 'roof');
    }
    return;
  }
  if (roof === 'sawtooth') {
    const teeth = roundCount(w / 0.55, 2, 5);
    for (let i = 0; i < teeth; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / teeth;
      const tw = w / teeth;
      add(out, x, baseY + 0.18, cz, tw * 0.94, 0.36, d, 'roof');
      add(out, x, baseY + 0.4, cz + d * 0.12, tw * 0.82, 0.18, d * 0.72, 'roof');
      add(out, x, baseY + 0.48, cz + d * 0.4, tw * 0.6, 0.22, 0.06, 'glass');
      add(out, x, baseY + 0.61, cz, tw * 0.78, 0.1, d * 0.7, 'trim');
      // Rafter tails and a glazed strip per tooth.
      for (let k = 0; k < 4; k++) {
        add(out, x - tw * 0.34 + k * tw * 0.22, baseY + 0.28, cz + d * 0.34, 0.06, 0.18, 0.16, 'wood');
      }
      add(out, x, baseY + 0.52, cz - d * 0.18, tw * 0.5, 0.14, 0.06, 'glass');
    }
    add(out, 0, baseY + 0.2, cz - d / 2 + 0.06, w, 0.22, 0.12, 'trim');
    return;
  }
  if (roof === 'mansard') {
    add(out, 0, baseY + 0.3, cz, w, 0.6, d, 'roof');
    add(out, 0, baseY + 0.66, cz, w - 0.18, 0.14, d - 0.18, 'trim');
    add(out, 0, baseY + 0.82, cz, w - 0.34, 0.44, d - 0.34, 'roof');
    add(out, 0, baseY + 1.07, cz, w - 0.42, 0.1, d - 0.42, 'trim');
    const n = roundCount(w / 0.3, 5, 12);
    for (let i = 0; i < n; i++) {
      add(out, -w / 2 + ((i + 0.5) * w) / n, baseY + 0.66, cz + d / 2 - 0.02, 0.1, 0.08, 0.1, 'stone');
      add(out, -w / 2 + ((i + 0.5) * w) / n, baseY + 0.3, cz + d / 2 + 0.03, 0.12, 0.06, 0.06, 'trim');
      add(out, -w / 2 + ((i + 0.5) * w) / n, baseY + 0.3, cz - d / 2 - 0.03, 0.12, 0.06, 0.06, 'trim');
    }
    if (topHasDormer) {
      const dw = clamp(w * 0.22, 0.34, 0.55);
      out.push(...offsetBoxes(dormer(dw, 0.52, { z: cz + d * 0.24, y: baseY + 0.58 }), 0, 0, 0));
    }
    return;
  }
  // Gable or hip: a stepped pitched mass.
  const layers = roof === 'gable' ? 4 : 5;
  let cw = w;
  let cd = d;
  let y = baseY;
  for (let i = 0; i < layers; i++) {
    const h = 0.22 + (i === 0 ? 0.08 : 0);
    add(out, 0, y + h / 2, cz, cw, h, cd, 'roof');
    // Tile courses at the eaves of the lowest layer.
    if (i === 0) {
      const n = roundCount(cw / 0.28, 5, 14);
      for (let k = 0; k < n; k++) {
        add(out, -cw / 2 + ((k + 0.5) * cw) / n, y + h + 0.03, cz + cd / 2 - 0.05, 0.12, 0.06, 0.1, 'trim');
      }
    }
    // A tile course on both eaves of every layer.
    const tiles = roundCount(cw / 0.3, 3, 10);
    for (let k = 0; k < tiles; k++) {
      const tx = -cw / 2 + ((k + 0.5) * cw) / tiles;
      add(out, tx, y + h - 0.02, cz + cd / 2 - 0.04, (cw / tiles) * 0.72, 0.05, 0.08, 'trim');
      add(out, tx, y + h - 0.02, cz - cd / 2 + 0.04, (cw / tiles) * 0.72, 0.05, 0.08, 'trim');
    }
    y += h;
    if (roof === 'gable') {
      cd *= 0.7;
    } else {
      cw *= 0.8;
      cd *= 0.76;
    }
  }
  add(out, 0, y + 0.06, cz, roof === 'gable' ? cw : 0.14, 0.12, 0.2, 'trim');
  if (topHasDormer) {
    const dw = clamp(w * 0.2, 0.3, 0.5);
    out.push(...offsetBoxes(dormer(dw, 0.5, { z: cz + d * 0.18, y: baseY + 0.3 }), 0, 0, 0));
  }
}

/** Compose a whole mass in local space, then rotate/translate it to the seed's world pose. */
export function buildMass(seed: PlaceMassSeed): MassResult {
  const local: Box[] = [];
  const rng = mulberry32(fnv1a32(`${seed.id}:building`));
  const W = Math.max(1.0, seed.width);
  const D = Math.max(1.8, seed.depth);
  const halfD = D / 2;
  const frontInset = clamp(0.74, 0.5, D * 0.28);
  const frontWall = halfD - frontInset;
  const rearWall = -halfD + 0.07;
  const bodyW = W - 0.32;
  const bodyD = frontWall - rearWall;
  const bodyCz = (frontWall + rearWall) / 2;
  const plan = floorPlan(seed.height);

  // Plinth: the base course of the building.
  add(local, 0, 0.1, bodyCz, W - 0.06, 0.2, bodyD, 'stone');
  add(local, 0, 0.21, bodyCz, W - 0.1, 0.05, bodyD, 'trim');

  // -------------------------------------------------------------------------
  // Ground floor: public frontage.
  // -------------------------------------------------------------------------
  const groundBase = 0.23;
  const groundWallH = Math.max(0.4, plan.groundH - groundBase);
  add(local, 0, groundBase + groundWallH / 2, bodyCz, bodyW, groundWallH, bodyD, 'wall');

  const openingW = Math.min(bodyW - 0.3, styleOpeningWidth(seed.style, bodyW));
  const openingH = Math.min(2.35, plan.groundH - 0.78);
  const frontZ = frontWall + 0.01;

  if (has(seed, 'arcade') || seed.style === 'arcade') {
    local.push(
      ...offsetBoxes(
        arcade(Math.min(bodyW - 0.16, 2.0), plan.groundH - 0.35, { z: frontWall, y: groundBase }),
        0,
        0,
        0,
      ),
    );
  }
  local.push(...offsetBoxes(storefront(openingW, openingH, { z: frontZ, y: groundBase, lit: true }), 0, 0, 0));

  if (
    seed.style === 'inn' ||
    seed.style === 'townhouse' ||
    seed.style === 'warehouse' ||
    seed.style === 'corner-tower'
  ) {
    add(local, bodyW * 0.34, groundBase + 1.02, frontZ - 0.005, 0.66, 2.04, 0.07, 'door');
    add(local, bodyW * 0.34, groundBase + 2.1, frontZ, 0.82, 0.1, 0.16, 'trim');
    add(local, bodyW * 0.34, groundBase + 2.22, frontZ + 0.03, 0.74, 0.08, 0.1, 'lamp');
  }

  if (seed.style === 'workshop' || seed.style === 'warehouse') {
    add(local, -bodyW * 0.22, groundBase + 1.15, frontZ, 0.16, 2.3, 0.1, 'metal');
    add(local, bodyW * 0.02, groundBase + 2.55, frontZ + 0.03, 0.9, 0.12, 0.14, 'sign');
  }

  if (has(seed, 'awning') || seed.style === 'shophouse' || seed.style === 'inn' || seed.style === 'market-hall') {
    const aw = Math.min(bodyW - 0.24, 2.1);
    local.push(
      ...offsetBoxes(awning(aw, 0.66, { z: frontZ, y: groundBase + Math.min(plan.groundH - 0.55, 2.6) }), 0, 0, 0),
    );
  }
  if (has(seed, 'sign') || seed.style === 'shophouse' || seed.style === 'inn' || seed.style === 'market-hall') {
    local.push(...offsetBoxes(hangingSign(0.42, 0.42, { z: frontZ, y: groundBase + 1.55 }), bodyW * 0.32, 0, 0));
  }
  if (has(seed, 'flower-box') || seed.style === 'garden-house') {
    local.push(
      ...offsetBoxes(
        flowerBox(Math.min(0.8, openingW * 0.6), { z: frontZ, y: groundBase + 0.55 }),
        -openingW * 0.24,
        0,
        0,
      ),
    );
    local.push(
      ...offsetBoxes(
        flowerBox(Math.min(0.55, openingW * 0.4), { z: frontZ, y: groundBase + 0.42 }),
        openingW * 0.3,
        0,
        0,
      ),
    );
  }
  if (has(seed, 'string-lights')) {
    local.push(
      ...offsetBoxes(stringLights(Math.min(bodyW - 0.2, 2.2), { z: frontZ + 0.1, y: groundBase + 0.55 }), 0, 0, 0),
    );
  }
  if (has(seed, 'vine')) {
    local.push(
      ...offsetBoxes(
        vine(Math.min(0.6, bodyW * 0.3), Math.min(plan.groundH - 0.7, 1.9), { z: frontZ + 0.03, y: groundBase + 0.35 }),
        -bodyW / 2 + 0.38,
        0,
        0,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Upper volumes with setbacks, floor rhythm and windows.
  // -------------------------------------------------------------------------
  let topW = bodyW;
  let topCz = bodyCz;
  let topD = bodyD;
  let y = plan.groundH;
  for (let floor = 0; floor < plan.uppers; floor++) {
    const setback = clamp(0.12 + seed.setback * 0.22 + floor * 0.06, 0.1, 0.48);
    const uFront = frontWall - setback;
    const uW = bodyW - floor * 0.06;
    const uD = uFront - rearWall;
    const uCz = (uFront + rearWall) / 2;
    add(local, 0, y + plan.upperH / 2, uCz, uW, plan.upperH, uD, 'wall');

    // Floor band at the base of this floor.
    local.push(...stringCourse(uW, y + 0.06, { z: uFront }));

    const bays = roundCount(uW / 0.8, 1, 4);
    const bayW = clamp((uW - 0.28) / bays - 0.12, 0.3, 0.62);
    const winH = Math.min(1.35, plan.upperH - 0.62);
    for (let i = 0; i < bays; i++) {
      const x = -uW / 2 + ((i + 0.5) * uW) / bays;
      const lit = rng() < 0.54;
      local.push(...offsetBoxes(windowBay(bayW, winH, { z: uFront + 0.02, y: y + 0.55, lit }), x, 0, 0));
      const shutterReach = bayW / 2 + bayW * 0.46 + 0.05;
      if (
        has(seed, 'shutters') &&
        Math.abs(x) + shutterReach <= uW / 2 - 0.02 &&
        (seed.style === 'inn' || seed.style === 'townhouse' || rng() < 0.4)
      ) {
        local.push(...offsetBoxes(shutter(bayW, winH, { z: uFront + 0.03, y: y + 0.55 }), x, 0, 0));
      }
      if (has(seed, 'flower-box') && rng() < 0.6) {
        local.push(...offsetBoxes(flowerBox(bayW * 0.9, { z: uFront + 0.06, y: y + 0.44 }), x, 0, 0));
      }
    }

    if (has(seed, 'balcony') && (floor === 0 || seed.style === 'inn')) {
      const balW = Math.min(uW - 0.2, 1.7);
      local.push(...offsetBoxes(balcony(balW, 0.58, { z: uFront, y: y + 0.22 }), 0, 0, 0));
    }
    if (has(seed, 'bay') && floor === 0) {
      const bayW2 = clamp(uW * 0.32, 0.4, 0.8);
      local.push(
        ...offsetBoxes(
          bayWindow(bayW2, Math.min(1.6, plan.upperH - 0.7), 0.3, { z: uFront, y: y + 0.55, lit: rng() < 0.5 }),
          uW * 0.22,
          0,
          0,
        ),
      );
    }
    if (seed.style === 'inn' || seed.style === 'townhouse' || seed.style === 'corner-tower' || floor === 0) {
      for (const side of [-1, 1]) {
        local.push(...offsetBoxes(pilaster(plan.upperH, side * (uW / 2 - 0.04), { z: uFront, y }), 0, 0, 0));
      }
    }
    if (has(seed, 'vine') && (floor === 0 || rng() < 0.5)) {
      local.push(
        ...offsetBoxes(
          vine(Math.min(0.7, uW * 0.3), Math.min(plan.upperH - 0.3, 1.8), { z: uFront + 0.04, y: y + 0.15 }),
          -uW / 2 + 0.5,
          0,
          0,
        ),
      );
    }

    y += plan.upperH;
    topW = uW;
    topCz = uCz;
    topD = uD;
  }

  // A mezzanine window row gives tall single-storey halls a lived-in upper band.
  if (plan.uppers === 0 && plan.groundH >= 3.5) {
    const mezBays = roundCount(bodyW / 0.62, 2, 4);
    const mezW = clamp((bodyW - 0.3) / mezBays - 0.14, 0.24, 0.42);
    for (let i = 0; i < mezBays; i++) {
      const x = -bodyW / 2 + ((i + 0.5) * bodyW) / mezBays;
      local.push(
        ...offsetBoxes(windowBay(mezW, 0.34, { z: frontZ + 0.01, y: plan.groundH - 0.34, lit: rng() < 0.5 }), x, 0, 0),
      );
    }
  }

  // A set-back crown band keeps single-storey masses articulated and gives
  // every building at least a base/body/top stack.
  if (plan.uppers === 0) {
    const crownH = Math.max(0.34, Math.min(0.62, plan.clerestoryH > 0.3 ? plan.clerestoryH : plan.groundH * 0.18));
    const cFront = frontWall - 0.14;
    const cW = bodyW - 0.14;
    const cD = cFront - rearWall;
    const cCz = (cFront + rearWall) / 2;
    add(local, 0, seed.height - crownH / 2, cCz, cW, crownH, cD, 'wall');
    // A framed clerestory strip on the crown.
    const cBays = roundCount(cW / 0.55, 2, 4);
    const cBayW = clamp(cW / cBays - 0.14, 0.2, 0.34);
    for (let i = 0; i < cBays; i++) {
      const x = -cW / 2 + ((i + 0.5) * cW) / cBays;
      local.push(
        ...offsetBoxes(
          windowBay(cBayW, Math.max(0.22, crownH * 0.5), {
            z: cFront + 0.01,
            y: seed.height - crownH * 0.42,
            lit: i % 2 === 0,
          }),
          x,
          0,
          0,
        ),
      );
    }
    topW = cW;
    topCz = cCz;
    topD = cD;
  } else if (plan.clerestoryH > 0.25) {
    const cH = Math.min(0.55, plan.clerestoryH);
    const cW = topW - 0.12;
    const cD = topD - 0.12;
    add(local, 0, seed.height - cH / 2, topCz, cW, cH, cD, 'wall');
    add(local, 0, seed.height - cH * 0.45, topCz + cD / 2 + 0.02, cW * 0.8, cH * 0.4, 0.06, 'glass');
    topW = cW;
    topD = cD;
  }

  // -------------------------------------------------------------------------
  // Cornice and roof.
  // -------------------------------------------------------------------------
  const corniceOv = Math.min(0.16, (W - topW) / 2 - 0.01);
  local.push(...offsetBoxes(cornice(topW, topD, seed.height, { overhang: Math.max(0.08, corniceOv) }), 0, 0, topCz));
  const roofBase = seed.height + 0.2;
  const roofW = topW - 0.06;
  const roofD = topD - 0.06;
  const allowDormer = has(seed, 'dormer') || seed.style === 'inn' || seed.style === 'townhouse';
  addRoof(local, seed, roofW, roofD, topCz, roofBase, allowDormer);

  // Roof furniture, chosen by use. Tall items only go where the row has room.
  if (seed.style === 'inn' || seed.style === 'warehouse' || seed.style === 'corner-tower') {
    local.push(...chimney(0.26, 1.0, { x: topW * 0.28, z: topCz - topD * 0.18, y: roofBase + 0.7 }));
    if (seed.style === 'inn' || seed.style === 'warehouse') {
      local.push(...waterTank(0.24, 0.62, { x: -topW * 0.26, z: topCz - topD * 0.12, y: roofBase + 0.55 }));
    }
  }
  if ((seed.style === 'market-hall' || seed.style === 'townhouse') && seed.roof === 'gable') {
    local.push(...chimney(0.22, 0.72, { x: -topW * 0.26, z: topCz - topD * 0.2, y: roofBase + 0.8 }));
  }
  if (has(seed, 'roof-terrace') || seed.roof === 'terrace') {
    local.push(
      ...roofTerrace(Math.max(0.7, roofW - 0.2), Math.max(0.6, roofD - 0.2), {
        z: topCz,
        y: roofBase + 0.18,
        pergola: seed.style === 'inn',
      }),
    );
  }

  // Quoins, rafters, shop interior and service details add craft without
  // changing the silhouette.
  dressFacade(local, {
    seed,
    bodyW,
    bodyD,
    bodyCz,
    frontWall,
    frontZ,
    groundBase,
    groundH: plan.groundH,
    openingW,
  });

  return { boxes: poseBoxes(local, seed), palette: seed.palette, accent: seed.accent };
}

interface DressContext {
  seed: PlaceMassSeed;
  bodyW: number;
  bodyD: number;
  bodyCz: number;
  frontWall: number;
  frontZ: number;
  groundBase: number;
  groundH: number;
  openingW: number;
}

/** Generic facade craft shared by every mass. All boxes stay inside the footprint. */
function dressFacade(out: Box[], ctx: DressContext): void {
  const { seed, bodyW, bodyD, bodyCz, frontWall, frontZ, groundBase, groundH, openingW } = ctx;
  const frontFace = bodyCz + bodyD / 2;

  // Stone quoins on both front corners.
  const quoinLevels = 10;
  for (const side of [-1, 1]) {
    for (let i = 0; i < quoinLevels; i++) {
      const y = 0.34 + (i * (seed.height - 0.7)) / quoinLevels;
      const long = i % 2 === 0 ? 0.2 : 0.14;
      add(out, side * (bodyW / 2 - 0.02), y, frontFace - 0.06, long, 0.1, 0.16, 'stone');
      add(out, side * (bodyW / 2 - 0.05), y + 0.035, frontFace - 0.02, long * 0.6, 0.03, 0.04, 'trim');
    }
  }

  // Eave rafter tails and corbels under the cornice.
  const rafters = roundCount(bodyW / 0.17, 6, 14);
  for (let i = 0; i < rafters; i++) {
    const x = -bodyW / 2 + ((i + 0.5) * bodyW) / rafters;
    add(out, x, seed.height - 0.18, frontZ + 0.1, 0.07, 0.1, 0.22, 'wood');
    add(out, x, seed.height - 0.34, frontZ + 0.07, 0.09, 0.09, 0.18, 'stone');
  }

  // Plinth coping blocks.
  const coping = roundCount(bodyW / 0.24, 4, 10);
  for (let i = 0; i < coping; i++) {
    const x = -bodyW / 2 + ((i + 0.5) * bodyW) / coping;
    add(out, x, 0.225, frontZ + 0.05, bodyW / coping - 0.04, 0.05, 0.12, 'stone');
  }

  // Shop interior: shelves, goods, counter and pendant lamps behind the glazing.
  const shelfZ = frontZ - 0.3;
  for (let i = 0; i < 3; i++) {
    add(out, 0, groundBase + 0.62 + i * 0.42, shelfZ, Math.max(0.3, openingW - 0.16), 0.05, 0.16, 'wood');
    for (let k = 0; k < 2; k++) {
      const x = -openingW * 0.22 + k * openingW * 0.42;
      add(out, x, groundBase + 0.72 + i * 0.42, shelfZ + 0.02, 0.1, 0.14, 0.1, k === 0 ? 'plant' : 'fabric');
    }
  }
  add(out, -openingW * 0.18, groundBase + 0.55, frontZ - 0.48, Math.min(0.6, openingW * 0.45), 0.72, 0.28, 'wood');
  add(out, -openingW * 0.18, groundBase + 0.93, frontZ - 0.48, Math.min(0.62, openingW * 0.47), 0.05, 0.32, 'stone');
  for (let i = 0; i < 3; i++) {
    add(out, -openingW * 0.24 + i * openingW * 0.24, groundH - 0.62, frontZ - 0.18, 0.08, 0.16, 0.08, 'lamp');
  }

  // Downpipes at both front corners.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      add(out, side * (bodyW / 2 + 0.02), 0.42 + i * 0.52, frontZ + 0.06, 0.06, 0.48, 0.06, 'metal');
    }
    add(out, side * (bodyW / 2 + 0.02), 0.4, frontZ + 0.06, 0.1, 0.06, 0.1, 'metal');
    add(out, side * (bodyW / 2 + 0.02), seed.height - 0.22, frontZ + 0.06, 0.1, 0.06, 0.1, 'metal');
    add(out, side * (bodyW / 2 + 0.02), 2.1, frontZ + 0.06, 0.08, 0.05, 0.08, 'metal');
  }

  // Warm lanterns beside the opening.
  for (const side of [-1, 1]) {
    add(out, side * openingW * 0.32, groundBase + 1.78, frontZ + 0.07, 0.09, 0.16, 0.09, 'lamp');
    add(out, side * openingW * 0.32, groundBase + 1.9, frontZ + 0.08, 0.16, 0.05, 0.12, 'metal');
  }

  // Timber framing for workshop/warehouse frontages.
  if (seed.style === 'workshop' || seed.style === 'warehouse') {
    for (const side of [-1, 1]) {
      add(out, side * (bodyW / 2 - 0.18), groundBase + groundH / 2, frontZ + 0.03, 0.09, groundH - 0.5, 0.06, 'wood');
      add(out, side * (bodyW / 2 - 0.18), groundBase + 0.5, frontZ + 0.04, 0.16, 0.1, 0.08, 'wood');
    }
    for (let i = 0; i < 4; i++) {
      const x = -bodyW / 4 + i * (bodyW / 6);
      add(out, x, groundBase + groundH * 0.55, frontZ + 0.035, 0.07, groundH * 0.7, 0.05, 'wood');
    }
  }

  // A bench, boot scraper and threshold sit on the pavement edge.
  add(out, -bodyW * 0.36, groundBase + 0.22, frontZ + 0.28, 0.58, 0.06, 0.24, 'wood');
  add(out, -bodyW * 0.36, groundBase + 0.13, frontZ + 0.38, 0.06, 0.26, 0.06, 'metal');
  add(out, -bodyW * 0.36, groundBase + 0.13, frontZ + 0.18, 0.06, 0.26, 0.06, 'metal');
  add(out, bodyW * 0.3, groundBase + 0.01, frontZ + 0.2, 0.24, 0.05, 0.1, 'metal');

  // A slim roof gutter above the cornice.
  add(out, 0, seed.height + 0.18, frontWall + 0.04, bodyW + 0.04, 0.05, 0.1, 'metal');
}

function styleOpeningWidth(style: PlaceMassStyle, bodyW: number): number {
  switch (style) {
    case 'workshop':
    case 'warehouse':
      return bodyW * 0.5;
    case 'market-hall':
      return bodyW * 0.62;
    case 'arcade':
      return bodyW * 0.7;
    case 'garden-house':
      return bodyW * 0.72;
    default:
      return bodyW * 0.58;
  }
}

/** Rotate local boxes about +y to the seed facing, then translate to its world centre. */
function poseBoxes(boxes: readonly Box[], seed: PlaceMassSeed): Box[] {
  const out: Box[] = [];
  for (const b of boxes) {
    let x: number;
    let z: number;
    let w: number;
    let d: number;
    switch (seed.facing) {
      case 2: // south, local front +z already points to the lane
        x = b.x;
        z = b.z;
        w = b.w;
        d = b.d;
        break;
      case 1: // east: local +z becomes world +x
        x = b.z;
        z = -b.x;
        w = b.d;
        d = b.w;
        break;
      case 0: // north: local +z becomes world -z
        x = -b.x;
        z = -b.z;
        w = b.w;
        d = b.d;
        break;
      default: // west: local +z becomes world -x
        x = -b.z;
        z = b.x;
        w = b.d;
        d = b.w;
        break;
    }
    out.push({ x: x + seed.x, y: b.y, z: z + seed.z, w, h: b.h, d, material: b.material });
  }
  return out;
}
