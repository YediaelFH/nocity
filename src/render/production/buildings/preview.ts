/**
 * Review-only architecture preview.
 *
 * This module is never imported by the app: the architecture capture runner
 * loads it on demand from a host page, drives `show(preset)` and screenshots the
 * frame. It boots the shared `Stage` at one of three review poses along the C2
 * view direction (plus the close board pose), builds the production buildings
 * through the `buildBuilding` seam, and renders each
 * `BuiltMesh` as one PlayCanvas mesh. Materials are the C2 family; per-building
 * colour goes through `cloneMaterials(tintsFor(spec))`, and the sign always
 * binds the untouched base `sign` material (never a repaint).
 *
 * The preview is deliberately a data/geometry consumer: it does not import a
 * slice scene module at runtime, only the C2 material factory. No props, no
 * decoration, no notes UI.
 */
import { BoundingBox, Color, Entity, Mesh, MeshInstance, StandardMaterial, Vec3, calculateNormals } from 'playcanvas';
import { Stage } from '../../stage';
import { cloneMaterials, createC2Materials } from '../../slice/c2/materials';
import { GAMEPLAY, GROWTH } from '../contract';
import type { BuildingSpec, BuiltMesh, MaterialKey } from '../contract';
import { APARTMENT_SPEC } from './apartment';
import { BACKGROUND_SPECS, placeBackgroundRow } from './background';
import { CAFE_SPEC } from './cafe';
import { tintsFor } from './contract';
import { buildBuilding } from './index';
import { bakeMeshes, MeshBuilder } from './kit';
import { NEIGHBOUR_ROW_WIDTH, NEIGHBOUR_VARIANTS, placeNeighbourRow } from './neighbours';

export interface ArchPreviewHandle {
  ready: Promise<void>;
  deviceType: string;
  camera: {
    eye: readonly number[];
    target: readonly number[];
    fov: number;
    near: number;
    far: number;
  };
  variants(): string[];
  show(id: string): Promise<void>;
  signScreenRect(): { x: number; y: number; width: number; height: number } | null;
  signInfo(): { materialIsBaseSign: boolean; hasDiffuseMap: boolean; meshCount: number; onScreen: boolean };
  brandAudit(): { total: number; branded: { id: string; signMeshes: number }[]; ok: boolean };
  boardScreenRect(): { x: number; y: number; width: number; height: number } | null;
  tintAudit(): { id: string; cloth: [number, number, number]; paintedWood: [number, number, number] }[];
  dispose(): void;
}

type SliceLight = 'neutral' | 'warm';
type Materials = ReturnType<typeof createC2Materials>;

/** Materials that must not cast or receive shadows (glazing and emitters). */
const NO_SHADOW: ReadonlySet<MaterialKey> = new Set(['glass', 'interior', 'windowGlow', 'bulb']);

type ReviewPose = {
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
  readonly near: number;
  readonly far: number;
};

interface Preset {
  id: string;
  specs: readonly BuildingSpec[];
  pose: ReviewPose;
  /** Frontage line of the main subject, used for the sidewalk band. */
  frontZ: number;
  /** Initial/grown stages share one offset so the site/entrance do not move. */
  pair?: string;
  /** Center only the first N specs (street: café + row, not the fabric behind). */
  centreCount?: number;
}

interface TintRecord {
  id: string;
  cloth: [number, number, number];
  paintedWood: [number, number, number];
}

/**
 * Review-only poses along the same C2 view direction (`(0.633, 0.101, 0.770)`),
 * each pair sharing one pose so initial and grown shots match:
 * - DETAIL frames the café pair closely;
 * - TALL pulls back for the five-storey apartment;
 * - WIDE fits the 35.2 m neighbour row.
 */
const DETAIL_CAMERA: ReviewPose = {
  eye: [12.17, 5.55, 14.8],
  target: [0, 3.6, 0],
  fov: 42,
  near: 0.1,
  far: 200,
};

const TALL_CAMERA: ReviewPose = {
  eye: [18.05, 9.89, 21.95],
  target: [0, 7.0, 0],
  fov: 42,
  near: 0.1,
  far: 200,
};

// Same C2 direction; distance chosen so the centred oblique row/street land
// inside the 80–85% balanced-margin window rather than clipping.
const WIDE_CAMERA: ReviewPose = {
  eye: [13.24, 8.01, 16.11],
  target: [0, 5.9, 0],
  fov: 42,
  near: 0.1,
  far: 200,
};

const STREET_CAMERA: ReviewPose = {
  eye: [16.4, 8.12, 19.94],
  target: [0, 5.5, 0],
  fov: 42,
  near: 0.1,
  far: 200,
};

interface SignRecord {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  frontZ: number;
}

/**
 * Translate an authored identity spec to a preset pose without stranding its
 * entrance anchor. The authored `z` is the façade line for these specs.
 */
function poseIdentity(spec: BuildingSpec, id: string, x: number, z: number): BuildingSpec {
  const dx = x - spec.x;
  const dz = z - spec.z;
  return {
    ...spec,
    id,
    x,
    z,
    ...(spec.entrance ? { entrance: { x: spec.entrance.x + dx, z: spec.entrance.z + dz } } : {}),
  };
}

/**
 * `buildBuilding` bakes the local front face (z = 0) at `spec.z` for a
 * north/south facing, and at `spec.x` for east/west: the kit treats that
 * coordinate as the front plane, while the integration contract and
 * `placeNeighbourRow` resolve it as a footprint centre. Convert placed
 * contract-centre specs into the kit's front-anchored convention so the row's
 * façade lands on the origin the preset asks for. Direct identity specs are
 * already authored in the kit convention and pass through unchanged.
 */
function toKitAnchor(spec: BuildingSpec): BuildingSpec {
  switch (spec.facing) {
    case 0:
      return { ...spec, z: spec.z - spec.depth / 2 };
    case 1:
      return { ...spec, x: spec.x + spec.depth / 2 };
    case 3:
      return { ...spec, x: spec.x - spec.depth / 2 };
    case 2:
    default:
      return { ...spec, z: spec.z + spec.depth / 2 };
  }
}

/**
 * The generic frontage sign-board band: 72% of the width, 36%..68% of the
 * eave. The lower bound is stretched below the nominal 46% because the kit
 * places the generic board with its centre at ~46% of the eave; the crop still
 * includes only the frontage band and no café canvas.
 */
function boardBandCorners(spec: BuildingSpec): Vec3[] {
  const y0 = spec.height * 0.36;
  const y1 = spec.height * 0.68;
  const half = spec.width * 0.36;
  switch (spec.facing) {
    case 1:
      return [
        new Vec3(spec.x, y0, spec.z - half),
        new Vec3(spec.x, y0, spec.z + half),
        new Vec3(spec.x, y1, spec.z + half),
        new Vec3(spec.x, y1, spec.z - half),
      ];
    case 3:
      return [
        new Vec3(spec.x, y0, spec.z + half),
        new Vec3(spec.x, y0, spec.z - half),
        new Vec3(spec.x, y1, spec.z - half),
        new Vec3(spec.x, y1, spec.z + half),
      ];
    case 0:
    case 2:
    default:
      return [
        new Vec3(spec.x - half, y0, spec.z),
        new Vec3(spec.x + half, y0, spec.z),
        new Vec3(spec.x + half, y1, spec.z),
        new Vec3(spec.x - half, y1, spec.z),
      ];
  }
}

function clearColor(light: SliceLight): Color {
  return light === 'warm' ? new Color(0.47, 0.42, 0.55) : new Color(0.6, 0.68, 0.76);
}

function boundsOf(mesh: BuiltMesh): SignRecord {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let frontZ = -Infinity;
  const positions = mesh.positions;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    frontZ = Math.max(frontZ, z);
  }
  return { minX, maxX, minY, maxY, frontZ };
}

/** Resolve the review presets once from the identity specs. */
function buildPresets(): Preset[] {
  const front = 0;
  const rowOriginX = -NEIGHBOUR_ROW_WIDTH / 2;

  // The identity specs use the kit's front-anchored convention: z is the façade line.
  const cafe = poseIdentity(CAFE_SPEC, 'cafe-initial', 0, front);
  const cafeGrown: BuildingSpec = { ...GROWTH.extendFrontage(cafe, 3), id: 'cafe-grown' };
  const apartment = poseIdentity(APARTMENT_SPEC, 'apartment-initial', 0, front);
  const apartmentGrown: BuildingSpec = { ...GROWTH.addStoreys(apartment, 2), id: 'apartment-grown' };

  const neighbourRow = placeNeighbourRow(NEIGHBOUR_VARIANTS, {
    x: rowOriginX,
    z: front,
    facing: 2,
  }).map(toKitAnchor);

  // Street: the branded café stands proud at the west end (no overlap), the
  // row runs east 0.8 m behind it, and the two fabric layers sit behind with
  // their western ends exposed beside the café.
  // Street: the branded café stands on the view axis at the west end, the row
  // runs east 0.8 m behind it, and the fabric layers start west of the café so
  // both depths stay visible past its flanks.
  const streetCafe = poseIdentity(cafe, 'street-cafe', 0, front);
  const streetNeighbours = placeNeighbourRow(NEIGHBOUR_VARIANTS, {
    x: cafe.width / 2,
    z: front - 0.8,
    facing: 2,
  }).map(toKitAnchor);
  const streetBackground = placeBackgroundRow(BACKGROUND_SPECS, {
    x: -8,
    z: front - 0.8,
    facing: 2,
  }).map(toKitAnchor);

  // One neighbour alone, so the text-free generic board fills the frame and the
  // absence of café branding is judged on a crop, not inferred.
  const inn = NEIGHBOUR_VARIANTS.find((spec) => spec.id === 'neighbour-inn');
  if (!inn) throw new Error('neighbour-inn variant is missing');
  const neighbourBoard: BuildingSpec = {
    ...inn,
    id: 'neighbour-board',
    x: 0,
    z: front,
    features: [...inn.features, 'sign'],
  };

  return [
    { id: 'cafe-initial', specs: [cafe], pose: DETAIL_CAMERA, frontZ: front, pair: 'cafe' },
    { id: 'cafe-grown', specs: [cafeGrown], pose: DETAIL_CAMERA, frontZ: front, pair: 'cafe' },
    { id: 'apartment-initial', specs: [apartment], pose: TALL_CAMERA, frontZ: front, pair: 'apartment' },
    { id: 'apartment-grown', specs: [apartmentGrown], pose: TALL_CAMERA, frontZ: front, pair: 'apartment' },
    { id: 'neighbours', specs: neighbourRow, pose: WIDE_CAMERA, frontZ: front },
    {
      id: 'street',
      specs: [streetCafe, ...streetNeighbours, ...streetBackground],
      pose: STREET_CAMERA,
      frontZ: front,
      centreCount: 1,
    },
    { id: 'neighbour-board', specs: [neighbourBoard], pose: GAMEPLAY, frontZ: front },
  ];
}

export async function createArchPreview(container: HTMLElement, light: SliceLight): Promise<ArchPreviewHandle> {
  const canvas = document.createElement('canvas');
  canvas.id = 'arch-preview';
  container.appendChild(canvas);

  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });

  // The host page sits under the preview: pin the canvas above everything.
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.zIndex = '9999';

  const sharedSky = stage.app.root.findByName('sky');
  if (sharedSky) sharedSky.enabled = false;
  const skyLayer = stage.app.scene.layers.getLayerByName('Skybox');
  if (skyLayer) skyLayer.enabled = false;
  stage.setShadowCasterBounds(new BoundingBox(new Vec3(-40, 0, -32), new Vec3(56, 18, 12)));

  let currentPose: ReviewPose = GAMEPLAY;

  function applyPose(pose: ReviewPose): void {
    const eye = new Vec3(pose.eye[0], pose.eye[1], pose.eye[2]);
    const target = new Vec3(pose.target[0], pose.target[1], pose.target[2]);
    stage.camera.setPosition(eye);
    stage.camera.lookAt(target);
    const camera = stage.camera.camera;
    if (camera) {
      camera.fov = pose.fov;
      camera.nearClip = pose.near;
      camera.farClip = pose.far;
      camera.clearColor = clearColor(light);
    }
    stage.setFocus(target, eye.distance(target));
    stage.markViewChanged();
    currentPose = pose;
  }

  applyPose(GAMEPLAY);

  const base = createC2Materials(stage, light);
  const presets = buildPresets();

  let presetRoot: Entity | null = null;
  let presetMeshes: Mesh[] = [];
  let ownedMaterials: StandardMaterial[] = [];
  let cafeSigns: SignRecord[] = [];
  let presetSigns: { id: string; signMeshes: number }[] = [];
  let presetTints: TintRecord[] = [];
  let presetIsCafe = false;
  let boardCorners: Vec3[] | null = null;
  let signCount = 0;
  let signMaterialOk = true;
  let disposed = false;
  const pairOffsets = new Map<string, number>();

  function makeMesh(data: BuiltMesh): Mesh {
    const mesh = new Mesh(stage.device);
    mesh.setPositions(data.positions);
    if (data.normals) {
      mesh.setNormals(data.normals);
    } else {
      mesh.setNormals(calculateNormals(data.positions, data.indices));
    }
    const vertexCount = data.positions.length / 3;
    const uvs = data.uvs ?? new Array<number>(vertexCount * 2).fill(0);
    mesh.setUvs(0, uvs, 2);
    mesh.setIndices(data.indices);
    mesh.update();
    return mesh;
  }

  function addMeshes(
    root: Entity,
    name: string,
    data: readonly BuiltMesh[],
    materials: Materials,
    owned: Mesh[],
  ): void {
    const instances: MeshInstance[] = [];
    const meshes: Mesh[] = [];
    for (const part of data) {
      const geometry = makeMesh(part);
      const instance = new MeshInstance(geometry, materials[part.material]);
      instances.push(instance);
      meshes.push(geometry);
    }
    const entity = new Entity(name);
    entity.addComponent('render', { meshInstances: instances });
    // The component copies its cast/receive defaults onto every instance, so
    // apply the glazing/emitter exception after the component is attached.
    data.forEach((part, index) => {
      const instance = instances[index];
      if (!instance) return;
      const shadows = !NO_SHADOW.has(part.material);
      instance.castShadows = shadows;
      instance.receiveShadows = shadows;
    });
    root.addChild(entity);
    owned.push(...meshes);
  }

  function addBuilding(root: Entity, spec: BuildingSpec): void {
    const built = buildBuilding(spec);
    const materials = cloneMaterials(base, tintsFor(spec));
    // The sign keeps the one untouched base material (and its maps).
    const signClone = materials.sign;
    materials.sign = base.sign;
    signClone.destroy();
    const owned = Object.values(materials).filter((material) => material !== base.sign);
    ownedMaterials.push(...owned);

    const parts = built.meshes ?? [];
    addMeshes(root, built.id, parts, materials, presetMeshes);

    const signMeshes = parts.filter((part) => part.material === 'sign').length;
    presetSigns.push({ id: built.id, signMeshes });
    const cloth = materials.cloth.diffuse;
    const paintedWood = materials.paintedWood.diffuse;
    presetTints.push({
      id: built.id,
      cloth: [cloth.r, cloth.g, cloth.b],
      paintedWood: [paintedWood.r, paintedWood.g, paintedWood.b],
    });
    if (spec.style !== 'cafe' && boardCorners === null) boardCorners = boardBandCorners(spec);

    for (const part of parts) {
      if (part.material !== 'sign') continue;
      signCount++;
      if (materials.sign !== base.sign) signMaterialOk = false;
      if (spec.style === 'cafe') cafeSigns.push(boundsOf(part));
    }
  }

  function buildGround(preset: Preset): Entity {
    const builder = new MeshBuilder();
    // Review ground, top exactly at y = 0, with a 2.6 m sidewalk and a 0.12 m
    // curb at the preset's frontage. A 400 x 400 m plate puts the far edge well
    // past the built frontage, so no plate edge sits inside the review frame.
    // The paving is cloned only for the review so the foreground does not blow
    // out to white.
    builder.box('paving', [0, -0.1, 0], [400, 0.2, 400]);
    builder.box('stone', [0, -0.05, preset.frontZ + 1.3], [400, 0.14, 2.6]);
    builder.box('stone', [0, 0.06, preset.frontZ + 2.66], [400, 0.12, 0.12]);
    const reviewPaving = new StandardMaterial();
    reviewPaving.copy(base.paving);
    reviewPaving.diffuse = new Color(0.62, 0.6, 0.57);
    reviewPaving.update();
    ownedMaterials.push(reviewPaving);
    const data = bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
    const root = new Entity('arch-ground');
    addMeshes(root, 'arch-ground', data, { ...base, paving: reviewPaving }, presetMeshes);
    return root;
  }

  function releasePreset(): void {
    if (presetRoot) {
      presetRoot.destroy();
      presetRoot = null;
    }
    for (const mesh of presetMeshes) mesh.destroy();
    presetMeshes = [];
    for (const material of ownedMaterials) material.destroy();
    ownedMaterials = [];
    cafeSigns = [];
    presetSigns = [];
    presetTints = [];
    presetIsCafe = false;
    boardCorners = null;
    signCount = 0;
    signMaterialOk = true;
  }

  function screenRectFor(corners: readonly Vec3[]): { x: number; y: number; width: number; height: number } | null {
    const cameraComponent = stage.camera.camera;
    if (!cameraComponent || corners.length === 0) return null;
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const screen = new Vec3();
    for (const corner of corners) {
      cameraComponent.worldToScreen(corner, screen, width, height);
      minX = Math.min(minX, screen.x);
      minY = Math.min(minY, screen.y);
      maxX = Math.max(maxX, screen.x);
      maxY = Math.max(maxY, screen.y);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /**
   * Project the front/back bottom corners of every building and return the
   * remaining left/right frame margins for a candidate world-x offset.
   */
  function screenMargins(specs: readonly BuildingSpec[], offset: number): { left: number; right: number } {
    const cameraComponent = stage.camera.camera;
    if (!cameraComponent) return { left: 0, right: 0 };
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    const screen = new Vec3();
    let left = Infinity;
    let right = -Infinity;
    for (const spec of specs) {
      for (const z of [spec.z, spec.z - spec.depth]) {
        for (const x of [spec.x - spec.width / 2 + offset, spec.x + spec.width / 2 + offset]) {
          cameraComponent.worldToScreen(new Vec3(x, 0, z), screen, width, height);
          left = Math.min(left, screen.x);
          right = Math.max(right, screen.x);
        }
      }
    }
    return { left, right: width - right };
  }

  /** Equalise the projected side margins by translating the buildings in x. */
  function centreOffset(specs: readonly BuildingSpec[]): number {
    const cameraComponent = stage.camera.camera;
    if (!cameraComponent) return 0;
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    const screen = new Vec3();
    const at = (x: number): number => {
      cameraComponent.worldToScreen(new Vec3(x, 0, 0), screen, width, height);
      return screen.x;
    };
    const scale = Math.max(1, Math.abs(at(1) - at(0)));
    let offset = 0;
    for (let i = 0; i < 6; i++) {
      const margins = screenMargins(specs, offset);
      if (margins.left >= 40 && margins.right >= 40 && Math.abs(margins.left - margins.right) <= 12) break;
      offset -= (margins.left - margins.right) / 2 / scale;
    }
    return offset;
  }

  function shiftSpec(spec: BuildingSpec, dx: number): BuildingSpec {
    if (dx === 0) return spec;
    return {
      ...spec,
      x: spec.x + dx,
      ...(spec.entrance ? { entrance: { x: spec.entrance.x + dx, z: spec.entrance.z } } : {}),
    };
  }

  function cafeSignRect(): { x: number; y: number; width: number; height: number } | null {
    if (cafeSigns.length === 0) return null;
    const corners: Vec3[] = [];
    for (const sign of cafeSigns) {
      corners.push(
        new Vec3(sign.minX, sign.minY, sign.frontZ),
        new Vec3(sign.maxX, sign.minY, sign.frontZ),
        new Vec3(sign.maxX, sign.maxY, sign.frontZ),
        new Vec3(sign.minX, sign.maxY, sign.frontZ),
      );
    }
    return screenRectFor(corners);
  }

  function waitFrames(count: number): Promise<void> {
    return new Promise((resolve) => {
      let remaining = count;
      const onFrame = (): void => {
        remaining--;
        if (remaining <= 0) resolve();
        else stage.app.once('frameend', onFrame);
      };
      stage.app.once('frameend', onFrame);
    });
  }

  const ready = new Promise<void>((resolve) => {
    stage.app.once('frameend', () => resolve());
  });

  const handle: ArchPreviewHandle = {
    ready,
    deviceType: stage.deviceType,
    get camera() {
      return {
        eye: currentPose.eye,
        target: currentPose.target,
        fov: currentPose.fov,
        near: currentPose.near,
        far: currentPose.far,
      };
    },
    variants: () => presets.map((preset) => preset.id),
    async show(id: string): Promise<void> {
      const preset = presets.find((candidate) => candidate.id === id);
      if (!preset) throw new Error(`unknown architecture preset "${id}"`);
      releasePreset();
      presetIsCafe = preset.id === 'cafe-initial' || preset.id === 'cafe-grown' || preset.id === 'street';
      applyPose(preset.pose);
      const root = new Entity(`arch-${id}`);
      stage.app.root.addChild(root);
      presetRoot = root;
      root.addChild(buildGround(preset));
      const key = preset.pair ?? preset.id;
      let dx = pairOffsets.get(key);
      if (dx === undefined) {
        const basePair = preset.pair
          ? presets.find((candidate) => candidate.pair === preset.pair && candidate.id.endsWith('-initial'))
          : undefined;
        const groupSpecs = basePair
          ? basePair.specs
          : preset.centreCount
            ? preset.specs.slice(0, preset.centreCount)
            : preset.specs;
        dx = centreOffset(groupSpecs);
        pairOffsets.set(key, dx);
      }
      for (const spec of preset.specs) addBuilding(root, shiftSpec(spec, dx));
      const finalMargins = screenMargins(preset.specs, dx);
      const anchorSpec = preset.specs[0];
      const cameraComponent = stage.camera.camera;
      if (anchorSpec && cameraComponent) {
        const anchor = anchorSpec.entrance
          ? { x: anchorSpec.entrance.x + dx, z: anchorSpec.entrance.z }
          : { x: anchorSpec.x + dx, z: anchorSpec.z };
        const screen = new Vec3();
        cameraComponent.worldToScreen(
          new Vec3(anchor.x, 0, anchor.z),
          screen,
          canvas.clientWidth || canvas.width,
          canvas.clientHeight || canvas.height,
        );
        console.debug(`arch-pair ${id}`, JSON.stringify({ dx, anchorX: screen.x }));
      }
      console.debug(`arch-margins ${id}`, JSON.stringify(finalMargins));
      stage.markSceneChanged('arch-preview');
      await waitFrames(2);
    },
    signScreenRect(): { x: number; y: number; width: number; height: number } | null {
      return cafeSignRect();
    },
    brandAudit(): { total: number; branded: { id: string; signMeshes: number }[]; ok: boolean } {
      const grouped = new Map<string, number>();
      for (const entry of presetSigns) {
        grouped.set(entry.id, (grouped.get(entry.id) ?? 0) + entry.signMeshes);
      }
      const branded = [...grouped.entries()]
        .filter(([, signMeshes]) => signMeshes > 0)
        .map(([id, signMeshes]) => ({ id, signMeshes }));
      const first = branded[0];
      const ok = presetIsCafe ? branded.length === 1 && first?.signMeshes === 1 : branded.length === 0;
      return { total: grouped.size, branded, ok };
    },
    boardScreenRect(): { x: number; y: number; width: number; height: number } | null {
      return boardCorners === null ? null : screenRectFor(boardCorners);
    },
    tintAudit(): { id: string; cloth: [number, number, number]; paintedWood: [number, number, number] }[] {
      return presetTints.map((entry) => ({
        id: entry.id,
        cloth: [...entry.cloth] as [number, number, number],
        paintedWood: [...entry.paintedWood] as [number, number, number],
      }));
    },
    signInfo(): {
      materialIsBaseSign: boolean;
      hasDiffuseMap: boolean;
      meshCount: number;
      onScreen: boolean;
    } {
      const rect = cafeSignRect();
      const width = canvas.clientWidth || canvas.width;
      const height = canvas.clientHeight || canvas.height;
      const onScreen =
        rect !== null &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.x >= 0 &&
        rect.y >= 0 &&
        rect.x + rect.width <= width &&
        rect.y + rect.height <= height;
      return {
        materialIsBaseSign: signCount > 0 && signMaterialOk,
        hasDiffuseMap: base.sign.diffuseMap !== null,
        meshCount: signCount,
        onScreen,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      releasePreset();
      stage.app.destroy();
      canvas.remove();
    },
  };

  (window as unknown as { nocityArch?: ArchPreviewHandle }).nocityArch = handle;
  return handle;
}
