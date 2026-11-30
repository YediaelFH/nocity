import type { Descriptor } from '../descriptor';
import { box } from './boxes';
import { BEACON_BEAM_HEIGHT } from './constants';
import type { Box, Frame, SignAnchor, Vec3 } from './types';

const SCAFFOLD_GAP = 0.1;
const SCAFFOLD_POLE = 0.06;
const REOPEN_BAND_HEIGHT = 0.12;
const REOPEN_BAND_GROW = 0.04;
const SIGN_DEPTH = 0.06;
const LANTERN_SIZE = 0.5;
const BEAM_WIDTH = 0.12;

/** Poles at the four corners and two plank rings around the ground floor. */
function scaffold(frame: Frame): Box[] {
  const hx = frame.width / 2 + SCAFFOLD_GAP;
  const hz = frame.depth / 2 + SCAFFOLD_GAP;
  const h = frame.floorHeight;
  const boxes: Box[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxes.push(box(sx * hx, h / 2, sz * hz, SCAFFOLD_POLE, h, SCAFFOLD_POLE, 'scaffold'));
    }
  }
  for (const y of [h * 0.45, h * 0.95]) {
    const t = SCAFFOLD_POLE / 2;
    boxes.push(
      box(0, y, hz, hx * 2, t, t, 'scaffold'),
      box(0, y, -hz, hx * 2, t, t, 'scaffold'),
      box(hx, y, 0, t, t, hz * 2, 'scaffold'),
      box(-hx, y, 0, t, t, hz * 2, 'scaffold'),
    );
  }
  return boxes;
}

/**
 * The boxes that show thread state. These are the only boxes with Reserved
 * Materials, so a scaffold, a reopen band, the sign, and the beacon look the
 * same on every archetype.
 */
export function buildOverlays(
  descriptor: Descriptor,
  frame: Frame,
  sign: SignAnchor,
  beaconAnchor: Vec3,
): Box[] {
  const boxes: Box[] = [];
  if (descriptor.floors === 1) {
    boxes.push(...scaffold(frame));
  }

  // One band per reopened floor that is drawn. Indices past the floor cap have no floor.
  const drawn = new Set(descriptor.reopenedFloors.filter((i) => i >= 0 && i < descriptor.floors));
  for (const i of [...drawn].sort((a, b) => a - b)) {
    boxes.push(
      box(
        0,
        i * frame.floorHeight + REOPEN_BAND_HEIGHT / 2,
        0,
        frame.width + 2 * REOPEN_BAND_GROW,
        REOPEN_BAND_HEIGHT,
        frame.depth + 2 * REOPEN_BAND_GROW,
        'reopen',
      ),
    );
  }

  // The sign's geometry never depends on the title; the renderer draws the title as a texture.
  boxes.push(box(sign.x, sign.y, sign.z + SIGN_DEPTH / 2, sign.w, sign.h, SIGN_DEPTH, 'sign'));

  if (descriptor.beacon) {
    const { x, y, z } = beaconAnchor;
    boxes.push(
      box(x, y + LANTERN_SIZE / 2, z, LANTERN_SIZE, LANTERN_SIZE, LANTERN_SIZE, 'beacon'),
      box(x, y + LANTERN_SIZE + BEACON_BEAM_HEIGHT / 2, z, BEAM_WIDTH, BEACON_BEAM_HEIGHT, BEAM_WIDTH, 'beacon'),
    );
  }
  return boxes;
}
