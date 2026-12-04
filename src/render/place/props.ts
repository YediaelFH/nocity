/**
 * Street furniture and public-space life for the `?place` scene (visual reset
 * workstream C2). Every prop is a pure box builder in world space at human
 * scale, merged into one mesh per material so a whole café terrace, market
 * lane, promenade, or courtyard costs a handful of draw calls.
 *
 * `buildPlaceLife` is the thin integration entry point: it routes tree,
 * blossom-tree, and shrub prop seeds through the shared vegetation builder,
 * dedupes overlaps, applies canal/feature/keep-out rules, registers the lamp
 * pool entries, and merges everything into one root entity.
 */
import { Color, Entity, StandardMaterial, Vec2 } from 'playcanvas';
import type { Material } from 'playcanvas';
import { box } from '../../core/kit';
import type { Box, MaterialId } from '../../core/kit';
import { boxesToEntity } from '../boxMesh';
import type { MaterialLookup } from '../boxMesh';
import type { Stage } from '../stage';
import type { PlaceComposition, PlacePropKind, PlacePropSeed } from './contract';
import { PLATE_Y, buildVegetation, clampScale, insideCanalWater, insideCircle, quantizeYaw } from './vegetation';
import type { CanalLike, KeepOut, PlaceFeatureLike, VegetationSeed } from './vegetation';

export type { PlacePropKind, PlacePropSeed } from './contract';

/** Every prop kind, in a fixed order (tests and diagnostics). */
export const PROP_KINDS: readonly PlacePropKind[] = [
  'tree',
  'blossom-tree',
  'shrub',
  'planter',
  'lamp-post',
  'lamp-string',
  'bench',
  'cafe-table',
  'cafe-chair',
  'umbrella',
  'stall',
  'signboard',
  'bollard',
  'bicycle',
  'flower-cart',
  'laundry-line',
  'cat',
];

/** Backwards-compatible alias: this module consumes a full contract composition. */
export type PlaceLifeComposition = PlaceComposition;

export interface PlaceLifeOptions {
  /** Site keep-outs such as reserved footprints or the four comparison masses. */
  exclude?: readonly KeepOut[];
}

export interface PlaceLifeResult {
  entities: Entity[];
  drawCalls: number;
  boxes: number;
}

interface LocalBox {
  cx: number;
  y0: number;
  cz: number;
  w: number;
  h: number;
  d: number;
  material: MaterialId;
}

function lb(cx: number, y0: number, cz: number, w: number, h: number, d: number, material: MaterialId): LocalBox {
  return { cx, y0, cz, w, h, d, material };
}

/** Rotate a local (x, z) offset by a yaw in degrees about +y. */
export function rotateYaw(x: number, z: number, yawDegrees: number): { x: number; z: number } {
  const rad = (yawDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos + z * sin, z: -x * sin + z * cos };
}

/**
 * Place one local box in the world. Boxes are axis-aligned, so a rotated box
 * uses its rotated footprint extents; rotations stay quantized to 15 degrees.
 */
function placeLocal(local: LocalBox, seedX: number, seedZ: number, yawDegrees: number): Box {
  const offset = rotateYaw(local.cx, local.cz, yawDegrees);
  const rad = (yawDegrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    x: seedX + offset.x,
    y: PLATE_Y + local.y0 + local.h / 2,
    z: seedZ + offset.z,
    w: local.w * cos + local.d * sin,
    h: local.h,
    d: local.w * sin + local.d * cos,
    material: local.material,
  };
}

function treeFallback(scale: number): LocalBox[] {
  const height = 4.2 * scale;
  const trunkH = height * 0.34;
  const crown = height * 0.32;
  return [
    lb(0, 0, 0, 0.2 * scale, trunkH, 0.2 * scale, 'wood'),
    lb(0, trunkH, 0, crown, crown * 0.7, crown, 'plant'),
    lb(-crown * 0.18, trunkH + crown * 0.42, crown * 0.05, crown * 0.7, crown * 0.6, crown * 0.7, 'plant'),
    lb(crown * 0.16, trunkH + crown * 0.8, -crown * 0.05, crown * 0.62, crown * 0.55, crown * 0.62, 'plant'),
  ];
}

/**
 * All box geometry of one prop in world space, base on the plate. Tree,
 * blossom-tree, and shrub are a box fallback only: `buildPlaceLife` routes
 * those kinds through the faceted vegetation builder instead.
 */
export function propBoxes(
  kind: PlacePropKind,
  seed: PlacePropSeed,
  scale: number = seed.scale,
  yaw: number = seed.yaw,
  to: { x: number; z: number } | undefined = seed.to,
): Box[] {
  const s = clampScale(scale);
  if (kind === 'lamp-string') return spanBoxes(seed, to, s, 'lamp');
  if (kind === 'laundry-line') return spanBoxes(seed, to, s, 'laundry');
  const y = quantizeYaw(yaw);
  const locals = localBoxes(kind, s);
  return locals.map((local) => placeLocal(local, seed.x, seed.z, y));
}

function localBoxes(kind: PlacePropKind, s: number): LocalBox[] {
  switch (kind) {
    case 'tree':
    case 'blossom-tree':
      return treeFallback(s);
    case 'shrub':
      return [
        lb(0, 0, 0, 0.5 * s, 0.7 * s, 0.5 * s, 'plant'),
        lb(-0.22 * s, 0.2 * s, 0.08 * s, 0.4 * s, 0.55 * s, 0.4 * s, 'plant'),
        lb(0.2 * s, 0.26 * s, -0.06 * s, 0.36 * s, 0.5 * s, 0.36 * s, 'plant'),
      ];
    case 'planter':
      return [
        lb(0, 0, 0, 1.0 * s, 0.5 * s, 0.7 * s, 'stone'),
        lb(0, 0.5 * s, 0, 0.9 * s, 0.05 * s, 0.6 * s, 'soil'),
        lb(0, 0.55 * s, 0, 0.72 * s, 0.52 * s, 0.46 * s, 'plant'),
        lb(-0.22 * s, 0.7 * s, 0.06 * s, 0.3 * s, 0.36 * s, 0.3 * s, 'plant'),
        lb(0.2 * s, 0.74 * s, -0.06 * s, 0.28 * s, 0.32 * s, 0.28 * s, 'plant'),
      ];
    case 'lamp-post':
      return [
        lb(0, 0, 0, 0.26 * s, 0.32 * s, 0.26 * s, 'stone'),
        lb(0, 0.32 * s, 0, 0.07 * s, 2.55 * s, 0.07 * s, 'metal'),
        lb(0, 2.87 * s, 0, 0.24 * s, 0.32 * s, 0.24 * s, 'lamp'),
        lb(0, 3.19 * s, 0, 0.3 * s, 0.06 * s, 0.3 * s, 'metal'),
      ];
    case 'bench':
      return [
        lb(0, 0.42 * s, 0, 1.6 * s, 0.06 * s, 0.5 * s, 'wood'),
        lb(0, 0.48 * s, -0.22 * s, 1.6 * s, 0.4 * s, 0.06 * s, 'wood'),
        lb(-0.66 * s, 0, -0.16 * s, 0.06 * s, 0.42 * s, 0.06 * s, 'metal'),
        lb(0.66 * s, 0, -0.16 * s, 0.06 * s, 0.42 * s, 0.06 * s, 'metal'),
        lb(-0.66 * s, 0, 0.16 * s, 0.06 * s, 0.42 * s, 0.06 * s, 'metal'),
        lb(0.66 * s, 0, 0.16 * s, 0.06 * s, 0.42 * s, 0.06 * s, 'metal'),
      ];
    case 'cafe-table':
      return [
        lb(0, 0.7 * s, 0, 0.74 * s, 0.05 * s, 0.74 * s, 'wood'),
        lb(0, 0, 0, 0.08 * s, 0.7 * s, 0.08 * s, 'metal'),
        lb(0, 0, 0, 0.46 * s, 0.04 * s, 0.46 * s, 'metal'),
      ];
    case 'cafe-chair':
      return [
        lb(0, 0.42 * s, 0, 0.42 * s, 0.05 * s, 0.42 * s, 'wood'),
        lb(0, 0.47 * s, -0.19 * s, 0.42 * s, 0.42 * s, 0.05 * s, 'wood'),
        lb(-0.17 * s, 0, -0.17 * s, 0.04 * s, 0.42 * s, 0.04 * s, 'metal'),
        lb(0.17 * s, 0, -0.17 * s, 0.04 * s, 0.42 * s, 0.04 * s, 'metal'),
        lb(-0.17 * s, 0, 0.17 * s, 0.04 * s, 0.42 * s, 0.04 * s, 'metal'),
        lb(0.17 * s, 0, 0.17 * s, 0.04 * s, 0.42 * s, 0.04 * s, 'metal'),
      ];
    case 'umbrella':
      return [
        lb(0, 0, 0, 0.06 * s, 2.35 * s, 0.06 * s, 'metal'),
        lb(0, 2.3 * s, 0, 2.4 * s, 0.05 * s, 2.4 * s, 'fabric'),
        lb(0, 2.35 * s, 0, 1.7 * s, 0.05 * s, 1.7 * s, 'fabric'),
        lb(0, 2.4 * s, 0, 1.0 * s, 0.05 * s, 1.0 * s, 'fabric'),
      ];
    case 'stall':
      return [
        lb(0, 0, 0, 1.9 * s, 0.85 * s, 0.75 * s, 'wood'),
        lb(0, 0.85 * s, 0, 2.0 * s, 0.06 * s, 0.85 * s, 'wood'),
        lb(-0.9 * s, 0, -0.38 * s, 0.06 * s, 2.3 * s, 0.06 * s, 'metal'),
        lb(0.9 * s, 0, -0.38 * s, 0.06 * s, 2.3 * s, 0.06 * s, 'metal'),
        lb(-0.9 * s, 0, 0.38 * s, 0.06 * s, 2.3 * s, 0.06 * s, 'metal'),
        lb(0.9 * s, 0, 0.38 * s, 0.06 * s, 2.3 * s, 0.06 * s, 'metal'),
        lb(-0.72 * s, 2.26 * s, 0, 0.72 * s, 0.06 * s, 1.1 * s, 'fabric'),
        lb(0, 2.26 * s, 0, 0.72 * s, 0.06 * s, 1.1 * s, 'trim'),
        lb(0.72 * s, 2.26 * s, 0, 0.72 * s, 0.06 * s, 1.1 * s, 'fabric'),
      ];
    case 'signboard':
      return [
        lb(0, 0.32 * s, 0, 0.72 * s, 0.86 * s, 0.06 * s, 'trim'),
        lb(-0.4 * s, 0, 0, 0.06 * s, 0.32 * s, 0.06 * s, 'wood'),
        lb(0.4 * s, 0, 0, 0.06 * s, 0.32 * s, 0.06 * s, 'wood'),
        lb(0, 1.18 * s, 0, 0.8 * s, 0.07 * s, 0.07 * s, 'wood'),
      ];
    case 'bollard':
      return [
        lb(0, 0, 0, 0.24 * s, 0.08 * s, 0.24 * s, 'stone'),
        lb(0, 0.08 * s, 0, 0.14 * s, 0.62 * s, 0.14 * s, 'metal'),
        lb(0, 0.7 * s, 0, 0.18 * s, 0.08 * s, 0.18 * s, 'stone'),
      ];
    case 'bicycle':
      return [
        lb(0, 0.32 * s, 0.55 * s, 0.05 * s, 0.62 * s, 0.62 * s, 'metal'),
        lb(0, 0.32 * s, -0.55 * s, 0.05 * s, 0.62 * s, 0.62 * s, 'metal'),
        lb(0, 0.48 * s, 0, 0.06 * s, 0.06 * s, 0.95 * s, 'metal'),
        lb(0, 0.6 * s, 0.08 * s, 0.06 * s, 0.42 * s, 0.06 * s, 'metal'),
        lb(0, 0.98 * s, 0.46 * s, 0.5 * s, 0.05 * s, 0.05 * s, 'metal'),
        lb(0, 0.82 * s, -0.32 * s, 0.24 * s, 0.06 * s, 0.18 * s, 'wood'),
      ];
    case 'flower-cart':
      return [
        lb(0, 0.32 * s, 0, 1.3 * s, 0.28 * s, 0.7 * s, 'wood'),
        lb(-0.6 * s, 0, 0, 0.1 * s, 0.55 * s, 0.55 * s, 'metal'),
        lb(0.6 * s, 0, 0, 0.1 * s, 0.55 * s, 0.55 * s, 'metal'),
        lb(0, 0.55 * s, 0, 1.34 * s, 0.06 * s, 0.74 * s, 'wood'),
        lb(-0.45 * s, 0.6 * s, 0, 0.34 * s, 0.24 * s, 0.44 * s, 'plant'),
        lb(-0.12 * s, 0.62 * s, 0.05 * s, 0.34 * s, 0.22 * s, 0.4 * s, 'fabric'),
        lb(0.22 * s, 0.6 * s, -0.04 * s, 0.34 * s, 0.26 * s, 0.42 * s, 'plant'),
        lb(0.5 * s, 0.62 * s, 0.02 * s, 0.3 * s, 0.22 * s, 0.38 * s, 'fabric'),
      ];
    case 'cat':
      return [
        lb(0, 0.12 * s, 0, 0.16 * s, 0.12 * s, 0.34 * s, 'trim'),
        lb(0, 0.2 * s, 0.2 * s, 0.13 * s, 0.1 * s, 0.12 * s, 'trim'),
        lb(-0.04 * s, 0.29 * s, 0.22 * s, 0.04 * s, 0.05 * s, 0.04 * s, 'trim'),
        lb(0.04 * s, 0.29 * s, 0.22 * s, 0.04 * s, 0.05 * s, 0.04 * s, 'trim'),
        lb(0.1 * s, 0.13 * s, -0.22 * s, 0.04 * s, 0.06 * s, 0.26 * s, 'trim'),
        lb(0.1 * s, 0.19 * s, -0.34 * s, 0.04 * s, 0.08 * s, 0.04 * s, 'trim'),
      ];
    case 'lamp-string':
    case 'laundry-line':
      // Handled by `spanBoxes` before local boxes; kept typed for exhaustiveness.
      return [];
    default:
      // Unknown kinds from a future composition are ignored, never thrown.
      return [];
  }
}

function spanBoxes(
  seed: PlacePropSeed,
  to: { x: number; z: number } | undefined,
  scale: number,
  content: 'lamp' | 'laundry',
): Box[] {
  const end = to ?? { x: seed.x + (content === 'lamp' ? 4 : 5) * scale, z: seed.z };
  const lamp = content === 'lamp';
  const postH = (lamp ? 2.8 : 2.4) * scale;
  const postW = 0.09 * scale;
  const out: Box[] = [];
  const post = (x: number, z: number): void => {
    out.push(box(x, PLATE_Y + postH / 2, z, postW, postH, postW, 'metal'));
  };
  post(seed.x, seed.z);
  post(end.x, end.z);
  const wireY = PLATE_Y + postH * 0.9;
  const segments = 7;
  const sample = (i: number): { x: number; z: number } => ({
    x: seed.x + ((end.x - seed.x) * i) / segments,
    z: seed.z + ((end.z - seed.z) * i) / segments,
  });
  for (let i = 0; i < segments; i++) {
    const a = sample(i);
    const b = sample(i + 1);
    const w = Math.max(0.04 * scale, Math.abs(b.x - a.x) + 0.02 * scale);
    const d = Math.max(0.04 * scale, Math.abs(b.z - a.z) + 0.02 * scale);
    out.push(box((a.x + b.x) / 2, wireY, (a.z + b.z) / 2, w, 0.035 * scale, d, 'metal'));
  }
  if (lamp) {
    for (let i = 1; i <= 4; i++) {
      const p = sample((i * segments) / 5);
      const size = 0.09 * scale;
      out.push(box(p.x, wireY - 0.13 * scale, p.z, size, size, size, 'lamp'));
    }
  } else {
    for (let i = 1; i <= 3; i++) {
      const p = sample((i * segments) / 4);
      out.push(box(p.x, wireY - 0.32 * scale, p.z, 0.5 * scale, 0.6 * scale, 0.03 * scale, 'fabric'));
    }
  }
  return out;
}

const BRIDGE_PROP_KINDS: ReadonlySet<PlacePropKind> = new Set<PlacePropKind>([
  'lamp-post',
  'lamp-string',
  'bollard',
  'planter',
]);

/** True when a prop seed may be built on the plate, bridge, or promenade edge. */
export function propAllowed(
  seed: PlacePropSeed,
  canal?: CanalLike,
  features?: readonly PlaceFeatureLike[],
  exclude?: readonly KeepOut[],
): boolean {
  if (features && insideCircle(seed.x, seed.z, features)) return false;
  if (exclude && insideCircle(seed.x, seed.z, exclude)) return false;
  if (insideCanalWater(seed.x, seed.z, canal)) return BRIDGE_PROP_KINDS.has(seed.kind);
  return true;
}

function createPropMaterials(stage: Stage): Record<string, StandardMaterial> {
  const tx = stage.materials.textures;
  const make = (color: [number, number, number], map: typeof tx.wood, repeat: number, gloss: number, metalness = 0) => {
    const material = new StandardMaterial();
    material.useMetalness = true;
    material.metalness = metalness;
    material.gloss = gloss;
    material.diffuse = new Color(color[0], color[1], color[2]);
    material.diffuseMap = map;
    material.diffuseMapTiling = new Vec2(1 / repeat, 1 / repeat);
    material.update();
    return material;
  };
  const lamp = new StandardMaterial();
  lamp.useMetalness = true;
  lamp.metalness = 0;
  lamp.gloss = 0.4;
  lamp.diffuse = new Color(1, 0.82, 0.52);
  lamp.emissive = new Color(1, 0.64, 0.3);
  lamp.emissiveIntensity = 4;
  lamp.update();
  return {
    wood: make([0.48, 0.31, 0.19], tx.wood, 2, 0.28),
    metal: make([0.17, 0.16, 0.15], tx.metal, 2, 0.55, 0.35),
    stone: make([0.56, 0.53, 0.49], tx.stone, 2, 0.22),
    plant: make([0.24, 0.42, 0.18], tx.leaves, 1, 0.1),
    soil: make([0.28, 0.2, 0.13], tx.soil, 2, 0.1),
    trim: make([0.13, 0.11, 0.1], tx.darkWood, 2, 0.3),
    fabric: stage.materials.fabric(2),
    lamp,
  };
}

function vegetationFamily(kind: VegetationSeed['kind'] | PlacePropKind): string {
  if (kind === 'tree' || kind === 'blossom' || kind === 'blossom-tree') return 'canopy';
  return kind;
}

/** Drop overlapping vegetation of the same family, preferring blossom. */
export function dedupeVegetation(seeds: readonly VegetationSeed[]): VegetationSeed[] {
  const kept: VegetationSeed[] = [];
  for (const seed of seeds) {
    const family = vegetationFamily(seed.kind);
    const index = kept.findIndex(
      (other) => vegetationFamily(other.kind) === family && Math.hypot(other.x - seed.x, other.z - seed.z) < 0.6,
    );
    if (index === -1) {
      kept.push(seed);
    } else if (seed.kind === 'blossom' && kept[index]!.kind === 'tree') {
      kept[index] = seed;
    }
  }
  return kept;
}

function registerLamp(stage: Stage, seed: PlacePropSeed): void {
  const scale = clampScale(seed.scale);
  if (seed.kind === 'lamp-post') {
    stage.lamps.add({
      position: { x: seed.x, y: PLATE_Y + 3.0 * scale, z: seed.z },
      kind: 'street',
      color: [1, 0.82, 0.55],
      intensity: 8,
      range: 10,
      // Pitch 0 points the cone straight down onto the pavement (180 would aim up).
      spot: { innerAngle: 40, outerAngle: 85, pitch: 0 },
      glowSize: 3.0,
      groundY: PLATE_Y,
    });
  } else if (seed.kind === 'lamp-string') {
    const end = seed.to ?? { x: seed.x + 4 * scale, z: seed.z };
    const glowPoints = [0.2, 0.4, 0.6, 0.8].map((t) => ({
      x: seed.x + (end.x - seed.x) * t,
      z: seed.z + (end.z - seed.z) * t,
    }));
    stage.lamps.add({
      position: {
        x: (seed.x + end.x) / 2,
        y: PLATE_Y + 2.5 * scale,
        z: (seed.z + end.z) / 2,
      },
      kind: 'string',
      color: [1, 0.8, 0.5],
      intensity: 6,
      range: 8,
      glowSize: 1.6,
      groundY: PLATE_Y,
      glowPoints,
      glowScale: 0.8,
    });
  }
}

/**
 * Build the complete public-space life layer into `parent`. The returned root
 * entity is `entities[0]`; vegetation and props are its children.
 */
export function buildPlaceLife(
  stage: Stage,
  parent: Entity,
  composition: PlaceComposition,
  options: PlaceLifeOptions = {},
): PlaceLifeResult {
  const root = new Entity('place-life');
  parent.addChild(root);
  const canal = composition.canal;
  const features = composition.ground.features;
  const exclude = options.exclude ?? [];

  const propSeeds = composition.props.filter((seed) => propAllowed(seed, canal, features, exclude));
  const propVegetation: VegetationSeed[] = [];
  for (const seed of propSeeds) {
    if (seed.kind === 'tree' || seed.kind === 'blossom-tree' || seed.kind === 'shrub') {
      propVegetation.push({
        id: `prop:${seed.id}`,
        kind: seed.kind === 'blossom-tree' ? 'blossom' : seed.kind,
        x: seed.x,
        z: seed.z,
        yaw: seed.yaw,
        scale: seed.scale,
      });
    }
  }
  const vegetationSeeds = dedupeVegetation([...propVegetation, ...composition.vegetation]);
  const vegetation = buildVegetation(stage, root, vegetationSeeds, { canal, features, exclude });

  const flatKinds = new Set(['tree', 'blossom-tree', 'shrub']);
  const boxes: Box[] = [];
  for (const seed of propSeeds) {
    if (flatKinds.has(seed.kind)) continue;
    boxes.push(...propBoxes(seed.kind, seed));
    registerLamp(stage, seed);
  }

  let drawCalls = vegetation.drawCalls;
  if (boxes.length > 0) {
    const materials = createPropMaterials(stage);
    const lookup: MaterialLookup = (id: MaterialId): Material => materials[id] ?? materials.wood!;
    const entity = boxesToEntity(stage.device, boxes, lookup, 'place-props', { seed: 0x9e3779b9 });
    root.addChild(entity);
    drawCalls += new Set(boxes.map((b) => b.material)).size;
  }
  return { entities: [root], drawCalls, boxes: boxes.length };
}
