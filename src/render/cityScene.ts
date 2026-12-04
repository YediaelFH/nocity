/**
 * Production city scene for the primary page (city-renderer Task 10.2).
 *
 * It loads the committed note baseline through `backfillLots`, projects the
 * unchanged reducer and lot resolver, instantiates the composed area blocks the
 * resolved snapshot needs, and then publishes one assembled initial form per
 * placed thread. Selection is bound to the thread ID and handed to the existing
 * reader; ambient architecture and empty sites never carry a thread binding.
 *
 * A Save is applied as an addition: the committed Entry is merged by Entry ID,
 * new areas are built as part of the insertion, and existing instance handles,
 * lots, facings and anchors are left untouched. Nothing here clears and rebuilds
 * the city.
 */
import { Entity, Quat, Vec3 } from 'playcanvas';
import type { CameraComponent } from 'playcanvas';
import { box } from '../core/kit';
import type { Box, MaterialId } from '../core/kit';
import type { Entry, LotConflict } from '../core';
import { fnv1a32 } from '../core/hash';
import { mulberry32 } from '../core/prng';
import { backfillLots } from '../notes';
import type { LotBackfillResult, RawMarkdownStore } from '../notes';
import { boxesToEntity } from './boxMesh';
import type { BoxMeshOptions, MaterialLookup } from './boxMesh';
import { CameraRig } from './cameraRig';
import type { CameraState } from './cameraRig';
import {
  diffScene,
  mergeCommittedEntries,
  missingAreas,
  OPENING_CONTEXT_AREAS,
  pickKnowledgeThread,
  projectPlacement,
  projectScene,
} from './cityProjection';
import type { SceneAabb, SceneBuilding, SceneProjection } from './cityProjection';
import { BUILDING_MESH_OPTIONS } from './cityMaterials';
import type { GroundKind } from './cityMaterials';
import { BLOCK_X, BLOCK_Z, LANE, PLATE, SIDEWALK, STREET } from './layout';
import {
  BLOCK_SOUTH_Z,
  CANAL_X0,
  CANAL_X1,
  areaOffset,
  compositionForArea,
  greaterCityBuildings,
} from './reservedSites';
import type { AmbientVolume, AreaAddress, AreaComposition, PublicRoom, Rect, Site } from './reservedSites';
import { Stage } from './stage';
import type { Quality } from './stage';
import type { TimeOfDay, Weather } from './environment';
import { buildAmbientMass, buildLandmark } from './place/architecture';
import { buildPlaceComposition, PLACE_FIXTURE_SITES } from './place/composition';
import type { PlaceComposition, PlacePavingPatch } from './place/contract';
import {
  canalBankBoxes,
  canalBridgeBoxes,
  canalWaterQuads,
  crossingBoxes,
  curbBoxes,
  featureBoxes,
  pavingBoxes,
  railwayBoxes,
} from './place/ground';
import { buildPlaceLife } from './place/props';

/** The handoff the note UI exposes to the scene. */
export interface CitySceneThoughts {
  openThought(threadId: string): boolean;
  onCommitted(listener: (entry: Entry) => void): () => void;
}

export interface CitySceneOptions {
  store: RawMarkdownStore;
  thoughts?: CitySceneThoughts | null;
  /** Receives a non-blocking status line (backend, placement conflicts). */
  onStatus?: (text: string) => void;
  /**
   * Review-only environment override for the `?place` capture route. The
   * primary page keeps its dusk default; nothing in the scene changes but the
   * stage's initial time of day and weather.
   */
  time?: TimeOfDay;
  weather?: Weather;
  quality?: Quality;
}

/** One rig pose. `target` is world-space, angles are degrees. */
export interface CitySceneCameraState {
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
}

export interface CitySceneHandle {
  deviceType: string;
  /** Stops listening for committed saves. */
  dispose(): void;
  /** For diagnostics only; the primary page is not a review harness. */
  status(): { buildings: number; areas: number; conflicts: number };
  /**
   * Applies one review pose through the existing rig (no second rig, no
   * animation). Used by the `?place` capture route.
   */
  setCamera(state: CitySceneCameraState): void;
  /** The rig's current pose, for the `?place` camera-state contract. */
  cameraState(): CitySceneCameraState;
}

const LANE_CENTER_Z = 2 * 4 + LANE / 2;
const SITE_TILE = 4;
const BASE_MIN_X = -240;
const BASE_MAX_X = 260;
const BASE_MIN_Z = -240;
const BASE_MAX_Z = 280;

const OVERVIEW: CameraState = {
  target: new Vec3(10, 3, 4),
  yaw: 0,
  pitch: 32,
  distance: 92,
};

function areaKey(area: AreaAddress): string {
  return `${area[0]},${area[1]}`;
}

function addBoxes(
  stage: Stage,
  parent: Entity,
  boxes: readonly Box[],
  lookup: MaterialLookup,
  name: string,
  options?: BoxMeshOptions,
): Entity {
  const entity = boxesToEntity(stage.device, boxes, lookup, name, options);
  parent.addChild(entity);
  return entity;
}

function addGround(stage: Stage, parent: Entity, boxes: readonly Box[], kind: GroundKind, name: string): void {
  if (boxes.length === 0) return;
  const material = stage.materials.ground(kind);
  addBoxes(stage, parent, boxes, () => material, name);
}

interface AreaView {
  composition: AreaComposition;
  root: Entity;
  emptyEntities: Map<string, Entity>;
  /** Empty-site treatments, removed from picking when the site is occupied. */
  siteOccluders: Map<string, SceneAabb>;
  /** Ambient mass, room detail, greenery and lamps: never selectable. */
  contextOccluders: SceneAabb[];
}

interface BuildingView {
  threadId: string;
  entity: Entity;
  bounds: SceneAabb;
}

/** One site treatment. The water list uses the canal material. */
interface SiteDetail {
  boxes: Box[];
  water: Box[];
}

/** World-space bounds of a box list. `offset` is the area origin for area-local boxes. */
function aabbOfBoxes(boxes: readonly Box[], offset: { x: number; z: number } = { x: 0, z: 0 }): SceneAabb | null {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
  }
  return {
    minX: minX + offset.x,
    minY,
    minZ: minZ + offset.z,
    maxX: maxX + offset.x,
    maxY,
    maxZ: maxZ + offset.z,
  };
}

function pushAabb(list: SceneAabb[], boxes: readonly Box[], offset: { x: number; z: number } = { x: 0, z: 0 }): void {
  const aabb = aabbOfBoxes(boxes, offset);
  if (aabb !== null) list.push(aabb);
}

function roomPaving(room: PublicRoom): GroundKind {
  if (room.id === 'pocket-park') return 'grass';
  if (room.id === 'market-terrace') return 'lane';
  return 'plaza';
}

function clampBoxesToRect(boxes: Box[], rect: Rect, margin = 0.06): void {
  const minX = rect.x0 + margin;
  const maxX = rect.x1 - margin;
  const minZ = rect.z0 + margin;
  const maxZ = rect.z1 - margin;
  const spanX = Math.max(0, maxX - minX);
  const spanZ = Math.max(0, maxZ - minZ);
  for (const b of boxes) {
    const halfW = Math.min(b.w / 2, spanX / 2);
    const halfD = Math.min(b.d / 2, spanZ / 2);
    b.w = halfW * 2;
    b.d = halfD * 2;
    b.x = Math.min(Math.max(b.x, minX + halfW), maxX - halfW);
    b.z = Math.min(Math.max(b.z, minZ + halfD), maxZ - halfD);
  }
}

function addTree(boxes: Box[], x: number, z: number, scale: number, rng: () => number): void {
  const y = PLATE;
  boxes.push(box(x, y + 0.9 * scale, z, 0.2, 1.8 * scale, 0.2, 'wood'));
  boxes.push(box(x + (rng() - 0.5) * 0.25, y + 1.65 * scale, z, 1.25 * scale, 0.55 * scale, 1.25 * scale, 'plant'));
  boxes.push(box(x + (rng() - 0.5) * 0.25, y + 2.05 * scale, z, 0.85 * scale, 0.45 * scale, 0.85 * scale, 'plant'));
}

function addBench(boxes: Box[], x: number, z: number, alongX: boolean): void {
  const y = PLATE;
  const [w, d] = alongX ? [0.95, 0.3] : [0.3, 0.95];
  boxes.push(box(x, y + 0.42, z, w, 0.06, d, 'wood'));
  boxes.push(box(x, y + 0.64, z, w * (alongX ? 1 : 0.18), 0.24, d * (alongX ? 0.18 : 1), 'wood'));
}

function addPlanter(boxes: Box[], x: number, z: number, w: number, d: number): void {
  const y = PLATE;
  boxes.push(box(x, y + 0.22, z, w, 0.44, d, 'wood'));
  boxes.push(box(x, y + 0.5, z, w * 0.78, 0.24, d * 0.78, 'plant'));
}

/**
 * Simple, composed treatment inside one empty site. Every box stays inside the
 * site footprint, so a building can replace the whole treatment at Save.
 */
function emptyTreatmentBoxes(site: Site, room: PublicRoom): SiteDetail {
  const boxes: Box[] = [];
  const water: Box[] = [];
  const rng = mulberry32(fnv1a32(`${site.key}:${room.id}`));
  const { footprint } = site.envelope;
  const width = footprint.x1 - footprint.x0;
  const depth = footprint.z1 - footprint.z0;
  const cx = (footprint.x0 + footprint.x1) / 2;
  const cz = (footprint.z0 + footprint.z1) / 2;
  const isFeature = site.key === room.featureSiteKey;

  switch (room.id) {
    case 'pocket-park':
      if (isFeature) {
        // A small gazebo: four posts and a pitched-looking roof.
        for (const x of [footprint.x0 + 0.3, footprint.x1 - 0.3]) {
          for (const z of [footprint.z0 + 0.3, footprint.z1 - 0.3]) {
            boxes.push(box(x, PLATE + 1.05, z, 0.14, 2.1, 0.14, 'wood'));
          }
        }
        boxes.push(box(cx, PLATE + 2.24, cz, width * 0.9, 0.18, depth * 0.9, 'roof'));
        boxes.push(box(cx, PLATE + 2.42, cz, width * 0.62, 0.2, depth * 0.62, 'roof'));
        addBench(boxes, cx, cz + 0.2, true);
      } else {
        const trees = rng() < 0.55 ? 2 : 1;
        for (let index = 0; index < trees; index++) {
          addTree(boxes, cx + (rng() - 0.5) * width * 0.7, cz + (rng() - 0.5) * depth * 0.7, 0.6 + rng() * 0.4, rng);
        }
        if (rng() < 0.5) addPlanter(boxes, footprint.x0 + 0.5, footprint.z1 - 0.5, 0.55, 0.5);
      }
      break;
    case 'fountain-plaza':
      if (isFeature) {
        boxes.push(box(cx, PLATE + 0.18, cz, width * 0.62, 0.36, depth * 0.52, 'stone'));
        water.push(box(cx, PLATE + 0.4, cz, width * 0.5, 0.24, depth * 0.4, 'stone'));
        boxes.push(box(cx, PLATE + 1.1, cz, 0.32, 1.4, 0.32, 'stone'));
        boxes.push(box(cx, PLATE + 1.82, cz, 0.55, 0.12, 0.55, 'metal'));
      } else {
        if (rng() < 0.6) addPlanter(boxes, footprint.x0 + 0.5, cz, 0.55, 0.55);
        if (rng() < 0.6) addPlanter(boxes, footprint.x1 - 0.5, cz, 0.55, 0.55);
        if (rng() < 0.4) addBench(boxes, cx, cz, rng() < 0.5);
      }
      break;
    case 'market-terrace':
      if (isFeature) {
        for (const offset of [-0.24, 0.24]) {
          const sx = cx + width * offset;
          boxes.push(box(sx, PLATE + 1.05, cz, 0.12, 2.1, 0.12, 'wood'));
          boxes.push(box(sx, PLATE + 2.12, cz, width * 0.42, 0.12, depth * 0.7, 'fabric'));
          boxes.push(box(sx, PLATE + 0.75, cz, width * 0.38, 0.16, depth * 0.5, 'wood'));
        }
      } else if (rng() < 0.72) {
        boxes.push(box(cx, PLATE + 0.72, cz, 0.72, 0.1, 0.72, 'wood'));
        boxes.push(box(cx, PLATE + 0.36, cz, 0.16, 0.72, 0.16, 'metal'));
      } else {
        addPlanter(boxes, cx, footprint.z1 - 0.55, Math.min(0.9, width * 0.7), 0.45);
      }
      break;
    case 'canal-promenade':
      if (isFeature) {
        addBench(boxes, cx, cz, true);
        addBench(boxes, cx, cz + depth * 0.24, true);
      } else {
        addPlanter(boxes, cx + (rng() - 0.5) * 0.6, cz, 0.55, 0.55);
        if (rng() < 0.6) {
          addTree(boxes, cx + (rng() - 0.5) * width * 0.7, cz + (rng() - 0.5) * depth * 0.6, 0.65, rng);
        }
      }
      break;
  }

  clampBoxesToRect(boxes, footprint);
  clampBoxesToRect(water, footprint);
  return { boxes, water };
}

/**
 * Production ambient massing. It keeps the reviewed variety of height, roof,
 * frontage and apparent use without importing the review-only blockout module.
 */
function ambientMassBoxes(volume: AmbientVolume): Box[] {
  const boxes: Box[] = [];
  const rng = mulberry32(fnv1a32(volume.id));
  const { x0, z0, x1, z1 } = volume.footprint;
  const width = x1 - x0;
  const depth = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const y = PLATE;
  const height = volume.height;
  const frontZ = cz < LANE_CENTER_Z ? z1 : z0;
  const inwardZ = frontZ === z1 ? -1 : 1;

  boxes.push(box(cx, y + 0.06, cz, width, 0.12, depth, 'stone'));

  switch (volume.kind) {
    case 'landmark':
      boxes.push(box(cx, y + (height - 0.8) / 2, cz, width * 0.64, height - 0.8, depth * 0.64, 'wall'));
      boxes.push(box(cx, y + height - 0.7, cz, width * 0.78, 0.36, depth * 0.78, 'trim'));
      boxes.push(box(cx, y + height - 0.2, cz, width * 0.58, 0.64, depth * 0.58, 'trim'));
      boxes.push(box(cx, y + height + 0.32, cz, 0.18, 0.72, 0.18, 'metal'));
      boxes.push(box(cx, y + height - 0.2, frontZ, width * 0.32, 0.5, 0.08, 'lamp'));
      break;
    case 'focal-point':
    case 'market':
      for (const px of [x0 + 0.24, x1 - 0.24]) {
        for (const pz of [z0 + 0.24, z1 - 0.24]) {
          boxes.push(box(px, y + height / 2, pz, 0.16, height, 0.16, 'wood'));
        }
      }
      boxes.push(box(cx, y + height - 0.16, cz, width, 0.16, depth, 'fabric'));
      boxes.push(box(cx, y + height - 0.4, cz, width * 0.78, 0.1, depth * 0.82, 'fabric'));
      boxes.push(box(cx, y + 0.72, cz, width * 0.58, 0.14, depth * 0.42, 'wood'));
      break;
    case 'workshop': {
      const bodyH = Math.min(height, 2.1);
      boxes.push(box(cx, y + bodyH / 2, cz, width * 0.82, bodyH, depth * 0.78, 'wall'));
      boxes.push(box(cx, y + bodyH + 0.16, cz, width * 0.92, 0.32, depth * 0.86, 'roof'));
      boxes.push(box(cx, y + 0.62, frontZ, width * 0.3, 1.24, 0.08, 'shutter'));
      boxes.push(box(x1 - 0.35, y + bodyH + 0.9, cz + (rng() - 0.5) * 0.4, 0.22, 1.3, 0.22, 'metal'));
      break;
    }
    case 'garden':
      for (const px of [x0 + 0.24, x1 - 0.24]) {
        for (const pz of [z0 + 0.24, z1 - 0.24]) {
          boxes.push(box(px, y + 1.1, pz, 0.14, 2.2, 0.14, 'wood'));
        }
      }
      boxes.push(box(cx, y + 2.24, cz, width, 0.14, depth, 'wood'));
      boxes.push(box(cx, y + 2.4, cz, width * 0.86, 0.12, depth * 0.86, 'plant'));
      addPlanter(boxes, x0 + 0.5, cz, 0.55, depth * 0.5);
      addPlanter(boxes, x1 - 0.5, cz, 0.55, depth * 0.5);
      break;
    case 'service':
      boxes.push(box(cx, y + 1.25, cz, width, 0.16, depth, 'metal'));
      boxes.push(box(cx, y + 2.45, cz, width * 0.82, 0.1, depth * 0.8, 'roof'));
      for (const px of [x0 + 0.2, x1 - 0.2]) {
        boxes.push(box(px, y + 1.2, cz, 0.12, 2.4, 0.12, 'metal'));
      }
      break;
    case 'shophouse': {
      const bodyH = Math.max(2.8, height);
      boxes.push(box(cx, y + bodyH / 2 + 0.06, cz, width * 0.9, bodyH, depth * 0.86, 'wall'));
      boxes.push(box(cx, y + bodyH + 0.18, cz, width * 0.94, 0.24, depth * 0.9, 'roof'));
      boxes.push(box(cx, y + 0.95, frontZ, width * 0.52, 1.5, 0.08, 'glass'));
      boxes.push(box(cx + width * 0.28, y + 0.82, frontZ, 0.55, 1.24, 0.08, 'door'));
      boxes.push(box(cx, y + 1.98, frontZ + inwardZ * 0.18, width * 0.88, 0.1, 0.42, 'fabric'));
      if (bodyH > 3.6) {
        for (const offset of [-0.26, 0, 0.26]) {
          boxes.push(box(cx + width * offset, y + 3.0, frontZ, width * 0.16, 0.8, 0.07, 'window'));
        }
      }
      break;
    }
    case 'inn': {
      const bodyH = Math.max(4.4, height);
      boxes.push(box(cx, y + bodyH / 2 + 0.06, cz, width * 0.88, bodyH, depth * 0.84, 'wall'));
      boxes.push(box(cx, y + bodyH + 0.2, cz, width * 0.92, 0.24, depth * 0.88, 'roof'));
      boxes.push(box(cx, y + bodyH + 0.42, cz, width * 0.68, 0.2, depth * 0.68, 'roof'));
      boxes.push(box(cx - width * 0.18, y + 0.9, frontZ, 0.7, 1.5, 0.08, 'door'));
      boxes.push(box(cx + width * 0.18, y + 0.95, frontZ, width * 0.34, 1.4, 0.07, 'glass'));
      for (const floor of [1, 2]) {
        const fy = y + 0.12 + floor * 2.0;
        if (fy > y + bodyH - 0.6) break;
        for (const offset of [-0.28, 0, 0.28]) {
          boxes.push(box(cx + width * offset, fy + 0.5, frontZ, width * 0.16, 0.72, 0.07, 'window'));
        }
        boxes.push(box(cx, fy + 0.02, frontZ + inwardZ * 0.16, width * 0.82, 0.1, 0.3, 'trim'));
      }
      break;
    }
    case 'arcade': {
      const bodyH = Math.min(height, 3.2);
      boxes.push(box(cx, y + bodyH / 2, cz + inwardZ * depth * 0.16, width * 0.86, bodyH, depth * 0.5, 'wall'));
      boxes.push(box(cx, y + 1.15, cz + inwardZ * depth * 0.16, width * 0.68, 1.5, depth * 0.42, 'glass'));
      for (let index = 0; index <= 3; index++) {
        const px = x0 + 0.3 + (index * (width - 0.6)) / 3;
        boxes.push(box(px, y + 1.5, frontZ + inwardZ * 0.35, 0.16, 3.0, 0.16, 'wood'));
      }
      boxes.push(box(cx, y + 2.7, frontZ + inwardZ * 0.45, width, 0.1, 1.4, 'fabric'));
      boxes.push(box(cx, y + 3.0, cz, width * 0.94, 0.16, depth * 0.9, 'roof'));
      break;
    }
    case 'context':
    default:
      boxes.push(box(cx, y + height / 2, cz, width * 0.8, height, depth * 0.7, 'wall'));
      boxes.push(box(cx, y + height + 0.15, cz, width * 0.9, 0.3, depth * 0.8, 'roof'));
      for (const offset of [-0.25, 0.25]) {
        boxes.push(box(cx + width * offset, y + 2.0, frontZ, width * 0.2, 0.8, 0.07, 'window'));
        boxes.push(box(cx + width * offset, y + 3.2, frontZ, width * 0.2, 0.8, 0.07, 'window'));
      }
      boxes.push(box(cx, y + 0.7, frontZ, 0.8, 1.4, 0.08, 'door'));
      break;
  }

  return boxes;
}

function buildBaseGround(stage: Stage): SceneAabb[] {
  const apron = [
    box(
      (BASE_MIN_X + CANAL_X0) / 2,
      -0.06,
      (BASE_MIN_Z + BASE_MAX_Z) / 2,
      CANAL_X0 - BASE_MIN_X,
      0.08,
      BASE_MAX_Z - BASE_MIN_Z,
      'stone',
    ),
    box(
      (CANAL_X1 + BASE_MAX_X) / 2,
      -0.06,
      (BASE_MIN_Z + BASE_MAX_Z) / 2,
      BASE_MAX_X - CANAL_X1,
      0.08,
      BASE_MAX_Z - BASE_MIN_Z,
      'stone',
    ),
  ];
  addGround(stage, stage.app.root, apron, 'street', 'ground:base');
  return [aabbOfBoxes(apron)].filter((aabb): aabb is SceneAabb => aabb !== null);
}

/** Tolerance for the containment test; patch edges are authored exactly. */
const GROUND_EPSILON = 1e-6;

/**
 * True only when the block's whole footprint is covered by the union of the
 * composition paving patches. A partial/boundary intersection keeps the old
 * paving, so a neighbour block never falls back to the flat base apron.
 */
function areaUsesComposedGround(area: AreaAddress, patches: readonly PlacePavingPatch[]): boolean {
  const offset = areaOffset(area);
  const x0 = offset.x;
  const x1 = offset.x + BLOCK_X;
  const z0 = offset.z;
  const z1 = offset.z + BLOCK_Z;

  // Sweep the block in x, splitting at every patch edge that crosses it.
  const cuts = new Set<number>([x0, x1]);
  for (const patch of patches) {
    if (patch.x1 <= x0 + GROUND_EPSILON || patch.x0 >= x1 - GROUND_EPSILON) continue;
    cuts.add(Math.min(Math.max(patch.x0, x0), x1));
    cuts.add(Math.min(Math.max(patch.x1, x0), x1));
  }
  const xs = [...cuts].sort((a, b) => a - b);

  for (let index = 0; index + 1 < xs.length; index++) {
    const left = xs[index];
    const right = xs[index + 1];
    if (left === undefined || right === undefined || right - left <= GROUND_EPSILON) continue;
    const mid = (left + right) / 2;

    // Union of the z spans of every patch covering this x slice.
    const spans: { a: number; b: number }[] = [];
    for (const patch of patches) {
      if (patch.x0 - GROUND_EPSILON <= mid && patch.x1 + GROUND_EPSILON >= mid) {
        const a = Math.max(patch.z0, z0);
        const b = Math.min(patch.z1, z1);
        if (b > a) spans.push({ a, b });
      }
    }
    spans.sort((a, b) => a.a - b.a);

    let covered = z0;
    for (const span of spans) {
      if (span.a > covered + GROUND_EPSILON) return false;
      covered = Math.max(covered, span.b);
      if (covered >= z1 - GROUND_EPSILON) break;
    }
    if (covered < z1 - GROUND_EPSILON) return false;
  }
  return true;
}

function addWorldBoxes(
  stage: Stage,
  boxes: readonly Box[],
  palette: number,
  accent: number,
  name: string,
  seed?: number,
): void {
  if (boxes.length === 0) return;
  addBoxes(stage, stage.app.root, boxes, stage.materials.lookup(palette, accent, undefined, seed), name);
}

/**
 * Composition paving, kerbs, plaza features and crossings, built once in world
 * space at the stage root. Areas inside its footprint skip their old plates.
 */
function buildPlaceGround(stage: Stage, composition: PlaceComposition): SceneAabb[] {
  const plan = composition.ground;
  const paving = pavingBoxes(plan);
  const curbs = curbBoxes(plan);
  const crossings = crossingBoxes(plan);
  const features = plan.features.flatMap((feature) => featureBoxes(feature));

  addWorldBoxes(stage, paving, 4, 2, 'place-ground-paving');
  addWorldBoxes(stage, curbs, 4, 2, 'place-ground-curbs');
  addWorldBoxes(stage, features, 0, 2, 'place-ground-features');
  addWorldBoxes(stage, crossings, 4, 2, 'place-ground-crossings');

  const occluders: SceneAabb[] = [];
  pushAabb(occluders, paving);
  pushAabb(occluders, curbs);
  pushAabb(occluders, features);
  pushAabb(occluders, crossings);
  return occluders;
}

const CANAL_EXTENSION_WIDTH = 3.4;

function boxFromQuad(quad: readonly { x: number; z: number }[], y: number, height: number): Box {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const point of quad) {
    minX = Math.min(minX, point.x);
    minZ = Math.min(minZ, point.z);
    maxX = Math.max(maxX, point.x);
    maxZ = Math.max(maxZ, point.z);
  }
  return box((minX + maxX) / 2, y, (minZ + maxZ) / 2, maxX - minX, height, maxZ - minZ, 'stone');
}

/** The composed canal: ribbon water, banks, bridges and background continuations. */
function buildCanal(stage: Stage, composition: PlaceComposition): SceneAabb[] {
  const root = new Entity('canal');
  stage.app.root.addChild(root);
  const plan = composition.canal;

  // A continuous bed under the whole canal strip, so the band outside the
  // composed span never shows a void between the two base aprons.
  const bed = [
    box(
      (CANAL_X0 + CANAL_X1) / 2,
      -0.6,
      (BASE_MIN_Z + BASE_MAX_Z) / 2,
      CANAL_X1 - CANAL_X0,
      0.12,
      BASE_MAX_Z - BASE_MIN_Z,
      'stone',
    ),
  ];
  addBoxes(stage, root, bed, stage.materials.lookup(4, 2), 'canal-bed');

  const water = canalWaterQuads(plan).map((quad) => boxFromQuad(quad, plan.waterY, 0.08));
  const first = plan.points[0];
  const last = plan.points[plan.points.length - 1];
  if (first !== undefined) {
    const northZ0 = BASE_MIN_Z;
    const northZ1 = first.z;
    if (northZ1 > northZ0) {
      water.push(
        box(
          first.x,
          plan.waterY,
          (northZ0 + northZ1) / 2,
          CANAL_EXTENSION_WIDTH,
          0.08,
          northZ1 - northZ0,
          'stone',
        ),
      );
    }
  }
  if (last !== undefined) {
    const southZ0 = last.z;
    const southZ1 = BASE_MAX_Z;
    if (southZ1 > southZ0) {
      water.push(
        box(
          last.x,
          plan.waterY,
          (southZ0 + southZ1) / 2,
          CANAL_EXTENSION_WIDTH,
          0.08,
          southZ1 - southZ0,
          'stone',
        ),
      );
    }
  }
  addBoxes(stage, root, water, () => stage.materials.water(), 'canal-water');

  const banks = canalBankBoxes(plan);
  addBoxes(stage, root, banks, stage.materials.lookup(4, 2), 'canal-banks');
  const bridges = canalBridgeBoxes(plan);
  addBoxes(stage, root, bridges, stage.materials.lookup(4, 2), 'canal-bridges');

  const occluders: SceneAabb[] = [];
  pushAabb(occluders, bed);
  pushAabb(occluders, water);
  pushAabb(occluders, banks);
  pushAabb(occluders, bridges);
  return occluders;
}

function pointAlongPolyline(
  points: readonly { x: number; z: number }[],
  at: number,
): { x: number; z: number } {
  let total = 0;
  const lengths: number[] = [];
  for (let index = 0; index + 1 < points.length; index++) {
    const a = points[index];
    const b = points[index + 1];
    if (a === undefined || b === undefined) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    lengths.push(length);
    total += length;
  }
  let wanted = Math.min(1, Math.max(0, at)) * total;
  for (let index = 0; index + 1 < points.length; index++) {
    const a = points[index];
    const b = points[index + 1];
    const length = lengths[index] ?? 0;
    if (a === undefined || b === undefined) continue;
    if (wanted <= length || index + 2 === points.length) {
      const t = length > 0 ? Math.min(1, wanted / length) : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    wanted -= length;
  }
  const first = points[0] ?? { x: 0, z: 0 };
  return { x: first.x, z: first.z };
}

/** The composed elevated railway, plus the static ambient train on its deck. */
function buildRailway(stage: Stage, composition: PlaceComposition): SceneAabb[] {
  const root = new Entity('railway');
  stage.app.root.addChild(root);
  const plan = composition.railway;
  const { deck, piers, wall } = railwayBoxes(plan);
  addBoxes(stage, root, deck, stage.materials.lookup(4, 2), 'railway-deck');
  addBoxes(stage, root, piers, stage.materials.lookup(4, 2), 'railway-piers');
  addBoxes(stage, root, wall, stage.materials.lookup(4, 2), 'railway-wall');

  const trainAt = pointAlongPolyline(plan.points, plan.trainAt);
  const metal: Box[] = [box(trainAt.x, plan.deckY + 0.95, trainAt.z, 18, 1.25, 1.25, 'metal')];
  const windows: Box[] = [];
  for (let offset = -8; offset <= 8; offset += 1.8) {
    windows.push(box(trainAt.x + offset, plan.deckY + 1.02, trainAt.z + 0.64, 1.0, 0.5, 0.06, 'window'));
    windows.push(box(trainAt.x + offset, plan.deckY + 1.02, trainAt.z - 0.64, 1.0, 0.5, 0.06, 'window'));
  }
  addBoxes(stage, root, metal, stage.materials.lookup(4, 2), 'railway-train');
  addBoxes(stage, root, windows, stage.materials.lookup(0, 2), 'railway-train-windows', BUILDING_MESH_OPTIONS);

  const occluders: SceneAabb[] = [];
  pushAabb(occluders, deck);
  pushAabb(occluders, piers);
  pushAabb(occluders, wall);
  pushAabb(occluders, metal);
  pushAabb(occluders, windows);
  return occluders;
}

/** The periodic greater-city mass beyond the composed blocks. */
function buildGreaterCity(stage: Stage): SceneAabb[] {
  const groups: Box[][] = [[], [], []];
  const occluders: SceneAabb[] = [];
  for (const building of greaterCityBuildings()) {
    const height = building.height;
    const group = groups[building.group];
    if (!group) continue;
    const body: Box[] = [];
    if (building.axis === 'z') {
      body.push(box(building.x, height / 2, building.z, building.width, height, building.depth, 'wall'));
      body.push(box(building.x, height + 0.12, building.z, building.width + 0.1, 0.24, building.depth + 0.1, 'roof'));
      body.push(
        box(building.x, height * 0.55, building.z + building.depth / 2, building.width * 0.8, 0.5, 0.06, 'window'),
      );
    } else {
      body.push(box(building.x, height / 2, building.z, building.depth, height, building.width, 'wall'));
      body.push(box(building.x, height + 0.12, building.z, building.depth + 0.1, 0.24, building.width + 0.1, 'roof'));
      body.push(
        box(building.x + building.depth / 2, height * 0.55, building.z, 0.06, 0.5, building.width * 0.8, 'window'),
      );
    }
    group.push(...body);
    pushAabb(occluders, body);
  }
  groups.forEach((boxes, index) => {
    if (boxes.length === 0) return;
    addBoxes(stage, stage.app.root, boxes, stage.materials.lookup(index, index % 5), `greater-city-${index}`);
  });
  return occluders;
}

interface AreaBuildOptions {
  /** The composed world ground already covers this block's paving. */
  suppressPaving: boolean;
  /** The composition life layer replaces the old per-area greenery hedge. */
  skipGreenery: boolean;
}

/** One required composed block: ground, public rooms, empty sites and ambient mass. */
function buildAreaBlock(stage: Stage, area: AreaAddress, options: AreaBuildOptions): AreaView {
  const composition = compositionForArea(area);
  const [a, b] = area;
  const key = areaKey(area);
  const offset = areaOffset(area);
  const root = new Entity(`city-area-${a}-${b}`);
  root.setPosition(offset.x, 0, offset.z);
  stage.app.root.addChild(root);

  // Plates, lane and sidewalks for the block itself. A far area outside the
  // base apron gets a local ground patch so its plate never floats.
  if (
    offset.x < BASE_MIN_X ||
    offset.x + BLOCK_X > BASE_MAX_X ||
    offset.z < BASE_MIN_Z ||
    offset.z + BLOCK_Z > BASE_MAX_Z
  ) {
    addGround(
      stage,
      root,
      [box(BLOCK_X / 2, -0.04, BLOCK_Z / 2, BLOCK_X + STREET * 2, 0.08, BLOCK_Z + STREET * 2, 'stone')],
      'street',
      `patch:${key}`,
    );
  }
  if (!options.suppressPaving) {
    const plates = [
      box(BLOCK_X / 2, PLATE / 2, SITE_TILE, BLOCK_X, PLATE, 2 * SITE_TILE, 'stone'),
      box(BLOCK_X / 2, PLATE / 2, 2 * SITE_TILE + LANE + SITE_TILE, BLOCK_X, PLATE, 2 * SITE_TILE, 'stone'),
    ];
    addGround(stage, root, plates, 'sidewalk', `plates:${key}`);
    addGround(stage, root, [box(BLOCK_X / 2, 0.02, LANE_CENTER_Z, BLOCK_X, 0.04, LANE, 'stone')], 'lane', `lane:${key}`);
    const sidewalks: Box[] = [
      box(BLOCK_X / 2, 0.03, -SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
      box(BLOCK_X / 2, 0.03, 2 * SITE_TILE + SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
      box(BLOCK_X / 2, 0.03, 2 * SITE_TILE + LANE - SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
      box(BLOCK_X / 2, 0.03, BLOCK_SOUTH_Z + SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
    ];
    addGround(stage, root, sidewalks, 'sidewalk', `sidewalks:${key}`);
  }

  const siteOccluders = new Map<string, SceneAabb>();
  const contextOccluders: SceneAabb[] = [];

  // One shared paving surface per public room.
  if (!options.suppressPaving) {
    for (const room of composition.publicRooms) {
      const rx = room.rect.x1 - room.rect.x0;
      const rz = room.rect.z1 - room.rect.z0;
      const cx = (room.rect.x0 + room.rect.x1) / 2;
      const cz = (room.rect.z0 + room.rect.z1) / 2;
      const paving = box(cx, PLATE + 0.006, cz, rx, 0.012, rz, 'stone');
      addGround(stage, root, [paving], roomPaving(room), `room:${key}:${room.id}`);
      pushAabb(contextOccluders, [paving], offset);
      if (room.id === 'pocket-park') {
        const path = box(cx, PLATE + 0.014, cz, 1.4, 0.012, rz * 0.94, 'stone');
        addGround(stage, root, [path], 'sidewalk', `room-path:${key}:${room.id}`);
        pushAabb(contextOccluders, [path], offset);
      }
    }
  }

  const emptyEntities = new Map<string, Entity>();
  const roomBySite = new Map<string, PublicRoom>();
  for (const room of composition.publicRooms) {
    for (const siteKey of room.siteKeys) roomBySite.set(siteKey, room);
  }
  for (const site of composition.sites) {
    const room = roomBySite.get(site.key);
    if (room === undefined) continue;
    const palette = (site.local[0] + site.local[1]) % 6;
    const accent = site.local[0] % 5;
    const detail = emptyTreatmentBoxes(site, room);
    const entity = addBoxes(stage, root, detail.boxes, stage.materials.lookup(palette, accent), `empty:${site.key}`, {
      seed: fnv1a32(site.key),
    });
    if (detail.water.length > 0) {
      addBoxes(stage, entity, detail.water, () => stage.materials.water(), `water:${site.key}`);
    }
    const occluder = aabbOfBoxes([...detail.boxes, ...detail.water], offset);
    if (occluder !== null) siteOccluders.set(site.key, occluder);
    emptyEntities.set(site.key, entity);
  }

  for (const volume of composition.ambient) {
    const mass = volume.kind === 'landmark' ? buildLandmark(volume) : buildAmbientMass(volume);
    const fallbackPalette = fnv1a32(volume.id) % 6;
    const fallbackAccent = fnv1a32(`${volume.id}:accent`) % 5;
    const volumeBoxes = mass.boxes.length > 0 ? mass.boxes : ambientMassBoxes(volume);
    const palette = mass.boxes.length > 0 ? mass.palette : fallbackPalette;
    const accent = mass.boxes.length > 0 ? mass.accent : fallbackAccent;
    addBoxes(stage, root, volumeBoxes, stage.materials.lookup(palette, accent, undefined, fnv1a32(volume.id)), volume.id, {
      ...BUILDING_MESH_OPTIONS,
      seed: fnv1a32(volume.id),
    });
    pushAabb(contextOccluders, volumeBoxes, offset);
    if (
      volume.kind === 'landmark' ||
      volume.kind === 'focal-point' ||
      volume.kind === 'market' ||
      volume.kind === 'inn' ||
      volume.kind === 'shophouse'
    ) {
      stage.lamps.add({
        kind: 'lantern',
        position: {
          x: offset.x + (volume.footprint.x0 + volume.footprint.x1) / 2,
          y: PLATE + Math.min(volume.height, 5),
          z: offset.z + (volume.footprint.z0 + volume.footprint.z1) / 2,
        },
        color: [1, 0.78, 0.5],
        intensity: 1.1,
        range: 5.5,
        glowSize: 5,
        groundY: PLATE,
      });
    }
  }

  // Two street lamps on the lane sidewalk.
  for (const localX of [4, 12]) {
    const localZ = 2 * SITE_TILE + SIDEWALK / 2;
    const lampBoxes = [
      box(localX, PLATE + 1.8, localZ, 0.12, 3.6, 0.12, 'metal'),
      box(localX, PLATE + 3.55, localZ, 0.42, 0.12, 0.42, 'metal'),
      box(localX, PLATE + 3.47, localZ, 0.28, 0.06, 0.28, 'lamp'),
    ];
    addBoxes(stage, root, lampBoxes, stage.materials.lookup(4, 2), `street-lamp-${key}-${localX}`);
    pushAabb(contextOccluders, lampBoxes, offset);
    stage.lamps.add({
      kind: 'street',
      position: { x: offset.x + localX, y: PLATE + 3.4, z: offset.z + localZ },
      color: [1, 0.78, 0.52],
      intensity: 1.1,
      range: 6.5,
      spot: { innerAngle: 20, outerAngle: 60, pitch: 0 },
      glowSize: 7,
      glowScale: 0.5,
      groundY: PLATE,
    });
  }

  if (!options.skipGreenery) {
    const greenery: Box[] = [];
    const greeneryRng = mulberry32(fnv1a32(`greenery:${key}`));
    for (const localX of [4, 8, 12]) {
      addTree(greenery, localX, -SIDEWALK / 2, 0.55 + greeneryRng() * 0.12, greeneryRng);
      addTree(greenery, localX, BLOCK_SOUTH_Z + SIDEWALK / 2, 0.55 + greeneryRng() * 0.12, greeneryRng);
    }
    addBoxes(stage, root, greenery, stage.materials.lookup(2, 1), `greenery:${key}`);
    pushAabb(contextOccluders, greenery, offset);
  }

  return { composition, root, emptyEntities, siteOccluders, contextOccluders };
}

function statusLine(deviceType: string, conflicts: number, changed: number): string {
  const parts = [deviceType];
  if (conflicts > 0) {
    parts.push(`${conflicts} stored placement conflict${conflicts === 1 ? '' : 's'} — showing resolved lots`);
  }
  if (changed > 0) {
    parts.push(`${changed} thread${changed === 1 ? '' : 's'} changed lot; existing buildings kept`);
  }
  return parts.join(' · ');
}

/**
 * Slight line-of-sight keep-outs for the review anchors: one circle at the
 * anchor's camera position and three along the first half of the
 * camera→target segment. The math mirrors CameraRig exactly (Euler
 * `-pitch, yaw, 0`, forward is local -Z) and only keeps planted props out of
 * the lens; it never changes an anchor.
 */
function anchorSightlineKeepOuts(
  anchors: Iterable<CitySceneCameraState>,
): { x: number; z: number; radius: number }[] {
  const out: { x: number; z: number; radius: number }[] = [];
  for (const anchor of anchors) {
    const rotation = new Quat().setFromEulerAngles(-anchor.pitch, anchor.yaw, 0);
    const forward = rotation.transformVector(Vec3.FORWARD, new Vec3());
    const targetX = anchor.target[0];
    const targetZ = anchor.target[2];
    const cameraX = targetX - forward.x * anchor.distance;
    const cameraZ = targetZ - forward.z * anchor.distance;
    out.push({ x: cameraX, z: cameraZ, radius: 3.2 });
    const dx = cameraX - targetX;
    const dz = cameraZ - targetZ;
    for (const fraction of [0.15, 0.3, 0.45]) {
      out.push({ x: cameraX - dx * fraction, z: cameraZ - dz * fraction, radius: 1.6 });
    }
  }
  return out;
}

export async function createCityScene(canvas: HTMLCanvasElement, options: CitySceneOptions): Promise<CitySceneHandle> {
  let stage: Stage | null = null;
  let projection: SceneProjection | null = null;
  let conflicts: LotConflict[] = [];
  let latestEntries: Entry[] = [];
  let baselineLoaded = false;
  let storageFailure = false;
  let applySnapshot: () => void = () => undefined;
  const pendingCommits: Entry[] = [];
  const builtAreas = new Map<string, AreaView>();
  const emptyEntities = new Map<string, Entity>();
  const buildingViews = new Map<string, BuildingView>();
  const pickables: BuildingView[] = [];
  /** Ambient, empty-site, ground and context surfaces that can hide a building. */
  const occluders: SceneAabb[] = [];
  /** Empty-site occluders by site, removed when a building occupies the site. */
  const siteOccluders = new Map<string, SceneAabb>();

  const report = (changed = 0): void => {
    if (options.onStatus === undefined) return;
    const deviceType = stage?.deviceType ?? 'City';
    const line = statusLine(deviceType, conflicts.length, changed);
    options.onStatus(storageFailure ? `${line} · saved placements unavailable` : line);
  };

  // Register before the first await, so a Save during graphics initialization
  // is retained. The note UI replays entries committed before this listener.
  const unsubscribe = options.thoughts?.onCommitted((entry) => {
    if (!baselineLoaded) {
      pendingCommits.push(entry);
      return;
    }
    latestEntries = mergeCommittedEntries(latestEntries, [entry]);
    applySnapshot();
  });

  const baselinePromise = backfillLots(options.store).then(
    (result) => ({ ok: true as const, result }),
    (error: unknown) => ({ ok: false as const, error }),
  );

  stage = await Stage.create(canvas, {
    time: options.time ?? 'dusk',
    weather: options.weather ?? 'clear',
    quality: options.quality ?? 'high',
  });

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 220,
    initial: OVERVIEW,
  });
  rig.onViewChanged = () => {
    stage?.setFocus(rig.current.target, rig.current.distance);
    stage?.markViewChanged();
  };
  stage.setFocus(rig.current.target, rig.current.distance);
  stage.onUpdate((dt) => {
    rig.update(dt);
    stage?.setFocus(rig.current.target, rig.current.distance);
  });

  const cameraComponent: CameraComponent | undefined = stage.camera.camera;
  const pickThread = (clientX: number, clientY: number): string | null => {
    if (!cameraComponent) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const near = cameraComponent.screenToWorld(clientX - rect.left, clientY - rect.top, cameraComponent.nearClip);
    const far = cameraComponent.screenToWorld(clientX - rect.left, clientY - rect.top, cameraComponent.farClip);
    const candidates = pickables.map((view) => ({ threadId: view.threadId, bounds: view.bounds }));
    return pickKnowledgeThread(
      { x: near.x, y: near.y, z: near.z },
      { x: far.x - near.x, y: far.y - near.y, z: far.z - near.z },
      candidates,
      occluders,
    );
  };
  rig.onTap = (clientX, clientY) => {
    const threadId = pickThread(clientX, clientY);
    if (threadId !== null) {
      options.thoughts?.openThought(threadId);
    }
  };

  const placeComposition = buildPlaceComposition();
  const placeHasLife = placeComposition.props.length + placeComposition.vegetation.length > 0;

  occluders.push(...buildBaseGround(stage));
  occluders.push(...buildPlaceGround(stage, placeComposition));
  occluders.push(...buildCanal(stage, placeComposition));
  occluders.push(...buildRailway(stage, placeComposition));
  occluders.push(...buildGreaterCity(stage));

  const ensureAreas = (areas: readonly AreaAddress[]): void => {
    if (stage === null) return;
    const built = new Set(builtAreas.keys());
    for (const area of missingAreas(built, areas)) {
      const key = areaKey(area);
      if (built.has(key)) continue;
      const view = buildAreaBlock(stage, area, {
        suppressPaving: areaUsesComposedGround(area, placeComposition.ground.patches),
        skipGreenery: placeHasLife,
      });
      builtAreas.set(key, view);
      built.add(key);
      for (const [siteKey, entity] of view.emptyEntities) {
        emptyEntities.set(siteKey, entity);
      }
      for (const [siteKey, aabb] of view.siteOccluders) {
        siteOccluders.set(siteKey, aabb);
        occluders.push(aabb);
      }
      occluders.push(...view.contextOccluders);
    }
  };

  const addBuilding = (building: SceneBuilding): BuildingView | null => {
    if (stage === null) return null;
    const activeStage = stage;
    const view = builtAreas.get(areaKey(building.site.area));
    if (view === undefined) return null;
    const accent = building.family === 'cafe' ? 2 : 4;
    const palette = building.family === 'cafe' ? 0 : 3;
    const anchor = building.output.anchors.sign;
    const sign = activeStage.materials.signMaterial(
      building.title,
      accent,
      anchor.w,
      anchor.h,
      (building.seed % 997) / 997,
    );
    const entity = addBoxes(
      activeStage,
      view.root,
      building.output.boxes,
      activeStage.materials.lookup(palette, accent, sign, building.seed),
      `knowledge:${building.threadId}`,
      { ...BUILDING_MESH_OPTIONS, seed: building.seed, separate: ['sign'] as MaterialId[] },
    );

    // Connect the new entrance to the existing frontage and sidewalk. This is
    // an addition only; the empty treatment is disabled below.
    const { frontage } = building.site;
    addBoxes(
      activeStage,
      view.root,
      [
        box(
          (frontage.x0 + frontage.x1) / 2,
          PLATE + 0.01,
          (frontage.z0 + frontage.z1) / 2,
          building.family === 'cafe' ? 1.9 : 1.4,
          0.016,
          frontage.z1 - frontage.z0,
          'stone',
        ),
      ],
      () => activeStage.materials.ground(building.family === 'cafe' ? 'plaza' : 'sidewalk'),
      `approach:${building.threadId}`,
    );

    const offset = areaOffset(building.site.area);
    const { bounds } = building.output;
    return {
      threadId: building.threadId,
      entity,
      bounds: {
        minX: bounds.min.x + offset.x,
        minY: bounds.min.y,
        minZ: bounds.min.z + offset.z,
        maxX: bounds.max.x + offset.x,
        maxY: bounds.max.y,
        maxZ: bounds.max.z + offset.z,
      },
    };
  };

  const publish = (additions: readonly SceneBuilding[]): void => {
    if (stage === null || additions.length === 0) return;
    for (const building of additions) {
      if (buildingViews.has(building.threadId)) continue;
      const view = addBuilding(building);
      if (view === null) {
        console.error(`No composed area for thread ${building.threadId} at ${building.site.siteKey}`);
        continue;
      }
      const empty = emptyEntities.get(building.site.siteKey);
      if (empty !== undefined) empty.enabled = false;
      // The empty treatment's occluder must not block the new building's own
      // frontage after the site becomes occupied.
      const siteOccluder = siteOccluders.get(building.site.siteKey);
      if (siteOccluder !== undefined) {
        const index = occluders.indexOf(siteOccluder);
        if (index !== -1) occluders.splice(index, 1);
        siteOccluders.delete(building.site.siteKey);
      }
      buildingViews.set(building.threadId, view);
      pickables.push(view);
    }
    stage.markSceneChanged('city');
  };

  applySnapshot = (): void => {
    if (stage === null) return;
    try {
      const placement = projectPlacement(latestEntries);
      const next = projectScene(placement);
      const diff = diffScene(projection, next);
      ensureAreas(diff.areas);
      publish(diff.additions);
      projection = next;
      conflicts = next.conflicts;
      report(diff.changed.length);
    } catch (error) {
      // Keep already published instances and the note flow usable; surface the
      // failed update instead of presenting an empty or moved city.
      console.error(error);
      options.onStatus?.('City update unavailable — your notes still work.');
    }
  };

  ensureAreas(OPENING_CONTEXT_AREAS);
  report();

  const baseline = await baselinePromise;
  baselineLoaded = true;
  let baselineResult: LotBackfillResult | null = null;
  if (baseline.ok) {
    baselineResult = baseline.result;
  } else {
    storageFailure = true;
    console.error(baseline.error);
  }
  latestEntries = mergeCommittedEntries(baselineResult?.entries ?? [], pendingCommits);
  pendingCommits.length = 0;
  applySnapshot();

  // Public-space life is mounted exactly once, after the note buildings exist,
  // so occupied and fixture sites are kept clear. A later Save only publishes a
  // building; the static life layer is never rebuilt.
  const fixtureSiteKeys = new Set<string>([PLACE_FIXTURE_SITES.cafe, PLACE_FIXTURE_SITES.apartment]);
  const occupiedSiteKeys =
    (projection as SceneProjection | null)?.occupiedSiteKeys ?? new Set<string>();
  const lifeKeepOuts: { x: number; z: number; radius: number }[] = [];
  for (const view of builtAreas.values()) {
    for (const site of view.composition.sites) {
      if (!occupiedSiteKeys.has(site.key) && !fixtureSiteKeys.has(site.key)) continue;
      const siteOffset = areaOffset(site.area);
      lifeKeepOuts.push({
        x: siteOffset.x + site.envelope.center.x,
        z: siteOffset.z + site.envelope.center.z,
        radius: Math.max(site.envelope.width, site.envelope.depth) / 2 + 0.4,
      });
    }
  }
  // Review-camera sightline clearance: 7 anchors × 4 circles = 28, plus the
  // occupied/fixture site circles above (2 in both fixture modes).
  lifeKeepOuts.push(...anchorSightlineKeepOuts(Object.values(placeComposition.anchors)));
  const placeLife = buildPlaceLife(stage, stage.app.root, placeComposition, { exclude: lifeKeepOuts });
  if (placeLife.entities.length > 0) stage.markSceneChanged('city');

  return {
    deviceType: stage.deviceType,
    status: () => ({
      buildings: buildingViews.size,
      areas: builtAreas.size,
      conflicts: conflicts.length,
    }),
    setCamera: (state) => {
      rig.jumpTo({
        target: new Vec3(state.target[0], state.target[1], state.target[2]),
        yaw: state.yaw,
        pitch: state.pitch,
        distance: state.distance,
      });
      stage?.setFocus(rig.current.target, rig.current.distance);
      stage?.markViewChanged();
    },
    cameraState: () => ({
      target: [rig.current.target.x, rig.current.target.y, rig.current.target.z],
      // Normalise the orbit angle so the same orientation records the same pose.
      yaw: ((rig.current.yaw % 360) + 360) % 360,
      pitch: rig.current.pitch,
      distance: rig.current.distance,
    }),
    dispose: () => {
      unsubscribe?.();
    },
  };
}
