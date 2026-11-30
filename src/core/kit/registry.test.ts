import { describe, expect, it } from 'vitest';
import { archetypeFor, buildRegistry, decorationsFor } from './registry';
import type { ArchetypeModule, DecorationModule } from './types';

function archetype(id: ArchetypeModule['id']): ArchetypeModule {
  const empty = { boxes: [], slots: [] };
  return {
    id,
    groundFloor: () => ({ ...empty, sign: { x: 0, y: 0.5, z: 1, w: 1, h: 0.3 } }),
    upperFloor: () => empty,
    roof: () => ({ ...empty, beacon: { x: 0, y: 1, z: 0 } }),
  };
}

function decoration(id: string, overrides: Partial<DecorationModule> = {}): DecorationModule {
  return { id, fits: ['facade'], weight: 1, place: () => [], ...overrides };
}

describe('buildRegistry', () => {
  it('sorts modules by id', () => {
    const reg = buildRegistry(
      [archetype('cafe'), archetype('apartment')],
      [decoration('plant-pot'), decoration('ac-unit')],
    );
    expect(reg.archetypes.map((m) => m.id)).toEqual(['apartment', 'cafe']);
    expect(reg.decorations.map((m) => m.id)).toEqual(['ac-unit', 'plant-pot']);
  });

  it('rejects duplicate ids and names them', () => {
    expect(() => buildRegistry([archetype('cafe'), archetype('cafe')], [])).toThrow(
      'Duplicate archetype module id: cafe',
    );
    expect(() => buildRegistry([], [decoration('awning'), decoration('awning')])).toThrow(
      'Duplicate decoration module id: awning',
    );
  });

  it('rejects a decoration weight that is not greater than zero', () => {
    expect(() => buildRegistry([], [decoration('bad', { weight: 0 })])).toThrow('bad');
  });
});

describe('archetypeFor', () => {
  it('returns the matching module', () => {
    const reg = buildRegistry([archetype('shophouse'), archetype('cafe')], []);
    expect(archetypeFor(reg, 'cafe').id).toBe('cafe');
  });

  it('falls back to the shophouse when the archetype has no module', () => {
    const reg = buildRegistry([archetype('shophouse')], []);
    expect(archetypeFor(reg, 'market-stack').id).toBe('shophouse');
  });
});

describe('decorationsFor', () => {
  it('filters by slot kind and archetype', () => {
    const reg = buildRegistry(
      [],
      [
        decoration('ac-unit', { fits: ['facade'] }),
        decoration('tank', { fits: ['roof'] }),
        decoration('stall-lantern', { fits: ['facade'], archetypes: ['market-stack'] }),
      ],
    );
    expect(decorationsFor(reg, 'facade', 'cafe').map((m) => m.id)).toEqual(['ac-unit']);
    expect(decorationsFor(reg, 'facade', 'market-stack').map((m) => m.id)).toEqual([
      'ac-unit',
      'stall-lantern',
    ]);
    expect(decorationsFor(reg, 'ground', 'cafe')).toEqual([]);
  });
});
