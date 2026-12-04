/**
 * C2 canal and railway meshes for the production district.
 *
 * Water is the C2 `water` material, banks/coping/bridges the C2 `stone` family,
 * and the elevated railway is stone/asphalt ambient massing with no train. Both
 * are built from the production plan, never from the legacy place builders, and
 * stay east/north of the café frontage so the gameplay frame is never crossed.
 *
 * The canal is one continuous ribbon: water and banks are joined with mitred
 * cross-sections through the gentle change of direction, and each declared
 * bridge is a real deck with a coping/balustrade, lit stone abutments, a dark
 * arched portal recess and ramps that meet the road approaches. The passage
 * between the two portal planes stays open, so water runs under the deck.
 * Bridge `at` is a fraction of the total centreline length (the same semantics
 * the plan tests use), never a segment index.
 *
 * Crossing detail is opt-in. `buildCanal(plan)` keeps the pre-detail geometry
 * byte-for-byte so comparison sources and existing evidence are unchanged;
 * `buildCanal(plan, { crossingDetail: true })` adds the waterline base course
 * and the dressed stone-arch portal trim. The production scene owner opts in
 * only for the integrated source (a later, separate integration change).
 *
 * Pure `BuiltMesh[]`, no PlayCanvas.
 */
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';
import { PLATE } from '../../layout';

/**
 * Lowest water plane the plan may request: a sunken channel whose quay wall
 * still clears the scene apron. The plan's own level is honoured above this.
 */
const WATER_FLOOR = PLATE - 1.35;
/** Top of the stone bank, a low quay edge above the promenade. */
const BANK_TOP = PLATE + 0.12;
const DECK_THICKNESS = 0.08;
/** Deck overshoot onto each bank so the deck visibly rests on the stone. */
const DECK_LIP = 0.15;
/** Length of the sloping ramp from the deck crown to the street paving. */
const RAMP_LENGTH = 1;
const RAMP_FOOT = PLATE + 0.02;
const ARCH_SEGMENTS = 6;
/** Coping band and balustrade above the deck: coping, posts and a top rail. */
const COPING_HEIGHT = 0.07;
const COPING_WIDTH = 0.24;
const PARAPET_HEIGHT = 0.5;
const PARAPET_RAIL = 0.09;
const PARAPET_POST = PARAPET_HEIGHT - COPING_HEIGHT - PARAPET_RAIL;
const PARAPET_POSTS = 7;

/**
 * Waterline base course on both inner quay walls. A shallow stone lip just
 * above the water plane gives the sunken channel a readable edge and carries
 * through the crossings, so the opening reads as a passage rather than a void.
 */
const PLINTH_DEPTH = 0.03;
const PLINTH_HEIGHT = 0.18;

/**
 * Crossing trim: a dressed stone edge around a `stone-arch` portal. The trim is
 * decorative only and keyed to the declared bridge kind, so a plan that does
 * not request a stone arch keeps the plain opening. It sits on or outside the
 * portal planes and never enters the open channel between them.
 */
const TRIM_PROUD = 0.05;
const TRIM_JOINT = 0.014;
const IMPOST_HEIGHT = 0.26;
const IMPOST_WIDTH = 0.3;
const JAMB_WIDTH = 0.14;
const KEYSTONE_WIDTH = 0.18;
const KEYSTONE_HEIGHT = 0.1;

/**
 * East-bank quay arcade. Authored in the outer composer's local frame (the
 * scene lifts that group by `PLATE`); local 0 is the paving plate and local
 * 0.12 is the bank/coping top. It is emitted only at the west face of the
 * authored east-bank fabric blocks and never crosses the channel, a crossing
 * or a street outlet. `buildCanal` does not call it; the outer composer owns
 * the integration decision.
 */
const EAST_BANK_PREFIX = 'east-bank-fabric';
const EAST_BANK_LOCAL_BASE = 0;
const EAST_BANK_END_INSET = 0.25;
const EAST_BANK_PLINTH = 1.35;
const EAST_BANK_COPING = 0.08;
const EAST_BANK_BAY_SPRING = 1.5;
const EAST_BANK_BAY_CROWN = 2.55;
const EAST_BANK_LINTEL = 0.2;
const EAST_BANK_DEPTH = 0.12;
const EAST_BANK_PIER = 0.26;
const EAST_BANK_PIER_DEPTH = 0.16;
const EAST_BANK_LINTEL_DEPTH = 0.14;
const EAST_BANK_RECESS = 0.008;
const EAST_BANK_BAY_TARGET = 2.2;
const EAST_BANK_ARCH_FACETS = 4;
/**
 * Protected-route gate. The candidate must leave at least this much paving
 * between the widest bank face and its own front; the east-bank block at z
 * -12.55..-4.25 bows to a 0.74 m pinch, so that block is skipped whole.
 */
const EAST_BANK_MIN_TOWPATH = 0.8;

/** East bank outer face at a plan z, interpolated on the centreline. */
function bankOuterAtZ(plan: PlacePlan, z: number): number {
  const points = plan.canal.points;
  const widths = plan.canal.widths;
  if (points.length === 0) return 0;
  const fallback = widths[0] ?? 3.2;
  const halfBetween = (index: number): number => ((widths[index] ?? fallback) + (widths[index + 1] ?? fallback)) / 4;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (z >= a.z && z <= b.z) {
      const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
      return a.x + (b.x - a.x) * t + halfBetween(i) + plan.canal.bankWidth;
    }
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (z < first.z) return first.x + (widths[0] ?? fallback) / 2 + plan.canal.bankWidth;
  return last.x + (widths[widths.length - 1] ?? fallback) / 2 + plan.canal.bankWidth;
}

/**
 * Smallest paved gap between the east bank and the candidate front over a block
 * interval. Endpoints plus every interior station bound the piecewise-linear
 * bank line.
 */
function minEastBankClearance(plan: PlacePlan, z0: number, z1: number, face: number, protrusion: number): number {
  let outer = Math.max(bankOuterAtZ(plan, z0), bankOuterAtZ(plan, z1));
  for (const section of canalSections(plan)) {
    if (section.z >= z0 && section.z <= z1) {
      outer = Math.max(outer, section.x + section.half + plan.canal.bankWidth);
    }
  }
  return face - protrusion - outer;
}

interface CanalSection {
  x: number;
  z: number;
  /** Unit tangent, roughly +z (south). */
  tx: number;
  tz: number;
  /** Unit right normal, roughly +x (east). */
  nx: number;
  nz: number;
  /** Half water width in the section plane. */
  half: number;
  /** Mitre scale so both adjoining offset edges keep their perpendicular width. */
  miter: number;
  /** Distance from the north end of the centreline. */
  s: number;
}

interface Point2 {
  x: number;
  z: number;
}

/** The subset of a declared bridge the mesh builder needs. */
interface BridgeSpec {
  at: number;
  width: number;
  deckY: number;
  /** Present on the plan bridge; the dressed trim opts in per kind. */
  kind?: 'stone-arch' | 'iron' | 'timber';
}

function unit(x: number, z: number): Point2 {
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

function difference(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function crossProduct(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dotProduct(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Emit a quad whose supplied corner order already agrees with `expected`.
 *
 * The shared `MeshBuilder` flips a triangle's winding when the input winding
 * opposes `expected`, but keeps the vertex normals it was handed. `quad`
 * derives one normal from the original corner order, so a flipped face would
 * keep a normal pointing away from its geometry. Canal surfaces therefore
 * orient their own corners first: reversing a planar quad changes no position,
 * only the order the builder reads, so winding and vertex normal agree.
 */
function facingQuad(
  builder: MeshBuilder,
  key: MaterialKey,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  expected: Vec3,
): void {
  const face = crossProduct(difference(p1, p0), difference(p2, p0));
  if (dotProduct(face, expected) < 0) {
    builder.quad(key, p0, p3, p2, p1, expected);
  } else {
    builder.quad(key, p0, p1, p2, p3, expected);
  }
}

function direction(a: Point2, b: Point2): Point2 {
  return unit(b.x - a.x, b.z - a.z);
}

/** Cross-sections at every centreline point, mitred at the joints. */
export function canalSections(plan: PlacePlan): CanalSection[] {
  const points = plan.canal.points;
  const count = points.length;
  if (count < 2) return [];
  const widths = plan.canal.widths;
  const fallback = widths[0] ?? 3.2;
  const halfAt = (index: number): number => {
    if (index <= 0) return (widths[0] ?? fallback) / 2;
    if (index >= count - 1) return (widths[count - 2] ?? fallback) / 2;
    return ((widths[index - 1] ?? fallback) + (widths[index] ?? fallback)) / 4;
  };

  const out: CanalSection[] = [];
  let s = 0;
  for (let i = 0; i < count; i++) {
    const point = points[i]!;
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(count - 1, i + 1)]!;
    let tangent: Point2;
    if (i === 0) tangent = direction(point, next);
    else if (i === count - 1) tangent = direction(prev, point);
    else {
      const incoming = direction(prev, point);
      const outgoing = direction(point, next);
      tangent = unit(incoming.x + outgoing.x, incoming.z + outgoing.z);
    }
    const normal = { x: tangent.z, z: -tangent.x };
    let miter = 1;
    if (i < count - 1) {
      const outgoing = direction(point, next);
      const outgoingNormal = { x: outgoing.z, z: -outgoing.x };
      const dot = normal.x * outgoingNormal.x + normal.z * outgoingNormal.z;
      miter = 1 / Math.max(0.5, dot);
    }
    if (i > 0) {
      const previous = points[i - 1]!;
      s += Math.hypot(point.x - previous.x, point.z - previous.z);
    }
    out.push({
      x: point.x,
      z: point.z,
      tx: tangent.x,
      tz: tangent.z,
      nx: normal.x,
      nz: normal.z,
      half: halfAt(i),
      miter,
      s,
    });
  }
  return out;
}

function totalLength(sections: readonly CanalSection[]): number {
  return sections[sections.length - 1]?.s ?? 0;
}

function offset(section: CanalSection, distance: number, y: number): Vec3 {
  const scale = distance * section.miter;
  return [section.x + section.nx * scale, y, section.z + section.nz * scale];
}

function frameAt(sections: readonly CanalSection[], fraction: number): CanalSection | undefined {
  if (sections.length === 0) return undefined;
  const total = totalLength(sections);
  const distance = Math.min(Math.max(fraction, 0), 1) * total;
  let index = 0;
  for (let i = 0; i + 1 < sections.length; i++) {
    if (sections[i + 1]!.s >= distance) {
      index = i;
      break;
    }
    index = i + 1;
  }
  const a = sections[index]!;
  const b = sections[Math.min(index + 1, sections.length - 1)]!;
  const span = b.s - a.s;
  const t = span > 1e-9 ? (distance - a.s) / span : 0;
  const tangent = unit(a.tx + (b.tx - a.tx) * t, a.tz + (b.tz - a.tz) * t);
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    tx: tangent.x,
    tz: tangent.z,
    nx: tangent.z,
    nz: -tangent.x,
    half: a.half + (b.half - a.half) * t,
    miter: 1,
    s: distance,
  };
}

/**
 * The centreline frame at a bridge's declared fraction. Exported so focused
 * tests can compare the emitted deck against the same independent arc-length
 * definition the plan documents.
 */
export function canalBridgeFrame(plan: PlacePlan, bridge: BridgeSpec): CanalSection | undefined {
  return frameAt(canalSections(plan), bridge.at);
}

function bake(builder: MeshBuilder): BuiltMesh[] {
  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/** Horizontal ribbon between two sections at a constant height. */
function ribbon(
  builder: MeshBuilder,
  a: CanalSection,
  b: CanalSection,
  innerA: number,
  innerB: number,
  outerA: number,
  outerB: number,
  y: number,
): void {
  facingQuad(
    builder,
    'stone',
    offset(a, outerA, y),
    offset(a, innerA, y),
    offset(b, innerB, y),
    offset(b, outerB, y),
    [0, 1, 0],
  );
}

/** A vertical face at one offset between two sections. */
function wall(
  builder: MeshBuilder,
  a: CanalSection,
  b: CanalSection,
  distanceA: number,
  distanceB: number,
  y0: number,
  y1: number,
  expected: Vec3,
): void {
  facingQuad(
    builder,
    'stone',
    offset(a, distanceA, y0),
    offset(b, distanceB, y0),
    offset(b, distanceB, y1),
    offset(a, distanceA, y1),
    expected,
  );
}

function addBank(stone: MeshBuilder, plan: PlacePlan, sections: readonly CanalSection[], waterY: number): void {
  const bankWidth = plan.canal.bankWidth;
  const coping = 0.16;
  const copingTop = BANK_TOP + 0.03;
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i]!;
    const b = sections[i + 1]!;
    const normal: Vec3 = [a.nx, 0, a.nz];
    // West (-normal) and east (+normal) bank tops, inner walls and outer faces.
    for (const side of [-1, 1] as const) {
      const innerA = side * a.half;
      const innerB = side * b.half;
      const outerA = side * (a.half + bankWidth);
      const outerB = side * (b.half + bankWidth);
      ribbon(stone, a, b, innerA, innerB, outerA, outerB, BANK_TOP);
      wall(stone, a, b, innerA, innerB, waterY, BANK_TOP, side === -1 ? normal : [-normal[0], 0, -normal[2]]);
      wall(stone, a, b, outerA, outerB, PLATE, BANK_TOP, side === -1 ? [-normal[0], 0, -normal[2]] : normal);
      // Low coping strip on the water edge, extending away from the water.
      ribbon(stone, a, b, innerA, innerB, innerA + side * coping, innerB + side * coping, copingTop);
      wall(stone, a, b, innerA, innerB, BANK_TOP, copingTop, side === -1 ? normal : [-normal[0], 0, -normal[2]]);
    }
  }
}

/**
 * Shallow stone base course along both inner quay walls, just above the water
 * plane. It runs the whole channel, including under the decks, so the water
 * edge reads continuously through a crossing instead of dissolving into a dark
 * opening. The lip projects only 3 cm and never dips below the water plane.
 */
function addWaterlinePlinth(stone: MeshBuilder, sections: readonly CanalSection[], waterY: number): void {
  const top = waterY + PLINTH_HEIGHT;
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i]!;
    const b = sections[i + 1]!;
    for (const side of [-1, 1] as const) {
      const lipA = side * (a.half - PLINTH_DEPTH);
      const lipB = side * (b.half - PLINTH_DEPTH);
      // Water-facing vertical face at the lip, then the horizontal shelf back
      // to the quay wall. Both point away from the stone mass.
      facingQuad(
        stone,
        'stone',
        offset(a, lipA, waterY),
        offset(b, lipB, waterY),
        offset(b, lipB, top),
        offset(a, lipA, top),
        side === -1 ? [a.nx, 0, a.nz] : [-a.nx, 0, -a.nz],
      );
      facingQuad(
        stone,
        'stone',
        offset(a, lipA, top),
        offset(b, lipB, top),
        offset(b, side * b.half, top),
        offset(a, side * a.half, top),
        [0, 1, 0],
      );
    }
  }
}

function archHeight(half: number, spring: number, crown: number, across: number): number {
  const t = Math.min(1, Math.abs(across) / Math.max(half, 1e-6));
  return spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - t * t));
}

/**
 * Dressed stone detail on a `stone-arch` portal: voussoir joints on the arch
 * ring, springing imposts, quoin jambs and a keystone. Everything is anchored
 * on or outside the portal plane, so the open passage and its clearance are
 * unchanged; a bridge of another kind gets no trim.
 */
function addCrossingTrim(stone: MeshBuilder, bridge: BridgeSpec, frame: CanalSection, waterY: number): void {
  if (bridge.kind !== 'stone-arch') return;
  const spring = waterY + 0.06;
  const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
  const deckBottom = deckTop - DECK_THICKNESS;
  const normal: Vec3 = [frame.nx, 0, frame.nz];
  const tangent: Vec3 = [frame.tx, 0, frame.tz];
  const at = (across: number, along: number, y: number): Vec3 => [
    frame.x + frame.nx * across + frame.tx * along,
    y,
    frame.z + frame.nz * across + frame.tz * along,
  ];

  for (const face of [-1, 1] as const) {
    const faceNormal: Vec3 = [frame.tx * face, 0, frame.tz * face];
    const portal = face * (bridge.width / 2);
    const proudCentre = face * (bridge.width / 2 + TRIM_PROUD / 2);

    // Voussoir joints split the stone arch ring into readable blocks. The ring
    // is flush at the portal plane; the joints sit 4 mm proud so they do not
    // z-fight with it.
    for (let k = 1; k < ARCH_SEGMENTS; k++) {
      const across = -frame.half + (2 * frame.half * k) / ARCH_SEGMENTS;
      const y0 = archHeight(frame.half, spring, deckBottom - 0.01, across) + 0.012;
      const y1 = deckBottom - 0.006;
      if (y1 - y0 < 0.015) continue;
      const joint = TRIM_JOINT / 2;
      facingQuad(
        stone,
        'asphalt',
        at(across - joint, portal + face * 0.004, y0),
        at(across + joint, portal + face * 0.004, y0),
        at(across + joint, portal + face * 0.004, y1),
        at(across - joint, portal + face * 0.004, y1),
        faceNormal,
      );
    }

    for (const side of [-1, 1] as const) {
      // Springing impost: a stone block on the quay wall where the arch leaves
      // the water edge.
      stone.orientedBox(
        'stone',
        at(side * (frame.half + 0.12), proudCentre, waterY + IMPOST_HEIGHT / 2),
        [IMPOST_WIDTH, IMPOST_HEIGHT, TRIM_PROUD],
        normal,
        [0, 1, 0],
        tangent,
      );
      // Quoin jamb up the opening edge, above the paving.
      stone.orientedBox(
        'stone',
        at(side * (frame.half + JAMB_WIDTH / 2), proudCentre, (PLATE + deckBottom) / 2),
        [JAMB_WIDTH, deckBottom - PLATE, TRIM_PROUD],
        normal,
        [0, 1, 0],
        tangent,
      );
    }

    // Keystone at the crown, carrying the arch into the deck edge.
    stone.orientedBox(
      'stone',
      at(0, proudCentre, deckBottom - KEYSTONE_HEIGHT / 2 - 0.012),
      [KEYSTONE_WIDTH, KEYSTONE_HEIGHT, TRIM_PROUD],
      normal,
      [0, 1, 0],
      tangent,
    );
  }
}

function addBridge(stone: MeshBuilder, plan: PlacePlan, bridge: BridgeSpec, frame: CanalSection, waterY: number): void {
  const bankHalf = frame.half + plan.canal.bankWidth;
  const deckHalf = bankHalf + DECK_LIP;
  const deckTop = Math.max(bridge.deckY, PLATE + 0.18);
  const deckBottom = deckTop - DECK_THICKNESS;
  const width = bridge.width;
  const normal: Vec3 = [frame.nx, 0, frame.nz];
  const tangent: Vec3 = [frame.tx, 0, frame.tz];
  const at = (across: number, along: number, y: number): Vec3 => [
    frame.x + frame.nx * across + frame.tx * along,
    y,
    frame.z + frame.nz * across + frame.tz * along,
  ];

  // Deck slab keeps its footprint and the pinned crown height.
  stone.orientedBox(
    'stone',
    [frame.x, deckTop - DECK_THICKNESS / 2, frame.z],
    [deckHalf * 2, DECK_THICKNESS, width],
    normal,
    [0, 1, 0],
    tangent,
  );

  const spring = waterY + 0.06;
  // Hairline of stone above the crown keeps the arch band off zero area.
  const crown = deckBottom - 0.01;

  // Portal planes: a lit stone abutment over each bank closes the former unlit
  // void beside the deck, a stone arch ring spans above the opening, and a dark
  // asphalt recess fills the arch below it. The recess lies on the portal plane
  // only, so the passage between the two portals stays open and the channel is
  // never blocked under the deck.
  for (const face of [-1, 1] as const) {
    const along = face * (width / 2);
    const faceNormal: Vec3 = [frame.tx * face, 0, frame.tz * face];
    for (const side of [-1, 1] as const) {
      facingQuad(
        stone,
        'stone',
        at(side * frame.half, along, PLATE),
        at(side * deckHalf, along, PLATE),
        at(side * deckHalf, along, deckBottom),
        at(side * frame.half, along, deckBottom),
        faceNormal,
      );
    }
    for (let k = 0; k < ARCH_SEGMENTS; k++) {
      const across0 = -frame.half + (2 * frame.half * k) / ARCH_SEGMENTS;
      const across1 = -frame.half + (2 * frame.half * (k + 1)) / ARCH_SEGMENTS;
      const y0 = archHeight(frame.half, spring, crown, across0);
      const y1 = archHeight(frame.half, spring, crown, across1);
      facingQuad(
        stone,
        'stone',
        at(across0, along, y0),
        at(across1, along, y1),
        at(across1, along, deckBottom),
        at(across0, along, deckBottom),
        faceNormal,
      );
      facingQuad(
        stone,
        'asphalt',
        at(across0, along, waterY),
        at(across1, along, waterY),
        at(across1, along, y1),
        at(across0, along, y0),
        faceNormal,
      );
    }
  }

  // Lateral fascia down each deck edge closes the slot between the bank top and
  // the deck underside, so it never shows as an unlit black notch from the bank.
  for (const side of [-1, 1] as const) {
    const across = side * deckHalf;
    const faceNormal: Vec3 = [frame.nx * side, 0, frame.nz * side];
    facingQuad(
      stone,
      'stone',
      at(across, -width / 2, BANK_TOP),
      at(across, width / 2, BANK_TOP),
      at(across, width / 2, deckBottom),
      at(across, -width / 2, deckBottom),
      faceNormal,
    );
  }

  // Coping band, posts and a continuous top rail along both deck edges.
  for (const side of [-1, 1] as const) {
    const along = side * (width / 2 - COPING_WIDTH / 2);
    stone.orientedBox(
      'stone',
      at(0, along, deckTop + COPING_HEIGHT / 2),
      [deckHalf * 2, COPING_HEIGHT, COPING_WIDTH],
      normal,
      [0, 1, 0],
      tangent,
    );
    for (let post = 0; post < PARAPET_POSTS; post++) {
      const across = -deckHalf + (2 * deckHalf * post) / (PARAPET_POSTS - 1);
      stone.orientedBox(
        'stone',
        at(across, along, deckTop + COPING_HEIGHT + PARAPET_POST / 2),
        [0.09, PARAPET_POST, 0.1],
        normal,
        [0, 1, 0],
        tangent,
      );
    }
    stone.orientedBox(
      'stone',
      at(0, along, deckTop + COPING_HEIGHT + PARAPET_POST + PARAPET_RAIL / 2),
      [deckHalf * 2, PARAPET_RAIL, 0.12],
      normal,
      [0, 1, 0],
      tangent,
    );
  }

  // Sloping ramps join the deck crown to the street paving on both approaches.
  for (const side of [-1, 1] as const) {
    const inner = side * deckHalf;
    const outer = side * (deckHalf + RAMP_LENGTH);
    facingQuad(
      stone,
      'stone',
      at(inner, -width / 2, deckTop),
      at(inner, width / 2, deckTop),
      at(outer, width / 2, RAMP_FOOT),
      at(outer, -width / 2, RAMP_FOOT),
      [0, 1, 0],
    );
    for (const face of [-1, 1] as const) {
      facingQuad(
        stone,
        'stone',
        at(inner, face * (width / 2), PLATE),
        at(outer, face * (width / 2), PLATE),
        at(outer, face * (width / 2), RAMP_FOOT),
        at(inner, face * (width / 2), deckTop),
        [frame.tx * face, 0, frame.tz * face],
      );
    }
  }
}

/**
 * Optional canal detailing. Omitted or `false` keeps the pre-detail geometry
 * used by comparison sources; the integrated production source can opt in
 * without changing the shared bank, water or crossing contracts.
 */
export interface CanalOptions {
  /** Waterline base course and dressed stone-arch portal trim. Default false. */
  crossingDetail?: boolean;
}

/**
 * Water ribbon, stone banks/coping and arched bridge decks with joined ramps.
 * `stone` and `water` are material keys; the scene resolves them to the C2
 * `stone`/`water` materials. The crossing detail is opt-in so the default
 * output stays byte-identical to the reviewed comparison geometry.
 */
export function buildCanal(plan: PlacePlan, options: CanalOptions = {}): { stone: BuiltMesh[]; water: BuiltMesh[] } {
  const crossingDetail = options.crossingDetail === true;
  const stone = new MeshBuilder();
  const water = new MeshBuilder();
  const sections = canalSections(plan);
  if (sections.length === 0) return { stone: [], water: [] };

  const waterY = Math.max(plan.canal.waterY, WATER_FLOOR);

  // Joined water and bank ribbons: every joint is mitred, so a bend never
  // leaves a wedge gap or a doubled cross-section.
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i]!;
    const b = sections[i + 1]!;
    facingQuad(
      water,
      'water',
      offset(a, -a.half, waterY),
      offset(b, -b.half, waterY),
      offset(b, b.half, waterY),
      offset(a, a.half, waterY),
      [0, 1, 0],
    );
  }
  addBank(stone, plan, sections, waterY);
  if (crossingDetail) addWaterlinePlinth(stone, sections, waterY);

  // Both crossings are placed by normalized total centreline distance.
  for (const bridge of plan.canal.bridges.slice(0, 2)) {
    const frame = frameAt(sections, bridge.at);
    if (frame) {
      addBridge(stone, plan, bridge, frame, waterY);
      if (crossingDetail) addCrossingTrim(stone, bridge, frame, waterY);
    }
  }

  return { stone: bake(stone), water: bake(water) };
}

/** Low stone piers, deck and retaining wall. No train simulation. */
export function buildRailway(plan: PlacePlan): BuiltMesh[] {
  const builder = new MeshBuilder();
  const points = plan.railway.points;
  if (points.length < 2) return [];
  const deckY = plan.railway.deckY;
  const width = plan.railway.width;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (!(length > 0)) continue;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const deckThick = 0.42;
    builder.box('stone', [mx, deckY - deckThick / 2, mz], [length + 0.02, deckThick, width]);
    // Parapets.
    for (const side of [-1, 1]) {
      builder.box('stone', [mx, deckY + 0.2, mz + side * (width / 2 - 0.08)], [length, 0.4, 0.12]);
    }
    // One pier per span, well inside the deck.
    if (i % 2 === 0) {
      const top = deckY - deckThick;
      builder.box('stone', [mx, top / 2, mz], [0.9, top, width * 0.7]);
    }
    // Retaining wall on the south edge, kept short so it stays ambient.
    if (plan.railway.wallHeight > 0) {
      builder.box(
        'asphalt',
        [mx, plan.railway.wallHeight / 2, mz + width / 2 + 0.3],
        [length, plan.railway.wallHeight, 0.3],
      );
    }
  }
  return bake(builder);
}

/**
 * Standalone, geometry-only east-bank quay arcade for the outer composer.
 *
 * Adds a low dressed stone base and arched bays to the water-facing west face
 * of the authored `east-bank-fabric` blocks, tying those masses to the east
 * towpath and continuing the canal frontage without moving the bank, the
 * crossings, the street outlets or the towpath route. It is deterministic, uses
 * only `stone`/`asphalt`, and is authored in the outer composer's local y frame
 * (the scene lifts that group by `PLATE`; local 0 is the paving plate). A block
 * is skipped whole when its own bank bow would leave less than
 * `EAST_BANK_MIN_TOWPATH` of protected paving in front of the candidate.
 *
 * NOT attached to `buildCanal`. The outer composer takes the integration
 * decision after checking the occupied context; an unverified call site stays
 * absent rather than changing the shipped canal.
 */
export function emitEastBankContinuation(builder: MeshBuilder, plan: PlacePlan): void {
  const baseTop = EAST_BANK_LOCAL_BASE + EAST_BANK_PLINTH;
  const copingTop = baseTop + EAST_BANK_COPING;
  const lintelTop = EAST_BANK_BAY_CROWN + EAST_BANK_LINTEL;

  for (const spec of plan.background) {
    if (!spec.id.startsWith(EAST_BANK_PREFIX)) continue;
    const face = spec.x - spec.width / 2;
    const start = spec.z - spec.depth / 2 + EAST_BANK_END_INSET;
    const end = spec.z + spec.depth / 2 - EAST_BANK_END_INSET;
    const length = end - start;
    if (length < 1.6) continue;
    const protrusion = Math.max(EAST_BANK_DEPTH + 0.04, EAST_BANK_PIER_DEPTH, EAST_BANK_LINTEL_DEPTH);
    if (minEastBankClearance(plan, start, end, face, protrusion) < EAST_BANK_MIN_TOWPATH) {
      continue;
    }
    const mid = (start + end) / 2;

    // Continuous quay base with a coping lip.
    builder.box(
      'stone',
      [face - EAST_BANK_DEPTH / 2, (EAST_BANK_LOCAL_BASE + baseTop) / 2, mid],
      [EAST_BANK_DEPTH, EAST_BANK_PLINTH, length],
    );
    builder.box(
      'stone',
      [face - (EAST_BANK_DEPTH + 0.04) / 2, (baseTop + copingTop) / 2, mid],
      [EAST_BANK_DEPTH + 0.04, EAST_BANK_COPING, length + 0.04],
    );

    // Lintel band that ties the bay heads together; piers divide the bays.
    builder.box(
      'stone',
      [face - EAST_BANK_LINTEL_DEPTH / 2, (EAST_BANK_BAY_CROWN + lintelTop) / 2, mid],
      [EAST_BANK_LINTEL_DEPTH, EAST_BANK_LINTEL, length],
    );

    const bays = Math.max(1, Math.round(length / EAST_BANK_BAY_TARGET));
    const pitch = length / bays;
    for (let bay = 0; bay <= bays; bay++) {
      const z = start + bay * pitch;
      // Keep end piers fully inside the block so they never lean into an outlet.
      const centre = bay === 0 ? z + EAST_BANK_PIER / 2 : bay === bays ? z - EAST_BANK_PIER / 2 : z;
      builder.box(
        'stone',
        [face - EAST_BANK_PIER_DEPTH / 2, (baseTop + lintelTop) / 2, centre],
        [EAST_BANK_PIER_DEPTH, lintelTop - baseTop, EAST_BANK_PIER],
      );
    }

    for (let bay = 0; bay < bays; bay++) {
      const left = start + bay * pitch + (bay === 0 ? EAST_BANK_PIER : EAST_BANK_PIER / 2);
      const right = start + (bay + 1) * pitch - (bay === bays - 1 ? EAST_BANK_PIER : EAST_BANK_PIER / 2);
      const width = right - left;
      if (width <= 0.3) continue;
      const centre = (left + right) / 2;
      const half = width / 2;
      for (let facet = 0; facet < EAST_BANK_ARCH_FACETS; facet++) {
        const u0 = -1 + (2 * facet) / EAST_BANK_ARCH_FACETS;
        const u1 = -1 + (2 * (facet + 1)) / EAST_BANK_ARCH_FACETS;
        const y0 =
          EAST_BANK_BAY_CROWN - (EAST_BANK_BAY_CROWN - EAST_BANK_BAY_SPRING) * Math.sqrt(Math.max(0, 1 - u0 * u0));
        const y1 =
          EAST_BANK_BAY_CROWN - (EAST_BANK_BAY_CROWN - EAST_BANK_BAY_SPRING) * Math.sqrt(Math.max(0, 1 - u1 * u1));
        const z0 = centre + half * u0;
        const z1 = centre + half * u1;
        builder.quad(
          'asphalt',
          [face - EAST_BANK_RECESS, EAST_BANK_BAY_SPRING, z0],
          [face - EAST_BANK_RECESS, EAST_BANK_BAY_SPRING, z1],
          [face - EAST_BANK_RECESS, y1, z1],
          [face - EAST_BANK_RECESS, y0, z0],
          [-1, 0, 0],
        );
      }
    }
  }
}

/** Material keys used by both builders, for the scene resolver. */
export const CANAL_KEYS: readonly MaterialKey[] = ['stone', 'water', 'asphalt'];
