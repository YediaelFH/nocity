import { box, boxFromMin, slab } from '../boxes';
import { TILE_SIZE } from '../constants';
import type { ArchetypeModule, Box, Frame, GroundPart, Part, RoofPart, Slot } from '../types';

/** Gap kept between decorations and the tile edge. */
const EDGE_GAP = 0.01;
/** How far a facade decoration may stick out from the wall. */
const MAX_OUT = 0.3;
/** Window pane thickness in front of the wall. */
const PANE = 0.03;

/** Room between a wall at `wall` (distance from the center) and the tile edge. */
function roomOut(wall: number): number {
  return Math.max(0, Math.min(MAX_OUT, TILE_SIZE / 2 - wall - EDGE_GAP));
}

/** Facade slots on the east and west walls of the band [y0, y1]. */
function sideSlots(frame: Frame, y0: number, y1: number): Slot[] {
  const out = roomOut(frame.width / 2);
  if (out < 0.08) return [];
  const halfW = frame.width / 2;
  const z = frame.depth / 4;
  return [
    { kind: 'facade', facing: 'east', min: { x: halfW, y: y0, z: -z }, max: { x: halfW + out, y: y1, z } },
    { kind: 'facade', facing: 'west', min: { x: -halfW - out, y: y0, z: -z }, max: { x: -halfW, y: y1, z } },
  ];
}

const shophouse: ArchetypeModule = {
  id: 'shophouse',

  groundFloor({ frame }): GroundPart {
    const { width: w, depth: d, floorHeight: h } = frame;
    const front = d / 2;
    const boxes: Box[] = [
      box(0, h / 2, 0, w, h, d, 'wall'),
      // Shopfront glass, door, and a half-open rolling shutter.
      boxFromMin(-w * 0.42, h * 0.08, front, w * 0.56, h * 0.52, PANE, 'glass'),
      boxFromMin(w * 0.2, h * 0.04, front, w * 0.18, h * 0.6, PANE, 'door'),
      boxFromMin(-w * 0.42, h * 0.48, front + PANE, w * 0.56, h * 0.14, PANE, 'shutter'),
      // Shutter housing above the opening.
      boxFromMin(-w * 0.45, h * 0.62, front, w * 0.86, h * 0.06, PANE * 2, 'trim'),
    ];
    const out = roomOut(front + PANE * 2);
    const slots: Slot[] = [...sideSlots(frame, h * 0.25, h * 0.95)];
    if (out >= 0.08) {
      // Awning spot above the shopfront, below the sign.
      slots.push({
        kind: 'facade',
        facing: 'south',
        min: { x: -w * 0.45, y: h * 0.45, z: front + PANE * 2 },
        max: { x: w * 0.45, y: h * 0.7, z: front + PANE * 2 + out },
      });
    }
    const groundRoom = TILE_SIZE / 2 - front - EDGE_GAP;
    if (groundRoom >= 0.25) {
      // Pavement spots on both sides of the door.
      slots.push(
        {
          kind: 'ground',
          facing: 'up',
          min: { x: -w / 2, y: 0, z: front + 0.05 },
          max: { x: -w * 0.1, y: h * 0.8, z: front + groundRoom },
        },
        {
          kind: 'ground',
          facing: 'up',
          min: { x: w * 0.4, y: 0, z: front + 0.05 },
          max: { x: w / 2, y: h * 0.8, z: front + groundRoom },
        },
      );
    }
    return {
      boxes,
      slots,
      sign: { x: 0, y: h * 0.82, z: front, w: w * 0.7, h: h * 0.16 },
    };
  },

  upperFloor({ frame, floorIndex, rng }): Part {
    const { width: w, depth: d, floorHeight: h } = frame;
    const y0 = floorIndex * h;
    const front = d / 2;
    const boxes: Box[] = [
      box(0, y0 + h / 2, 0, w, h, d, 'wall'),
      // Trim ledge along the bottom of the floor.
      slab({ ...frame, width: w + 0.08, depth: d + 0.08 }, y0, 0.06, 0, 'trim'),
    ];
    const slots: Slot[] = [];

    const count = w > 3 ? 3 : 2;
    const winW = (w * 0.7) / count;
    const gap = (w - winW * count) / (count + 1);
    const winY = y0 + h * 0.3;
    const winH = h * 0.45;
    const ledgeOut = roomOut(front + PANE);
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + gap + i * (winW + gap);
      // Some windows have their shutters closed.
      boxes.push(boxFromMin(x, winY, front, winW, winH, PANE, rng() < 0.25 ? 'shutter' : 'window'));
      if (ledgeOut >= 0.08) {
        slots.push({
          kind: 'ledge',
          facing: 'south',
          min: { x, y: winY - 0.02, z: front + PANE },
          max: { x: x + winW, y: winY + winH * 0.8, z: front + PANE + ledgeOut },
        });
      }
    }
    // Two back windows.
    for (const x of [-w * 0.3, w * 0.1]) {
      boxes.push(boxFromMin(x, winY, -front - PANE, w * 0.2, winH, PANE, 'window'));
    }
    // One side window, east or west.
    const east = rng() < 0.5;
    boxes.push(boxFromMin(east ? w / 2 : -w / 2 - PANE, winY, -d * 0.1, PANE, winH, d * 0.2, 'window'));
    slots.push(...sideSlots(frame, y0 + h * 0.12, y0 + h * 0.95));
    return { boxes, slots };
  },

  roof({ frame, roofBase, rng }): RoofPart {
    const { width: w, depth: d } = frame;
    const boxes: Box[] = [slab(frame, roofBase, 0.06, 0, 'roof')];
    const slots: Slot[] = [];
    const top = roofBase + 0.06;
    let beacon = { x: 0, y: top, z: 0 };

    const roofSlot = (x0: number, x1: number, y: number, z0: number, z1: number): Slot => ({
      kind: 'roof',
      facing: 'up',
      min: { x: x0, y, z: z0 },
      max: { x: x1, y: roofBase + 2.4, z: z1 },
    });

    switch (frame.roofStyle) {
      case 'flat':
      case 'antenna': {
        // Parapet around the edge.
        const t = 0.08;
        const ph = 0.22;
        boxes.push(
          box(0, top + ph / 2, d / 2 - t / 2, w, ph, t, 'trim'),
          box(0, top + ph / 2, -d / 2 + t / 2, w, ph, t, 'trim'),
          box(w / 2 - t / 2, top + ph / 2, 0, t, ph, d - 2 * t, 'trim'),
          box(-w / 2 + t / 2, top + ph / 2, 0, t, ph, d - 2 * t, 'trim'),
        );
        if (frame.roofStyle === 'antenna') {
          const mastH = 1.4 + 0.4 * rng();
          const mx = w * 0.25;
          boxes.push(
            box(mx, top + mastH / 2, -d * 0.2, 0.06, mastH, 0.06, 'metal'),
            box(mx, top + mastH * 0.75, -d * 0.2, 0.5, 0.04, 0.04, 'metal'),
          );
          beacon = { x: mx, y: top + mastH, z: -d * 0.2 };
          slots.push(roofSlot(-w / 2 + t, 0, top, -d / 2 + t, d / 2 - t));
        } else {
          slots.push(
            roofSlot(-w / 2 + t, -0.1, top, -d / 2 + t, d / 2 - t),
            roofSlot(0.4, w / 2 - t, top, -d / 2 + t, d / 2 - t),
          );
        }
        break;
      }
      case 'pitched': {
        // A blocky gable: three stacked slabs, each narrower along x.
        const step = 0.22;
        for (let i = 0; i < 3; i++) {
          const sw = w * (1 - i * 0.3);
          boxes.push(box(0, top + step * i + step / 2, 0, sw, step, d, 'roof'));
        }
        beacon = { x: 0, y: top + step * 3, z: 0 };
        break;
      }
      case 'stepped': {
        // A small stair house on the back half of the roof.
        const sh = 0.6;
        boxes.push(
          box(0, top + sh / 2, -d * 0.2, w * 0.5, sh, d * 0.45, 'wall'),
          box(0, top + sh + 0.03, -d * 0.2, w * 0.56, 0.06, d * 0.5, 'roof'),
          boxFromMin(-w * 0.08, top, -d * 0.2 + d * 0.225, w * 0.16, sh * 0.8, 0.03, 'door'),
        );
        beacon = { x: 0, y: top + sh + 0.06, z: -d * 0.2 };
        slots.push(roofSlot(-w / 2 + 0.05, w / 2 - 0.05, top, d * 0.1, d / 2 - 0.05));
        break;
      }
    }
    return { boxes, slots, beacon };
  },
};

export default shophouse;
