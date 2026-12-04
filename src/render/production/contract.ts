/**
 * Production scene contract (C2 hybrid baseline).
 *
 * This module is the one shared vocabulary between the production
 * architecture, composition, and integration workstreams. It is pure data and
 * pure functions: type-only imports of the place vocabulary and of the kit's
 * `Box`/`MaterialId`. There is no PlayCanvas, DOM, randomness, or clock access
 * here, so every consumer and test can import it in isolation.
 *
 * Ownership: production integration owns this file. Consumers import it and
 * never edit it. Add a field here only through the integration owner.
 *
 * Headless builds must succeed before the parallel modules land, so nothing in
 * this file names a builder from `buildings/**` or `place/**`.
 */
import type { Box, MaterialId } from '../../core/kit';
import type { MaterialKey } from '../slice/cAssets';
import type { PlaceMassStyle, PlaceFacadeFeature, PlaceRoofStyle } from '../place/architecture/facadeKit';
import type {
  PlaceCanalPlan,
  PlaceCameraAnchor,
  PlaceGroundPlan,
  PlacePropSeed,
  PlaceRailwayPlan,
  PlaceVegetationSeed,
} from '../place/contract';

export type { Box, MaterialId, MaterialKey };
export type {
  PlaceCanalPlan,
  PlaceCameraAnchor,
  PlaceFacadeFeature,
  PlaceGroundPlan,
  PlaceMassStyle,
  PlacePropSeed,
  PlaceRailwayPlan,
  PlaceRoofStyle,
  PlaceVegetationSeed,
};

/** Storey height in metres; growth adds one storey at a time. */
export const FLOOR_HEIGHT = 2.8;

/** Structural bay width in metres; frontage growth adds one bay at a time. */
export const BAY_WIDTH = 2.8;

/** Stable façade palette names, in tint-table order. */
export const PALETTE_NAMES = [
  'warm-cream',
  'terracotta',
  'sage',
  'slate-blue',
  'warm-stone',
  'dusty-rose',
] as const;

/** Stable accent (fabric/awning/sign) names, in tint-table order. */
export const ACCENT_NAMES = [
  'dusty-red-awning',
  'deep-green-awning',
  'amber-canvas',
  'coral',
  'cream-canvas',
] as const;

/** Index into `PALETTE_TINTS`; the tables are fixed length. */
export type PaletteIndex = 0 | 1 | 2 | 3 | 4 | 5;
/** Index into `ACCENT_TINTS`; the tables are fixed length. */
export type AccentIndex = 0 | 1 | 2 | 3 | 4;

/**
 * Linear-ish albedo tints, one per palette name. Each channel is finite and in
 * the 0.4..1.0 band so a plaster clone never turns black, neon, or invisible.
 */
export const PALETTE_TINTS: readonly (readonly [number, number, number])[] = [
  [0.93, 0.88, 0.78], // warm-cream
  [0.82, 0.52, 0.42], // terracotta
  [0.66, 0.75, 0.64], // sage
  [0.56, 0.65, 0.74], // slate-blue
  [0.78, 0.74, 0.67], // warm-stone
  [0.83, 0.66, 0.64], // dusty-rose
];

/**
 * Linear-ish albedo tints for cloth/accent surfaces, one per accent name.
 *
 * Cloth is intentionally a darker band than plaster: every channel is finite
 * and in 0.25..1.0, so an awning stays dark and rich instead of washing pale.
 */
export const ACCENT_TINTS: readonly (readonly [number, number, number])[] = [
  [0.72, 0.32, 0.28], // dusty-red-awning
  [0.28, 0.42, 0.32], // deep-green-awning
  [0.9, 0.66, 0.3], // amber-canvas
  [0.9, 0.5, 0.42], // coral
  [0.93, 0.86, 0.72], // cream-canvas
];

/** The construction style of a building, including the two identity types. */
export type BuildingStyle = PlaceMassStyle | 'cafe' | 'apartment';

/** Direction a grown frontage extends toward; the opposite edge is pinned. */
export type GrowDirection = 'east' | 'west';

/**
 * One building in the place plan.
 *
 * Footprint is axis-aligned in world space; the façade front follows `facing`
 * (0 north / 1 east / 2 south / 3 west). `height` is the eave; `ridge` is the
 * planned peak, which a builder may overshoot by at most 0.25 m.
 */
export interface BuildingSpec {
  id: string;
  /** World footprint centre, x. */
  x: number;
  /** World footprint centre, z. */
  z: number;
  width: number;
  depth: number;
  /** Eave height in metres. */
  height: number;
  /** Planned ridge/peak height; builders may overshoot by <= 0.25 m. */
  ridge: number;
  /** Storeys including the ground floor. */
  floors: number;
  /** Front direction: 0 north, 1 east, 2 south, 3 west. */
  facing: 0 | 1 | 2 | 3;
  style: BuildingStyle;
  roof: PlaceRoofStyle;
  palette: PaletteIndex;
  accent: AccentIndex;
  features: readonly PlaceFacadeFeature[];
  /** Upper-mass setback from the front, 0..1.2 m. */
  setback: number;
  /** Reserved note site key, when the building was placed on a note site. */
  site?: string;
  /** Direction new frontage bays extend toward; the opposite edge is pinned. */
  grow?: GrowDirection;
  /** World-space ground entrance anchor on the frontage; growth must preserve it exactly. */
  entrance?: { x: number; z: number };
  /** Growth bookkeeping for a building that can extend. */
  growth?: GrowthState;
}

/**
 * One custom, world-space triangle mesh using a C2 material-family key.
 *
 * Boxes stay the right representation for simple axis-aligned parts. Smooth or
 * non-axis-aligned geometry (chamfers, sloped roof quads, cloth curvature,
 * cylinders) uses this seam instead, so the production architecture is not
 * forced into a voxel read.
 */
export interface BuiltMesh {
  /** Flat xyz triples in world space. */
  positions: number[];
  /** Flat xyz normals, same length as positions; omitted = renderer computes flat normals. */
  normals?: number[];
  /** Flat uv pairs, vertexCount * 2; omitted = renderer fills zeros. */
  uvs?: number[];
  /** Triangle indices into positions/3; length is a positive multiple of 3. */
  indices: number[];
  /** C2 material key (plaster, roof, glass, cloth, ...), not a MaterialId. */
  material: MaterialKey;
}

/**
 * A built building. At least one of `boxes` and `meshes` must be non-empty;
 * both may be present so a builder can mix simple parts with custom geometry.
 */
export interface BuiltBuilding {
  id: string;
  /** Simple axis-aligned parts. */
  boxes?: Box[];
  /** Smooth/custom parts: chamfers, sloped roofs, cloth, cylinders. */
  meshes?: BuiltMesh[];
  palette: PaletteIndex;
  accent: AccentIndex;
}

/**
 * Named problems with a custom mesh; `[]` means valid.
 *
 * Valid means: positions a positive multiple of 3, indices a positive multiple
 * of 3, normals the same length as positions when present, uvs `vertexCount*2`
 * when present, and every index in `[0, vertexCount)`.
 */
export function builtMeshProblems(mesh: BuiltMesh): string[] {
  const problems: string[] = [];
  const vertexCount = mesh.positions.length / 3;
  if (mesh.positions.length === 0 || mesh.positions.length % 3 !== 0) {
    problems.push('positions must be a positive multiple of 3');
  }
  if (mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) {
    problems.push('indices must be a positive multiple of 3');
  }
  if (mesh.normals !== undefined && mesh.normals.length !== mesh.positions.length) {
    problems.push('normals must have the same length as positions');
  }
  if (mesh.uvs !== undefined && mesh.uvs.length !== vertexCount * 2) {
    problems.push('uvs must be vertexCount * 2');
  }
  if (Number.isInteger(vertexCount) && vertexCount > 0) {
    for (const index of mesh.indices) {
      if (!Number.isInteger(index) || index < 0 || index >= vertexCount) {
        problems.push(`index ${index} is out of range [0, ${vertexCount})`);
        break;
      }
    }
  } else if (mesh.indices.length > 0) {
    problems.push('indices cannot index a mesh with no vertices');
  }
  return problems;
}

/** True when a built building carries renderable geometry. */
export function hasBuildingGeometry(built: BuiltBuilding): boolean {
  return (built.boxes?.length ?? 0) > 0 || (built.meshes?.length ?? 0) > 0;
}

/** How far a building has already grown from its base spec. */
export interface GrowthState {
  bays: number;
  storeys: number;
}

/** Pure growth hooks shared by the runtime and tests. */
export interface GrowthHooks {
  extendFrontage(spec: BuildingSpec, bays: number): BuildingSpec;
  addStoreys(spec: BuildingSpec, storeys: number): BuildingSpec;
}

/**
 * Deterministic growth. Neither hook mutates its input.
 *
 * Growth preserves the entrance anchor (`entrance`), the pinned ground
 * footprint edge (opposite `grow`), `facing`, `z`, `depth`, and `site`. New
 * bays extend toward `grow`; the builder must not re-center the entrance.
 * `addStoreys` changes only `height`, `ridge`, `floors`, and `growth.storeys`;
 * the footprint, entrance, and facing are unchanged.
 */
export const GROWTH: GrowthHooks = {
  extendFrontage(spec: BuildingSpec, bays: number): BuildingSpec {
    const added = Math.max(0, Math.round(bays) || 0);
    const growth = spec.growth ?? { bays: 0, storeys: 0 };
    const width = spec.width + added * BAY_WIDTH;
    // Pin the edge opposite the growth direction so the existing façade and
    // entrance never slide.
    const x =
      spec.grow === 'west'
        ? spec.x + spec.width / 2 - width / 2
        : spec.x - spec.width / 2 + width / 2;
    return {
      ...spec,
      x,
      width,
      entrance: spec.entrance === undefined ? undefined : { ...spec.entrance },
      features: [...spec.features],
      growth: { bays: growth.bays + added, storeys: growth.storeys },
    };
  },

  addStoreys(spec: BuildingSpec, storeys: number): BuildingSpec {
    const added = Math.max(0, Math.round(storeys) || 0);
    const growth = spec.growth ?? { bays: 0, storeys: 0 };
    return {
      ...spec,
      height: spec.height + added * FLOOR_HEIGHT,
      ridge: spec.ridge + added * FLOOR_HEIGHT,
      floors: spec.floors + added,
      entrance: spec.entrance === undefined ? undefined : { ...spec.entrance },
      features: [...spec.features],
      growth: { bays: growth.bays, storeys: growth.storeys + added },
    };
  },
};

/** Street kinds the integration layer can render (ground paving is separate). */
export type StreetKind = 'street' | 'lane' | 'sidewalk' | 'court' | 'plaza' | 'promenade';

/** A street/lane/promenade band as an axis-aligned world rectangle. */
export interface StreetSpec {
  id: string;
  kind: StreetKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Public-space kinds the composition can declare. */
export type PublicSpaceKind = 'pocket' | 'plaza' | 'court' | 'terrace';

/** A public space footprint, with an optional focal circle. */
export interface PublicSpaceSpec {
  id: string;
  kind: PublicSpaceKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  focus?: { x: number; z: number; radius: number };
}

/** A reserved plot a note can claim, in world coordinates. */
export interface SiteSpec {
  key: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  facing: 0 | 1 | 2 | 3;
  note: boolean;
}

/** Camera anchor ids the production page can jump to. */
export type AnchorId = 'gameplay' | 'topdown' | 'overview' | 'street' | 'plaza' | 'canal' | 'cafe' | 'apartment';

/** Orbit-rig camera anchor, angles in degrees. */
export interface CameraAnchor {
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
}

/** Anchor table; gameplay is always present so the page can boot. */
export type AnchorMap = Partial<Record<AnchorId, CameraAnchor>> & { gameplay: CameraAnchor };

/**
 * The whole district plan consumed by the production scene.
 *
 * `buildings` are the named frontage/identity masses; `background` is the
 * surrounding fabric. Both are grown and merged the same way.
 */
export interface PlacePlan {
  id: string;
  bounds: { x0: number; z0: number; x1: number; z1: number };
  buildings: BuildingSpec[];
  background: BuildingSpec[];
  streets: StreetSpec[];
  publicSpaces: PublicSpaceSpec[];
  sites: SiteSpec[];
  ground: PlaceGroundPlan;
  canal: PlaceCanalPlan;
  railway: PlaceRailwayPlan;
  props: PlacePropSeed[];
  vegetation: PlaceVegetationSeed[];
  anchors: AnchorMap;
}

/** A literal camera pose (eye/target in world space, degrees handled by fov). */
export interface CameraPose {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
  near: number;
  far: number;
}

/** The C2 gameplay camera: matched pose is how the production frame is compared. */
export const GAMEPLAY: CameraPose = {
  eye: [12.5, 4.6, 15.2],
  target: [0, 2.6, 0],
  fov: 42,
  near: 0.1,
  far: 200,
};

/** The C2 plan-check camera. */
export const TOPDOWN: CameraPose = {
  eye: [0, 40, 1.5],
  target: [0, 0, -1.5],
  fov: 35,
  near: 0.1,
  far: 200,
};

const DEG = 180 / Math.PI;

/**
 * Convert a literal pose to an orbit anchor.
 *
 * Inverse of the scene's eye reconstruction
 * `eye = target + distance * (sin(yaw)cos(pitch), sin(pitch), cos(yaw)cos(pitch))`,
 * so `anchorFromPose(GAMEPLAY)` round-trips to the C2 eye.
 */
export function anchorFromPose(pose: CameraPose): CameraAnchor {
  const dx = pose.eye[0] - pose.target[0];
  const dy = pose.eye[1] - pose.target[1];
  const dz = pose.eye[2] - pose.target[2];
  const ground = Math.hypot(dx, dz);
  return {
    target: [pose.target[0], pose.target[1], pose.target[2]],
    yaw: Math.atan2(dx, dz) * DEG,
    pitch: Math.atan2(dy, ground) * DEG,
    distance: Math.hypot(dx, dy, dz),
  };
}

/** Which plan builder the page should resolve. */
export type PlanSource = 'auto' | 'production' | 'place' | 'c2';

/** Render statistics reported on the canvas dataset and the page handle. */
export interface SceneStats {
  source: 'production' | 'place' | 'c2';
  buildings: number;
  boxes: number;
  /** Custom meshes built by the architecture workstream. */
  meshes: number;
  drawCalls: number;
  triangles: number;
  lights: number;
  /** Protected volumes the camera clearance policy is currently checking. */
  volumes: number;
  /** Protected volumes that belong to occupied note sites. */
  siteVolumes: number;
  /** True when the applied camera pose is clear of every protected volume. */
  poseClear: boolean;
  /** False when `?clearance=off` disabled the policy. */
  clearance: boolean;
}
