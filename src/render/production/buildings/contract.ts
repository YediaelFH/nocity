/**
 * Building-kit contract.
 *
 * The integration contract (`../contract.ts`) owns the input `BuildingSpec`,
 * growth hooks, palettes, and metre constants. This module only adds the
 * geometry-kit vocabulary and a pure derivation step:
 *
 *   BuildingSpec (integration, world space)
 *     -> deriveBuilding -> DerivedBuilding (local kit space, resolved heights)
 *     -> facadeKit / roof -> triangles in a `KitBuilder`
 *
 * `DerivedBuilding` is a derived geometry description, not an input spec. The
 * kit never mutates the integration spec and never creates PlayCanvas objects;
 * only the `StandardMaterial` type is imported, and only as a type.
 */

import type {
  AccentIndex,
  BuildingSpec,
  BuildingStyle,
  BuiltBuilding,
  GrowthHooks,
  GrowthState,
  MaterialKey,
  PaletteIndex,
  PlaceFacadeFeature,
  PlaceRoofStyle,
} from '../contract';
import {
  ACCENT_TINTS,
  ACCENT_NAMES,
  BAY_WIDTH,
  FLOOR_HEIGHT,
  GAMEPLAY,
  GROWTH,
  PALETTE_NAMES,
  PALETTE_TINTS,
} from '../contract';
import { fnv1a32 } from '../../../core/hash';

export type {
  AccentIndex,
  BuildingSpec,
  BuildingStyle,
  BuiltBuilding,
  GrowthHooks,
  GrowthState,
  PaletteIndex,
  PlaceFacadeFeature,
  PlaceRoofStyle,
};
export { ACCENT_NAMES, ACCENT_TINTS, BAY_WIDTH, FLOOR_HEIGHT, GAMEPLAY, PALETTE_NAMES, PALETTE_TINTS };
export type { MaterialKey };

export type Rgb = readonly [number, number, number];
export type Vec3 = readonly [number, number, number];
export type UV = readonly [number, number];

/**
 * Local kit space: origin at the front-centre of the footprint on local ground,
 * `+x` east, `+y` up, front face at `z = 0`, body toward `z = -depth`, and `+z`
 * toward the street. Each kit helper adds `ctx.groundY` to local `y`.
 */
export const LOCAL_SPACE = {
  origin: 'front-centre of the footprint on local ground',
  xAxis: 'east (+x)',
  yAxis: 'up (+y)',
  frontFace: 'z = 0, +z toward the street',
  body: 'z in [-depth, 0]',
} as const;

/** Structural port of the C2 `SliceBuilder`; the real class satisfies it. */
export interface KitBuilder {
  flat(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, expected?: Vec3): void;
  quad(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3, expected?: Vec3): void;
  quadUv(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvs: readonly [UV, UV, UV, UV], expected?: Vec3): void;
  quadSmooth(
    key: MaterialKey,
    points: readonly [Vec3, Vec3, Vec3, Vec3],
    normals: readonly [Vec3, Vec3, Vec3, Vec3],
    uvs: readonly [UV, UV, UV, UV],
    expected?: Vec3,
  ): void;
  box(key: MaterialKey, center: Vec3, size: Vec3): void;
  orientedBox(key: MaterialKey, center: Vec3, size: Vec3, right: Vec3, up: Vec3, normal: Vec3): void;
  prism(
    key: MaterialKey,
    footprint: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
    caps?: boolean,
  ): void;
  cylinder(
    key: MaterialKey,
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    sides: number,
    caps?: boolean,
  ): void;
  tube(key: MaterialKey, points: readonly Vec3[], radii: readonly number[], sides: number, caps?: boolean): void;
  ellipsoid(key: MaterialKey, center: Vec3, radii: Vec3, sides: number, rings: number, seed: number): void;
  torus(key: MaterialKey, center: Vec3, major: number, minor: number, segments: number, sides: number): void;
  extrudeX(key: MaterialKey, profile: readonly (readonly [number, number])[], x0: number, x1: number): void;
}
export interface KitContext {
  readonly builder: KitBuilder;
  /** World height of local y = 0 for this building. */
  readonly groundY: number;
}

/** Local frontage kinds the kit can build. */
export type FrontageKind = 'cafe' | 'shop' | 'residential' | 'service';

/** Local feature vocabulary. Integration features are mapped into these by `deriveBuilding`. */
export type FeatureKind =
  | 'awning'
  | 'signBand'
  | 'shopRecess'
  | 'balcony'
  | 'bayWindow'
  | 'flowerBox'
  | 'shutter'
  | 'stringCourse'
  | 'vine'
  | 'arcade'
  | 'stringLights';

export type RoofStyle = PlaceRoofStyle;

export interface FeatureSpec {
  readonly kind: FeatureKind;
  readonly floor: number; // 0 = ground
  readonly at: number; // -0.5..0.5 fraction of frontage width, 0 = centre
  readonly width?: number; // metres; the kit clamps it to the frontage
}

export interface DerivedFront {
  readonly kind: FrontageKind;
  readonly recess: number;
  readonly bays: number;
  /** Frontage width divided into exactly `bays`; growth tiles the width. */
  readonly bayWidth: number;
  readonly doorAt: number;
  readonly signWidth: number;
  readonly awning?: { readonly projection: number; readonly sag: number };
}

export interface DerivedRoof {
  readonly style: RoofStyle;
  readonly pitch: number;
  readonly overhangX: number;
  readonly overhangZ: number;
  readonly rise: number;
  readonly dormers: number;
  readonly chimneyAt?: number;
  readonly terrace: boolean;
}

/** Resolved local-space geometry description; derived from, never equal to, `BuildingSpec`. */
export interface DerivedBuilding {
  readonly id: string;
  readonly style: BuildingStyle;
  readonly floors: number;
  readonly groundFloorHeight: number;
  readonly upperFloorHeight: number;
  readonly eave: number;
  readonly ridge: number;
  readonly footprint: { readonly width: number; readonly depth: number };
  readonly front: DerivedFront;
  readonly roofParams: DerivedRoof;
  readonly features: readonly FeatureSpec[];
  readonly palette: PaletteIndex;
  readonly accent: AccentIndex;
  readonly seed: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const DEG = 180 / Math.PI;

/** Deterministic signed side from an id and feature index. */
function side(id: string, index: number): 1 | -1 {
  return fnv1a32(`${id}:side:${index}`) % 2 === 0 ? -1 : 1;
}

function frontageFor(spec: BuildingSpec): FrontageKind {
  if (spec.features.includes('storefront')) return 'shop';
  switch (spec.style) {
    case 'cafe':
      return 'cafe';
    case 'apartment':
      return 'residential';
    case 'workshop':
    case 'warehouse':
      return 'service';
    default:
      return 'shop';
  }
}

function recessFor(kind: FrontageKind): number {
  return kind === 'cafe' || kind === 'shop' ? 0.35 : kind === 'residential' ? 0.22 : 0.18;
}

function featureFor(spec: BuildingSpec, feature: PlaceFacadeFeature, index: number): FeatureSpec | null {
  const floorOne = Math.min(spec.floors - 1, 1);
  const sign = side(spec.id, index);
  const balconyOrdinal = spec.features.slice(0, index).filter((entry) => entry === 'balcony').length;
  switch (feature) {
    case 'balcony':
      return { kind: 'balcony', floor: Math.min(spec.floors - 1, 1 + balconyOrdinal), at: sign * 0.3, width: 1.9 };
    case 'bay':
      return { kind: 'bayWindow', floor: floorOne, at: sign * 0.28, width: 2.2 };
    case 'shutters':
      return { kind: 'shutter', floor: floorOne, at: (sign * 32) / 100, width: 0.6 };
    case 'flower-box':
      return {
        kind: 'flowerBox',
        floor: fnv1a32(`${spec.id}:flower`) % 2 === 0 ? 0 : floorOne,
        at: (sign * 32) / 100,
        width: 1.1,
      };
    // Consumed by the frontage or the roof, or not modelled as attached features.
    case 'awning':
    case 'sign':
    case 'storefront':
    case 'arcade':
    case 'dormer':
    case 'roof-terrace':
    case 'string-lights':
    case 'vine':
      return null;
  }
}

/**
 * Resolve the integration spec into local kit space. Pure and deterministic:
 * the input is never mutated and repeated calls are identical.
 */
export function deriveBuilding(spec: BuildingSpec): DerivedBuilding {
  const floors = Math.max(1, Math.round(spec.floors));
  const groundFloorHeight = floors === 1 ? spec.height : clamp(spec.height - (floors - 1) * FLOOR_HEIGHT, 2.8, 4.2);
  const upperFloorHeight = FLOOR_HEIGHT;
  const eave = spec.height;
  const ridge = Math.max(spec.ridge, eave + 0.6);

  const width = spec.width;
  const depth = spec.depth;
  const bays = clamp(Math.round(width / BAY_WIDTH), 1, 10);
  const bayWidth = width / bays;

  const kind = frontageFor(spec);
  const recess = recessFor(kind);
  // Anchor the entrance to the pinned base edge (or to the explicit world
  // anchor when the integration spec provides one).
  const entrance = entranceLocalX(spec);
  const doorAt = clamp(entrance / Math.max(0.5, width), -0.5, 0.5);
  const signWidth = spec.features.includes('sign') ? Math.max(0, Math.min(width - 1.2, 5.2)) : 0;
  const wantsAwning = spec.style === 'cafe' || spec.features.includes('awning');
  const awning = wantsAwning ? { projection: 1.4, sag: 0.09 } : undefined;

  const pitched = spec.roof !== 'flat' && spec.roof !== 'terrace';
  const rise = pitched ? Math.max(0.4, ridge - eave) : Math.min(0.9, Math.max(0.4, ridge - eave));
  const pitch = clamp(Math.atan2(rise, Math.max(0.5, depth / 2)) * DEG, 15, 45);
  const grand = spec.style === 'landmark' || spec.style === 'corner-tower' || spec.style === 'cafe';
  const plain = spec.style === 'warehouse' || spec.style === 'workshop';
  const overhangX = grand ? 0.32 : plain ? 0.18 : 0.24;
  const dormers = clamp(spec.features.filter((f) => f === 'dormer').length, 0, 3);
  const terrace = spec.roof === 'terrace' || spec.features.includes('roof-terrace');
  const chimneyAt = pitched ? -0.35 + (fnv1a32(`${spec.id}:chimney`) % 701) / 1000 : undefined;

  const features: FeatureSpec[] = [];
  spec.features.forEach((feature, index) => {
    const mapped = featureFor(spec, feature, index);
    if (mapped) features.push(mapped);
  });

  return {
    id: spec.id,
    style: spec.style,
    floors,
    groundFloorHeight,
    upperFloorHeight,
    eave,
    ridge,
    footprint: { width, depth },
    front: { kind, recess, bays, bayWidth, doorAt, signWidth, awning },
    roofParams: { style: spec.roof, pitch, overhangX, overhangZ: 0.45, rise, dormers, chimneyAt, terrace },
    features,
    palette: spec.palette,
    accent: spec.accent,
    seed: fnv1a32(spec.id),
  };
}

/** World placement for a derived/derivable spec. Front follows `facing`. */
export function localPose(spec: BuildingSpec): { x: number; z: number; yaw: number } {
  const yaw = spec.facing === 0 ? 180 : spec.facing === 1 ? 90 : spec.facing === 2 ? 0 : -90;
  return { x: spec.x, z: spec.z, yaw };
}

/** Local x of the entrance anchor, from `spec.entrance` or the pinned edge fallback. */
function entranceLocalX(spec: BuildingSpec): number {
  if (spec.entrance) {
    const pose = localPose(spec);
    const dx = spec.entrance.x - pose.x;
    const dz = spec.entrance.z - pose.z;
    const rad = (pose.yaw * Math.PI) / 180;
    return dx * Math.cos(rad) - dz * Math.sin(rad);
  }
  const grown = spec.growth?.bays ?? 0;
  const baseWidth = Math.max(0.5, spec.width - grown * BAY_WIDTH);
  const fromEdge = Math.min(spec.width, clamp(Math.round(baseWidth * 0.28), 1.1, 2.2));
  return spec.grow === 'west' ? spec.width / 2 - fromEdge : -spec.width / 2 + fromEdge;
}

/**
 * Local entrance position: the inverse pose of `spec.entrance` when the
 * integration spec provides a world anchor, otherwise the anchored fallback on
 * the pinned edge. `z` for the fallback is the threshold plane.
 */
export function entranceLocal(spec: BuildingSpec): { x: number; z: number } {
  if (spec.entrance) {
    const pose = localPose(spec);
    const dx = spec.entrance.x - pose.x;
    const dz = spec.entrance.z - pose.z;
    const rad = (pose.yaw * Math.PI) / 180;
    return {
      x: dx * Math.cos(rad) - dz * Math.sin(rad),
      z: dx * Math.sin(rad) + dz * Math.cos(rad),
    };
  }
  const z = -Math.min(0.35, Math.max(0, recessFor(frontageFor(spec))));
  return { x: entranceLocalX(spec), z };
}

/** The integration anchor when present; otherwise the fallback rotated to world space. */
export function entranceWorld(spec: BuildingSpec): { x: number; z: number } {
  if (spec.entrance) return { x: spec.entrance.x, z: spec.entrance.z };
  const pose = localPose(spec);
  const local = entranceLocal(spec);
  const rad = (pose.yaw * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: spec.x + local.x * cos + local.z * sin,
    z: spec.z - local.x * sin + local.z * cos,
  };
}

/**
 * World extent of the frontage run and the axis it runs along. A rotated
 * footprint is not axis-aligned, so this returns the run interval rather than
 * pretending `width` still spans world x for every facing.
 */
export interface FootprintRun {
  readonly axis: 'x' | 'z';
  readonly runMin: number;
  readonly runMax: number;
}

export function footprintMinX(spec: BuildingSpec): FootprintRun {
  if (spec.facing === 0 || spec.facing === 2) {
    return { axis: 'x', runMin: spec.x - spec.width / 2, runMax: spec.x + spec.width / 2 };
  }
  return { axis: 'z', runMin: spec.z - spec.width / 2, runMax: spec.z + spec.width / 2 };
}

/**
 * Anchored frontage growth for the phase-2 proof. Delegates to the integration
 * hook, which pins the edge opposite `grow` (default east) and preserves the
 * entrance anchor. This is a convenience wrapper, not a competing growth type.
 */
export function growFrontageAnchored(spec: BuildingSpec, bays: number): BuildingSpec {
  return GROWTH.extendFrontage(spec, bays);
}

/** Tints structurally compatible with the C2 `cloneMaterials` argument. */
export function tintsFor(spec: BuildingSpec): Partial<Record<MaterialKey, { diffuse?: Rgb }>> {
  const palette = PALETTE_TINTS[spec.palette] ?? PALETTE_TINTS[0] ?? [0.9, 0.88, 0.8];
  const accent = ACCENT_TINTS[spec.accent] ?? ACCENT_TINTS[0] ?? [0.72, 0.32, 0.28];
  const mix = (toward: Rgb, amount: number): Rgb => [
    palette[0] + (toward[0] - palette[0]) * amount,
    palette[1] + (toward[1] - palette[1]) * amount,
    palette[2] + (toward[2] - palette[2]) * amount,
  ];
  return {
    plaster: { diffuse: [palette[0], palette[1], palette[2]] },
    stone: { diffuse: mix([0.96, 0.94, 0.9], 0.45) },
    paintedWood: { diffuse: [accent[0], accent[1], accent[2]] },
    cloth: { diffuse: [accent[0], accent[1], accent[2]] },
    // Deliberately absent: sign, glass, interior, roof keep one coherent family.
  };
}

/** How far a feature may project from `z = 0`; shared by the envelope and the kit. */
export function featureReach(kind: FeatureKind): number {
  switch (kind) {
    case 'awning':
      return 1.5;
    case 'balcony':
      return 1.0;
    case 'bayWindow':
      return 0.75;
    case 'shopRecess':
    case 'arcade':
      return 0.4;
    case 'flowerBox':
      return 0.45;
    case 'signBand':
    case 'shutter':
    case 'stringCourse':
    case 'vine':
    case 'stringLights':
      return 0.2;
  }
}

export interface AwningRun {
  /** Centre of the run on the local x axis. */
  readonly x: number;
  readonly width: number;
}

/**
 * Derived ground-awning runs. Width is `bays * bayWidth - 0.8` clamped to
 * 2..6 m per run; above 8 m the span becomes two runs with a 0.25 m gap.
 */
export function awningRuns(d: DerivedBuilding): readonly AwningRun[] {
  const awning = d.front.awning;
  if (!awning) return [];
  const raw = Math.max(0, d.front.bays * d.front.bayWidth - 0.8);
  const limit = Math.max(0.8, d.footprint.width - 0.4);
  const gap = 0.25;
  if (raw > 8) {
    const each = Math.min(6, (raw - gap) / 2, Math.max(0.8, (limit - gap) / 2));
    const offset = (each + gap) / 2;
    return [
      { x: -offset, width: each },
      { x: offset, width: each },
    ];
  }
  return [{ x: 0, width: Math.min(limit, Math.min(6, Math.max(2, raw))) }];
}

/** Proud wall details (sills, cornice, plinth, thresholds) stay inside this. */
const DETAIL_ALLOWANCE = 0.32;
/** Room reserved for a chimney stack, cap and pots above the ridge. */
const CHIMNEY_ALLOWANCE = 1.2;

/** Pure local-space envelope; assumes the building sits at the local origin. */
export function specEnvelope(spec: BuildingSpec): { min: Vec3; max: Vec3 } {
  const d = deriveBuilding(spec);
  const halfWidth = d.footprint.width / 2;
  const { overhangX, overhangZ } = d.roofParams;

  let frontReach = DETAIL_ALLOWANCE;
  if (d.front.awning) frontReach = Math.max(frontReach, d.front.awning.projection + DETAIL_ALLOWANCE);

  let xReach = halfWidth + Math.max(overhangX, DETAIL_ALLOWANCE);
  for (const run of awningRuns(d)) {
    xReach = Math.max(xReach, Math.abs(run.x) + run.width / 2 + DETAIL_ALLOWANCE);
  }
  for (const feature of d.features) {
    frontReach = Math.max(frontReach, featureReach(feature.kind));
  }

  // A flat roof with a terrace rail can be taller than a shallow ridge.
  const roofTop = Math.max(d.ridge, d.eave + (d.roofParams.terrace ? 1.6 : 0.7));
  const maxY = roofTop + (d.roofParams.chimneyAt !== undefined ? CHIMNEY_ALLOWANCE : 0.15);

  return {
    min: [-xReach, 0, -d.footprint.depth - overhangZ - DETAIL_ALLOWANCE],
    max: [xReach, maxY, Math.max(overhangZ + DETAIL_ALLOWANCE, frontReach)],
  };
}

/**
 * Validation for the DERIVED description only. This does not validate the
 * integration `BuildingSpec`; it exists so the kit can be tested independently.
 */
export function validateDerived(d: DerivedBuilding): readonly string[] {
  const errors: string[] = [];
  const fail = (message: string) => {
    errors.push(message);
  };

  if (typeof d.id !== 'string' || d.id.trim().length === 0) fail('id must be a non-empty string');
  if (!Number.isInteger(d.floors) || d.floors < 1) fail('floors must be an integer >= 1');
  if (!(d.footprint.width > 0)) fail('footprint.width must be > 0');
  if (!(d.footprint.depth > 0)) fail('footprint.depth must be > 0');
  if (!(d.groundFloorHeight >= 2)) fail('groundFloorHeight must be >= 2');
  if (!(d.upperFloorHeight >= 2)) fail('upperFloorHeight must be >= 2');
  if (!(d.ridge > d.eave)) fail('ridge must be greater than eave');
  if (!Number.isInteger(d.front.bays) || d.front.bays < 1 || d.front.bays > 10) {
    fail('front.bays must be an integer in 1..10');
  }
  if (!(d.front.bayWidth > 0)) fail('front.bayWidth must be > 0');
  if (!(d.front.doorAt >= -0.5 && d.front.doorAt <= 0.5)) fail('front.doorAt must be in -0.5..0.5');
  if (!(d.front.signWidth >= 0)) fail('front.signWidth must be >= 0');
  if (d.front.awning) {
    if (!(d.front.awning.projection >= 0.4 && d.front.awning.projection <= 2.2)) {
      fail('front.awning.projection must be in 0.4..2.2');
    }
    if (!(d.front.awning.sag >= 0 && d.front.awning.sag <= 0.25)) fail('front.awning.sag must be in 0..0.25');
  }
  if (!(d.roofParams.rise > 0)) fail('roofParams.rise must be > 0');
  if (!(d.roofParams.pitch >= 10 && d.roofParams.pitch <= 50)) fail('roofParams.pitch must be in 10..50');
  if (!(d.roofParams.overhangX >= 0 && d.roofParams.overhangX <= 1.5)) {
    fail('roofParams.overhangX must be in 0..1.5');
  }
  if (!(d.roofParams.overhangZ >= 0 && d.roofParams.overhangZ <= 1.5)) {
    fail('roofParams.overhangZ must be in 0..1.5');
  }
  if (!Number.isInteger(d.roofParams.dormers) || d.roofParams.dormers < 0) {
    fail('roofParams.dormers must be a non-negative integer');
  }
  if (d.roofParams.chimneyAt !== undefined && !(d.roofParams.chimneyAt >= -0.4 && d.roofParams.chimneyAt <= 0.4)) {
    fail('roofParams.chimneyAt must be in -0.4..0.4');
  }
  for (const feature of d.features) {
    if (!Number.isInteger(feature.floor) || feature.floor < 0 || feature.floor > d.floors - 1) {
      fail(`feature "${feature.kind}" floor is outside 0..${d.floors - 1}`);
    }
    if (!(feature.at >= -0.5 && feature.at <= 0.5)) fail(`feature "${feature.kind}" at must be in -0.5..0.5`);
    if (feature.width !== undefined && !(feature.width > 0)) fail(`feature "${feature.kind}" width must be > 0`);
  }

  return errors;
}
