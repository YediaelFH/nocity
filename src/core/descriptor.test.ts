import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bodyArb, entrySetArb } from './arbitraries';
import type { EntrySet } from './arbitraries';
import { ACCENT_COUNT, PALETTE_COUNT, ROOF_STYLES, generateDescriptor } from './descriptor';
import type { Descriptor, ThreadShapeInput } from './descriptor';
import type { Entry } from './entry';
import { reduceThreads } from './reduce';
import type { Thread } from './reduce';

/** The Descriptor fields seeded only from the thread id hash. */
function shapeFields(descriptor: Descriptor) {
  const { footprintWidth, footprintDepth, floorHeight, paletteIndex, accentIndex, roofStyle } = descriptor;
  return { footprintWidth, footprintDepth, floorHeight, paletteIndex, accentIndex, roofStyle };
}

/** The Descriptor fields copied from thread state. */
function contentFields(descriptor: Descriptor) {
  const { threadId, floors, isScaffold, reopenedFloors, beacon } = descriptor;
  return { threadId, floors, isScaffold, reopenedFloors, beacon };
}

/**
 * Descriptor input for one reduced thread. Waiting threads have no title or
 * district, so those map to `''`; every thread then gets a descriptor, which
 * covers more thread ids per run. The whole Thread is spread in, so its entries
 * (and their bodies) are reachable from the input: a generator that read
 * anything body-derived would fail the property below.
 */
function shapeInput(thread: Thread): ThreadShapeInput {
  return { ...thread, title: thread.title ?? '', district: thread.district ?? '' };
}

/**
 * An entry set plus the same set with every body replaced by a fresh one. Ids are
 * unique within the set, so the reducer's duplicate-id tie-break (which compares
 * serialized text, body included) never runs and cannot pick a different entry.
 */
const bodyRewriteArb: fc.Arbitrary<{ original: Entry[]; rewritten: Entry[] }> = entrySetArb().chain(
  ({ entries }: EntrySet) =>
    fc
      .array(bodyArb, { minLength: entries.length, maxLength: entries.length })
      .map((bodies) => ({
        original: entries,
        rewritten: entries.map((entry, index) => ({ ...entry, body: bodies[index] ?? '' })),
      })),
);

describe('generateDescriptor', () => {
  // Feature: city-model, Property 5: For any thread, changing only entry body text (and therefore the body-derived content, not the thread id) leaves the Descriptor shape fields (footprintWidth, footprintDepth, floorHeight, paletteIndex, accentIndex, roofStyle) unchanged.
  it('keeps every shape field when only entry bodies change', () => {
    fc.assert(
      fc.property(bodyRewriteArb, ({ original, rewritten }) => {
        const threadsA = reduceThreads(original);
        const threadsB = reduceThreads(rewritten);
        expect(threadsB.map((t) => t.thread)).toEqual(threadsA.map((t) => t.thread));

        threadsA.forEach((threadA, index) => {
          const threadB = threadsB[index];
          if (threadB === undefined) {
            throw new Error(`missing rewritten thread ${threadA.thread}`);
          }
          const inputA = shapeInput(threadA);
          const descriptorA = generateDescriptor(inputA);
          const descriptorB = generateDescriptor(shapeInput(threadB));

          // Body edits change neither shape nor content fields.
          expect(shapeFields(descriptorB)).toEqual(shapeFields(descriptorA));
          expect(contentFields(descriptorB)).toEqual(contentFields(descriptorA));

          // Equal inputs give deep-equal descriptors.
          expect(generateDescriptor(inputA)).toEqual(descriptorA);

          // Shape fields stay within their documented ranges.
          expect(descriptorA.footprintWidth).toBeGreaterThanOrEqual(0.6);
          expect(descriptorA.footprintWidth).toBeLessThan(0.92);
          expect(descriptorA.footprintDepth).toBeGreaterThanOrEqual(0.6);
          expect(descriptorA.footprintDepth).toBeLessThan(0.92);
          expect(descriptorA.floorHeight).toBeGreaterThanOrEqual(0.9);
          expect(descriptorA.floorHeight).toBeLessThan(1.3);
          expect(Number.isInteger(descriptorA.paletteIndex)).toBe(true);
          expect(descriptorA.paletteIndex).toBeGreaterThanOrEqual(0);
          expect(descriptorA.paletteIndex).toBeLessThan(PALETTE_COUNT);
          expect(Number.isInteger(descriptorA.accentIndex)).toBe(true);
          expect(descriptorA.accentIndex).toBeGreaterThanOrEqual(0);
          expect(descriptorA.accentIndex).toBeLessThan(ACCENT_COUNT);
          expect(ROOF_STYLES).toContain(descriptorA.roofStyle);
        });
      }),
      { numRuns: 200 },
    );
  });

  /** A small valid input; tests override the fields they care about. */
  function exampleInput(overrides: Partial<ThreadShapeInput> = {}): ThreadShapeInput {
    return {
      thread: 'work-orders',
      floors: 1,
      reopenedFloors: [],
      beacon: false,
      title: 'Orders up, revenue down',
      district: 'Work',
      ...overrides,
    };
  }

  it('reports a one-floor building as a scaffold', () => {
    expect(generateDescriptor(exampleInput({ floors: 1 })).isScaffold).toBe(true);
  });

  it('reports a three-floor building as stacked floors, not a scaffold', () => {
    const descriptor = generateDescriptor(exampleInput({ floors: 3 }));
    expect(descriptor.isScaffold).toBe(false);
    expect(descriptor.floors).toBe(3);
  });

  it('copies the title and other content fields from the input', () => {
    const input = exampleInput({ floors: 4, reopenedFloors: [2], beacon: true });
    const descriptor = generateDescriptor(input);
    expect(descriptor.title).toBe('Orders up, revenue down');
    expect(descriptor.district).toBe('Work');
    expect(descriptor.threadId).toBe('work-orders');
    expect(descriptor.reopenedFloors).toEqual([2]);
    expect(descriptor.beacon).toBe(true);
    // The descriptor gets its own array, so later changes to the input do not leak in.
    expect(descriptor.reopenedFloors).not.toBe(input.reopenedFloors);
  });

  it('keeps shape fields within their documented ranges', () => {
    const descriptor = generateDescriptor(exampleInput());
    expect(descriptor.footprintWidth).toBeGreaterThanOrEqual(0.6);
    expect(descriptor.footprintWidth).toBeLessThan(0.92);
    expect(descriptor.footprintDepth).toBeGreaterThanOrEqual(0.6);
    expect(descriptor.footprintDepth).toBeLessThan(0.92);
    expect(descriptor.floorHeight).toBeGreaterThanOrEqual(0.9);
    expect(descriptor.floorHeight).toBeLessThan(1.3);
    expect(Number.isInteger(descriptor.paletteIndex)).toBe(true);
    expect(descriptor.paletteIndex).toBeGreaterThanOrEqual(0);
    expect(descriptor.paletteIndex).toBeLessThan(PALETTE_COUNT);
    expect(Number.isInteger(descriptor.accentIndex)).toBe(true);
    expect(descriptor.accentIndex).toBeGreaterThanOrEqual(0);
    expect(descriptor.accentIndex).toBeLessThan(ACCENT_COUNT);
    expect(ROOF_STYLES).toContain(descriptor.roofStyle);
  });

  it('does not seed shape from the title', () => {
    const a = generateDescriptor(exampleInput({ title: 'Orders up, revenue down' }));
    const b = generateDescriptor(exampleInput({ title: 'A completely different title' }));
    expect(shapeFields(b)).toEqual(shapeFields(a));
    expect(b.title).toBe('A completely different title');
  });
});
