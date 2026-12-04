/**
 * C2 urban micro-slice contract.
 *
 * One café, two neighbours, a continuous frontage and a foreground public-space
 * fragment, rendered at a fixed review camera so the slice can be judged — and
 * extended — against the same frame. The three scene modules
 * (`lighting.ts`, `architecture.ts`, `environment.ts`) are written against these
 * exports and never against each other, so they land independently.
 *
 * These names and shapes are fixed: the other C2 workers import them directly.
 */
import type { Entity } from 'playcanvas';
import type { Stage } from '../../stage';
import type { BuiltSlice, MaterialKey, SliceBuilder, SliceMaterials } from '../cAssets';

/** The two review light states; they select the Stage `time` and the emissive tuning. */
export type SliceLight = 'neutral' | 'warm';

/**
 * The one review camera. WebGL2 at 1366x768 is the acceptance device.
 * Never change this to frame a nicer shot: matched poses are how C2 is compared.
 */
export const CAMERA = {
  eye: [12.5, 4.6, 15.2] as const,
  target: [0, 2.6, 0] as const,
  fov: 42,
  near: 0.1,
  far: 200,
} as const;

/**
 * Linear-ish albedo targets for the slice. Architecture picks a tint per
 * building from here instead of inventing a new palette, so the three façades
 * stay one street.
 */
export const PALETTE = {
  plasterCafe: [0.95, 0.9, 0.8] as const,
  plasterNeighbourA: [0.86, 0.7, 0.52] as const,
  plasterNeighbourB: [0.7, 0.79, 0.73] as const,
  stoneBase: [0.8, 0.77, 0.72] as const,
  paving: [0.8, 0.78, 0.75] as const,
  curb: [0.88, 0.85, 0.79] as const,
  canopyShadow: [0.6, 0.72, 0.55] as const,
  canopyLight: [1.12, 1.1, 0.72] as const,
  warmInterior: [1.0, 0.72, 0.42] as const,
} as const;

/**
 * World-space layout of the micro-slice, in metres.
 *
 * This is the agreed place plan (`C2/plan.md`): a primary street along the
 * frontage, a 2.6 m side lane, a service court behind it, and a public pocket on
 * the right corner. The façade line sits at `z = 0` and the street runs toward
 * +z (the camera). Keep new geometry inside these bounds: the shadow map and the
 * frame are fitted to them.
 */
export const LAYOUT = {
  groundY: 0.16,
  streetY: 0.02,
  cafe:    { x0: -3.5, x1: 3.5, z0: -4.5, z1: 0, eave: 6.4, ridge: 7.8 },
  left:    { x0: -12.5, x1: -3.9, z0: -5.2, z1: -0.3, eave: 7.8, ridge: 9.6 },
  right:   { x0: 7.0, x1: 13.5, z0: -6.0, z1: -0.8, eave: 4.9, ridge: 6.2 },
  street:  { x0: -22, x1: 7.0, z0: 2.6, z1: 6.8 },
  sidewalk:{ x0: -22, x1: 18, z0: 0, z1: 2.6 },
  lane:    { x0: 4.2, x1: 6.8, z0: -7.5, z1: 6.8 },
  court:   { x0: 4.2, x1: 9.5, z0: -7.5, z1: -4.5 },
  pocket:  { x0: 7.0, x1: 12.5, z0: 1.6, z1: 6.8 },
  cafeTerrace: { x0: -3.2, x1: 3.2, z0: 0.4, z1: 2.5 },
  pocketFocus: { x: 9.8, z: 3.8, radius: 1.5 },
  trees: [[-6.4, 1.9], [-14.8, 1.2], [9.5, 5.0], [11.6, 3.2], [7.8, -6.0]] as const,
  tables: [[-2.2, 1.6], [1.9, 1.9]] as const,
  lamps: [[-8.6, 2.2], [7.6, 2.0]] as const,
  bench: [9.0, 4.2] as const,
  background: [
    { x0: -17, x1: -6, z0: -12, z1: -6.2, eave: 8.5, ridge: 10.5 },
    { x0: -2, x1: 4.6, z0: -12, z1: -8.0, eave: 7.0, ridge: 8.6 },
    { x0: 9.5, x1: 17, z0: -12, z1: -6.5, eave: 6.5, ridge: 8.0 },
  ] as const,
  landmark: { x0: -26, x1: -18, z0: -38, z1: -30, height: 28 },
} as const;

/**
 * Top-down review camera used to check the plan itself (street hierarchy,
 * massing, prop anchors) before judging the gameplay frame. Same page, selected
 * with `?view=topdown`.
 */
export const TOPDOWN = {
  eye: [0, 40, 1.5] as const,
  target: [0, 0, -1.5] as const,
  fov: 35,
  near: 0.1,
  far: 200,
} as const;

/** Which review camera the page should use. */
export type ViewMode = 'gameplay' | 'topdown';

/**
 * Per-material overrides for a variant. Used for façade tints and for one-off
 * emissive tuning without cloning the whole material family by hand.
 */
export type MaterialTints = Partial<Record<MaterialKey, {
  diffuse?: readonly [number, number, number];
  emissive?: readonly [number, number, number];
  gloss?: number;
  emissiveIntensity?: number;
}>>;

/**
 * Props that come from B's curated CC0 set (Poly Pizza / Quaternius). C2 reuses
 * them read-only: geometry, scaling, and attribution stay owned by `bAssets.ts`
 * and `/tmp/opencode/visual-reset/feasibility-b-attribution.md`.
 */
export type C2AssetKey = 'tree' | 'lamp' | 'table' | 'chair';

/**
 * The loaded prop set. `clone(key)` returns an unplaced copy; environment.ts
 * owns orientation, scale-to-height, and standing it on the ground.
 */
export interface C2Assets {
  readonly loaded: boolean;
  clone(key: C2AssetKey): Entity;
}

/**
 * Everything a scene module is allowed to touch.
 *
 * `builder()` starts an empty merged-mesh builder; `variant()` forks the shared
 * material family for one building or prop group; `add()` merges a built slice
 * into the scene root and keeps the draw-call/triangle totals. `assets` is
 * `null` when the CC0 props could not be loaded, so a module must always keep a
 * procedural fallback path.
 */
export interface C2Context {
  stage: Stage;
  light: SliceLight;
  materials: SliceMaterials;
  root: Entity;
  assets: C2Assets | null;
  builder(): SliceBuilder;
  variant(tints: MaterialTints): SliceMaterials;
  add(built: BuiltSlice, name: string): Entity;
}

/** One scene module's entry point (`lighting.ts`, `architecture.ts`, `environment.ts`). */
export type C2Build = (ctx: C2Context) => void;

/**
 * Hooks the slice exposes for later growth (more frontage bays, more storeys).
 * A no-op today: the slice is a fixed micro-slice, not a generated block.
 */
export interface GrowthHooks {
  extendFrontage(ctx: C2Context, bays: number): void;
  addStoreys(ctx: C2Context, side: 'left' | 'right', floors: number): void;
}

export const GROWTH: GrowthHooks = { extendFrontage() {}, addStoreys() {} };
