/**
 * Near-tier street frontage for the flagged production preview.
 *
 * The outer context rows currently read as flat boxes: upper windows are decals
 * on a solid wall and the nearest south mass is a blank backdrop at plaza scale
 * (evidence 2026-12-04, `s3-plaza-south-wall-neutral.png`). This module authors
 * the near-tier body as a thin shell with genuinely cut openings, recessed
 * glazing, reveal depth and corner returns. It is deliberately roofless and
 * leaves layout, plinth, cornice and roof to the calling composer.
 *
 * Contract:
 * - `side: 'south'` puts the street facade on `z0` and faces negative z; the
 *   body fills `x0..x1` by `z0..z1`.
 * - `side: 'east'` puts the street facade on `x0` and faces negative x; the
 *   body fills `x0..x1` by `z0..z1`.
 * - All emitted geometry stays inside that rectangle and `0..eave`.
 *
 * Determinism: variation comes from a stable integer hash of the footprint (or
 * the optional `seed`); there is no clock, DOM or random source. Meshes append
 * to the supplied `MeshBuilder` so the caller keeps one draw group per material.
 */
import type { MeshBuilder } from '../buildings/kit';
import type { MaterialKey } from '../contract';

export type NearFrontageSide = 'south' | 'east';

export interface NearContextFrontageSpec {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Outer-row cardinal placement; the street facade faces away from the city. */
  side: NearFrontageSide;
  /** Wall top in the same local space as the footprint. */
  eave: number;
  /** Restrained body material supplied by the composer. */
  body: MaterialKey;
  /** Optional deterministic variation key; defaults to the footprint. */
  seed?: number;
  /**
   * Re-map materials onto groups the caller already draws, so a near tier can
   * be detailed without adding draw groups. Maps `timber` to `paintedWood` and
   * `interior` to `windowGlow` when set.
   */
  reuseContextGroups?: boolean;
}

type Vec3 = [number, number, number];

const SKIN = 0.22;
const QUOIN = 0.12;
const GROUND_BASE = 0.55;
const GROUND_TOP = 3.35;
const UPPER_GAP = 0.65;
const FLOOR = 2.65;
const WINDOW_HEIGHT = 1.2;
const EAVE_GAP = 0.22;
const SHOP_RECESS = 0.62;
const WINDOW_RECESS = 0.44;
const FRAME = 'paintedWood' as const;
const TRIM = 'stone' as const;

interface Frame {
  side: NearFrontageSide;
  x0: number;
  z0: number;
  length: number;
  depth: number;
  eave: number;
  skin: number;
  remap?: Readonly<Partial<Record<MaterialKey, MaterialKey>>>;
}

interface Hole {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
  kind: 'shop' | 'window' | 'door';
  lit: boolean;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Deterministic 32-bit integer hash in [0, 1). */
function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function point(f: Frame, u: number, y: number, d: number): Vec3 {
  return f.side === 'south' ? [f.x0 + u, y, f.z0 + d] : [f.x0 + d, y, f.z0 + u];
}

/** Street-facing normal. */
function outward(f: Frame): Vec3 {
  return f.side === 'south' ? [0, 0, -1] : [-1, 0, 0];
}

/** Unit direction of increasing `u` along the facade. */
function along(f: Frame): Vec3 {
  return f.side === 'south' ? [1, 0, 0] : [0, 0, 1];
}

function negate(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

/** Axis-aligned box in frame coordinates (`u` along, `d` into the block). */
function box(
  builder: MeshBuilder,
  f: Frame,
  material: MaterialKey,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  d0: number,
  d1: number,
): void {
  const w = u1 - u0;
  const h = y1 - y0;
  const depth = d1 - d0;
  if (w <= 0.004 || h <= 0.004 || depth <= 0.004) return;
  const center: Vec3 =
    f.side === 'south'
      ? [f.x0 + (u0 + u1) / 2, (y0 + y1) / 2, f.z0 + (d0 + d1) / 2]
      : [f.x0 + (d0 + d1) / 2, (y0 + y1) / 2, f.z0 + (u0 + u1) / 2];
  const size: Vec3 = f.side === 'south' ? [w, h, depth] : [depth, h, w];
  builder.box(materialOf(f, material), center, size);
}

/** Group remap so the caller keeps its existing draw groups. */
function materialOf(f: Frame, key: MaterialKey): MaterialKey {
  return f.remap?.[key] ?? key;
}

/** A quad parallel to the street facade. */
function facadeQuad(
  builder: MeshBuilder,
  f: Frame,
  material: MaterialKey,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  d: number,
  expected: Vec3,
): void {
  builder.quad(
    materialOf(f, material),
    point(f, u0, y0, d),
    point(f, u1, y0, d),
    point(f, u1, y1, d),
    point(f, u0, y1, d),
    expected,
  );
}

/**
 * A wall band with real rectangular holes. Panels are emitted between the holes
 * so the body material never sits behind an opening.
 */
function wallBand(
  builder: MeshBuilder,
  f: Frame,
  material: MaterialKey,
  y0: number,
  y1: number,
  holes: readonly Hole[],
): void {
  const sorted = [...holes]
    .filter((hole) => hole.u1 > 0.004 && hole.u0 < f.length - 0.004)
    .sort((a, b) => a.u0 - b.u0);
  let cursor = 0;
  for (const hole of sorted) {
    const start = clamp(hole.u0, 0, f.length);
    const end = clamp(hole.u1, 0, f.length);
    if (start > cursor + 0.004) box(builder, f, material, cursor, start, y0, y1, 0, f.skin);
    cursor = Math.max(cursor, end);
  }
  if (cursor < f.length - 0.004) box(builder, f, material, cursor, f.length, y0, y1, 0, f.skin);
}

function solidBand(
  builder: MeshBuilder,
  f: Frame,
  material: MaterialKey,
  y0: number,
  y1: number,
): void {
  box(builder, f, material, 0, f.length, y0, y1, 0, f.skin);
}

/** Real reveal returns from the facade plane to the glazing plane. */
function reveals(builder: MeshBuilder, f: Frame, hole: Hole, recess: number): void {
  const { u0, u1, y0, y1 } = hole;
  const plus = along(f);
  const minus = negate(plus);
  builder.quad(
    FRAME,
    point(f, u0, y0, f.skin),
    point(f, u0, y1, f.skin),
    point(f, u0, y1, recess),
    point(f, u0, y0, recess),
    plus,
  );
  builder.quad(
    FRAME,
    point(f, u1, y0, f.skin),
    point(f, u1, y1, f.skin),
    point(f, u1, y1, recess),
    point(f, u1, y0, recess),
    minus,
  );
  builder.quad(
    FRAME,
    point(f, u0, y1, f.skin),
    point(f, u1, y1, f.skin),
    point(f, u1, y1, recess),
    point(f, u0, y1, recess),
    [0, -1, 0],
  );
  builder.quad(
    TRIM,
    point(f, u0, y0, f.skin),
    point(f, u1, y0, f.skin),
    point(f, u1, y0, recess),
    point(f, u0, y0, recess),
    [0, 1, 0],
  );
}

/** Shallow stone sill/lintel bands inside the opening, just behind the facade. */
function trimBands(builder: MeshBuilder, f: Frame, hole: Hole, sillHeight: number, lintelHeight: number): void {
  const { u0, u1, y0, y1 } = hole;
  const expected = outward(f);
  facadeQuad(builder, f, TRIM, u0, u1, y0, y0 + sillHeight, 0.015, expected);
  facadeQuad(builder, f, TRIM, u0, u1, y1 - lintelHeight, y1, 0.015, expected);
}

/** One glazed opening with a recessed pane and a warm or dark interior plane. */
function glazedOpening(
  builder: MeshBuilder,
  f: Frame,
  hole: Hole,
  lit: boolean,
): void {
  const desired = hole.kind === 'shop' ? SHOP_RECESS : WINDOW_RECESS;
  const recess = clamp(desired, f.skin + 0.07, Math.max(f.skin + 0.07, f.depth - 0.4));
  const expected = outward(f);

  facadeQuad(builder, f, 'glass', hole.u0, hole.u1, hole.y0, hole.y1, recess, expected);

  const back = Math.min(
    recess + (hole.kind === 'shop' ? 0.8 : 0.5),
    Math.max(recess + 0.1, f.depth - f.skin - 0.03),
  );
  if (back > recess + 0.08) {
    facadeQuad(builder, f, lit ? 'windowGlow' : 'interior', hole.u0, hole.u1, hole.y0, hole.y1, back, expected);
  }

  // A transom and, for shopfronts, a centre mullion sit on the glass plane.
  const transomY = hole.kind === 'shop' ? hole.y1 - 0.55 : hole.y0 + (hole.y1 - hole.y0) * 0.55;
  facadeQuad(builder, f, FRAME, hole.u0, hole.u1, transomY, transomY + 0.06, recess - 0.012, expected);
  if (hole.kind === 'shop') {
    const mid = (hole.u0 + hole.u1) / 2;
    facadeQuad(builder, f, FRAME, mid - 0.03, mid + 0.03, hole.y0, hole.y1, recess - 0.012, expected);
  }

  reveals(builder, f, hole, recess);
  trimBands(builder, f, hole, 0.08, 0.08);
}

/** A recessed timber door leaf with a transom light and a real jamb. */
function doorOpening(builder: MeshBuilder, f: Frame, hole: Hole): void {
  const recess = clamp(Math.min(0.3, f.depth - 0.3), f.skin + 0.05, Math.max(f.skin + 0.05, f.depth - 0.3));
  const leafTop = Math.min(hole.y1 - 0.5, hole.y0 + 2.2);
  box(builder, f, 'timber', hole.u0 + 0.04, hole.u1 - 0.04, hole.y0 + 0.03, leafTop, f.skin, recess);
  box(builder, f, FRAME, hole.u1 - 0.18, hole.u1 - 0.13, hole.y0 + 0.95, hole.y0 + 1.05, recess - 0.05, recess);

  if (leafTop < hole.y1 - 0.12) {
    const expected = outward(f);
    facadeQuad(builder, f, 'glass', hole.u0 + 0.04, hole.u1 - 0.04, leafTop + 0.06, hole.y1 - 0.06, recess, expected);
    const back = Math.min(recess + 0.35, Math.max(recess + 0.1, f.depth - f.skin - 0.03));
    if (back > recess + 0.08) {
      facadeQuad(builder, f, 'windowGlow', hole.u0 + 0.06, hole.u1 - 0.06, leafTop + 0.08, hole.y1 - 0.08, back, expected);
    }
    facadeQuad(builder, f, FRAME, hole.u0, hole.u1, leafTop, leafTop + 0.06, recess - 0.012, expected);
  }

  reveals(builder, f, hole, recess);
  trimBands(builder, f, hole, 0.1, 0.1);
}

interface Parcel {
  u0: number;
  u1: number;
}

function parcelWidths(length: number, seed: number): Parcel[] {
  let count = clamp(Math.round(length / 4.1), 1, 5);
  while (count > 1 && length / count < 2.7) count--;
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const weight = 0.86 + hash01(seed, i, 3) * 0.28;
    weights.push(weight);
    total += weight;
  }
  const parcels: Parcel[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const width = i === count - 1 ? length - cursor : (weights[i]! / total) * length;
    parcels.push({ u0: cursor, u1: cursor + width });
    cursor += width;
  }
  return parcels;
}

function groundHoles(f: Frame, parcels: readonly Parcel[], seed: number): Hole[] {
  const top = Math.min(f.eave - 1.15, GROUND_TOP);
  const holes: Hole[] = [];
  parcels.forEach((parcel, index) => {
    const width = parcel.u1 - parcel.u0;
    const pier = clamp(width * 0.075, 0.28, 0.5);
    const inner0 = parcel.u0 + pier;
    const inner1 = parcel.u1 - pier;
    const inner = inner1 - inner0;
    if (inner < 1.1 || top - GROUND_BASE < 1.5) return;

    const split = inner >= 3.2;
    if (!split) {
      holes.push({ u0: inner0, u1: inner1, y0: GROUND_BASE, y1: top, kind: 'shop', lit: true });
      return;
    }

    const doorWidth = clamp(inner * 0.27, 0.85, 1.15);
    const mullion = 0.28;
    const shopWidth = inner - doorWidth - mullion;
    if (shopWidth < 1.1) {
      holes.push({ u0: inner0, u1: inner1, y0: GROUND_BASE, y1: top, kind: 'shop', lit: true });
      return;
    }
    const doorLeft = hash01(seed, index, 11) < 0.5;
    if (doorLeft) {
      holes.push({ u0: inner0, u1: inner0 + doorWidth, y0: GROUND_BASE, y1: top, kind: 'door', lit: false });
      holes.push({
        u0: inner0 + doorWidth + mullion,
        u1: inner1,
        y0: GROUND_BASE,
        y1: top,
        kind: 'shop',
        lit: true,
      });
    } else {
      holes.push({ u0: inner0, u1: inner0 + shopWidth, y0: GROUND_BASE, y1: top, kind: 'shop', lit: true });
      holes.push({
        u0: inner1 - doorWidth,
        u1: inner1,
        y0: GROUND_BASE,
        y1: top,
        kind: 'door',
        lit: false,
      });
    }
  });
  return holes;
}

function upperRows(f: Frame): number[] {
  const start = Math.min(GROUND_TOP, f.eave - 1.15) + UPPER_GAP;
  const rows: number[] = [];
  for (let y = start; y + WINDOW_HEIGHT <= f.eave - EAVE_GAP; y += FLOOR) {
    rows.push(y);
    if (rows.length > 8) break;
  }
  return rows;
}

function windowHoles(parcels: readonly Parcel[], rows: readonly number[], seed: number): Hole[][] {
  return rows.map((y0, row) =>
    parcels.flatMap((parcel, parcelIndex) => {
      const width = parcel.u1 - parcel.u0;
      const pier = clamp(width * 0.075, 0.28, 0.5);
      const inner = width - pier * 2;
      if (inner < 0.85) return [];
      const windowWidth = clamp(inner * 0.34, 0.62, 1.02);
      const gap = Math.max(0.34, windowWidth * 0.42);
      const count = Math.max(1, Math.floor((inner + gap) / (windowWidth + gap)));
      const run = count * windowWidth + (count - 1) * gap;
      const start = parcel.u0 + pier + (inner - run) / 2;
      return Array.from({ length: count }, (_, index): Hole => {
        const u0 = start + index * (windowWidth + gap);
        return {
          u0,
          u1: u0 + windowWidth,
          y0,
          y1: y0 + WINDOW_HEIGHT,
          kind: 'window',
          lit: hash01(seed, row + 1, parcelIndex * 7 + index + 1) < 0.36,
        };
      });
    }),
  );
}

/** Side and back shell so a recess never opens onto empty space. */
function shell(builder: MeshBuilder, f: FrameWithBody): void {
  box(builder, f, f.bodyOf, 0, f.length, 0, f.eave, f.depth - f.skin, f.depth);
  if (f.depth <= f.skin * 2 + 0.08) return;
  const sideQuoin = Math.min(QUOIN, f.skin);
  box(builder, f, TRIM, 0, sideQuoin, 0, f.eave, f.skin, f.depth - f.skin);
  box(builder, f, f.bodyOf, sideQuoin, f.skin, 0, f.eave, f.skin, f.depth - f.skin);
  box(builder, f, TRIM, f.length - sideQuoin, f.length, 0, f.eave, f.skin, f.depth - f.skin);
  box(builder, f, f.bodyOf, f.length - f.skin, f.length - sideQuoin, 0, f.eave, f.skin, f.depth - f.skin);
}

interface FrameWithBody extends Frame {
  bodyOf: MaterialKey;
}

/**
 * Emit the near south/east frontage body into an existing builder.
 *
 * No roof, plinth or cornice is emitted. Invalid or too-small specs are a no-op
 * so a malformed row cannot introduce NaN geometry into the composed scene.
 */
export function emitNearContextFrontage(builder: MeshBuilder, spec: NearContextFrontageSpec): void {
  const { x0, x1, z0, z1, side, eave, body } = spec;
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(z0) ||
    !Number.isFinite(z1) ||
    !Number.isFinite(eave) ||
    (side !== 'south' && side !== 'east') ||
    x1 - x0 <= 0.25 ||
    z1 - z0 <= 0.25 ||
    eave <= 2
  ) {
    return;
  }

  const length = side === 'south' ? x1 - x0 : z1 - z0;
  const depth = side === 'south' ? z1 - z0 : x1 - x0;
  if (length <= 0.6 || depth <= 0.45) return;

  const frame: FrameWithBody = {
    side,
    x0,
    z0,
    length,
    depth,
    eave,
    skin: clamp(Math.min(SKIN, depth * 0.16), 0.08, SKIN),
    bodyOf: body,
    ...(spec.reuseContextGroups
      ? { remap: { timber: 'paintedWood', interior: 'windowGlow' } as const }
      : {}),
  };
  const seed =
    spec.seed !== undefined && Number.isFinite(spec.seed)
      ? Math.trunc(spec.seed)
      : Math.round(x0 * 17 + z0 * 31 + x1 * 7 + z1 * 13);

  const parcels = parcelWidths(length, seed);
  const ground = groundHoles(frame, parcels, seed);
  const rows = upperRows(frame);
  const windows = windowHoles(parcels, rows, seed);

  const top = Math.min(frame.eave - 1.15, GROUND_TOP);
  const string0 = top + 0.12;
  const string1 = top + 0.32;

  // Ground floor: base band, cut wall band, stone string course.
  solidBand(builder, frame, body, 0, GROUND_BASE);
  if (ground.length > 0) wallBand(builder, frame, body, GROUND_BASE, top, ground);
  else solidBand(builder, frame, body, GROUND_BASE, top);
  solidBand(builder, frame, body, top, string0);
  solidBand(builder, frame, TRIM, string0, string1);

  // Upper storeys: one cut band per row, solid masonry between rows.
  let cursor = string1;
  rows.forEach((rowY, index) => {
    solidBand(builder, frame, body, cursor, rowY);
    const holes = windows[index] ?? [];
    if (holes.length > 0) wallBand(builder, frame, body, rowY, rowY + WINDOW_HEIGHT, holes);
    else solidBand(builder, frame, body, rowY, rowY + WINDOW_HEIGHT);
    cursor = rowY + WINDOW_HEIGHT;
  });
  solidBand(builder, frame, body, cursor, frame.eave);

  // Real openings: cut wall, reveals, recessed glazing or door leaf.
  for (const hole of ground) {
    if (hole.kind === 'door') doorOpening(builder, frame, hole);
    else glazedOpening(builder, frame, hole, true);
  }
  for (const row of windows) {
    for (const hole of row) glazedOpening(builder, frame, hole, hole.lit);
  }

  shell(builder, frame);
}
