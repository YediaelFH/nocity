/**
 * Production district scene (`?city2`), the C2 hybrid baseline.
 *
 * `source=production` uses the static production seam: `buildIntegratedPlacePlan()`
 * and `buildBuilding()` from `./place` and `./buildings`, the production ground
 * meshes, C2 props, and the C2 material/lighting stack. There is no legacy
 * fallback: a production failure surfaces instead of rendering the place stack.
 *
 * `source=place` is the before-state and loads the legacy composition lazily, so
 * the production path never executes it. `source=c2` is intercepted in
 * `index.ts` and mounts the C2 slice directly.
 *
 * Camera clearance (`cameraClearance.ts`) is wired only here.
 */
import { BoundingBox, Color, Entity, StandardMaterial, Vec3 } from 'playcanvas';
import type { Material, MeshInstance } from 'playcanvas';
import type { Box } from '../../core/kit';
import { boxesToEntity } from '../boxMesh';
import { CameraRig } from '../cameraRig';
import type { CameraState } from '../cameraRig';
import { PLATE } from '../layout';
import { placeOnGround } from '../slice/bAssets';
import { loadC2Assets } from '../slice/c2/assets';
import type { C2AssetKey } from '../slice/c2/contract';
import { buildBuilding } from './buildings';
import { buildPlacedLandmark } from './buildings/landmark';
import { buildProductionGround } from './place';
import { buildIntegratedPlacePlan } from './place/district';
import { composeOuterDistrict } from './integration/context';
import { noteBuildingSpec } from './place/noteSites';
import type { NotePlacement } from './place/noteSites';
import { pickKnowledgeThread } from '../cityProjection';
import type { KnowledgeCandidate, SceneAabb } from '../cityProjection';
import { Stage } from '../stage';
import type { SliceLight } from '../slice/c2/contract';
import { GAMEPLAY, TOPDOWN, anchorFromPose } from './contract';
import type { BuildingSpec, BuiltMesh, CameraAnchor, MaterialKey, PlanSource, SceneStats, SiteSpec } from './contract';
import {
  clearanceOptions,
  collectProtectedVolumes,
  poseIsClear,
  resolveExteriorPose,
  stateFromAnchor,
} from './integration/clearance';
import type { ProtectedVolume, ResolvedExteriorPose } from './integration/clearance';
import { applyProductionLighting } from './integration/lighting';
import { buildCanal, buildRailway } from './integration/canal';
import { buildDesignGround } from './integration/designGround';
import { buildBaseTerrain } from './integration/terrain';
import { buildDressingMeshes, dressingCanopies } from './integration/dressing';
import { buildRailwayMeshes, railwayProtection } from './integration/railway';
import { createProductionMaterials, designSurface, groundSurfaceFor, surfaceFor } from './integration/materials';
import { buildBackdropEnclosure, createProductionWarmSkyMaterial, usesProductionWarmBackdrop } from './integration/sky';
import { createWaterReflection, waterFlagFrom } from './integration/reflection';
import type { WaterReflection } from './integration/reflection';
import { createProductionWaterMaterial, usesProductionWater } from './integration/water';
import { meshesToEntity } from './integration/meshes';
import { NOTE_CUE_COLOR, NOTE_CUE_DURATION, noteCueStrength } from './noteCue';
import { resolveC2Plan } from './integration/plan';
import type { ResolvedPlan } from './integration/plan';
import { buildPracticalGlowMeshes, createPracticalGlowMaterial } from './integration/practicalGlow';
import { applyCandidateHorizonFog, candidateHorizonRgb } from './integration/previewAtmosphere';
import { buildSkylineCardMeshes, createSkylineCardMaterial, skylineCardPixels } from './integration/skylineCards';
import { candidateAtmosphereFrom } from './sceneAtmosphere';
import { applyProductionPreset, readProductionRenderSettings, summarizePreset } from './performance/presets';
import type { AppliedPresetSettings, ProductionPreset, ProductionRenderSettings } from './performance/presets';

export interface ProductionSceneOptions {
  source?: PlanSource;
  light: SliceLight;
  view?: 'gameplay' | 'topdown';
  /** `?clearance=off` switch; defaults to on. */
  clearance?: boolean;
  /** Reversible `?preset=` preview; `undefined` keeps the shipped rendering. */
  preset?: ProductionPreset;
  /** Initial note placements, built in place of their ambient masses. */
  notes?: readonly NotePlacement[];
  /**
   * Treats a missing `?art=` as `art=blue-hour`, so the main page opens in the
   * blue-hour look. Any explicit `art` value (for example `art=none`) wins.
   */
  blueHourByDefault?: boolean;
  /** Disables user orbit; drag pans and wheel zooms only. Anchors still apply. */
  lockRotation?: boolean;
  /**
   * Enables canvas tap picking. When absent no pointer listeners are added and
   * scene geometry, stats and behaviour are unchanged.
   */
  onPickThread?: (threadId: string) => void;
}

/**
 * Outcome of applying a committed note stage to an already hosted note.
 *
 * `updated` swapped in the rebuilt mesh, `unchanged` found the bound stage
 * already current, `failed` kept the previous mesh because the rebuild or the
 * swap failed, and `unplaced` has no hosted note for that thread.
 */
export type NoteEvolutionResult = 'updated' | 'unchanged' | 'failed' | 'unplaced';

export interface ProductionSceneHandle {
  readonly deviceType: string;
  readonly source: 'production' | 'place' | 'c2';
  ready: Promise<void>;
  dispose(): void;
  showAnchor(id: string): Promise<void>;
  /**
   * Review-only: apply an arbitrary orbit pose through the same clearance guard
   * as `showAnchor`. Named anchors and the primary route are never touched.
   */
  setReviewPose(pose: CameraAnchor): Promise<void>;
  cameraState(): CameraAnchor;
  anchors(): string[];
  stats(): SceneStats;
  protectedVolumes(): readonly ProtectedVolume[];
  isExteriorPoseClear(): boolean;
  clearance(): { enabled: boolean; volumes: number; clear: boolean; adjusted: boolean };
  /** Applied preview preset and its live render settings, or `null` when unflagged. */
  presetState(): { readonly id: string; readonly settings: ProductionRenderSettings } | null;
  /** Live render settings regardless of flag, for unflagged parity verification. */
  renderSettings(): ProductionRenderSettings;
  publishOccupiedSite(site: SiteSpec): Promise<boolean>;
  /**
   * Build one committed note in place of its ambient mass without rebuilding
   * the scene. Returns false when the thread or site is already placed, the
   * build produced nothing, or the detached entity could not be installed.
   */
  addNote(placement: NotePlacement): boolean;
  /**
   * Rebuild one already hosted note on its bound site when its growth stage
   * changed. The new mesh is built before the old one is swapped out, so a
   * failed rebuild keeps the previous visible building, pick bounds and
   * protected volume.
   */
  updateNote(placement: NotePlacement): NoteEvolutionResult;
  /**
   * Starts the bounded one-shot acknowledgement cue on a hosted note.
   *
   * The cue is a temporary warm emissive tint over per-instance material
   * clones; it fades out by `NOTE_CUE_DURATION` in the existing frame loop,
   * restores the original materials, and never moves the building, changes its
   * geometry, or mutates a shared material. Returns false and does nothing when
   * the thread has no hosted note, the scene is disposed, or the note has no
   * emissive-capable mesh.
   */
  acknowledgeNote(threadId: string): boolean;
  /** Number of committed note buildings currently hosted by the scene. */
  noteCount(): number;
}

// ---------------------------------------------------------------------------
// Camera helpers
// ---------------------------------------------------------------------------

/** Eye position of an orbit anchor; exact inverse of `anchorFromPose`. */
function eyeFor(anchor: CameraAnchor): Vec3 {
  const DEG = Math.PI / 180;
  const yaw = anchor.yaw * DEG;
  const pitch = anchor.pitch * DEG;
  const horizontal = anchor.distance * Math.cos(pitch);
  return new Vec3(
    anchor.target[0] + horizontal * Math.sin(yaw),
    anchor.target[1] + anchor.distance * Math.sin(pitch),
    anchor.target[2] + horizontal * Math.cos(yaw),
  );
}

function cloneAnchor(anchor: CameraAnchor): CameraAnchor {
  return {
    target: [anchor.target[0], anchor.target[1], anchor.target[2]],
    yaw: anchor.yaw,
    pitch: anchor.pitch,
    distance: anchor.distance,
  };
}

/** Orbit-rig state for an anchor; the rig and `eyeFor` share one convention. */
export function rigStateFor(anchor: CameraAnchor): CameraState {
  return {
    target: new Vec3(anchor.target[0], anchor.target[1], anchor.target[2]),
    yaw: anchor.yaw,
    pitch: anchor.pitch,
    distance: anchor.distance,
  };
}

/** Anchor for an orbit-rig state; inverse of `rigStateFor`. */
export function anchorFromRig(state: CameraState): CameraAnchor {
  return {
    target: [state.target.x, state.target.y, state.target.z],
    yaw: state.yaw,
    pitch: state.pitch,
    distance: state.distance,
  };
}

function sameAnchor(a: CameraAnchor, b: CameraAnchor): boolean {
  const eps = 1e-4;
  return (
    Math.abs(a.target[0] - b.target[0]) < eps &&
    Math.abs(a.target[1] - b.target[1]) < eps &&
    Math.abs(a.target[2] - b.target[2]) < eps &&
    Math.abs(a.yaw - b.yaw) < eps &&
    Math.abs(a.pitch - b.pitch) < eps &&
    Math.abs(a.distance - b.distance) < eps
  );
}

function fovFor(view: 'gameplay' | 'topdown'): number {
  return view === 'topdown' ? TOPDOWN.fov : GAMEPLAY.fov;
}

/**
 * Static sky/overlay geometry is excluded from the sun shadow pass.
 *
 * Uses the current `castShadows`/`receiveShadows` instance flags (the singular
 * `castShadow`/`receiveShadow` properties are deprecated forwarding setters).
 */
function disableMeshShadows(entity: Entity): void {
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) {
      instance.castShadows = false;
      instance.receiveShadows = false;
    }
  }
}

function clearColorFor(light: SliceLight): Color {
  return light === 'warm' ? new Color(0.47, 0.42, 0.55) : new Color(0.6, 0.68, 0.76);
}

/**
 * Player-facing opening proposal for the composed production place.
 *
 * A scene-level anchor, not a plan pose: it is reached only through
 * `showAnchor('opening')`/`anchors()`, goes through the same clearance guard as
 * every named anchor, and renders with the gameplay fov (42°). The matched
 * `gameplay` pose, the plan anchor table, the initial pose and the comparison
 * sources stay exactly as before. Exposed for the guarded 5.25 view controls.
 */
const PRODUCTION_OPENING: CameraAnchor = anchorFromPose({
  eye: [17, 11, 22],
  target: [0, 2.2, -4],
  fov: GAMEPLAY.fov,
  near: GAMEPLAY.near,
  far: GAMEPLAY.far,
});

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

interface StatsTally {
  drawCalls: number;
  triangles: number;
}

/** Draw calls and triangles of every render component under `root`. */
function tallyRender(root: Entity): StatsTally {
  let drawCalls = 0;
  let triangles = 0;
  for (const render of root.findComponents('render')) {
    for (const instance of render.meshInstances) {
      drawCalls += 1;
      const mesh = instance.mesh;
      if (!mesh) continue;
      for (const primitive of mesh.primitive ?? []) triangles += Math.floor((primitive.count ?? 0) / 3);
    }
  }
  return { drawCalls, triangles };
}

/** World-space pick/occlusion bounds for one building spec on the paving plate. */
function sceneAabbFor(spec: BuildingSpec): SceneAabb {
  return {
    minX: spec.x - spec.width / 2,
    maxX: spec.x + spec.width / 2,
    minZ: spec.z - spec.depth / 2,
    maxZ: spec.z + spec.depth / 2,
    minY: 0,
    maxY: PLATE + Math.max(spec.height, spec.ridge),
  };
}

/**
 * World-space bounds of an installed building entity.
 *
 * The render mesh instances already carry the plate lift and any entity
 * transform, so this is the actual built geometry rather than the template
 * footprint. Returns null when no renderable mesh was installed.
 */
function entityWorldBounds(entity: Entity): BoundingBox | null {
  let bounds: BoundingBox | null = null;
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) {
      if (instance.mesh === null) continue;
      const aabb = instance.aabb;
      if (bounds === null) bounds = aabb.clone();
      else bounds.add(aabb);
    }
  }
  return bounds;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export async function createProductionScene(
  canvas: HTMLCanvasElement,
  options: ProductionSceneOptions,
): Promise<ProductionSceneHandle> {
  const light = options.light;
  const view = options.view ?? 'gameplay';
  const clearanceEnabled = options.clearance !== false;
  // Read in the scene so both the `?city2` preview and the `?city2&live` route
  // honour it without touching `main.ts` routing. Absent or `off` keeps the
  // shipped water material byte-for-byte.
  const params = new URLSearchParams(window.location.search);
  const waterReflects = waterFlagFrom(params) === 'reflect';

  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });

  // Apply the reversible preview before anything is published as ready. It
  // writes render knobs only; plan, poses, and authored lights are untouched.
  const appliedPreset: AppliedPresetSettings | null =
    options.preset === undefined ? null : applyProductionPreset(stage, options.preset);
  if (appliedPreset !== null && options.preset !== undefined) {
    console.info(
      `city2: preview preset ${summarizePreset(options.preset)} (pooled budget ${appliedPreset.realLights})`,
    );
  }

  const requested = options.source ?? 'auto';
  let resolved: ResolvedPlan;
  // Grouped perimeter geometry from the outer composition; production only.
  // Comparison sources keep the original scene-level context rows.
  let outerContextMeshes: readonly BuiltMesh[] = [];
  if (requested === 'place') {
    // Before-state only; loaded lazily so production never executes it.
    const { resolvePlacePlan } = await import('./integration/legacyPlace');
    resolved = resolvePlacePlan();
  } else if (requested === 'c2') {
    resolved = resolveC2Plan();
  } else {
    // Production and auto are the static integrated seam. A throw surfaces;
    // there is no catch-to-place and no legacy building fallback. The outer
    // composition replaces only the ambient railway and is applied before any
    // clearance volume is collected, so protection follows the actual deck.
    const composed = composeOuterDistrict(buildIntegratedPlacePlan());
    resolved = { source: 'production', plan: composed.plan, legacy: null };
    outerContextMeshes = composed.meshes;
  }
  const plan = resolved.plan;
  // New integrated content (tower, rail, dressing) is production-only; the
  // comparison sources keep their existing plan and fallback rendering.
  const integrated = resolved.source === 'production';
  console.info(`city2: plan source "${resolved.source}"`);
  // `?art=blue-hour` is a production-only, per-scene study. It is strictly
  // opt-in, an applied review preset or the existing `?water=reflect` path wins
  // in combinations, and the live route (which never passes a preset) opts in
  // through the same resolved source.
  const atmosphereSearch =
    options.blueHourByDefault === true && !params.has('art')
      ? `${window.location.search}${window.location.search === '' ? '?' : '&'}art=blue-hour`
      : window.location.search;
  const candidateAtmosphere = candidateAtmosphereFrom(
    atmosphereSearch,
    resolved.source,
    appliedPreset !== null,
    waterReflects,
  );
  const blueHour = candidateAtmosphere.blueHour;
  // `?atlas=on` only inside the study; the atlas chunk is dynamically imported
  // below so neither the default route nor the no-atlas study fetches it.
  const atlasRequested = candidateAtmosphere.atlas;
  // Scene-level selectable anchors that never enter the plan's matched pose
  // table. Empty for comparison sources, so their route is unchanged.
  const sceneAnchors: Readonly<Record<string, CameraAnchor>> = integrated
    ? { opening: PRODUCTION_OPENING }
    : {};

  let volumes: ProtectedVolume[] = clearanceEnabled ? collectProtectedVolumes(plan) : [];
  // The raised deck/train and its pier solids join the policy before the first
  // published pose, so clearance already knows about the new railway.
  if (clearanceEnabled && integrated) {
    volumes = [...volumes, ...railwayProtection(plan)];
  }
  const nearClip = stage.camera.camera?.nearClip ?? 0.5;
  const motionOptions = clearanceOptions(canvas, () => fovFor(view), nearClip);
  let clearanceAdjusted = false;

  const pose = view === 'topdown' ? TOPDOWN : GAMEPLAY;
  // The locked main page opens on the composed Home view (the opening anchor).
  let currentAnchor =
    options.lockRotation === true && integrated && view === 'gameplay'
      ? cloneAnchor(PRODUCTION_OPENING)
      : anchorFromPose(pose);
  let currentView: 'gameplay' | 'topdown' = view;
  /** Loaded C2 tree instances, hidden per anchor when they block the eye. */
  let trees: { entity: Entity; x: number; z: number }[] = [];

  const fallbackAnchors = (): (CameraAnchor | undefined)[] => [
    plan.anchors.overview,
    plan.anchors.street,
    plan.anchors.gameplay,
  ];

  /**
   * Free orbit, pan and zoom camera; created once the scene is assembled. An
   * anchor jump re-seeds it so anchor buttons and free motion never fight.
   */
  let rig: CameraRig | null = null;

  const applyAnchor = (anchor: CameraAnchor, anchorView: 'gameplay' | 'topdown'): void => {
    const eye = eyeFor(anchor);
    stage.camera.setPosition(eye);
    stage.camera.lookAt(new Vec3(anchor.target[0], anchor.target[1], anchor.target[2]));
    const camera = stage.camera.camera;
    if (camera) {
      camera.fov = fovFor(anchorView);
      camera.nearClip = 0.1;
      camera.farClip = 200;
      camera.clearColor = clearColorFor(light);
    }
    stage.setFocus({ x: anchor.target[0], y: anchor.target[1], z: anchor.target[2] }, anchor.distance);
    stage.markViewChanged();
    // Per-anchor canopy keep-out: a tree closer than 15 m to this eye is hidden.
    for (const tree of trees) {
      tree.entity.enabled = Math.hypot(tree.x - eye.x, tree.z - eye.z) >= 15;
    }
    currentAnchor = cloneAnchor(anchor);
    currentView = anchorView;
    rig?.setPose(rigStateFor(anchor));
  };

  const guard = (desired: CameraAnchor): ResolvedExteriorPose => {
    if (!clearanceEnabled) return { anchor: cloneAnchor(desired), adjusted: false };
    return resolveExteriorPose(currentAnchor, desired, volumes, motionOptions, fallbackAnchors());
  };

  /**
   * Keep the current pose usable after a note volume changed. This is the same
   * repair `publishOccupiedSite` uses, not a new camera policy: only when the
   * published pose is now inside a protected volume does it resolve to a clear
   * exterior pose.
   */
  const ensureCurrentPoseClear = (reason: string): void => {
    if (!clearanceEnabled) return;
    if (poseIsClear(stateFromAnchor(currentAnchor), volumes, motionOptions)) return;
    const repaired = resolveExteriorPose(currentAnchor, currentAnchor, volumes, motionOptions, fallbackAnchors());
    if (repaired.adjusted) {
      clearanceAdjusted = true;
      console.info(`city2: ${reason} moved the camera (blocked by ${repaired.blockedBy ?? 'unknown volume'})`);
    }
    applyAnchor(repaired.anchor, currentView);
  };

  // Initial pose. A blocked start is resolved before it is ever published.
  {
    const attempted = cloneAnchor(currentAnchor);
    const resolvedPose = guard(attempted);
    if (resolvedPose.adjusted) {
      clearanceAdjusted = true;
      console.info(
        `city2: initial pose adjusted by clearance (blocked by ${resolvedPose.blockedBy ?? 'unknown volume'})`,
      );
    }
    applyAnchor(resolvedPose.anchor, view);
  }

  const sharedSky = stage.app.root.findByName('sky');
  if (sharedSky) sharedSky.enabled = false;
  const skyLayer = stage.app.scene.layers.getLayerByName('Skybox');
  if (skyLayer) skyLayer.enabled = false;

  // Reversible atmosphere candidate: horizon-matched linear fog, volumetric fog
  // off. It re-asserts after the Stage environment pass and allocates nothing.
  // Only the opt-in study registers it; every unflagged route is untouched.
  // Horizon fog melts the outer fabric into the sky in every production light,
  // so the city edge reads as continuing rather than ending in bare boxes.
  if (integrated) applyCandidateHorizonFog(stage, light);

  const materials = createProductionMaterials(stage, light);
  const root = new Entity('production');
  stage.app.root.addChild(root);
  // The resolved source (never the requested `auto`) decides whether the
  // production-only dusk balance applies; `place`/`c2` keep the C2 treatment.
  // `blueHour` is the optional study refinement of the warm production balance.
  applyProductionLighting(stage, root, materials, light, plan, resolved.source, blueHour);

  let buildingCount = 0;
  let meshCount = 0;
  let boxCount = 0;

  // Optional scene-owned environment atlas. The dynamic import keeps the
  // checked-in atlas data out of every default and no-atlas chunk, so neither
  // the unflagged preview nor the no-atlas study fetches it. A blocked import,
  // rejected texture or unsupported environment keeps the playable no-atlas
  // blue-hour path, and the returned handle is the only disposer.
  let disposeCandidateAtlas: (() => void) | null = null;
  let atlasAttached = false;
  if (atlasRequested) {
    try {
      const { attachCandidateEnvironmentAtlas } = await import('./integration/environmentAtlas');
      const result = attachCandidateEnvironmentAtlas(stage, light);
      if (result.status === 'attached') {
        disposeCandidateAtlas = () => result.dispose();
        atlasAttached = true;
        console.info('city2: candidate environment atlas attached (?atlas=on)');
      } else {
        console.info(
          `city2: candidate environment atlas unavailable (${result.reason}); keeping no-atlas blue-hour`,
        );
      }
    } catch (error) {
      console.warn(`city2: candidate environment atlas failed; keeping no-atlas blue-hour: ${String(error)}`);
    }
  }
  // Candidate surface responses are passed explicitly and only under the study;
  // omitted options keep the shipped materials byte-for-byte.
  const pavingOptions = blueHour ? { response: 'candidate' as const } : {};
  const waterOptions = blueHour ? ({ response: 'candidate' as const, atlas: atlasAttached }) : {};

  // --- base plate: muted warm-grey apron under the whole district -----------
  // Production cuts the apron around the actual bent canal so the sunken water
  // is not overlaid by ground. The comparison sources keep the original single
  // box byte-for-byte.
  try {
    if (integrated) {
      const terrain = buildBaseTerrain(plan);
      const entity = meshesToEntity(
        stage.device,
        terrain,
        () => designSurface('apron', materials, pavingOptions),
        'ground-base',
      );
      if (entity.drawCalls > 0) root.addChild(entity.entity);
      boxCount += 1;
    } else {
      const { x0, z0, x1, z1 } = plan.bounds;
      const base: Box = {
        x: (x0 + x1) / 2,
        y: -0.325,
        z: (z0 + z1) / 2,
        w: x1 - x0 + 160,
        h: 0.55,
        d: z1 - z0 + 160,
        material: 'stone',
      };
      root.addChild(boxesToEntity(stage.device, [base], () => designSurface('apron', materials), 'ground-base'));
      boxCount += 1;
    }
  } catch (error) {
    // A fatal creation failure must not leave the candidate atlas owned by a
    // scene that will never be disposed through the returned handle.
    disposeCandidateAtlas?.();
    disposeCandidateAtlas = null;
    throw error;
  }

  // Water reflection is opt-in per scene. The material, the surfaces it binds,
  // and the sky enclosure are collected here so the mirror pass can be wired
  // only after every mesh exists.
  let waterMaterial: StandardMaterial | null = null;
  const waterSurfaceEntities: Entity[] = [];
  let skyEnclosureEntity: Entity | null = null;

  // --- production ground meshes (paving, kerbs, drains) ----------------------
  try {
    const groundMeshes = buildProductionGround(plan);
    if (groundMeshes.length > 0) {
      const ground = meshesToEntity(stage.device, groundMeshes, groundSurfaceFor(materials, pavingOptions), 'ground');
      if (ground.drawCalls > 0) root.addChild(ground.entity);
    }
    // C2 canal and ambient railway (never through the café frontage). Crossing
    // lips and portal trim are additive and integrated-production-only; the
    // comparison sources keep the pre-detail geometry byte-for-byte.
    const canal = buildCanal(plan, { crossingDetail: integrated });
    // The sunken channel and the fountain basin need a surface response of their
    // own. Production binds one scene-owned material; comparison sources keep
    // the shared C2 `water` material byte-for-byte.
    const productionWater = usesProductionWater(resolved.source);
    const water = productionWater ? createProductionWaterMaterial(stage.device, light, waterOptions) : materials.water;
    if (productionWater) waterMaterial = water;
    const canalLookup = (key: MaterialKey) =>
      key === 'water' ? water : key === 'asphalt' ? materials.asphalt : materials.stone;
    for (const [name, meshes] of [
      ['canal-stone', canal.stone],
      ['canal-water', canal.water],
    ] as const) {
      if (meshes.length === 0) continue;
      const entity = meshesToEntity(stage.device, meshes, canalLookup, name);
      if (entity.drawCalls > 0) {
        root.addChild(entity.entity);
        if (name === 'canal-water') waterSurfaceEntities.push(entity.entity);
      }
    }
    // The integrated railway is a supported raised deck with rails, piers and a
    // static train. Its metal/roof/window materials resolve to the shared C2
    // family; comparison sources keep the legacy ambient railway stub.
    const railwayMeshes = integrated ? buildRailwayMeshes(plan) : buildRailway(plan);
    if (railwayMeshes.length > 0) {
      const entity = meshesToEntity(
        stage.device,
        railwayMeshes,
        (key: MaterialKey) => materials[key] ?? materials.stone,
        'railway',
      );
      if (entity.drawCalls > 0) root.addChild(entity.entity);
    }

    // Scene-level design: raised rooms, street curbs, paving overlay bands.
    for (const group of buildDesignGround(plan)) {
      const lookup =
        group.surface === 'water'
          ? () => water
          : group.surface === 'room' || group.surface === 'warmJoints' || group.surface === 'coolJoints'
            ? () => designSurface(group.surface as 'room' | 'warmJoints' | 'coolJoints', materials, pavingOptions)
            : () => materials.stone;
      const entity = meshesToEntity(stage.device, group.meshes, lookup, group.name);
      if (entity.drawCalls > 0) {
        root.addChild(entity.entity);
        if (group.surface === 'water') waterSurfaceEntities.push(entity.entity);
      }
    }
  } catch (error) {
    console.error(`city2: ground build failed: ${String(error)}`);
  }

  // --- C2 gradient sky enclosure (clear colour is fallback only) ------------
  try {
    const sky = buildBackdropEnclosure();
    // Production warm gets one scene-owned, horizontally uniform gradient so
    // the enclosure corners cannot show a join. Neutral and the comparison
    // sources keep the shared C2 backdrop material unchanged.
    const backdrop = usesProductionWarmBackdrop(light, resolved.source)
      ? createProductionWarmSkyMaterial(stage.device)
      : materials.backdrop;
    const entity = meshesToEntity(stage.device, sky, () => backdrop, 'sky-enclosure');
    if (entity.drawCalls > 0) {
      root.addChild(entity.entity);
      skyEnclosureEntity = entity.entity;
    }
  } catch (error) {
    console.error(`city2: sky enclosure failed: ${String(error)}`);
  }

  // --- candidate skyline cards (blue-hour study only) -----------------------
  // Two alpha-tested silhouette layers sit just inside the sky enclosure. Every
  // quad uses the `backdrop` material key, so each layer binds its own
  // scene-owned card material with a custom resolver instead of the shared
  // material table. The cards are static unlit overlays and never join the sun
  // shadow pass. Their furthest corner is about 146 m from the candidate review
  // eyes (Opening, Overview, Street, topdown), inside the 200 m clamp.
  if (integrated && blueHour) {
    try {
      const cards = buildSkylineCardMeshes();
      for (const layer of ['city', 'hills'] as const) {
        const pixels = skylineCardPixels(layer, light, candidateHorizonRgb(light));
        const material = createSkylineCardMaterial(
          stage.device,
          pixels,
          `city2-production-skyline-cards-${layer}`,
        );
        const entity = meshesToEntity(stage.device, cards[layer], () => material, `skyline-cards-${layer}`);
        if (entity.drawCalls > 0) {
          disableMeshShadows(entity.entity);
          root.addChild(entity.entity);
        }
      }
    } catch (error) {
      console.error(`city2: skyline cards failed: ${String(error)}`);
    }
  }

  // --- candidate practical glow (warm blue-hour study only) -----------------
  // One additive unlit overlay for the lamp pools, storefront spills and canal
  // streaks. The baked mesh uses the `bulb` key; the custom resolver binds the
  // one scene-owned glow material. It never joins the sun shadow pass.
  if (integrated && blueHour && light === 'warm') {
    try {
      const meshes = buildPracticalGlowMeshes(plan);
      const material = createPracticalGlowMaterial(stage.device);
      const entity = meshesToEntity(stage.device, meshes, () => material, 'practical-glow');
      if (entity.drawCalls > 0) {
        disableMeshShadows(entity.entity);
        root.addChild(entity.entity);
      }
    } catch (error) {
      console.error(`city2: practical glow failed: ${String(error)}`);
    }
  }

  // --- buildings: smooth production meshes, no box fallback ------------------
  const initialNotes = options.notes ?? [];
  // Ambient masses replaced by an initial note are never built at all.
  const occupiedMassIds = new Set(initialNotes.map((placement) => placement.massId));
  const noteViews = new Map<string, SceneAabb>();
  // Ownership per hosted thread: the visible entity and the built mesh count so
  // a stage swap can retire the old resources and keep stats exact.
  const noteEntities = new Map<string, Entity>();
  const notePlacements = new Map<string, NotePlacement>();
  const noteMeshCounts = new Map<string, number>();
  const placedSiteKeys = new Set<string>();

  const buildOne = (spec: Parameters<typeof buildBuilding>[0]): void => {
    if (occupiedMassIds.has(spec.id)) return;
    try {
      // `buildBuilding` has no landmark style, so the authored tower is built
      // through its own world-centred seam. Its mesh is already lifted by the
      // plate, so no scene transform is applied (a generic setPosition would
      // double-lift it), and its exact AABB replaces the plan-only volume.
      if (spec.id === 'nocity-tower') {
        const placed = buildPlacedLandmark(spec, PLATE);
        const meshes = placed.built.meshes ?? [];
        if (meshes.length === 0) {
          console.error(`city2: building "${spec.id}" returned 0 meshes; skipped`);
          return;
        }
        const builtEntity = meshesToEntity(
          stage.device,
          meshes,
          surfaceFor(placed.built.palette, placed.built.accent),
          `building:${spec.id}`,
        );
        if (builtEntity.drawCalls === 0) {
          console.error(`city2: building "${spec.id}" meshes had no valid groups; skipped`);
          return;
        }
        root.addChild(builtEntity.entity);
        meshCount += meshes.length;
        buildingCount += 1;
        if (clearanceEnabled) {
          const volume = placed.protectedVolume;
          const index = volumes.findIndex((candidate) => candidate.id === volume.id);
          if (index >= 0) volumes[index] = volume;
          else volumes = [...volumes, volume];
        }
        return;
      }
      const built = buildBuilding(spec);
      const meshes = built.meshes ?? [];
      if (meshes.length === 0) {
        console.error(`city2: building "${spec.id}" returned 0 meshes; skipped`);
        return;
      }
      const builtEntity = meshesToEntity(
        stage.device,
        meshes,
        surfaceFor(built.palette, built.accent, { brandedSign: spec.style === 'cafe' }),
        `building:${spec.id}`,
      );
      if (builtEntity.drawCalls === 0) {
        console.error(`city2: building "${spec.id}" meshes had no valid groups; skipped`);
        return;
      }
      // bakeMeshes is world-space on y 0; stand the kit on the paving plate.
      builtEntity.entity.setPosition(0, PLATE, 0);
      root.addChild(builtEntity.entity);
      meshCount += meshes.length;
      buildingCount += 1;
    } catch (error) {
      console.error(`city2: building "${spec.id}" failed: ${String(error)}`);
    }
  };
  for (const spec of plan.buildings) buildOne(spec);
  for (const spec of plan.background) buildOne(spec);

  // Context fabric beyond the plan bounds. Production consumes the composed
  // outer district's grouped meshes (one entity, grouped per material) instead
  // of rebuilding the old full-kit rows; the comparison sources keep the
  // original scene-level rows byte-for-byte so their evidence is unchanged.
  if (integrated) {
    if (outerContextMeshes.length > 0) {
      try {
        const entity = meshesToEntity(
          stage.device,
          outerContextMeshes,
          (key: MaterialKey) => materials[key] ?? materials.stone,
          'outer-district',
        );
        if (entity.drawCalls > 0) {
          // Authored at plate y 0; lifted once for the whole grouped context.
          entity.entity.setPosition(0, PLATE, 0);
          root.addChild(entity.entity);
        }
      } catch (error) {
        console.error(`city2: outer district failed: ${String(error)}`);
      }
    }
  } else {
    const context: Parameters<typeof buildBuilding>[0][] = [];
    const yawFacing = (z: number): 0 | 2 => (z < (plan.bounds.z0 + plan.bounds.z1) / 2 ? 2 : 0);
    for (let i = 0; i < 7; i++) {
      const x = plan.bounds.x0 + 8 + i * 14;
      context.push({
        id: `context-north-${i}`,
        x,
        z: plan.bounds.z0 - 15,
        width: 10,
        depth: 7,
        height: 5.2,
        ridge: 6.2,
        floors: 2,
        facing: yawFacing(plan.bounds.z0 - 15),
        style: 'townhouse',
        roof: 'flat',
        palette: (i % 3 === 0 ? 5 : 3) as 3 | 5,
        accent: 2,
        features: [],
        setback: 0.2,
      });
    }
    for (let i = 0; i < 6; i++) {
      context.push({
        id: `context-south-${i}`,
        x: plan.bounds.x0 + 10 + i * 13,
        z: plan.bounds.z1 + 18,
        width: 9,
        depth: 7,
        height: 4.6,
        ridge: 5.6,
        floors: 2,
        facing: 0,
        style: 'townhouse',
        roof: 'flat',
        palette: (i % 2 === 0 ? 5 : 3) as 3 | 5,
        accent: 4,
        features: [],
        setback: 0.2,
      });
    }
    for (let i = 0; i < 5; i++) {
      context.push({
        id: `context-east-${i}`,
        x: plan.bounds.x1 + 16,
        z: plan.bounds.z0 + 10 + i * 12,
        width: 9,
        depth: 8,
        height: 4.8,
        ridge: 5.8,
        floors: 2,
        facing: 3,
        style: 'townhouse',
        roof: 'flat',
        palette: (i % 2 === 0 ? 3 : 5) as 3 | 5,
        accent: 1,
        features: [],
        setback: 0.2,
      });
    }
    // West continuation. The plan seam closes at x -56 and the hand-authored
    // west fabric only covers z -26..4, so the primary street used to run west
    // into bare haze. These ambient masses step the same frontage line beyond
    // the seam on both sides and close the vista with one cross row.
    //
    // The cap at x ~-84 is deliberate: the sky enclosure's west wall sits at
    // x -85 (integration/sky.ts `SKY_ENCLOSURE.x0`) and writes depth, so any
    // mass placed further west cannot be seen. Keeping the row inside the wall
    // makes the continuation visible instead of adding hidden geometry.
    const WEST_FLANK_Z = { north: -7.5, south: 11.5 } as const;
    const westNorth = [
      { x: -68.0, width: 5.8, depth: 8.0, height: 6.4, ridge: 8.2, roof: 'gable' },
      { x: -74.8, width: 5.8, depth: 7.4, height: 5.4, ridge: 6.6, roof: 'flat' },
      { x: -81.6, width: 5.6, depth: 8.4, height: 8.2, ridge: 10.2, roof: 'gable' },
    ] as const;
    const westSouth = [
      { x: -60.0, width: 5.8, depth: 7.0, height: 5.8, ridge: 7.0, roof: 'gable' },
      { x: -66.8, width: 5.8, depth: 7.4, height: 8.6, ridge: 10.4, roof: 'gable' },
      { x: -73.6, width: 5.8, depth: 7.6, height: 6.6, ridge: 7.8, roof: 'flat' },
      { x: -80.2, width: 5.6, depth: 6.8, height: 9.2, ridge: 11.0, roof: 'gable' },
    ] as const;
    westNorth.forEach((mass, i) => {
      context.push({
        id: `context-west-north-${i}`,
        x: mass.x,
        z: WEST_FLANK_Z.north,
        width: mass.width,
        depth: mass.depth,
        height: mass.height,
        ridge: mass.ridge,
        floors: mass.height >= 7 ? 3 : 2,
        facing: 2,
        style: 'townhouse',
        roof: mass.roof,
        palette: (i % 2 === 0 ? 3 : 5) as 3 | 5,
        accent: 2,
        features: [],
        setback: 0.2,
      });
    });
    westSouth.forEach((mass, i) => {
      context.push({
        id: `context-west-south-${i}`,
        x: mass.x,
        z: WEST_FLANK_Z.south,
        width: mass.width,
        depth: mass.depth,
        height: mass.height,
        ridge: mass.ridge,
        floors: mass.height >= 7 ? 3 : 2,
        facing: 0,
        style: 'townhouse',
        roof: mass.roof,
        palette: (i % 2 === 0 ? 5 : 3) as 3 | 5,
        accent: 4,
        features: [],
        setback: 0.2,
      });
    });
    // Cross row closing the street axis. Facing east into the review camera.
    const westCross = [
      { z: -17.0, depth: 6.0, height: 8.4, ridge: 10.2, roof: 'gable' },
      { z: 4.0, depth: 5.2, height: 10.4, ridge: 10.4, roof: 'flat' },
      { z: 19.0, depth: 5.5, height: 7.6, ridge: 9.4, roof: 'gable' },
    ] as const;
    westCross.forEach((mass, i) => {
      context.push({
        id: `context-west-cross-${i}`,
        x: -80.6,
        z: mass.z,
        width: 5.6,
        depth: mass.depth,
        height: mass.height,
        ridge: mass.ridge,
        floors: mass.height >= 7 ? 3 : 2,
        facing: 1,
        style: 'townhouse',
        roof: mass.roof,
        palette: (i % 2 === 0 ? 3 : 5) as 3 | 5,
        accent: 1,
        features: [],
        setback: 0.2,
      });
    });
    for (const spec of context) buildOne(spec);
  }

  // --- note-hosted buildings ------------------------------------------------
  // One helper for the initial set, `addNote` and `updateNote`: derive the
  // replacement spec, build it through the same smooth-mesh path as `buildOne`,
  // then stand it on the plate. The entity is detached so a caller can decide
  // whether to install it (and can keep the old mesh when a rebuild fails).
  interface BuiltNote {
    entity: Entity;
    bounds: SceneAabb;
    meshes: number;
  }
  const buildNote = (placement: NotePlacement): BuiltNote | null => {
    try {
      const spec = noteBuildingSpec(plan, placement);
      const built = buildBuilding(spec);
      const meshes = built.meshes ?? [];
      if (meshes.length === 0) {
        console.error(`city2: note "${placement.threadId}" returned 0 meshes; skipped`);
        return null;
      }
      const builtEntity = meshesToEntity(
        stage.device,
        meshes,
        surfaceFor(spec.palette, spec.accent, { brandedSign: spec.style === 'cafe' }),
        `note:${placement.threadId}`,
      );
      if (builtEntity.drawCalls === 0) {
        console.error(`city2: note "${placement.threadId}" meshes had no valid groups; skipped`);
        return null;
      }
      builtEntity.entity.setPosition(0, PLATE, 0);
      return { entity: builtEntity.entity, bounds: sceneAabbFor(spec), meshes: meshes.length };
    } catch (error) {
      console.error(`city2: note "${placement.threadId}" failed: ${String(error)}`);
      return null;
    }
  };

  /**
   * Add or replace one thread-keyed clearance volume from the installed mesh,
   * not the template spec. Growth moves the café edge east and the apartment
   * roofline up, both beyond the ambient mass's original protected volume.
   */
  const syncNoteVolume = (threadId: string, entity: Entity): void => {
    if (!clearanceEnabled) return;
    const bounds = entityWorldBounds(entity);
    if (bounds === null) return;
    const min = bounds.getMin();
    const max = bounds.getMax();
    const volume: ProtectedVolume = {
      id: `note:${threadId}`,
      min: { x: min.x, y: min.y, z: min.z },
      max: { x: max.x, y: max.y, z: max.z },
    };
    const index = volumes.findIndex((candidate) => candidate.id === volume.id);
    if (index >= 0) volumes[index] = volume;
    else volumes = [...volumes, volume];
  };

  /** Attach a detached note entity; a failure leaves the installed scene intact. */
  const attachNote = (placement: NotePlacement, built: BuiltNote): boolean => {
    try {
      root.addChild(built.entity);
      return true;
    } catch (error) {
      built.entity.destroy();
      console.error(`city2: note "${placement.threadId}" could not install: ${String(error)}`);
      return false;
    }
  };

  const installNote = (placement: NotePlacement, built: BuiltNote): void => {
    meshCount += built.meshes;
    buildingCount += 1;
    noteViews.set(placement.threadId, built.bounds);
    noteEntities.set(placement.threadId, built.entity);
    notePlacements.set(placement.threadId, placement);
    noteMeshCounts.set(placement.threadId, built.meshes);
    placedSiteKeys.add(placement.siteKey);
    syncNoteVolume(placement.threadId, built.entity);
  };

  // --- note acknowledgement cue -------------------------------------------
  // One bounded warm emissive emphasis per hosted note. Each cue owns clones of
  // the note's mesh-instance materials, so the shared building materials are
  // never mutated and other buildings never glow. The originals are restored
  // and the clones destroyed exactly when the cue ends, on a rebuild, or on
  // scene disposal. No cue exists until `acknowledgeNote` asks for one.
  interface NoteCue {
    elapsed: number;
    targets: { instance: MeshInstance; original: Material }[];
    clones: { material: StandardMaterial; base: Color; baseIntensity: number }[];
  }

  const ownerDocument = canvas.ownerDocument;
  const noteCues = new Map<string, NoteCue>();
  let sceneDisposed = false;

  const endNoteCue = (threadId: string): void => {
    const cue = noteCues.get(threadId);
    if (cue === undefined) return;
    noteCues.delete(threadId);
    for (const target of cue.targets) target.instance.material = target.original;
    for (const clone of cue.clones) clone.material.destroy();
  };

  const endAllNoteCues = (): void => {
    for (const threadId of [...noteCues.keys()]) endNoteCue(threadId);
  };

  const applyCueStrength = (cue: NoteCue, elapsed: number): void => {
    const strength = noteCueStrength(elapsed);
    for (const clone of cue.clones) {
      // Preserve the material's own emission and add the warm tint on top. The
      // intensity floor of 1 keeps a material with zero emission visible.
      const intensity = Math.max(1, clone.baseIntensity);
      const scale = clone.baseIntensity / intensity;
      clone.material.emissive = new Color(
        clone.base.r * scale + NOTE_CUE_COLOR[0] * strength,
        clone.base.g * scale + NOTE_CUE_COLOR[1] * strength,
        clone.base.b * scale + NOTE_CUE_COLOR[2] * strength,
      );
      clone.material.emissiveIntensity = intensity;
      clone.material.update();
    }
  };

  const startNoteCue = (threadId: string): boolean => {
    if (sceneDisposed) return false;
    const entity = noteEntities.get(threadId);
    if (entity === undefined) return false;
    // Restart cleanly if a previous cue for the same note is still running.
    endNoteCue(threadId);
    const sources = new Map<Material, StandardMaterial>();
    const targets: { instance: MeshInstance; original: Material }[] = [];
    const clones: { material: StandardMaterial; base: Color; baseIntensity: number }[] = [];
    for (const render of entity.findComponents('render')) {
      for (const instance of render.meshInstances) {
        const original = instance.material;
        if (!(original instanceof StandardMaterial)) continue;
        let clone = sources.get(original);
        if (clone === undefined) {
          clone = new StandardMaterial();
          clone.copy(original);
          sources.set(original, clone);
          clones.push({
            material: clone,
            base: new Color(original.emissive.r, original.emissive.g, original.emissive.b),
            baseIntensity: original.emissiveIntensity,
          });
        }
        targets.push({ instance, original });
        instance.material = clone;
      }
    }
    if (targets.length === 0) {
      for (const clone of clones) clone.material.destroy();
      return false;
    }
    const cue: NoteCue = { elapsed: 0, targets, clones };
    noteCues.set(threadId, cue);
    applyCueStrength(cue, 0);
    return true;
  };

  // The cue runs in the existing frame loop, pauses while the tab is hidden,
  // and disappears through the same path that restores the original materials.
  stage.onUpdate((dt) => {
    if (noteCues.size === 0) return;
    if (ownerDocument?.hidden === true) return;
    for (const [threadId, cue] of noteCues) {
      cue.elapsed += dt;
      if (cue.elapsed >= NOTE_CUE_DURATION) {
        endNoteCue(threadId);
        continue;
      }
      applyCueStrength(cue, cue.elapsed);
    }
  });

  for (const placement of initialNotes) {
    if (noteViews.has(placement.threadId) || placedSiteKeys.has(placement.siteKey)) {
      console.error(`city2: note "${placement.threadId}" duplicates a placed thread or site; skipped`);
      continue;
    }
    const built = buildNote(placement);
    if (built === null) continue;
    if (!attachNote(placement, built)) continue;
    installNote(placement, built);
    ensureCurrentPoseClear(`note "${placement.threadId}"`);
  }

  // Ambient pick occluders come from the masses that actually rendered, so a
  // note-hosted mass (skipped above) never blocks its own replacement and a
  // build failure cannot leave an invisible wall in the ray test.
  const ambientOccluders: SceneAabb[] = [];
  const ambientOccluderByMass = new Map<string, SceneAabb>();
  for (const spec of [...plan.buildings, ...plan.background]) {
    if (occupiedMassIds.has(spec.id)) continue;
    if (root.findByName(`building:${spec.id}`) === null) continue;
    const bounds = sceneAabbFor(spec);
    ambientOccluders.push(bounds);
    ambientOccluderByMass.set(spec.id, bounds);
  }

  // Tap picking is opt-in: without `onPickThread` no listener is installed and
  // the scene behaves exactly as before.
  const pickThreadCallback = options.onPickThread;
  let detachPicking: (() => void) | null = null;
  if (pickThreadCallback !== undefined) {
    let activePointer: number | null = null;
    let downX = 0;
    let downY = 0;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      activePointer = event.pointerId;
      downX = event.clientX;
      downY = event.clientY;
    };
    const onPointerUp = (event: PointerEvent): void => {
      if (activePointer === null || event.pointerId !== activePointer) return;
      activePointer = null;
      // A drag is not a tap; only a small, same-pointer release selects.
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return;
      const camera = stage.camera.camera;
      if (!camera) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const screenX = event.clientX - rect.left;
      const screenY = event.clientY - rect.top;
      const near = camera.screenToWorld(screenX, screenY, camera.nearClip);
      const far = camera.screenToWorld(screenX, screenY, camera.farClip);
      const candidates: KnowledgeCandidate[] = [];
      for (const [threadId, bounds] of noteViews) candidates.push({ threadId, bounds });
      const threadId = pickKnowledgeThread(
        { x: near.x, y: near.y, z: near.z },
        { x: far.x - near.x, y: far.y - near.y, z: far.z - near.z },
        candidates,
        ambientOccluders,
      );
      if (threadId !== null) pickThreadCallback(threadId);
    };
    const onPointerCancel = (event: PointerEvent): void => {
      if (event.pointerId === activePointer) activePointer = null;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    detachPicking = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
    };
  }

  // --- life: C2 assets at human scale ---------------------------------------
  try {
    const assets = await loadC2Assets(stage.app);
    if (assets === null) {
      console.error('city2: C2 props unavailable; rendering ground and buildings only');
    } else {
      const life = new Entity('production-life');
      root.addChild(life);
      const skipped = new Map<string, number>();
      const skip = (kind: string): void => {
        skipped.set(kind, (skipped.get(kind) ?? 0) + 1);
      };
      const treeEntities: { entity: Entity; x: number; z: number }[] = [];
      const clone = (key: C2AssetKey, x: number, z: number, yaw: number, height: number): Entity => {
        const entity = assets.clone(key);
        placeOnGround(entity, x, z, PLATE, yaw, height);
        life.addChild(entity);
        if (key === 'tree') treeEntities.push({ entity, x, z });
        return entity;
      };
      // Explicit tree entities are hidden per anchor by `applyAnchor`.
      trees = treeEntities;

      const eye = GAMEPLAY.eye;
      const nearEye = (x: number, z: number): boolean => Math.hypot(x - eye[0], z - eye[2]) < 12;

      // Integrated dressing: the bounded canopy set through the same C2 tree
      // asset, and the public-life clusters as one material-grouped entity.
      if (integrated) {
        let skippedCanopies = 0;
        const canopies = dressingCanopies(plan);
        for (const canopy of canopies) {
          // Keep the opening frame readable: no dressing canopy near the eye.
          if (nearEye(canopy.x, canopy.z)) {
            skippedCanopies += 1;
            continue;
          }
          // A scaled-down tree reads as a miniature lollipop, not a shrub; the
          // hedge and planter dressing already covers the low planting.
          if (canopy.kind === 'shrub') {
            skippedCanopies += 1;
            continue;
          }
          clone('tree', canopy.x, canopy.z, canopy.yaw, clamp(canopy.height * 1.15, 4.2, 6.2));
        }
        console.info(
          `city2: dressing canopies ${canopies.length - skippedCanopies} rendered, ${skippedCanopies} skipped near the review eye`,
        );

        const dressing = buildDressingMeshes(plan);
        if (dressing.length > 0) {
          const entity = meshesToEntity(
            stage.device,
            dressing,
            (key: MaterialKey) => materials[key] ?? materials.stone,
            'dressing',
          );
          if (entity.drawCalls > 0) life.addChild(entity.entity);
        }
      }

      // Comparison sources keep the legacy canopy fallbacks; the integrated
      // scene replaces them with the dressing above instead of stacking both.
      if (!integrated) {
        for (const seed of plan.vegetation) {
          if (nearEye(seed.x, seed.z)) continue;
          switch (seed.kind) {
            case 'tree':
            case 'blossom':
              clone('tree', seed.x, seed.z, seed.yaw, clamp(4.5 * seed.scale, 3, 5.5));
              break;
            case 'shrub':
              clone('tree', seed.x, seed.z, seed.yaw, clamp(1.6 * seed.scale, 1, 3));
              break;
            default:
              skip(seed.kind);
          }
        }
      }
      for (const prop of plan.props) {
        if (!integrated && (prop.kind === 'tree' || prop.kind === 'blossom-tree') && nearEye(prop.x, prop.z)) {
          continue;
        }
        // The integrated scene takes its canopies and café furniture from the
        // dressing module, so the old prop fallbacks are not duplicated.
        if (
          integrated &&
          (prop.kind === 'tree' ||
            prop.kind === 'blossom-tree' ||
            prop.kind === 'cafe-table' ||
            prop.kind === 'cafe-chair')
        ) {
          continue;
        }
        switch (prop.kind) {
          case 'tree':
          case 'blossom-tree':
            clone('tree', prop.x, prop.z, prop.yaw, clamp(4.5 * prop.scale, 3, 5.5));
            break;
          case 'lamp-post':
            clone('lamp', prop.x, prop.z, prop.yaw, 3.3 * prop.scale);
            break;
          case 'cafe-table':
            clone('table', prop.x, prop.z, prop.yaw, 0.74);
            break;
          case 'cafe-chair':
            clone('chair', prop.x, prop.z, prop.yaw, 0.92);
            break;
          default:
            skip(prop.kind);
        }
      }
      if (skipped.size > 0) {
        const summary = [...skipped.entries()].map(([kind, count]) => `${kind}:${count}`).join(', ');
        console.info(`city2: life kinds skipped this pass: ${summary}`);
      }

      // --- clustered life: rooms, café terrace, frontage rhythm -------------
      const tree = (x: number, z: number, height: number, yaw = 0): void => {
        // Keep the opening gameplay frame readable: no clustered canopy within
        // 7 m of the review eye.
        if (Math.hypot(x - eye[0], z - eye[2]) < 10) return;
        clone('tree', x, z, yaw, clamp(height, 3, 5.5));
      };

      for (const space of plan.publicSpaces) {
        if (!integrated) {
          const fx = space.focus?.x ?? (space.x0 + space.x1) / 2;
          const fz = space.focus?.z ?? (space.z0 + space.z1) / 2;
          tree(fx + 1.1, fz - 0.7, 4.2, 15);
        }
        clone('lamp', space.x0 + 0.9, space.z0 + 0.9, 0, 3.3);
      }

      const cafe = plan.buildings.find((spec) => spec.style === 'cafe');
      if (cafe) {
        const dir =
          cafe.facing === 0
            ? { x: 0, z: -1 }
            : cafe.facing === 1
              ? { x: 1, z: 0 }
              : cafe.facing === 3
                ? { x: -1, z: 0 }
                : { x: 0, z: 1 };
        const lateral = { x: dir.z, z: dir.x };
        const front = {
          x: cafe.x + dir.x * (dir.x === 0 ? cafe.depth / 2 : cafe.width / 2) + dir.x * 1.7,
          z: cafe.z + dir.z * (dir.z === 0 ? cafe.width / 2 : cafe.depth / 2) + dir.z * 1.7,
        };
        if (!integrated) {
          for (const offset of [-1.5, 0, 1.5]) {
            const tx = front.x + lateral.x * offset;
            const tz = front.z + lateral.z * offset;
            clone('table', tx, tz, 0, 0.74);
            clone('chair', tx + lateral.x * 0.65, tz + lateral.z * 0.65, 0, 0.92);
            clone('chair', tx - lateral.x * 0.65, tz - lateral.z * 0.65, 0, 0.92);
          }
          tree(front.x - lateral.x * 3.0, front.z - lateral.z * 3.0, 4.4, 10);
        }
        // The café front lamp is kept in every source.
        clone('lamp', front.x + lateral.x * 3.0, front.z + lateral.z * 3.0, 0, 3.3);
      }

      // Re-apply the current anchor so the new tree set is filtered for it.
      applyAnchor(currentAnchor, currentView);

      if (!integrated) {
        const street = plan.streets.find((candidate) => candidate.kind === 'street');
        if (street) {
          for (let x = street.x0 + 4; x <= street.x1 - 4; x += 7) {
            tree(x, street.z1 - 2.2, 4.2, 20);
          }
          // Opposite frontage row so both sides of the street read planted.
          for (let x = street.x0 + 7; x <= street.x1 - 4; x += 9) {
            tree(x, street.z0 + 2.2, 4.0, 200);
          }
        }
      }

      // South plaza foreground: lamps stay in every source; the old canopy and
      // stone-furniture blocks are comparison-only fallbacks.
      const south = plan.publicSpaces.reduce<(typeof plan.publicSpaces)[number] | null>(
        (best, space) => (best === null || space.z1 > best.z1 ? space : best),
        null,
      );
      if (south !== null) {
        {
          const cx = (south.x0 + south.x1) / 2;
          const cz = (south.z0 + south.z1) / 2;
          if (!integrated) {
            tree(cx - 2.8, cz + 1.2, 4.0, 35);
            tree(cx + 2.6, cz + 1.8, 3.8, 205);
            tree(cx + 0.4, cz - 2.4, 4.0, 120);
          }
          clone('lamp', south.x0 + 1.2, south.z1 - 1.2, 0, 3.3);
          clone('lamp', south.x1 - 1.2, south.z0 + 1.2, 0, 3.3);
          if (!integrated) {
            const furniture: Box[] = [
              { x: cx - 2.4, y: PLATE + 0.22, z: cz - 1.4, w: 1.4, h: 0.44, d: 0.8, material: 'stone' },
              { x: cx - 2.4, y: PLATE + 0.46, z: cz - 1.4, w: 1.2, h: 0.08, d: 0.62, material: 'soil' },
              { x: cx + 2.2, y: PLATE + 0.45, z: cz - 0.8, w: 1.7, h: 0.1, d: 0.5, material: 'stone' },
              { x: cx + 1.5, y: PLATE + 0.22, z: cz - 0.8, w: 0.14, h: 0.44, d: 0.44, material: 'stone' },
              { x: cx + 2.9, y: PLATE + 0.22, z: cz - 0.8, w: 0.14, h: 0.44, d: 0.44, material: 'stone' },
            ];
            root.addChild(
              boxesToEntity(stage.device, furniture, () => materials.stone, 'plaza-furniture', { seed: 0x9a21 }),
            );
            boxCount += furniture.length;
          }
        }
      }
    }
  } catch (error) {
    // Never fall back to `buildPlaceLife`: the C2 asset path is the replacement.
    console.error(`city2: C2 life failed; rendering ground and buildings only: ${String(error)}`);
  }

  // Fit the one sun shadow map to the plan, not the camera view.
  stage.setShadowCasterBounds(
    new BoundingBox(
      new Vec3(plan.bounds.x0 - 4, 0, plan.bounds.z0 - 4),
      new Vec3(plan.bounds.x1 + 4, 20, plan.bounds.z1 + 4),
    ),
  );

  // Opt-in planar reflection: wired only after every mesh exists, so the first
  // mirror pass sees the finished district. The controller owns the one target,
  // its mirrored camera and the exclusion layer; disposal mirrors the scene.
  let waterReflection: WaterReflection | null = null;
  if (waterReflects && waterMaterial !== null && usesProductionWater(resolved.source)) {
    try {
      const exclude: Entity[] = [...waterSurfaceEntities];
      if (skyEnclosureEntity !== null) exclude.push(skyEnclosureEntity);
      waterReflection = createWaterReflection({
        app: stage.app,
        device: stage.device,
        sceneCamera: stage.camera,
        waterY: plan.canal.waterY,
        clearColor: clearColorFor(light),
        material: waterMaterial,
        signature: `${light}:${appliedPreset?.id ?? 'shipped'}`,
        exclude,
      });
      stage.onUpdate(() => waterReflection?.update());
      console.info('city2: water reflection enabled (?water=reflect)');
    } catch (error) {
      console.warn(`city2: water reflection unavailable; keeping the shipped water material: ${String(error)}`);
    }
  }

  const nextFrame = (): Promise<void> =>
    new Promise((resolve) => {
      stage.app.once('frameend', () => resolve());
    });

  const poseClear = (): boolean =>
    !clearanceEnabled || poseIsClear(stateFromAnchor(currentAnchor), volumes, motionOptions);

  const stats = (): SceneStats => {
    const tally = tallyRender(root);
    return {
      source: resolved.source,
      buildings: buildingCount,
      boxes: boxCount,
      meshes: meshCount,
      drawCalls: tally.drawCalls,
      triangles: tally.triangles,
      lights: root.findComponents('light').length,
      volumes: volumes.length,
      siteVolumes: volumes.filter((volume) => volume.id?.startsWith('site:') === true).length,
      poseClear: poseClear(),
      clearance: clearanceEnabled,
    };
  };
  const publishStats = (): void => {
    canvas.dataset.city2Stats = JSON.stringify(stats());
  };
  publishStats();

  const addSiteVolume = (site: SiteSpec): void => {
    const related = plan.buildings.filter((spec) => spec.site === site.key);
    const height = related.length > 0 ? Math.max(...related.map((spec) => Math.max(spec.height, spec.ridge))) : 8;
    const volume: ProtectedVolume = {
      id: `site:${site.key}`,
      min: { x: site.x0, y: 0, z: site.z0 },
      max: { x: site.x1, y: height, z: site.z1 },
    };
    const index = volumes.findIndex((candidate) => candidate.id === volume.id);
    if (index >= 0) volumes[index] = volume;
    else volumes = [...volumes, volume];
  };

  // --- free camera ------------------------------------------------------------
  // Orbit (right drag, Shift/Ctrl drag, Q/E, R/F), pan (drag, arrows) and zoom
  // (wheel, +/-), clamped to the district bounds, pitch and distance only. No
  // clearance guard runs during free motion; anchors keep their guard.
  {
    // Inset bounds, a moderate distance range and a high pitch keep the view
    // on the inner district, looking down at streets rather than rear walls.
    const margin = -4;
    const locked = options.lockRotation === true;
    // With rotation locked the pitch stays at the starting tilt, so zooming
    // never tips the camera down, and zoom-out stops near the Home framing.
    const homePitch = currentAnchor.pitch;
    const homeDistance = currentAnchor.distance;
    rig = new CameraRig(stage.camera, canvas, {
      minDistance: locked ? Math.max(8, homeDistance * 0.4) : 10,
      maxDistance: locked ? homeDistance * 1.15 : 60,
      initial: rigStateFor(currentAnchor),
      fovAtDistance: () => fovFor(currentView),
      pitchRange: locked ? { min: homePitch, max: homePitch } : { min: 25, max: 75 },
      lockRotation: locked,
      targetBounds: {
        x0: plan.bounds.x0 - margin,
        z0: plan.bounds.z0 - margin,
        x1: plan.bounds.x1 + margin,
        z1: plan.bounds.z1 + margin,
      },
    });
    const freeRig = rig;
    stage.onUpdate((dt) => {
      if (sceneDisposed) return;
      freeRig.update(dt);
      const next = anchorFromRig(freeRig.current);
      if (sameAnchor(next, currentAnchor)) return;
      const eye = eyeFor(next);
      for (const tree of trees) {
        tree.entity.enabled = Math.hypot(tree.x - eye.x, tree.z - eye.z) >= 15;
      }
      currentAnchor = next;
      stage.setFocus({ x: next.target[0], y: next.target[1], z: next.target[2] }, next.distance);
      stage.markViewChanged();
    });
  }

  const handle: ProductionSceneHandle = {
    deviceType: stage.deviceType,
    source: resolved.source,
    ready: nextFrame(),
    dispose(): void {
      sceneDisposed = true;
      endAllNoteCues();
      rig?.dispose();
      rig = null;
      detachPicking?.();
      waterReflection?.dispose();
      waterReflection = null;
      // Scene-owned candidate resources are released before the Stage/app.
      disposeCandidateAtlas?.();
      disposeCandidateAtlas = null;
      root.destroy();
      stage.app.destroy();
    },
    async showAnchor(id: string): Promise<void> {
      const anchor = sceneAnchors[id] ?? plan.anchors[id as keyof typeof plan.anchors];
      if (anchor === undefined) {
        console.warn(`city2: unknown anchor "${id}"`);
        return;
      }
      const anchorView: 'gameplay' | 'topdown' = id === 'topdown' ? 'topdown' : 'gameplay';
      const resolvedPose = guard(anchor);
      if (resolvedPose.adjusted) {
        clearanceAdjusted = true;
        console.info(
          `city2: anchor "${id}" adjusted by clearance (blocked by ${resolvedPose.blockedBy ?? 'unknown volume'})`,
        );
      }
      applyAnchor(resolvedPose.anchor, anchorView);
      publishStats();
      await nextFrame();
    },
    async setReviewPose(pose: CameraAnchor): Promise<void> {
      // Review-only orbit pose: same guard and clearance fallback as a named
      // anchor, but never part of the plan's anchor table.
      const resolvedPose = guard(cloneAnchor(pose));
      if (resolvedPose.adjusted) {
        clearanceAdjusted = true;
        console.info(
          `city2: review pose adjusted by clearance (blocked by ${resolvedPose.blockedBy ?? 'unknown volume'})`,
        );
      }
      applyAnchor(resolvedPose.anchor, 'gameplay');
      publishStats();
      await nextFrame();
    },
    cameraState(): CameraAnchor {
      return cloneAnchor(currentAnchor);
    },
    anchors(): string[] {
      return [...Object.keys(plan.anchors), ...Object.keys(sceneAnchors)];
    },
    stats,
    protectedVolumes(): readonly ProtectedVolume[] {
      return volumes;
    },
    isExteriorPoseClear(): boolean {
      return poseClear();
    },
    clearance() {
      return {
        enabled: clearanceEnabled,
        volumes: volumes.length,
        clear: poseClear(),
        adjusted: clearanceAdjusted,
      };
    },
    presetState() {
      return appliedPreset === null ? null : { id: appliedPreset.id, settings: readProductionRenderSettings(stage) };
    },
    renderSettings() {
      return readProductionRenderSettings(stage);
    },
    addNote(placement: NotePlacement): boolean {
      if (noteViews.has(placement.threadId) || placedSiteKeys.has(placement.siteKey)) return false;
      // Build first: a failed build must leave the ambient mass in place rather
      // than open a hole in the frontage.
      const built = buildNote(placement);
      if (built === null) return false;
      // Install the detached entity before retiring the ambient mass, so an
      // expected scene install failure cannot open a hole in the frontage or
      // report a building that never rendered.
      if (!attachNote(placement, built)) return false;
      const ambient = root.findByName(`building:${placement.massId}`);
      if (ambient !== null) ambient.enabled = false;
      const occluder = ambientOccluderByMass.get(placement.massId);
      if (occluder !== undefined) {
        const index = ambientOccluders.indexOf(occluder);
        if (index >= 0) ambientOccluders.splice(index, 1);
        ambientOccluderByMass.delete(placement.massId);
      }
      installNote(placement, built);
      ensureCurrentPoseClear(`note "${placement.threadId}"`);
      stage.markSceneChanged('city');
      publishStats();
      return true;
    },
    updateNote(placement: NotePlacement): NoteEvolutionResult {
      const previous = notePlacements.get(placement.threadId);
      const oldEntity = noteEntities.get(placement.threadId);
      if (previous === undefined || oldEntity === undefined || !noteViews.has(placement.threadId)) {
        return 'unplaced';
      }
      // A continuation develops the bound mass; it never reallocates the site or
      // moves the frontage to another template.
      if (previous.siteKey !== placement.siteKey || previous.massId !== placement.massId) {
        console.error(`city2: note "${placement.threadId}" keeps its bound site; update skipped`);
        return 'failed';
      }
      if (previous.bays === placement.bays && previous.storeys === placement.storeys) {
        return 'unchanged';
      }
      // Build the replacement detached: the old mesh and its clearance volume
      // stay in place until a complete new entity exists and installs.
      const built = buildNote(placement);
      if (built === null) return 'failed';
      if (!attachNote(placement, built)) return 'failed';
      // The new mesh is live; retire any cue on the old form so its clones are
      // restored and destroyed before the old entity goes away.
      endNoteCue(placement.threadId);
      // Retire the old entity and its GPU meshes. A dispose failure must not
      // leave the maps pointing at the old form.
      try {
        oldEntity.destroy();
      } catch (error) {
        console.error(`city2: note "${placement.threadId}" old mesh disposal failed: ${String(error)}`);
      }
      meshCount += built.meshes - (noteMeshCounts.get(placement.threadId) ?? 0);
      noteViews.set(placement.threadId, built.bounds);
      noteEntities.set(placement.threadId, built.entity);
      notePlacements.set(placement.threadId, placement);
      noteMeshCounts.set(placement.threadId, built.meshes);
      syncNoteVolume(placement.threadId, built.entity);
      ensureCurrentPoseClear(`note "${placement.threadId}"`);
      stage.markSceneChanged('city');
      publishStats();
      return 'updated';
    },
    acknowledgeNote(threadId: string): boolean {
      return startNoteCue(threadId);
    },
    noteCount(): number {
      return noteViews.size;
    },
    async publishOccupiedSite(site: SiteSpec): Promise<boolean> {
      if (!clearanceEnabled) {
        // Policy off: no volume bookkeeping, so stats.volumes stays 0.
        publishStats();
        return true;
      }
      addSiteVolume(site);
      if (poseClear()) {
        publishStats();
        return true;
      }
      const repaired = resolveExteriorPose(currentAnchor, currentAnchor, volumes, motionOptions, fallbackAnchors());
      if (repaired.adjusted) {
        clearanceAdjusted = true;
        console.info(
          `city2: occupied site "${site.key}" moved the camera (blocked by ${repaired.blockedBy ?? 'unknown volume'})`,
        );
      }
      applyAnchor(repaired.anchor, currentView);
      publishStats();
      await nextFrame();
      return poseClear();
    },
  };

  for (const spec of plan.buildings.filter((candidate) => candidate.site !== undefined)) {
    const site = plan.sites.find((candidate) => candidate.key === spec.site);
    if (site === undefined) continue;
    try {
      await handle.publishOccupiedSite(site);
    } catch (error) {
      console.error(`city2: occupied site "${site.key}" publish failed: ${String(error)}`);
    }
  }

  return handle;
}

/** Standalone occupied-site publish, for the future real-flow wiring. */
export async function publishOccupiedSite(handle: ProductionSceneHandle, site: SiteSpec): Promise<boolean> {
  return handle.publishOccupiedSite(site);
}
