import { describe, expect, it } from 'vitest';
import { generateDescriptor } from '../descriptor';
import { buildBlueprint, fillSlots } from './blueprint';
import { buildRegistry, registry } from './registry';
import type { DecorationModule, Rng, Slot } from './types';

const slot: Slot = {
  kind: 'facade',
  facing: 'south',
  min: { x: 0, y: 0, z: 1 },
  max: { x: 1, y: 1, z: 1.3 },
};

function countingRng(): { rng: Rng; calls: () => number } {
  let calls = 0;
  return {
    rng: () => {
      calls++;
      return 0.1; // below the fill rate and the low-detail cutoff, so every slot is filled
    },
    calls: () => calls,
  };
}

const marker: DecorationModule = {
  id: 'marker',
  fits: ['facade'],
  weight: 1,
  place: (rng) => {
    // Draw a varying number of values; the parent sequence must not notice.
    const n = Math.floor(rng() * 5);
    for (let i = 0; i < n; i++) rng();
    return [{ x: 0.5, y: 0.5, z: 1.1, w: 0.1, h: 0.1, d: 0.1, material: 'metal' }];
  },
};

describe('fillSlots', () => {
  it('takes exactly four draws per slot, filled or not', () => {
    const filled = countingRng();
    fillSlots([slot, slot, slot], filled.rng, 'shophouse', 'high', buildRegistry([], [marker]));
    expect(filled.calls()).toBe(12);

    const empty = countingRng();
    const boxes = fillSlots([slot, slot, slot], empty.rng, 'shophouse', 'high', buildRegistry([], []));
    expect(empty.calls()).toBe(12);
    expect(boxes).toEqual([]);
  });

  it('leaves a slot empty when no decoration fits it', () => {
    const roofOnly: DecorationModule = { ...marker, id: 'tank', fits: ['roof'] };
    const { rng } = countingRng();
    expect(fillSlots([slot], rng, 'shophouse', 'high', buildRegistry([], [roofOnly]))).toEqual([]);
  });
});

describe('buildBlueprint', () => {
  it('uses the shophouse for an archetype without a module', () => {
    const descriptor = {
      ...generateDescriptor({
        thread: 'gallery-test',
        floors: 3,
        reopenedFloors: [],
        beacon: false,
        title: 'Test',
        district: 'Work',
      }),
      archetype: 'market-stack' as const,
    };
    const reg = buildRegistry(
      registry.archetypes.filter((module) => module.id === 'shophouse'),
      registry.decorations,
    );
    const blueprint = buildBlueprint(descriptor, 'high', reg);
    expect(blueprint.archetype).toBe('shophouse');
    expect(blueprint.floors).toHaveLength(3);
  });
});
