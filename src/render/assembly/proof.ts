/**
 * `assembleProofData`: the pure entry point for the Growth_Proof (Task 5.1,
 * property-tested in Task 5.2).
 *
 * It assembles the same building twice, differing only in architectural
 * intent, echoes the authoritative thread-state snapshot unchanged, and records
 * the invariants Requirement 4 asks for. The snapshot is data under test, never
 * an input to geometry: changing the title, history length, reopened entries or
 * explicit explanation status cannot move a box.
 *
 * Pure data and math; the review scene renders the returned boxes.
 */
import { fnv1a32 } from '../../core/hash';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import type { SitePlacement } from '../reservedSites';
import { assemble } from './assemble';
import { CAFE_FACE_INSET } from './cafe';
import { boundsOfBoxes, partBoxes } from './types';
import type { AssemblyFamily, AssemblyInput, AssemblyOutput, AssemblyPoint } from './types';
import type { Box } from '../../core/kit';

export const PROOF_SCHEMA = 'city-renderer/assembly-proof@1';
export const PROOF_SCENE = 'city-assembly-proof';
export const PROOF_THREAD = 'cafe-assembly-proof';
export const PROOF_TITLE = 'Assembly proof cafe';
export const PROOF_DISTRICT = 'Work';
export const PROOF_LOT: readonly [number, number] = [0, 0];
export const PROOF_SEED = fnv1a32(PROOF_THREAD);
const EPSILON = 1e-6;

/**
 * The authoritative thread state that architecture must never consume.
 * `entryCount` is history, `reopened` is the explicit reopen events, and
 * `beacon` is the explicit "I can explain this now" status.
 */
export interface ThreadStateSnapshot {
  threadId: string;
  title: string;
  district: string;
  entryCount: number;
  reopened: readonly number[];
  beacon: boolean;
}

export interface AssemblyProofInput {
  threadId: string;
  family: AssemblyFamily;
  site: SitePlacement;
  seed: number;
  /** Echoed unchanged; never read as a geometry input. */
  state: ThreadStateSnapshot;
}

export interface AssemblyMeasurement {
  bounds: { min: AssemblyPoint; max: AssemblyPoint };
  width: number;
  depth: number;
  height: number;
  roof: { base: number; top: number };
  groundFloor: { width: number; depth: number; area: number };
  walls: { width: number; depth: number };
  boxCount: number;
}

export interface AssemblyProofInvariants {
  sameThreadId: boolean;
  sameFamily: boolean;
  sameSiteKey: boolean;
  sameFacing: boolean;
  sameEntryAnchor: boolean;
  sameApproachAnchor: boolean;
  sameSignAnchor: boolean;
  keepsFoundationCore: boolean;
  sameEntranceBoxes: boolean;
  entranceOnEntryLine: boolean;
  signOnFrontage: boolean;
  frontageFixed: boolean;
  frontageClearOfDoor: boolean;
  foundationSupportsWalls: boolean;
  bothFitEnvelope: boolean;
  horizontalGrowth: boolean;
  notSecondStorey: boolean;
  stateUnchanged: boolean;
  widthDelta: number;
  wallWidthDelta: number;
  depthDelta: number;
  heightDelta: number;
}

export interface AssemblyProofData {
  schema: typeof PROOF_SCHEMA;
  scene: typeof PROOF_SCENE;
  note: string;
  threadId: string;
  family: AssemblyFamily;
  seed: number;
  site: {
    siteKey: string;
    facing: SitePlacement['facing'];
    yaw: number;
    entry: AssemblyPoint;
    approach: AssemblyPoint;
    footprint: { x0: number; z0: number; x1: number; z1: number };
    envelope: { width: number; depth: number };
  };
  state: ThreadStateSnapshot;
  initial: AssemblyOutput;
  developed: AssemblyOutput;
  comparison: {
    initial: AssemblyMeasurement;
    developed: AssemblyMeasurement;
    delta: {
      width: number;
      wallWidth: number;
      depth: number;
      height: number;
      roofTop: number;
      groundFloorArea: number;
      boxCount: number;
    };
  };
  invariants: AssemblyProofInvariants;
  repeatable: boolean;
}

/** Uniform numeric rounding for reproducible evidence JSON. */
export function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundPoint(point: AssemblyPoint): AssemblyPoint {
  return { x: round(point.x), y: round(point.y), z: round(point.z) };
}

function sameBoxes(a: readonly Box[], b: readonly Box[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((box, index) => {
    const other = b[index];
    if (!other) return false;
    return (
      box.material === other.material &&
      box.x === other.x &&
      box.y === other.y &&
      box.z === other.z &&
      box.w === other.w &&
      box.h === other.h &&
      box.d === other.d
    );
  });
}

function boxBottom(box: Box): number {
  return box.y - box.h / 2;
}

/**
 * Ground-floor footprint: every box whose bottom is on the plinth band. Walls,
 * the plinth, the door and the shop glazing qualify; roofs and planters do not.
 */
function groundFloorBounds(output: AssemblyOutput) {
  const ground = output.boxes.filter((box) => boxBottom(box) <= PLATE + 0.5);
  return boundsOfBoxes(ground.length > 0 ? ground : output.boxes);
}

function measure(output: AssemblyOutput): AssemblyMeasurement {
  const bounds = output.bounds;
  const roof = boundsOfBoxes(partBoxes(output, 'roof'));
  const ground = groundFloorBounds(output);
  const walls = boundsOfBoxes([...partBoxes(output, 'core'), ...partBoxes(output, 'wing')]);
  const width = bounds.max.x - bounds.min.x;
  const depth = bounds.max.z - bounds.min.z;
  const groundWidth = ground.max.x - ground.min.x;
  const groundDepth = ground.max.z - ground.min.z;
  return {
    bounds: { min: roundPoint(bounds.min), max: roundPoint(bounds.max) },
    width: round(width),
    depth: round(depth),
    height: round(bounds.max.y - bounds.min.y),
    roof: { base: round(roof.min.y), top: round(roof.max.y) },
    groundFloor: {
      width: round(groundWidth),
      depth: round(groundDepth),
      area: round(groundWidth * groundDepth),
    },
    walls: { width: round(walls.max.x - walls.min.x), depth: round(walls.max.z - walls.min.z) },
    boxCount: output.boxes.length,
  };
}

function outwardOf(facing: SitePlacement['facing']): 1 | -1 {
  return facing === 'south' ? 1 : -1;
}

/** Every frontage box, the door and the sign stay on the same façade plane. */
function frontageFixed(output: AssemblyOutput, site: SitePlacement): boolean {
  const faceZ = site.entry.z - outwardOf(site.facing) * CAFE_FACE_INSET;
  return [...partBoxes(output, 'frontage'), ...partBoxes(output, 'entrance'), ...partBoxes(output, 'sign')].every(
    (box) => Math.abs(box.z - faceZ) <= EPSILON,
  );
}

interface Rect2 {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function rectOf(box: Box): Rect2 {
  return { x0: box.x - box.w / 2, x1: box.x + box.w / 2, z0: box.z - box.d / 2, z1: box.z + box.d / 2 };
}

/**
 * Exact union coverage for axis-aligned rectangles. Splitting at every cover
 * edge leaves cells that are wholly inside or outside each box, so testing one
 * point per cell proves (or disproves) that the target is fully covered.
 */
function unionCovers(cover: readonly Rect2[], target: Rect2): boolean {
  const xs = [target.x0, target.x1];
  const zs = [target.z0, target.z1];
  const add = (value: number, lo: number, hi: number): void => {
    if (value > lo + EPSILON && value < hi - EPSILON) xs.push(value);
  };
  const addZ = (value: number, lo: number, hi: number): void => {
    if (value > lo + EPSILON && value < hi - EPSILON) zs.push(value);
  };
  for (const rect of cover) {
    add(rect.x0, target.x0, target.x1);
    add(rect.x1, target.x0, target.x1);
    addZ(rect.z0, target.z0, target.z1);
    addZ(rect.z1, target.z0, target.z1);
  }
  xs.sort((a, b) => a - b);
  zs.sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const x0 = xs[i]!;
      const x1 = xs[i + 1]!;
      const z0 = zs[j]!;
      const z1 = zs[j + 1]!;
      if (x1 - x0 <= EPSILON || z1 - z0 <= EPSILON) continue;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const covered = cover.some(
        (rect) =>
          mx >= rect.x0 - EPSILON && mx <= rect.x1 + EPSILON && mz >= rect.z0 - EPSILON && mz <= rect.z1 + EPSILON,
      );
      if (!covered) return false;
    }
  }
  return true;
}

/** Every wall footprint is fully supported by the plinth union, rear strip included. */
function foundationSupportsWalls(output: AssemblyOutput): boolean {
  const foundation = partBoxes(output, 'foundation').map(rectOf);
  const walls = [...partBoxes(output, 'core'), ...partBoxes(output, 'wing')];
  return foundation.length > 0 && walls.length > 0 && walls.every((wall) => unionCovers(foundation, rectOf(wall)));
}

/** No glazing volume overlaps the fixed door volume. */
function frontageClearOfDoor(output: AssemblyOutput): boolean {
  const doors = partBoxes(output, 'entrance').filter((box) => box.material === 'door');
  const glass = partBoxes(output, 'frontage').filter((box) => box.material === 'glass');
  return (
    doors.length > 0 &&
    glass.length > 0 &&
    glass.every((pane) =>
      doors.every((door) => {
        const overlapX = (pane.w + door.w) / 2 - Math.abs(pane.x - door.x);
        const overlapY = (pane.h + door.h) / 2 - Math.abs(pane.y - door.y);
        const overlapZ = (pane.d + door.d) / 2 - Math.abs(pane.z - door.z);
        return overlapX <= EPSILON || overlapY <= EPSILON || overlapZ <= EPSILON;
      }),
    )
  );
}

/** The door's outer face lies exactly on the site entry line. */
function entranceOnEntryLine(output: AssemblyOutput, site: SitePlacement): boolean {
  const door = partBoxes(output, 'entrance').find((box) => box.material === 'door');
  if (!door) return false;
  const outward = outwardOf(site.facing);
  return (
    Math.abs(door.x - site.entry.x) <= EPSILON && Math.abs(door.z + outward * (door.d / 2) - site.entry.z) <= EPSILON
  );
}

/** The sign is centred on the door, above it, and sits on the frontage plane. */
function signOnFrontage(output: AssemblyOutput, site: SitePlacement): boolean {
  const sign = partBoxes(output, 'sign')[0];
  const door = partBoxes(output, 'entrance').find((box) => box.material === 'door');
  if (!sign || !door) return false;
  const faceZ = site.entry.z - outwardOf(site.facing) * CAFE_FACE_INSET;
  return (
    Math.abs(sign.x - site.entry.x) <= EPSILON &&
    Math.abs(sign.z - faceZ) <= EPSILON &&
    sign.y - sign.h / 2 >= door.y + door.h / 2 - EPSILON
  );
}

/** Both forms stay inside the resolved site envelope, so neighbors and routes are clear. */
function fitsEnvelope(output: AssemblyOutput, site: SitePlacement): boolean {
  const { x0, z0, x1, z1 } = site.footprint;
  const { min, max } = output.bounds;
  return min.x >= x0 - EPSILON && max.x <= x1 + EPSILON && min.z >= z0 - EPSILON && max.z <= z1 + EPSILON;
}

function maxWallBottom(output: AssemblyOutput): number {
  const walls = [...partBoxes(output, 'core'), ...partBoxes(output, 'wing')];
  return walls.reduce((max, box) => Math.max(max, boxBottom(box)), -Infinity);
}

function siteSummary(site: SitePlacement): AssemblyProofData['site'] {
  return {
    siteKey: site.siteKey,
    facing: site.facing,
    yaw: site.yaw,
    entry: roundPoint({ x: site.entry.x, y: 0, z: site.entry.z }),
    approach: roundPoint({ x: site.approach.x, y: PLATE, z: site.approach.z }),
    footprint: {
      x0: round(site.footprint.x0),
      z0: round(site.footprint.z0),
      x1: round(site.footprint.x1),
      z1: round(site.footprint.z1),
    },
    envelope: { width: round(site.envelopeWidth), depth: round(site.envelopeDepth) },
  };
}

function cloneState(state: ThreadStateSnapshot): ThreadStateSnapshot {
  return { ...state, reopened: [...state.reopened] };
}

interface AssembledPair {
  state: ThreadStateSnapshot;
  initial: AssemblyOutput;
  developed: AssemblyOutput;
}

/**
 * Assembles a pair while carrying one state snapshot. The snapshot is
 * deliberately not forwarded to `assemble` (the boundary has no state field);
 * `stateUnchanged` below runs this with a different snapshot so a future change
 * that wires any state field into geometry fails the proof.
 */
function assemblePair(base: Omit<AssemblyInput, 'intent'>, state: ThreadStateSnapshot): AssembledPair {
  return {
    state: cloneState(state),
    initial: assemble({ ...base, intent: 'initial' }),
    developed: assemble({ ...base, intent: 'developed' }),
  };
}

/**
 * Assembles the initial and developed forms of one building and records the
 * preserved anchors, bounds and state snapshot. Deterministic and pure.
 */
export function assembleProofData(input: AssemblyProofInput): AssemblyProofData {
  const base: Omit<AssemblyInput, 'intent'> = {
    threadId: input.threadId,
    family: input.family,
    site: input.site,
    seed: input.seed,
  };
  const primary = assemblePair(base, input.state);
  const repeat = assemblePair(base, input.state);
  const initial = primary.initial;
  const developed = primary.developed;

  // A real second assembly under a deliberately different snapshot. It must
  // produce the same geometry and anchors; only the carried snapshot differs.
  const changedState: ThreadStateSnapshot = {
    ...input.state,
    title: `${input.state.title} (state probe)`,
    district: `${input.state.district} (state probe)`,
    entryCount: input.state.entryCount + 1,
    reopened: [...input.state.reopened, input.state.reopened.length + 1],
    beacon: !input.state.beacon,
  };
  const stateControl = assemblePair(base, changedState);
  const stateChanged = JSON.stringify(changedState) !== JSON.stringify(cloneState(input.state));
  const stateUnchanged =
    stateChanged &&
    JSON.stringify(stateControl.state) === JSON.stringify(changedState) &&
    outputsEqual(initial, stateControl.initial) &&
    outputsEqual(developed, stateControl.developed);

  const initialMeasure = measure(initial);
  const developedMeasure = measure(developed);
  const wallWidthDelta = developedMeasure.walls.width - initialMeasure.walls.width;
  const state = primary.state;

  const initialFoundation = partBoxes(initial, 'foundation');
  const developedFoundation = partBoxes(developed, 'foundation');
  const keepsFoundationCore =
    initialFoundation.length > 0 &&
    sameBoxes(initialFoundation, developedFoundation.slice(0, initialFoundation.length));

  const entryOnLine = entranceOnEntryLine(initial, input.site) && entranceOnEntryLine(developed, input.site);
  const signStable = signOnFrontage(initial, input.site) && signOnFrontage(developed, input.site);
  const fit = fitsEnvelope(initial, input.site) && fitsEnvelope(developed, input.site);

  const invariants: AssemblyProofInvariants = {
    sameThreadId: initial.threadId === developed.threadId,
    sameFamily: initial.family === developed.family,
    sameSiteKey: initial.siteKey === developed.siteKey,
    sameFacing: initial.facing === developed.facing,
    sameEntryAnchor: samePoint(initial.anchors.entry, developed.anchors.entry),
    sameApproachAnchor: samePoint(initial.anchors.approach, developed.anchors.approach),
    sameSignAnchor: sameSignAnchor(initial, developed),
    keepsFoundationCore,
    sameEntranceBoxes: sameBoxes(partBoxes(initial, 'entrance'), partBoxes(developed, 'entrance')),
    entranceOnEntryLine: entryOnLine,
    signOnFrontage: signStable,
    frontageFixed: frontageFixed(initial, input.site) && frontageFixed(developed, input.site),
    frontageClearOfDoor: frontageClearOfDoor(initial) && frontageClearOfDoor(developed),
    foundationSupportsWalls: foundationSupportsWalls(initial) && foundationSupportsWalls(developed),
    bothFitEnvelope: fit,
    horizontalGrowth: wallWidthDelta >= 0.5 && developedMeasure.walls.width > initialMeasure.walls.width,
    notSecondStorey: maxWallBottom(developed) < PLATE + 0.6,
    stateUnchanged,
    widthDelta: round(developedMeasure.width - initialMeasure.width),
    wallWidthDelta: round(wallWidthDelta),
    depthDelta: round(developedMeasure.depth - initialMeasure.depth),
    heightDelta: round(developedMeasure.height - initialMeasure.height),
  };

  return {
    schema: PROOF_SCHEMA,
    scene: PROOF_SCENE,
    note:
      'Review-only assembly proof through the B boundary. The developed intent is not stored, bound to notes, ' +
      'or exposed as a user control; the thread-state snapshot is constant.',
    threadId: input.threadId,
    family: input.family,
    seed: input.seed,
    site: siteSummary(input.site),
    state,
    initial,
    developed,
    comparison: {
      initial: initialMeasure,
      developed: developedMeasure,
      delta: {
        width: round(developedMeasure.width - initialMeasure.width),
        wallWidth: round(wallWidthDelta),
        depth: round(developedMeasure.depth - initialMeasure.depth),
        height: round(developedMeasure.height - initialMeasure.height),
        roofTop: round(developedMeasure.roof.top - initialMeasure.roof.top),
        groundFloorArea: round(developedMeasure.groundFloor.area - initialMeasure.groundFloor.area),
        boxCount: developedMeasure.boxCount - initialMeasure.boxCount,
      },
    },
    invariants,
    repeatable: outputsEqual(initial, repeat.initial) && outputsEqual(developed, repeat.developed),
  };
}

function samePoint(a: AssemblyPoint, b: AssemblyPoint): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function sameSignAnchor(a: AssemblyOutput, b: AssemblyOutput): boolean {
  return (
    samePoint(a.anchors.sign, b.anchors.sign) &&
    a.anchors.sign.w === b.anchors.sign.w &&
    a.anchors.sign.h === b.anchors.sign.h
  );
}

function outputsEqual(a: AssemblyOutput, b: AssemblyOutput): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The review-only Growth_Proof state: one café at the approved site, both intents. */
export const PROOF_STATE: ThreadStateSnapshot = {
  threadId: PROOF_THREAD,
  title: PROOF_TITLE,
  district: PROOF_DISTRICT,
  entryCount: 1,
  reopened: [],
  beacon: false,
};

/** Builds the Task 5.1 café proof at the approved `[0, 0]` site. */
export function buildAssemblyProof(lot: readonly [number, number] = PROOF_LOT): AssemblyProofData {
  const site = siteForLot([lot[0], lot[1]]);
  return assembleProofData({
    threadId: PROOF_THREAD,
    family: 'cafe',
    site: placementForSite(site),
    seed: PROOF_SEED,
    state: PROOF_STATE,
  });
}
