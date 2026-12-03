/**
 * Review-only contract probe for city-renderer Tasks 3.1–3.2.
 *
 * Builds the same café twice through the real `Descriptor → buildBlueprint`
 * path on the approved blockout site `[0, 0]`. The initial input is one floor;
 * the changed input is two floors. Every other descriptor field (thread id,
 * title, district, seed-derived shape, reopened floors, beacon) is fixed. The
 * café archetype is the review-only `probe/cafe` module registered through a
 * custom `buildRegistry`, so the blueprint cannot fall back to the shophouse.
 *
 * Decoration is not switched inside `buildBlueprint`; it is isolated by building
 * twice, once with the kit's decoration modules and once with an empty
 * decoration list. The undecorated blueprint therefore exposes structural
 * geometry only.
 *
 * Pure data and math: no DOM, no PlayCanvas, no IndexedDB, no clock, no random
 * source. The scene module renders the returned boxes; the tests inspect the
 * same data.
 */
import type { Archetype, Descriptor, ThreadShapeInput } from '../core/descriptor';
import { generateDescriptor } from '../core/descriptor';
import type { Blueprint, Box, Registry } from '../core/kit';
import { buildBlueprint, buildRegistry, registry } from '../core/kit';
import { PLATE } from './layout';
import { SITE_TILE, placementForSite, siteForLot } from './reservedSites';
import type { Site, SitePlacement } from './reservedSites';
import cafeProbe from './probe/cafe';

export const PROBE_SCHEMA = 'city-renderer/contract-probe@1';
export const PROBE_THREAD = 'cafe-contract-probe';
export const PROBE_TITLE = 'Contract probe cafe';
export const PROBE_DISTRICT = 'Work';
export const PROBE_LOT = [0, 0] as const;
export const PROBE_THREAD_STATE = {
  reopenedFloors: [] as number[],
  beacon: false,
} as const;

/** Approved manual café mass, from docs/city-renderer/reviews/01-blockout/comparison.json. */
export const APPROVED_MANUAL_CAFE = {
  siteKey: '0:0:0:0',
  minY: 0.12,
  maxY: 3.36,
  width: 2.45,
  depth: 2.04,
} as const;

export type ProbeVariant = 'initial' | 'changed';

export interface KitBounds {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface WorldBounds {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface Mount {
  siteKey: string;
  facing: string;
  yaw: number;
  /** World center that receives kit x = 0, z = 0. */
  center: { x: number; z: number };
  /** Kit front face aligned to the site entry line. */
  frontKitZ: number;
}

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

export interface ProbeVariantData {
  id: ProbeVariant;
  floors: number;
  input: ThreadShapeInput;
  descriptor: Descriptor;
  blueprintArchetype: Archetype;
  structural: {
    boxCount: number;
    floorCount: number;
    floorBoxCounts: number[];
    kitBounds: KitBounds;
    worldBounds: WorldBounds;
    roof: {
      base: number;
      top: number;
      boxCount: number;
    };
    entrance: {
      doorKitCenter: WorldPoint | null;
      doorWorldCenter: WorldPoint | null;
      doorWorldFaceZ: number | null;
      entry: { x: number; z: number };
      offsetFromEntry: { x: number; z: number };
    };
    sign: {
      kitCenter: WorldPoint;
      kitSize: { width: number; height: number };
      worldCenter: WorldPoint;
    } | null;
  };
  decorated: {
    boxCount: number;
    decorationCount: number;
    decorationBounds: KitBounds | null;
    kitBounds: KitBounds;
    worldBounds: WorldBounds;
  };
  overlay: {
    boxCount: number;
    byMaterial: Record<string, number>;
    hasScaffold: boolean;
    hasReopenBand: boolean;
    hasSign: boolean;
    hasBeacon: boolean;
  };
}

export interface NegativeResult {
  finding: string;
  evidence: Record<string, unknown>;
}

export interface ContractProbeData {
  schema: string;
  scene: string;
  note: string;
  registration: {
    path: string;
    registry: string;
    modulePath: string;
    fallbackArchetype: Archetype;
    registeredArchetype: Archetype;
  };
  site: {
    key: string;
    lot: readonly [number, number];
    facing: string;
    yaw: number;
    route: string;
    entry: { x: number; z: number };
    approach: { x: number; z: number };
    envelope: {
      width: number;
      depth: number;
      footprint: { x0: number; z0: number; x1: number; z1: number };
    };
  };
  mount: Mount;
  threadState: {
    threadId: string;
    title: string;
    district: string;
    reopenedFloors: number[];
    beacon: boolean;
    isScaffoldByVariant: Record<ProbeVariant, boolean>;
  };
  variants: Record<ProbeVariant, ProbeVariantData>;
  invariants: {
    sameThreadId: boolean;
    sameTitle: boolean;
    sameDistrict: boolean;
    sameBeacon: boolean;
    sameReopenedFloors: boolean;
    sameSite: boolean;
    sameFacing: boolean;
    sameGroundFloorBoxes: boolean;
    sameEntranceWorld: boolean;
    sameSignAnchor: boolean;
    sameHorizontalBounds: boolean;
    onlyFloorsChanged: boolean;
    blueprintArchetype: Archetype;
    heightDelta: number;
    roofTopDelta: number;
    widthDelta: number;
    depthDelta: number;
  };
  fit: {
    rearSetback: number;
    frontageDepth: number;
    frontageContainsEntry: boolean;
    neighborFootprintClearance: number;
    variants: Record<
      ProbeVariant,
      {
        sideClearances: { west: number; east: number };
        frontClearance: number;
        rearClearance: number;
        rearOverhang: number;
        fitsEnvelope: boolean;
        doorOnApproachCenter: boolean;
        insideRearSetback: boolean;
      }
    >;
  };
  negativeResults: {
    fakeFloorCount: NegativeResult;
    cafeHeight: NegativeResult;
    decorationConcealsMismatch: NegativeResult;
    specialCasesPropagate: NegativeResult;
  };
  repeatable: boolean;
}

export interface ContractProbeFixture {
  data: ContractProbeData;
  site: Site;
  placement: SitePlacement;
  mount: Mount;
  palette: { paletteIndex: number; accentIndex: number };
  sign: { width: number; height: number; title: string };
  /** World-space boxes for each captured state, overlays included. */
  render: Record<ProbeVariant, { decorated: Box[]; bare: Box[] }>;
}

/** Uniform numeric rounding for reproducible JSON. */
export const round = (value: number): number => Math.round(value * 1000) / 1000;

function boundsOf(boxes: readonly Box[]): KitBounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const b of boxes) {
    min.x = Math.min(min.x, b.x - b.w / 2);
    min.y = Math.min(min.y, b.y - b.h / 2);
    min.z = Math.min(min.z, b.z - b.d / 2);
    max.x = Math.max(max.x, b.x + b.w / 2);
    max.y = Math.max(max.y, b.y + b.h / 2);
    max.z = Math.max(max.z, b.z + b.d / 2);
  }
  return { min, max };
}

function roundBounds(bounds: KitBounds): KitBounds {
  return {
    min: { x: round(bounds.min.x), y: round(bounds.min.y), z: round(bounds.min.z) },
    max: { x: round(bounds.max.x), y: round(bounds.max.y), z: round(bounds.max.z) },
  };
}

function structuralBoxes(blueprint: Blueprint): Box[] {
  return [...blueprint.floors.flat(), ...blueprint.roof];
}

function boxKey(box: Box): string {
  return [box.material, box.x, box.y, box.z, box.w, box.h, box.d]
    .map((value) => (typeof value === 'number' ? round(value) : value))
    .join('|');
}

/** Decorated boxes that have no exact structural counterpart. */
function subtraction(decorated: readonly Box[], bare: readonly Box[]): Box[] {
  const counts = new Map<string, number>();
  for (const box of bare) {
    const key = boxKey(box);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out: Box[] = [];
  for (const box of decorated) {
    const key = boxKey(box);
    const count = counts.get(key) ?? 0;
    if (count > 0) {
      counts.set(key, count - 1);
    } else {
      out.push(box);
    }
  }
  return out;
}

function worldTransform(mount: Mount, point: { x: number; y: number; z: number }): WorldPoint {
  // The approved site faces north (`yaw 180`); kit space is mirrored in x and z.
  const sx = mount.yaw === 180 ? -1 : 1;
  const sz = mount.yaw === 180 ? -1 : 1;
  return {
    x: mount.center.x + point.x * sx,
    y: PLATE + point.y,
    z: mount.center.z + point.z * sz,
  };
}

function worldBoxBounds(boxes: readonly Box[], mount: Mount): WorldBounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const box of boxes) {
    const center = worldTransform(mount, box);
    min.x = Math.min(min.x, center.x - box.w / 2);
    min.y = Math.min(min.y, center.y - box.h / 2);
    min.z = Math.min(min.z, center.z - box.d / 2);
    max.x = Math.max(max.x, center.x + box.w / 2);
    max.y = Math.max(max.y, center.y + box.h / 2);
    max.z = Math.max(max.z, center.z + box.d / 2);
  }
  return {
    min: { x: round(min.x), y: round(min.y), z: round(min.z) },
    max: { x: round(max.x), y: round(max.y), z: round(max.z) },
  };
}

function unionBoxes(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const bounds = boundsOf(boxes);
  return {
    x: (bounds.min.x + bounds.max.x) / 2,
    y: (bounds.min.y + bounds.max.y) / 2,
    z: (bounds.min.z + bounds.max.z) / 2,
    w: bounds.max.x - bounds.min.x,
    h: bounds.max.y - bounds.min.y,
    d: bounds.max.z - bounds.min.z,
    material: boxes[0]!.material,
  };
}

function overlayFor(blueprint: Blueprint) {
  const byMaterial: Record<string, number> = {};
  for (const box of blueprint.overlay) {
    byMaterial[box.material] = (byMaterial[box.material] ?? 0) + 1;
  }
  return {
    boxCount: blueprint.overlay.length,
    byMaterial,
    hasScaffold: (byMaterial.scaffold ?? 0) > 0,
    hasReopenBand: (byMaterial.reopen ?? 0) > 0,
    hasSign: (byMaterial.sign ?? 0) > 0,
    hasBeacon: (byMaterial.beacon ?? 0) > 0,
  };
}

function inputFor(floors: number): ThreadShapeInput {
  return {
    thread: PROBE_THREAD,
    floors,
    reopenedFloors: [...PROBE_THREAD_STATE.reopenedFloors],
    beacon: PROBE_THREAD_STATE.beacon,
    title: PROBE_TITLE,
    district: PROBE_DISTRICT,
  };
}

/** The descriptor with the café archetype forced, so the fallback cannot win. */
export function probeDescriptor(floors: number): Descriptor {
  return { ...generateDescriptor(inputFor(floors)), archetype: 'cafe' };
}

/** Registry that registers the review-only café module deliberately. */
export function probeRegistry(decorated: boolean): Registry {
  const archetypes = [cafeProbe, ...registry.archetypes.filter((module) => module.id !== 'cafe')];
  return buildRegistry(archetypes, decorated ? registry.decorations : []);
}

function buildVariant(floors: number, decorated: boolean): { descriptor: Descriptor; blueprint: Blueprint } {
  const descriptor = probeDescriptor(floors);
  const blueprint = buildBlueprint(descriptor, 'high', probeRegistry(decorated));
  if (blueprint.archetype !== 'cafe') {
    throw new Error(`contract probe fell back to "${blueprint.archetype}" instead of the café module`);
  }
  return { descriptor, blueprint };
}

/** Computes one variant's structural, decorated and overlay evidence. */
function variantData(
  variant: ProbeVariant,
  floors: number,
  bare: { descriptor: Descriptor; blueprint: Blueprint },
  decorated: { blueprint: Blueprint },
  mount: Mount,
  entry: { x: number; z: number },
): ProbeVariantData {
  const structural = structuralBoxes(bare.blueprint);
  const kitBounds = boundsOf(structural);
  const door = unionBoxes(bare.blueprint.floors[0]?.filter((box) => box.material === 'door') ?? []);
  const signBox = unionBoxes(bare.blueprint.overlay.filter((box) => box.material === 'sign'));
  const decoration = subtraction(structuralBoxes(decorated.blueprint), structural);
  const roof = bare.blueprint.roof;
  const roofBounds = boundsOf(roof);
  const roofBase = floors * bare.descriptor.floorHeight;

  const doorKitCenter = door ? { x: door.x, y: door.y, z: door.z } : null;
  const doorWorldCenter = doorKitCenter ? worldTransform(mount, doorKitCenter) : null;
  const doorWorldFaceZ = door ? round(worldTransform(mount, { x: 0, y: 0, z: door.z + door.d / 2 }).z) : null;
  const signKitCenter = signBox ? { x: signBox.x, y: signBox.y, z: signBox.z } : null;
  const signWorldCenter = signKitCenter ? worldTransform(mount, signKitCenter) : null;

  return {
    id: variant,
    floors,
    input: inputFor(floors),
    descriptor: bare.descriptor,
    blueprintArchetype: bare.blueprint.archetype,
    structural: {
      boxCount: structural.length,
      floorCount: bare.blueprint.floors.length,
      floorBoxCounts: bare.blueprint.floors.map((floor) => floor.length),
      kitBounds: roundBounds(kitBounds),
      worldBounds: worldBoxBounds(structural, mount),
      roof: {
        base: round(roofBase),
        top: round(roofBounds.max.y),
        boxCount: roof.length,
      },
      entrance: {
        doorKitCenter: doorKitCenter ? { ...doorKitCenter, y: round(doorKitCenter.y) } : null,
        doorWorldCenter: doorWorldCenter ? { ...doorWorldCenter, y: round(doorWorldCenter.y) } : null,
        doorWorldFaceZ,
        entry: { x: round(entry.x), z: round(entry.z) },
        offsetFromEntry: {
          x: doorWorldCenter ? round(doorWorldCenter.x - entry.x) : 0,
          z: doorWorldFaceZ === null ? 0 : round(doorWorldFaceZ - entry.z),
        },
      },
      sign:
        signKitCenter && signWorldCenter && signBox
          ? {
              kitCenter: { ...signKitCenter, y: round(signKitCenter.y) },
              kitSize: { width: round(signBox.w), height: round(signBox.h) },
              worldCenter: { ...signWorldCenter, y: round(signWorldCenter.y) },
            }
          : null,
    },
    decorated: {
      boxCount: structuralBoxes(decorated.blueprint).length,
      decorationCount: decoration.length,
      decorationBounds: decoration.length > 0 ? roundBounds(boundsOf(decoration)) : null,
      kitBounds: roundBounds(boundsOf(structuralBoxes(decorated.blueprint))),
      worldBounds: worldBoxBounds(structuralBoxes(decorated.blueprint), mount),
    },
    overlay: overlayFor(bare.blueprint),
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Builds the full probe fixture. Deterministic for a fixed module. */
export function buildContractProbe(): ContractProbeFixture {
  const site = siteForLot(PROBE_LOT);
  const placement = placementForSite(site);

  const bare: Record<ProbeVariant, { descriptor: Descriptor; blueprint: Blueprint }> = {
    initial: buildVariant(1, false),
    changed: buildVariant(2, false),
  };
  const decorated: Record<ProbeVariant, { descriptor: Descriptor; blueprint: Blueprint }> = {
    initial: buildVariant(1, true),
    changed: buildVariant(2, true),
  };

  // Mount the kit front face on the site's entry line. The blueprint output has
  // no entrance anchor, so the fixture uses the structural bounds front plus the
  // door box; a production assembler would need that anchor in the contract.
  const initialBounds = boundsOf(structuralBoxes(bare.initial.blueprint));
  const mount: Mount = {
    siteKey: site.key,
    facing: site.facing,
    yaw: site.yaw,
    center: { x: placement.entry.x, z: placement.entry.z + initialBounds.max.z },
    frontKitZ: round(initialBounds.max.z),
  };

  const variants: Record<ProbeVariant, ProbeVariantData> = {
    initial: variantData('initial', 1, bare.initial, decorated.initial, mount, placement.entry),
    changed: variantData('changed', 2, bare.changed, decorated.changed, mount, placement.entry),
  };

  const initial = variants.initial;
  const changed = variants.changed;
  const initialWidth = initial.structural.worldBounds.max.x - initial.structural.worldBounds.min.x;
  const changedWidth = changed.structural.worldBounds.max.x - changed.structural.worldBounds.min.x;
  const initialDepth = initial.structural.worldBounds.max.z - initial.structural.worldBounds.min.z;
  const changedDepth = changed.structural.worldBounds.max.z - changed.structural.worldBounds.min.z;
  const initialHeight = initial.structural.worldBounds.max.y - initial.structural.worldBounds.min.y;
  const changedHeight = changed.structural.worldBounds.max.y - changed.structural.worldBounds.min.y;

  const signature = (data: ProbeVariantData) => ({
    descriptor: data.descriptor,
    blueprintArchetype: data.blueprintArchetype,
    structural: data.structural,
    decorated: data.decorated,
    overlay: data.overlay,
  });

  // Site fit against the approved envelope, in world space, per variant.
  const footprint = placement.footprint;
  const frontageDepth = round(placement.frontage.z1 - placement.frontage.z0);
  const rearSetback = round(SITE_TILE - frontageDepth - placement.envelopeDepth);
  const fitVariant = (data: ProbeVariantData) => {
    const bounds = data.structural.worldBounds;
    const west = round(bounds.min.x - footprint.x0);
    const east = round(footprint.x1 - bounds.max.x);
    const front = round(bounds.min.z - footprint.z0);
    const rear = round(footprint.z1 - bounds.max.z);
    const doorPoint = data.structural.entrance.doorWorldCenter;
    return {
      sideClearances: { west, east },
      frontClearance: front,
      rearClearance: rear,
      rearOverhang: round(-rear),
      fitsEnvelope: west >= -0.005 && east >= -0.005 && front >= -0.005 && rear >= -0.005,
      doorOnApproachCenter: doorPoint ? Math.abs(doorPoint.x - placement.entry.x) < 0.005 : false,
      insideRearSetback: -rear <= rearSetback + 0.005,
    };
  };
  const variantFits = {
    initial: fitVariant(initial),
    changed: fitVariant(changed),
  };
  const frontageContainsEntry =
    placement.entry.z >= placement.frontage.z0 && placement.entry.z <= placement.frontage.z1;
  // The back-to-back neighbour behind site [0, 0] is lot [0, 1].
  const neighbor = siteForLot([0, 1]);
  const neighborFootprintClearance = round(
    neighbor.envelope.footprint.z0 -
      Math.max(initial.structural.worldBounds.max.z, changed.structural.worldBounds.max.z),
  );

  const data: ContractProbeData = {
    schema: PROBE_SCHEMA,
    scene: 'city-contract-probe',
    note: 'Review-only fixture built through Descriptor -> buildBlueprint on the approved café site. No staged mesh, no note binding, no user-facing growth.',
    registration: {
      path: 'Descriptor -> buildBlueprint(descriptor, "high", registry)',
      registry: 'buildRegistry([probe/cafe, ...global archetypes], decorated ? global decorations : [])',
      modulePath: 'src/render/probe/cafe.ts',
      fallbackArchetype: 'shophouse',
      registeredArchetype: 'cafe',
    },
    site: {
      key: site.key,
      lot: site.lot,
      facing: site.facing,
      yaw: site.yaw,
      route: site.approach.route,
      entry: { x: round(placement.entry.x), z: round(placement.entry.z) },
      approach: { x: round(placement.approach.x), z: round(placement.approach.z) },
      envelope: {
        width: round(placement.envelopeWidth),
        depth: round(placement.envelopeDepth),
        footprint: {
          x0: round(footprint.x0),
          z0: round(footprint.z0),
          x1: round(footprint.x1),
          z1: round(footprint.z1),
        },
      },
    },
    mount: {
      ...mount,
      center: { x: round(mount.center.x), z: round(mount.center.z) },
    },
    threadState: {
      threadId: PROBE_THREAD,
      title: PROBE_TITLE,
      district: PROBE_DISTRICT,
      reopenedFloors: [...PROBE_THREAD_STATE.reopenedFloors],
      beacon: PROBE_THREAD_STATE.beacon,
      isScaffoldByVariant: {
        initial: initial.descriptor.isScaffold,
        changed: changed.descriptor.isScaffold,
      },
    },
    variants,
    invariants: {
      sameThreadId: initial.descriptor.threadId === changed.descriptor.threadId,
      sameTitle: initial.descriptor.title === changed.descriptor.title,
      sameDistrict: initial.descriptor.district === changed.descriptor.district,
      sameBeacon: initial.descriptor.beacon === changed.descriptor.beacon,
      sameReopenedFloors: sameJson(initial.descriptor.reopenedFloors, changed.descriptor.reopenedFloors),
      sameSite: site.key === mount.siteKey,
      sameFacing: mount.facing === placement.facing,
      sameGroundFloorBoxes: sameJson(bare.initial.blueprint.floors[0], bare.changed.blueprint.floors[0]),
      sameEntranceWorld: sameJson(
        initial.structural.entrance.doorWorldCenter,
        changed.structural.entrance.doorWorldCenter,
      ),
      sameSignAnchor: sameJson(initial.structural.sign, changed.structural.sign),
      sameHorizontalBounds: round(initialWidth) === round(changedWidth) && round(initialDepth) === round(changedDepth),
      onlyFloorsChanged: sameJson(
        { ...initial.descriptor, floors: 0, isScaffold: false },
        { ...changed.descriptor, floors: 0, isScaffold: false },
      ),
      blueprintArchetype: initial.blueprintArchetype,
      heightDelta: round(changedHeight - initialHeight),
      roofTopDelta: round(changed.structural.roof.top - initial.structural.roof.top),
      widthDelta: round(changedWidth - initialWidth),
      depthDelta: round(changedDepth - initialDepth),
    },
    fit: {
      rearSetback,
      frontageDepth,
      frontageContainsEntry,
      neighborFootprintClearance,
      variants: variantFits,
    },
    negativeResults: {
      fakeFloorCount: {
        finding:
          'The only descriptor input that can drive the change is `floors`, and it also owns the thread-state scaffold flag.',
        evidence: {
          onlyChangedDescriptorField: 'floors',
          initialFloors: initial.floors,
          changedFloors: changed.floors,
          isScaffoldInitial: initial.descriptor.isScaffold,
          isScaffoldChanged: changed.descriptor.isScaffold,
          scaffoldOverlayInitial: initial.overlay.hasScaffold,
          scaffoldOverlayChanged: changed.overlay.hasScaffold,
          groundFloorBoxesIdentical: sameJson(bare.initial.blueprint.floors[0], bare.changed.blueprint.floors[0]),
          groundLevelLateralExtension: 0,
          upperStoreyWidthDelta: round(changedWidth - initialWidth),
          upperStoreyDepthDelta: round(changedDepth - initialDepth),
          distortion:
            'The lateral extension exists only in the added storey, above the unchanged ground floor. To put a ground-level lateral wing at floors = 2 the upper-floor hook would have to ignore its floor index, so the floor count would carry an architectural instruction. That is the rejected fake-floor-count route.',
        },
      },
      cafeHeight: {
        finding:
          'The changed form grows upward by one storey; the floor loop and roofBase move the café up instead of producing a lateral café wing.',
        evidence: {
          initialHeight: round(initialHeight),
          changedHeight: round(changedHeight),
          heightDelta: round(changedHeight - initialHeight),
          floorHeight: round(initial.descriptor.floorHeight),
          initialRoofTop: initial.structural.roof.top,
          changedRoofTop: changed.structural.roof.top,
          roofTopDelta: round(changed.structural.roof.top - initial.structural.roof.top),
          widthDelta: round(changedWidth - initialWidth),
          depthDelta: round(changedDepth - initialDepth),
          approvedManualCafe: APPROVED_MANUAL_CAFE,
          initialMaxYVsApproved: round(initial.structural.worldBounds.max.y / APPROVED_MANUAL_CAFE.maxY),
        },
      },
      decorationConcealsMismatch: {
        finding:
          'Decoration is not what carries the change: the undecorated blueprint already shows the extra storey, and removing decoration never restores the ground-level footprint.',
        evidence: {
          initialDecorationCount: initial.decorated.decorationCount,
          changedDecorationCount: changed.decorated.decorationCount,
          undecoratedHeightDelta: round(changed.structural.worldBounds.max.y - initial.structural.worldBounds.max.y),
          decoratedHeightDelta: round(changed.decorated.worldBounds.max.y - initial.decorated.worldBounds.max.y),
          decorationBoundsInitial: initial.decorated.decorationBounds,
          decorationBoundsChanged: changed.decorated.decorationBounds,
          structuralOnly:
            'The undecorated blueprint is built with an empty decoration module list, so every remaining box is module structural geometry.',
        },
      },
      specialCasesPropagate: {
        finding:
          'A truthful horizontal café change needs an architectural-intent input and an entrance/bounds anchor in the contract; the exception spreads across these surfaces.',
        evidence: {
          surfaces: [
            'Descriptor + generateDescriptor: add a deterministic architectural-intent field distinct from floors and isScaffold.',
            'ArchetypeModule / FloorContext: pass the intent to the family module; upperFloor currently receives no floor count or intent.',
            'blueprint.buildBlueprint: the floor loop and roofBase = floors * floorHeight tie the form to the thread floor count.',
            'registry: the café module must be registered deliberately instead of falling back to the shophouse.',
            'renderer mounting: Blueprint exposes no entrance, access or bounds anchor, so aligning the door to SitePlacement.entry and fitting the site envelope is renderer-side knowledge.',
            'city-model projection: floors comes from thread entries, so a lateral instruction cannot be stored without touching note semantics or adding a projection-only field.',
            'tests/property: a contract-level proof needs two descriptors that differ only in intent, which cannot be built from floors without also changing isScaffold.',
          ],
        },
      },
    },
    repeatable: false,
  };

  // Repeat the whole fixture once and compare the recorded evidence.
  const repeat = {
    initial: variantData('initial', 1, buildVariant(1, false), buildVariant(1, true), mount, placement.entry),
    changed: variantData('changed', 2, buildVariant(2, false), buildVariant(2, true), mount, placement.entry),
  };
  data.repeatable =
    sameJson(signature(initial), signature(repeat.initial)) && sameJson(signature(changed), signature(repeat.changed));

  const renderBoxes = (blueprint: Blueprint): Box[] =>
    [...blueprint.floors.flat(), ...blueprint.roof, ...blueprint.overlay].map((box) => {
      const center = worldTransform(mount, box);
      return { ...box, x: center.x, y: center.y, z: center.z };
    });

  const signBox = unionBoxes(bare.initial.blueprint.overlay.filter((box) => box.material === 'sign'));

  return {
    data,
    site,
    placement,
    mount,
    palette: {
      paletteIndex: bare.initial.descriptor.paletteIndex,
      accentIndex: bare.initial.descriptor.accentIndex,
    },
    sign: {
      width: signBox?.w ?? 0.6,
      height: signBox?.h ?? 0.12,
      title: PROBE_TITLE,
    },
    render: {
      initial: {
        decorated: renderBoxes(decorated.initial.blueprint),
        bare: renderBoxes(bare.initial.blueprint),
      },
      changed: {
        decorated: renderBoxes(decorated.changed.blueprint),
        bare: renderBoxes(bare.changed.blueprint),
      },
    },
  };
}
