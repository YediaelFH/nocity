import type { Descriptor } from '../descriptor';
import { TILE_SIZE } from './constants';
import type { Frame } from './types';

/** The building's main block in world units, from the Descriptor's shape fields. */
export function frameOf(descriptor: Descriptor): Frame {
  return {
    width: descriptor.footprintWidth * TILE_SIZE,
    depth: descriptor.footprintDepth * TILE_SIZE,
    floorHeight: descriptor.floorHeight,
    paletteIndex: descriptor.paletteIndex,
    accentIndex: descriptor.accentIndex,
    roofStyle: descriptor.roofStyle,
  };
}
