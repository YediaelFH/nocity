/**
 * Apartment assembler for the B boundary (city-renderer Task 7.1).
 *
 * The apartment is the residential counterpart of the café: a taller, flatter
 * mass with stacked windows, flush Juliet balconies, a residential entrance and
 * a roof made of the things a roof actually carries (stair head, water tank,
 * vents, AC units, planters). It deliberately uses no shopfront grammar: no
 * wide glazed frontage, no awning band and no open sales bay.
 *
 * Only the initial intent exists here. The approved blockout's grown apartment
 * is spatial evidence, not a production growth contract; asking this assembler
 * for a developed form fails explicitly instead of silently scaling the base.
 *
 * Base and entrance are separate parts and fixed by construction, so any later
 * apartment form can keep them without this task adding user-facing growth.
 *
 * Pure data and math: no PlayCanvas, no DOM, no clock and no unseeded random.
 */
import { box } from '../../core/kit';
import type { Box } from '../../core/kit';
import { mulberry32 } from '../../core/prng';
import { PLATE } from '../layout';
import { boundsOfBoxes } from './types';
import type { AssemblyAnchors, AssemblyInput, AssemblyOutput, AssemblyPart } from './types';
import { FACE_INSET, siteFrame } from './siteFrame';
import type { SiteFrame } from './siteFrame';

const APARTMENT = {
  plinth: 0.18,
  faceInset: FACE_INSET,
  roofSlab: 0.18,
  trim: 0.12,
  wall: 0.12,
  body: {
    width: 2.85,
    depth: 2.45,
    floors: 3,
    floorHeight: 2.2,
    roofWidth: 2.95,
  },
  door: { width: 0.76, height: 1.95 },
  sign: { width: 0.9, height: 0.24, depth: 0.06, yAbovePlinth: 2.38 },
} as const;

const bodyBottomY = (): number => PLATE + APARTMENT.plinth;
const bodyHeight = (): number => APARTMENT.body.floors * APARTMENT.body.floorHeight;
const bodyY = (): number => bodyBottomY() + bodyHeight() / 2;
const floorBaseY = (floor: number): number => bodyBottomY() + floor * APARTMENT.body.floorHeight;
const roofBaseY = (): number => bodyBottomY() + bodyHeight();
const roofTopY = (): number => roofBaseY() + APARTMENT.roofSlab;
const trimY = (): number => roofTopY() + APARTMENT.trim / 2;
const doorY = (): number => bodyBottomY() + APARTMENT.door.height / 2 + 0.03;
const signY = (): number => bodyBottomY() + APARTMENT.sign.yAbovePlinth;

/** The fixed entrance on the site entry line. */
function entrancePart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'entrance',
    boxes: [
      box(frame.entryX, doorY(), frame.faceZ, APARTMENT.door.width, APARTMENT.door.height, 0.08, 'door'),
      // A lit transom and two narrow lit sidelights mark the residential
      // entrance without turning the ground floor into a shopfront.
      box(frame.entryX, doorY() + APARTMENT.door.height / 2 + 0.12, frame.faceZ, 0.7, 0.2, 0.04, 'glass'),
      box(frame.entryX - 0.62, bodyBottomY() + 1.3, frame.faceZ, 0.16, 1.3, 0.04, 'glass'),
      box(frame.entryX + 0.62, bodyBottomY() + 1.3, frame.faceZ, 0.16, 1.3, 0.04, 'glass'),
    ],
  };
}

/** The fixed title sign on the frontage plane, centred above the door. */
function signPart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'sign',
    boxes: [
      box(frame.entryX, signY(), frame.faceZ, APARTMENT.sign.width, APARTMENT.sign.height, APARTMENT.sign.depth, 'sign'),
    ],
  };
}

/** The plinth is the base every later apartment form must keep. */
function foundationPart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'foundation',
    boxes: [
      box(
        frame.entryX,
        PLATE + APARTMENT.plinth / 2,
        frame.bodyZ(APARTMENT.body.depth),
        APARTMENT.body.roofWidth,
        APARTMENT.plinth,
        APARTMENT.body.depth,
        'stone',
      ),
    ],
  };
}

/** Windows and flush balconies; every box stays inside the frontage plane. */
function frontageBoxes(frame: SiteFrame): Box[] {
  const z = frame.faceBoxZ();
  const bottom = bodyBottomY();
  const boxes: Box[] = [
    // Ground-floor residential entrance: surround, canopy and lobby windows.
    box(frame.entryX - 0.47, bottom + 1.03, z, 0.08, 2.04, 0.08, 'trim'),
    box(frame.entryX + 0.47, bottom + 1.03, z, 0.08, 2.04, 0.08, 'trim'),
    box(frame.entryX, bottom + 2.07, z, 1.02, 0.08, 0.08, 'trim'),
    box(frame.entryX, bottom + 2.22, z, 1.5, 0.1, 0.08, 'trim'),
    box(frame.entryX - 0.98, bottom + 1.12, z, 0.46, 0.95, 0.07, 'window'),
    box(frame.entryX + 0.98, bottom + 1.12, z, 0.46, 0.95, 0.07, 'window'),
    // A flush threshold and two entrance planters, all inside the footprint.
    box(frame.entryX, PLATE + 0.04, z, 1.34, 0.08, 0.08, 'stone'),
    box(frame.entryX, PLATE + 0.11, z, 1.18, 0.08, 0.08, 'stone'),
    box(frame.entryX - 1.24, PLATE + 0.33, z, 0.18, 0.66, 0.08, 'plant'),
    box(frame.entryX + 1.24, PLATE + 0.33, z, 0.18, 0.66, 0.08, 'plant'),
    // Two warm entrance lamps and slim canopy brackets make the door
    // legible against the dark ground-floor wall.
    box(frame.entryX - 0.66, bottom + 2.12, z, 0.12, 0.2, 0.08, 'lamp'),
    box(frame.entryX + 0.66, bottom + 2.12, z, 0.12, 0.2, 0.08, 'lamp'),
    box(frame.entryX - 0.58, bottom + 2.32, z, 0.06, 0.26, 0.08, 'metal'),
    box(frame.entryX + 0.58, bottom + 2.32, z, 0.06, 0.26, 0.08, 'metal'),
    box(frame.entryX, bottom + 2.47, z, 1.2, 0.05, 0.06, 'lamp'),
    // Ground-floor band.
    box(frame.entryX, bottom + 0.08, z, APARTMENT.body.width - 0.18, 0.1, 0.08, 'trim'),
  ];

  for (let floor = 1; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    boxes.push(
      box(frame.entryX, base + 0.08, z, APARTMENT.body.width - 0.18, 0.1, 0.08, 'trim'),
      // Flush Juliet balcony: ledge and railing, not a projecting slab.
      box(frame.entryX, base + 0.3, z, APARTMENT.body.width - 0.48, 0.1, 0.08, 'trim'),
      box(frame.entryX, base + 0.48, z, APARTMENT.body.width - 0.52, 0.24, 0.06, 'metal'),
    );
    for (const offset of [-0.86, 0, 0.86]) {
      boxes.push(box(frame.entryX + offset, base + 1.28, z, 0.48, 0.72, 0.07, 'window'));
      // A warm stone sill under each window.
      boxes.push(box(frame.entryX + offset, base + 0.89, z, 0.54, 0.06, 0.08, 'trim'));
    }
    // Alternate floors get shutters on the outer windows, a residential cue.
    if (floor % 2 === 1) {
      for (const offset of [-1.28, 1.28]) {
        boxes.push(box(frame.entryX + offset, base + 1.28, z, 0.18, 0.72, 0.06, 'shutter'));
      }
    }
  }

  return boxes;
}

/** Side and rear surfaces, roof equipment and seeded planting. */
function detailBoxes(frame: SiteFrame, seed: number): Box[] {
  const rng = mulberry32(seed);
  const bottom = bodyBottomY();
  const half = APARTMENT.body.width / 2;
  const rearZ = frame.insideZ(APARTMENT.body.depth);
  const facadeZ = frame.faceBoxZ();
  const roof = roofTopY();
  const boxes: Box[] = [];

  for (let floor = 0; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    // One small window per side wall, staggered in depth so the sides read.
    const z = frame.bodyZ(APARTMENT.body.depth) + (floor % 2 === 0 ? -0.3 : 0.3);
    boxes.push(
      box(frame.entryX - half + 0.03, base + 1.35, z, 0.06, 0.6, 0.62, 'window'),
      box(frame.entryX + half - 0.03, base + 1.35, z, 0.06, 0.6, 0.62, 'window'),
    );
    // Rear service windows and a small AC unit on the lane side.
    boxes.push(
      box(frame.entryX, base + 1.35, rearZ + frame.outward * 0.03, 0.62, 0.56, 0.06, 'window'),
      box(frame.entryX + 0.88, base + 1.05, rearZ + frame.outward * 0.04, 0.42, 0.34, 0.08, 'metal'),
    );
  }
  // Rear service door at ground level.
  boxes.push(box(frame.entryX - 0.72, bottom + 0.9, rearZ + frame.outward * 0.03, 0.56, 1.8, 0.06, 'door'));

  // Ground-floor entrance plaque and meter box, flush on the frontage.
  boxes.push(
    box(frame.entryX + 1.16, bottom + 1.25, facadeZ, 0.2, 0.3, 0.06, 'metal'),
    box(frame.entryX - 1.2, bottom + 1.45, facadeZ, 0.16, 0.22, 0.05, 'wood'),
  );

  // Roof: stair head, water tank on legs, AC unit, vent and planter.
  const stairX = frame.entryX - 0.62;
  const stairZ = frame.bodyZ(APARTMENT.body.depth) + frame.outward * 0.32;
  boxes.push(
    box(stairX, roof + 0.6, stairZ, 0.9, 1.18, 1.0, 'wall'),
    box(stairX, roof + 1.21, stairZ, 0.96, 0.06, 1.06, 'trim'),
    box(frame.entryX + 0.72, roof + 0.3, stairZ, 0.62, 0.6, 0.62, 'metal'),
    box(frame.entryX + 0.72, roof + 0.04, stairZ, 0.7, 0.08, 0.7, 'trim'),
    box(frame.entryX + 0.08, roof + 0.22, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.45, 0.5, 0.44, 0.5, 'metal'),
    box(frame.entryX - 1.1, roof + 0.28, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.1, 0.16, 0.56, 0.16, 'metal'),
    box(frame.entryX + 1.12, roof + 0.09, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.55, 0.38, 0.18, 0.38, 'wood'),
    box(frame.entryX + 1.12, roof + 0.24, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.55, 0.26, 0.22, 0.26, 'plant'),
  );

  // Seeded small variation: a roof planter offset and a window box.
  const offset = (rng() < 0.5 ? -1 : 1) * (0.16 + rng() * 0.16);
  boxes.push(
    box(frame.entryX + offset, roof + 0.1, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.85, 0.34, 0.2, 0.34, 'wood'),
    box(frame.entryX + offset, roof + 0.26, frame.bodyZ(APARTMENT.body.depth) - frame.outward * 0.85, 0.24, 0.24, 0.24, 'plant'),
  );

  return boxes;
}

/** Builds the complete apartment initial form. Deterministic for fixed inputs. */
export function assembleApartment(input: AssemblyInput): AssemblyOutput {
  if (input.intent === 'developed') {
    throw new Error(
      'apartment growth is not implemented (city-renderer Task 7.1); only the initial form is in scope',
    );
  }

  const frame = siteFrame(input.site, APARTMENT.faceInset);
  const { width, depth, roofWidth } = APARTMENT.body;
  const parts: AssemblyPart[] = [
    foundationPart(frame),
    {
      id: 'core',
      boxes: [box(frame.entryX, bodyY(), frame.bodyZ(depth), width, bodyHeight(), depth, 'wall')],
    },
    { id: 'frontage', boxes: frontageBoxes(frame) },
    {
      id: 'roof',
      boxes: [
        box(frame.entryX, roofBaseY() + APARTMENT.roofSlab / 2, frame.bodyZ(depth), roofWidth, APARTMENT.roofSlab, depth, 'roof'),
        box(frame.entryX, trimY(), frame.bodyZ(depth), roofWidth - 0.06, APARTMENT.trim, depth - 0.04, 'trim'),
      ],
    },
    entrancePart(frame),
    signPart(frame),
    { id: 'detail', boxes: detailBoxes(frame, input.seed) },
  ];

  const boxes = parts.flatMap((part) => part.boxes);
  const anchors: AssemblyAnchors = {
    entry: { x: frame.entryX, y: doorY(), z: frame.entryZ },
    approach: { x: input.site.approach.x, y: PLATE, z: input.site.approach.z },
    sign: {
      x: frame.entryX,
      y: signY(),
      z: frame.faceZ,
      w: APARTMENT.sign.width,
      h: APARTMENT.sign.height,
    },
  };

  return {
    schema: 'city-renderer/assembly@1',
    threadId: input.threadId,
    family: input.family,
    intent: input.intent,
    siteKey: input.site.siteKey,
    facing: input.site.facing,
    boxes,
    parts,
    bounds: boundsOfBoxes(boxes),
    anchors,
  };
}
