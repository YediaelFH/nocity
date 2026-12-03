/**
 * Café assembler for the B boundary (city-renderer Task 5.1).
 *
 * The spatial reference is the approved manual café pair from
 * `docs/city-renderer/reviews/01-blockout/comparison.json`: a low single-bay
 * café that develops into a wider ground-floor main bay plus a lower annex.
 * The approved change widens ~31% and rises ~10%, and the entrance stays on
 * the same site entry line. This module expresses that change as one
 * deterministic function of the assembler inputs, not as a swap between two
 * separately staged meshes.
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

/** How far the façade plane sits behind the site entry line. Exported for evidence checks. */
export const CAFE_FACE_INSET = 0.04;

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

/**
 * Site frame: `outward` is the site-space z direction toward the street.
 * The building lies on the opposite side of the entry line, and the façade
 * plane is inset by `faceInset` so frontage boxes are visible from outside.
 */
interface SiteFrame {
  entryX: number;
  entryZ: number;
  outward: 1 | -1;
  faceZ: number;
  bodyZ: (depth: number) => number;
}

function siteFrame(site: AssemblyInput['site']): SiteFrame {
  const outward: 1 | -1 = site.facing === 'south' ? 1 : -1;
  return {
    entryX: site.entry.x,
    entryZ: site.entry.z,
    outward,
    faceZ: site.entry.z - outward * CAFE.faceInset,
    bodyZ: (depth) => site.entry.z - outward * (depth / 2 + CAFE.faceInset),
  };
}

const plinthY = (): number => PLATE + CAFE.plinth / 2;
const bodyY = (height: number): number => PLATE + CAFE.plinth + height / 2;
const roofY = (height: number): number => PLATE + CAFE.plinth + height + CAFE.roofSlab / 2;
const roofTopY = (height: number): number => PLATE + CAFE.plinth + height + CAFE.roofSlab;
const trimY = (height: number): number => PLATE + CAFE.plinth + height + CAFE.roofSlab + CAFE.trim / 2;
const doorY = (): number => PLATE + CAFE.plinth + CAFE.door.height / 2 + 0.03;
const signY = (): number => PLATE + CAFE.plinth + CAFE.sign.yAbovePlinth;

/**
 * Planter lift picked so the plant top matches the approved manual masses:
 * 3.36 initial and 3.68 developed. The planter still sits on its own roof.
 */
const plantLift = (intent: AssemblyIntent): number => (intent === 'initial' ? 0.21 : 0.18);

/**
 * The fixed entrance: the door is flush with the entry line, so it is the same
 * box in both intents and the assembled bounds never leave the site footprint.
 */
function entrancePart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'entrance',
    boxes: [box(frame.entryX, doorY(), frame.faceZ, CAFE.door.width, CAFE.door.height, 0.08, 'door')],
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
    const depth = CAFE.initial.depth;
    return [
      ...planter(frame.entryX + side(), roofTopY(CAFE.initial.bodyHeight), frame.bodyZ(depth) - frame.outward * 0.3),
    ];
  }

  const tertiary = side();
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

function roofBoxes(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  if (intent === 'initial') {
    const { bodyWidth, bodyHeight, depth } = CAFE.initial;
    return [
      box(frame.entryX, roofY(bodyHeight), frame.bodyZ(depth), bodyWidth + 0.1, CAFE.roofSlab, depth, 'roof'),
      box(frame.entryX, trimY(bodyHeight), frame.bodyZ(depth), bodyWidth * 0.86, CAFE.trim, depth * 0.9, 'trim'),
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
  ];
}

function frontageBoxes(frame: SiteFrame, intent: AssemblyIntent): Box[] {
  const glassZ = frame.faceZ;
  // The door is 0.72 wide; glazing stays clear of its volume and the fixed
  // sign/pilaster, so no frontage box intersects another one.
  if (intent === 'initial') {
    return [
      box(frame.entryX + 0.72, PLATE + CAFE.plinth + 0.92, glassZ, 0.62, 1.45, 0.08, 'glass'),
      box(frame.entryX - 0.72, PLATE + CAFE.plinth + 1.3, glassZ, 0.46, 0.85, 0.07, 'window'),
    ];
  }

  return [
    box(frame.entryX - 0.92, PLATE + CAFE.plinth + 0.94, glassZ, 0.95, 1.5, 0.08, 'glass'),
    box(frame.entryX + CAFE.developed.annexOffset, PLATE + CAFE.plinth + 1.0, glassZ, 0.72, 1.2, 0.08, 'glass'),
    // A shallow pilaster marks the joint between the main bay and the wing.
    box(frame.entryX + 0.56, bodyY(CAFE.developed.annexHeight), glassZ, 0.06, CAFE.developed.annexHeight, 0.08, 'trim'),
  ];
}

/** Builds one café form from the boundary input. Deterministic for fixed inputs. */
export function assembleCafe(input: AssemblyInput): AssemblyOutput {
  const frame = siteFrame(input.site);
  const { intent } = input;
  const parts: AssemblyPart[] = [foundationPart(frame, intent)];

  if (intent === 'initial') {
    const { bodyWidth, bodyHeight, depth } = CAFE.initial;
    parts.push({
      id: 'core',
      boxes: [box(frame.entryX, bodyY(bodyHeight), frame.bodyZ(depth), bodyWidth, bodyHeight, depth, 'wall')],
    });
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
