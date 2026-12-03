/**
 * Review-only café archetype for the city-renderer contract probe (Task 3.1).
 *
 * This module is intentionally outside `src/core/kit/archetypes/`: the kit
 * registry glob does not pick it up, so it can never leak into production
 * buildings. `contractProbe.ts` registers it explicitly through `buildRegistry`
 * so `buildBlueprint` uses this module instead of the shophouse fallback.
 *
 * The probe asks the existing `ArchetypeModule` contract for the blockout's
 * horizontal café change. The only architectural input available to a module is
 * the floor loop, so the module's honest attempt is a second storey whose mass
 * is offset sideways within the same footprint: a lateral upper wing over an
 * unchanged café ground floor. It never fakes a floor count, never stages a
 * separate mesh, and never reads note or thread state.
 */
import { TILE_SIZE, box, boxFromMin } from '../../core/kit';
import type { ArchetypeModule, Box, Frame, GroundPart, Part, RoofPart, Slot } from '../../core/kit';

/** Gap kept between decorations and the tile edge. */
const EDGE_GAP = 0.01;
/** How far a facade decoration may stick out from the wall. */
const MAX_OUT = 0.28;

/** Lateral offset of the second storey, as a fraction of the ground width. */
export const PROBE_UPPER_SHIFT = 0.11;
/** Second storey width, as a fraction of the ground width. */
export const PROBE_UPPER_WIDTH = 0.9;
/** Second storey front/rear inset relative to the ground floor. */
export const PROBE_UPPER_DEPTH_INSET = 0.24;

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

/** The lateral plan of the upper storey and the roof that follows it. */
export function probeUpperPlan(frame: Frame): { centerX: number; centerZ: number; width: number; depth: number } {
  return {
    centerX: frame.width * PROBE_UPPER_SHIFT,
    centerZ: -PROBE_UPPER_DEPTH_INSET / 2,
    width: frame.width * PROBE_UPPER_WIDTH,
    depth: frame.depth - PROBE_UPPER_DEPTH_INSET,
  };
}

const cafe: ArchetypeModule = {
  id: 'cafe',

  groundFloor({ frame }): GroundPart {
    const { width: w, depth: d, floorHeight: h } = frame;
    const front = d / 2;
    const pane = 0.03;
    const boxes: Box[] = [
      // Stone plinth lines the base of the single-storey frontage.
      box(0, 0.07, 0, w + 0.04, 0.14, d, 'stone'),
      box(0, h / 2, 0, w, h, d, 'wall'),
    ];

    // A centred door on the approach line, a wide shopfront to the west, and a
    // small east window. Café identity is the wide opening, not lamp count.
    const doorW = 0.8;
    boxes.push(
      box(-w * 0.26, h * 0.44, front + pane / 2 + 0.01, w * 0.44, h * 0.66, pane, 'glass'),
      box(0, h * 0.38, front + 0.02, doorW, h * 0.74, 0.05, 'door'),
      box(w * 0.34, h * 0.44, front + pane / 2 + 0.01, w * 0.18, h * 0.5, pane, 'window'),
      // Shopfront header and the sign band above the opening.
      box(0, h * 0.82, front + 0.02, w * 0.88, h * 0.06, 0.05, 'trim'),
    );

    const slots: Slot[] = [...sideSlots(frame, h * 0.22, h * 0.92)];
    const out = roomOut(front + 0.02);
    if (out >= 0.08) {
      slots.push({
        kind: 'facade',
        facing: 'south',
        min: { x: -w * 0.42, y: h * 0.58, z: front + 0.02 },
        max: { x: w * 0.42, y: h * 0.84, z: front + 0.02 + out },
      });
    }
    const groundRoom = TILE_SIZE / 2 - front - EDGE_GAP;
    if (groundRoom >= 0.25) {
      slots.push(
        {
          kind: 'ground',
          facing: 'up',
          min: { x: -w / 2, y: 0, z: front + 0.05 },
          max: { x: -w * 0.12, y: h * 0.7, z: front + groundRoom },
        },
        {
          kind: 'ground',
          facing: 'up',
          min: { x: w * 0.22, y: 0, z: front + 0.05 },
          max: { x: w / 2, y: h * 0.7, z: front + groundRoom },
        },
      );
    }

    return {
      boxes,
      slots,
      sign: { x: 0, y: h * 0.94, z: front, w: w * 0.6, h: h * 0.1 },
    };
  },

  upperFloor({ frame, floorIndex, rng }): Part {
    const { floorHeight: h } = frame;
    const y0 = floorIndex * h;
    const plan = probeUpperPlan(frame);
    const front = plan.centerZ + plan.depth / 2;
    const boxes: Box[] = [
      // The honest attempt: a second storey displaced sideways over the
      // unchanged ground floor. It cannot extend the ground-level footprint.
      box(plan.centerX, y0 + h / 2, plan.centerZ, plan.width, h, plan.depth, 'wall'),
      box(plan.centerX, y0 + 0.04, plan.centerZ, plan.width + 0.06, 0.08, plan.depth + 0.06, 'trim'),
    ];

    // A pair of front windows and one side window keep it a café storey.
    for (const offset of [-plan.width * 0.26, plan.width * 0.26]) {
      boxes.push(
        boxFromMin(
          plan.centerX + offset - 0.3,
          y0 + h * 0.3,
          front - 0.01,
          0.6,
          h * 0.42,
          0.03,
          rng() < 0.25 ? 'shutter' : 'window',
        ),
      );
    }
    const east = rng() < 0.5;
    const sideX = east ? plan.centerX + plan.width / 2 : plan.centerX - plan.width / 2 - 0.03;
    boxes.push(
      boxFromMin(sideX, y0 + h * 0.32, plan.centerZ - plan.depth * 0.1, 0.03, h * 0.4, plan.depth * 0.2, 'window'),
    );

    const slots: Slot[] = [];
    const ledgeOut = roomOut(Math.abs(plan.centerX) + plan.width / 2);
    if (ledgeOut >= 0.08) {
      slots.push({
        kind: 'ledge',
        facing: 'south',
        min: { x: plan.centerX - plan.width * 0.35, y: y0 + h * 0.28, z: front },
        max: { x: plan.centerX + plan.width * 0.35, y: y0 + h * 0.72, z: front + ledgeOut },
      });
    }
    const sideOut = roomOut(Math.abs(plan.centerX) + plan.width / 2);
    if (sideOut >= 0.08) {
      const sideX = plan.centerX + plan.width / 2;
      slots.push({
        kind: 'facade',
        facing: 'east',
        min: { x: sideX, y: y0 + h * 0.16, z: plan.centerZ - plan.depth * 0.3 },
        max: { x: sideX + sideOut, y: y0 + h * 0.9, z: plan.centerZ + plan.depth * 0.3 },
      });
    }
    return { boxes, slots };
  },

  roof({ frame, roofBase }): RoofPart {
    const { floorHeight: h } = frame;
    // `roofBase` is `floors * floorHeight` in the blueprint contract, so the
    // roof can follow the upper storey plan without another architectural input.
    const floors = Math.max(1, Math.round(roofBase / h));
    const ground = { centerX: 0, centerZ: 0, width: frame.width, depth: frame.depth };
    const plan = floors >= 2 ? probeUpperPlan(frame) : ground;
    const boxes: Box[] = [box(plan.centerX, roofBase + 0.04, plan.centerZ, plan.width, 0.08, plan.depth, 'roof')];
    const top = roofBase + 0.08;
    const t = 0.08;
    const ph = 0.16;
    boxes.push(
      box(plan.centerX, top + ph / 2, plan.centerZ + plan.depth / 2 - t / 2, plan.width, ph, t, 'trim'),
      box(plan.centerX, top + ph / 2, plan.centerZ - plan.depth / 2 + t / 2, plan.width, ph, t, 'trim'),
      box(plan.centerX + plan.width / 2 - t / 2, top + ph / 2, plan.centerZ, t, ph, plan.depth - 2 * t, 'trim'),
      box(plan.centerX - plan.width / 2 + t / 2, top + ph / 2, plan.centerZ, t, ph, plan.depth - 2 * t, 'trim'),
      // Small stair head so the roof reads as a café roof terrace, not a lid.
      box(
        plan.centerX - plan.width * 0.22,
        top + 0.2,
        plan.centerZ - plan.depth * 0.2,
        plan.width * 0.24,
        0.3,
        plan.depth * 0.24,
        'wall',
      ),
    );

    const slots: Slot[] = [
      {
        kind: 'roof',
        facing: 'up',
        min: { x: plan.centerX - plan.width / 2 + 0.1, y: top, z: plan.centerZ - plan.depth / 2 + 0.1 },
        max: { x: plan.centerX + plan.width / 2 - 0.1, y: top + 1.8, z: plan.centerZ + plan.depth / 2 - 0.1 },
      },
    ];
    return {
      boxes,
      slots,
      beacon: { x: plan.centerX, y: top + ph, z: plan.centerZ },
    };
  },
};

export default cafe;
