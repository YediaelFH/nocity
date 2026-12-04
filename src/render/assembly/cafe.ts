/**
 * Café assembler for the B boundary (city-renderer Task 5.1 / 7.1).
 *
 * The approved manual café pair is reinterpreted as a real two-storey café:
 * a recessed open terrace/loggia behind a low street railing, a warm glazed
 * shopfront with mullions and an interior room behind it, a set-back upper
 * storey with a balcony carried to the entry line, a mansard roof with a dormer,
 * chimney and planted edge, and a lower annex on the developed intent.
 *
 * Growth stays horizontal: the developed intent widens the base and adds the
 * annex, while the entrance, sign, foundation core and both storey levels stay
 * exactly where the initial intent put them. The change is one deterministic
 * function of the assembler inputs, not a swap between two staged meshes.
 *
 * Every box stays inside the reserved site footprint. Depth is created by
 * recessing the ground-floor café plane, never by projecting past the entry
 * line; face-plane boxes top out at the entry line (face inset 0.04, depth 0.08).
 *
 * Pure data and math: no PlayCanvas, no DOM, no clock and no unseeded random.
 */
import { box } from '../../core/kit';
import type { Box } from '../../core/kit';
import { mulberry32 } from '../../core/prng';
import { PLATE } from '../layout';
import { boundsOfBoxes } from './types';
import type { AssemblyAnchors, AssemblyInput, AssemblyIntent, AssemblyOutput, AssemblyPart } from './types';
import { FACE_INSET, siteFrame } from './siteFrame';
import type { SiteFrame } from './siteFrame';

/** How far the façade plane sits behind the site entry line. Exported for evidence checks. */
export const CAFE_FACE_INSET = FACE_INSET;

/** Café proportions: two storeys over a recessed ground-floor terrace. */
const CAFE = {
  /** Top of the plinth above the plate, i.e. the ground-floor datum. */
  plinth: 0.18,
  faceInset: CAFE_FACE_INSET,
  wall: 0.12,
  slab: 0.06,
  trim: 0.14,
  ground: { height: 2.8, recess: 1.15 },
  upper: { height: 2.6, setback: 0.4 },
  roof: { deck: 0.16, tiers: 4, tierHeight: 0.2 },
  door: { width: 0.72, height: 1.9 },
  sign: { width: 1.02, height: 0.26, depth: 0.06, yAbovePlinth: 2.12 },
  initial: {
    bodyWidth: 2.35,
    /** Foundation is the body plus a 0.02 lip on each side. */
    foundationWidth: 2.39,
    depth: 2.0,
  },
  developed: {
    mainWidth: 2.0,
    /** Shifted west so the entrance stays in the main bay. */
    mainOffset: -0.55,
    annexWidth: 1.08,
    /** Annex starts at the main bay's east face. */
    annexOffset: 0.99,
    foundationWidth: 3.22,
    depth: 2.25,
  },
} as const;

const bodyBottomY = (): number => PLATE + CAFE.plinth;
const eaveY = (): number => bodyBottomY() + CAFE.ground.height + CAFE.upper.height;
const signY = (): number => bodyBottomY() + CAFE.sign.yAbovePlinth;
const doorY = (): number => bodyBottomY() + CAFE.door.height / 2 + 0.03;
const plinthY = (): number => PLATE + CAFE.plinth / 2;

interface CafeBody {
  cx: number;
  width: number;
  depth: number;
  upper: boolean;
  hasDoor: boolean;
}

function bodies(intent: AssemblyIntent): CafeBody[] {
  if (intent === 'initial') {
    return [
      {
        cx: 0,
        width: CAFE.initial.bodyWidth,
        depth: CAFE.initial.depth,
        upper: true,
        hasDoor: true,
      },
    ];
  }
  return [
    {
      cx: CAFE.developed.mainOffset,
      width: CAFE.developed.mainWidth,
      depth: CAFE.developed.depth,
      upper: true,
      hasDoor: true,
    },
    {
      cx: CAFE.developed.annexOffset,
      width: CAFE.developed.annexWidth,
      depth: CAFE.developed.depth,
      upper: false,
      hasDoor: false,
    },
  ];
}

/** Centre z of a box whose near face sits `depth` behind the façade plane. */
function behindFace(frame: SiteFrame, depth: number): number {
  return frame.insideZ(depth);
}

// ---------------------------------------------------------------------------
// Fixed parts: foundation, entrance, sign
// ---------------------------------------------------------------------------

/** The fixed plinth core of the initial café. */
function initialFoundationPart(frame: SiteFrame): Box[] {
  return [
    box(
      frame.entryX,
      plinthY(),
      frame.bodyZ(CAFE.initial.depth),
      CAFE.initial.foundationWidth,
      CAFE.plinth,
      CAFE.initial.depth,
      'stone',
    ),
  ];
}

function foundationPart(frame: SiteFrame, intent: AssemblyIntent): AssemblyPart {
  if (intent === 'initial') {
    return { id: 'foundation', boxes: initialFoundationPart(frame) };
  }

  // The initial plinth box is preserved and the wing extends it west and east.
  const fixed = initialFoundationPart(frame);
  const extensionWidth = (CAFE.developed.foundationWidth - CAFE.initial.foundationWidth) / 2;
  const westX = frame.entryX - CAFE.initial.foundationWidth / 2 - extensionWidth / 2;
  const eastX = frame.entryX + CAFE.initial.foundationWidth / 2 + extensionWidth / 2;
  const z = frame.bodyZ(CAFE.developed.depth);
  const depth = CAFE.developed.depth;
  const rearStripDepth = CAFE.developed.depth - CAFE.initial.depth;
  const rearStripZ = frame.bodyZ(CAFE.developed.depth) - frame.outward * (CAFE.initial.depth / 2);
  return {
    id: 'foundation',
    boxes: [
      ...fixed,
      box(westX, plinthY(), z, extensionWidth, CAFE.plinth, depth, 'stone'),
      box(eastX, plinthY(), z, extensionWidth, CAFE.plinth, depth, 'stone'),
      box(frame.entryX, plinthY(), rearStripZ, CAFE.initial.foundationWidth, CAFE.plinth, rearStripDepth, 'stone'),
    ],
  };
}

/**
 * The fixed entrance: a glazed café door in a timber frame. The door's outer
 * face is flush with the entry line, so the assembled bounds never leave the
 * site footprint and the door is legible instead of a dark rectangle.
 */
function entrancePart(frame: SiteFrame): AssemblyPart {
  const bottom = bodyBottomY();
  const doorBottom = bottom + 0.03;
  const width = CAFE.door.width;
  const height = CAFE.door.height;
  const centerY = doorBottom + height / 2;
  const stile = 0.07;
  const rail = 0.1;
  const z = frame.faceZ;
  return {
    id: 'entrance',
    boxes: [
      // Order matters for the shared anchor checks: the first door box is the
      // centred bottom rail, on the entry line.
      box(frame.entryX, doorBottom + rail / 2, z, width, rail, 0.08, 'door'),
      box(frame.entryX - (width - stile) / 2, centerY, z, stile, height, 0.08, 'door'),
      box(frame.entryX + (width - stile) / 2, centerY, z, stile, height, 0.08, 'door'),
      box(frame.entryX, doorBottom + height - rail / 2, z, width, rail, 0.08, 'door'),
      box(frame.entryX, centerY + 0.01, z, width - stile * 2, height - rail * 2, 0.04, 'glass'),
      box(frame.entryX, doorBottom + height + 0.1, z, width - 0.1, 0.12, 0.04, 'glass'),
    ],
  };
}

/** The fixed title sign on the frontage plane, centred above the door. */
function signPart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'sign',
    boxes: [box(frame.entryX, signY(), frame.faceZ, CAFE.sign.width, CAFE.sign.height, CAFE.sign.depth, 'sign')],
  };
}

// ---------------------------------------------------------------------------
// Core: the storey shells, recessed shopfront and entrance vestibule
// ---------------------------------------------------------------------------

/**
 * Mullioned glazing at the recessed shopfront plane. The door bay is left open
 * on bodies that carry the entrance; the annex glazes its full width.
 */
function shopfront(frame: SiteFrame, body: CafeBody, bottom: number): Box[] {
  const recess = CAFE.ground.recess;
  const wall = CAFE.wall;
  const height = CAFE.ground.height - 0.45;
  const y = bottom + 0.22 + height / 2;
  const glassZ = behindFace(frame, recess + 0.04);
  const trimZ = behindFace(frame, recess + 0.02);
  const left = frame.entryX + body.cx - body.width / 2 + wall;
  const right = frame.entryX + body.cx + body.width / 2 - wall;
  const gapHalf = CAFE.door.width / 2 + 0.12;
  const gapL = frame.entryX - gapHalf;
  const gapR = frame.entryX + gapHalf;
  const runs: [number, number][] = [];
  const push = (a: number, b: number): void => {
    if (b - a > 0.1) runs.push([a, b]);
  };
  if (body.hasDoor) {
    push(left, Math.min(gapL, right));
    push(Math.max(gapR, left), right);
  } else {
    push(left, right);
  }

  const boxes: Box[] = [];
  for (const [a, b] of runs) {
    const width = b - a;
    const cx = (a + b) / 2;
    boxes.push(box(cx, y, glassZ, width, height, 0.06, 'glass'));
    const panes = Math.max(1, Math.round(width / 0.28));
    for (let i = 1; i < panes; i++) {
      boxes.push(box(a + (width * i) / panes, y, trimZ, 0.04, height, 0.1, 'trim'));
    }
    boxes.push(box(cx, bottom + 1.82, trimZ, width, 0.05, 0.1, 'trim'));
    boxes.push(box(cx, bottom + 0.13, trimZ, width, 0.18, 0.1, 'wood'));
  }
  return boxes;
}

/** Two short side walls and a ceiling that carry the entrance through to the front. */
function vestibule(frame: SiteFrame, bottom: number): Box[] {
  const recess = CAFE.ground.recess;
  const z = behindFace(frame, recess / 2);
  const height = 2.5;
  return [
    box(frame.entryX - (CAFE.door.width / 2 + 0.08), bottom + height / 2, z, 0.08, height, recess, 'wall'),
    box(frame.entryX + (CAFE.door.width / 2 + 0.08), bottom + height / 2, z, 0.08, height, recess, 'wall'),
    box(frame.entryX, bottom + height, z, CAFE.door.width + 0.24, 0.12, recess, 'wood'),
  ];
}

/** The structural shell of one body: storeys, recessed shopfront and vestibule. */
function shellBoxes(frame: SiteFrame, body: CafeBody): Box[] {
  const bottom = bodyBottomY();
  const gH = CAFE.ground.height;
  const wall = CAFE.wall;
  const { width, depth, upper } = body;
  const cx = frame.entryX + body.cx;
  const half = width / 2;
  const recessZ = behindFace(frame, CAFE.ground.recess + wall / 2);
  const boxes: Box[] = [];

  // Ground floor: floor slab, side walls and rear wall.
  boxes.push(box(cx, bottom + CAFE.slab / 2, frame.bodyZ(depth), width, CAFE.slab, depth, 'wood'));
  boxes.push(box(cx - (half - wall / 2), bottom + gH / 2, frame.bodyZ(depth), wall, gH, depth, 'wall'));
  boxes.push(box(cx + (half - wall / 2), bottom + gH / 2, frame.bodyZ(depth), wall, gH, depth, 'wall'));
  boxes.push(box(cx, bottom + gH / 2, frame.insideZ(depth - wall / 2), width, gH, wall, 'wall'));

  // Recessed shopfront piers and glazing.
  boxes.push(box(cx - (half - wall / 2), bottom + gH / 2, recessZ, wall, gH, wall, 'wall'));
  boxes.push(box(cx + (half - wall / 2), bottom + gH / 2, recessZ, wall, gH, wall, 'wall'));
  boxes.push(...shopfront(frame, body, bottom));

  if (upper) {
    const setback = CAFE.upper.setback;
    const uH = CAFE.upper.height;
    const uDepth = depth - setback;
    const uBottom = bottom + gH;
    boxes.push(
      box(cx - (half - wall / 2), uBottom + uH / 2, frame.insideZ(setback + uDepth / 2), wall, uH, uDepth, 'wall'),
    );
    boxes.push(
      box(cx + (half - wall / 2), uBottom + uH / 2, frame.insideZ(setback + uDepth / 2), wall, uH, uDepth, 'wall'),
    );
    boxes.push(box(cx, uBottom + uH / 2, frame.insideZ(depth - wall / 2), width, uH, wall, 'wall'));
    // Front wall of the set-back upper storey; the windows sit just proud.
    boxes.push(box(cx, uBottom + uH / 2, behindFace(frame, setback + wall / 2), width, uH, wall, 'wall'));
    // Balcony floor carried out to the entry line, plus the storey string course.
    boxes.push(
      box(cx, uBottom + 0.03, behindFace(frame, (setback + 0.06) / 2), width, 0.06, setback + 0.06, 'stone'),
      box(cx, uBottom + 0.09, behindFace(frame, 0.03), width, 0.04, 0.06, 'trim'),
      box(cx, uBottom, behindFace(frame, setback + 0.06), width, 0.12, 0.12, 'trim'),
    );
  }

  if (body.hasDoor) boxes.push(...vestibule(frame, bottom));
  return boxes;
}

// ---------------------------------------------------------------------------
// Interior: a real room behind the recessed glazing
// ---------------------------------------------------------------------------

function interiorBoxes(frame: SiteFrame, body: CafeBody): Box[] {
  const bottom = bodyBottomY();
  const cx = frame.entryX + body.cx;
  const roomFront = CAFE.ground.recess + 0.08;
  const roomBack = body.depth - CAFE.wall - 0.06;
  const mid = (roomFront + roomBack) / 2;
  const depth = roomBack - roomFront;
  const w = body.width - 0.36;
  const boxes: Box[] = [
    // Floor runner from the glazing into the room.
    box(cx, bottom + 0.02, behindFace(frame, mid), w, 0.04, depth, 'wood'),
    // Counter and its top.
    box(
      cx + 0.18,
      bottom + 0.5,
      behindFace(frame, roomFront + depth * 0.35),
      Math.min(0.9, w * 0.6),
      1.0,
      0.36,
      'wood',
    ),
    box(
      cx + 0.18,
      bottom + 1.03,
      behindFace(frame, roomFront + depth * 0.35),
      Math.min(0.98, w * 0.66),
      0.06,
      0.42,
      'trim',
    ),
    // Back bar: a lit plane, shelves and stacked crockery.
    box(cx, bottom + 1.0, behindFace(frame, roomBack - 0.05), w, 1.45, 0.1, 'glass'),
    box(cx + 0.16, bottom + 1.62, behindFace(frame, roomBack - 0.22), Math.min(1.0, w * 0.7), 0.06, 0.18, 'wood'),
    box(cx + 0.16, bottom + 1.9, behindFace(frame, roomBack - 0.22), Math.min(1.0, w * 0.7), 0.06, 0.18, 'wood'),
    // Pendant lamps and a plant.
    box(cx - w * 0.28, bottom + 2.32, behindFace(frame, roomFront + depth * 0.4), 0.24, 0.08, 0.24, 'lamp'),
    box(cx + w * 0.3, bottom + 2.32, behindFace(frame, roomFront + depth * 0.55), 0.1, 0.1, 0.1, 'lamp'),
    box(cx - w * 0.42, bottom + 1.34, behindFace(frame, roomFront + depth * 0.3), 0.18, 0.22, 0.18, 'plant'),
    // Menu board over the counter.
    box(cx + 0.18, bottom + 2.06, behindFace(frame, roomBack - 0.18), Math.min(0.6, w * 0.42), 0.34, 0.04, 'wood'),
    // Side reveals and a pale ceiling keep the room legible from an oblique view.
    box(cx - w / 2, bottom + 1.4, behindFace(frame, mid), 0.05, 1.9, depth, 'wall'),
    box(cx + w / 2, bottom + 1.4, behindFace(frame, mid), 0.05, 1.9, depth, 'wall'),
    box(cx, bottom + 2.55, behindFace(frame, mid), w, 0.05, depth, 'wall'),
    // Stools and a small side table.
    box(cx - w * 0.36, bottom + 0.27, behindFace(frame, roomFront + 0.22), 0.15, 0.54, 0.15, 'wood'),
    box(cx - w * 0.2, bottom + 0.27, behindFace(frame, roomFront + 0.22), 0.15, 0.54, 0.15, 'wood'),
    box(cx + w * 0.32, bottom + 0.52, behindFace(frame, roomFront + depth * 0.2), 0.3, 0.05, 0.3, 'wood'),
  ];

  // Shelves of bottles, one row of small boxes per shelf.
  for (const shelf of [1.5, 1.78, 2.06]) {
    for (let i = 0; i < 5; i++) {
      boxes.push(
        box(
          cx - 0.32 + i * 0.16,
          bottom + shelf + 0.09,
          behindFace(frame, roomBack - 0.14),
          0.06,
          0.16,
          0.06,
          i % 2 === 0 ? 'glass' : 'wood',
        ),
      );
    }
    boxes.push(box(cx, bottom + shelf, behindFace(frame, roomBack - 0.14), 0.86, 0.04, 0.14, 'wood'));
  }

  return boxes;
}

function interiorPart(frame: SiteFrame, intent: AssemblyIntent): AssemblyPart {
  return { id: 'interior', boxes: bodies(intent).flatMap((body) => interiorBoxes(frame, body)) };
}

// ---------------------------------------------------------------------------
// Roof: mansard tiers, dormer, chimney and planted edge
// ---------------------------------------------------------------------------

function roofPart(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  const bottom = bodyBottomY();
  const boxes: Box[] = [];
  const list = bodies(intent);

  for (const body of list) {
    const cx = frame.entryX + body.cx;
    const eave = body.upper ? eaveY() : bottom + CAFE.ground.height;
    const setback = body.upper ? CAFE.upper.setback : 0;
    const roofDepth = body.depth - setback;
    const roofZ = frame.insideZ(setback + roofDepth / 2);

    boxes.push(box(cx, eave + CAFE.roof.deck / 2, roofZ, body.width + 0.1, CAFE.roof.deck, roofDepth, 'roof'));

    let width = body.width + 0.1;
    let depth = roofDepth;
    let y = eave + CAFE.roof.deck;
    for (let tier = 0; tier < CAFE.roof.tiers; tier++) {
      width -= 0.12;
      depth -= 0.1;
      // Each tier is split across the roof so the mansard reads as courses.
      const segments = 6;
      for (let i = 0; i < segments; i++) {
        const sx = cx - width / 2 + (width * (i + 0.5)) / segments;
        boxes.push(
          box(sx, y + CAFE.roof.tierHeight / 2, roofZ, width / segments + 0.02, CAFE.roof.tierHeight, depth, 'roof'),
        );
      }
      y += CAFE.roof.tierHeight;
    }
    boxes.push(box(cx, y + 0.03, roofZ, width * 0.82, 0.06, depth * 0.82, 'trim'));

    // Planted roof edge: a continuous trough with plant clusters, so the
    // silhouette stays clean instead of a row of teeth.
    const edgeZ = frame.insideZ(setback + 0.16);
    boxes.push(box(cx, eave + CAFE.roof.deck + 0.08, edgeZ, body.width - 0.2, 0.16, 0.16, 'soil'));
    for (let i = 0; i < 24; i++) {
      const x = cx - (body.width - 0.4) / 2 + (i * (body.width - 0.4)) / 23;
      boxes.push(box(x, eave + CAFE.roof.deck + 0.2, edgeZ, 0.08, 0.16 + (i % 3) * 0.03, 0.08, 'plant'));
    }
  }

  // Dormer and chimney belong to the main two-storey body so the developed
  // annex keeps its own lower silhouette.
  const main = list.find((body) => body.upper);
  if (main) {
    const eave = eaveY();
    const setback = CAFE.upper.setback;
    const mainX = frame.entryX + main.cx;
    const dormerX = mainX - 0.45;
    const dormerZ = behindFace(frame, setback + 0.18);
    boxes.push(
      box(dormerX, eave + CAFE.roof.deck + 0.35, dormerZ, 0.52, 0.6, 0.5, 'wall'),
      box(dormerX, eave + CAFE.roof.deck + 0.35, behindFace(frame, setback + 0.02), 0.36, 0.34, 0.06, 'window'),
      box(dormerX, eave + CAFE.roof.deck + 0.7, dormerZ, 0.6, 0.08, 0.56, 'roof'),
      box(dormerX, eave + CAFE.roof.deck + 0.76, dormerZ, 0.44, 0.06, 0.4, 'trim'),
    );

    const chimneyX = mainX + 0.42;
    const chimneyZ = behindFace(frame, main.depth - 0.34);
    const chimneyBase = eave + CAFE.roof.deck;
    const chimneyHeight = intent === 'developed' ? 1.17 : 1.05;
    boxes.push(
      box(chimneyX, chimneyBase + chimneyHeight / 2, chimneyZ, 0.28, chimneyHeight, 0.28, 'wall'),
      box(chimneyX, chimneyBase + chimneyHeight + 0.04, chimneyZ, 0.36, 0.08, 0.36, 'trim'),
      box(chimneyX, chimneyBase + 0.2, chimneyZ, 0.32, 0.1, 0.32, 'stone'),
    );
  }

  return boxes;
}

// ---------------------------------------------------------------------------
// Frontage: face-plane elements only
// ---------------------------------------------------------------------------

function frontageBoxes(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  const z = frame.faceBoxZ();
  const bottom = bodyBottomY();
  const boxes: Box[] = [];

  for (const body of bodies(intent)) {
    const cx = frame.entryX + body.cx;
    // Canopy/fascia front edge. It carries the fixed sign and caps the loggia.
    boxes.push(box(cx, bottom + 2.55, z, body.width, 0.6, 0.08, 'trim'));
    if (body.upper) {
      // Glass balustrade of the balcony, carried out to the entry line, with a
      // metal handrail so it reads as a railing rather than a shop window.
      for (const off of [-0.62, 0, 0.62]) {
        boxes.push(box(cx + off, bottom + CAFE.ground.height + 0.3, z, 0.46, 0.7, 0.06, 'glass'));
      }
      boxes.push(box(cx, bottom + CAFE.ground.height + 0.68, z, body.width - 0.2, 0.05, 0.06, 'metal'));
    }
  }

  // Door frame and a warm lamp on the face plane.
  boxes.push(
    box(frame.entryX - 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
    box(frame.entryX + 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
    box(frame.entryX, bottom + 1.98, z, 0.93, 0.07, 0.08, 'trim'),
    box(frame.entryX - 1.02, bottom + 1.5, z, 0.2, 0.36, 0.05, 'wood'),
    box(frame.entryX + 1.02, bottom + 2.08, z, 0.14, 0.18, 0.08, 'lamp'),
  );

  // Warm lamps under the fascia edge, so the loggia spills light onto the street.
  for (const off of [-0.9, -0.45, 0.45, 0.9]) {
    boxes.push(box(frame.entryX + off, bottom + 2.22, z, 0.1, 0.14, 0.08, 'lamp'));
  }

  return boxes;
}

// ---------------------------------------------------------------------------
// Detail: terrace furniture, upper windows, roof-side detail and seeded life
// ---------------------------------------------------------------------------

function chair(x: number, baseY: number, z: number): Box[] {
  const seatY = baseY + 0.45;
  return [
    box(x, seatY, z, 0.24, 0.04, 0.24, 'wood'),
    box(x, seatY + 0.23, z + 0.1, 0.24, 0.42, 0.04, 'wood'),
    box(x - 0.09, baseY + 0.225, z - 0.08, 0.03, 0.45, 0.03, 'metal'),
    box(x + 0.09, baseY + 0.225, z - 0.08, 0.03, 0.45, 0.03, 'metal'),
    box(x - 0.09, baseY + 0.225, z + 0.08, 0.03, 0.45, 0.03, 'metal'),
    box(x + 0.09, baseY + 0.225, z + 0.08, 0.03, 0.45, 0.03, 'metal'),
  ];
}

function tableSet(x: number, baseY: number, z: number, rng: () => number): Box[] {
  const lean = (rng() - 0.5) * 0.04;
  return [
    box(x, baseY + 0.74, z, 0.38, 0.04, 0.38, 'wood'),
    box(x, baseY + 0.5, z, 0.07, 0.48, 0.07, 'metal'),
    box(x, baseY + 0.01, z, 0.3, 0.02, 0.3, 'metal'),
    ...chair(x - 0.28, baseY, z + lean),
    ...chair(x + 0.28, baseY, z - lean),
    box(x - 0.07, baseY + 0.8, z, 0.06, 0.11, 0.06, 'glass'),
    box(x + 0.1, baseY + 0.78, z + 0.04, 0.1, 0.05, 0.1, 'wood'),
    box(x, baseY + 0.85, z - 0.06, 0.04, 0.18, 0.04, 'metal'),
  ];
}

function planter(x: number, baseY: number, z: number, rng: () => number): Box[] {
  const n = 4 + Math.floor(rng() * 3);
  const boxes = [box(x, baseY + 0.2, z, 0.22, 0.4, 0.22, 'wood')];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    boxes.push(
      box(x + Math.cos(a) * 0.07, baseY + 0.48 + (i % 2) * 0.05, z + Math.sin(a) * 0.07, 0.08, 0.16, 0.08, 'plant'),
    );
  }
  return boxes;
}

function railing(cx: number, width: number, baseY: number, z: number, height: number): Box[] {
  const boxes = [
    box(cx, baseY + 0.04, z, width, 0.06, 0.06, 'metal'),
    box(cx, baseY + height, z, width, 0.05, 0.06, 'metal'),
  ];
  const count = Math.max(4, Math.floor(width / 0.07));
  for (let i = 0; i <= count; i++) {
    boxes.push(box(cx - width / 2 + (width * i) / count, baseY + height / 2, z, 0.025, height, 0.025, 'metal'));
  }
  return boxes;
}

function upperWindow(frame: SiteFrame, x: number, baseY: number, setback: number): Box[] {
  const z = behindFace(frame, setback + 0.02);
  const y = baseY + 1.25;
  const shutterZ = behindFace(frame, setback + 0.01);
  const boxes: Box[] = [
    box(x, y, z, 0.42, 1.0, 0.05, 'window'),
    box(x - 0.24, y, z, 0.05, 1.08, 0.08, 'trim'),
    box(x + 0.24, y, z, 0.05, 1.08, 0.08, 'trim'),
    box(x, y + 0.52, z, 0.5, 0.05, 0.08, 'trim'),
    box(x, y - 0.52, z, 0.5, 0.05, 0.08, 'trim'),
    box(x, y, z, 0.03, 1.0, 0.06, 'trim'),
    box(x, y + 0.18, z, 0.42, 0.03, 0.06, 'trim'),
    box(x, y - 0.55, behindFace(frame, setback - 0.03), 0.54, 0.06, 0.16, 'stone'),
    box(x, y - 0.68, z, 0.5, 0.14, 0.14, 'wood'),
  ];
  for (const s of [-1, 1]) {
    const sx = x + s * 0.33;
    boxes.push(box(sx, y, shutterZ, 0.16, 1.0, 0.05, 'shutter'));
    for (let i = 0; i < 6; i++) {
      boxes.push(box(sx, y - 0.4 + i * 0.16, behindFace(frame, setback), 0.14, 0.03, 0.03, 'trim'));
    }
  }
  for (let i = 0; i < 6; i++) {
    boxes.push(box(x - 0.2 + i * 0.08, y - 0.6, behindFace(frame, setback - 0.03), 0.06, 0.12, 0.06, 'plant'));
  }
  // A warm wall lantern on each window bay.
  boxes.push(box(x + 0.34, baseY + 2.4, behindFace(frame, setback + 0.02), 0.1, 0.16, 0.1, 'lamp'));
  return boxes;
}

function sideRearBoxes(frame: SiteFrame, body: CafeBody): Box[] {
  const bottom = bodyBottomY();
  const { width, depth, upper } = body;
  const cx = frame.entryX + body.cx;
  const floors = upper ? 2 : 1;
  const boxes: Box[] = [];
  for (let floor = 0; floor < floors; floor++) {
    const y = bottom + floor * CAFE.ground.height + 1.4;
    const z = frame.bodyZ(depth) + (floor % 2 === 0 ? -0.3 : 0.3);
    for (const s of [-1, 1]) {
      const x = cx + s * (width / 2 - 0.01);
      boxes.push(
        box(x, y, z, 0.05, 0.6, 0.6, 'window'),
        box(x, y + 0.34, z, 0.06, 0.06, 0.68, 'trim'),
        box(x, y - 0.34, z, 0.06, 0.06, 0.68, 'trim'),
      );
    }
  }
  const rear = frame.insideZ(depth - 0.03);
  const doorW = Math.min(0.52, width * 0.45);
  const winW = Math.min(0.5, width * 0.4);
  boxes.push(
    box(cx - width * 0.18, bottom + 0.85, rear, doorW, 1.7, 0.06, 'door'),
    box(cx + width * 0.16, bottom + 1.55, rear, winW, 0.42, 0.06, 'window'),
  );
  if (upper) {
    boxes.push(
      box(cx + width * 0.16, bottom + CAFE.ground.height + 1.55, rear, winW, 0.42, 0.06, 'window'),
      box(cx - width * 0.2, bottom + CAFE.ground.height + 1.0, rear, 0.36, 0.32, 0.08, 'metal'),
    );
  }
  boxes.push(box(cx + width * 0.28, bottom + 0.6, rear, Math.min(0.34, width * 0.3), 0.3, 0.08, 'metal'));
  return boxes;
}

function detailBoxes(frame: SiteFrame, intent: AssemblyIntent, seed: number): Box[] {
  const rng = mulberry32(seed);
  const bottom = bodyBottomY();
  const list = bodies(intent);
  const main = list.find((body) => body.upper) ?? list[0]!;
  const boxes: Box[] = [];

  // Ground terrace pockets either side of the entrance vestibule.
  const mainX = frame.entryX + main.cx;
  const vestHalf = CAFE.door.width / 2 + 0.12;
  const leftEdge = mainX - main.width / 2 + CAFE.wall;
  const rightEdge = mainX + main.width / 2 - CAFE.wall;
  const pockets: [number, number][] = [];
  if (rightEdge - (frame.entryX + vestHalf) > 0.3) pockets.push([frame.entryX + vestHalf, rightEdge]);
  if (frame.entryX - vestHalf - leftEdge > 0.3) pockets.push([leftEdge, frame.entryX - vestHalf]);

  for (const [a, b] of pockets) {
    const cx = (a + b) / 2;
    const width = b - a;
    // Terrace decking planks.
    for (let i = 0; i < 10; i++) {
      boxes.push(box(cx, bottom + 0.02, behindFace(frame, 0.14 + i * 0.1), width - 0.08, 0.03, 0.08, 'wood'));
    }
    boxes.push(...tableSet(cx, bottom, behindFace(frame, 0.62), rng));
    boxes.push(...railing(cx, width, bottom, behindFace(frame, 0.05), 0.45));
    boxes.push(...planter(cx + (rng() - 0.5) * 0.2, bottom, behindFace(frame, 0.92), rng));
    // Parasol over the terrace table, tucked under the garage-height fascia.
    const ux = cx + width * 0.24;
    boxes.push(
      box(ux, bottom + 0.95, behindFace(frame, 0.5), 0.04, 1.9, 0.04, 'metal'),
      box(ux, bottom + 1.92, behindFace(frame, 0.5), 0.62, 0.05, 0.62, 'fabric'),
      box(ux, bottom + 1.84, behindFace(frame, 0.5), 0.5, 0.1, 0.5, 'fabric'),
    );
  }

  // Upper balcony furniture carried to the face edge.
  const upperBase = bottom + CAFE.ground.height;
  for (const off of [-0.6, 0, 0.6]) {
    boxes.push(...tableSet(mainX + off, upperBase, behindFace(frame, 0.26), rng));
  }

  // Upper windows, shutters and flower boxes on the set-back wall.
  for (const body of list.filter((candidate) => candidate.upper)) {
    const bodyX = frame.entryX + body.cx;
    for (const off of [-0.62, 0, 0.62]) {
      boxes.push(...upperWindow(frame, bodyX + off, upperBase, CAFE.upper.setback));
    }
    // Upper-storey cafe awnings pegged into the balcony.
    for (const off of [-0.62, 0, 0.62]) {
      const x = bodyX + off;
      boxes.push(
        box(x, upperBase + 1.98, behindFace(frame, CAFE.upper.setback - 0.02), 0.62, 0.06, 0.3, 'fabric'),
        box(x, upperBase + 1.86, behindFace(frame, CAFE.upper.setback - 0.16), 0.62, 0.12, 0.04, 'fabric'),
        box(x - 0.28, upperBase + 1.88, behindFace(frame, CAFE.upper.setback + 0.06), 0.04, 0.22, 0.04, 'metal'),
        box(x + 0.28, upperBase + 1.88, behindFace(frame, CAFE.upper.setback + 0.06), 0.04, 0.22, 0.04, 'metal'),
      );
    }
    // Flower pots resting on the balcony rail.
    for (const off of [-0.74, -0.3, 0.3, 0.74]) {
      boxes.push(
        box(bodyX + off, upperBase + 0.96, frame.insideZ(0.06), 0.14, 0.12, 0.12, 'wood'),
        box(bodyX + off, upperBase + 1.06, frame.insideZ(0.06), 0.1, 0.14, 0.1, 'plant'),
      );
    }
    // Metal posts between the glass balustrade panels.
    for (const off of [-0.9, -0.32, 0.32, 0.9]) {
      boxes.push(box(bodyX + off, upperBase + 0.55, frame.insideZ(0.02), 0.05, 0.9, 0.05, 'metal'));
    }
  }

  // String lights across the balcony and vines down the upper walls.
  const lights = 40;
  for (let i = 0; i < lights; i++) {
    const t = i / (lights - 1);
    const x = mainX - main.width / 2 + 0.2 + t * (main.width - 0.4);
    const y = upperBase + 1.75 + Math.sin(t * Math.PI) * 0.12;
    boxes.push(box(x, y, frame.insideZ(0.03), 0.05, 0.08, 0.05, 'lamp'));
  }
  boxes.push(box(mainX, upperBase + 1.86, frame.insideZ(0.03), main.width - 0.3, 0.02, 0.02, 'metal'));

  for (let i = 0; i < 40; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = mainX + side * (main.width / 2 + 0.01);
    const y = upperBase + 0.1 + (i / 40) * 2.4;
    boxes.push(box(x, y, behindFace(frame, 0.3 + (i % 4) * 0.18), 0.08, 0.18, 0.12, 'plant'));
  }

  // Warm pendants under the loggia canopy and a chalkboard by the door.
  for (let i = 0; i < 6; i++) {
    boxes.push(box(mainX - 0.7 + i * 0.28, bottom + 2.56, behindFace(frame, 0.4), 0.08, 0.14, 0.08, 'lamp'));
  }
  boxes.push(
    box(frame.entryX - 1.02, bottom + 0.55, frame.insideZ(0.34), 0.3, 0.7, 0.06, 'wood'),
    box(frame.entryX - 1.06, bottom + 0.55, frame.insideZ(0.3), 0.06, 0.8, 0.06, 'wood'),
    box(frame.entryX - 0.98, bottom + 0.55, frame.insideZ(0.3), 0.06, 0.8, 0.06, 'wood'),
    box(frame.entryX - 1.0, bottom + 0.55, frame.insideZ(0.3), 0.16, 0.42, 0.02, 'sign'),
  );

  // Side, rear and roof-side detail; keeps the form complete from every angle.
  for (const body of list) boxes.push(...sideRearBoxes(frame, body));

  return boxes;
}

/** Builds one café form from the boundary input. Deterministic for fixed inputs. */
export function assembleCafe(input: AssemblyInput): AssemblyOutput {
  const frame = siteFrame(input.site, CAFE.faceInset);
  const { intent } = input;
  const list = bodies(intent);
  const parts: AssemblyPart[] = [
    foundationPart(frame, intent),
    { id: 'core', boxes: list.filter((body) => body.upper).flatMap((body) => shellBoxes(frame, body)) },
    interiorPart(frame, intent),
  ];

  if (intent === 'developed') {
    parts.push({ id: 'wing', boxes: list.filter((body) => !body.upper).flatMap((body) => shellBoxes(frame, body)) });
  }

  parts.push(
    { id: 'roof', boxes: roofPart(frame, intent) },
    { id: 'frontage', boxes: frontageBoxes(frame, intent) },
    entrancePart(frame),
    signPart(frame),
    { id: 'detail', boxes: detailBoxes(frame, intent, input.seed) },
  );

  const boxes = parts.flatMap((part) => part.boxes);
  const anchors: AssemblyAnchors = {
    entry: { x: frame.entryX, y: doorY(), z: frame.entryZ },
    approach: {
      x: input.site.approach.x,
      y: PLATE,
      z: input.site.approach.z,
    },
    sign: { x: frame.entryX, y: signY(), z: frame.faceZ, w: CAFE.sign.width, h: CAFE.sign.height },
  };

  return {
    schema: 'city-renderer/assembly@1',
    threadId: input.threadId,
    family: input.family,
    intent,
    siteKey: input.site.siteKey,
    facing: input.site.facing,
    boxes,
    parts,
    bounds: boundsOfBoxes(boxes),
    anchors,
  };
}
