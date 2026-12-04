/**
 * Nocity Tower: the production skyline landmark.
 *
 * This is one authored asset built from the shared `BuildingSpec` and
 * `MeshBuilder` vocabulary. It deliberately has no district position: the
 * caller supplies the footprint anchor, facing and height envelope, and the
 * existing production seam can place the result later.
 *
 * The tower reads from any approach because every stage carries four-face
 * detail: a wrapped plinth with continuous corner buttresses and a dark-lined
 * arched entrance, a windowed shaft with real recessed openings and central
 * pilasters, a projecting railed gallery, a lit vertical sign band on the front
 * (lit slots on the other faces), three diminishing crown tiers with pinnacles,
 * and a contained lantern. There is no note-status beam: the lantern is
 * enclosed by columns and a roof.
 *
 * Local space follows the kit contract: origin at the front-centre of the
 * footprint on local ground, `+x` east, `+y` up, front face at `z = 0`, body
 * toward `z = -depth`. Geometry is emitted into a `KitBuilder`; `buildLandmark`
 * bakes it into world-space `BuiltMesh` records with the normal `localPose`.
 */

import type { ProtectedVolume } from '../../cameraClearance';
import type { BuiltMesh } from '../contract';
import type { BuildingSpec, BuiltBuilding, KitBuilder, KitContext, MaterialKey, UV, Vec3 } from './contract';
import { entranceLocal, localPose } from './contract';
import { bakeMeshes, MeshBuilder } from './kit';

const UV_LR: readonly [UV, UV, UV, UV] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

type P2 = [number, number];
type Basis = { readonly right: Vec3; readonly up: Vec3; readonly normal: Vec3 };

const FRONT: Basis = { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] };
const BACK: Basis = { right: [-1, 0, 0], up: [0, 1, 0], normal: [0, 0, -1] };
const EAST: Basis = { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] };
const WEST: Basis = { right: [0, 0, 1], up: [0, 1, 0], normal: [-1, 0, 0] };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function place(center: Vec3, basis: Basis, right: number, up: number, normal: number): Vec3 {
  return [
    center[0] + basis.right[0] * right + basis.up[0] * up + basis.normal[0] * normal,
    center[1] + basis.right[1] * right + basis.up[1] * up + basis.normal[1] * normal,
    center[2] + basis.right[2] * right + basis.up[2] * up + basis.normal[2] * normal,
  ];
}

function oBox(b: KitBuilder, key: MaterialKey, center: Vec3, basis: Basis, w: number, h: number, d: number): void {
  b.orientedBox(key, center, [w, h, d], basis.right, basis.up, basis.normal);
}

function chamferRect(x0: number, x1: number, z0: number, z1: number, chamfer: number): P2[] {
  const x = Math.max(0.001, x1 - x0);
  const z = Math.max(0.001, z1 - z0);
  const c = Math.max(0, Math.min(chamfer, x * 0.5, z * 0.5));
  return [
    [x0 + c, z0],
    [x1 - c, z0],
    [x1, z0 + c],
    [x1, z1 - c],
    [x1 - c, z1],
    [x0 + c, z1],
    [x0, z1 - c],
    [x0, z0 + c],
  ];
}

/**
 * Half of a chamfered rectangle, cut along `x1` (left) or `x0` (right). The
 * outer corners keep the original chamfer; the cut edge stays straight so a
 * doorway notch does not shrink the front face into a bevel.
 */
function notchedRect(x0: number, x1: number, z0: number, z1: number, chamfer: number, side: 'left' | 'right'): P2[] {
  const x = Math.max(0.001, x1 - x0);
  const z = Math.max(0.001, z1 - z0);
  const c = Math.max(0, Math.min(chamfer, x * 0.5, z * 0.5));
  if (side === 'left') {
    return [
      [x0 + c, z0],
      [x1, z0],
      [x1, z1],
      [x0 + c, z1],
      [x0, z1 - c],
      [x0, z0 + c],
    ];
  }
  return [
    [x0, z0],
    [x1 - c, z0],
    [x1, z0 + c],
    [x1, z1 - c],
    [x1 - c, z1],
    [x0, z1],
  ];
}

interface Hole {
  readonly u0: number;
  readonly u1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * A thin wall skin with real rectangular openings. Panels are emitted in the
 * face basis, so the body core behind can sit in shadow and the opening reads
 * as depth rather than a decal.
 */
function panelsAround(
  b: KitBuilder,
  key: MaterialKey,
  center: Vec3,
  basis: Basis,
  width: number,
  y0: number,
  y1: number,
  holes: readonly Hole[],
  thickness: number,
): void {
  const panel = (u: number, y: number, w: number, h: number): void => {
    if (w <= 0.01 || h <= 0.01) return;
    oBox(b, key, place(center, basis, u, y, 0), basis, w, h, thickness);
  };
  const sorted = [...holes].filter((hole) => hole.u1 > -width / 2 && hole.u0 < width / 2).sort((a, bb) => a.u0 - bb.u0);
  let cursor = -width / 2;
  for (const hole of sorted) {
    const u0 = Math.max(hole.u0, -width / 2);
    const u1 = Math.min(hole.u1, width / 2);
    if (u0 > cursor + 0.005) panel((cursor + u0) / 2, (y0 + y1) / 2, u0 - cursor, y1 - y0);
    const hy0 = Math.max(hole.y0, y0);
    const hy1 = Math.min(hole.y1, y1);
    if (hy0 > y0 + 0.005) panel((u0 + u1) / 2, (y0 + hy0) / 2, u1 - u0, hy0 - y0);
    if (hy1 < y1 - 0.005) panel((u0 + u1) / 2, (hy1 + y1) / 2, u1 - u0, y1 - hy1);
    cursor = Math.max(cursor, u1);
  }
  if (cursor < width / 2 - 0.005) panel((cursor + width / 2) / 2, (y0 + y1) / 2, width / 2 - cursor, y1 - y0);
}

/**
 * A framed opening. `recess > 0` is a real reveal in a panelled wall; a
 * non-positive value mounts the opening on a solid face with a projecting
 * frame, used on the solid stone base.
 */
function addOpening(
  b: KitBuilder,
  center: Vec3,
  basis: Basis,
  width: number,
  height: number,
  lit: boolean,
  recess: number,
): void {
  const w = Math.max(0.18, width);
  const h = Math.max(0.3, height);
  const at = (u: number, v: number, d: number): Vec3 => place(center, basis, u, v, d);
  const framed = recess > 0.01;

  if (framed) {
    if (lit) {
      b.quadUv(
        'windowGlow',
        at(-w / 2 + 0.04, -h / 2 + 0.04, -recess * 0.82),
        at(w / 2 - 0.04, -h / 2 + 0.04, -recess * 0.82),
        at(w / 2 - 0.04, h / 2 - 0.04, -recess * 0.82),
        at(-w / 2 + 0.04, h / 2 - 0.04, -recess * 0.82),
        UV_LR,
        basis.normal,
      );
    }
    b.quadUv(
      'glass',
      at(-w / 2 + 0.03, -h / 2 + 0.03, -recess * 0.5),
      at(w / 2 - 0.03, -h / 2 + 0.03, -recess * 0.5),
      at(w / 2 - 0.03, h / 2 - 0.03, -recess * 0.5),
      at(-w / 2 + 0.03, h / 2 - 0.03, -recess * 0.5),
      UV_LR,
      basis.normal,
    );
    for (const sx of [-1, 1]) {
      oBox(b, 'stone', at(sx * (w / 2), 0, -recess / 2), basis, 0.05, h, recess);
    }
    oBox(b, 'stone', at(0, h / 2, -recess / 2), basis, w, 0.05, recess);
    oBox(b, 'stone', at(0, -h / 2, -recess / 2), basis, w, 0.05, recess);
  } else {
    oBox(b, 'timber', at(0, 0, 0.002), basis, w + 0.1, h + 0.1, 0.025);
    if (lit) {
      b.quadUv(
        'windowGlow',
        at(-w / 2 + 0.03, -h / 2 + 0.03, 0.015),
        at(w / 2 - 0.03, -h / 2 + 0.03, 0.015),
        at(w / 2 - 0.03, h / 2 - 0.03, 0.015),
        at(-w / 2 + 0.03, h / 2 - 0.03, 0.015),
        UV_LR,
        basis.normal,
      );
    }
    b.quadUv(
      'glass',
      at(-w / 2 + 0.02, -h / 2 + 0.02, 0.03),
      at(w / 2 - 0.02, -h / 2 + 0.02, 0.03),
      at(w / 2 - 0.02, h / 2 - 0.02, 0.03),
      at(-w / 2 + 0.02, h / 2 - 0.02, 0.03),
      UV_LR,
      basis.normal,
    );
  }

  // Moulded painted frame and one vertical mullion.
  for (const sx of [-1, 1]) {
    oBox(b, 'paintedWood', at(sx * (w / 2 - 0.03), 0, framed ? 0.02 : 0.05), basis, 0.07, h, 0.07);
  }
  for (const sy of [-1, 1]) {
    oBox(b, 'paintedWood', at(0, sy * (h / 2 - 0.04), framed ? 0.02 : 0.05), basis, w, 0.07, 0.07);
  }
  oBox(b, 'paintedWood', at(0, 0, framed ? 0.02 : 0.05), basis, 0.035, h - 0.12, 0.05);

  // Stone sill and lintel project beyond the wall face.
  oBox(b, 'stone', at(0, -h / 2 - 0.06, 0.04), basis, w + 0.24, 0.1, 0.2);
  oBox(b, 'paintedWood', at(0, h / 2 + 0.06, 0.03), basis, w + 0.2, 0.08, 0.13);
}

interface ShaftOptions {
  readonly y0: number;
  readonly y1: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly centerZ: number;
  readonly levels: readonly number[];
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly litPhase: number;
}

/** A windowed shaft stage with four wall skins, a recessed core, and corner piers. */
function buildWindowShaft(b: KitBuilder, groundY: number, options: ShaftOptions): void {
  const { y0, y1, halfWidth, halfDepth, centerZ } = options;
  const coreInset = 0.18;
  b.prism(
    'plaster',
    chamferRect(
      -halfWidth + coreInset,
      halfWidth - coreInset,
      centerZ - halfDepth + coreInset,
      centerZ + halfDepth - coreInset,
      0.08,
    ),
    groundY + y0,
    groundY + y1,
  );

  const faces: readonly { basis: Basis; centerX: number; centerZ: number; width: number }[] = [
    { basis: FRONT, centerX: 0, centerZ: centerZ + halfDepth, width: halfWidth * 2 },
    { basis: BACK, centerX: 0, centerZ: centerZ - halfDepth, width: halfWidth * 2 },
    { basis: EAST, centerX: halfWidth, centerZ, width: halfDepth * 2 },
    { basis: WEST, centerX: -halfWidth, centerZ, width: halfDepth * 2 },
  ];

  faces.forEach((face, faceIndex) => {
    const center: Vec3 = [face.centerX, groundY, face.centerZ];
    const holes: Hole[] = [];
    options.levels.forEach((level) => {
      const y = y0 + (y1 - y0) * level;
      for (const sideSign of [-1, 1] as const) {
        const u = sideSign * face.width * 0.2;
        holes.push({
          u0: u - options.windowWidth / 2 - 0.03,
          u1: u + options.windowWidth / 2 + 0.03,
          y0: y - options.windowHeight / 2 - 0.03,
          y1: y + options.windowHeight / 2 + 0.03,
        });
      }
    });

    panelsAround(b, 'plaster', center, face.basis, face.width, y0, y1, holes, 0.12);

    let windowIndex = 0;
    for (const hole of holes) {
      const u = (hole.u0 + hole.u1) / 2;
      const y = (hole.y0 + hole.y1) / 2;
      // The front face stays fully lit so the approach always reads two warm
      // windows; the other three faces keep the varied rhythm.
      const lit = faceIndex === 0 || (windowIndex + faceIndex + options.litPhase) % 3 !== 2;
      addOpening(
        b,
        place(center, face.basis, u, y, 0),
        face.basis,
        options.windowWidth,
        options.windowHeight,
        lit,
        0.15,
      );
      windowIndex += 1;
    }

    // A central vertical pilaster on every face breaks the flat shaft between
    // the window bays and keeps the four-face detail discipline.
    const pilasterW = Math.max(0.12, Math.min(0.18, face.width * 0.05));
    const pilasterH = y1 - y0 - 0.16;
    oBox(b, 'stone', place(center, face.basis, 0, (y0 + y1) / 2, 0.05), face.basis, pilasterW, pilasterH, 0.1);
    for (const sy of [-1, 1] as const) {
      oBox(
        b,
        'stone',
        place(center, face.basis, 0, (y0 + y1) / 2 + sy * (pilasterH / 2 - 0.05), 0.065),
        face.basis,
        pilasterW + 0.08,
        0.1,
        0.13,
      );
    }
  });

  // Stone corner piers bridge the skin/core gap and break the square plan.
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * halfWidth;
      const cz = centerZ + sz * halfDepth;
      b.box('stone', [cx, groundY + (y0 + y1) / 2, cz], [0.22, y1 - y0, 0.22]);
      b.box('stone', [cx, groundY + y0 + 0.12, cz], [0.3, 0.24, 0.3]);
      b.box('stone', [cx, groundY + y1 - 0.1, cz], [0.28, 0.18, 0.28]);
    }
  }

  // String courses at the stage edges.
  for (const y of [y0 + 0.06, y1 - 0.06]) {
    b.prism(
      'stone',
      chamferRect(-halfWidth - 0.05, halfWidth + 0.05, centerZ - halfDepth - 0.05, centerZ + halfDepth + 0.05, 0.12),
      groundY + y - 0.06,
      groundY + y + 0.06,
    );
  }
}

/**
 * A lit vertical sign band on one face: a sign board as the lit backing, a
 * narrow warm inset band, and a small metal frame. The whole assembly projects
 * at most 0.056 m, so it stays flush with the shaft. There is no lettering;
 * the tall band and its glow carry the read from the approach.
 */
function addSignBand(
  b: KitBuilder,
  groundY: number,
  center: Vec3,
  basis: Basis,
  y: number,
  width: number,
  height: number,
): void {
  const at = (u: number, v: number, d: number): Vec3 => place(center, basis, u, groundY + y + v, d);
  const halfW = width / 2;
  const halfH = height / 2;

  // Sign board: the lit backing, just proud of the shaft skin.
  oBox(b, 'sign', at(0, 0, 0.015), basis, width, height, 0.03);

  // Metal frame: four bars, 0.05 m proud in total.
  const bar = 0.05;
  for (const sx of [-1, 1] as const) {
    oBox(b, 'metal', at(sx * (halfW + bar / 2), 0, 0.025), basis, bar, height + bar * 2, 0.05);
  }
  for (const sy of [-1, 1] as const) {
    oBox(b, 'metal', at(0, sy * (halfH + bar / 2), 0.025), basis, width, bar, 0.05);
  }

  // Narrow warm inset band inside the frame, split once by a metal divider.
  const glowW = Math.max(0.18, width * 0.34);
  const glowH = Math.max(0.4, height - 0.22);
  b.quadUv(
    'windowGlow',
    at(-glowW / 2, -glowH / 2, 0.046),
    at(glowW / 2, -glowH / 2, 0.046),
    at(glowW / 2, glowH / 2, 0.046),
    at(-glowW / 2, glowH / 2, 0.046),
    UV_LR,
    basis.normal,
  );
  oBox(b, 'metal', at(0, 0, 0.046), basis, glowW + 0.06, 0.035, 0.02);
}

/** A narrow lit slot on a secondary upper face, keeping four-face detail. */
function addUpperSlot(
  b: KitBuilder,
  groundY: number,
  center: Vec3,
  basis: Basis,
  y: number,
  width: number,
  height: number,
): void {
  const at = (u: number, v: number, d: number): Vec3 => place(center, basis, u, groundY + y + v, d);
  oBox(b, 'stone', at(0, 0, 0.015), basis, width + 0.16, height + 0.16, 0.03);
  oBox(b, 'interior', at(0, 0, 0.032), basis, width, height, 0.012);
  b.quadUv(
    'windowGlow',
    at(-width / 2 + 0.03, -height / 2 + 0.03, 0.04),
    at(width / 2 - 0.03, -height / 2 + 0.03, 0.04),
    at(width / 2 - 0.03, height / 2 - 0.03, 0.04),
    at(-width / 2 + 0.03, height / 2 - 0.03, 0.04),
    UV_LR,
    basis.normal,
  );
}

/** Dark louvred slot on a crown/crownlet face. */
function addLouvre(b: KitBuilder, center: Vec3, basis: Basis, width: number, height: number): void {
  const at = (u: number, v: number, d: number): Vec3 => place(center, basis, u, v, d);
  oBox(b, 'timber', at(0, 0, 0.01), basis, width + 0.1, height + 0.1, 0.05);
  oBox(b, 'interior', at(0, 0, 0.03), basis, width, height, 0.02);
  for (let i = 0; i < 3; i++) {
    const v = -height / 2 + (height * (i + 1)) / 4;
    oBox(b, 'stone', at(0, v, 0.05), basis, width + 0.06, 0.05, 0.06);
  }
}

/** The authored Nocity Tower fixture; it has no district position of its own. */
export const LANDMARK_SPEC: BuildingSpec = {
  id: 'noc-city-tower',
  x: 0,
  z: 0,
  width: 4.2,
  depth: 4.2,
  height: 10.5,
  ridge: 15.0,
  floors: 3,
  facing: 2,
  style: 'landmark',
  roof: 'flat',
  palette: 4,
  accent: 2,
  features: [],
  setback: 0.5,
  entrance: { x: 0, z: 0 },
};

/** Emit the tower into the caller's builder. */
export function buildLandmarkGeometry(spec: BuildingSpec, ctx: KitContext): void {
  const b = ctx.builder;
  const g = ctx.groundY;
  const W = Math.max(1.2, spec.width);
  const D = Math.max(1.2, spec.depth);
  const total = Math.max(1.2, spec.ridge, spec.height);
  const halfW = W / 2;
  const halfD = D / 2;
  const centerZ = -halfD;
  const minDim = Math.min(W, D);

  // Height staging: the supplied eave sits at the gallery, while the ridge is
  // the top of the lantern. Everything is proportioned from those two values.
  const plinthH = Math.max(0.28, total * 0.035);
  const baseTop = total * 0.3;
  const galleryY = Math.min(
    Math.max(spec.height, baseTop + total * 0.12),
    Math.max(baseTop + total * 0.18, total * 0.72),
  );
  const galleryThickness = Math.max(0.2, total * 0.022);
  const galleryTop = galleryY + galleryThickness;
  const upperSpan = Math.max(0.6, total - galleryTop);
  const secondShaftY = galleryTop + upperSpan * 0.4;
  const crownTop = secondShaftY + upperSpan * 0.3;
  const lanternH = total - crownTop;

  const baseInset = minDim * 0.02;
  const shaftInset = minDim * 0.1;
  const shaftHalfW = halfW - shaftInset;
  const shaftHalfD = halfD - shaftInset;
  const upperInset = shaftInset + minDim * 0.075;
  const upperHalfW = halfW - upperInset;
  const upperHalfD = halfD - upperInset;
  const crown1HalfW = halfW * 0.48;
  const crown1HalfD = halfD * 0.48;
  const crown2HalfW = halfW * 0.34;
  const crown2HalfD = halfD * 0.34;
  const crown3HalfW = halfW * 0.245;
  const crown3HalfD = halfD * 0.245;
  const lanternHalf = minDim * 0.105;

  // -------------------------------------------------------------------------
  // Base: plinth, body, corner buttresses and a projecting arched portal.
  // -------------------------------------------------------------------------
  const chamfer = clamp(minDim * 0.08, 0.12, 0.42);

  // Resolve the entrance before the base mass: the doorway is a real notch
  // through the plinth, water table and wall, so the leaf sits in a porch
  // instead of being mounted on a solid face.
  const doorW = clamp(W * 0.3, 0.8, 1.5);
  const doorHalf = doorW / 2;
  const entrance = entranceLocal(spec);
  // Keep the clear opening inside the front buttress caps, so every permitted
  // anchor stays physically usable rather than tucking under a corner pier.
  const buttressInner = halfW - baseInset - 0.54;
  const doorLimit = Math.max(0, Math.min(halfW - doorHalf - 0.28, buttressInner - doorHalf - 0.02));
  const doorX = clamp(entrance.x, -doorLimit, doorLimit);
  const doorY0 = g + plinthH + 0.16;
  const rectH = Math.max(0.8, Math.min(2.1, baseTop - plinthH - 1.0));
  const springY = doorY0 + rectH;
  const archTop = springY + doorHalf;
  const portalFront = Math.min(0.12, halfD * 0.05 + 0.1);
  const porchDepth = clamp(minDim * 0.22, 0.6, 0.9);
  const porchBack = -porchDepth;
  const reveal = doorHalf + 0.34;
  const openingL = Math.max(-halfW + baseInset + 0.02, doorX - reveal);
  const openingR = Math.min(halfW - baseInset - 0.02, doorX + reveal);
  const archOuterTop = springY + doorHalf + 0.2;

  // Squat socle wrapping the footprint. It ties the whole base to the tower
  // mass; the portal gap keeps the stair and porch clear.
  const socleH = Math.max(0.16, plinthH * 0.34);
  const socleReach = 0.1;
  for (const side of ['left', 'right'] as const) {
    const x0 = side === 'left' ? -halfW - socleReach : openingR;
    const x1 = side === 'left' ? openingL : halfW + socleReach;
    if (x1 - x0 <= 0.02) continue;
    b.prism('stone', notchedRect(x0, x1, -D - socleReach, socleReach, chamfer + 0.02, side), g, g + socleH);
  }

  // Plinth and body leave a void for the porch and its stair.
  for (const side of ['left', 'right'] as const) {
    const x0 = side === 'left' ? -halfW : openingR;
    const x1 = side === 'left' ? openingL : halfW;
    if (x1 - x0 <= 0.02) continue;
    b.prism('stone', notchedRect(x0, x1, -D, 0, chamfer, side), g, g + plinthH);

    const ix0 = side === 'left' ? -halfW + 0.06 : openingR;
    const ix1 = side === 'left' ? openingL : halfW - 0.06;
    if (ix1 - ix0 > 0.02) {
      b.prism('stone', notchedRect(ix0, ix1, -D + 0.06, -0.06, chamfer, side), g, g + plinthH + 0.08);
    }

    const bx0 = side === 'left' ? -halfW + baseInset : openingR;
    const bx1 = side === 'left' ? openingL : halfW - baseInset;
    if (bx1 - bx0 > 0.02) {
      b.prism(
        'plaster',
        notchedRect(bx0, bx1, -D + baseInset, -baseInset, chamfer, side),
        g + plinthH + 0.08,
        g + baseTop,
      );
    }
  }
  // Wall above the arch, the porch rear wall, and the closed back face.
  b.prism(
    'plaster',
    [
      [openingL, -D + baseInset],
      [openingR, -D + baseInset],
      [openingR, -baseInset],
      [openingL, -baseInset],
    ],
    archOuterTop,
    g + baseTop,
  );
  b.prism(
    'plaster',
    [
      [openingL, -D + baseInset],
      [openingR, -D + baseInset],
      [openingR, porchBack],
      [openingL, porchBack],
    ],
    g,
    g + baseTop,
  );

  // Water table and a heavy base cornice; the table breaks at the portal.
  for (const side of ['left', 'right'] as const) {
    const x0 = side === 'left' ? -halfW + 0.02 : openingR;
    const x1 = side === 'left' ? openingL : halfW - 0.02;
    if (x1 - x0 <= 0.02) continue;
    b.prism('stone', notchedRect(x0, x1, -D + 0.02, -0.02, 0.12, side), g + plinthH + 0.1, g + plinthH + 0.34);
  }
  b.prism(
    'stone',
    chamferRect(-halfW - 0.06, halfW + 0.06, -D - 0.06, 0.06, chamfer + 0.02),
    g + baseTop - 0.22,
    g + baseTop,
  );

  // Four corner buttresses, continuous from the socle to the first setback so
  // the base reads as buttressed stone rather than a separate porch.
  const buttressBottom = g + socleH;
  const buttressTop = g + baseTop + 0.1;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * (halfW - baseInset - 0.24);
      const cz = centerZ + sz * (halfD - baseInset - 0.24);
      b.box('stone', [cx, (buttressBottom + buttressTop) / 2, cz], [0.46, buttressTop - buttressBottom, 0.46]);
      b.box('stone', [cx, buttressBottom + 0.1, cz], [0.6, 0.22, 0.6]);
      b.box('stone', [cx, buttressTop - 0.12, cz], [0.56, 0.24, 0.56]);
      b.box('stone', [cx, g + (baseTop + plinthH) * 0.52, cz], [0.52, 0.12, 0.52]);
    }
  }

  // Arched portal, kept at the supplied entrance anchor on the front face.
  // The jambs run the full porch depth so the reveal reads as stone, not a cut.
  for (const sx of [-1, 1] as const) {
    b.box(
      'stone',
      [doorX + sx * (doorHalf + 0.17), (g + archOuterTop) / 2, (portalFront - 0.01 + porchBack) / 2],
      [0.34, archOuterTop - g, portalFront - 0.01 - porchBack],
    );
    b.box('stone', [doorX + sx * (doorHalf + 0.17), g + doorY0, 0.02], [0.44, 0.18, 0.2]);
    b.box('stone', [doorX + sx * (doorHalf + 0.17), g + springY + 0.08, 0.02], [0.4, 0.16, 0.18]);
  }

  const archSegments = 9;
  for (let i = 0; i < archSegments; i++) {
    const t0 = (Math.PI * i) / archSegments;
    const t1 = (Math.PI * (i + 1)) / archSegments;
    const inner0: Vec3 = [doorX + Math.cos(t0) * doorHalf, g + springY + Math.sin(t0) * doorHalf, portalFront];
    const inner1: Vec3 = [doorX + Math.cos(t1) * doorHalf, g + springY + Math.sin(t1) * doorHalf, portalFront];
    const outer0: Vec3 = [
      doorX + Math.cos(t0) * (doorHalf + 0.2),
      g + springY + Math.sin(t0) * (doorHalf + 0.2),
      portalFront,
    ];
    const outer1: Vec3 = [
      doorX + Math.cos(t1) * (doorHalf + 0.2),
      g + springY + Math.sin(t1) * (doorHalf + 0.2),
      portalFront,
    ];
    b.quad('stone', inner0, inner1, outer1, outer0, [0, 0, 1]);
  }
  b.box('stone', [doorX, g + archTop + 0.14, portalFront - 0.06], [0.34, 0.38, 0.16]);
  b.box('paintedWood', [doorX, g + archTop + 0.34, 0.05], [0.6, 0.12, 0.16]);

  // Dark reveal lining and a shadow band around the portal stonework, so the
  // porch reads as a recess in the tower base rather than an attached gatehouse.
  for (const sx of [-1, 1] as const) {
    // Inner face of each jamb, from the sill to the arch springing.
    b.box(
      'interior',
      [doorX + sx * (doorHalf + 0.012), (doorY0 + springY) / 2, (portalFront + porchBack) / 2],
      [0.024, springY - doorY0, portalFront - porchBack],
    );
    // Shadow strip on the front wall just outside the jamb.
    b.box('interior', [doorX + sx * (doorHalf + 0.36), (g + archOuterTop) / 2, -0.055], [0.1, archOuterTop - g, 0.05]);
  }
  // Shadow archivolt just outside the stone arch ring.
  const shadowSegments = 9;
  for (let i = 0; i < shadowSegments; i++) {
    const t0 = (Math.PI * i) / shadowSegments;
    const t1 = (Math.PI * (i + 1)) / shadowSegments;
    const shadowAt = (theta: number, radius: number): Vec3 => [
      doorX + Math.cos(theta) * radius,
      g + springY + Math.sin(theta) * radius,
      -0.055,
    ];
    b.quad(
      'interior',
      shadowAt(t0, doorHalf + 0.22),
      shadowAt(t1, doorHalf + 0.22),
      shadowAt(t1, doorHalf + 0.3),
      shadowAt(t0, doorHalf + 0.3),
      [0, 0, 1],
    );
  }

  // Recessed door leaf in the porch, with the lit fanlight at the outer arch.
  const leafZ = porchBack + 0.03;
  b.box('timber', [doorX, g + (doorY0 + springY) / 2, leafZ], [doorW - 0.02, springY - doorY0, 0.06]);
  for (const sx of [-1, 1] as const) {
    b.box(
      'paintedWood',
      [doorX + sx * 0.12, g + (doorY0 + springY) / 2, leafZ + 0.045],
      [0.045, springY - doorY0 - 0.12, 0.03],
    );
  }
  b.box('metal', [doorX + doorHalf * 0.58, g + doorY0 + rectH * 0.46, leafZ + 0.06], [0.06, 0.24, 0.04]);

  const fanSegments = 7;
  for (let i = 0; i < fanSegments; i++) {
    const t0 = (Math.PI * i) / fanSegments;
    const t1 = (Math.PI * (i + 1)) / fanSegments;
    b.flat(
      'windowGlow',
      [doorX, g + springY, portalFront - 0.08],
      [doorX + Math.cos(t1) * (doorHalf - 0.07), g + springY + Math.sin(t1) * (doorHalf - 0.07), portalFront - 0.08],
      [doorX + Math.cos(t0) * (doorHalf - 0.07), g + springY + Math.sin(t0) * (doorHalf - 0.07), portalFront - 0.08],
      [0, 0, 1],
    );
  }

  // A solid stair inside the porch, from the front edge to the sill landing.
  // Each tread recedes toward the leaf so there is no unstepped rise.
  const riserCount = Math.max(3, Math.ceil((doorY0 - g) / 0.16));
  const stairFront = 0.14;
  const landingDepth = Math.min(0.34, porchDepth * 0.45);
  const landingFront = porchBack + landingDepth;
  const tread = (stairFront - landingFront) / (riserCount - 1);
  const stairW = Math.max(0.45, doorW - 0.04);
  let stepTop = g;
  for (let i = 1; i < riserCount; i++) {
    const top = g + ((doorY0 - g) * i) / riserCount;
    const front = stairFront - (i - 1) * tread;
    b.box(
      'stone',
      [doorX, (stepTop + top) / 2, (front + landingFront) / 2],
      [stairW, top - stepTop, front - landingFront],
    );
    stepTop = top;
  }
  b.box(
    'stone',
    [doorX, (stepTop + doorY0) / 2, (landingFront + porchBack) / 2],
    [stairW, doorY0 - stepTop, landingFront - porchBack],
  );

  // Wall lanterns flanking the portal.
  for (const sx of [-1, 1] as const) {
    const lx = doorX + sx * (doorHalf + 0.4);
    if (lx > -halfW + 0.28 && lx < halfW - 0.28) {
      b.box('metal', [lx, g + springY - 0.35, 0.05], [0.08, 0.08, 0.1]);
      b.box('metal', [lx, g + springY - 0.47, 0.08], [0.18, 0.2, 0.12]);
      b.ellipsoid('bulb', [lx, g + springY - 0.47, 0.09], [0.06, 0.08, 0.06], 7, 2, 710 + sx);
    }
  }

  // Base side and rear windows, surface-mounted on the solid stone/plaster.
  const baseWindowY = g + plinthH + (baseTop - plinthH) * 0.52;
  for (const sx of [-1, 1] as const) {
    const basis = sx > 0 ? EAST : WEST;
    const center: Vec3 = [sx * (halfW - baseInset - 0.002), baseWindowY, centerZ];
    addOpening(b, center, basis, Math.min(0.62, D * 0.16), 1.05, sx > 0, 0);
  }
  for (const sx of [-1, 1] as const) {
    const center: Vec3 = [sx * halfW * 0.26, baseWindowY, -D + baseInset + 0.002];
    addOpening(b, center, BACK, Math.min(0.6, W * 0.15), 1.0, sx < 0, 0);
  }

  // -------------------------------------------------------------------------
  // Main shaft: real recessed windows, corner piers and stone string courses.
  // -------------------------------------------------------------------------
  b.prism(
    'stone',
    chamferRect(-shaftHalfW - 0.04, shaftHalfW + 0.04, centerZ - shaftHalfD - 0.04, centerZ + shaftHalfD + 0.04, 0.1),
    g + baseTop - 0.02,
    g + baseTop + 0.16,
  );
  buildWindowShaft(b, g, {
    y0: baseTop + 0.14,
    y1: galleryY,
    halfWidth: shaftHalfW,
    halfDepth: shaftHalfD,
    centerZ,
    levels: [0.32, 0.68],
    windowWidth: Math.min(0.72, minDim * 0.17),
    windowHeight: Math.max(0.9, Math.min(1.35, (galleryY - baseTop) * 0.21)),
    litPhase: 0,
  });

  // -------------------------------------------------------------------------
  // Gallery: projecting stone deck, corbels, newel posts and metal railing.
  // -------------------------------------------------------------------------
  const galleryHalfW = halfW - minDim * 0.02;
  const galleryHalfD = halfD - minDim * 0.02;
  b.prism(
    'stone',
    chamferRect(-galleryHalfW, galleryHalfW, centerZ - galleryHalfD, centerZ + galleryHalfD, 0.16),
    g + galleryY,
    g + galleryTop,
  );
  b.prism(
    'paintedWood',
    chamferRect(
      -galleryHalfW + 0.08,
      galleryHalfW - 0.08,
      centerZ - galleryHalfD + 0.08,
      centerZ + galleryHalfD - 0.08,
      0.14,
    ),
    g + galleryTop - 0.06,
    g + galleryTop,
  );

  const corbelCount = Math.max(3, Math.round((galleryHalfW * 2) / 1.1));
  for (let i = 0; i <= corbelCount; i++) {
    const t = -galleryHalfW + (i * galleryHalfW * 2) / corbelCount;
    b.box('stone', [t, g + galleryY - 0.14, centerZ + galleryHalfD + 0.02], [0.18, 0.24, 0.26]);
    b.box('stone', [t, g + galleryY - 0.14, centerZ - galleryHalfD - 0.02], [0.18, 0.24, 0.26]);
  }

  const railH = Math.min(1.0, Math.max(0.6, total * 0.06));
  const railY = g + galleryTop + railH;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * (galleryHalfW - 0.08);
      const cz = centerZ + sz * (galleryHalfD - 0.08);
      b.box('stone', [cx, g + galleryTop + railH / 2, cz], [0.16, railH, 0.16]);
      b.box('stone', [cx, g + galleryTop + 0.06, cz], [0.26, 0.16, 0.26]);
      b.ellipsoid('metal', [cx, g + railY + 0.08, cz], [0.07, 0.09, 0.07], 7, 2, 810 + Math.round(cx * 10));
    }
  }
  const frontZ = centerZ + galleryHalfD - 0.08;
  const rearZ = centerZ - galleryHalfD + 0.08;
  const leftX = -galleryHalfW + 0.08;
  const rightX = galleryHalfW - 0.08;
  const railPosts = Math.max(3, Math.round((galleryHalfW * 2) / 1.2));
  for (let i = 1; i < railPosts; i++) {
    const x = leftX + (i * (rightX - leftX)) / railPosts;
    for (const z of [frontZ, rearZ]) {
      b.cylinder('metal', x, z, g + galleryTop + 0.08, g + railY, 0.022, 0.022, 6);
    }
  }
  for (let i = 1; i < railPosts; i++) {
    const z = rearZ + (i * (frontZ - rearZ)) / railPosts;
    for (const x of [leftX, rightX]) {
      b.cylinder('metal', x, z, g + galleryTop + 0.08, g + railY, 0.022, 0.022, 6);
    }
  }
  for (const y of [g + galleryTop + railH * 0.52, railY]) {
    b.tube(
      'metal',
      [
        [leftX, y, frontZ],
        [rightX, y, frontZ],
      ],
      [0.024, 0.024],
      6,
    );
    b.tube(
      'metal',
      [
        [leftX, y, rearZ],
        [rightX, y, rearZ],
      ],
      [0.024, 0.024],
      6,
    );
    b.tube(
      'metal',
      [
        [leftX, y, rearZ],
        [leftX, y, frontZ],
      ],
      [0.024, 0.024],
      6,
    );
    b.tube(
      'metal',
      [
        [rightX, y, rearZ],
        [rightX, y, frontZ],
      ],
      [0.024, 0.024],
      6,
    );
  }

  // -------------------------------------------------------------------------
  // Second shaft: front sign band, lit slots on the other faces, colonnettes.
  // -------------------------------------------------------------------------
  b.prism(
    'plaster',
    chamferRect(-upperHalfW, upperHalfW, centerZ - upperHalfD, centerZ + upperHalfD, 0.12),
    g + galleryTop,
    g + secondShaftY,
  );
  const bandY = galleryTop + (secondShaftY - galleryTop) * 0.56;
  const bandW = Math.min(0.86, Math.max(0.52, upperHalfW * 0.62));
  const bandH = Math.min(1.3, Math.max(0.8, (secondShaftY - galleryTop) * 0.72));
  // The lit sign band faces the approach; the other three faces carry matching
  // lit slots so the upper shaft keeps its four-face detail.
  addSignBand(b, g, [0, 0, centerZ + upperHalfD], FRONT, bandY, bandW, bandH);
  for (const face of [
    { basis: BACK, dx: 0, dz: -upperHalfD },
    { basis: EAST, dx: upperHalfW, dz: 0 },
    { basis: WEST, dx: -upperHalfW, dz: 0 },
  ] as const) {
    const center: Vec3 = [face.dx, 0, centerZ + face.dz];
    addUpperSlot(b, g, center, face.basis, bandY, Math.min(0.44, bandW * 0.52), bandH * 0.82);
  }
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      b.cylinder(
        'stone',
        sx * upperHalfW,
        centerZ + sz * upperHalfD,
        g + galleryTop + 0.06,
        g + secondShaftY,
        0.075,
        0.075,
        6,
      );
    }
  }

  // Crown cornice: the upper shaft ends in one strong projecting slab.
  b.prism(
    'stone',
    chamferRect(-upperHalfW - 0.18, upperHalfW + 0.18, centerZ - upperHalfD - 0.18, centerZ + upperHalfD + 0.18, 0.12),
    g + secondShaftY - 0.06,
    g + secondShaftY + 0.08,
  );

  // -------------------------------------------------------------------------
  // Crown: three diminishing tiers above a heavy cornice, each capped, louvred
  // and flanked by pinnacles, so the silhouette steps to the lantern instead of
  // reading as a lighthouse lantern room.
  // -------------------------------------------------------------------------
  const crown1Top = secondShaftY + upperSpan * 0.16;
  const crown2Top = secondShaftY + upperSpan * 0.24;

  b.prism(
    'stone',
    chamferRect(-crown1HalfW, crown1HalfW, centerZ - crown1HalfD, centerZ + crown1HalfD, 0.1),
    g + secondShaftY + 0.06,
    g + crown1Top,
  );
  b.prism(
    'paintedWood',
    chamferRect(
      -crown1HalfW - 0.07,
      crown1HalfW + 0.07,
      centerZ - crown1HalfD - 0.07,
      centerZ + crown1HalfD + 0.07,
      0.1,
    ),
    g + crown1Top - 0.06,
    g + crown1Top + 0.06,
  );
  const louvreY1 = secondShaftY + (crown1Top - secondShaftY) * 0.52;
  const louvreH1 = Math.max(0.28, (crown1Top - secondShaftY) * 0.34);
  const crown1Faces: readonly { basis: Basis; dx: number; dz: number }[] = [
    { basis: FRONT, dx: 0, dz: crown1HalfD },
    { basis: BACK, dx: 0, dz: -crown1HalfD },
    { basis: EAST, dx: crown1HalfW, dz: 0 },
    { basis: WEST, dx: -crown1HalfW, dz: 0 },
  ];
  for (const face of crown1Faces) {
    const center: Vec3 = [face.dx, g, centerZ + face.dz];
    addLouvre(b, place(center, face.basis, 0, louvreY1, 0), face.basis, Math.min(0.5, crown1HalfW * 0.7), louvreH1);
  }

  b.prism(
    'plaster',
    chamferRect(-crown2HalfW, crown2HalfW, centerZ - crown2HalfD, centerZ + crown2HalfD, 0.08),
    g + crown1Top + 0.08,
    g + crown2Top,
  );
  b.prism(
    'stone',
    chamferRect(
      -crown2HalfW - 0.06,
      crown2HalfW + 0.06,
      centerZ - crown2HalfD - 0.06,
      centerZ + crown2HalfD + 0.06,
      0.08,
    ),
    g + crown2Top - 0.07,
    g + crown2Top + 0.03,
  );
  const louvreY2 = crown1Top + (crown2Top - crown1Top) * 0.5;
  const louvreH2 = Math.max(0.24, (crown2Top - crown1Top) * 0.34);
  const crown2Faces: readonly { basis: Basis; dx: number; dz: number }[] = [
    { basis: FRONT, dx: 0, dz: crown2HalfD },
    { basis: BACK, dx: 0, dz: -crown2HalfD },
    { basis: EAST, dx: crown2HalfW, dz: 0 },
    { basis: WEST, dx: -crown2HalfW, dz: 0 },
  ];
  for (const face of crown2Faces) {
    const center: Vec3 = [face.dx, g, centerZ + face.dz];
    addLouvre(b, place(center, face.basis, 0, louvreY2, 0), face.basis, Math.min(0.4, crown2HalfW * 0.7), louvreH2);
  }

  // Lantern base tier: the third and narrowest step of the crown.
  b.prism(
    'plaster',
    chamferRect(-crown3HalfW, crown3HalfW, centerZ - crown3HalfD, centerZ + crown3HalfD, 0.06),
    g + crown2Top + 0.08,
    g + crownTop,
  );
  b.prism(
    'stone',
    chamferRect(
      -crown3HalfW - 0.05,
      crown3HalfW + 0.05,
      centerZ - crown3HalfD - 0.05,
      centerZ + crown3HalfD + 0.05,
      0.06,
    ),
    g + crownTop - 0.06,
    g + crownTop + 0.02,
  );

  const pinnacleTop = secondShaftY + Math.min(upperSpan * 0.22, crown1Top - secondShaftY + 0.5);
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const px = sx * (crown1HalfW - 0.09);
      const pz = centerZ + sz * (crown1HalfD - 0.09);
      b.cylinder('stone', px, pz, g + secondShaftY, g + pinnacleTop, 0.075, 0.035, 4);
      b.ellipsoid('metal', [px, g + pinnacleTop + 0.03, pz], [0.05, 0.06, 0.05], 6, 2, 900 + Math.round(px * 10 + pz));
    }
  }

  // -------------------------------------------------------------------------
  // Lantern: enclosed columns, warm core, roof cone and finial. No beam.
  // -------------------------------------------------------------------------
  const lanternBase = g + crownTop + 0.02;
  const lanternRoofBase = g + total - Math.max(0.24, lanternH * 0.38);
  const lanternRadius = Math.max(0.34, lanternHalf);
  b.cylinder('stone', 0, centerZ, lanternBase, lanternBase + 0.1, lanternRadius + 0.12, lanternRadius + 0.06, 8);
  b.cylinder(
    'windowGlow',
    0,
    centerZ,
    lanternBase + 0.1,
    lanternRoofBase - 0.04,
    lanternRadius * 0.54,
    lanternRadius * 0.54,
    8,
  );
  for (let i = 0; i < 8; i++) {
    const theta = (i / 8) * Math.PI * 2;
    const cx = Math.cos(theta) * lanternRadius;
    const cz = centerZ + Math.sin(theta) * lanternRadius;
    b.cylinder('metal', cx, cz, lanternBase + 0.1, lanternRoofBase, 0.035, 0.035, 6);
  }
  b.torus('metal', [0, lanternRoofBase, centerZ], lanternRadius, 0.025, 12, 4);
  b.cylinder('roof', 0, centerZ, lanternRoofBase, g + total - 0.08, lanternRadius + 0.12, 0.035, 8);
  b.cylinder('metal', 0, centerZ, g + total - 0.1, g + total - 0.05, 0.025, 0.015, 6);
  b.ellipsoid('metal', [0, g + total - 0.055, centerZ], [0.055, 0.055, 0.055], 6, 2, 950);
}

/**
 * Build the authored Nocity Tower from a supplied `BuildingSpec`.
 *
 * The caller owns placement, facing and the height envelope. The result follows
 * the existing production seam: smooth `BuiltMesh` records in world space, no
 * boxes, no PlayCanvas objects, and no material mutation.
 */
export function buildLandmark(spec: BuildingSpec = LANDMARK_SPEC): BuiltBuilding {
  const builder = new MeshBuilder();
  buildLandmarkGeometry(spec, { builder, groundY: 0 });
  return {
    id: spec.id,
    meshes: bakeMeshes(builder, localPose(spec)),
    palette: spec.palette,
    accent: spec.accent,
  };
}

/** A world-centred tower build plus the world camera volume that contains it. */
export interface PlacedLandmark {
  /** Smooth world-space meshes with `groundY` already baked in; add no scene lift. */
  readonly built: BuiltBuilding;
  /** World AABB of the final rotated mesh, including overhangs and the same lift. */
  readonly protectedVolume: ProtectedVolume;
}

interface TowerFrame {
  /** Front-plane origin in world space; the kit's local `(0, 0)` maps here. */
  readonly origin: { readonly x: number; readonly z: number };
  /** Spec rewritten into kit-local terms: `x/z` at the front plane, local width/depth. */
  readonly spec: BuildingSpec;
}

/**
 * Translate a world-footprint-centred spec into the kit's front-plane frame.
 *
 * `BuildingSpec.width/depth` are world x/z extents, so an east/west facing swaps
 * them into the kit's local frontage/depth axes. The front-plane origin is half
 * the *local* depth from the world centre along the facing normal, which keeps
 * `spec.entrance` as an explicit world point on the front face. The 1.2 m floor
 * mirrors the geometry builder's own footprint clamp so the reported front
 * plane cannot drift away from the rendered walls on unsupported tiny specs.
 */
function towerFrame(spec: BuildingSpec): TowerFrame {
  const lateral = spec.facing === 0 || spec.facing === 2;
  const width = Math.max(1.2, lateral ? spec.width : spec.depth);
  const depth = Math.max(1.2, lateral ? spec.depth : spec.width);
  const rad = (localPose(spec).yaw * Math.PI) / 180;
  const origin = {
    x: spec.x + (depth / 2) * Math.sin(rad),
    z: spec.z + (depth / 2) * Math.cos(rad),
  };
  return {
    origin,
    spec: { ...spec, x: origin.x, z: origin.z, width, depth },
  };
}

/** World AABB of every baked mesh vertex; a degenerate point if nothing was emitted. */
function enclosedVolume(id: string, meshes: readonly BuiltMesh[], fallback: Vec3): ProtectedVolume {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i]!;
      const y = mesh.positions[i + 1]!;
      const z = mesh.positions[i + 2]!;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (!Number.isFinite(minX)) {
    return {
      id,
      min: { x: fallback[0], y: fallback[1], z: fallback[2] },
      max: { x: fallback[0], y: fallback[1], z: fallback[2] },
    };
  }
  return { id, min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}

/**
 * Build the authored tower from a world-footprint-centred `BuildingSpec`.
 *
 * Unlike `buildLandmark`, `spec.x/z` are the footprint centre, as the place plan
 * publishes them. The returned meshes are already at `groundY` (the scene's
 * plate lift) and the protected volume is the exact world AABB of the rotated
 * final mesh, so a camera registration does not need `collectProtectedVolumes`
 * (which cannot see mesh overhangs or the vertical lift).
 */
export function buildPlacedLandmark(spec: BuildingSpec, groundY: number): PlacedLandmark {
  const frame = towerFrame(spec);
  const builder = new MeshBuilder();
  // Build local, then apply the plate lift once in the bake pose. The bake is
  // the single vertical-placement seam for this API, so every vertex shifts by
  // exactly `groundY` and the caller adds no scene transform.
  buildLandmarkGeometry(frame.spec, { builder, groundY: 0 });
  const built: BuiltBuilding = {
    id: spec.id,
    meshes: bakeMeshes(builder, { ...localPose(frame.spec), groundY }),
    palette: spec.palette,
    accent: spec.accent,
  };
  return {
    built,
    protectedVolume: enclosedVolume(spec.id, built.meshes ?? [], [frame.origin.x, groundY, frame.origin.z]),
  };
}
