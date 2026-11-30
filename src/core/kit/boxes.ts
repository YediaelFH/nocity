import { EPSILON } from './constants';
import type { Box, Frame, MaterialId, Slot } from './types';

/** A box from its center and full size. */
export function box(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: MaterialId,
): Box {
  return { x, y, z, w, h, d, material };
}

/** A box from its minimum corner and full size. */
export function boxFromMin(
  minX: number,
  minY: number,
  minZ: number,
  w: number,
  h: number,
  d: number,
  material: MaterialId,
): Box {
  return box(minX + w / 2, minY + h / 2, minZ + d / 2, w, h, d, material);
}

/** A layer over the whole Frame footprint, shrunk by `inset` on every side, with its bottom at `y`. */
export function slab(frame: Frame, y: number, h: number, inset: number, material: MaterialId): Box {
  return box(0, y + h / 2, 0, frame.width - 2 * inset, h, frame.depth - 2 * inset, material);
}

/** True when `b` lies inside the slot volume (with a small float tolerance). */
export function within(slot: Slot, b: Box): boolean {
  return (
    b.x - b.w / 2 >= slot.min.x - EPSILON &&
    b.x + b.w / 2 <= slot.max.x + EPSILON &&
    b.y - b.h / 2 >= slot.min.y - EPSILON &&
    b.y + b.h / 2 <= slot.max.y + EPSILON &&
    b.z - b.d / 2 >= slot.min.z - EPSILON &&
    b.z + b.d / 2 <= slot.max.z + EPSILON
  );
}

/** Shrinks and moves `b` so that it fits inside the slot volume. */
export function clampToSlot(slot: Slot, b: Box): Box {
  const axis = (center: number, size: number, min: number, max: number): [number, number] => {
    const clampedSize = Math.min(size, max - min);
    const half = clampedSize / 2;
    return [Math.min(Math.max(center, min + half), max - half), clampedSize];
  };
  const [x, w] = axis(b.x, b.w, slot.min.x, slot.max.x);
  const [y, h] = axis(b.y, b.h, slot.min.y, slot.max.y);
  const [z, d] = axis(b.z, b.d, slot.min.z, slot.max.z);
  return { x, y, z, w, h, d, material: b.material };
}

/**
 * Slot-local placement, so a decoration is written once for every facing.
 *
 * - `across`: width along the wall (along x for `up` slots).
 * - `height`: vertical size.
 * - `out`: depth away from the wall the slot is attached to (along z for `up` slots).
 *
 * `box(a, y, o, wa, h, wo)` takes a minimum corner measured from the slot's
 * wall side (a across, y up from the slot bottom, o outward) and a size.
 */
export interface SlotPlacer {
  across: number;
  height: number;
  out: number;
  box(a: number, y: number, o: number, wa: number, h: number, wo: number, material: MaterialId): Box;
}

export function slotPlacer(slot: Slot): SlotPlacer {
  const { min, max } = slot;
  const sizeX = max.x - min.x;
  const sizeY = max.y - min.y;
  const sizeZ = max.z - min.z;
  const y0 = min.y;

  switch (slot.facing) {
    case 'south': // wall at min.z, outward is +z
    case 'up': // floor at min.y, across is x, out is z
      return {
        across: sizeX,
        height: sizeY,
        out: sizeZ,
        box: (a, y, o, wa, h, wo, material) => boxFromMin(min.x + a, y0 + y, min.z + o, wa, h, wo, material),
      };
    case 'north': // wall at max.z, outward is -z
      return {
        across: sizeX,
        height: sizeY,
        out: sizeZ,
        box: (a, y, o, wa, h, wo, material) =>
          boxFromMin(max.x - a - wa, y0 + y, max.z - o - wo, wa, h, wo, material),
      };
    case 'east': // wall at min.x, outward is +x
      return {
        across: sizeZ,
        height: sizeY,
        out: sizeX,
        box: (a, y, o, wa, h, wo, material) =>
          boxFromMin(min.x + o, y0 + y, max.z - a - wa, wo, h, wa, material),
      };
    case 'west': // wall at max.x, outward is -x
      return {
        across: sizeZ,
        height: sizeY,
        out: sizeX,
        box: (a, y, o, wa, h, wo, material) =>
          boxFromMin(max.x - o - wo, y0 + y, min.z + a, wo, h, wa, material),
      };
  }
}
