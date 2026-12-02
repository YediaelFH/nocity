import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Descriptor } from '../descriptor';
import { mulberry32 } from '../prng';
import { descriptorArb, seedArb, slotArb } from './arbitraries';
import { allBoxes, buildBlueprint } from './blueprint';
import { within } from './boxes';
import {
  EPSILON,
  FLOOR_BOX_BUDGET,
  OVERLAY_BOX_BUDGET,
  RESERVED_MATERIALS,
  ROOF_BOX_BUDGET,
  ROOF_MAX_HEIGHT,
  TILE_SIZE,
} from './constants';
import { frameOf } from './frame';
import { registry } from './registry';
import { floorSeed, roofSeed } from './seed';
import { MATERIAL_IDS } from './types';
import type { ArchetypeModule, Blueprint, Box, Slot } from './types';

const RUNS = { numRuns: 100 };
const HALF = TILE_SIZE / 2;

function validBox(b: Box): boolean {
  const values = [b.x, b.y, b.z, b.w, b.h, b.d];
  return values.every(Number.isFinite) && b.w > 0 && b.h > 0 && b.d > 0 && MATERIAL_IDS.includes(b.material);
}

function inTile(b: { x: number; z: number; w: number; d: number; y: number; h: number }): boolean {
  return (
    Math.abs(b.x) + b.w / 2 <= HALF + EPSILON && Math.abs(b.z) + b.d / 2 <= HALF + EPSILON && b.y - b.h / 2 >= -EPSILON
  );
}

function inBand(b: { y: number; h: number }, bottom: number, top: number): boolean {
  return b.y - b.h / 2 >= bottom - EPSILON && b.y + b.h / 2 <= top + EPSILON;
}

/** A Slot volume as a Box-like record, for the shared bound checks. */
function slotBox(slot: Slot) {
  return {
    x: (slot.min.x + slot.max.x) / 2,
    y: (slot.min.y + slot.max.y) / 2,
    z: (slot.min.z + slot.max.z) / 2,
    w: slot.max.x - slot.min.x,
    h: slot.max.y - slot.min.y,
    d: slot.max.z - slot.min.z,
  };
}

/** The Slots the archetype returns, called with the same seeds the Assembler uses. */
function archetypeSlots(module: ArchetypeModule, descriptor: Descriptor) {
  const frame = frameOf(descriptor);
  const floors: Slot[][] = [];
  for (let i = 0; i < descriptor.floors; i++) {
    const ctx = { frame, floorIndex: i, rng: mulberry32(floorSeed(descriptor.decorSeed, i)) };
    floors.push((i === 0 ? module.groundFloor(ctx) : module.upperFloor(ctx)).slots);
  }
  const roofBase = descriptor.floors * frame.floorHeight;
  const roof = module.roof({ frame, roofBase, rng: mulberry32(roofSeed(descriptor.decorSeed)) }).slots;
  return { floors, roof, roofBase, floorHeight: frame.floorHeight };
}

const key = (b: Box) => JSON.stringify(b);
const isReserved = (b: Box) => RESERVED_MATERIALS.includes(b.material);

describe.each(registry.archetypes.map((module) => [module.id, module] as const))(
  'archetype module %s',
  (id, module) => {
    const anyDescriptor = descriptorArb(id);

    // Feature: building-kit, Property K1: For any Descriptor and Detail_Level, calling buildBlueprint twice returns deep-equal Blueprints.
    it('K1 builds the same Blueprint from the same input', () => {
      fc.assert(
        fc.property(anyDescriptor, fc.constantFrom('high' as const, 'low' as const), (descriptor, detail) => {
          expect(buildBlueprint(descriptor, detail)).toEqual(buildBlueprint(descriptor, detail));
        }),
        RUNS,
      );
    });

    // Feature: building-kit, Property K2: For any Descriptor with floors = n (1 <= n <= 11), the Blueprint at n + 1 has the same floors[0..n-1] as the Blueprint at n, at both Detail_Levels.
    it('K2 keeps the floors below when a floor is added', () => {
      fc.assert(
        fc.property(
          descriptorArb(id, fc.integer({ min: 1, max: 11 })),
          fc.constantFrom('high' as const, 'low' as const),
          (descriptor, detail) => {
            const before = buildBlueprint(descriptor, detail);
            const after = buildBlueprint({ ...descriptor, floors: descriptor.floors + 1, isScaffold: false }, detail);
            expect(after.floors.slice(0, descriptor.floors)).toEqual(before.floors);
          },
        ),
        RUNS,
      );
    });

    // Feature: building-kit, Property K3: For any Descriptor, changing title, district, beacon, or reopenedFloors leaves floors and roof unchanged.
    it('K3 ignores text and thread state for floors and roof', () => {
      fc.assert(
        fc.property(anyDescriptor, anyDescriptor, (descriptor, other) => {
          const a = buildBlueprint(descriptor, 'high');
          const b = buildBlueprint(
            {
              ...descriptor,
              title: other.title,
              district: other.district,
              beacon: other.beacon,
              reopenedFloors: other.reopenedFloors,
            },
            'high',
          );
          expect(b.floors).toEqual(a.floors);
          expect(b.roof).toEqual(a.roof);
        }),
        RUNS,
      );
    });

    // Feature: building-kit, Property K4: For any Descriptor, every box is valid, inside the tile, and above ground; floor boxes stay in their Floor_Band; roof boxes stay between Roof_Base and Roof_Base + ROOF_MAX_HEIGHT; and every archetype Slot is inside the same limits.
    it('K4 keeps boxes and slots inside their bounds', () => {
      fc.assert(
        fc.property(anyDescriptor, (descriptor) => {
          const blueprint = buildBlueprint(descriptor, 'high');
          const h = descriptor.floorHeight;
          const roofBase = descriptor.floors * h;
          for (const b of allBoxes(blueprint)) {
            expect(validBox(b), key(b)).toBe(true);
            expect(inTile(b), key(b)).toBe(true);
          }
          blueprint.floors.forEach((boxes, i) => {
            for (const b of boxes) expect(inBand(b, i * h, (i + 1) * h), `floor ${i} ${key(b)}`).toBe(true);
          });
          for (const b of blueprint.roof) {
            expect(inBand(b, roofBase, roofBase + ROOF_MAX_HEIGHT), `roof ${key(b)}`).toBe(true);
          }
          const slots = archetypeSlots(module, descriptor);
          slots.floors.forEach((list, i) => {
            for (const slot of list) {
              const s = slotBox(slot);
              expect(inTile(s) && inBand(s, i * h, (i + 1) * h), `floor ${i} slot ${JSON.stringify(slot)}`).toBe(true);
            }
          });
          for (const slot of slots.roof) {
            const s = slotBox(slot);
            expect(
              inTile(s) && inBand(s, roofBase, roofBase + ROOF_MAX_HEIGHT),
              `roof slot ${JSON.stringify(slot)}`,
            ).toBe(true);
          }
        }),
        RUNS,
      );
    });

    // Feature: building-kit, Property K5: For any Descriptor at high detail, each floor has at most FLOOR_BOX_BUDGET boxes, the roof at most ROOF_BOX_BUDGET, and the overlay at most OVERLAY_BOX_BUDGET.
    it('K5 stays within the box budgets', () => {
      fc.assert(
        fc.property(anyDescriptor, (descriptor) => {
          const blueprint = buildBlueprint(descriptor, 'high');
          blueprint.floors.forEach((boxes) => expect(boxes.length).toBeLessThanOrEqual(FLOOR_BOX_BUDGET));
          expect(blueprint.roof.length).toBeLessThanOrEqual(ROOF_BOX_BUDGET);
          expect(blueprint.overlay.length).toBeLessThanOrEqual(OVERLAY_BOX_BUDGET);
        }),
        RUNS,
      );
    });

    // Feature: building-kit, Property K6: For any Descriptor, scaffold boxes appear iff floors = 1, a reopen box appears in Floor_Band i iff i is in reopenedFloors, beacon boxes appear iff beacon is true, exactly one sign box appears, and no Reserved_Material appears in floors or roof.
    it('K6 shows thread state only through overlays', () => {
      fc.assert(
        fc.property(anyDescriptor, (descriptor) => {
          const blueprint: Blueprint = buildBlueprint(descriptor, 'high');
          const h = descriptor.floorHeight;
          const overlay = blueprint.overlay;
          const of = (material: Box['material']) => overlay.filter((b) => b.material === material);

          expect(of('scaffold').length > 0).toBe(descriptor.floors === 1);
          const bandFloors = of('reopen').map((b) => Math.round((b.y - b.h / 2) / h));
          const expected = descriptor.reopenedFloors.filter((i) => i < descriptor.floors);
          expect(bandFloors).toEqual(expected);
          expect(of('beacon').length > 0).toBe(descriptor.beacon);
          expect(of('sign')).toHaveLength(1);
          expect([...blueprint.floors.flat(), ...blueprint.roof].some(isReserved)).toBe(false);
        }),
        RUNS,
      );
    });

    // Feature: building-kit, Property K7: For any Descriptor, every box in each list of the low Blueprint is also in the same list of the high Blueprint.
    it('K7 keeps low detail a subset of high detail', () => {
      fc.assert(
        fc.property(anyDescriptor, (descriptor) => {
          const high = buildBlueprint(descriptor, 'high');
          const low = buildBlueprint(descriptor, 'low');
          const subset = (lowList: Box[], highList: Box[]) => {
            const keys = new Set(highList.map(key));
            return lowList.every((b) => keys.has(key(b)));
          };
          low.floors.forEach((boxes, i) => expect(subset(boxes, high.floors[i] ?? [])).toBe(true));
          expect(subset(low.roof, high.roof)).toBe(true);
          expect(subset(low.overlay, high.overlay)).toBe(true);
        }),
        RUNS,
      );
    });
  },
);

const decorationCases = registry.decorations.flatMap((module) =>
  module.fits.map((kind) => [`${module.id} / ${kind}`, module, kind] as const),
);

describe.each(decorationCases)('decoration module %s', (_label, module, kind) => {
  // Feature: building-kit, Property K8: For any decoration module, any Slot_Kind it fits, any Slot of that kind with 0.2 to 2 units per axis, and any seed, place returns valid boxes inside the Slot that use no Reserved_Material.
  it('K8 stays inside its slot', () => {
    fc.assert(
      fc.property(slotArb(kind), seedArb, (slot, seed) => {
        const boxes = module.place(mulberry32(seed), slot);
        for (const b of boxes) {
          expect(validBox(b), key(b)).toBe(true);
          expect(within(slot, b), `${key(b)} in ${JSON.stringify(slot)}`).toBe(true);
          expect(isReserved(b)).toBe(false);
        }
      }),
      RUNS,
    );
  });
});

describe('registry coverage', () => {
  it('has at least the reference modules', () => {
    expect(registry.archetypes.map((m) => m.id)).toContain('shophouse');
    expect(registry.decorations.map((m) => m.id)).toEqual(expect.arrayContaining(['ac-unit', 'awning', 'plant-pot']));
  });
});
