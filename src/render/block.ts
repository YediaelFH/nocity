/**
 * The visual spike's city block: kit buildings placed by `layout.ts`, ground,
 * the central lane with lanterns, trees, and cafe tables, a small park on the
 * empty lot, and street lamps. Every Lamp (shop glow, beacon, lantern string,
 * street lamp) is registered with `stage.lamps`, which lights the nearest ones
 * with pooled Real_Lights and draws a ground glow decal for every one.
 *
 * By default it shows the spike's fixed threads at the origin. The `?bench`
 * page builds one block per district from other threads and a block offset.
 *
 * Each block is one district for static batching (`batching.ts`): building
 * meshes join the district's high or low detail group, and the ground, lane,
 * park, and street lamps join its shared group, and the close-up props its
 * close-up group (shown below `CLOSE_UP_DISTANCE`). Title signs, blob
 * shadows, the street plane, and the street paint and far sidewalks (longer
 * than a batch group may be) keep their own draw calls.
 */
import { BoundingBox, Entity, Ray, Vec3 } from 'playcanvas';
import type { StandardMaterial } from 'playcanvas';
import { generateDescriptor } from '../core';
import type { Descriptor } from '../core';
import { allBoxes, box, buildBlueprint } from '../core/kit';
import type { Box } from '../core/kit';
import { mulberry32 } from '../core/prng';
import { boxesBounds, boxesToEntity } from './boxMesh';
import { BUILDING_MESH_OPTIONS } from './cityMaterials';
import type { CityMaterials, GroundKind } from './cityMaterials';
import type { LampSpec, Vec3Like } from './lamps';
import { BLOCK_X, BLOCK_Z, LANE, PLATE, SIDEWALK, STREET, laneRect, placeLot } from './layout';
import type { Placement } from './layout';
import type { Stage } from './stage';

export interface SpikeThread {
  thread: string;
  title: string;
  /** Tile inside the block, each coordinate 0..3. */
  lot: [number, number];
  floors: number;
  reopenedFloors?: number[];
  beacon?: boolean;
  /** District label for the descriptor; the spike uses 'Spike'. */
  district?: string;
}

/** Fixed spike content: one full district block, with one empty lot as a park. */
export const SPIKE_THREADS: readonly SpikeThread[] = [
  { thread: 'work-orders', title: 'Orders up, revenue down', lot: [0, 0], floors: 5, beacon: true },
  { thread: 'work-standup', title: 'Why standups run long', lot: [1, 0], floors: 2 },
  { thread: 'learn-rust', title: 'Learn Rust ownership', lot: [2, 0], floors: 7, reopenedFloors: [4] },
  { thread: 'life-moving', title: 'Move out next year?', lot: [3, 0], floors: 1 },
  { thread: 'life-budget', title: 'Monthly budget', lot: [0, 1], floors: 3 },
  { thread: 'idea-notes-map', title: 'What if notes were maps', lot: [1, 1], floors: 9, beacon: true },
  { thread: 'q-sleep', title: 'Sleep vs late study', lot: [2, 1], floors: 4 },
  { thread: 'q-bus', title: 'Why the bus is late', lot: [3, 1], floors: 2 },
  { thread: 'idea-lunch', title: 'Cheaper lunch idea', lot: [0, 2], floors: 3 },
  // [1, 2] stays empty: the park.
  {
    thread: 'op-remote',
    title: 'Remote work is better',
    lot: [2, 2],
    floors: 12,
    reopenedFloors: [3, 8],
    beacon: true,
  },
  { thread: 'q-laptop', title: 'Do I need a new laptop?', lot: [3, 2], floors: 1 },
  { thread: 'q-rain-smell', title: 'Why rain smells', lot: [0, 3], floors: 6 },
  { thread: 'idea-two-min', title: 'Test the 2-minute rule', lot: [1, 3], floors: 2 },
  { thread: 'learn-spanish', title: 'Spanish 10 min a day', lot: [2, 3], floors: 8 },
  { thread: 'q-cats', title: 'Why cats knock things over', lot: [3, 3], floors: 4 },
];
export const PARK_LOTS: readonly [number, number][] = [[1, 2]];

/** What one block shows and where it stands. Every field defaults to the spike's single block. */
export interface SpikeBlockOptions {
  /** Buildings on the block's tiles (`lot` inside the block). Default `SPIKE_THREADS`. */
  threads?: readonly SpikeThread[];
  /** Empty tiles shown as small parks. Default `PARK_LOTS`. */
  parkLots?: readonly (readonly [number, number])[];
  /** World offset of the block origin, a multiple of `PERIOD_X` and `PERIOD_Z`. Default (0, 0). */
  offset?: { x: number; z: number };
  /**
   * Whether the block draws the wide street plane under the whole scene.
   * Only one block of a multi-block scene needs it. Default true.
   */
  streetPlane?: boolean;
  /**
   * District of the block's batch groups; one block is one district. Default:
   * the first thread's district, or 'Spike'.
   */
  district?: string;
}

export interface BuildingView {
  thread: SpikeThread;
  descriptor: Descriptor;
  /** Placement inside the block; add `origin` for world space. */
  placement: Placement;
  /** World offset of the building's block. */
  origin: { x: number; z: number };
  root: Entity;
  high: Entity;
  low: Entity;
  shadow: Entity;
  bounds: BoundingBox;
  height: number;
}

/** Collects boxes per material and turns them into one mesh per material. */
class PropBuilder {
  private readonly parts = new Map<StandardMaterial, Box[]>();
  add(material: StandardMaterial, ...boxes: Box[]): void {
    let list = this.parts.get(material);
    if (!list) this.parts.set(material, (list = []));
    list.push(...boxes);
  }
  build(stage: Stage, name: string): Entity {
    const root = new Entity(name);
    for (const [material, boxes] of this.parts) {
      root.addChild(boxesToEntity(stage.device, boxes, () => material, `${name}:${material.name}`));
    }
    return root;
  }
}

/** Shorthand for a box from its minimum corner. */
const bmin = (x: number, y: number, z: number, w: number, h: number, d: number): Box =>
  box(x + w / 2, y + h / 2, z + d / 2, w, h, d, 'stone');

function addTree(p: PropBuilder, m: CityMaterials, x: number, z: number, scale: number, rng: () => number): void {
  const y0 = PLATE;
  p.add(m.prop('trunk', [0.55, 0.4, 0.3], 'wood'), box(x, y0 + 0.9 * scale, z, 0.22, 1.8 * scale, 0.22, 'stone'));
  const leaves = m.prop('leaves', [1, 1, 1], 'leaves', 1);
  const layers = [
    [1.9, 0.6, 1.6],
    [1.5, 0.55, 2.2],
    [0.9, 0.45, 2.75],
  ] as const;
  for (const [size, h, y] of layers) {
    const s = size * scale;
    p.add(leaves, box(x + (rng() - 0.5) * 0.15, y0 + y * scale, z + (rng() - 0.5) * 0.15, s, h * scale, s, 'stone'));
  }
  // Tree pit with a stone rim.
  const rim = m.prop('rim', [0.75, 0.72, 0.68], 'stone');
  p.add(rim, bmin(x - 0.6, y0, z - 0.6, 1.2, 0.08, 0.12), bmin(x - 0.6, y0, z + 0.48, 1.2, 0.08, 0.12));
  p.add(rim, bmin(x - 0.6, y0, z - 0.48, 0.12, 0.08, 0.96), bmin(x + 0.48, y0, z - 0.48, 0.12, 0.08, 0.96));
}

function addCafeTable(p: PropBuilder, m: CityMaterials, x: number, z: number, accent: number, umbrella: boolean): void {
  const y0 = PLATE;
  const wood = m.prop('cafe-wood', [0.95, 0.85, 0.75], 'wood');
  const metal = m.prop('cafe-metal', [0.25, 0.25, 0.28]);
  p.add(wood, box(x, y0 + 0.72, z, 0.7, 0.05, 0.7, 'stone'));
  p.add(metal, box(x, y0 + 0.36, z, 0.07, 0.7, 0.07, 'stone'), box(x, y0 + 0.02, z, 0.34, 0.04, 0.34, 'stone'));
  for (const side of [-1, 1]) {
    const cx = x + side * 0.62;
    p.add(
      wood,
      box(cx, y0 + 0.44, z, 0.34, 0.05, 0.34, 'stone'),
      box(cx + side * 0.15, y0 + 0.68, z, 0.05, 0.46, 0.34, 'stone'),
    );
    p.add(metal, box(cx, y0 + 0.21, z, 0.05, 0.42, 0.05, 'stone'));
  }
  if (umbrella) {
    const stripes = m.fabric(accent);
    p.add(metal, box(x, y0 + 1.15, z, 0.05, 2.3, 0.05, 'stone'));
    const steps = [
      [1.9, 2.15],
      [1.3, 2.27],
      [0.7, 2.37],
    ] as const;
    for (const [s, y] of steps) p.add(stripes, box(x, y0 + y, z, s, 0.12, s, 'stone'));
  }
}

function addBench(p: PropBuilder, m: CityMaterials, x: number, z: number, alongX: boolean, backSign: number): void {
  const y0 = PLATE;
  const wood = m.prop('bench-wood', [0.9, 0.75, 0.6], 'wood');
  const metal = m.prop('cafe-metal', [0.25, 0.25, 0.28]);
  const [w, d] = alongX ? [1.3, 0.42] : [0.42, 1.3];
  p.add(wood, box(x, y0 + 0.44, z, w, 0.06, d, 'stone'));
  if (alongX) p.add(wood, box(x, y0 + 0.72, z + backSign * 0.19, w, 0.3, 0.05, 'stone'));
  else p.add(wood, box(x + backSign * 0.19, y0 + 0.72, z, 0.05, 0.3, d, 'stone'));
  for (const s of [-0.5, 0.5]) {
    p.add(
      metal,
      alongX
        ? box(x + s * w * 0.85, y0 + 0.21, z, 0.06, 0.42, d, 'stone')
        : box(x, y0 + 0.21, z + s * d * 0.85, w, 0.42, 0.06, 'stone'),
    );
  }
}

function addPlanter(p: PropBuilder, m: CityMaterials, x: number, z: number, w: number, d: number): void {
  const y0 = PLATE;
  p.add(m.prop('planter', [0.7, 0.55, 0.45], 'wood'), box(x, y0 + 0.2, z, w, 0.4, d, 'stone'));
  p.add(m.prop('soil', [1, 1, 1], 'soil'), box(x, y0 + 0.41, z, w - 0.08, 0.02, d - 0.08, 'stone'));
  const leaves = m.prop('leaves', [1, 1, 1], 'leaves', 1);
  p.add(
    leaves,
    box(x, y0 + 0.55, z, w - 0.1, 0.26, d - 0.1, 'stone'),
    box(x, y0 + 0.75, z, w * 0.5, 0.18, d * 0.6, 'stone'),
  );
}

/**
 * Ground glow decals, sized to the pool of light the spike's Real_Lights cast
 * (render-pipeline checkpoint 4 fix). Sides in world units.
 */
/** In front of a shop (the spike's shop light: range 2.6 at 0.7 height). */
const SHOP_GLOW = 5;
const SHOP_GLOW_SCALE = 1;
/** Under each lantern of a string; the string's decals overlap, so each is dimmed by the scale. */
const LANTERN_GLOW = 6;
const LANTERN_GLOW_SCALE = 0.3;
/** Under a street lamp (the spike's 60° spot cone from 3.4 high reaches about 5 units out). */
const STREET_GLOW = 7;
const STREET_GLOW_SCALE = 0.5;
/**
 * On the roof under a beacon lantern. Kept within the smallest roof: a larger
 * decal reaches past the roof edge and floats over the street below.
 */
const BEACON_ROOF_GLOW = 3.5;
const BEACON_ROOF_GLOW_SCALE = 0.9;
/** Rain streak sizes stay those of the Task 2 decals, which the checkpoint found equal or better than the spike. */
const SHOP_STREAK = 2.6;
const LANTERN_STREAK = 4.5;
const STREET_STREAK = 3.5;

/** A Lamp the block registered with `stage.lamps`. */
export interface BlockLamp {
  id: number;
  spec: LampSpec;
}

export class SpikeBlock {
  readonly root = new Entity('block');
  readonly buildings: BuildingView[] = [];
  /** Every Lamp of the block, in registration order. The bench page re-registers them in its `lamps` event. */
  readonly lamps: BlockLamp[] = [];
  private quality: string | undefined;
  /** World offset of the block origin. */
  readonly offset: { x: number; z: number };
  /** District of the block's batch groups; pass it to `stage.markSceneChanged` after changes. */
  readonly district: string;

  constructor(
    private readonly stage: Stage,
    options: SpikeBlockOptions = {},
  ) {
    this.offset = { x: options.offset?.x ?? 0, z: options.offset?.z ?? 0 };
    const threads = options.threads ?? SPIKE_THREADS;
    this.district = options.district ?? threads[0]?.district ?? 'Spike';
    this.root.setPosition(this.offset.x, 0, this.offset.z);
    stage.app.root.addChild(this.root);
    this.addGround(options.streetPlane ?? true);
    for (const thread of threads) this.addBuilding(thread);
    this.addLane();
    for (const lot of options.parkLots ?? PARK_LOTS) this.addPark(lot);
    this.addStreetLamps();
    this.addCloseUpProps();
    stage.materialsDirty = true;
  }

  private addGround(streetPlane: boolean): void {
    const m = this.stage.materials;
    const device = this.stage.device;
    // Block ground (batched with the district) and street ground that reaches
    // past the next crossings (longer than a batch group, so left unbatched).
    const blockParts: [GroundKind, Box[]][] = [];
    const streetParts: [GroundKind, Box[]][] = [];
    const ground = (kind: GroundKind, ...boxes: Box[]) => blockParts.push([kind, boxes]);
    // Streets everywhere, then raised plates for the block and the sidewalks across the streets.
    if (streetPlane) streetParts.push(['street', [bmin(-150, -0.2, -150, 316, 0.2, 325)]]);
    ground('sidewalk', bmin(0, 0, 0, BLOCK_X, PLATE, 2 * 4), bmin(0, 0, 2 * 4 + LANE, BLOCK_X, PLATE, 2 * 4));
    ground('lane', bmin(0, 0, 2 * 4, BLOCK_X, PLATE - 0.02, LANE));
    // Sidewalk strips around the block.
    ground(
      'sidewalk',
      bmin(-SIDEWALK, 0, -SIDEWALK, BLOCK_X + 2 * SIDEWALK, PLATE, SIDEWALK),
      bmin(-SIDEWALK, 0, BLOCK_Z, BLOCK_X + 2 * SIDEWALK, PLATE, SIDEWALK),
      bmin(-SIDEWALK, 0, 0, SIDEWALK, PLATE, BLOCK_Z),
      bmin(BLOCK_X, 0, 0, SIDEWALK, PLATE, BLOCK_Z),
    );
    // Sidewalk strips on the far side of each street.
    streetParts.push([
      'sidewalk',
      [
        bmin(-STREET - 20, 0, -STREET, BLOCK_X + 2 * STREET + 40, PLATE, SIDEWALK),
        bmin(-STREET - 20, 0, BLOCK_Z + STREET - SIDEWALK, BLOCK_X + 2 * STREET + 40, PLATE, SIDEWALK),
        bmin(-STREET, 0, -STREET - 20, SIDEWALK, PLATE, BLOCK_Z + 2 * STREET + 40),
        bmin(BLOCK_X + STREET - SIDEWALK, 0, -STREET - 20, SIDEWALK, PLATE, BLOCK_Z + 2 * STREET + 40),
      ],
    ]);
    const groundRoot = new Entity('ground');
    const streets = new Entity('streets');
    for (const [kind, boxes] of blockParts) {
      groundRoot.addChild(boxesToEntity(device, boxes, () => m.ground(kind), `ground:${kind}`));
    }
    for (const [kind, boxes] of streetParts) {
      streets.addChild(boxesToEntity(device, boxes, () => m.ground(kind), `ground:${kind}`));
    }
    // Curbs around the block, and dashed center lines along the streets.
    const curb = m.prop('curb', [0.82, 0.8, 0.76], 'stone');
    const paint = m.prop('paint', [0.92, 0.88, 0.7]);
    const curbs = new PropBuilder();
    curbs.add(curb, bmin(-SIDEWALK - 0.12, 0, -SIDEWALK - 0.12, BLOCK_X + 2 * SIDEWALK + 0.24, PLATE + 0.02, 0.12));
    curbs.add(curb, bmin(-SIDEWALK - 0.12, 0, BLOCK_Z + SIDEWALK, BLOCK_X + 2 * SIDEWALK + 0.24, PLATE + 0.02, 0.12));
    groundRoot.addChild(curbs.build(this.stage, 'curbs'));
    const lines = new PropBuilder();
    for (let x = -STREET - 18; x < BLOCK_X + STREET + 18; x += 3) {
      lines.add(
        paint,
        bmin(x, 0, -STREET / 2 - 0.06, 1.4, 0.015, 0.12),
        bmin(x, 0, BLOCK_Z + STREET / 2 - 0.06, 1.4, 0.015, 0.12),
      );
    }
    for (let z = -STREET - 18; z < BLOCK_Z + STREET + 18; z += 3) {
      lines.add(
        paint,
        bmin(-STREET / 2 - 0.06, 0, z, 0.12, 0.015, 1.4),
        bmin(BLOCK_X + STREET / 2 - 0.06, 0, z, 0.12, 0.015, 1.4),
      );
    }
    streets.addChild(lines.build(this.stage, 'street-lines'));
    this.root.addChild(groundRoot);
    this.root.addChild(streets);
    this.stage.batching.assign(groundRoot, this.district, 'shared');
  }

  private addBuilding(thread: SpikeThread): void {
    const stage = this.stage;
    const m = stage.materials;
    const descriptor = generateDescriptor({
      thread: thread.thread,
      floors: thread.floors,
      reopenedFloors: thread.reopenedFloors ?? [],
      beacon: thread.beacon ?? false,
      title: thread.title,
      district: thread.district ?? 'Spike',
    });
    const placement = placeLot(thread.lot);
    const high = buildBlueprint(descriptor, 'high');
    const low = buildBlueprint(descriptor, 'low');
    const signBox = high.overlay.find((b) => b.material === 'sign');
    const sign = signBox
      ? m.signMaterial(thread.title, descriptor.accentIndex, signBox.w, signBox.h, (descriptor.decorSeed % 628) / 100)
      : undefined;
    const lookup = m.lookup(descriptor.paletteIndex, descriptor.accentIndex, sign);
    // Title signs go on their own child entity, so they stay out of the batches.
    const options = { ...BUILDING_MESH_OPTIONS, seed: descriptor.decorSeed, separate: ['sign'] as const };
    const highBoxes = allBoxes(high);
    const highEntity = boxesToEntity(stage.device, highBoxes, lookup, `${thread.thread}:high`, options);
    const lowEntity = boxesToEntity(stage.device, allBoxes(low), lookup, `${thread.thread}:low`, options);

    const root = new Entity(`building:${thread.thread}`);
    root.setPosition(placement.x, PLATE, placement.z);
    root.setEulerAngles(0, placement.yaw, 0);
    root.addChild(highEntity);
    root.addChild(lowEntity);

    // Soft blob shadow for the Low tier.
    const kitBounds = boxesBounds(highBoxes.filter((b) => b.material !== 'beacon'));
    const half = kitBounds.halfExtents;
    const shadow = new Entity('fake-shadow');
    shadow.addComponent('render', { type: 'plane', material: m.fakeShadow(), castShadows: false });
    shadow.setLocalPosition(0, 0.01, 0);
    shadow.setLocalScale(half.x * 2 + 1.6, 1, half.z * 2 + 1.6);
    root.addChild(shadow);
    this.root.addChild(root);
    // Both detail levels join the district's batches; the blob shadow stays under the tier toggle.
    stage.batching.assign(highEntity, this.district, 'high');
    stage.batching.assign(lowEntity, this.district, 'low');

    // World bounds: the kit footprint rotated by 0° or 180° about the tile center, plus the block offset.
    const c = kitBounds.center;
    const sign180 = placement.yaw === 180 ? -1 : 1;
    const bounds = new BoundingBox(
      new Vec3(this.offset.x + placement.x + c.x * sign180, PLATE + c.y, this.offset.z + placement.z + c.z * sign180),
      half.clone(),
    );

    // Building-local point → world: the kit turns by 0° or 180° about the tile center.
    const world = (x: number, y: number, z: number): Vec3Like => ({
      x: this.offset.x + placement.x + x * sign180,
      y: PLATE + y,
      z: this.offset.z + placement.z + z * sign180,
    });

    // Shop glow spilling onto the sidewalk in front.
    const front = descriptor.footprintDepth * 2;
    this.addLamp({
      kind: 'shop',
      position: world(0, 0.7, front + 0.6),
      color: [1, 0.72, 0.45],
      intensity: 0.6,
      range: 2.6,
      scattering: 0.6,
      glowSize: SHOP_GLOW,
      glowScale: SHOP_GLOW_SCALE,
      streakSize: SHOP_STREAK,
      groundY: PLATE,
    });

    if (descriptor.beacon) {
      const lantern = high.overlay.find((b) => b.material === 'beacon');
      if (lantern) {
        // The beacon's own light on its roof. Its glow decal lies on the roof
        // under the lantern, never on the ground, so the white-gold glow stays
        // on the beacon (Requirement 4.1) and shows even when the pool gives
        // the beacon no Real_Light.
        const roof = world(lantern.x, lantern.y - lantern.h / 2, lantern.z);
        this.addLamp({
          kind: 'beacon',
          position: world(lantern.x, lantern.y, lantern.z),
          color: [1, 0.9, 0.62],
          intensity: 3,
          range: 5,
          scattering: 1.5,
          glowSize: BEACON_ROOF_GLOW,
          glowScale: BEACON_ROOF_GLOW_SCALE,
          streakSize: 0,
          groundY: roof.y,
        });
        // An upward spot light: in volumetric fog it draws the beam into the air.
        this.addLamp({
          kind: 'beacon',
          position: world(lantern.x, lantern.y + lantern.h / 2, lantern.z),
          color: [1, 0.92, 0.7],
          intensity: 6,
          range: 18,
          spot: { innerAngle: 2, outerAngle: 5, pitch: 180 },
          scattering: 3,
          glowSize: 0,
        });
      }
    }

    this.buildings.push({
      thread,
      descriptor,
      placement,
      origin: this.offset,
      root,
      high: highEntity,
      low: lowEntity,
      shadow,
      bounds,
      height: descriptor.floors * descriptor.floorHeight,
    });
  }

  private addLane(): void {
    const stage = this.stage;
    const m = stage.materials;
    const rng = mulberry32(2026);
    const lane = laneRect(0, 0);
    const p = new PropBuilder();
    const zMid = (lane.z0 + lane.z1) / 2;

    // Trees and planters down the middle of the lane, cafe tables near the shops.
    for (const x of [3, 13]) addTree(p, m, x, zMid, 1.1, rng);
    addPlanter(p, m, 8, zMid, 1.6, 0.6);
    addBench(p, m, 6, zMid + 0.9, true, 1);
    addBench(p, m, 10, zMid - 0.9, true, -1);
    addCafeTable(p, m, 1.6, lane.z0 + 1.5, 2, true);
    addCafeTable(p, m, 6.3, lane.z0 + 1.6, 0, false);
    addCafeTable(p, m, 10.2, lane.z1 - 1.5, 1, true);
    addCafeTable(p, m, 14.4, lane.z1 - 1.6, 3, false);

    // Poles on both lane edges, with lantern strings across the lane.
    const pole = m.prop('pole', [0.22, 0.2, 0.22], 'metal');
    const cord = m.prop('cord', [0.12, 0.1, 0.1]);
    const poleXs = [0.4, 5.3, 10.7, 15.6];
    const zN = lane.z0 + 0.35;
    const zS = lane.z1 - 0.35;
    const topY = PLATE + 4.4;
    poleXs.forEach((x, i) => {
      for (const z of [zN, zS]) p.add(pole, box(x, PLATE + 2.25, z, 0.12, 4.5, 0.12, 'stone'));
      const segments = 9;
      const sag = 0.9;
      const lanternEvery = 1;
      const glowPoints: { x: number; z: number }[] = [];
      for (let s = 0; s < segments; s++) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        const tm = (t0 + t1) / 2;
        const y = topY - sag * 4 * tm * (1 - tm);
        const z0 = zN + (zS - zN) * t0;
        const z1 = zN + (zS - zN) * t1;
        p.add(cord, box(x, y, (z0 + z1) / 2, 0.03, 0.03, z1 - z0, 'stone'));
        if (s % lanternEvery === 0 && s > 0) {
          const lantern = m.lantern(i + s);
          const z = z0;
          p.add(cord, box(x, y - 0.1, z, 0.02, 0.2, 0.02, 'stone'));
          p.add(lantern, box(x, y - 0.38, z, 0.26, 0.34, 0.26, 'stone'), box(x, y - 0.38, z, 0.3, 0.2, 0.3, 'stone'));
          glowPoints.push({ x: this.offset.x + x, z: this.offset.z + z });
        }
      }
      // One Lamp per string, at its lowest point: one Real_Light candidate,
      // with a ground glow decal under every lantern so the warm pool follows
      // the whole string even when the pool gives the string no Real_Light.
      this.addLamp({
        kind: 'lantern',
        position: { x: this.offset.x + x, y: topY - sag - 0.4, z: this.offset.z + zMid },
        color: [1, 0.62, 0.36],
        intensity: 1.6,
        range: 6,
        scattering: 1,
        glowSize: LANTERN_GLOW,
        glowPoints,
        glowScale: LANTERN_GLOW_SCALE,
        streakSize: LANTERN_STREAK,
        groundY: PLATE,
      });
    });
    this.addShared(p.build(stage, 'lane'));
  }

  private addPark(lot: readonly [number, number]): void {
    const m = this.stage.materials;
    const rng = mulberry32(77);
    const place = placeLot(lot);
    const p = new PropBuilder();
    const grass = m.ground('grass');
    p.add(grass, box(place.x, PLATE + 0.03, place.z - 0.3 * place.front.z, 3.6, 0.06, 3.0, 'stone'));
    addTree(p, m, place.x - 0.9, place.z - 0.6 * place.front.z, 1.25, rng);
    addBench(p, m, place.x + 0.7, place.z + 1.2 * place.front.z, true, -place.front.z);
    // Flower bed along the back.
    const flowers = m.prop('flowers', [1, 0.9, 0.95], 'leaves', 0.5);
    p.add(flowers, box(place.x + 0.8, PLATE + 0.15, place.z - 1.4 * place.front.z, 1.6, 0.22, 0.5, 'stone'));
    // Path stones.
    const path = m.prop('path', [0.85, 0.82, 0.78], 'stone');
    for (let i = 0; i < 4; i++) {
      p.add(
        path,
        box(place.x + 0.6 - i * 0.05, PLATE + 0.07, place.z + (1.6 - i * 0.7) * place.front.z, 0.6, 0.03, 0.4, 'stone'),
      );
    }
    this.addShared(p.build(this.stage, 'park'));
  }

  private addStreetLamps(): void {
    const stage = this.stage;
    const m = stage.materials;
    const p = new PropBuilder();
    const pole = m.prop('lamp-pole', [0.2, 0.22, 0.25], 'metal');
    const bulb = m.bulb();
    const spots: { x: number; z: number; dx: number; dz: number }[] = [];
    for (const x of [2, 10]) {
      spots.push({ x, z: -0.5, dx: 0, dz: -1 });
      spots.push({ x: x + 4, z: BLOCK_Z + 0.5, dx: 0, dz: 1 });
    }
    for (const z of [4, BLOCK_Z - 4]) {
      spots.push({ x: -0.5, z, dx: -1, dz: 0 });
      spots.push({ x: BLOCK_X + 0.5, z, dx: 1, dz: 0 });
    }
    for (const { x, z, dx, dz } of spots) {
      const h = 3.6;
      p.add(pole, box(x, PLATE + h / 2, z, 0.12, h, 0.12, 'stone'));
      p.add(pole, box(x + dx * 0.45, PLATE + h, z + dz * 0.45, dx ? 0.9 : 0.08, 0.08, dz ? 0.9 : 0.08, 'stone'));
      const hx = x + dx * 0.85;
      const hz = z + dz * 0.85;
      p.add(pole, box(hx, PLATE + h - 0.05, hz, 0.42, 0.12, 0.42, 'stone'));
      p.add(bulb, box(hx, PLATE + h - 0.14, hz, 0.28, 0.06, 0.28, 'stone'));
      this.addLamp({
        kind: 'street',
        position: { x: this.offset.x + hx, y: PLATE + h - 0.2, z: this.offset.z + hz },
        color: [1, 0.78, 0.52],
        intensity: 1.1,
        range: 6.5,
        spot: { innerAngle: 20, outerAngle: 60, pitch: 0 },
        scattering: 1,
        glowSize: STREET_GLOW,
        // The glow sits under the pole, on the light sidewalk tiles the spike's
        // cone lit most; the rain streak stays under the head, on the road.
        glowPoints: [{ x: this.offset.x + x, z: this.offset.z + z }],
        glowScale: STREET_GLOW_SCALE,
        streakSize: STREET_STREAK,
        groundY: PLATE,
      });
    }
    this.addShared(p.build(stage, 'street-lamps'));
  }

  /** Adds props shown at both detail levels and puts them into the district's shared batches. */
  private addShared(entity: Entity): void {
    this.root.addChild(entity);
    this.stage.batching.assign(entity, this.district, 'shared');
  }

  /** Registers a Lamp with the stage's light pool and decals. */
  private addLamp(spec: LampSpec): void {
    this.lamps.push({ id: this.stage.lamps.add(spec), spec });
  }

  /**
   * Small things that only appear when the camera is close. They join the
   * district's close-up batch group, which `stage.batching` shows and hides by
   * camera distance (never by toggling the entity, which would rebuild it).
   */
  private addCloseUpProps(): void {
    const m = this.stage.materials;
    const rng = mulberry32(5150);
    const p = new PropBuilder();
    const crate = m.prop('crate', [0.95, 0.85, 0.7], 'wood');
    const pot = m.prop('pot', [0.78, 0.45, 0.32], 'stone');
    const leaves = m.prop('leaves', [1, 1, 1], 'leaves', 1);
    for (const b of this.buildings) {
      const { placement, descriptor } = b;
      const frontZ = placement.z + placement.front.z * (descriptor.footprintDepth * 2 + 0.35);
      const side = rng() < 0.5 ? -1 : 1;
      const x = placement.x + side * (descriptor.footprintWidth * 2 - 0.3);
      if (rng() < 0.6) {
        p.add(crate, box(x, PLATE + 0.15, frontZ, 0.32, 0.3, 0.3, 'stone'));
        if (rng() < 0.5) p.add(crate, box(x + 0.05, PLATE + 0.42, frontZ, 0.26, 0.24, 0.26, 'stone'));
      } else {
        p.add(pot, box(x, PLATE + 0.14, frontZ, 0.26, 0.28, 0.26, 'stone'));
        p.add(
          leaves,
          box(x, PLATE + 0.42, frontZ, 0.34, 0.3, 0.34, 'stone'),
          box(x, PLATE + 0.62, frontZ, 0.2, 0.14, 0.2, 'stone'),
        );
      }
    }
    // Stools and potted plants along the lane.
    const lane = laneRect(0, 0);
    for (let i = 0; i < 6; i++) {
      const x = 1 + i * 2.7 + rng();
      const z = i % 2 === 0 ? lane.z0 + 0.8 : lane.z1 - 0.8;
      p.add(pot, box(x, PLATE + 0.12, z, 0.24, 0.24, 0.24, 'stone'));
      p.add(leaves, box(x, PLATE + 0.36, z, 0.3, 0.26, 0.3, 'stone'));
    }
    const entity = p.build(this.stage, 'close-up');
    this.root.addChild(entity);
    this.stage.batching.assign(entity, this.district, 'close-up');
  }

  /**
   * Low-tier blob shadows follow the quality tier. The detail level and the
   * close-up props follow the camera distance per batch group, switched by
   * the stage (`stage.batching`), not here.
   */
  update(): void {
    const quality = this.stage.quality;
    if (quality !== this.quality) {
      for (const b of this.buildings) b.shadow.enabled = quality === 'low';
      this.quality = quality;
    }
  }

  /** The building under a screen point, nearest first. */
  pick(x: number, y: number): BuildingView | undefined {
    const camera = this.stage.camera.camera;
    if (!camera) return undefined;
    const from = camera.screenToWorld(x, y, camera.nearClip);
    const to = camera.screenToWorld(x, y, camera.farClip);
    const ray = new Ray(from, to.clone().sub(from).normalize());
    let best: { view: BuildingView; d: number } | undefined;
    const hit = new Vec3();
    for (const view of this.buildings) {
      if (view.bounds.intersectsRay(ray, hit)) {
        const d = hit.distance(from);
        if (!best || d < best.d) best = { view, d };
      }
    }
    return best?.view;
  }
}
