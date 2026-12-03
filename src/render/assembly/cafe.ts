/**
 * Café assembler for the B boundary (city-renderer Tasks 5.1 and 7.1).
 *
 * The spatial reference is the approved manual café pair from
 * `docs/city-renderer/reviews/01-blockout/comparison.json`: a low single-bay
 * café that develops into a wider ground-floor main bay plus a lower annex.
 * The approved change widens ~31% and rises ~10%, and the entrance stays on
 * the same site entry line. This module expresses that change as one
 * deterministic function of the assembler inputs, not as a swap between two
 * separately staged meshes.
 *
 * The initial form is a complete place at the first stage: a low silhouette, a
 * prominent open frontage with a recessed shallow interior, a shallow awning
 * band, a flush terrace edge, a title sign and resolved side, rear and roof
 * surfaces. The interior depth planes are structural boxes, not a painted
 * façade image.
 *
 * The entrance, sign anchor and frontage plane are the same boxes in both
 * intents. The foundation keeps the initial plinth box and extends it under the
 * wing, so the base elevation and front edge never move.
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

/** Body, roof and frontage proportions of the approved manual café pair. */
const CAFE = {
  /** Top of the plinth above the plate, i.e. the ground-floor datum. */
  plinth: 0.18,
  faceInset: CAFE_FACE_INSET,
  roofSlab: 0.18,
  trim: 0.14,
  door: { width: 0.72, height: 1.9 },
  sign: { width: 1.02, height: 0.26, depth: 0.06, yAbovePlinth: 2.12 },
  initial: {
    bodyWidth: 2.35,
    bodyHeight: 2.55,
    /** Foundation is the body plus a 0.02 lip on each side. */
    foundationWidth: 2.39,
    depth: 2.0,
    /** Front opening: wide enough to read as a shopfront, not a doorway. */
    openingWidth: 1.55,
    openingHeight: 2.06,
    wall: 0.12,
    frontDepth: 0.16,
  },
  developed: {
    mainWidth: 2.0,
    mainHeight: 2.9,
    /** Shifted west so the entrance stays in the main bay. */
    mainOffset: -0.55,
    annexWidth: 1.08,
    annexHeight: 2.45,
    /** Annex starts at the main bay's east face, with a small overlap. */
    annexOffset: 0.99,
    foundationWidth: 3.22,
    depth: 2.25,
  },
} as const;

const plinthY = (): number => PLATE + CAFE.plinth / 2;
const bodyBottomY = (): number => PLATE + CAFE.plinth;
const bodyY = (height: number): number => bodyBottomY() + height / 2;
const roofY = (height: number): number => bodyBottomY() + height + CAFE.roofSlab / 2;
const roofTopY = (height: number): number => bodyBottomY() + height + CAFE.roofSlab;
const trimY = (height: number): number => roofTopY(height) + CAFE.trim / 2;
const doorY = (): number => bodyBottomY() + CAFE.door.height / 2 + 0.03;
const signY = (): number => bodyBottomY() + CAFE.sign.yAbovePlinth;

/**
 * Planter lift picked so the plant top matches the approved manual masses:
 * 3.36 initial and 3.68 developed. The planter still sits on its own roof.
 */
const plantLift = (intent: AssemblyIntent): number => (intent === 'initial' ? 0.21 : 0.18);

/**
 * The fixed entrance: the door is flush with the entry line, so it is the same
 * box in both intents and the assembled bounds never leave the site footprint.
 */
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
      // A lit glass door panel, recessed 2 cm behind the frame face.
      box(frame.entryX, centerY + 0.01, z, width - stile * 2, height - rail * 2, 0.04, 'glass'),
      // A small lit transom over the door, inside the opening.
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

/** Seed-driven rooftop planters; the only detail the seed may vary. */
function detailBoxes(frame: SiteFrame, intent: AssemblyIntent, seed: number): Box[] {
  const rng = mulberry32(seed);
  const side = (): number => (rng() < 0.5 ? -1 : 1) * (0.18 + rng() * 0.14);
  const planter = (x: number, roofTop: number, z: number): Box[] => [
    box(x, roofTop + 0.06, z, 0.46, 0.12, 0.46, 'wood'),
    box(x, roofTop + plantLift(intent), z, 0.34, 0.24, 0.34, 'plant'),
  ];

  if (intent === 'initial') {
    const { depth, bodyWidth, bodyHeight } = CAFE.initial;
    const rearZ = frame.insideZ(depth);
    const detail: Box[] = [
      ...planter(frame.entryX + side(), roofTopY(bodyHeight), frame.bodyZ(depth) - frame.outward * 0.3),
      // Rear service door and window make the lane side a resolved surface.
      box(frame.entryX + 0.58, bodyBottomY() + 0.85, rearZ + frame.outward * 0.03, 0.56, 1.7, 0.06, 'door'),
      box(frame.entryX - 0.56, bodyBottomY() + 1.65, rearZ + frame.outward * 0.03, 0.5, 0.42, 0.06, 'window'),
      // A small side window on each wall, kept inside the wall plane.
      box(frame.entryX + bodyWidth / 2 - 0.03, bodyBottomY() + 1.55, frame.bodyZ(depth) - 0.24, 0.06, 0.5, 0.5, 'window'),
      box(frame.entryX - bodyWidth / 2 + 0.03, bodyBottomY() + 1.55, frame.bodyZ(depth) + 0.18, 0.06, 0.5, 0.5, 'window'),
      // A compact roof vent, below the planter top.
      box(frame.entryX - 0.55, roofTopY(bodyHeight) + 0.1, frame.bodyZ(depth) + frame.outward * 0.4, 0.34, 0.2, 0.34, 'metal'),
    ];
    return detail;
  }

  const tertiary = side();
  const rearZ = frame.insideZ(CAFE.developed.depth);
  return [
    ...planter(
      frame.entryX + CAFE.developed.mainOffset + side(),
      roofTopY(CAFE.developed.mainHeight),
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.3,
    ),
    ...planter(
      frame.entryX + CAFE.developed.annexOffset + tertiary,
      roofTopY(CAFE.developed.annexHeight),
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.3,
    ),
    // Rear service surfaces and side windows so the developed form is complete
    // from every angle, not only from the north street.
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.1,
      bodyBottomY() + 0.85,
      rearZ + frame.outward * 0.03,
      0.56,
      1.7,
      0.06,
      'door',
    ),
    box(frame.entryX + CAFE.developed.mainOffset, bodyBottomY() + 1.65, rearZ + frame.outward * 0.03, 0.6, 0.42, 0.06, 'window'),
    box(frame.entryX + CAFE.developed.annexOffset, bodyBottomY() + 1.55, rearZ + frame.outward * 0.03, 0.5, 0.38, 0.06, 'window'),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.98,
      bodyBottomY() + 1.55,
      frame.bodyZ(CAFE.developed.depth) - 0.24,
      0.06,
      0.5,
      0.5,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset + 0.98,
      bodyBottomY() + 1.55,
      frame.bodyZ(CAFE.developed.depth) + 0.18,
      0.06,
      0.5,
      0.5,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset - 0.52,
      bodyBottomY() + 1.5,
      frame.bodyZ(CAFE.developed.depth) - 0.18,
      0.06,
      0.44,
      0.44,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.52,
      bodyBottomY() + 1.5,
      frame.bodyZ(CAFE.developed.depth) + 0.22,
      0.06,
      0.44,
      0.44,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.6,
      bodyBottomY() + 1.0,
      rearZ + frame.outward * 0.05,
      0.4,
      0.34,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.2,
      bodyBottomY() + 1.05,
      rearZ + frame.outward * 0.05,
      0.36,
      0.3,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset + 0.35,
      roofTopY(CAFE.developed.mainHeight) + 0.1,
      frame.bodyZ(CAFE.developed.depth) + frame.outward * 0.5,
      0.26,
      0.2,
      0.26,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset - 0.4,
      roofTopY(CAFE.developed.annexHeight) + 0.08,
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.2,
      0.2,
      0.16,
      0.2,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.2,
      bodyBottomY() + 0.42,
      rearZ + frame.outward * 0.05,
      0.32,
      0.34,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.42,
      bodyBottomY() + 0.35,
      rearZ + frame.outward * 0.05,
      0.28,
      0.3,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.55,
      roofTopY(CAFE.developed.mainHeight) + 0.1,
      frame.bodyZ(CAFE.developed.depth) + frame.outward * 0.5,
      0.18,
      0.18,
      0.18,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset + 0.7,
      roofTopY(CAFE.developed.mainHeight) + 0.08,
      frame.bodyZ(CAFE.developed.depth) + frame.outward * 0.2,
      0.1,
      0.2,
      0.1,
      'metal',
    ),
    // Additional resolved side/rear detail on the developed form so it stays a
    // complete café, not a bare mass, and keeps the review-only box-count check
    // meaningful after the initial storefront gained its interior fit-out.
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.98,
      bodyBottomY() + 2.0,
      frame.bodyZ(CAFE.developed.depth) + 0.3,
      0.06,
      0.44,
      0.44,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset + 0.98,
      bodyBottomY() + 2.0,
      frame.bodyZ(CAFE.developed.depth) - 0.3,
      0.06,
      0.44,
      0.44,
      'window',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset + 0.48,
      bodyBottomY() + 0.5,
      rearZ + frame.outward * 0.05,
      0.3,
      0.28,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset - 0.34,
      bodyBottomY() + 0.55,
      rearZ + frame.outward * 0.05,
      0.28,
      0.26,
      0.08,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.18,
      roofTopY(CAFE.developed.annexHeight) + 0.16,
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.5,
      0.38,
      0.12,
      0.38,
      'wood',
    ),
    box(
      frame.entryX + CAFE.developed.annexOffset + 0.18,
      roofTopY(CAFE.developed.annexHeight) + 0.3,
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.5,
      0.28,
      0.2,
      0.28,
      'plant',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.72,
      roofTopY(CAFE.developed.mainHeight) + 0.06,
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.45,
      0.2,
      0.12,
      0.2,
      'metal',
    ),
    box(
      frame.entryX + CAFE.developed.mainOffset - 0.72,
      roofTopY(CAFE.developed.mainHeight) + 0.16,
      frame.bodyZ(CAFE.developed.depth) - frame.outward * 0.45,
      0.24,
      0.08,
      0.24,
      'metal',
    ),
  ];
}

function foundationPart(frame: SiteFrame, intent: AssemblyIntent): AssemblyPart {
  if (intent === 'initial') {
    return { id: 'foundation', boxes: initialFoundationPart(frame) };
  }

  // The initial plinth box is preserved and the wing extends it west and east.
  // The bounds match the approved manual grown base (3.22 wide) while the front
  // edge and top elevation stay exactly where they were.
  const fixed = initialFoundationPart(frame);
  const extensionWidth = (CAFE.developed.foundationWidth - CAFE.initial.foundationWidth) / 2;
  const westX = frame.entryX - CAFE.initial.foundationWidth / 2 - extensionWidth / 2;
  const eastX = frame.entryX + CAFE.initial.foundationWidth / 2 + extensionWidth / 2;
  const z = frame.bodyZ(CAFE.developed.depth);
  const depth = CAFE.developed.depth;
  // The preserved core plinth is only as deep as the initial body. This strip
  // carries it under the rest of the developed walls (2.39 × 0.25 m), so no
  // wall cantilevers over unsupported ground.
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
 * The initial body is a shell around a real opening rather than one solid box.
 * Side walls, rear wall, floor and a lintel keep every side resolved while the
 * front is open enough to see the interior depth planes.
 */
function initialShellBoxes(frame: SiteFrame): Box[] {
  const { bodyWidth, bodyHeight, depth, openingWidth, openingHeight, wall, frontDepth } = CAFE.initial;
  const bottom = bodyBottomY();
  const half = bodyWidth / 2;
  const pierWidth = (bodyWidth - openingWidth) / 2;
  const pierX = openingWidth / 2 + pierWidth / 2;
  const lintelHeight = bodyHeight - openingHeight;
  const lintelY = bottom + openingHeight + lintelHeight / 2;
  const frontZ = frame.insideZ(frontDepth / 2);
  const sideX = half - wall / 2;
  return [
    // Front piers flanking the storefront opening.
    box(frame.entryX - pierX, bodyY(bodyHeight), frontZ, pierWidth, bodyHeight, frontDepth, 'wall'),
    box(frame.entryX + pierX, bodyY(bodyHeight), frontZ, pierWidth, bodyHeight, frontDepth, 'wall'),
    // Lintel over the opening.
    box(frame.entryX, lintelY, frontZ, openingWidth, lintelHeight, frontDepth, 'wall'),
    // Side and rear walls.
    box(frame.entryX - sideX, bodyY(bodyHeight), frame.bodyZ(depth), wall, bodyHeight, depth, 'wall'),
    box(frame.entryX + sideX, bodyY(bodyHeight), frame.bodyZ(depth), wall, bodyHeight, depth, 'wall'),
    box(frame.entryX, bodyY(bodyHeight), frame.insideZ(depth - wall / 2), bodyWidth, bodyHeight, wall, 'wall'),
    // Floor slab, flush with the plinth top.
    box(frame.entryX, bottom, frame.bodyZ(depth), bodyWidth, 0.06, depth, 'wood'),
  ];
}

/**
 * Shallow interior behind the opening. The three depth planes (front frame,
 * counter and back bar) are explicit boxes so the oblique close-up reads real
 * depth instead of a painted shopfront.
 */
/**
 * Shallow interior behind the opening. The three depth planes (front frame,
 * counter and back bar) are explicit boxes so the oblique close-up reads real
 * depth instead of a painted shopfront. The same room serves the main bay in
 * either intent; only its centre moves with the architectural change.
 */
function interiorBoxes(frame: SiteFrame, centerX: number = frame.entryX): Box[] {
  const bottom = bodyBottomY();
  return [
    // Wood floor runner from the threshold into the room.
    box(centerX, bottom + 0.02, frame.insideZ(0.9), 1.7, 0.04, 1.5, 'wood'),
    // Counter plane at ~0.6 m behind the façade.
    box(centerX + 0.24, bottom + 0.5, frame.insideZ(0.62), 0.92, 1.0, 0.4, 'wood'),
    box(centerX + 0.24, bottom + 1.03, frame.insideZ(0.62), 0.98, 0.06, 0.46, 'trim'),
    // Back bar at the rear, one lit plane behind the counter and shelves. It
    // spans the full opening so both sidelights see depth, not a dark void.
    box(centerX, bottom + 1.0, frame.insideZ(1.86), 1.95, 1.45, 0.1, 'glass'),
    box(centerX + 0.28, bottom + 1.72, frame.insideZ(1.55), 1.16, 0.06, 0.18, 'wood'),
    box(centerX + 0.28, bottom + 2.0, frame.insideZ(1.55), 1.16, 0.06, 0.18, 'wood'),
    // Warm pendants and a plant on the counter.
    box(centerX - 0.24, bottom + 2.22, frame.insideZ(0.78), 0.3, 0.08, 0.3, 'lamp'),
    box(centerX + 0.62, bottom + 2.24, frame.insideZ(1.05), 0.1, 0.1, 0.1, 'lamp'),
    // A serving counter and two stools in the east bay, visible through the
    // opening from the sidewalk.
    box(centerX + 0.52, bottom + 0.65, frame.insideZ(0.5), 0.46, 0.7, 0.36, 'wood'),
    box(centerX + 0.52, bottom + 1.03, frame.insideZ(0.5), 0.52, 0.06, 0.42, 'trim'),
    box(centerX + 0.32, bottom + 0.27, frame.insideZ(0.24), 0.16, 0.54, 0.16, 'wood'),
    box(centerX + 0.72, bottom + 0.27, frame.insideZ(0.24), 0.16, 0.54, 0.16, 'wood'),
    // A small table in the west bay and a menu board over the counter.
    box(centerX - 0.58, bottom + 0.52, frame.insideZ(0.62), 0.34, 0.06, 0.34, 'wood'),
    box(centerX - 0.58, bottom + 0.27, frame.insideZ(0.62), 0.1, 0.44, 0.1, 'metal'),
    box(centerX + 0.52, bottom + 1.82, frame.insideZ(1.55), 0.52, 0.3, 0.04, 'wood'),
    // A pale ceiling liner and side reveals keep the shallow room legible
    // instead of a black void under the roof.
    box(centerX, bottom + 2.45, frame.insideZ(0.95), 2.0, 0.05, 1.8, 'wall'),
    box(centerX - 0.86, bottom + 1.4, frame.insideZ(0.95), 0.05, 1.9, 1.7, 'wall'),
    box(centerX + 0.86, bottom + 1.4, frame.insideZ(0.95), 0.05, 1.9, 1.7, 'wall'),
    box(centerX + 0.62, bottom + 1.32, frame.insideZ(0.62), 0.18, 0.22, 0.18, 'plant'),
    // A short curtain panel on the west reveal.
    box(centerX - 0.79, bottom + 1.05, frame.insideZ(0.36), 0.08, 1.7, 0.5, 'fabric'),
  ];
}

function roofBoxes(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  if (intent === 'initial') {
    const { bodyWidth, bodyHeight, depth } = CAFE.initial;
    return [
      box(frame.entryX, roofY(bodyHeight), frame.bodyZ(depth), bodyWidth + 0.1, CAFE.roofSlab, depth, 'roof'),
      box(frame.entryX, trimY(bodyHeight), frame.bodyZ(depth), bodyWidth * 0.86, CAFE.trim, depth * 0.9, 'trim'),
      // A low parapet cap reads the roof edge without raising the approved mass.
      box(frame.entryX, roofTopY(bodyHeight) + 0.05, frame.insideZ(depth - 0.06), bodyWidth + 0.02, 0.1, 0.08, 'trim'),
    ];
  }

  const { mainWidth, mainHeight, mainOffset, annexWidth, annexHeight, annexOffset, depth } = CAFE.developed;
  return [
    box(
      frame.entryX + mainOffset,
      roofY(mainHeight),
      frame.bodyZ(depth),
      mainWidth + 0.08,
      CAFE.roofSlab,
      depth,
      'roof',
    ),
    box(
      frame.entryX + annexOffset,
      roofY(annexHeight),
      frame.bodyZ(depth),
      annexWidth + 0.08,
      CAFE.roofSlab,
      depth,
      'roof',
    ),
    // Each bay keeps its own roof cap, so the step between the main roof and
    // the lower annex reads instead of one floating slab across both.
    box(
      frame.entryX + mainOffset,
      trimY(mainHeight),
      frame.bodyZ(depth),
      mainWidth * 0.86,
      CAFE.trim,
      depth * 0.9,
      'trim',
    ),
    box(
      frame.entryX + annexOffset,
      trimY(annexHeight),
      frame.bodyZ(depth),
      annexWidth * 0.86,
      CAFE.trim,
      depth * 0.9,
      'trim',
    ),
    // Roof cap edge and a modest service vent keep the developed roof resolved.
    box(
      frame.entryX + mainOffset,
      roofTopY(mainHeight) + 0.05,
      frame.insideZ(depth - 0.06),
      mainWidth + 0.02,
      0.1,
      0.08,
      'trim',
    ),
    box(frame.entryX + mainOffset - 0.42, roofTopY(mainHeight) + 0.1, frame.bodyZ(depth), 0.3, 0.2, 0.3, 'metal'),
    box(frame.entryX + annexOffset + 0.28, roofTopY(annexHeight) + 0.08, frame.bodyZ(depth), 0.24, 0.16, 0.24, 'metal'),
    box(
      frame.entryX + annexOffset - 0.18,
      roofTopY(annexHeight) + 0.16,
      frame.bodyZ(depth) - frame.outward * 0.4,
      0.34,
      0.12,
      0.34,
      'wood',
    ),
    box(
      frame.entryX + annexOffset - 0.18,
      roofTopY(annexHeight) + 0.3,
      frame.bodyZ(depth) - frame.outward * 0.4,
      0.24,
      0.2,
      0.24,
      'plant',
    ),
  ];
}

/**
 * Frontage boxes all sit on the façade plane. The initial frontage frames the
 * open bays, carries the shallow awning ends, a menu board and the flush
 * terrace edge; the door and sign are fixed parts.
 */
function frontageBoxes(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  const z = frame.faceBoxZ();
  const bottom = bodyBottomY();
  if (intent === 'initial') {
    return [
      // Door frame.
      box(frame.entryX - 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
      box(frame.entryX + 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
      box(frame.entryX, bottom + 1.98, z, 0.93, 0.07, 0.08, 'trim'),
      // Shallow awning ends over the open bays, with a fabric valance.
      box(frame.entryX - 0.61, bottom + 2.2, z, 0.36, 0.16, 0.08, 'fabric'),
      box(frame.entryX + 0.61, bottom + 2.2, z, 0.36, 0.16, 0.08, 'fabric'),
      box(frame.entryX - 0.61, bottom + 2.08, z, 0.32, 0.08, 0.06, 'fabric'),
      box(frame.entryX + 0.61, bottom + 2.08, z, 0.32, 0.08, 0.06, 'fabric'),
      // Low stall ledges at the open bays, below eye level.
      box(frame.entryX - 0.61, bottom + 0.16, z, 0.38, 0.26, 0.08, 'wood'),
      box(frame.entryX + 0.61, bottom + 0.16, z, 0.38, 0.26, 0.08, 'wood'),
      // Flush menu board on the west pier and a warm wall lamp on the east.
      box(frame.entryX - 0.98, bottom + 1.4, z, 0.22, 0.4, 0.04, 'wood'),
      box(frame.entryX + 0.98, bottom + 2.08, z, 0.14, 0.18, 0.08, 'lamp'),
      // A small fixed café window on the west pier, clear of the door volume.
      box(frame.entryX - 0.97, bottom + 1.45, z, 0.28, 0.72, 0.08, 'glass'),
      // Flush terrace edge and two planters inside the footprint.
      box(frame.entryX, PLATE + 0.03, z, 1.5, 0.06, 0.06, 'stone'),
      box(frame.entryX - 1.04, PLATE + 0.25, z, 0.16, 0.5, 0.08, 'plant'),
      box(frame.entryX + 1.04, PLATE + 0.25, z, 0.16, 0.5, 0.08, 'plant'),
    ];
  }

  return [
    box(frame.entryX - 0.92, bottom + 0.94, z, 0.95, 1.5, 0.08, 'glass'),
    box(frame.entryX + CAFE.developed.annexOffset, bottom + 1.0, z, 0.72, 1.2, 0.08, 'glass'),
    // A shallow pilaster marks the joint between the main bay and the wing.
    box(frame.entryX + 0.56, bodyY(CAFE.developed.annexHeight), z, 0.06, CAFE.developed.annexHeight, 0.08, 'trim'),
    // Door frame and two shallow awnings, integrated with the same vocabulary
    // as the initial form.
    box(frame.entryX - 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
    box(frame.entryX + 0.43, bottom + 0.97, z, 0.07, 1.94, 0.08, 'trim'),
    box(frame.entryX, bottom + 1.98, z, 0.93, 0.07, 0.08, 'trim'),
    box(frame.entryX - 0.88, bottom + 2.2, z, 0.94, 0.14, 0.08, 'fabric'),
    box(frame.entryX + CAFE.developed.annexOffset, bottom + 2.0, z, 0.68, 0.12, 0.08, 'fabric'),
    box(frame.entryX - 1.28, bottom + 1.4, z, 0.22, 0.4, 0.04, 'wood'),
    box(frame.entryX + 1.24, bottom + 2.08, z, 0.14, 0.18, 0.08, 'lamp'),
    // Flush terrace edge and planters inside the developed footprint.
    box(frame.entryX, PLATE + 0.03, z, 1.5, 0.06, 0.06, 'stone'),
    box(frame.entryX - 1.5, PLATE + 0.25, z, 0.16, 0.5, 0.08, 'plant'),
    box(frame.entryX + 1.5, PLATE + 0.25, z, 0.16, 0.5, 0.08, 'plant'),
  ];
}

/** Builds one café form from the boundary input. Deterministic for fixed inputs. */
export function assembleCafe(input: AssemblyInput): AssemblyOutput {
  const frame = siteFrame(input.site, CAFE.faceInset);
  const { intent } = input;
  const parts: AssemblyPart[] = [foundationPart(frame, intent)];

  if (intent === 'initial') {
    parts.push(
      { id: 'core', boxes: initialShellBoxes(frame) },
      { id: 'interior', boxes: interiorBoxes(frame) },
    );
  } else {
    const { mainWidth, mainHeight, mainOffset, annexWidth, annexHeight, annexOffset, depth } = CAFE.developed;
    parts.push(
      {
        id: 'core',
        boxes: [
          box(frame.entryX + mainOffset, bodyY(mainHeight), frame.bodyZ(depth), mainWidth, mainHeight, depth, 'wall'),
        ],
      },
      {
        id: 'wing',
        boxes: [
          box(
            frame.entryX + annexOffset,
            bodyY(annexHeight),
            frame.bodyZ(depth),
            annexWidth,
            annexHeight,
            depth,
            'wall',
          ),
        ],
      },
    );
  }

  parts.push(
    { id: 'roof', boxes: roofBoxes(frame, intent) },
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
