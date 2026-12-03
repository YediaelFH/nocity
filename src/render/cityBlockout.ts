/**
 * Review-only city blockout (city-renderer Tasks 1.1 and 1.2).
 *
 * URL: `?blockout` with optional `time`, `weather`, `quality`, `view`,
 * `occupied` / `comparison=1`, and `overlay`. It is a review view, not the
 * primary page. `?gallery` and `?bench` keep their existing precedence in
 * `main.ts`.
 *
 * The scene renders the opening block `[0, 0]`, the representative extension
 * block `[1, 0]`, and a context block at `[-1, 0]`. Empty sites show their
 * authored frontage treatment. The review-only comparison layer adds four
 * manually authored masks on reserved sites: café initial, café grown
 * horizontally, apartment initial, and apartment grown vertically. They prove
 * spatial fit only: no note, thread, selection, knowledge state, assembly
 * contract or production growth participates here.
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
import { TIMES_OF_DAY, WEATHERS } from './environment';
import type { TimeOfDay, Weather } from './environment';
import { BLOCK_X, BLOCK_Z, LANE, PLATE, SIDEWALK, STREET } from './layout';
import { areaOffset, compositionForArea, layersForSites, placementForSite, siteKeyForLot } from './reservedSites';
import type { AmbientVolume, AreaComposition, Site, SitePlacement } from './reservedSites';
import { Stage } from './stage';
import type { Quality } from './stage';
import { createDebugPanel } from '../ui/debugPanel';

const LANE_CENTER_Z = 2 * 4 + LANE / 2;
const SITE_TILE = 4;

/**
 * Named review poses. The four comparison masses sit on the north row
 * (`[0…3, 0]`), which fronts the north street and leaves the lane ambient mass
 * behind them instead of between the camera and the façades. Overview, street,
 * oblique and entrance poses are shared by the zero-note and comparison states
 * so the captures are tied.
 */
const VIEWS: Record<string, CameraState> = {
  overview: {
    target: new Vec3(8, 2.5, 10),
    yaw: 180,
    pitch: 35,
    distance: 72,
  },
  street: {
    target: new Vec3(BLOCK_X / 2, 4.2, 3),
    yaw: 180,
    pitch: 20,
    distance: 52,
  },
  oblique: {
    target: new Vec3(BLOCK_X / 2, 1, 2),
    yaw: 20,
    pitch: 45,
    distance: 44,
  },
  overlay: {
    target: new Vec3(BLOCK_X / 2, 0, 3.5),
    yaw: 180,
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
    target: new Vec3(10, 1, 2.2),
    yaw: 180,
    pitch: 24,
    distance: 14,
  },
  lane: {
    target: new Vec3(BLOCK_X / 2, 1, LANE_CENTER_Z),
    yaw: 70,
    pitch: 24,
    distance: 34,
  },
  seam: {
    target: new Vec3(BLOCK_X + STREET / 2, 1, BLOCK_Z / 2),
    yaw: 70,
    pitch: 26,
    distance: 36,
  },
  site: {
    target: new Vec3(10, 1, 9),
    yaw: 0,
    pitch: 16,
    distance: 11,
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

function addGround(
  stage: Stage,
  boxes: readonly Box[],
  kind: 'street' | 'sidewalk' | 'lane' | 'plaza',
  name: string,
): void {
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

  const street = [box((minX + maxX) / 2, -0.02, (minZ + maxZ) / 2, maxX - minX, 0.04, maxZ - minZ, 'stone')];

  const plates: Box[] = [];
  const lanes: Box[] = [];
  const sidewalks: Box[] = [];
  const crossings: Box[] = [];

  for (const offset of offsets) {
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

    // Crosswalk bars where the lane meets the east crossing. They continue
    // across the seam to the extension's west edge without changing the route.
    for (let index = 0; index < 4; index++) {
      const x = offset.x + BLOCK_X + (STREET * (index + 0.5)) / 4;
      crossings.push(box(x, 0.045, offset.z + LANE_CENTER_Z, 0.42, 0.02, LANE - 0.8, 'stone'));
    }
  }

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

function emptyTreatmentBoxes(site: Site): Box[] {
  const boxes: Box[] = [];
  const rng = mulberry32(fnv1a32(site.key));
  const { footprint } = site.envelope;
  const width = footprint.x1 - footprint.x0;
  const depth = footprint.z1 - footprint.z0;
  const centerX = (footprint.x0 + footprint.x1) / 2;
  const centerZ = (footprint.z0 + footprint.z1) / 2;
  const y = PLATE;
  const frontZ = site.facing === 'north' ? footprint.z0 : footprint.z1;
  const inward = site.facing === 'north' ? 1 : -1;

  switch (site.emptyTreatment) {
    case 'planted-edge':
      boxes.push(box(centerX, y + 0.02, centerZ, width, 0.04, depth, 'plant'));
      boxes.push(box(centerX, y + 0.16, frontZ + inward * 0.18, width * 0.92, 0.28, 0.34, 'plant'));
      boxes.push(box(footprint.x0 + 0.22, y + 0.2, centerZ, 0.3, 0.32, depth * 0.8, 'plant'));
      addTree(boxes, centerX, centerZ + inward * 0.25, 0.8, rng);
      break;
    case 'pocket-court':
      boxes.push(box(centerX, y + 0.02, centerZ, width, 0.04, depth, 'stone'));
      addBench(boxes, centerX, frontZ + inward * 0.45, site.facing === 'north' || site.facing === 'south');
      addPlanter(boxes, footprint.x0 + 0.45, centerZ - inward * 0.55, 0.55, 0.55);
      boxes.push(box(footprint.x1 - 0.35, y + 0.35, centerZ + inward * 0.4, 0.18, 0.5, 0.18, 'lamp'));
      break;
    case 'noticeboard':
      boxes.push(box(centerX, y + 0.02, centerZ, width, 0.04, depth, 'stone'));
      boxes.push(
        box(centerX - 0.45, y + 0.5, centerZ - inward * 0.5, 0.12, 1.0, 0.12, 'wood'),
        box(centerX + 0.45, y + 0.5, centerZ - inward * 0.5, 0.12, 1.0, 0.12, 'wood'),
        box(centerX, y + 0.95, centerZ - inward * 0.5, 1.1, 0.55, 0.08, 'wood'),
      );
      addPlanter(boxes, footprint.x1 - 0.45, centerZ + inward * 0.55, 0.55, 0.55);
      break;
    case 'service-yard':
      boxes.push(box(centerX, y + 0.02, centerZ, width, 0.04, depth, 'stone'));
      boxes.push(
        box(footprint.x0 + 0.55, y + 0.26, centerZ - inward * 0.35, 0.55, 0.52, 0.55, 'wood'),
        box(footprint.x0 + 0.55, y + 0.52, centerZ - inward * 0.35, 0.45, 0.25, 0.45, 'wood'),
        box(footprint.x1 - 0.55, y + 0.32, centerZ + inward * 0.25, 0.62, 0.64, 0.62, 'metal'),
      );
      boxes.push(
        box(centerX, y + 0.22, frontZ + inward * 0.12, width * 0.86, 0.16, 0.12, 'metal'),
        box(centerX, y + 0.4, frontZ + inward * 0.12, width * 0.86, 0.08, 0.08, 'metal'),
      );
      break;
  }

  return boxes;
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

function buildArea(stage: Stage, composition: AreaComposition): AreaView {
  const [a, b] = composition.area;
  const offset = areaOffset(composition.area);
  const root = new Entity(`blockout-area-${a}-${b}`);
  root.setPosition(offset.x, 0, offset.z);
  stage.app.root.addChild(root);

  const emptyEntities = new Map<string, Entity>();
  const layers = layersForSites(composition.sites);
  for (const layer of layers) {
    const site = composition.sites.find((candidate) => candidate.key === layer.siteKey);
    if (!site) continue;
    const palette = (site.local[0] + site.local[1]) % 6;
    const accent = site.local[0] % 5;
    const entity = addBoxes(
      stage,
      root,
      emptyTreatmentBoxes(site),
      stage.materials.lookup(palette, accent),
      `empty:${site.key}`,
      { seed: fnv1a32(site.key) },
    );
    emptyEntities.set(site.key, entity);
  }

  for (const volume of composition.ambient) {
    const palette = fnv1a32(volume.id) % 6;
    const accent = fnv1a32(`${volume.id}:accent`) % 5;
    addBoxes(stage, root, ambientBoxes(volume), stage.materials.lookup(palette, accent), volume.id, {
      ...BUILDING_MESH_OPTIONS,
      seed: fnv1a32(volume.id),
    });
    if (volume.kind === 'landmark' || volume.kind === 'focal-point' || volume.kind === 'market') {
      stage.lamps.add({
        kind: 'lantern',
        position: {
          x: offset.x + (volume.footprint.x0 + volume.footprint.x1) / 2,
          y: PLATE + volume.height,
          z: offset.z + (volume.footprint.z0 + volume.footprint.z1) / 2,
        },
        color: [1, 0.78, 0.5],
        intensity: 1.2,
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

  return { composition, root, emptyEntities };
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
 * The Task 1.2 shot matrix. Zero-note and comparison shots share the overview,
 * street and oblique poses. `reserved` frames the empty `[2,0]` site with its
 * sidewalk and the lane ambient roofs; `overlay` and `entrance` show the
 * envelope and entry alignment of the manual masses.
 */
const REVIEW_SHOT_DEFS: readonly ReviewShotDef[] = [
  {
    id: 'zero-overview',
    pose: 'overview',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note overview of the composed place',
  },
  {
    id: 'zero-street',
    pose: 'street',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note street view on the north frontage',
  },
  {
    id: 'zero-oblique',
    pose: 'oblique',
    state: 'zero',
    overlay: false,
    purpose: 'Zero-note oblique rear/high view over the lane',
  },
  {
    id: 'zero-reserved',
    pose: 'reserved',
    state: 'zero',
    overlay: false,
    purpose: 'Empty reserved site with sidewalk and adjacent ambient frontage',
  },
  {
    id: 'zero-seam',
    pose: 'seam',
    state: 'zero',
    overlay: false,
    purpose: 'Opening-to-extension seam with empty sites',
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
    pose: 'street',
    state: 'compare',
    overlay: false,
    purpose: 'Four manual masses in the same street pose as zero notes',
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

export async function createCityBlockout(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const time = param<TimeOfDay>(params, 'time', TIMES_OF_DAY, 'dusk');
  const weather = param<Weather>(params, 'weather', WEATHERS, 'clear');
  const quality: Quality = params.get('quality') === 'low' ? 'low' : 'high';

  const stage = await Stage.create(canvas, { time, weather, quality });

  const compositions = [compositionForArea([-1, 0]), compositionForArea([0, 0]), compositionForArea([1, 0])];
  buildGround(stage, compositions);
  const areaViews = compositions.map((composition) => buildArea(stage, composition));

  const offsets = compositions.map((composition) => areaOffset(composition.area));
  const casters = new BoundingBox();
  casters.setMinMax(
    new Vec3(Math.min(...offsets.map((offset) => offset.x - STREET)), 0, -STREET),
    new Vec3(Math.max(...offsets.map((offset) => offset.x + BLOCK_X + STREET)), 14, BLOCK_Z + STREET),
  );
  stage.setShadowCasterBounds(casters);

  const openingView = areaViews.find((view) => view.composition.area[0] === 0 && view.composition.area[1] === 0);
  if (!openingView) throw new Error('opening block is missing from the blockout');
  const comparison = createComparison(stage, openingView);
  const comparisonKeys = new Set(COMPARISON_SPECS.map((spec) => siteKeyForLot(spec.lot)));
  let comparisonOn = false;
  let overlayOn = false;

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 220,
    initial: VIEWS.overview!,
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

  /** Deterministic review move: sets the state layer, overlay and named camera pose. */
  const setShot = (name: string): boolean => {
    const shot = SHOT_BY_NAME.get(name);
    if (!shot) return false;
    const pose = VIEWS[shot.pose];
    if (!pose) return false;
    setComparison(shot.state === 'compare');
    setOverlay(shot.overlay);
    rig.jumpTo(pose);
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
    return true;
  };

  setComparison(params.has('occupied') || params.get('comparison') === '1');
  setOverlay(params.has('overlay'));
  const named = VIEWS[params.get('view') ?? ''];
  if (named) rig.jumpTo(named);
  stage.setFocus(rig.current.target, rig.current.distance);

  if (params.get('ui') !== '0') {
    createDebugPanel(stage, {
      info: () =>
        `opening + extension · ${comparisonOn ? 'four manual masses' : 'zero notes'}${overlayOn ? ' · lot overlay' : ''}`,
      actions: [
        { label: 'Overview', run: () => rig.flyTo(VIEWS.overview!) },
        { label: 'Street', run: () => rig.flyTo(VIEWS.street!) },
        { label: 'Oblique', run: () => rig.flyTo(VIEWS.oblique!) },
        { label: 'Lane', run: () => rig.flyTo(VIEWS.lane!) },
        { label: 'Reserved site', run: () => setShot('zero-reserved') },
        { label: 'Lot overlay', run: () => setShot('compare-overlay') },
        { label: 'Entrance fit', run: () => setShot('compare-entrance') },
        { label: 'Seam', run: () => rig.flyTo(VIEWS.seam!) },
        { label: 'Manual masses', run: () => setComparison(!comparisonOn) },
        { label: 'Lot overlay layer', run: () => setOverlay(!overlayOn) },
      ],
    });
  }

  const allSites = areaViews.flatMap((view) => view.composition.sites);
  const cameraState = () => ({
    target: { x: rig.current.target.x, y: rig.current.target.y, z: rig.current.target.z },
    yaw: rig.current.yaw,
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
    shotMatrix: () => SHOT_MATRIX.map((shot) => ({ ...shot, meta: { ...shot.meta } })),
    comparison: () => comparison.data,
    cameraState,
    setShot,
    setView: setShot,
    setComparison,
    setOverlay,
    occupiedSites: () => (comparisonOn ? [...comparisonKeys] : []),
  };

  return { deviceType: stage.deviceType };
}
