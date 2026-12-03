/**
 * Review-only city blockout (city-renderer Tasks 1.1–1.3).
 *
 * URL: `?blockout` with optional `time`, `weather`, `quality`, `view`,
 * `occupied` / `comparison=1`, `overlay`, and the review-only `probe=1`,
 * `proof=1` and `forms=1` modes. It is a review view, not the primary page.
 * `?gallery` and `?bench` keep their existing precedence in `main.ts`.
 *
 * The scene renders a composed fragment of the larger city around the opening:
 * a canal with embankments, towpath and an arch bridge on the east edge, an
 * elevated railway behind the north frontage, continuous varied lane frontage,
 * and four public rooms (fountain plaza, market terrace, pocket park and
 * canal-side promenade) shared by the empty reservable sites. The review-only
 * comparison layer adds four manually authored masks on reserved sites: café
 * initial, café grown horizontally, apartment initial, and apartment grown
 * vertically. They prove spatial fit only: no note, thread, selection,
 * knowledge state, assembly contract or production growth participates here.
 */
import { BoundingBox, Color, Entity, StandardMaterial, Vec3 } from 'playcanvas';
import { box } from '../core/kit';
import type { Box } from '../core/kit';
import { fnv1a32 } from '../core/hash';
import { mulberry32 } from '../core/prng';
import { boxesBounds, boxesToEntity } from './boxMesh';
import type { BoxMeshOptions, MaterialLookup } from './boxMesh';
import { CameraRig } from './cameraRig';
import type { CameraState } from './cameraRig';
import { BUILDING_MESH_OPTIONS } from './cityMaterials';
import type { GroundKind } from './cityMaterials';
import { TIMES_OF_DAY, WEATHERS } from './environment';
import type { TimeOfDay, Weather } from './environment';
import { BLOCK_X, BLOCK_Z, LANE, PLATE, SIDEWALK, STREET } from './layout';
import {
  CANAL_X0,
  CANAL_X1,
  PERIOD_Z,
  RAILWAY_WORLD,
  areaOffset,
  canalWorldRect,
  compositionForArea,
  greaterCityBuildings,
  layersForSites,
  placementForSite,
  siteKeyForLot,
} from './reservedSites';
import type {
  AmbientVolume,
  AreaAddress,
  AreaComposition,
  PublicRoom,
  Rect,
  Site,
  SitePlacement,
} from './reservedSites';
import { Stage } from './stage';
import type { Quality } from './stage';
import { buildContractProbe } from './contractProbe';
import type { ContractProbeFixture, ProbeVariant } from './contractProbe';
import { buildAssemblyProof } from './assembly/proof';
import type { AssemblyProofData } from './assembly/proof';
import { buildInitialForms } from './assembly/forms';
import type { InitialFormsData } from './assembly/forms';
import type { AssemblyFamily } from './assembly/types';
import { createDebugPanel } from '../ui/debugPanel';

const LANE_CENTER_Z = 2 * 4 + LANE / 2;
const SITE_TILE = 4;

/**
 * The composed blocks rendered as one city fragment: the opening block, the
 * extension beside the east seam, and enough neighbouring blocks west, north
 * and south that the perimeter reads as a continuing city rather than a stage.
 */
export const RENDERED_AREAS: readonly AreaAddress[] = (() => {
  const areas: AreaAddress[] = [];
  for (let b = -2; b <= 2; b++) {
    for (let a = -3; a <= 3; a++) {
      areas.push([a, b]);
    }
  }
  return areas;
})();

/**
 * Named review poses. The four comparison masses sit on the north row
 * (`[0…3, 0]`), which fronts the north street and leaves the lane ambient mass
 * behind them instead of between the camera and the façades. Overview, street,
 * oblique and entrance poses are shared by the zero-note and comparison states
 * so the captures are tied.
 */
const VIEWS: Record<string, CameraState> = {
  overview: {
    target: new Vec3(10, 3, 4),
    yaw: 0,
    pitch: 32,
    distance: 92,
  },
  street: {
    target: new Vec3(BLOCK_X / 2, 4.2, 4),
    yaw: 0,
    pitch: 18,
    distance: 46,
  },
  compareStreet: {
    // The manual masses front the north street, so their entrances read from
    // the north side even though the zero-note street view looks from the lane.
    target: new Vec3(BLOCK_X / 2, 3.4, 3),
    yaw: 180,
    pitch: 18,
    distance: 40,
  },
  oblique: {
    target: new Vec3(BLOCK_X / 2, 1, 2),
    yaw: 20,
    pitch: 45,
    distance: 44,
  },
  overlay: {
    target: new Vec3(BLOCK_X / 2, 0, 3.5),
    yaw: 0,
    pitch: 58,
    distance: 38,
  },
  entrance: {
    target: new Vec3(BLOCK_X / 2, 1, 2.4),
    yaw: 180,
    pitch: 20,
    distance: 28,
  },
  reserved: {
    target: new Vec3(6, 1, 23.5),
    yaw: 0,
    pitch: 20,
    distance: 13,
  },
  lane: {
    target: new Vec3(BLOCK_X / 2, 1.6, LANE_CENTER_Z),
    yaw: 270,
    pitch: 18,
    distance: 30,
  },
  seam: {
    target: new Vec3(CANAL_X0 + 3.5, 1.2, 12.5),
    yaw: 300,
    pitch: 20,
    distance: 30,
  },
  site: {
    target: new Vec3(6, 1, 24),
    yaw: 0,
    pitch: 16,
    distance: 10,
  },
  canalOverview: {
    target: new Vec3(CANAL_X0 + 3.5, 0, 10),
    yaw: 315,
    pitch: 26,
    distance: 34,
  },
  canalClose: {
    target: new Vec3(CANAL_X0 + 3.5, 0, 6),
    yaw: 0,
    pitch: 16,
    distance: 18,
  },
  railwayOverview: {
    target: new Vec3(9, 6.6, RAILWAY_WORLD.cz),
    yaw: 0,
    pitch: 18,
    distance: 46,
  },
  railwayClose: {
    target: new Vec3(10, 6.6, RAILWAY_WORLD.cz),
    yaw: 45,
    pitch: 12,
    distance: 26,
  },
  perimeterWest: {
    target: new Vec3(-28, 2.4, 10),
    yaw: 90,
    pitch: 24,
    distance: 76,
  },
  perimeterNorth: {
    target: new Vec3(9, 2.4, -20),
    yaw: 0,
    pitch: 24,
    distance: 66,
  },
  perimeterSouth: {
    target: new Vec3(9, 2.4, 48),
    yaw: 180,
    pitch: 24,
    distance: 66,
  },
  // Task 3.1: matched poses for the review-only contract probe on site [0, 0].
  probeStreet: {
    target: new Vec3(2, 1.2, 2.4),
    // Offset from the viaduct pier line (piers every 8 units at x = 3, 11, …).
    yaw: 190,
    pitch: 15,
    distance: 9.5,
  },
  probeOblique: {
    target: new Vec3(2, 1.2, 2.4),
    yaw: 215,
    pitch: 28,
    distance: 10,
  },
  probeEntrance: {
    target: new Vec3(2, 0.9, 1.7),
    yaw: 180,
    pitch: 12,
    distance: 6.5,
  },
  probeRoof: {
    target: new Vec3(2, 2, 2.4),
    yaw: 205,
    pitch: 46,
    distance: 11,
  },
  // Task 5.1: close oblique that reads the café's horizontal change and its
  // entrance together. Matched between the initial and developed intents.
  proofClose: {
    target: new Vec3(2, 1.35, 2.4),
    yaw: 208,
    pitch: 20,
    distance: 9.5,
  },
  // Task 5.1 repair: rear view from the lane side so the rear mass and the
  // full plinth support (including the developed rear strip) are judgeable.
  proofRear: {
    target: new Vec3(2, 0.9, 2.8),
    yaw: 335,
    pitch: 32,
    distance: 12,
  },
  // Task 7.1: the two initial forms in context. The café keeps the proof's
  // approach language; the apartment gets its own matched family poses.
  formsStreet: {
    // Clear bay under the viaduct, looking south at both north-row frontages.
    // The deck and piers sit behind the camera instead of between it and the
    // entrances.
    target: new Vec3(6, 2.2, 3),
    yaw: 180,
    pitch: 24,
    distance: 9.5,
  },
  formsOverview: {
    // Higher north angle: the sightline clears the viaduct, which stays low in
    // frame rather than cutting the façades.
    target: new Vec3(5.5, 2.8, 2.6),
    yaw: 180,
    pitch: 52,
    distance: 40,
  },
  cafeDepth: {
    // Low oblique looking through the open frontage into the shallow room.
    target: new Vec3(2, 1.2, 2.0),
    yaw: 208,
    pitch: 12,
    distance: 7,
  },
  apartmentFront: {
    // Straight-on front from the clear bay under the viaduct. The deck and
    // pier line stay behind/above the camera, so the entrance is not cut.
    target: new Vec3(10, 3.0, 2.8),
    yaw: 180,
    pitch: 20,
    distance: 8.5,
  },
  apartmentSide: {
    target: new Vec3(10, 3.7, 2.4),
    yaw: 245,
    pitch: 16,
    distance: 15,
  },
  apartmentRear: {
    target: new Vec3(10, 3.4, 2.8),
    yaw: 300,
    pitch: 28,
    distance: 14,
  },
  apartmentRoof: {
    target: new Vec3(10, 7.2, 2.4),
    yaw: 180,
    pitch: 55,
    distance: 9,
  },
  apartmentNear: {
    target: new Vec3(10, 3.2, 2.2),
    yaw: 200,
    pitch: 14,
    distance: 8.5,
  },
};

type ComparisonFamily = 'cafe' | 'apartment';
type ComparisonVariant = 'initial' | 'grown';

interface ComparisonSpec {
  id: string;
  family: ComparisonFamily;
  variant: ComparisonVariant;
  lot: readonly [number, number];
}

/**
 * Four distinct reserved sites on the opening north row, in one scene:
 * `[0,0]` café initial, `[1,0]` café grown horizontal, `[2,0]` apartment
 * initial, `[3,0]` apartment grown vertical. Both family pairs share the same
 * street frontage and the same entry offset inside their identical site
 * envelopes.
 */
const COMPARISON_SPECS: readonly ComparisonSpec[] = [
  { id: 'cafe-initial', family: 'cafe', variant: 'initial', lot: [0, 0] },
  { id: 'cafe-grown', family: 'cafe', variant: 'grown', lot: [1, 0] },
  { id: 'apartment-initial', family: 'apartment', variant: 'initial', lot: [2, 0] },
  { id: 'apartment-grown', family: 'apartment', variant: 'grown', lot: [3, 0] },
];

interface AreaView {
  composition: AreaComposition;
  root: Entity;
  emptyEntities: Map<string, Entity>;
}

function param<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(name);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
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

function addGround(stage: Stage, boxes: readonly Box[], kind: GroundKind, name: string): void {
  if (boxes.length === 0) return;
  const material = stage.materials.ground(kind);
  const entity = boxesToEntity(stage.device, boxes, () => material, name);
  stage.app.root.addChild(entity);
}

function buildGround(stage: Stage, areas: readonly AreaComposition[]): void {
  const offsets = areas.map((area) => areaOffset(area.area));
  const minX = Math.min(...offsets.map((offset) => offset.x - STREET));
  const maxX = Math.max(...offsets.map((offset) => offset.x + BLOCK_X + STREET));
  const minZ = Math.min(...offsets.map((offset) => offset.z - STREET));
  const maxZ = Math.max(...offsets.map((offset) => offset.z + BLOCK_Z + STREET));

  // A broad ground apron under the whole frame removes the visible rectangular
  // plate edge. It is split at the canal so the water sits in a real trench
  // instead of being covered by the ground plane.
  const apron = 120;
  const apronMinX = minX - apron;
  const apronMaxX = maxX + apron;
  const base = [
    box(
      (apronMinX + CANAL_X0) / 2,
      -0.06,
      (minZ + maxZ) / 2,
      CANAL_X0 - apronMinX,
      0.08,
      maxZ - minZ + apron * 2,
      'stone',
    ),
    box(
      (CANAL_X1 + apronMaxX) / 2,
      -0.06,
      (minZ + maxZ) / 2,
      apronMaxX - CANAL_X1,
      0.08,
      maxZ - minZ + apron * 2,
      'stone',
    ),
  ];

  const street = [
    box((minX + CANAL_X0) / 2, -0.02, (minZ + maxZ) / 2, CANAL_X0 - minX, 0.04, maxZ - minZ, 'stone'),
    box((CANAL_X1 + maxX) / 2, -0.02, (minZ + maxZ) / 2, maxX - CANAL_X1, 0.04, maxZ - minZ, 'stone'),
  ];

  const plates: Box[] = [];
  const lanes: Box[] = [];
  const sidewalks: Box[] = [];
  const crossings: Box[] = [];

  for (const composition of areas) {
    const offset = areaOffset(composition.area);
    const plateY = PLATE / 2;
    plates.push(
      box(offset.x + BLOCK_X / 2, plateY, offset.z + SITE_TILE, BLOCK_X, PLATE, 2 * SITE_TILE, 'stone'),
      box(
        offset.x + BLOCK_X / 2,
        plateY,
        offset.z + 2 * SITE_TILE + LANE + SITE_TILE,
        BLOCK_X,
        PLATE,
        2 * SITE_TILE,
        'stone',
      ),
    );

    lanes.push(box(offset.x + BLOCK_X / 2, 0.02, offset.z + LANE_CENTER_Z, BLOCK_X, 0.04, LANE, 'stone'));
    sidewalks.push(
      box(offset.x + BLOCK_X / 2, 0.03, offset.z - SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
      box(offset.x + BLOCK_X / 2, 0.03, offset.z + 2 * SITE_TILE + SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
      box(
        offset.x + BLOCK_X / 2,
        0.03,
        offset.z + 2 * SITE_TILE + LANE - SIDEWALK / 2,
        BLOCK_X,
        0.06,
        SIDEWALK,
        'stone',
      ),
      box(offset.x + BLOCK_X / 2, 0.03, offset.z + BLOCK_Z + SIDEWALK / 2, BLOCK_X, 0.06, SIDEWALK, 'stone'),
    );

    // Crosswalk bars where the lane meets the east crossing. The canal replaces
    // the crossing at the opening's east edge, so only the other columns keep
    // painted crossings.
    if (composition.area[0] !== 0) {
      for (let index = 0; index < 4; index++) {
        const x = offset.x + BLOCK_X + (STREET * (index + 0.5)) / 4;
        crossings.push(box(x, 0.045, offset.z + LANE_CENTER_Z, 0.42, 0.02, LANE - 0.8, 'stone'));
      }
    }
  }

  addGround(stage, base, 'street', 'blockout-base');
  addGround(stage, street, 'street', 'blockout-street');
  addGround(stage, plates, 'sidewalk', 'blockout-plates');
  addGround(stage, lanes, 'lane', 'blockout-lanes');
  addGround(stage, sidewalks, 'sidewalk', 'blockout-sidewalks');
  addGround(stage, crossings, 'plaza', 'blockout-crossings');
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
  boxes.push(box(x, y + 0.64, z + (alongX ? 0.1 : 0), w * (alongX ? 1 : 0.18), 0.24, d * (alongX ? 0.18 : 1), 'wood'));
  for (const side of [-0.32, 0.32]) {
    boxes.push(box(x + (alongX ? side : 0), y + 0.21, z + (alongX ? 0 : side), 0.05, 0.42, alongX ? d : 0.05, 'metal'));
  }
}

function addPlanter(boxes: Box[], x: number, z: number, w: number, d: number): void {
  const y = PLATE;
  boxes.push(box(x, y + 0.18, z, w, 0.36, d, 'wood'));
  boxes.push(box(x, y + 0.37, z, w - 0.08, 0.02, d - 0.08, 'soil'));
  boxes.push(box(x, y + 0.5, z, w - 0.12, 0.22, d - 0.12, 'plant'));
}

function addTableSet(boxes: Box[], x: number, z: number, rng: () => number): void {
  const y = PLATE;
  boxes.push(box(x, y + 0.4, z, 0.52, 0.06, 0.52, 'wood'));
  boxes.push(box(x, y + 0.2, z, 0.08, 0.4, 0.08, 'metal'));
  for (const [dx, dz] of [
    [-0.55, 0],
    [0.55, 0],
    [0, 0.55],
  ] as const) {
    boxes.push(box(x + dx, y + 0.22, z + dz, 0.3, 0.44, 0.3, 'wood'));
  }
  boxes.push(box(x, y + 1.15, z, 0.06, 1.9, 0.06, 'metal'));
  boxes.push(box(x, y + 2.08, z, 1.3, 0.07, 1.3, rng() < 0.5 ? 'fabric' : 'trim'));
}

function addStall(boxes: Box[], x: number, z: number, w: number, d: number, rng: () => number): void {
  const y = PLATE;
  boxes.push(box(x, y + 0.06, z, w + 0.1, 0.12, d + 0.1, 'wood'));
  boxes.push(box(x, y + 0.5, z, w, 0.78, d, 'wood'));
  boxes.push(box(x, y + 0.9, z, w * 0.9, 0.06, d * 0.9, 'stone'));
  for (const sx of [-0.42, 0.42]) {
    boxes.push(box(x + sx * w, y + 1.1, z - d * 0.42, 0.08, 2.2, 0.08, 'metal'));
    boxes.push(box(x + sx * w, y + 1.1, z + d * 0.42, 0.08, 2.2, 0.08, 'metal'));
  }
  boxes.push(box(x, y + 2.18, z, w + 0.4, 0.1, d + 0.4, rng() < 0.5 ? 'fabric' : 'trim'));
  boxes.push(box(x + w * 0.1, y + 1.35, z + d * 0.42, w * 0.5, 0.3, 0.06, 'lamp'));
}

function addGazebo(boxes: Box[], cx: number, cz: number, w: number, d: number): void {
  const y = PLATE;
  const pw = Math.min(w * 0.9, 3.1);
  const pd = Math.min(d * 0.9, 2.6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxes.push(box(cx + (sx * pw) / 2, y + 1.0, cz + (sz * pd) / 2, 0.16, 2.0, 0.16, 'wood'));
    }
  }
  boxes.push(box(cx, y + 2.06, cz, pw, 0.14, pd, 'wood'));
  boxes.push(box(cx, y + 2.34, cz, pw * 0.72, 0.42, pd * 0.72, 'roof'));
  boxes.push(box(cx, y + 2.6, cz, pw * 0.36, 0.16, pd * 0.36, 'roof'));
  addBench(boxes, cx - pw * 0.26, cz, true);
  addBench(boxes, cx + pw * 0.26, cz, true);
  addPlanter(boxes, cx, cz - pd * 0.32, 0.6, 0.4);
}

function addFountain(boxes: Box[], water: Box[], cx: number, cz: number, width: number, depth: number): void {
  const y = PLATE;
  boxes.push(box(cx, y + 0.12, cz, 2.6, 0.24, 2.6, 'stone'));
  boxes.push(box(cx, y + 0.26, cz, 2.1, 0.08, 2.1, 'stone'));
  water.push(box(cx, y + 0.23, cz, 1.7, 0.06, 1.7, 'stone'));
  boxes.push(box(cx, y + 0.62, cz, 0.34, 0.8, 0.34, 'stone'));
  boxes.push(box(cx, y + 1.04, cz, 0.78, 0.14, 0.78, 'stone'));
  water.push(box(cx, y + 1.13, cz, 0.56, 0.05, 0.56, 'stone'));
  boxes.push(box(cx, y + 1.55, cz, 0.09, 0.85, 0.09, 'lamp'));
  for (const [dx, dz] of [
    [-0.8, 0],
    [0.8, 0],
    [0, -0.8],
    [0, 0.8],
  ] as const) {
    boxes.push(box(cx + dx, y + 0.62, cz + dz, 0.07, 0.62, 0.07, 'lamp'));
  }
  // Corner planters sit inside the basin footprint; the 0.3 margin keeps the
  // 0.44-wide planter clear of the site edge and the 0.06 clamp margin.
  const corner = Math.min(1.2, Math.min(width, depth) / 2 - 0.3);
  for (const [dx, dz] of [
    [-corner, -corner],
    [corner, -corner],
    [-corner, corner],
    [corner, corner],
  ] as const) {
    addPlanter(boxes, cx + dx, cz + dz, 0.44, 0.44);
  }
}

function addCanalRail(boxes: Box[], x: number, z0: number, z1: number): void {
  const y = PLATE;
  const length = z1 - z0;
  boxes.push(box(x, y + 0.78, (z0 + z1) / 2, 0.06, 0.06, length * 0.92, 'metal'));
  boxes.push(box(x, y + 0.42, (z0 + z1) / 2, 0.04, 0.04, length * 0.92, 'metal'));
  const posts = Math.max(2, Math.round(length / 0.9));
  for (let index = 0; index <= posts; index++) {
    const z = z0 + (index * length) / posts;
    boxes.push(box(x, y + 0.45, z, 0.08, 0.9, 0.08, 'metal'));
  }
}

/** Clamps every box to a rectangle with a small margin, keeping it replaceable. */
function clampBoxesToRect(boxes: Box[], r: Rect, margin = 0.06): void {
  const minX = r.x0 + margin;
  const maxX = r.x1 - margin;
  const minZ = r.z0 + margin;
  const maxZ = r.z1 - margin;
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

/**
 * Replaceable detail inside one empty site. The room's paving is shared base
 * ground, so only planting, seating, stalls and the room's one feature belong
 * to a site; every box is clamped inside the site footprint so a future
 * building can replace it without touching a neighbor.
 */
export function publicRoomDetailBoxes(site: Site, room: PublicRoom): { boxes: Box[]; water: Box[] } {
  const boxes: Box[] = [];
  const water: Box[] = [];
  const rng = mulberry32(fnv1a32(`${site.key}:${room.id}`));
  const { footprint } = site.envelope;
  const width = footprint.x1 - footprint.x0;
  const depth = footprint.z1 - footprint.z0;
  const cx = (footprint.x0 + footprint.x1) / 2;
  const cz = (footprint.z0 + footprint.z1) / 2;
  const isFeature = site.key === room.featureSiteKey;
  const scale = Math.min(width, depth);

  switch (room.id) {
    case 'pocket-park':
      if (isFeature) {
        addGazebo(boxes, cx, cz, width, depth);
      } else {
        const trees = rng() < 0.55 ? 2 : 1;
        for (let index = 0; index < trees; index++) {
          addTree(boxes, cx + (rng() - 0.5) * width * 0.75, cz + (rng() - 0.5) * depth * 0.75, 0.6 + rng() * 0.5, rng);
        }
        if (rng() < 0.5) addPlanter(boxes, footprint.x0 + 0.5, footprint.z1 - 0.55, 0.55, 0.5);
      }
      break;
    case 'fountain-plaza':
      if (isFeature) {
        addFountain(boxes, water, cx, cz, width, depth);
      } else {
        if (rng() < 0.6) addPlanter(boxes, footprint.x0 + 0.5, cz + (rng() - 0.5) * 0.8, 0.55, 0.55);
        if (rng() < 0.6) addPlanter(boxes, footprint.x1 - 0.5, cz - (rng() - 0.5) * 0.8, 0.55, 0.55);
        if (rng() < 0.35) {
          addBench(boxes, cx + (rng() - 0.5) * width * 0.5, cz, rng() < 0.5);
        }
      }
      break;
    case 'market-terrace':
      if (isFeature) {
        addStall(boxes, cx - width * 0.22, cz, width * 0.38, depth * 0.66, rng);
        addStall(boxes, cx + width * 0.22, cz, width * 0.38, depth * 0.66, rng);
      } else if (rng() < 0.72) {
        addTableSet(boxes, cx + (rng() - 0.5) * 0.5, cz + (rng() - 0.5) * 0.5, rng);
      } else {
        addPlanter(boxes, cx, footprint.z1 - 0.55, Math.min(0.9, width * 0.7), 0.45);
      }
      break;
    case 'canal-promenade': {
      const nearCanalEast = site.area[0] === 0 && site.local[0] === 3;
      const nearCanalWest = site.area[0] === 1 && site.local[0] === 0;
      if (nearCanalEast) addCanalRail(boxes, footprint.x1 - 0.12, footprint.z0 + 0.1, footprint.z1 - 0.1);
      if (nearCanalWest) addCanalRail(boxes, footprint.x0 + 0.12, footprint.z0 + 0.1, footprint.z1 - 0.1);
      if (isFeature) {
        addBench(boxes, cx, cz, true);
        addBench(boxes, cx, cz + depth * 0.24, true);
      } else if (rng() < 0.8) {
        addPlanter(boxes, cx + (rng() - 0.5) * 0.6, cz, scale * 0.45, scale * 0.45);
        if (rng() < 0.6)
          addTree(boxes, cx + (rng() - 0.5) * width * 0.7, cz + (rng() - 0.5) * depth * 0.6, 0.6 + rng() * 0.3, rng);
      }
      break;
    }
  }

  clampBoxesToRect(boxes, footprint);
  clampBoxesToRect(water, footprint);
  return { boxes, water };
}

function roomPaving(room: PublicRoom): GroundKind {
  if (room.id === 'pocket-park') return 'grass';
  if (room.id === 'market-terrace') return 'lane';
  return 'plaza';
}

function ambientBoxes(volume: AmbientVolume): Box[] {
  const boxes: Box[] = [];
  const rng = mulberry32(fnv1a32(volume.id));
  const { x0, z0, x1, z1 } = volume.footprint;
  const width = x1 - x0;
  const depth = z1 - z0;
  const centerX = (x0 + x1) / 2;
  const centerZ = (z0 + z1) / 2;
  const y = PLATE;
  const height = volume.height;
  const laneSide = centerZ < LANE_CENTER_Z ? 1 : -1;
  const frontZ = laneSide > 0 ? z1 : z0;

  switch (volume.kind) {
    case 'landmark':
      boxes.push(box(centerX, y + 0.3, centerZ, width + 0.5, 0.6, depth + 0.5, 'stone'));
      boxes.push(box(centerX, y + 0.6 + (height - 2.2) / 2, centerZ, width * 0.7, height - 2.2, depth * 0.7, 'wall'));
      boxes.push(box(centerX, y + height - 1.6, centerZ, width * 0.86, 0.5, depth * 0.86, 'trim'));
      boxes.push(box(centerX, y + height - 1.1, centerZ, width * 0.9, 1.0, depth * 0.9, 'trim'));
      boxes.push(
        box(centerX, y + height - 1.1, z1 + 0.01, width * 0.46, 0.65, 0.06, 'lamp'),
        box(centerX, y + height - 1.1, z0 - 0.01, width * 0.46, 0.65, 0.06, 'lamp'),
        box(x1 + 0.01, y + height - 1.1, centerZ, 0.06, 0.65, depth * 0.46, 'lamp'),
        box(x0 - 0.01, y + height - 1.1, centerZ, 0.06, 0.65, depth * 0.46, 'lamp'),
      );
      for (let step = 0; step < 3; step++) {
        const scale = 0.82 - step * 0.2;
        boxes.push(box(centerX, y + height - 0.5 + step * 0.28, centerZ, width * scale, 0.28, depth * scale, 'roof'));
      }
      boxes.push(box(centerX, y + height + 0.35, centerZ, 0.16, 0.7, 0.16, 'metal'));
      break;
    case 'focal-point':
    case 'market':
      boxes.push(box(centerX, y + 0.03, centerZ, width, 0.06, depth, 'stone'));
      for (const x of [x0 + 0.24, x1 - 0.24]) {
        for (const z of [z0 + 0.24, z1 - 0.24]) {
          boxes.push(box(x, y + height / 2, z, 0.16, height, 0.16, 'wood'));
        }
      }
      boxes.push(box(centerX, y + 0.78, centerZ, width * 0.62, 0.12, depth * 0.48, 'wood'));
      boxes.push(box(centerX, y + height - 0.22, centerZ, width, 0.12, depth, 'fabric'));
      boxes.push(box(centerX, y + height - 0.06, centerZ, width * 0.8, 0.1, depth * 0.85, 'fabric'));
      boxes.push(
        box(centerX - width * 0.25, y + height - 0.55, centerZ, 0.16, 0.24, 0.16, 'lamp'),
        box(centerX + width * 0.25, y + height - 0.55, centerZ, 0.16, 0.24, 0.16, 'lamp'),
      );
      boxes.push(
        box(x0 + 0.55, y + 0.27, z0 + 0.55, 0.46, 0.5, 0.46, 'wood'),
        box(x0 + 0.55, y + 0.52, z0 + 0.55, 0.36, 0.2, 0.36, 'wood'),
      );
      break;
    case 'workshop': {
      const workshopHeight = Math.min(height, 1.9);
      const workshopRoofTop = y + workshopHeight + 0.24;
      boxes.push(box(centerX, y + workshopHeight / 2, centerZ, width * 0.82, workshopHeight, depth * 0.78, 'wall'));
      boxes.push(box(centerX, y + workshopHeight + 0.12, centerZ, width * 0.92, 0.24, depth * 0.86, 'roof'));
      boxes.push(box(centerX, y + workshopHeight + 0.42, centerZ, width * 0.6, 0.32, depth * 0.6, 'roof'));
      boxes.push(box(centerX, y + 0.62, frontZ, width * 0.3, 1.24, 0.08, 'shutter'));
      // The chimney sits on the wide roof; its old `height`-based centre floated
      // above the clamped workshop body on taller ambient volumes.
      boxes.push(box(x1 - 0.35, workshopRoofTop + 0.65, centerZ + (rng() - 0.5) * 0.4, 0.22, 1.3, 0.22, 'metal'));
      boxes.push(box(x0 + 0.5, y + 0.26, centerZ, 0.5, 0.52, 0.5, 'wood'));
      break;
    }
    case 'garden':
      for (const x of [x0 + 0.2, x1 - 0.2]) {
        for (const z of [z0 + 0.2, z1 - 0.2]) {
          boxes.push(box(x, y + 1.1, z, 0.14, 2.2, 0.14, 'wood'));
        }
      }
      boxes.push(box(centerX, y + 2.24, centerZ, width, 0.14, depth, 'wood'));
      for (let index = 0; index < 5; index++) {
        const x = x0 + 0.25 + (index * (width - 0.5)) / 4;
        boxes.push(box(x, y + 2.38, centerZ, 0.12, 0.16, depth * 0.9, 'wood'));
      }
      addPlanter(boxes, x0 + 0.5, centerZ, 0.6, depth * 0.55);
      addPlanter(boxes, x1 - 0.5, centerZ, 0.6, depth * 0.55);
      addBench(boxes, centerX, z0 + 0.35, true);
      break;
    case 'service':
      boxes.push(box(centerX, y + 0.04, centerZ, width, 0.08, depth, 'stone'));
      boxes.push(
        box(x0 + 0.2, y + 1.25, centerZ, 0.12, 2.5, 0.12, 'metal'),
        box(x1 - 0.2, y + 1.25, centerZ, 0.12, 2.5, 0.12, 'metal'),
        box(centerX, y + 2.4, centerZ, width, 0.18, depth, 'metal'),
        box(centerX, y + 2.5, centerZ, width * 0.8, 0.1, depth * 0.8, 'roof'),
      );
      addBench(boxes, centerX, z1 - 0.35, true);
      boxes.push(box(centerX + width * 0.2, y + 0.35, z0 + 0.3, 0.42, 0.58, 0.42, 'lamp'));
      break;
    case 'shophouse': {
      const bodyH = Math.max(2.6, height);
      const bodyW = width * 0.9;
      const bodyD = depth * 0.86;
      boxes.push(box(centerX, y + 0.06, centerZ, width, 0.12, depth, 'stone'));
      boxes.push(box(centerX, y + bodyH / 2 + 0.12, centerZ, bodyW, bodyH, bodyD, 'wall'));
      boxes.push(box(centerX, y + bodyH + 0.22, centerZ, bodyW + 0.08, 0.2, bodyD + 0.08, 'roof'));
      boxes.push(box(centerX, y + bodyH + 0.36, centerZ, bodyW * 0.9, 0.18, bodyD * 0.9, 'trim'));
      // Shopfront and awning on the lane side.
      boxes.push(box(centerX, y + 0.95, frontZ, bodyW * 0.62, 1.5, 0.08, 'glass'));
      boxes.push(box(centerX - bodyW * 0.28, y + 0.82, frontZ, 0.62, 1.24, 0.08, 'door'));
      boxes.push(box(centerX, y + 1.98, frontZ + (frontZ < centerZ ? -0.18 : 0.18), bodyW * 0.92, 0.1, 0.42, 'fabric'));
      if (bodyH > 3.6) {
        for (const offset of [-bodyW * 0.28, 0, bodyW * 0.28]) {
          boxes.push(box(centerX + offset, y + 3.0, frontZ, bodyW * 0.18, 0.8, 0.07, 'window'));
        }
        boxes.push(box(centerX, y + 2.42, frontZ + (frontZ < centerZ ? -0.12 : 0.12), bodyW * 0.86, 0.1, 0.26, 'trim'));
      }
      boxes.push(box(x1 - 0.4, y + bodyH + 0.9, centerZ + (rng() - 0.5) * 0.4, 0.5, 0.9, 0.5, 'metal'));
      break;
    }
    case 'inn': {
      const bodyH = Math.max(4.4, height);
      const bodyW = width * 0.88;
      const bodyD = depth * 0.84;
      boxes.push(box(centerX, y + 0.06, centerZ, width, 0.12, depth, 'stone'));
      boxes.push(box(centerX, y + bodyH / 2 + 0.12, centerZ, bodyW, bodyH, bodyD, 'wall'));
      boxes.push(box(centerX, y + bodyH + 0.22, centerZ, bodyW + 0.1, 0.24, bodyD + 0.1, 'roof'));
      for (let step = 0; step < 2; step++) {
        const scale = 0.74 - step * 0.22;
        boxes.push(box(centerX, y + bodyH + 0.42 + step * 0.24, centerZ, bodyW * scale, 0.24, bodyD * scale, 'roof'));
      }
      // Ground entrance, signboard and stacked balconies.
      boxes.push(box(centerX - bodyW * 0.2, y + 0.9, frontZ, 0.78, 1.5, 0.08, 'door'));
      boxes.push(box(centerX + bodyW * 0.18, y + 0.95, frontZ, bodyW * 0.4, 1.4, 0.07, 'glass'));
      boxes.push(box(centerX, y + 2.15, frontZ + (frontZ < centerZ ? -0.16 : 0.16), bodyW * 0.6, 0.34, 0.16, 'wood'));
      for (let floor = 1; floor <= 2; floor++) {
        const fy = y + 0.12 + floor * 2.0;
        if (fy > y + bodyH - 0.6) break;
        for (const offset of [-bodyW * 0.3, 0, bodyW * 0.3]) {
          boxes.push(box(centerX + offset, fy + 0.5, frontZ, bodyW * 0.18, 0.72, 0.07, 'window'));
        }
        boxes.push(box(centerX, fy + 0.02, frontZ + (frontZ < centerZ ? -0.16 : 0.16), bodyW * 0.9, 0.1, 0.3, 'trim'));
        boxes.push(
          box(centerX, fy + 0.2, frontZ + (frontZ < centerZ ? -0.28 : 0.28), bodyW * 0.86, 0.2, 0.05, 'metal'),
        );
      }
      boxes.push(box(x0 + 0.4, y + bodyH + 1.0, centerZ, 0.36, 1.1, 0.36, 'metal'));
      break;
    }
    case 'arcade': {
      const bodyH = Math.min(height, 3.2);
      const awningY = y + 2.7;
      boxes.push(box(centerX, y + 0.06, centerZ, width, 0.12, depth, 'stone'));
      // Back wall with warm shop glass; open colonnade toward the lane.
      boxes.push(
        box(
          centerX,
          y + bodyH / 2,
          centerZ + (frontZ < centerZ ? depth * 0.16 : -depth * 0.16),
          width * 0.86,
          bodyH,
          depth * 0.5,
          'wall',
        ),
      );
      boxes.push(
        box(
          centerX,
          y + 1.15,
          centerZ + (frontZ < centerZ ? depth * 0.16 : -depth * 0.16),
          width * 0.7,
          1.5,
          depth * 0.44,
          'glass',
        ),
      );
      for (let index = 0; index <= 3; index++) {
        const x = x0 + 0.3 + (index * (width - 0.6)) / 3;
        boxes.push(box(x, y + 1.5, frontZ + (frontZ < centerZ ? -0.35 : 0.35), 0.16, 3.0, 0.16, 'wood'));
      }
      boxes.push(box(centerX, awningY, frontZ + (frontZ < centerZ ? -0.45 : 0.45), width, 0.1, 1.6, 'fabric'));
      boxes.push(box(centerX, awningY + 0.18, centerZ, width * 0.94, 0.16, depth * 0.9, 'roof'));
      for (const side of [-0.3, 0.3]) {
        boxes.push(
          box(centerX + side * width, y + 2.2, frontZ + (frontZ < centerZ ? -0.5 : 0.5), 0.12, 0.24, 0.12, 'lamp'),
        );
      }
      break;
    }
    case 'context':
      boxes.push(box(centerX, y + height / 2, centerZ, width * 0.8, height, depth * 0.7, 'wall'));
      boxes.push(box(centerX, y + height + 0.15, centerZ, width * 0.9, 0.3, depth * 0.8, 'roof'));
      boxes.push(box(x1 - 0.35, y + height + 0.8, centerZ, 0.42, 1.2, 0.42, 'metal'));
      for (let index = 0; index < 3; index++) {
        const x = x0 + 0.5 + (index * (width - 1)) / 2;
        boxes.push(box(x, y + 1.5, frontZ, 0.5, 0.8, 0.06, 'window'));
        boxes.push(box(x, y + 3.0, frontZ, 0.5, 0.8, 0.06, 'window'));
      }
      boxes.push(box(centerX, y + 0.7, frontZ, 0.8, 1.4, 0.08, 'door'));
      break;
  }

  return boxes;
}

interface MassLayout {
  width: number;
  depth: number;
  centerX: number;
  centerZ: number;
  frontZ: number;
  faceZ: number;
  entryX: number;
  /** Area-local front direction: +1 south, -1 north. */
  sign: 1 | -1;
}

/**
 * Places a front-aligned manual mass inside the site footprint. The mass front
 * stays on the entry anchor; a smaller depth leaves its inset at the rear.
 */
function massLayout(placement: SitePlacement, width: number, depth: number): MassLayout {
  const sign: 1 | -1 = placement.facing === 'south' ? 1 : -1;
  const w = Math.min(width, placement.envelopeWidth);
  const d = Math.min(depth, placement.envelopeDepth);
  const frontZ = placement.entry.z;
  // The body is inset 0.04 behind the footprint front so the door, glazing and
  // floor bands sit on the visible façade plane instead of inside the wall.
  const faceInset = 0.04;
  return {
    width: w,
    depth: d,
    centerX: placement.position.x,
    centerZ: frontZ - sign * (d / 2 + faceInset),
    frontZ,
    faceZ: frontZ - sign * faceInset,
    entryX: placement.entry.x,
    sign,
  };
}

/** Low café with a single frontage bay, a centred door and a planted roof. */
function cafeInitialBoxes(placement: SitePlacement): Box[] {
  const { width, depth, centerX, centerZ, faceZ, entryX, sign } = massLayout(placement, 2.35, 2.0);
  const y = PLATE;
  const bodyH = 2.55;
  const boxes: Box[] = [
    box(centerX, y + 0.09, centerZ, width + 0.04, 0.18, depth, 'stone'),
    box(centerX, y + 0.18 + bodyH / 2, centerZ, width, bodyH, depth, 'wall'),
    box(centerX, y + 0.18 + bodyH + 0.09, centerZ, width + 0.1, 0.18, depth, 'roof'),
    box(centerX, y + 0.18 + bodyH + 0.25, centerZ, width * 0.86, 0.14, depth * 0.9, 'trim'),
  ];
  const glassX = centerX + 0.5;
  boxes.push(box(glassX, y + 0.18 + 0.92, faceZ, width * 0.44, 1.45, 0.08, 'glass'));
  boxes.push(box(entryX, y + 0.18 + 0.98, faceZ, 0.72, 1.9, 0.08, 'door'));
  boxes.push(box(entryX, y + 0.18 + 2.12, faceZ - sign * 0.12, 1.02, 0.09, 0.24, 'fabric'));
  boxes.push(box(centerX - 0.72, y + 0.18 + 1.3, faceZ, 0.46, 0.85, 0.07, 'window'));
  boxes.push(box(centerX - 0.62, y + 0.18 + bodyH + 0.36, centerZ - sign * 0.25, 0.46, 0.3, 0.46, 'plant'));
  return boxes;
}

/** The same café grown sideways: two ground-floor bays filling the envelope width. */
function cafeGrownBoxes(placement: SitePlacement): Box[] {
  const { width, depth, centerX, centerZ, faceZ, entryX, sign } = massLayout(placement, 3.18, 2.25);
  const y = PLATE;
  const mainW = 2.0;
  const mainX = centerX - 0.55;
  const annexW = 1.05;
  const annexX = centerX + 1.0;
  const mainH = 2.9;
  const annexH = 2.45;
  const boxes: Box[] = [
    box(centerX, y + 0.09, centerZ, width + 0.04, 0.18, depth, 'stone'),
    box(mainX, y + 0.18 + mainH / 2, centerZ, mainW, mainH, depth, 'wall'),
    box(annexX, y + 0.18 + annexH / 2, centerZ, annexW, annexH, depth, 'wall'),
    box(mainX, y + 0.18 + mainH + 0.09, centerZ, mainW + 0.08, 0.18, depth, 'roof'),
    box(annexX, y + 0.18 + annexH + 0.09, centerZ, annexW + 0.08, 0.18, depth, 'roof'),
    box(centerX, y + 0.18 + mainH + 0.25, centerZ, width * 0.82, 0.12, depth * 0.9, 'trim'),
  ];
  boxes.push(box(mainX - 0.28, y + 0.18 + 0.94, faceZ, 1.05, 1.5, 0.08, 'glass'));
  boxes.push(box(entryX, y + 0.18 + 0.98, faceZ, 0.72, 1.9, 0.08, 'door'));
  boxes.push(box(annexX, y + 0.18 + 1.0, faceZ, 0.72, 1.2, 0.08, 'glass'));
  boxes.push(box(centerX, y + 0.18 + 2.2, faceZ - sign * 0.13, width * 0.82, 0.09, 0.26, 'fabric'));
  boxes.push(box(annexX, y + 0.18 + annexH + 0.3, centerZ - sign * 0.3, 0.48, 0.32, 0.48, 'plant'));
  boxes.push(box(mainX + 0.42, y + 0.18 + mainH + 0.34, centerZ - sign * 0.3, 0.42, 0.28, 0.42, 'plant'));
  return boxes;
}

/**
 * Apartment block. Three floors both variants; the grown variant adds two
 * stepped-back floors over the unchanged base and entrance.
 */
function apartmentBoxes(placement: SitePlacement, grown: boolean): Box[] {
  const { width, depth, centerX, centerZ, faceZ, entryX, sign } = massLayout(placement, 2.85, 2.45);
  const y = PLATE;
  const floorH = 2.2;
  const baseFloors = 3;
  const upperFloors = grown ? 2 : 0;
  const baseH = baseFloors * floorH;
  const upperH = upperFloors * floorH;
  const totalH = baseH + upperH;
  const upperWidth = width - 0.3;
  const upperDepth = depth - 0.3;
  const upperFaceZ = faceZ - sign * 0.15;
  const boxes: Box[] = [
    box(centerX, y + 0.09, centerZ, width + 0.04, 0.18, depth, 'stone'),
    box(centerX, y + 0.18 + baseH / 2, centerZ, width, baseH, depth, 'wall'),
  ];
  if (upperFloors > 0) {
    boxes.push(box(centerX, y + 0.18 + baseH + upperH / 2, centerZ, upperWidth, upperH, upperDepth, 'wall'));
  }
  boxes.push(
    box(centerX, y + 0.18 + totalH + 0.09, centerZ, width + 0.1, 0.18, depth, 'roof'),
    box(centerX, y + 0.18 + totalH + 0.22, centerZ, width, 0.12, depth, 'trim'),
  );

  // Floor bands and windows. Upper floors use the stepped-back façade plane.
  for (let floor = 0; floor < baseFloors + upperFloors; floor++) {
    const upper = floor >= baseFloors;
    const floorFace = upper ? upperFaceZ : faceZ;
    const floorWidth = upper ? upperWidth : width;
    const bandY = y + 0.18 + floor * floorH + 0.08;
    boxes.push(box(centerX, bandY, floorFace, floorWidth - 0.18, 0.1, 0.08, 'trim'));
    if (floor > 0) {
      for (const offset of [-0.8, 0, 0.8]) {
        boxes.push(box(centerX + offset, bandY + 1.22, floorFace, 0.48, 0.72, 0.07, 'window'));
      }
      // A shallow balcony ledge stays inside the footprint.
      boxes.push(box(centerX, bandY + 0.34, floorFace - sign * 0.12, floorWidth - 0.35, 0.1, 0.24, 'trim'));
      boxes.push(box(centerX, bandY + 0.5, floorFace - sign * 0.23, floorWidth - 0.4, 0.24, 0.05, 'metal'));
    }
  }

  // Ground entrance: door, surround, lobby window and a flush canopy.
  boxes.push(box(entryX, y + 0.18 + 1.0, faceZ, 0.76, 1.95, 0.08, 'door'));
  boxes.push(box(entryX, y + 0.18 + 2.1, faceZ - sign * 0.12, 1.0, 0.1, 0.24, 'trim'));
  boxes.push(box(centerX - 0.9, y + 0.18 + 1.15, faceZ, 0.5, 0.95, 0.07, 'window'));
  boxes.push(box(centerX + 0.9, y + 0.18 + 1.15, faceZ, 0.5, 0.95, 0.07, 'window'));

  // Roof equipment keeps the residential mass legible from above.
  const roofY = y + 0.18 + totalH + 0.32;
  boxes.push(box(centerX - 0.55, roofY + 0.55, centerZ - sign * 0.25, 0.9, 1.1, 0.9, 'wall'));
  boxes.push(box(centerX + 0.7, roofY + 0.3, centerZ + sign * 0.2, 0.55, 0.6, 0.55, 'metal'));
  boxes.push(box(centerX + 0.1, roofY + 0.05, centerZ, 0.24, 0.5, 0.24, 'metal'));
  return boxes;
}

function overlayMaterial(color: readonly [number, number, number]): StandardMaterial {
  const material = new StandardMaterial();
  const rgb = new Color(color[0], color[1], color[2]);
  material.diffuse = rgb;
  material.emissive = rgb;
  material.emissiveIntensity = 1;
  material.useLighting = false;
  material.gloss = 0;
  material.update();
  return material;
}

function comparisonColor(spec: ComparisonSpec): readonly [number, number, number] {
  if (spec.family === 'cafe') return spec.variant === 'initial' ? [1, 0.74, 0.3] : [1, 0.48, 0.16];
  return spec.variant === 'initial' ? [0.5, 0.82, 1] : [0.35, 0.55, 1];
}

/** Footprint envelope, approach line and entry marker, visible from plan and street poses. */
function envelopeOverlayBoxes(site: Site): Box[] {
  const { footprint, frontage } = site.envelope;
  const { entry, sidewalk } = site.approach;
  const y = PLATE + 0.035;
  const thickness = 0.14;
  const width = footprint.x1 - footprint.x0;
  const depth = footprint.z1 - footprint.z0;
  const centerX = (footprint.x0 + footprint.x1) / 2;
  const centerZ = (footprint.z0 + footprint.z1) / 2;
  const boxes: Box[] = [
    box(centerX, y, footprint.z0, width, 0.07, thickness, 'stone'),
    box(centerX, y, footprint.z1, width, 0.07, thickness, 'stone'),
    box(footprint.x0, y, centerZ, thickness, 0.07, depth, 'stone'),
    box(footprint.x1, y, centerZ, thickness, 0.07, depth, 'stone'),
    box(centerX, y + 0.01, frontage.z0, width, 0.04, thickness * 0.6, 'stone'),
    box(centerX, y + 0.01, frontage.z1, width, 0.04, thickness * 0.6, 'stone'),
    box(entry.x, y + 0.48, entry.z, 0.22, 0.96, 0.22, 'stone'),
    box(entry.x, y + 0.02, (entry.z + sidewalk.z) / 2, 0.12, 0.04, Math.abs(sidewalk.z - entry.z), 'stone'),
  ];
  for (const x of [footprint.x0, footprint.x1]) {
    for (const z of [footprint.z0, footprint.z1]) {
      boxes.push(box(x, y + 0.16, z, 0.16, 0.32, 0.16, 'stone'));
    }
  }
  return boxes;
}

interface ComparisonSiteData {
  id: string;
  family: ComparisonFamily;
  variant: ComparisonVariant;
  siteKey: string;
  lot: readonly [number, number];
  area: readonly [number, number];
  facing: string;
  yaw: number;
  route: string;
  envelope: {
    width: number;
    depth: number;
    footprint: { x0: number; z0: number; x1: number; z1: number };
    entry: { x: number; z: number };
    sidewalk: { x: number; z: number };
  };
  mass: {
    width: number;
    depth: number;
    height: number;
    minY: number;
    maxY: number;
  };
  clearances: {
    west: number;
    east: number;
    front: number;
    rear: number;
  };
  entrance: {
    x: number;
    z: number;
    offsetFromEnvelopeCenter: { x: number; z: number };
  };
  coverage: {
    width: number;
    depth: number;
    area: number;
  };
  fitsEnvelope: boolean;
}

interface ComparisonPairData {
  family: ComparisonFamily;
  initial: string;
  grown: string;
  sameEnvelope: boolean;
  entranceAligned: boolean;
  bothFitEnvelope: boolean;
  relativeSize: { width: number; depth: number; height: number };
  heightDelta: number;
}

interface ComparisonData {
  schema: string;
  scene: string;
  note: string;
  sites: ComparisonSiteData[];
  pairs: ComparisonPairData[];
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

function comparisonSiteData(
  spec: ComparisonSpec,
  site: Site,
  placement: SitePlacement,
  boxes: readonly Box[],
): ComparisonSiteData {
  const bounds = boxesBounds(boxes);
  const min = bounds.getMin();
  const max = bounds.getMax();
  const { footprint } = placement;
  const epsilon = 0.005;
  const clearances = {
    west: round(min.x - footprint.x0),
    east: round(footprint.x1 - max.x),
    front: round(placement.facing === 'north' ? min.z - footprint.z0 : footprint.z1 - max.z),
    rear: round(placement.facing === 'north' ? footprint.z1 - max.z : min.z - footprint.z0),
  };
  const massWidth = round(max.x - min.x);
  const massDepth = round(max.z - min.z);
  return {
    id: spec.id,
    family: spec.family,
    variant: spec.variant,
    siteKey: site.key,
    lot: site.lot,
    area: site.area,
    facing: site.facing,
    yaw: site.yaw,
    route: site.approach.route,
    envelope: {
      width: round(placement.envelopeWidth),
      depth: round(placement.envelopeDepth),
      footprint: {
        x0: round(footprint.x0),
        z0: round(footprint.z0),
        x1: round(footprint.x1),
        z1: round(footprint.z1),
      },
      entry: { x: round(placement.entry.x), z: round(placement.entry.z) },
      sidewalk: { x: round(placement.approach.x), z: round(placement.approach.z) },
    },
    mass: {
      width: massWidth,
      depth: massDepth,
      height: round(max.y - min.y),
      minY: round(min.y),
      maxY: round(max.y),
    },
    clearances,
    entrance: {
      x: round(placement.entry.x),
      z: round(placement.entry.z),
      offsetFromEnvelopeCenter: {
        x: round(placement.entry.x - placement.position.x),
        z: round(placement.entry.z - placement.position.z),
      },
    },
    coverage: {
      width: round(massWidth / placement.envelopeWidth),
      depth: round(massDepth / placement.envelopeDepth),
      area: round((massWidth * massDepth) / (placement.envelopeWidth * placement.envelopeDepth)),
    },
    fitsEnvelope:
      clearances.west >= -epsilon &&
      clearances.east >= -epsilon &&
      clearances.front >= -epsilon &&
      clearances.rear >= -epsilon,
  };
}

function comparisonPairData(family: ComparisonFamily, sites: readonly ComparisonSiteData[]): ComparisonPairData {
  const initial = sites.find((site) => site.family === family && site.variant === 'initial');
  const grown = sites.find((site) => site.family === family && site.variant === 'grown');
  if (!initial || !grown) throw new Error(`comparison pair ${family} is incomplete`);
  const offsetDeltaX = Math.abs(
    initial.entrance.offsetFromEnvelopeCenter.x - grown.entrance.offsetFromEnvelopeCenter.x,
  );
  const offsetDeltaZ = Math.abs(
    initial.entrance.offsetFromEnvelopeCenter.z - grown.entrance.offsetFromEnvelopeCenter.z,
  );
  return {
    family,
    initial: initial.id,
    grown: grown.id,
    sameEnvelope: initial.envelope.width === grown.envelope.width && initial.envelope.depth === grown.envelope.depth,
    entranceAligned: offsetDeltaX < 1e-6 && offsetDeltaZ < 1e-6,
    bothFitEnvelope: initial.fitsEnvelope && grown.fitsEnvelope,
    relativeSize: {
      width: round(grown.mass.width / initial.mass.width),
      depth: round(grown.mass.depth / initial.mass.depth),
      height: round(grown.mass.height / initial.mass.height),
    },
    heightDelta: round(grown.mass.height - initial.mass.height),
  };
}

interface ComparisonView {
  root: Entity;
  overlayRoot: Entity;
  data: ComparisonData;
}

function createComparison(stage: Stage, opening: AreaView): ComparisonView {
  const root = new Entity('blockout-manual-masses');
  opening.root.addChild(root);
  const overlayRoot = new Entity('blockout-lot-overlay');
  opening.root.addChild(overlayRoot);
  const sites: ComparisonSiteData[] = [];

  for (const spec of COMPARISON_SPECS) {
    const site = opening.composition.sites.find((candidate) => candidate.key === siteKeyForLot(spec.lot));
    if (!site) throw new Error(`comparison site ${spec.lot.join(',')} is missing from the opening block`);
    const placement = placementForSite(site);
    let boxes: Box[];
    let palette: number;
    let accent: number;
    if (spec.family === 'cafe') {
      boxes = spec.variant === 'initial' ? cafeInitialBoxes(placement) : cafeGrownBoxes(placement);
      palette = 0;
      accent = 2;
    } else {
      boxes = apartmentBoxes(placement, spec.variant === 'grown');
      palette = 3;
      accent = 4;
    }
    addBoxes(stage, root, boxes, stage.materials.lookup(palette, accent), `manual:${spec.id}`, {
      ...BUILDING_MESH_OPTIONS,
      seed: fnv1a32(spec.id),
    });
    sites.push(comparisonSiteData(spec, site, placement, boxes));
    addBoxes(
      stage,
      overlayRoot,
      envelopeOverlayBoxes(site),
      () => overlayMaterial(comparisonColor(spec)),
      `overlay:${spec.id}`,
    );
  }

  root.enabled = false;
  overlayRoot.enabled = false;
  return {
    root,
    overlayRoot,
    data: {
      schema: 'city-renderer/blockout-comparison@1',
      scene: 'city-blockout',
      note: 'Manual review-only masks. No note, thread, selection, knowledge state or assembly contract is involved.',
      sites,
      pairs: [comparisonPairData('cafe', sites), comparisonPairData('apartment', sites)],
    },
  };
}

interface ProbeView {
  fixture: ContractProbeFixture;
  root: Entity;
  /** Keyed by `${variant}:${decorated}`. */
  entities: Map<string, Entity>;
  emptyEntity: Entity | undefined;
}

/** Renders the four probe states through the same material lookup as ambient masses. */
function createProbeView(stage: Stage, opening: AreaView, fixture: ContractProbeFixture): ProbeView {
  const root = new Entity('contract-probe');
  opening.root.addChild(root);
  const sign = stage.materials.signMaterial(
    fixture.sign.title,
    fixture.palette.accentIndex,
    fixture.sign.width,
    fixture.sign.height,
    0,
  );
  const lookup = stage.materials.lookup(fixture.palette.paletteIndex, fixture.palette.accentIndex, sign);
  const entities = new Map<string, Entity>();
  for (const variant of ['initial', 'changed'] as const) {
    for (const decoration of ['decorated', 'bare'] as const) {
      const name = `probe:${variant}:${decoration}`;
      const entity = addBoxes(stage, root, fixture.render[variant][decoration], lookup, name, {
        ...BUILDING_MESH_OPTIONS,
        seed: fnv1a32(name),
      });
      entity.enabled = false;
      entities.set(`${variant}:${decoration === 'decorated'}`, entity);
    }
  }
  return { fixture, root, entities, emptyEntity: opening.emptyEntities.get(fixture.site.key) };
}

type ProofIntent = 'initial' | 'developed';

interface ProofView {
  data: AssemblyProofData;
  root: Entity;
  entities: Record<ProofIntent, Entity>;
  emptyEntity: Entity | undefined;
}

/**
 * Renders the Task 5.1 assembly proof through the same material lookup as the
 * ambient and manual masses. Both intents come from `assembleProofData`; the
 * scene only toggles which returned box list is enabled.
 */
function createProofView(stage: Stage, opening: AreaView, data: AssemblyProofData): ProofView {
  const root = new Entity('assembly-proof');
  opening.root.addChild(root);
  const anchor = data.initial.anchors.sign;
  const sign = stage.materials.signMaterial(data.state.title, 2, anchor.w, anchor.h, 0);
  const lookup = stage.materials.lookup(0, 2, sign);
  const entities = {} as Record<ProofIntent, Entity>;
  for (const intent of ['initial', 'developed'] as const) {
    const entity = addBoxes(stage, root, data[intent].boxes, lookup, `assembly-proof:${intent}`, {
      ...BUILDING_MESH_OPTIONS,
      seed: data.seed,
    });
    entity.enabled = false;
    entities[intent] = entity;
  }
  return { data, root, entities, emptyEntity: opening.emptyEntities.get(data.site.siteKey) };
}

interface FormsView {
  data: InitialFormsData;
  root: Entity;
  entities: Map<AssemblyFamily, Entity>;
  groundEntities: Map<AssemblyFamily, Entity>;
}

/**
 * Renders both complete initial forms through the same material lookup as the
 * ambient and manual masses. The boxes come from the B assemblers at
 * `intent: 'initial'`; this view only toggles visibility.
 */
function createFormsView(stage: Stage, opening: AreaView, data: InitialFormsData): FormsView {
  const root = new Entity('initial-forms');
  opening.root.addChild(root);
  const entities = new Map<AssemblyFamily, Entity>();
  const groundEntities = new Map<AssemblyFamily, Entity>();
  for (const form of data.forms) {
    const anchor = form.output.anchors.sign;
    const accent = form.family === 'cafe' ? 2 : 4;
    const palette = form.family === 'cafe' ? 0 : 3;
    const sign = stage.materials.signMaterial(form.title, accent, anchor.w, anchor.h, 0);
    const entity = addBoxes(
      stage,
      root,
      form.output.boxes,
      stage.materials.lookup(palette, accent, sign),
      `initial-form:${form.family}`,
      { ...BUILDING_MESH_OPTIONS, seed: form.seed },
    );
    entity.enabled = false;
    entities.set(form.family, entity);
    // Keep a composed frontage under the occupied site: a paved approach from
    // the sidewalk to the entrance, instead of the empty treatment's lawn.
    const { frontage } = form.site;
    const width = form.family === 'cafe' ? 1.9 : 1.4;
    const ground = addBoxes(
      stage,
      root,
      [
        box(
          (frontage.x0 + frontage.x1) / 2,
          PLATE + 0.01,
          (frontage.z0 + frontage.z1) / 2,
          width,
          0.016,
          frontage.z1 - frontage.z0,
          'stone',
        ),
      ],
      () => stage.materials.ground(form.family === 'cafe' ? 'plaza' : 'sidewalk'),
      `initial-form-frontage:${form.family}`,
    );
    ground.enabled = false;
    groundEntities.set(form.family, ground);
  }
  return { data, root, entities, groundEntities };
}

function buildArea(stage: Stage, composition: AreaComposition): AreaView {
  const [a, b] = composition.area;
  const offset = areaOffset(composition.area);
  const root = new Entity(`blockout-area-${a}-${b}`);
  root.setPosition(offset.x, 0, offset.z);
  stage.app.root.addChild(root);

  // One shared paving surface per composed room, so empty sites inside a room
  // are part of one place instead of separate pads.
  for (const room of composition.publicRooms) {
    const rx = room.rect.x1 - room.rect.x0;
    const rz = room.rect.z1 - room.rect.z0;
    const cx = offset.x + (room.rect.x0 + room.rect.x1) / 2;
    const cz = offset.z + (room.rect.z0 + room.rect.z1) / 2;
    addGround(
      stage,
      [box(cx, PLATE + 0.006, cz, rx, 0.012, rz, 'stone')],
      roomPaving(room),
      `room:${a}:${b}:${room.id}`,
    );
    if (room.id === 'pocket-park') {
      // A paved path crosses the lawn so the park reads as part of the route.
      addGround(
        stage,
        [box(cx, PLATE + 0.014, cz, 1.4, 0.012, rz * 0.94, 'stone')],
        'sidewalk',
        `room-path:${a}:${b}:${room.id}`,
      );
    }
  }

  const emptyEntities = new Map<string, Entity>();
  const layers = layersForSites(composition.sites);
  for (const layer of layers) {
    const site = composition.sites.find((candidate) => candidate.key === layer.siteKey);
    if (!site) continue;
    const room = composition.publicRooms.find((candidate) => candidate.siteKeys.includes(site.key));
    if (!room) continue;
    const palette = (site.local[0] + site.local[1]) % 6;
    const accent = site.local[0] % 5;
    const treatment = publicRoomDetailBoxes(site, room);
    const entity = addBoxes(
      stage,
      root,
      treatment.boxes,
      stage.materials.lookup(palette, accent),
      `empty:${site.key}`,
      { seed: fnv1a32(site.key) },
    );
    if (treatment.water.length > 0) {
      addBoxes(stage, entity, treatment.water, () => stage.materials.water(), `water:${site.key}`);
    }
    emptyEntities.set(site.key, entity);
  }

  for (const volume of composition.ambient) {
    const palette = fnv1a32(volume.id) % 6;
    const accent = fnv1a32(`${volume.id}:accent`) % 5;
    addBoxes(stage, root, ambientBoxes(volume), stage.materials.lookup(palette, accent), volume.id, {
      ...BUILDING_MESH_OPTIONS,
      seed: fnv1a32(volume.id),
    });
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

  for (const localX of [4, 12]) {
    const localZ = 2 * SITE_TILE + SIDEWALK / 2;
    const y = PLATE;
    addBoxes(
      stage,
      root,
      [
        box(localX, y + 1.8, localZ, 0.12, 3.6, 0.12, 'metal'),
        box(localX, y + 3.55, localZ, 0.42, 0.12, 0.42, 'metal'),
        box(localX, y + 3.47, localZ, 0.28, 0.06, 0.28, 'lamp'),
      ],
      stage.materials.lookup(4, 2),
      `street-lamp-${a}-${b}-${localX}`,
    );
    stage.lamps.add({
      kind: 'street',
      position: { x: offset.x + localX, y: y + 3.4, z: offset.z + localZ },
      color: [1, 0.78, 0.52],
      intensity: 1.1,
      range: 6.5,
      spot: { innerAngle: 20, outerAngle: 60, pitch: 0 },
      glowSize: 7,
      glowScale: 0.5,
      groundY: y,
    });
  }

  // Street trees between the site approaches break up the wide asphalt and
  // make the perimeter read as an inhabited street rather than a plate.
  const greenery: Box[] = [];
  const greeneryRng = mulberry32(fnv1a32(`greenery:${a}:${b}`));
  for (const localX of [4, 8, 12]) {
    addTree(greenery, localX, -SIDEWALK / 2, 0.55 + greeneryRng() * 0.12, greeneryRng);
    addTree(greenery, localX, BLOCK_Z + SIDEWALK / 2, 0.55 + greeneryRng() * 0.12, greeneryRng);
  }
  addBoxes(stage, root, greenery, stage.materials.lookup(2, 1), `greenery-${a}-${b}`);

  return { composition, root, emptyEntities };
}

/** One span of bank railing: two horizontal rails and evenly spaced posts. */
function addRailingRun(boxes: Box[], x: number, z0: number, z1: number): void {
  const y = PLATE;
  const length = z1 - z0;
  boxes.push(box(x, y + 0.82, (z0 + z1) / 2, 0.07, 0.07, length, 'metal'));
  boxes.push(box(x, y + 0.44, (z0 + z1) / 2, 0.05, 0.05, length, 'metal'));
  const posts = Math.max(2, Math.round(length / 2.4));
  for (let index = 0; index <= posts; index++) {
    const z = z0 + (index * length) / posts;
    boxes.push(box(x, y + 0.46, z, 0.09, 0.92, 0.09, 'metal'));
  }
}

/** The stepped stone arch and parapets that carry the primary lane over the canal. */
function addArchBridge(
  boxes: Box[],
  x0: number,
  x1: number,
  waterX0: number,
  waterX1: number,
  centerZ: number,
  width: number,
): void {
  const deckTop = 0.3;
  const spring = -0.55;
  const rise = 0.65;
  const segments = 11;
  const span = waterX1 - waterX0;
  for (let index = 0; index < segments; index++) {
    const t0 = index / segments;
    const t1 = (index + 1) / segments;
    const archHeight = spring + rise * Math.sin(Math.PI * ((t0 + t1) / 2));
    const centerX = waterX0 + span * ((t0 + t1) / 2);
    const height = deckTop - archHeight;
    boxes.push(box(centerX, archHeight + height / 2, centerZ, span / segments + 0.02, height, width, 'stone'));
  }
  boxes.push(box((x0 + x1) / 2, deckTop - 0.07, centerZ, x1 - x0, 0.14, width, 'stone'));
  boxes.push(box((x0 + x1) / 2, deckTop + 0.04, centerZ, x1 - x0, 0.08, width + 0.2, 'trim'));
  for (const z of [centerZ - width / 2 + 0.1, centerZ + width / 2 - 0.1]) {
    boxes.push(box((x0 + x1) / 2, deckTop + 0.44, z, x1 - x0, 0.88, 0.18, 'stone'));
    for (const x of [x0 + 0.35, x1 - 0.35]) {
      boxes.push(box(x, deckTop + 0.96, z, 0.22, 0.26, 0.26, 'stone'));
    }
  }
}

/** A narrow stone footbridge: a deck and two parapets, leaving water visible. */
function addFootBridge(boxes: Box[], x0: number, x1: number, centerZ: number, width = 2.6): void {
  const centerX = (x0 + x1) / 2;
  boxes.push(box(centerX, 0.16, centerZ, x1 - x0, 0.18, width, 'stone'));
  for (const dz of [-width / 2 + 0.07, width / 2 - 0.07]) {
    boxes.push(box(centerX, 0.46, centerZ + dz, x1 - x0, 0.5, 0.12, 'stone'));
  }
}

/**
 * The canal: sunken water, stone embankment walls, a towpath and railing on the
 * east bank, planting on the west bank, and a stepped arch bridge at the primary
 * lane. Every flat street or lane crossing keeps the city route connected. It
 * lies entirely inside the east crossing strip, outside all reservable sites.
 */
function buildCanal(stage: Stage): void {
  const x0 = CANAL_X0;
  const x1 = CANAL_X1;
  const waterX0 = x0 + 1.1;
  const waterX1 = x1 - 1.7;
  const canal = canalWorldRect();
  const z0 = canal.z0;
  const z1 = canal.z1;
  const boxes: Box[] = [];
  const water: Box[] = [];
  const y = PLATE;

  // Bed, water and both embankment walls. The ground apron is cut at the canal,
  // so the water sits in a real trench below the bank tops.
  boxes.push(box((waterX0 + waterX1) / 2, -0.9, (z0 + z1) / 2, waterX1 - waterX0 + 0.2, 0.2, z1 - z0, 'stone'));
  water.push(box((waterX0 + waterX1) / 2, -0.46, (z0 + z1) / 2, waterX1 - waterX0, 0.1, z1 - z0, 'stone'));
  boxes.push(box(waterX0 - 0.18, -0.5, (z0 + z1) / 2, 0.36, 1.44, z1 - z0, 'stone'));
  boxes.push(box(waterX1 + 0.18, -0.5, (z0 + z1) / 2, 0.36, 1.44, z1 - z0, 'stone'));

  // West bank planting edge and east bank towpath.
  boxes.push(box((x0 + waterX0) / 2, y + 0.05, (z0 + z1) / 2, waterX0 - x0, 0.12, z1 - z0, 'stone'));
  boxes.push(box((waterX1 + x1) / 2, y + 0.05, (z0 + z1) / 2, x1 - waterX1, 0.12, z1 - z0, 'stone'));
  for (let z = z0 + 2; z < z1; z += 2.8) {
    boxes.push(box(x0 + 0.55, y + 0.26, z, 0.7, 0.32, 0.7, 'plant'));
    boxes.push(box(x0 + 0.55, y + 0.42, z + 0.3, 0.4, 0.26, 0.4, 'plant'));
  }
  addRailingRun(boxes, x0 + 0.86, z0, z1);
  addRailingRun(boxes, x1 - 0.28, z0, z1);

  // Crossings: the primary lane gets a narrow stepped arch bridge; every other
  // lane or street crossing is a narrow footbridge, so the water stays visible.
  for (let b = -7; b <= 7; b++) {
    const laneCenter = b * PERIOD_Z + 2 * SITE_TILE + LANE / 2;
    const streetCenter = b * PERIOD_Z - STREET / 2;
    addFootBridge(boxes, x0, x1, streetCenter);
    if (b === 0) {
      addArchBridge(boxes, x0, x1, waterX0, waterX1, laneCenter, 3.2);
    } else {
      addFootBridge(boxes, x0, x1, laneCenter);
    }
  }

  const root = new Entity('blockout-canal');
  stage.app.root.addChild(root);
  addBoxes(stage, root, boxes, stage.materials.lookup(3, 4), 'canal-stone');
  if (water.length > 0) addBoxes(stage, root, water, () => stage.materials.water(), 'canal-water');
}

/**
 * The elevated railway: stone piers, a long deck, rails and sleepers, catenary
 * posts, and a static train silhouette behind the north frontage. Ambient only.
 */
function buildRailway(stage: Stage): void {
  // Set back toward the far side of the north street, with a slimmer deck and
  // piers so the train and the greater city behind it stay readable.
  const g = RAILWAY_WORLD;
  const cz = g.cz;
  const x0 = g.x0;
  const x1 = g.x1;
  const deckY = g.deckY;
  const boxes: Box[] = [];
  const metal: Box[] = [];
  const windows: Box[] = [];

  // Piers and caps.
  for (let x = x0 + 3; x < x1; x += g.pierStep) {
    boxes.push(box(x, (deckY - 0.4) / 2, cz, g.pierWidth, deckY - 0.4, g.pierDepth, 'stone'));
    boxes.push(box(x, deckY - 0.22, cz, g.capWidth, 0.4, g.capDepth, 'stone'));
  }
  // Deck, trim and parapets.
  boxes.push(box((x0 + x1) / 2, deckY, cz, x1 - x0, 0.4, g.deckDepth, 'stone'));
  boxes.push(box((x0 + x1) / 2, deckY + 0.26, cz, x1 - x0, 0.12, g.deckDepth + 0.3, 'trim'));
  for (const z of [cz - g.deckDepth / 2 + 0.06, cz + g.deckDepth / 2 - 0.06]) {
    boxes.push(box((x0 + x1) / 2, deckY + 0.58, z, x1 - x0, 0.5, 0.12, 'stone'));
  }
  // Sleepers and running rails.
  for (let x = x0 + 1; x < x1; x += 1.5) {
    boxes.push(box(x, deckY + 0.32, cz, 0.34, 0.07, 1.7, 'wood'));
  }
  for (const z of [cz - 0.45, cz + 0.45]) {
    metal.push(box((x0 + x1) / 2, deckY + 0.4, z, x1 - x0, 0.08, 0.1, 'metal'));
  }
  // Catenary posts with a cross arm and a contact wire.
  for (let x = x0 + 6; x < x1; x += 12) {
    metal.push(box(x, deckY + 2.2, cz + 1.0, 0.14, 3.6, 0.14, 'metal'));
    metal.push(box(x, deckY + 3.96, cz, 0.1, 0.1, 2.2, 'metal'));
  }
  metal.push(box((x0 + x1) / 2, deckY + 3.84, cz, x1 - x0, 0.04, 0.04, 'metal'));

  // Static train: three cars with warm windows and a livery stripe.
  const trainStart = 6;
  const carLength = 6.6;
  const carGap = 0.55;
  for (let car = 0; car < 3; car++) {
    const cx = trainStart + car * (carLength + carGap) + carLength / 2;
    boxes.push(box(cx, deckY + 1.28, cz, carLength, 1.9, 1.9, 'wall'));
    boxes.push(box(cx, deckY + 2.3, cz, carLength * 0.96, 0.2, 1.76, 'trim'));
    for (const z of [cz - 0.96, cz + 0.96]) {
      windows.push(box(cx, deckY + 1.5, z, carLength * 0.74, 0.56, 0.06, 'window'));
      boxes.push(box(cx, deckY + 0.86, z, carLength * 0.9, 0.22, 0.05, 'fabric'));
      metal.push(box(cx, deckY + 0.42, z, carLength * 0.9, 0.16, 0.08, 'metal'));
    }
    for (const dx of [-carLength * 0.42, carLength * 0.42]) {
      metal.push(box(cx + dx, deckY + 0.42, cz, 0.6, 0.18, 1.7, 'metal'));
    }
  }
  boxes.push(box(trainStart + 0.2, deckY + 1.1, cz, 0.22, 0.26, 0.36, 'lamp'));

  const root = new Entity('blockout-railway');
  stage.app.root.addChild(root);
  addBoxes(stage, root, boxes, stage.materials.lookup(4, 2), 'railway-structure');
  addBoxes(stage, root, metal, stage.materials.lookup(4, 2), 'railway-metal');
  addBoxes(stage, root, windows, stage.materials.lookup(0, 2), 'railway-windows', BUILDING_MESH_OPTIONS);
}

/**
 * Distant city rows beyond the composed blocks. They sit in the periodic street
 * bands, so they never overlap a reservable site envelope, and are simple
 * silhouettes that read as the greater city through fog.
 */
function buildGreaterCity(stage: Stage): void {
  const groups: Box[][] = [[], [], []];
  for (const b of greaterCityBuildings()) {
    const boxes = groups[b.group]!;
    if (b.axis === 'z') {
      boxes.push(box(b.x, b.height / 2, b.z, b.width, b.height, b.depth, 'wall'));
      boxes.push(box(b.x, b.height + 0.12, b.z, b.width + 0.25, 0.24, b.depth + 0.2, 'trim'));
      if (b.pitched) {
        boxes.push(box(b.x, b.height + 0.34, b.z, b.width * 0.68, 0.34, b.depth * 0.7, 'roof'));
      } else {
        boxes.push(box(b.x, b.height + 0.22, b.z, b.width * 0.9, 0.14, b.depth * 0.9, 'roof'));
      }
      boxes.push(box(b.x + b.tankOffset * b.width * 0.5, b.height + 0.55, b.z, 0.5, 0.6, 0.5, 'metal'));
      const face = b.z + b.sign * (b.depth / 2 + 0.03);
      boxes.push(box(b.x, 0.9, face, b.width * 0.68, 1.4, 0.06, b.frontage));
      boxes.push(box(b.x, 1.86, face + b.sign * 0.14, b.width * 0.84, 0.1, 0.3, 'fabric'));
      for (let floor = 1; floor < Math.floor((b.height - 0.8) / 1.9); floor++) {
        boxes.push(box(b.x, 1.5 + floor * 1.9, face, b.width * 0.58, 0.55, 0.05, 'window'));
      }
    } else {
      boxes.push(box(b.x, b.height / 2, b.z, b.depth, b.height, b.width, 'wall'));
      boxes.push(box(b.x, b.height + 0.12, b.z, b.depth + 0.2, 0.24, b.width + 0.25, 'trim'));
      if (b.pitched) {
        boxes.push(box(b.x, b.height + 0.34, b.z, b.depth * 0.7, 0.34, b.width * 0.68, 'roof'));
      } else {
        boxes.push(box(b.x, b.height + 0.22, b.z, b.depth * 0.9, 0.14, b.width * 0.9, 'roof'));
      }
      boxes.push(box(b.x, b.height + 0.55, b.z + b.tankOffset * b.width * 0.5, 0.5, 0.6, 0.5, 'metal'));
      const face = b.x + b.sign * (b.depth / 2 + 0.03);
      boxes.push(box(face, 0.9, b.z, 0.06, 1.4, b.width * 0.68, b.frontage));
      boxes.push(box(face + b.sign * 0.14, 1.86, b.z, 0.3, 0.1, b.width * 0.84, 'fabric'));
      for (let floor = 1; floor < Math.floor((b.height - 0.8) / 1.9); floor++) {
        boxes.push(box(face, 1.5 + floor * 1.9, b.z, 0.05, 0.55, b.width * 0.58, 'window'));
      }
    }
  }
  const root = new Entity('blockout-greater-city');
  stage.app.root.addChild(root);
  const palettes: [number, number][] = [
    [4, 2],
    [0, 1],
    [3, 4],
  ];
  groups.forEach((boxes, index) => {
    const [palette, accent] = palettes[index]!;
    addBoxes(stage, root, boxes, stage.materials.lookup(palette, accent), `greater-city-${index}`);
  });
}

interface ReviewLight {
  key: 'neutral' | 'warm';
  time: TimeOfDay;
  weather: Weather;
  label: string;
}

const REVIEW_LIGHTS: readonly ReviewLight[] = [
  { key: 'neutral', time: 'midday', weather: 'clear', label: 'neutral (midday, clear)' },
  { key: 'warm', time: 'dusk', weather: 'clear', label: 'warm (dusk, clear)' },
];

interface ReviewShotDef {
  id: string;
  pose: keyof typeof VIEWS;
  state: 'zero' | 'compare';
  overlay: boolean;
  purpose: string;
  family?: ComparisonFamily;
}

/**
 * The revised Task 1.3 shot matrix. Zero-note and comparison shots share the
 * overview, street, lane, oblique and seam poses so captures are tied. The new
 * canal, railway and perimeter views make the ambient context and the absence
 * of a stage edge judgeable; `reserved`, `site`, `overlay` and `entrance` keep
 * the spatial contract visible.
 */
const REVIEW_SHOT_DEFS: readonly ReviewShotDef[] = [
  {
    id: 'zero-overview',
    pose: 'overview',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note overview of the composed place, canal and railway in frame',
  },
  {
    id: 'zero-street',
    pose: 'street',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note street view on the north frontage below the viaduct',
  },
  {
    id: 'zero-lane',
    pose: 'lane',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note lane view along the continuous shop edge',
  },
  {
    id: 'zero-site',
    pose: 'site',
    state: 'zero',
    overlay: false,
    purpose: 'Empty reserved site seen from its sidewalk approach',
  },
  {
    id: 'zero-reserved',
    pose: 'reserved',
    state: 'zero',
    overlay: false,
    purpose: 'Empty reserved site with sidewalk and adjacent public room',
  },
  {
    id: 'zero-seam',
    pose: 'seam',
    state: 'zero',
    overlay: false,
    purpose: 'Opening-to-extension seam across the canal bridge',
  },
  {
    id: 'zero-canal-overview',
    pose: 'canalOverview',
    state: 'zero',
    overlay: false,
    purpose: 'Canal, embankments, towpath and bridge from above',
  },
  {
    id: 'zero-canal-close',
    pose: 'canalClose',
    state: 'zero',
    overlay: false,
    purpose: 'Canal close view with water, railing, planting and bridge',
  },
  {
    id: 'zero-railway-overview',
    pose: 'railwayOverview',
    state: 'zero',
    overlay: false,
    purpose: 'Elevated railway behind the north frontage in overview',
  },
  {
    id: 'zero-railway-close',
    pose: 'railwayClose',
    state: 'zero',
    overlay: false,
    purpose: 'Railway close view with piers, deck, rails and train silhouette',
  },
  {
    id: 'zero-perimeter-west',
    pose: 'perimeterWest',
    state: 'zero',
    overlay: false,
    purpose: 'West perimeter reads as a continuing city, not a stage edge',
  },
  {
    id: 'zero-perimeter-north',
    pose: 'perimeterNorth',
    state: 'zero',
    overlay: false,
    purpose: 'North perimeter reads as a continuing city, not a stage edge',
  },
  {
    id: 'zero-perimeter-south',
    pose: 'perimeterSouth',
    state: 'zero',
    overlay: false,
    purpose: 'South perimeter reads as a continuing city, not a stage edge',
  },
  {
    id: 'zero-oblique',
    pose: 'oblique',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note oblique rear/high view over the lane',
  },
  {
    id: 'compare-overview',
    pose: 'overview',
    state: 'compare',
    overlay: false,
    purpose: 'Four manual masses in the same overview pose as zero notes',
  },
  {
    id: 'compare-street',
    pose: 'compareStreet',
    state: 'compare',
    overlay: false,
    purpose: 'Four manual masses from the north frontage, entrances legible',
  },
  {
    id: 'compare-lane',
    pose: 'lane',
    state: 'compare',
    overlay: false,
    purpose: 'Four manual masses in the same lane pose as zero notes',
  },
  {
    id: 'compare-oblique',
    pose: 'oblique',
    state: 'compare',
    overlay: false,
    purpose: 'Oblique rear/high view of the four masses and their roofs',
  },
  {
    id: 'compare-overlay',
    pose: 'overlay',
    state: 'compare',
    overlay: true,
    purpose: 'Plan-like lot overlay: both variants inside identical site envelopes',
  },
  {
    id: 'compare-entrance',
    pose: 'entrance',
    state: 'compare',
    overlay: true,
    purpose: 'Entrance alignment for both pairs with the lot overlay',
  },
  {
    id: 'compare-seam',
    pose: 'seam',
    state: 'compare',
    overlay: false,
    purpose: 'Opening-to-extension seam with the comparison layer present',
  },
];

interface ReviewShot {
  name: string;
  id: string;
  pose: keyof typeof VIEWS;
  state: 'zero' | 'compare';
  overlay: boolean;
  time: TimeOfDay;
  weather: Weather;
  meta: Record<string, unknown>;
}

function buildShotMatrix(): ReviewShot[] {
  return REVIEW_LIGHTS.flatMap((light) =>
    REVIEW_SHOT_DEFS.map((def) => ({
      name: `${light.key}-${def.id}`,
      id: def.id,
      pose: def.pose,
      state: def.state,
      overlay: def.overlay,
      time: light.time,
      weather: light.weather,
      meta: {
        light: light.key,
        lighting: light.label,
        time: light.time,
        weather: light.weather,
        state: def.state,
        overlay: def.overlay,
        pose: def.pose,
        purpose: def.purpose,
        family: def.family ?? null,
      },
    })),
  );
}

const SHOT_MATRIX = buildShotMatrix();
const SHOT_BY_NAME = new Map(SHOT_MATRIX.map((shot) => [shot.name, shot]));

interface ProbeShotDef {
  pose: keyof typeof VIEWS;
  variant: ProbeVariant;
  decorated: boolean;
  purpose: string;
}

/**
 * Matched contract-probe captures: the same four camera poses for the initial
 * and changed café, with decoration on and off. The scene state is a probe
 * toggle, not a note state.
 */
const PROBE_SHOT_DEFS: readonly ProbeShotDef[] = [
  {
    pose: 'probeStreet',
    variant: 'initial',
    decorated: true,
    purpose: 'Initial café from its north-street approach, decoration on',
  },
  {
    pose: 'probeStreet',
    variant: 'initial',
    decorated: false,
    purpose: 'Initial café from its approach, decoration off',
  },
  {
    pose: 'probeStreet',
    variant: 'changed',
    decorated: true,
    purpose: 'Changed café from the same approach, decoration on',
  },
  {
    pose: 'probeStreet',
    variant: 'changed',
    decorated: false,
    purpose: 'Changed café from the same approach, decoration off',
  },
  {
    pose: 'probeOblique',
    variant: 'initial',
    decorated: true,
    purpose: 'Initial café oblique: ground-frontage opening and roof',
  },
  {
    pose: 'probeOblique',
    variant: 'initial',
    decorated: false,
    purpose: 'Initial café oblique, decoration off: structural form only',
  },
  {
    pose: 'probeOblique',
    variant: 'changed',
    decorated: true,
    purpose: 'Changed café oblique: added storey and displaced upper mass',
  },
  {
    pose: 'probeOblique',
    variant: 'changed',
    decorated: false,
    purpose: 'Changed café oblique, decoration off: structural form only',
  },
  {
    pose: 'probeEntrance',
    variant: 'initial',
    decorated: true,
    purpose: 'Initial café main entrance on the approach line',
  },
  {
    pose: 'probeEntrance',
    variant: 'initial',
    decorated: false,
    purpose: 'Initial café main entrance without decoration',
  },
  {
    pose: 'probeEntrance',
    variant: 'changed',
    decorated: true,
    purpose: 'Changed café main entrance: same door and approach',
  },
  {
    pose: 'probeEntrance',
    variant: 'changed',
    decorated: false,
    purpose: 'Changed café main entrance without decoration',
  },
  {
    pose: 'probeRoof',
    variant: 'initial',
    decorated: true,
    purpose: 'Initial café roof and parapet from above, decoration on',
  },
  {
    pose: 'probeRoof',
    variant: 'initial',
    decorated: false,
    purpose: 'Initial café roof without decoration',
  },
  {
    pose: 'probeRoof',
    variant: 'changed',
    decorated: true,
    purpose: 'Changed café roof moved up by the floor loop, decoration on',
  },
  {
    pose: 'probeRoof',
    variant: 'changed',
    decorated: false,
    purpose: 'Changed café roof without decoration',
  },
];

interface ProbeShot {
  name: string;
  id: string;
  pose: keyof typeof VIEWS;
  variant: ProbeVariant;
  decorated: boolean;
  time: TimeOfDay;
  weather: Weather;
  meta: Record<string, unknown>;
  probe: true;
}

function buildProbeShotMatrix(): ProbeShot[] {
  return REVIEW_LIGHTS.flatMap((light) =>
    PROBE_SHOT_DEFS.map((def) => {
      const decoration = def.decorated ? 'decorated' : 'bare';
      const id = `probe-${def.variant}-${decoration}-${def.pose}`;
      return {
        name: `${light.key}-${id}`,
        id,
        pose: def.pose,
        variant: def.variant,
        decorated: def.decorated,
        time: light.time,
        weather: light.weather,
        probe: true as const,
        meta: {
          light: light.key,
          lighting: light.label,
          time: light.time,
          weather: light.weather,
          state: 'probe',
          overlay: false,
          pose: def.pose,
          variant: def.variant,
          decorated: def.decorated,
          purpose: def.purpose,
          family: 'cafe',
        },
      };
    }),
  );
}

const PROBE_SHOT_MATRIX = buildProbeShotMatrix();
const PROBE_SHOT_BY_NAME = new Map(PROBE_SHOT_MATRIX.map((shot) => [shot.name, shot]));

interface ProofShotDef {
  pose: keyof typeof VIEWS;
  intent: ProofIntent;
  purpose: string;
}

/**
 * Matched assembly-proof captures: the approved café poses from the contract
 * probe plus a close oblique, each for the initial and developed intent. Both
 * intents are the same site and camera; only the architectural intent differs.
 */
const PROOF_SHOT_DEFS: readonly ProofShotDef[] = [
  {
    pose: 'probeStreet',
    intent: 'initial',
    purpose: 'Initial café from its north-street approach',
  },
  {
    pose: 'probeStreet',
    intent: 'developed',
    purpose: 'Developed café from the same approach: wider ground frontage',
  },
  {
    pose: 'proofClose',
    intent: 'initial',
    purpose: 'Initial café close oblique: frontage, entrance and roof',
  },
  {
    pose: 'proofClose',
    intent: 'developed',
    purpose: 'Developed café close oblique: horizontal wing beside the same entrance',
  },
  {
    pose: 'probeOblique',
    intent: 'initial',
    purpose: 'Initial café oblique rear/high mass',
  },
  {
    pose: 'probeOblique',
    intent: 'developed',
    purpose: 'Developed café oblique rear/high mass',
  },
  {
    pose: 'probeEntrance',
    intent: 'initial',
    purpose: 'Initial café main entrance on the approach line',
  },
  {
    pose: 'probeEntrance',
    intent: 'developed',
    purpose: 'Developed café main entrance: same door and approach',
  },
  {
    pose: 'probeRoof',
    intent: 'initial',
    purpose: 'Initial café roof from above: one storey',
  },
  {
    pose: 'probeRoof',
    intent: 'developed',
    purpose: 'Developed café roof from above: wider ground-floor mass, no second storey',
  },
  {
    pose: 'proofRear',
    intent: 'initial',
    purpose: 'Initial café rear from the lane side: rear mass and plinth support',
  },
  {
    pose: 'proofRear',
    intent: 'developed',
    purpose: 'Developed café rear: full plinth support under the main bay and wing',
  },
];

interface ProofShot {
  name: string;
  id: string;
  pose: keyof typeof VIEWS;
  intent: ProofIntent;
  time: TimeOfDay;
  weather: Weather;
  meta: Record<string, unknown>;
  proof: true;
}

function buildProofShotMatrix(): ProofShot[] {
  return REVIEW_LIGHTS.flatMap((light) =>
    PROOF_SHOT_DEFS.map((def) => {
      const id = `proof-${def.intent}-${def.pose}`;
      return {
        name: `${light.key}-${id}`,
        id,
        pose: def.pose,
        intent: def.intent,
        time: light.time,
        weather: light.weather,
        proof: true as const,
        meta: {
          light: light.key,
          lighting: light.label,
          time: light.time,
          weather: light.weather,
          state: 'proof',
          overlay: false,
          pose: def.pose,
          intent: def.intent,
          purpose: def.purpose,
          family: 'cafe',
        },
      };
    }),
  );
}

const PROOF_SHOT_MATRIX = buildProofShotMatrix();
const PROOF_SHOT_BY_NAME = new Map(PROOF_SHOT_MATRIX.map((shot) => [shot.name, shot]));

type FormShotFamily = 'both' | AssemblyFamily;

interface FormsShotDef {
  id: string;
  pose: keyof typeof VIEWS;
  family: FormShotFamily;
  purpose: string;
}

/**
 * Task 7.1/Task 8 matrix: the two assembled initial forms in context, then a
 * matched front, side, rear, roof and near view for each family. The café's
 * near view is the oblique close-up through its open frontage. Both forms stay
 * visible; the camera target selects the family under review.
 */
const FORMS_SHOT_DEFS: readonly FormsShotDef[] = [
  {
    id: 'forms-overview',
    pose: 'formsOverview',
    family: 'both',
    purpose: 'Both initial forms in the approved neighborhood overview',
  },
  {
    id: 'forms-street',
    pose: 'formsStreet',
    family: 'both',
    purpose: 'Both initial forms from the north street frontage',
  },
  {
    id: 'cafe-front',
    pose: 'probeEntrance',
    family: 'cafe',
    purpose: 'Café front and sidewalk approach',
  },
  {
    id: 'cafe-side',
    pose: 'probeOblique',
    family: 'cafe',
    purpose: 'Café oblique side mass',
  },
  {
    id: 'cafe-rear',
    pose: 'proofRear',
    family: 'cafe',
    purpose: 'Café rear from the lane side',
  },
  {
    id: 'cafe-roof',
    pose: 'probeRoof',
    family: 'cafe',
    purpose: 'Café roof from above',
  },
  {
    id: 'cafe-near',
    pose: 'cafeDepth',
    family: 'cafe',
    purpose: 'Café oblique close-up through the frontage opening into shallow depth',
  },
  {
    id: 'apartment-front',
    pose: 'apartmentFront',
    family: 'apartment',
    purpose: 'Apartment front, entrance and sidewalk approach',
  },
  {
    id: 'apartment-side',
    pose: 'apartmentSide',
    family: 'apartment',
    purpose: 'Apartment side mass and side windows',
  },
  {
    id: 'apartment-rear',
    pose: 'apartmentRear',
    family: 'apartment',
    purpose: 'Apartment rear from the lane side',
  },
  {
    id: 'apartment-roof',
    pose: 'apartmentRoof',
    family: 'apartment',
    purpose: 'Apartment roof, stair head, tank and vents',
  },
  {
    id: 'apartment-near',
    pose: 'apartmentNear',
    family: 'apartment',
    purpose: 'Apartment near front and residential entrance',
  },
];

interface FormsShot {
  name: string;
  id: string;
  pose: keyof typeof VIEWS;
  family: FormShotFamily;
  time: TimeOfDay;
  weather: Weather;
  meta: Record<string, unknown>;
  form: true;
}

function buildFormsShotMatrix(): FormsShot[] {
  return REVIEW_LIGHTS.flatMap((light) =>
    FORMS_SHOT_DEFS.map((def) => ({
      name: `${light.key}-${def.id}`,
      id: def.id,
      pose: def.pose,
      family: def.family,
      time: light.time,
      weather: light.weather,
      form: true as const,
      meta: {
        light: light.key,
        lighting: light.label,
        time: light.time,
        weather: light.weather,
        state: 'forms',
        overlay: false,
        pose: def.pose,
        family: def.family,
        purpose: def.purpose,
      },
    })),
  );
}

const FORMS_SHOT_MATRIX = buildFormsShotMatrix();
const FORMS_SHOT_BY_NAME = new Map(FORMS_SHOT_MATRIX.map((shot) => [shot.name, shot]));

export async function createCityBlockout(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const proofMode = params.has('proof');
  const probeMode = !proofMode && params.has('probe');
  const formsMode = !proofMode && !probeMode && params.has('forms');
  const time = param<TimeOfDay>(params, 'time', TIMES_OF_DAY, 'dusk');
  const weather = param<Weather>(params, 'weather', WEATHERS, 'clear');
  const quality: Quality = params.get('quality') === 'low' ? 'low' : 'high';

  const stage = await Stage.create(canvas, { time, weather, quality });

  // Review-only warm fill: the dusk preset leaves the south-facing frontages in
  // shadow, which hides depth and materials in the warm evidence. This light is
  // not part of the final art direction and is ignored by the primary page.
  const reviewFill = new Entity('blockout-review-fill');
  reviewFill.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.86, 0.7),
    intensity: 1.25,
    castShadows: false,
  });
  reviewFill.setEulerAngles(-52, 195, 0);
  stage.app.root.addChild(reviewFill);

  const compositions = RENDERED_AREAS.map((area) => compositionForArea(area));
  buildGround(stage, compositions);
  const areaViews = compositions.map((composition) => buildArea(stage, composition));
  buildCanal(stage);
  buildRailway(stage);
  buildGreaterCity(stage);

  const casters = new BoundingBox();
  casters.setMinMax(new Vec3(-30, 0, -32), new Vec3(46, 16, 40));
  stage.setShadowCasterBounds(casters);

  const openingView = areaViews.find((view) => view.composition.area[0] === 0 && view.composition.area[1] === 0);
  if (!openingView) throw new Error('opening block is missing from the blockout');
  const comparison = createComparison(stage, openingView);
  const probeView = probeMode ? createProbeView(stage, openingView, buildContractProbe()) : null;
  const proofView = proofMode ? createProofView(stage, openingView, buildAssemblyProof()) : null;
  const formsView = formsMode ? createFormsView(stage, openingView, buildInitialForms()) : null;
  const comparisonKeys = new Set(COMPARISON_SPECS.map((spec) => siteKeyForLot(spec.lot)));
  const formKeys = new Set(formsView?.data.forms.map((form) => form.site.siteKey) ?? []);
  let comparisonOn = false;
  let overlayOn = false;
  let formsOn = false;
  let probeState: { variant: ProbeVariant; decorated: boolean } = { variant: 'initial', decorated: true };
  let proofIntent: ProofIntent = 'initial';

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 220,
    initial: proofMode || probeMode ? VIEWS.probeStreet! : VIEWS.overview!,
  });
  rig.onViewChanged = () => {
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
  };
  stage.setFocus(rig.current.target, rig.current.distance);

  stage.onUpdate((dt) => {
    rig.update(dt);
    stage.setFocus(rig.current.target, rig.current.distance);
  });

  /** Swaps the four reserved sites between their empty treatment and manual mass. */
  const setComparison = (shown: boolean) => {
    comparisonOn = shown;
    comparison.root.enabled = shown;
    for (const [key, entity] of openingView.emptyEntities) {
      if (comparisonKeys.has(key)) entity.enabled = !shown;
    }
    stage.markSceneChanged('blockout');
  };

  const setOverlay = (shown: boolean) => {
    overlayOn = shown;
    comparison.overlayRoot.enabled = shown;
    stage.markSceneChanged('blockout');
  };

  /** Shows exactly one probe state and keeps site [0, 0] free of its empty treatment. */
  const setProbe = (variant: ProbeVariant, decorated: boolean): boolean => {
    if (!probeView) return false;
    probeState = { variant, decorated };
    for (const [key, entity] of probeView.entities) {
      entity.enabled = key === `${variant}:${decorated}`;
    }
    if (probeView.emptyEntity) probeView.emptyEntity.enabled = false;
    stage.markSceneChanged('blockout');
    return true;
  };

  /** Shows exactly one assembled intent and keeps site [0, 0] free of its empty treatment. */
  const setProof = (intent: ProofIntent): boolean => {
    if (!proofView) return false;
    proofIntent = intent;
    for (const [key, entity] of Object.entries(proofView.entities) as [ProofIntent, Entity][]) {
      entity.enabled = key === intent;
    }
    if (proofView.emptyEntity) proofView.emptyEntity.enabled = false;
    stage.markSceneChanged('blockout');
    return true;
  };

  /** Shows both complete initial forms on their approved sites. */
  const setForms = (shown: boolean): boolean => {
    if (!formsView) return false;
    formsOn = shown;
    for (const entity of formsView.entities.values()) entity.enabled = shown;
    for (const entity of formsView.groundEntities.values()) entity.enabled = shown;
    for (const [key, entity] of openingView.emptyEntities) {
      if (formKeys.has(key)) entity.enabled = !shown;
    }
    stage.markSceneChanged('blockout');
    return true;
  };

  /** Deterministic review move: sets the state layer, overlay and named camera pose. */
  const setShot = (name: string): boolean => {
    const shot = proofMode
      ? PROOF_SHOT_BY_NAME.get(name)
      : probeMode
        ? PROBE_SHOT_BY_NAME.get(name)
        : formsMode
          ? FORMS_SHOT_BY_NAME.get(name)
          : SHOT_BY_NAME.get(name);
    if (!shot) return false;
    const pose = VIEWS[shot.pose];
    if (!pose) return false;
    if ('proof' in shot) {
      setProof(shot.intent);
    } else if ('probe' in shot) {
      setProbe(shot.variant, shot.decorated);
    } else if ('form' in shot) {
      setComparison(false);
      setOverlay(false);
      setForms(true);
    } else {
      setComparison(shot.state === 'compare');
      setOverlay(shot.overlay);
    }
    rig.jumpTo(pose);
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
    return true;
  };

  if (proofMode) {
    setComparison(false);
    setOverlay(false);
    setProof('initial');
  } else if (probeMode) {
    setComparison(false);
    setOverlay(false);
    setProbe('initial', true);
  } else if (formsMode) {
    setComparison(false);
    setOverlay(false);
    setForms(true);
  } else {
    setComparison(params.has('occupied') || params.get('comparison') === '1');
    setOverlay(params.has('overlay'));
  }
  const named = VIEWS[params.get('view') ?? ''];
  if (named) rig.jumpTo(named);
  stage.setFocus(rig.current.target, rig.current.distance);

  if (params.get('ui') !== '0') {
    const proofActions = [
      { label: 'Initial', run: () => setProof('initial') },
      { label: 'Developed', run: () => setProof('developed') },
      { label: 'Street', run: () => rig.flyTo(VIEWS.probeStreet!) },
      { label: 'Close', run: () => rig.flyTo(VIEWS.proofClose!) },
      { label: 'Entrance', run: () => rig.flyTo(VIEWS.probeEntrance!) },
      { label: 'Roof', run: () => rig.flyTo(VIEWS.probeRoof!) },
    ];
    const probeActions = [
      { label: 'Initial', run: () => setProbe('initial', probeState.decorated) },
      { label: 'Changed', run: () => setProbe('changed', probeState.decorated) },
      { label: 'Decorated', run: () => setProbe(probeState.variant, true) },
      { label: 'Undecorated', run: () => setProbe(probeState.variant, false) },
      { label: 'Street', run: () => rig.flyTo(VIEWS.probeStreet!) },
      { label: 'Oblique', run: () => rig.flyTo(VIEWS.probeOblique!) },
      { label: 'Entrance', run: () => rig.flyTo(VIEWS.probeEntrance!) },
      { label: 'Roof', run: () => rig.flyTo(VIEWS.probeRoof!) },
    ];
    const formActions = [
      { label: 'Overview', run: () => setShot('forms-overview') },
      { label: 'Street', run: () => setShot('forms-street') },
      { label: 'Café front', run: () => setShot('cafe-front') },
      { label: 'Café near', run: () => setShot('cafe-near') },
      { label: 'Café roof', run: () => setShot('cafe-roof') },
      { label: 'Apartment front', run: () => setShot('apartment-front') },
      { label: 'Apartment near', run: () => setShot('apartment-near') },
      { label: 'Apartment roof', run: () => setShot('apartment-roof') },
      { label: 'Both forms', run: () => setForms(!formsOn) },
    ];
    const blockoutActions = [
      { label: 'Overview', run: () => rig.flyTo(VIEWS.overview!) },
      { label: 'Street', run: () => rig.flyTo(VIEWS.street!) },
      { label: 'Lane', run: () => rig.flyTo(VIEWS.lane!) },
      { label: 'Canal', run: () => rig.flyTo(VIEWS.canalOverview!) },
      { label: 'Railway', run: () => rig.flyTo(VIEWS.railwayOverview!) },
      { label: 'West edge', run: () => rig.flyTo(VIEWS.perimeterWest!) },
      { label: 'North edge', run: () => rig.flyTo(VIEWS.perimeterNorth!) },
      { label: 'South edge', run: () => rig.flyTo(VIEWS.perimeterSouth!) },
      { label: 'Oblique', run: () => rig.flyTo(VIEWS.oblique!) },
      { label: 'Reserved site', run: () => setShot('zero-reserved') },
      { label: 'Lot overlay', run: () => setShot('compare-overlay') },
      { label: 'Entrance fit', run: () => setShot('compare-entrance') },
      { label: 'Seam', run: () => rig.flyTo(VIEWS.seam!) },
      { label: 'Manual masses', run: () => setComparison(!comparisonOn) },
      { label: 'Lot overlay layer', run: () => setOverlay(!overlayOn) },
    ];
    createDebugPanel(stage, {
      info: () =>
        proofMode
          ? `assembly proof · ${proofIntent} (review-only intent)`
          : probeMode
            ? `contract probe · ${probeState.variant} · ${probeState.decorated ? 'decorated' : 'undecorated'}`
            : formsMode
              ? `initial forms · café + apartment${formsOn ? '' : ' hidden'} (review-only)`
              : `opening + extension · ${comparisonOn ? 'four manual masses' : 'zero notes'}${overlayOn ? ' · lot overlay' : ''}`,
      actions: proofMode ? proofActions : probeMode ? probeActions : formsMode ? formActions : blockoutActions,
    });
  }

  const allSites = areaViews.flatMap((view) => view.composition.sites);
  const cameraState = () => ({
    target: { x: rig.current.target.x, y: rig.current.target.y, z: rig.current.target.z },
    // Normalise the orbit angle so the same orientation records the same pose
    // after the rig has taken the short way around more than once.
    yaw: ((rig.current.yaw % 360) + 360) % 360,
    pitch: rig.current.pitch,
    distance: rig.current.distance,
  });
  (window as unknown as { nocityBlockout: unknown }).nocityBlockout = {
    ready: true,
    deviceType: stage.deviceType,
    stage,
    compositions,
    sites: allSites,
    views: VIEWS,
    shotMatrix: () =>
      (proofMode
        ? PROOF_SHOT_MATRIX
        : probeMode
          ? PROBE_SHOT_MATRIX
          : formsMode
            ? FORMS_SHOT_MATRIX
            : SHOT_MATRIX
      ).map((shot) => ({
        ...shot,
        meta: { ...shot.meta },
      })),
    comparison: () => comparison.data,
    probe: () => probeView?.fixture.data ?? null,
    probeState: () => ({ ...probeState }),
    proof: () => proofView?.data ?? null,
    proofIntent: () => proofIntent,
    forms: () => formsView?.data ?? null,
    formsOn: () => formsOn,
    cameraState,
    cameraPose: () => {
      const pos = stage.camera.getPosition();
      const forward = stage.camera.forward;
      return {
        position: { x: pos.x, y: pos.y, z: pos.z },
        forward: { x: forward.x, y: forward.y, z: forward.z },
        yaw: rig.current.yaw,
        pitch: rig.current.pitch,
        distance: rig.current.distance,
      };
    },
    setShot,
    setView: setShot,
    setComparison,
    setOverlay,
    setProbe,
    setProof,
    setForms,
    occupiedSites: () =>
      comparisonOn
        ? [...comparisonKeys]
        : formsOn
          ? [...formKeys]
          : proofView
            ? [proofView.data.site.siteKey]
            : [],
  };

  return { deviceType: stage.deviceType };
}
