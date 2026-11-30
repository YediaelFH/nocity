/**
 * fast-check generators for the building kit contract tests. Test-only: this
 * file imports fast-check, so `index.ts` never re-exports it.
 */
import fc from 'fast-check';
import { idArb, textArb } from '../arbitraries';
import { generateDescriptor } from '../descriptor';
import type { Archetype, Descriptor } from '../descriptor';
import { TILE_SIZE } from './constants';
import type { Facing, Slot, SlotKind } from './types';

/**
 * A Descriptor with `archetype` forced to the module under test. Reopened
 * indices include values past the drawn floors, as the reducer can produce them.
 */
export function descriptorArb(
  archetype: Archetype,
  floors: fc.Arbitrary<number> = fc.integer({ min: 1, max: 12 }),
): fc.Arbitrary<Descriptor> {
  return fc
    .record({
      thread: idArb,
      floors,
      reopened: fc.uniqueArray(fc.integer({ min: 0, max: 14 }), { maxLength: 4 }),
      beacon: fc.boolean(),
      title: textArb,
      district: textArb,
    })
    .map(({ thread, floors: count, reopened, beacon, title, district }) => ({
      ...generateDescriptor({
        thread,
        floors: count,
        reopenedFloors: [...reopened].sort((a, b) => a - b),
        beacon,
        title,
        district,
      }),
      archetype,
    }));
}

const sizeArb = fc.double({ min: 0.2, max: 2, noNaN: true, noDefaultInfinity: true });
const unitArb = fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true, maxExcluded: true });

/** A Slot of `kind`, inside the tile, with 0.2 to 2 units per axis. */
export function slotArb(kind: SlotKind): fc.Arbitrary<Slot> {
  const facingArb: fc.Arbitrary<Facing> =
    kind === 'roof' || kind === 'ground'
      ? fc.constant('up')
      : fc.constantFrom<Facing>('south', 'north', 'east', 'west');
  return fc
    .record({ facing: facingArb, sx: sizeArb, sy: sizeArb, sz: sizeArb, ux: unitArb, uy: unitArb, uz: unitArb })
    .map(({ facing, sx, sy, sz, ux, uy, uz }) => {
      const half = TILE_SIZE / 2;
      const minX = -half + ux * (TILE_SIZE - sx);
      const minZ = -half + uz * (TILE_SIZE - sz);
      const minY = uy * 16;
      return {
        kind,
        facing,
        min: { x: minX, y: minY, z: minZ },
        max: { x: minX + sx, y: minY + sy, z: minZ + sz },
      };
    });
}

/** Any 32-bit seed for a decoration generator. */
export const seedArb: fc.Arbitrary<number> = fc.integer({ min: 0, max: 2 ** 32 - 1 });
