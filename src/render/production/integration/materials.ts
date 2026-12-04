/**
 * Production material lookup: the C2 family plus per-palette plaster and
 * per-accent cloth clones.
 *
 * The building kit speaks `MaterialId`; the slice speaks `MaterialKey`. This
 * adapter owns the one mapping between them so the scene can merge boxes from
 * both stacks without cloning a whole material family per building.
 */
import { Color, StandardMaterial, Vec2 } from 'playcanvas';
import type { MaterialId } from '../../../core/kit';
import type { MaterialLookup } from '../../boxMesh';
import { createC2Materials } from '../../slice/c2/materials';
import type { MaterialKey, SliceMaterials } from '../../slice/cAssets';
import type { SliceLight } from '../../slice/c2/contract';
import type { Stage } from '../../stage';
import { ACCENT_TINTS, PALETTE_TINTS } from '../contract';

export const PLASTER_CLONE_COUNT = PALETTE_TINTS.length;
export const CLOTH_CLONE_COUNT = ACCENT_TINTS.length;

/**
 * `MaterialId` → base slice material key.
 *
 * `wall` and `fabric` are the two ids that get a per-building clone; every
 * other id resolves to the shared base family.
 */
const MATERIAL_KEYS: { readonly [K in MaterialId]: MaterialKey } = {
  wall: 'plaster',
  trim: 'stone',
  roof: 'roof',
  window: 'windowGlow',
  glass: 'glass',
  door: 'timber',
  shutter: 'paintedWood',
  metal: 'metal',
  wood: 'timber',
  fabric: 'cloth',
  plant: 'canopy',
  soil: 'soil',
  stone: 'stone',
  neon: 'sign',
  lamp: 'bulb',
  sign: 'sign',
  scaffold: 'sign',
  reopen: 'sign',
  beacon: 'sign',
};

/** The base key for a material id, for tests and inspection. */
export function materialKeyFor(id: MaterialId): MaterialKey {
  return MATERIAL_KEYS[id];
}

/** Clamp a palette index into the tint table; never returns an undefined row. */
export function clampPalette(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(PLASTER_CLONE_COUNT - 1, Math.round(index)));
}

/** Clamp an accent index into the cloth tint table. */
export function clampAccent(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(CLOTH_CLONE_COUNT - 1, Math.round(index)));
}

interface CloneSet {
  plaster: StandardMaterial[];
  cloth: StandardMaterial[];
  pairs: Map<string, Pair>;
}

/** One clone set per base family; clones are never rebuilt per building. */
const CLONES = new WeakMap<SliceMaterials, CloneSet>();

let activeBase: SliceMaterials | null = null;

function clonesFor(base: SliceMaterials): CloneSet {
  const existing = CLONES.get(base);
  if (existing) return existing;
  const clone = (source: StandardMaterial, tint: readonly [number, number, number]): StandardMaterial => {
    const copy = new StandardMaterial();
    copy.copy(source);
    copy.diffuse = new Color(tint[0], tint[1], tint[2]);
    copy.update();
    return copy;
  };
  const set: CloneSet = {
    plaster: PALETTE_TINTS.map((tint) => clone(base.plaster, tint)),
    cloth: ACCENT_TINTS.map((tint) => clone(base.cloth, tint)),
    pairs: new Map(),
  };
  CLONES.set(base, set);
  return set;
}

/**
 * The shared C2 family for one light state.
 *
 * Also registers the family as the active base for `lookupFor`, because the
 * scene resolves box materials through that one entry point (the boxes carry a
 * `MaterialId`, not a materials table). One page owns one scene, so the active
 * base is not shared state between pages.
 */
export function createProductionMaterials(stage: Stage, light: SliceLight): SliceMaterials {
  const materials = createC2Materials(stage, light);
  activeBase = materials;
  return materials;
}

/**
 * A box-material resolver for one palette/accent pair.
 *
 * `wall` resolves to the palette's plaster clone; `fabric` to the accent's
 * cloth clone; every other id to the shared C2 base. Lookups are cached per
 * (base, palette, accent) so a district asks for each pair's resolver once.
 */
export function lookupFor(palette: number, accent: number): MaterialLookup {
  const pair = pairFor(palette, accent);
  const cached = pair.lookup;
  if (cached) return cached;
  const lookup: MaterialLookup = (id: MaterialId): StandardMaterial => {
    if (id === 'wall') return pair.plaster;
    if (id === 'fabric') return pair.cloth;
    return pair.base[MATERIAL_KEYS[id]];
  };
  pair.lookup = lookup;
  return lookup;
}

export interface SurfaceOptions {
  /** True for the café: keeps the C2 "Nocity Café" sign texture. */
  brandedSign?: boolean;
}

/**
 * A C2-material-key resolver for custom meshes (`BuiltMesh.material`).
 *
 * `plaster` and `cloth` resolve to the same per-palette/per-accent clones as
 * `lookupFor`, so a custom façade and a box façade never disagree; every other
 * key resolves to the shared base C2 material.
 *
 * `sign` normally resolves to a blank, accent-tinted board; only the café passes
 * `brandedSign` and keeps the baked "Nocity Café" texture.
 */
export function surfaceFor(
  palette: number,
  accent: number,
  options: SurfaceOptions = {},
): (key: MaterialKey) => StandardMaterial {
  const pair = pairFor(palette, accent);
  const blank = options.brandedSign !== true;
  const cached = blank ? pair.surfaceBlank : pair.surfaceBranded;
  if (cached) return cached;
  const sign = blank ? blankSign(pair.base, pair.accent) : pair.base.sign;
  const surface = (key: MaterialKey): StandardMaterial => {
    if (key === 'plaster') return pair.plaster;
    if (key === 'cloth') return pair.cloth;
    if (key === 'sign') return sign;
    return pair.base[key];
  };
  if (blank) pair.surfaceBlank = surface;
  else pair.surfaceBranded = surface;
  return surface;
}

interface Pair {
  base: SliceMaterials;
  plaster: StandardMaterial;
  cloth: StandardMaterial;
  accent: number;
  lookup?: MaterialLookup;
  surfaceBlank?: (key: MaterialKey) => StandardMaterial;
  surfaceBranded?: (key: MaterialKey) => StandardMaterial;
}

/** One blank sign board per accent; the C2 `sign` texture is never cloned. */
const BLANK_SIGNS = new WeakMap<SliceMaterials, StandardMaterial[]>();

function blankSign(base: SliceMaterials, accent: number): StandardMaterial {
  let boards = BLANK_SIGNS.get(base);
  if (boards === undefined) {
    boards = [];
    BLANK_SIGNS.set(base, boards);
  }
  const ai = clampAccent(accent);
  const cached = boards[ai];
  if (cached) return cached;
  const tint = ACCENT_TINTS[ai] ?? ACCENT_TINTS[0] ?? [0.72, 0.32, 0.28];
  const board = new StandardMaterial();
  board.copy(base.sign);
  board.diffuseMap = null;
  board.emissiveMap = null;
  board.diffuse = new Color(tint[0] * 0.35, tint[1] * 0.35, tint[2] * 0.35);
  board.emissive = new Color(tint[0] * 0.5, tint[1] * 0.5, tint[2] * 0.5);
  board.emissiveIntensity = 0.15;
  board.gloss = 0.12;
  board.update();
  boards[ai] = board;
  return board;
}

/** Resolve one palette/accent pair's clones, cached per base. */
function pairFor(palette: number, accent: number): Pair {
  const base = activeBase;
  if (base === null) {
    throw new Error('createProductionMaterials must run before lookupFor');
  }
  const set = clonesFor(base);
  const pi = clampPalette(palette);
  const ai = clampAccent(accent);
  const key = `${pi}:${ai}`;
  let pair = set.pairs.get(key);
  if (pair === undefined) {
    pair = {
      base,
      plaster: set.plaster[pi] ?? base.plaster,
      cloth: set.cloth[ai] ?? base.cloth,
      accent: ai,
    };
    set.pairs.set(key, pair);
  }
  return pair;
}

// ---------------------------------------------------------------------------
// Ground surfaces
// ---------------------------------------------------------------------------

/**
 * Opt-in paving response. `shipped` is the authored default; `candidate` is the
 * reversible blue-hour study passed explicitly by the scene integrator. This
 * module never reads a URL or preset, so omitted options keep the shipped
 * values and instances exactly.
 */
export type PavingResponse = 'shipped' | 'candidate';

/** Options for the ground resolvers; omitted means the shipped response. */
export interface PavingResponseOptions {
  readonly response?: PavingResponse;
}

const DARK_SETT_TINT: readonly [number, number, number] = [0.3, 0.29, 0.27];
/**
 * Warm light paving. Reduced roughly 0.6x from its old [0.8, 0.77, 0.72] so the
 * largest horizontal surface is no longer the brightest thing in the frame:
 * every inhabited façade tint is brighter, while water and the dark setts stay
 * below it. Identity, texture family and shared-key reuse are unchanged.
 */
const LIGHT_PAVING_TINT: readonly [number, number, number] = [0.48, 0.462, 0.432];

/**
 * Candidate street setts: the same sett family with a slightly cooler, darker
 * value. 5.49 approaches the approved road value, so the road separates from
 * the footway without a global exposure change.
 */
const CANDIDATE_DARK_SETT_TINT: readonly [number, number, number] = [0.36, 0.36, 0.37];
/**
 * Candidate drain setts: drains reuse the street sett family as a matte,
 * non-metal surface. Without an environment atlas the shared C2 metal renders
 * nearly black and reads as a hard diagonal line across the road.
 */
const CANDIDATE_DRAIN_SETT_TINT: readonly [number, number, number] = [0.22, 0.22, 0.23];
/**
 * Candidate footway slabs: a slightly warmer neutral. This is a hue shift, not
 * a brightness boost; the tile stays below every façade tint.
 */
const CANDIDATE_LIGHT_PAVING_TINT: readonly [number, number, number] = [0.492, 0.468, 0.43];

/**
 * Texture repeats in metres. The paving texture carries four square slabs per
 * repeat, so these read as 0.5 m footway slabs and 0.19 m carriageway setts.
 */
const SIDEWALK_SLAB_REPEAT = 2.0;
const ROAD_SETT_REPEAT = 0.76;
/** Existing denser band tiling for the warm/cool overlay joints. */
const PAVING_JOINT_REPEAT = 1.4;

const GROUND_SURFACES = new WeakMap<SliceMaterials, Map<PavingResponse, (key: MaterialKey) => StandardMaterial>>();

/**
 * Anisotropy is a Texture sampler property, not a StandardMaterial property.
 * Setting it on the shared paving map keeps one texture and one upload; it is a
 * filter setting only and does not clone, tint or repaint the material family.
 */
function sharpenPavingMap(material: StandardMaterial): void {
  if (material.diffuseMap) material.diffuseMap.anisotropy = 8;
}

function pavingClone(
  materials: SliceMaterials,
  tint: readonly [number, number, number],
  repeat: number,
): StandardMaterial {
  const copy = new StandardMaterial();
  copy.copy(materials.paving);
  copy.diffuse = new Color(tint[0], tint[1], tint[2]);
  copy.diffuseMapTiling = new Vec2(1 / repeat, 1 / repeat);
  copy.gloss = 0.06;
  sharpenPavingMap(copy);
  copy.update();
  return copy;
}

/**
 * Material resolver for the production ground meshes (`BuiltMesh.material`).
 *
 * `stone` (carriageways, courts, kerbs) is one dark stone-sett clone; `paving`
 * (footways, rooms) is one light-paving clone; `metal` (drains) is the shared C2
 * metal or, for the candidate response, a matte non-metal sett clone; every
 * other key falls through to the shared C2 family. Both paving clones keep the
 * stone slab texture/tiling, so the ground reads as setts and slabs instead of a
 * flat colour or a `trim`/`wood` checker. Cloned once per scene and response,
 * not per patch.
 *
 * The candidate response changes the two paving tints and, because the scene
 * runs without an environment atlas, maps drains to a non-metal sett clone
 * instead of the near-black shared metal. It does not scale every surface by
 * one grade, does not introduce a material family and does not alter the
 * texture, tiling or shipped-key resolution.
 */
export function groundSurfaceFor(
  materials: SliceMaterials,
  options: PavingResponseOptions = {},
): (key: MaterialKey) => StandardMaterial {
  const response = options.response ?? 'shipped';
  let cache = GROUND_SURFACES.get(materials);
  if (cache === undefined) {
    cache = new Map();
    GROUND_SURFACES.set(materials, cache);
  }
  const cached = cache.get(response);
  if (cached) return cached;
  const candidate = response === 'candidate';
  const dark = pavingClone(materials, candidate ? CANDIDATE_DARK_SETT_TINT : DARK_SETT_TINT, ROAD_SETT_REPEAT);
  const light = pavingClone(
    materials,
    candidate ? CANDIDATE_LIGHT_PAVING_TINT : LIGHT_PAVING_TINT,
    SIDEWALK_SLAB_REPEAT,
  );
  const drain = candidate ? drainClone(materials) : null;
  const surface = (key: MaterialKey): StandardMaterial => {
    if (key === 'stone') return dark;
    if (key === 'paving') return light;
    if (key === 'metal') return drain ?? materials.metal;
    return materials[key];
  };
  cache.set(response, surface);
  return surface;
}

/**
 * The candidate drain surface: the sett family with no metalness, a low gloss
 * and a slightly cooler diffuse, so drains read as wet stone rather than a
 * black mirror. Created once per scene through the response cache.
 */
function drainClone(materials: SliceMaterials): StandardMaterial {
  const drain = pavingClone(materials, CANDIDATE_DRAIN_SETT_TINT, ROAD_SETT_REPEAT);
  drain.metalness = 0;
  drain.gloss = 0.1;
  drain.update();
  return drain;
}

// ---------------------------------------------------------------------------
// Design ground surfaces (apron, rooms, overlay bands)
// ---------------------------------------------------------------------------

export type DesignSurfaceKind = 'apron' | 'room' | 'warm' | 'cool' | 'warmJoints' | 'coolJoints';

const DESIGN_TINTS: Readonly<Record<DesignSurfaceKind, readonly [number, number, number]>> = {
  apron: [0.372, 0.36, 0.342],
  room: [0.444, 0.408, 0.36],
  warm: [0.468, 0.42, 0.36],
  cool: [0.372, 0.384, 0.372],
  warmJoints: [0.468, 0.42, 0.36],
  coolJoints: [0.372, 0.384, 0.372],
};

/**
 * Candidate role tints for the same six design surfaces.
 *
 * Street-adjacent roles go cooler/neutral and the plaza rooms go warmer, all
 * within 0.02 per channel of the shipped tint. Nothing is multiplied by a
 * global factor, so no role loses its existing value ordering.
 */
const CANDIDATE_DESIGN_TINTS: Readonly<Record<DesignSurfaceKind, readonly [number, number, number]>> = {
  apron: [0.352, 0.352, 0.348],
  room: [0.462, 0.412, 0.352],
  warm: [0.482, 0.42, 0.344],
  cool: [0.352, 0.382, 0.376],
  warmJoints: [0.482, 0.42, 0.344],
  coolJoints: [0.352, 0.382, 0.376],
};

const DESIGN_SURFACES = new WeakMap<SliceMaterials, Map<PavingResponse, Map<DesignSurfaceKind, StandardMaterial>>>();

/**
 * Scene-level ground variants: a muted warm-grey apron under the district, a
 * warm stone room surface, and two paving overlay tones so the ground is not one
 * flat beige. Cloned once per scene, response and kind from the shared C2
 * family.
 *
 * The candidate response keeps the same material family, texture, tiling and
 * gloss; only the per-role tint changes, so it remains a paving response rather
 * than a second material system.
 */
export function designSurface(
  kind: DesignSurfaceKind,
  materials: SliceMaterials,
  options: PavingResponseOptions = {},
): StandardMaterial {
  const response = options.response ?? 'shipped';
  let cache = DESIGN_SURFACES.get(materials);
  if (cache === undefined) {
    cache = new Map();
    DESIGN_SURFACES.set(materials, cache);
  }
  let kinds = cache.get(response);
  if (kinds === undefined) {
    kinds = new Map();
    cache.set(response, kinds);
  }
  const cached = kinds.get(kind);
  if (cached) return cached;
  const tint = (response === 'candidate' ? CANDIDATE_DESIGN_TINTS : DESIGN_TINTS)[kind] ?? DESIGN_TINTS[kind];
  const source = materials.paving;
  const copy = new StandardMaterial();
  copy.copy(source);
  copy.diffuse = new Color(tint[0], tint[1], tint[2]);
  copy.gloss = kind === 'apron' ? 0.02 : 0.06;
  // Footways and rooms use 0.5 m slabs; the warm/cool joint bands stay denser
  // so their joints read in the foreground.
  const repeat = kind === 'warmJoints' || kind === 'coolJoints' ? PAVING_JOINT_REPEAT : SIDEWALK_SLAB_REPEAT;
  copy.diffuseMapTiling = new Vec2(1 / repeat, 1 / repeat);
  sharpenPavingMap(copy);
  copy.update();
  kinds.set(kind, copy);
  return copy;
}
