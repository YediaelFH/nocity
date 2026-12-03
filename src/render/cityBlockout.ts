/**
 * Review-only city blockout (city-renderer Task 1.1).
 *
 * URL: `?blockout` with optional `time`, `weather`, `quality`, `view` and
 * `occupied`. It is a review view, not the primary page. `?gallery` and
 * `?bench` keep their existing precedence in `main.ts`.
 *
 * The scene renders the opening block `[0, 0]` and the representative
 * extension block `[1, 0]` side by side, so the seam, continuous lane and
 * repeated site template can be inspected. Empty sites show their authored
 * frontage treatment. The `?occupied` switch or the debug action swaps a
 * neutral occupancy probe into two sites; Task 1.2 replaces those probes with
 * the four authored review masses. No knowledge building, note, selection or
 * thread state participates here.
 */
import { BoundingBox, Entity, Vec3 } from 'playcanvas';
import { box } from '../core/kit';
import type { Box } from '../core/kit';
import { fnv1a32 } from '../core/hash';
import { mulberry32 } from '../core/prng';
import { boxesToEntity } from './boxMesh';
import type { BoxMeshOptions, MaterialLookup } from './boxMesh';
import { CameraRig } from './cameraRig';
import type { CameraState } from './cameraRig';
import { BUILDING_MESH_OPTIONS } from './cityMaterials';
import { TIMES_OF_DAY, WEATHERS } from './environment';
import type { TimeOfDay, Weather } from './environment';
import { BLOCK_X, BLOCK_Z, LANE, PLATE, SIDEWALK, STREET } from './layout';
import { areaOffset, compositionForArea, layersForSites, siteKeyForLot } from './reservedSites';
import type { AmbientVolume, AreaComposition, Site, SitePlacement } from './reservedSites';
import { Stage } from './stage';
import type { Quality } from './stage';
import { createDebugPanel } from '../ui/debugPanel';

const LANE_CENTER_Z = 2 * 4 + LANE / 2;
const SITE_TILE = 4;

const VIEWS: Record<string, CameraState> = {
  overview: {
    target: new Vec3(8, 0, BLOCK_Z / 2),
    yaw: 35,
    pitch: 38,
    distance: 125,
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
  street: {
    target: new Vec3(BLOCK_X / 2, 1, BLOCK_Z + 2),
    yaw: 15,
    pitch: 22,
    distance: 42,
  },
  site: {
    target: new Vec3(10, 1, 9),
    yaw: 0,
    pitch: 16,
    distance: 11,
  },
};

const PROBE_LOTS: readonly [number, number][] = [
  [2, 1],
  [3, 3],
];

interface AreaView {
  composition: AreaComposition;
  root: Entity;
  emptyEntities: Map<string, Entity>;
  probeEntities: Map<string, Entity>;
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
    case 'workshop':
      boxes.push(
        box(centerX, y + Math.min(height, 1.9) / 2, centerZ, width * 0.82, Math.min(height, 1.9), depth * 0.78, 'wall'),
      );
      boxes.push(box(centerX, y + Math.min(height, 1.9) + 0.12, centerZ, width * 0.92, 0.24, depth * 0.86, 'roof'));
      boxes.push(box(centerX, y + Math.min(height, 1.9) + 0.42, centerZ, width * 0.6, 0.32, depth * 0.6, 'roof'));
      boxes.push(box(centerX, y + 0.62, frontZ, width * 0.3, 1.24, 0.08, 'shutter'));
      boxes.push(box(x1 - 0.35, y + height + 0.65, centerZ + (rng() - 0.5) * 0.4, 0.22, 1.3, 0.22, 'metal'));
      boxes.push(box(x0 + 0.5, y + 0.26, centerZ, 0.5, 0.52, 0.5, 'wood'));
      break;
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

function probeBoxes(placement: SitePlacement): Box[] {
  const { footprint, position, entry, facing } = placement;
  const width = footprint.x1 - footprint.x0;
  const depth = footprint.z1 - footprint.z0;
  const height = 3.4;
  const frontSign = facing === 'north' ? -1 : 1;
  return [
    box(position.x, PLATE + height / 2, position.z, width, height, depth, 'wall'),
    box(position.x, PLATE + height + 0.15, position.z, width * 0.9, 0.3, depth * 0.9, 'roof'),
    box(position.x, PLATE + 0.9, entry.z + frontSign * 0.01, 0.7, 1.8, 0.08, 'door'),
    box(position.x - width * 0.27, PLATE + 1.8, entry.z + frontSign * 0.01, 0.5, 0.6, 0.06, 'window'),
    box(position.x + width * 0.27, PLATE + 1.8, entry.z + frontSign * 0.01, 0.5, 0.6, 0.06, 'window'),
  ];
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

  return { composition, root, emptyEntities, probeEntities: new Map() };
}

function applyOccupancy(stage: Stage, views: readonly AreaView[], occupied: ReadonlySet<string>): void {
  for (const view of views) {
    for (const [key, entity] of view.emptyEntities) {
      entity.enabled = !occupied.has(key);
    }
    for (const entity of [...view.probeEntities.values()]) entity.destroy();
    view.probeEntities.clear();

    for (const site of view.composition.sites) {
      if (!occupied.has(site.key)) continue;
      const layer = layersForSites([site], occupied)[0];
      if (!layer || !layer.building) continue;
      const entity = addBoxes(
        stage,
        view.root,
        probeBoxes(layer.building),
        stage.materials.lookup(3, 0),
        `occupied-probe:${site.key}`,
        { ...BUILDING_MESH_OPTIONS, seed: fnv1a32(site.key) },
      );
      view.probeEntities.set(site.key, entity);
    }
  }
  stage.markSceneChanged('blockout');
}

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

  const defaultOccupied = params.has('occupied')
    ? new Set(PROBE_LOTS.map((lot) => siteKeyForLot(lot)))
    : new Set<string>();
  let occupied = defaultOccupied;
  applyOccupancy(stage, areaViews, occupied);

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 220,
    initial: VIEWS.overview!,
  });
  const named = VIEWS[params.get('view') ?? ''];
  if (named) rig.jumpTo(named);
  rig.onViewChanged = () => {
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
  };
  stage.setFocus(rig.current.target, rig.current.distance);

  stage.onUpdate((dt) => {
    rig.update(dt);
    stage.setFocus(rig.current.target, rig.current.distance);
  });

  const setOccupiedSites = (keys: readonly string[]) => {
    occupied = new Set(keys);
    applyOccupancy(stage, areaViews, occupied);
  };

  const toggleProbe = () => {
    if (occupied.size > 0) {
      setOccupiedSites([]);
    } else {
      setOccupiedSites(PROBE_LOTS.map((lot) => siteKeyForLot(lot)));
    }
  };

  if (params.get('ui') !== '0') {
    createDebugPanel(stage, {
      info: () => `opening + extension · ${occupied.size} occupied probe${occupied.size === 1 ? '' : 's'}`,
      actions: [
        { label: 'Overview', run: () => rig.flyTo(VIEWS.overview!) },
        { label: 'Lane', run: () => rig.flyTo(VIEWS.lane!) },
        { label: 'Seam', run: () => rig.flyTo(VIEWS.seam!) },
        { label: 'Street', run: () => rig.flyTo(VIEWS.street!) },
        { label: 'Empty site', run: () => rig.flyTo(VIEWS.site!) },
        { label: 'Occupied probe', run: toggleProbe },
      ],
    });
  }

  const allSites = areaViews.flatMap((view) => view.composition.sites);
  (window as unknown as { nocityBlockout: unknown }).nocityBlockout = {
    stage,
    compositions,
    sites: allSites,
    views: VIEWS,
    setOccupiedSites,
    occupiedSites: () => [...occupied],
  };

  return { deviceType: stage.deviceType };
}
