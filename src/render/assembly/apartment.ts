/**
 * Apartment assembler for the B boundary (city-renderer Task 7.1).
 *
 * The apartment is the residential counterpart of the café: a taller mass with
 * a real front-wall shell, stacked loggias and iron balconies on every upper
 * floor, French doors set back behind the railings, a lit ground-floor lobby,
 * and a roof terrace carrying a parapet, pergola, water tank, stair head and
 * chimney. The top two floors step back so the silhouette is not one extruded
 * box. The ground floor keeps residential grammar: no shop glass, no open sales
 * bay and no `interior` part.
 *
 * Only the initial intent exists here. The approved blockout's grown apartment
 * is spatial evidence, not a production growth contract; asking this assembler
 * for a developed form fails explicitly instead of silently scaling the base.
 *
 * Every box stays inside the site footprint; face-plane boxes top out at the
 * entry line. Pure data and math: no PlayCanvas, no DOM, no clock and no
 * unseeded random.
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
  wall: 0.12,
  slab: 0.05,
  trim: 0.12,
  body: {
    width: 2.85,
    depth: 2.45,
    floors: 5,
    floorHeight: 2.4,
    roofWidth: 2.95,
  },
  roof: { slab: 0.18, parapet: 0.42 },
  door: { width: 0.76, height: 1.95 },
  sign: { width: 0.9, height: 0.24, depth: 0.06, yAbovePlinth: 2.38 },
  /** Top two floors step back from the face. */
  upperSetback: 0.35,
  balcony: { depth: 0.55, railing: 0.9 },
} as const;

const bodyBottomY = (): number => PLATE + APARTMENT.plinth;
const bodyHeight = (): number => APARTMENT.body.floors * APARTMENT.body.floorHeight;
const floorBaseY = (floor: number): number => bodyBottomY() + floor * APARTMENT.body.floorHeight;
const roofBaseY = (): number => bodyBottomY() + bodyHeight();
const roofTopY = (): number => roofBaseY() + APARTMENT.roof.slab;
const trimY = (): number => roofTopY() + APARTMENT.trim / 2;
const doorY = (): number => bodyBottomY() + APARTMENT.door.height / 2 + 0.03;
const signY = (): number => bodyBottomY() + APARTMENT.sign.yAbovePlinth;

/** Bay geometry: two balcony bays either side of an entrance/window centre bay. */
const BAY = {
  centrePier: 0.5,
  centrePierWidth: 0.15,
  cornerInset: 0.09,
  cornerWidth: 0.18,
  inner: 0.575,
  outer: 1.245,
} as const;

function setbackForFloor(floor: number): number {
  return floor >= APARTMENT.body.floors - 2 ? APARTMENT.upperSetback : 0;
}

/** Centre z of a box whose near face sits `depth` behind the façade plane. */
function behindFace(frame: SiteFrame, depth: number): number {
  return frame.insideZ(depth);
}

// ---------------------------------------------------------------------------
// Fixed parts: foundation, entrance, sign
// ---------------------------------------------------------------------------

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

/** The fixed entrance on the site entry line. */
function entrancePart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'entrance',
    boxes: [
      box(frame.entryX, doorY(), frame.faceZ, APARTMENT.door.width, APARTMENT.door.height, 0.08, 'door'),
      box(frame.entryX, doorY() + APARTMENT.door.height / 2 + 0.12, frame.faceZ, 0.7, 0.2, 0.04, 'glass'),
      box(frame.entryX - 0.62, bodyBottomY() + 1.3, frame.faceZ, 0.14, 1.3, 0.04, 'glass'),
      box(frame.entryX + 0.62, bodyBottomY() + 1.3, frame.faceZ, 0.14, 1.3, 0.04, 'glass'),
    ],
  };
}

/** The fixed title sign on the frontage plane, centred above the door. */
function signPart(frame: SiteFrame): AssemblyPart {
  return {
    id: 'sign',
    boxes: [
      box(
        frame.entryX,
        signY(),
        frame.faceZ,
        APARTMENT.sign.width,
        APARTMENT.sign.height,
        APARTMENT.sign.depth,
        'sign',
      ),
    ],
  };
}

// ---------------------------------------------------------------------------
// Core: side/rear walls, the front-wall shell and the balcony recesses
// ---------------------------------------------------------------------------

function corePart(frame: SiteFrame): AssemblyPart {
  const bottom = bodyBottomY();
  const { width, depth } = APARTMENT.body;
  const wall = APARTMENT.wall;
  const half = width / 2;
  const boxes: Box[] = [];

  // Rear wall and lower/upper side walls. The upper walls stop at the setback.
  boxes.push(
    box(frame.entryX, bottom + bodyHeight() / 2, frame.insideZ(depth - wall / 2), width, bodyHeight(), wall, 'wall'),
  );
  const lowerFloors = APARTMENT.body.floors - 2;
  const lowerHeight = lowerFloors * APARTMENT.body.floorHeight;
  const upperHeight = bodyHeight() - lowerHeight;
  boxes.push(
    box(
      frame.entryX - (half - wall / 2),
      bottom + lowerHeight / 2,
      frame.bodyZ(depth),
      wall,
      lowerHeight,
      depth,
      'wall',
    ),
    box(
      frame.entryX + (half - wall / 2),
      bottom + lowerHeight / 2,
      frame.bodyZ(depth),
      wall,
      lowerHeight,
      depth,
      'wall',
    ),
    box(
      frame.entryX - (half - wall / 2),
      bottom + lowerHeight + upperHeight / 2,
      frame.insideZ(APARTMENT.upperSetback + (depth - APARTMENT.upperSetback) / 2),
      wall,
      upperHeight,
      depth - APARTMENT.upperSetback,
      'wall',
    ),
    box(
      frame.entryX + (half - wall / 2),
      bottom + lowerHeight + upperHeight / 2,
      frame.insideZ(APARTMENT.upperSetback + (depth - APARTMENT.upperSetback) / 2),
      wall,
      upperHeight,
      depth - APARTMENT.upperSetback,
      'wall',
    ),
  );

  // Floor slabs.
  for (let floor = 0; floor < APARTMENT.body.floors; floor++) {
    const setback = setbackForFloor(floor);
    const slabDepth = depth - setback;
    boxes.push(
      box(
        frame.entryX,
        floorBaseY(floor) + APARTMENT.slab / 2,
        frame.insideZ(setback + slabDepth / 2),
        width - 0.08,
        APARTMENT.slab,
        slabDepth,
        'wood',
      ),
    );
  }

  // Front-wall shell: piers and spandrels per floor, with openings for the
  // balconies and the centre windows. The top floors sit back from the face.
  for (let floor = 0; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    const setback = setbackForFloor(floor);
    const z = behindFace(frame, setback + wall / 2);
    const corner = half - BAY.cornerInset;
    boxes.push(
      box(
        frame.entryX - corner,
        base + APARTMENT.body.floorHeight / 2,
        z,
        BAY.cornerWidth,
        APARTMENT.body.floorHeight,
        wall,
        'wall',
      ),
      box(
        frame.entryX + corner,
        base + APARTMENT.body.floorHeight / 2,
        z,
        BAY.cornerWidth,
        APARTMENT.body.floorHeight,
        wall,
        'wall',
      ),
      box(
        frame.entryX - BAY.centrePier,
        base + APARTMENT.body.floorHeight / 2,
        z,
        BAY.centrePierWidth,
        APARTMENT.body.floorHeight,
        wall,
        'wall',
      ),
      box(
        frame.entryX + BAY.centrePier,
        base + APARTMENT.body.floorHeight / 2,
        z,
        BAY.centrePierWidth,
        APARTMENT.body.floorHeight,
        wall,
        'wall',
      ),
      // Sill band and lintel band.
      box(frame.entryX, base + 0.14, behindFace(frame, setback + 0.04), width, 0.26, 0.1, 'trim'),
      box(
        frame.entryX,
        base + APARTMENT.body.floorHeight - 0.16,
        behindFace(frame, setback + 0.04),
        width,
        0.3,
        0.1,
        'stone',
      ),
    );
  }

  // Recessed balcony returns and back walls for every upper floor.
  for (let floor = 1; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    const setback = setbackForFloor(floor);
    const height = APARTMENT.body.floorHeight - 0.35;
    for (const sign of [-1, 1] as const) {
      const inner = frame.entryX + sign * BAY.inner;
      const outer = frame.entryX + sign * BAY.outer;
      const mid = (inner + outer) / 2;
      const bayWidth = Math.abs(outer - inner);
      boxes.push(
        box(
          inner,
          base + 0.2 + height / 2,
          behindFace(frame, setback + APARTMENT.balcony.depth / 2),
          0.08,
          height,
          APARTMENT.balcony.depth,
          'wall',
        ),
        box(
          mid,
          base + 0.2 + height / 2,
          behindFace(frame, setback + APARTMENT.balcony.depth + 0.04),
          bayWidth,
          height,
          0.08,
          'wall',
        ),
      );
    }
  }

  // Ground-floor lobby shell behind the entrance.
  boxes.push(
    box(frame.entryX, bottom + 1.3, behindFace(frame, 1.5), 1.5, 2.4, 0.08, 'wall'),
    box(frame.entryX - 0.82, bottom + 1.3, behindFace(frame, 0.9), 0.08, 2.4, 1.3, 'wall'),
    box(frame.entryX + 0.82, bottom + 1.3, behindFace(frame, 0.9), 0.08, 2.4, 1.3, 'wall'),
  );

  return { id: 'core', boxes };
}

// ---------------------------------------------------------------------------
// Frontage: face-plane windows, railings, entrance steps and canopy
// ---------------------------------------------------------------------------

function railing(cx: number, width: number, baseY: number, z: number, height: number): Box[] {
  const boxes = [
    box(cx, baseY + 0.04, z, width, 0.06, 0.06, 'metal'),
    box(cx, baseY + height, z, width, 0.05, 0.06, 'metal'),
  ];
  const count = Math.max(5, Math.floor(width / 0.07));
  for (let i = 0; i <= count; i++) {
    boxes.push(box(cx - width / 2 + (width * i) / count, baseY + height / 2, z, 0.025, height, 0.025, 'metal'));
  }
  return boxes;
}

function frontageBoxes(frame: SiteFrame): Box[] {
  const z = frame.faceBoxZ();
  const bottom = bodyBottomY();
  const boxes: Box[] = [];

  // Ground-floor side windows: two panes each, set in the residential shell.
  for (const sign of [-1, 1] as const) {
    const cx = frame.entryX + sign * ((BAY.inner + BAY.outer) / 2);
    boxes.push(
      box(cx - 0.13, bottom + 1.35, z, 0.22, 0.9, 0.07, 'window'),
      box(cx + 0.13, bottom + 1.35, z, 0.22, 0.9, 0.07, 'window'),
      box(cx, bottom + 0.88, z, 0.56, 0.06, 0.08, 'trim'),
      box(cx, bottom + 1.84, z, 0.56, 0.06, 0.08, 'trim'),
    );
  }

  // Centre-bay windows on the two floors below the setback.
  for (let floor = 1; floor < APARTMENT.body.floors - 2; floor++) {
    const base = floorBaseY(floor);
    boxes.push(
      box(frame.entryX - 0.15, base + 1.32, z, 0.26, 0.82, 0.07, 'window'),
      box(frame.entryX + 0.15, base + 1.32, z, 0.26, 0.82, 0.07, 'window'),
      box(frame.entryX, base + 0.88, z, 0.64, 0.06, 0.08, 'trim'),
      box(frame.entryX, base + 1.78, z, 0.64, 0.06, 0.08, 'trim'),
    );
  }

  // Iron railings of the lower balconies, on the face plane.
  for (let floor = 1; floor < APARTMENT.body.floors - 2; floor++) {
    const base = floorBaseY(floor) + 0.12;
    for (const sign of [-1, 1] as const) {
      const cx = frame.entryX + sign * ((BAY.inner + BAY.outer) / 2);
      boxes.push(...railing(cx, BAY.outer - BAY.inner - 0.08, base, z, APARTMENT.balcony.railing));
    }
  }

  // Residential entrance: frame, steps, mailbox and lamps.
  boxes.push(
    box(frame.entryX - 0.47, bottom + 1.03, z, 0.08, 2.04, 0.08, 'trim'),
    box(frame.entryX + 0.47, bottom + 1.03, z, 0.08, 2.04, 0.08, 'trim'),
    box(frame.entryX, bottom + 2.07, z, 1.02, 0.08, 0.08, 'trim'),
    // Steps sit on the entry line.
    box(frame.entryX, PLATE + 0.04, z, 1.34, 0.08, 0.08, 'stone'),
    box(frame.entryX, PLATE + 0.12, z, 1.18, 0.08, 0.08, 'stone'),
    box(frame.entryX, PLATE + 0.2, z, 1.02, 0.08, 0.08, 'stone'),
    // Mailbox panel and two warm entrance lamps.
    box(frame.entryX + 0.7, bottom + 1.4, z, 0.26, 0.6, 0.06, 'metal'),
    box(frame.entryX - 0.66, bottom + 2.16, z, 0.12, 0.2, 0.08, 'lamp'),
    box(frame.entryX + 0.66, bottom + 2.16, z, 0.12, 0.2, 0.08, 'lamp'),
    // Ground-floor band.
    box(frame.entryX, bottom + 0.08, z, APARTMENT.body.width - 0.18, 0.1, 0.08, 'trim'),
  );

  return boxes;
}

// ---------------------------------------------------------------------------
// Detail: balcony doors and furniture, setback windows, side/rear, roof terrace
// ---------------------------------------------------------------------------

function frenchDoors(frame: SiteFrame, cx: number, baseY: number, setback: number): Box[] {
  const z = behindFace(frame, setback + APARTMENT.balcony.depth + 0.01);
  const y = baseY + 1.15;
  const boxes: Box[] = [
    box(cx - 0.16, y, z, 0.3, 1.75, 0.05, 'window'),
    box(cx + 0.16, y, z, 0.3, 1.75, 0.05, 'window'),
    box(cx - 0.33, y, z, 0.05, 1.85, 0.08, 'trim'),
    box(cx + 0.33, y, z, 0.05, 1.85, 0.08, 'trim'),
    box(cx, y + 0.88, z, 0.68, 0.06, 0.08, 'trim'),
    box(cx, y - 0.88, z, 0.68, 0.06, 0.08, 'trim'),
    box(cx, y, z, 0.03, 1.75, 0.06, 'trim'),
  ];
  return boxes;
}

function sideRearBoxes(frame: SiteFrame): Box[] {
  const bottom = bodyBottomY();
  const { width, depth } = APARTMENT.body;
  const half = width / 2;
  const rear = frame.insideZ(depth - 0.03);
  const boxes: Box[] = [];
  for (let floor = 0; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    const sideZ = frame.bodyZ(depth) + (floor % 2 === 0 ? -0.3 : 0.3);
    boxes.push(
      box(frame.entryX - half + 0.03, base + 1.35, sideZ, 0.06, 0.6, 0.62, 'window'),
      box(frame.entryX + half - 0.03, base + 1.35, sideZ, 0.06, 0.6, 0.62, 'window'),
      box(frame.entryX - half + 0.02, base + 1.71, sideZ, 0.06, 0.06, 0.7, 'trim'),
      box(frame.entryX + half - 0.02, base + 1.71, sideZ, 0.06, 0.06, 0.7, 'trim'),
      box(frame.entryX, base + 1.35, rear, 0.62, 0.56, 0.06, 'window'),
      box(frame.entryX + 0.88, base + 1.05, rear, 0.42, 0.34, 0.08, 'metal'),
    );
  }
  boxes.push(
    box(frame.entryX - 0.72, bottom + 0.9, rear, 0.56, 1.8, 0.06, 'door'),
    box(frame.entryX + 1.16, bottom + 1.25, frame.faceBoxZ(), 0.2, 0.3, 0.06, 'metal'),
    box(frame.entryX - 1.2, bottom + 1.45, frame.faceBoxZ(), 0.16, 0.22, 0.05, 'wood'),
  );
  return boxes;
}

function roofPart(frame: SiteFrame): Box[] {
  const { depth, roofWidth } = APARTMENT.body;
  const boxes: Box[] = [
    box(
      frame.entryX,
      roofBaseY() + APARTMENT.roof.slab / 2,
      frame.bodyZ(depth),
      roofWidth,
      APARTMENT.roof.slab,
      depth,
      'roof',
    ),
    box(frame.entryX, trimY(), frame.bodyZ(depth), roofWidth - 0.06, APARTMENT.trim, depth - 0.04, 'trim'),
  ];
  const top = roofTopY();
  const half = roofWidth / 2;

  // Parapet on all four edges.
  boxes.push(
    box(
      frame.entryX,
      top + APARTMENT.roof.parapet / 2,
      frame.insideZ(0.08),
      roofWidth,
      APARTMENT.roof.parapet,
      0.12,
      'trim',
    ),
    box(
      frame.entryX,
      top + APARTMENT.roof.parapet / 2,
      frame.insideZ(depth - 0.08),
      roofWidth,
      APARTMENT.roof.parapet,
      0.12,
      'trim',
    ),
    box(
      frame.entryX - half + 0.08,
      top + APARTMENT.roof.parapet / 2,
      frame.bodyZ(depth),
      0.12,
      APARTMENT.roof.parapet,
      depth,
      'trim',
    ),
    box(
      frame.entryX + half - 0.08,
      top + APARTMENT.roof.parapet / 2,
      frame.bodyZ(depth),
      0.12,
      APARTMENT.roof.parapet,
      depth,
      'trim',
    ),
  );

  // Stair head at the rear corner.
  const stairX = frame.entryX - 0.72;
  const stairZ = frame.bodyZ(depth) + frame.outward * 0.3;
  boxes.push(
    box(stairX, top + 0.6, stairZ, 0.9, 1.2, 1.0, 'wall'),
    box(stairX, top + 1.23, stairZ, 0.96, 0.06, 1.06, 'trim'),
    box(stairX, top + 0.45, stairZ + frame.outward * 0.51, 0.5, 0.9, 0.05, 'door'),
  );

  // Water tank on four legs and a platform.
  const tankX = frame.entryX + 0.78;
  const tankZ = frame.bodyZ(depth) + frame.outward * 0.35;
  boxes.push(
    box(tankX - 0.24, top + 0.26, tankZ - 0.24, 0.06, 0.52, 0.06, 'metal'),
    box(tankX + 0.24, top + 0.26, tankZ - 0.24, 0.06, 0.52, 0.06, 'metal'),
    box(tankX - 0.24, top + 0.26, tankZ + 0.24, 0.06, 0.52, 0.06, 'metal'),
    box(tankX + 0.24, top + 0.26, tankZ + 0.24, 0.06, 0.52, 0.06, 'metal'),
    box(tankX, top + 0.54, tankZ, 0.66, 0.08, 0.66, 'trim'),
    box(tankX, top + 0.86, tankZ, 0.54, 0.56, 0.54, 'metal'),
    box(tankX, top + 1.17, tankZ, 0.58, 0.08, 0.58, 'metal'),
    box(tankX, top + 1.16, tankZ, 0.2, 0.04, 0.2, 'lamp'),
  );

  // Pergola: four posts, two beams, slats.
  const px = 0.52;
  const pz = 0.45;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      boxes.push(box(frame.entryX + sx * px, top + 0.5, frame.bodyZ(depth) + sz * pz, 0.07, 1.0, 0.07, 'wood'));
    }
  }
  boxes.push(
    box(frame.entryX, top + 1.02, frame.bodyZ(depth) - pz, px * 2 + 0.1, 0.06, 0.08, 'wood'),
    box(frame.entryX, top + 1.02, frame.bodyZ(depth) + pz, px * 2 + 0.1, 0.06, 0.08, 'wood'),
  );
  for (let i = 0; i < 12; i++) {
    boxes.push(box(frame.entryX - px + (i * px * 2) / 11, top + 1.08, frame.bodyZ(depth), 0.05, 0.06, pz * 2, 'wood'));
  }

  // Chimney and warm roof planting.
  boxes.push(
    box(frame.entryX + 1.05, top + 0.55, frame.bodyZ(depth) - frame.outward * 0.5, 0.3, 1.1, 0.3, 'wall'),
    box(frame.entryX + 1.05, top + 1.13, frame.bodyZ(depth) - frame.outward * 0.5, 0.38, 0.08, 0.38, 'trim'),
  );
  for (let i = 0; i < 10; i++) {
    const x = frame.entryX - 1.2 + i * 0.26;
    boxes.push(
      box(x, top + 0.12, frame.bodyZ(depth) - frame.outward * 0.8, 0.14, 0.16, 0.14, 'wood'),
      box(x, top + 0.24, frame.bodyZ(depth) - frame.outward * 0.8, 0.1, 0.16, 0.1, 'plant'),
    );
  }
  // Pots along the street-side parapet.
  for (let i = 0; i < 8; i++) {
    const x = frame.entryX - 1.2 + i * 0.34;
    boxes.push(
      box(x, top + 0.14, frame.insideZ(0.24), 0.13, 0.18, 0.13, 'wood'),
      box(x, top + 0.28, frame.insideZ(0.24), 0.1, 0.16, 0.1, 'plant'),
    );
  }

  return boxes;
}

/** A small bistro table and two chairs on a balcony. */
function balconyLife(cx: number, baseY: number, z: number): Box[] {
  const boxes: Box[] = [
    box(cx, baseY + 0.62, z, 0.3, 0.03, 0.3, 'wood'),
    box(cx, baseY + 0.32, z, 0.05, 0.6, 0.05, 'metal'),
    box(cx, baseY + 0.01, z, 0.24, 0.02, 0.24, 'metal'),
  ];
  for (const sign of [-1, 1] as const) {
    boxes.push(
      box(cx + sign * 0.24, baseY + 0.36, z, 0.2, 0.03, 0.2, 'wood'),
      box(cx + sign * 0.24, baseY + 0.55, z + 0.08, 0.2, 0.34, 0.03, 'wood'),
      box(cx + sign * 0.24 - 0.07, baseY + 0.18, z - 0.06, 0.02, 0.36, 0.02, 'metal'),
      box(cx + sign * 0.24 + 0.07, baseY + 0.18, z - 0.06, 0.02, 0.36, 0.02, 'metal'),
    );
  }
  return boxes;
}

function detailBoxes(frame: SiteFrame, seed: number): Box[] {
  const rng = mulberry32(seed);
  const bottom = bodyBottomY();
  const boxes: Box[] = [];

  for (let floor = 1; floor < APARTMENT.body.floors; floor++) {
    const base = floorBaseY(floor);
    const setback = setbackForFloor(floor);

    for (const sign of [-1, 1] as const) {
      const cx = frame.entryX + sign * ((BAY.inner + BAY.outer) / 2);
      // Balcony slab carried out to the entry line.
      boxes.push(
        box(cx, base + 0.03, frame.entryZ - frame.outward * 0.275, BAY.outer - BAY.inner - 0.06, 0.06, 0.55, 'stone'),
      );
      boxes.push(...frenchDoors(frame, cx, base + 0.08, setback));
      // Railings on the stepped-back floors are detailed here; lower floors
      // already carry theirs on the face plane.
      if (setback > 0) {
        boxes.push(
          ...railing(cx, BAY.outer - BAY.inner - 0.08, base + 0.12, frame.faceBoxZ(), APARTMENT.balcony.railing),
        );
      }
      // Balcony decking, kept inside the recess.
      for (let i = 0; i < 5; i++) {
        boxes.push(
          box(
            cx,
            base + 0.08,
            behindFace(frame, setback + 0.09 + i * 0.1),
            BAY.outer - BAY.inner - 0.14,
            0.03,
            0.08,
            'wood',
          ),
        );
      }
      // Seeded life: an awning, a flower box and a laundry line.
      const pick = rng();
      if (pick < 0.55) {
        boxes.push(
          box(cx, base + 1.98, behindFace(frame, 0.27), BAY.outer - BAY.inner - 0.12, 0.05, 0.5, 'fabric'),
          box(cx, base + 1.86, frame.faceBoxZ(), BAY.outer - BAY.inner - 0.12, 0.16, 0.04, 'fabric'),
        );
      } else {
        boxes.push(
          box(cx, base + 1.95, frame.faceBoxZ(), BAY.outer - BAY.inner - 0.2, 0.02, 0.02, 'metal'),
          box(cx - 0.18, base + 1.78, frame.faceBoxZ(), 0.16, 0.34, 0.02, 'fabric'),
          box(cx + 0.14, base + 1.8, frame.faceBoxZ(), 0.14, 0.3, 0.02, 'fabric'),
        );
      }
      boxes.push(
        box(cx, base + 0.14, frame.faceBoxZ(), 0.4, 0.14, 0.08, 'wood'),
        box(cx - 0.1, base + 0.28, frame.faceBoxZ(), 0.08, 0.14, 0.08, 'plant'),
        box(cx + 0.08, base + 0.28, frame.faceBoxZ(), 0.08, 0.13, 0.08, 'plant'),
      );
      // Some balconies get a bistro table and two chairs.
      if (rng() < 0.6) {
        boxes.push(...balconyLife(cx, base + 0.1, behindFace(frame, setback + 0.34)));
      }
    }

    // Centre-bay windows on the stepped-back floors.
    if (setback > 0) {
      boxes.push(
        box(frame.entryX - 0.15, base + 1.32, behindFace(frame, setback + 0.02), 0.26, 0.82, 0.07, 'window'),
        box(frame.entryX + 0.15, base + 1.32, behindFace(frame, setback + 0.02), 0.26, 0.82, 0.07, 'window'),
        box(frame.entryX, base + 0.88, behindFace(frame, setback + 0.02), 0.64, 0.06, 0.08, 'trim'),
        box(frame.entryX, base + 1.78, behindFace(frame, setback + 0.02), 0.64, 0.06, 0.08, 'trim'),
      );
    }
    // Lower floors need the balcony volume filled in behind the railing.
    if (setback === 0 && floor === 1) {
      boxes.push(box(frame.entryX, base + 0.03, behindFace(frame, 0.3), APARTMENT.body.width - 0.3, 0.04, 0.5, 'wood'));
    }
  }

  // Entrance canopy, carried out to the entry line, and a lit lobby behind it.
  boxes.push(
    box(frame.entryX, bottom + 2.52, frame.entryZ - frame.outward * 0.3, 1.6, 0.1, 0.6, 'trim'),
    box(frame.entryX - 0.62, bottom + 2.4, frame.entryZ - frame.outward * 0.08, 0.06, 0.24, 0.06, 'metal'),
    box(frame.entryX + 0.62, bottom + 2.4, frame.entryZ - frame.outward * 0.08, 0.06, 0.24, 0.06, 'metal'),
  );

  // Setback ledge and a lit lobby behind the entrance.
  boxes.push(
    box(
      frame.entryX,
      floorBaseY(APARTMENT.body.floors - 2) + 0.02,
      behindFace(frame, APARTMENT.upperSetback / 2),
      APARTMENT.body.width,
      0.06,
      APARTMENT.upperSetback,
      'stone',
    ),
    box(frame.entryX, bottom + 0.55, behindFace(frame, 0.9), 1.3, 0.05, 0.9, 'wood'),
    box(frame.entryX, bottom + 1.4, behindFace(frame, 1.4), 1.0, 1.2, 0.06, 'lamp'),
    box(frame.entryX - 0.55, bottom + 0.9, behindFace(frame, 1.0), 0.4, 0.8, 0.3, 'wood'),
    box(frame.entryX + 0.55, bottom + 0.9, behindFace(frame, 1.0), 0.4, 0.8, 0.3, 'wood'),
    box(frame.entryX, bottom + 2.2, behindFace(frame, 0.9), 1.2, 0.06, 0.8, 'lamp'),
  );

  boxes.push(...sideRearBoxes(frame));
  return boxes;
}

/** Builds the complete apartment initial form. Deterministic for fixed inputs. */
export function assembleApartment(input: AssemblyInput): AssemblyOutput {
  if (input.intent === 'developed') {
    throw new Error('apartment growth is not implemented (city-renderer Task 7.1); only the initial form is in scope');
  }

  const frame = siteFrame(input.site, APARTMENT.faceInset);
  const parts: AssemblyPart[] = [
    foundationPart(frame),
    corePart(frame),
    { id: 'frontage', boxes: frontageBoxes(frame) },
    { id: 'roof', boxes: roofPart(frame) },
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
