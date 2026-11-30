import type { Archetype } from '../descriptor';
import type { ArchetypeModule, DecorationModule, SlotKind } from './types';

/** The archetype used when a Descriptor's archetype has no module. */
export const FALLBACK_ARCHETYPE: Archetype = 'shophouse';

export interface Registry {
  /** Sorted by id. */
  archetypes: readonly ArchetypeModule[];
  /** Sorted by id. */
  decorations: readonly DecorationModule[];
}

function byId<T extends { id: string }>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function assertUniqueIds(modules: readonly { id: string }[], label: string): void {
  const seen = new Set<string>();
  for (const module of modules) {
    if (seen.has(module.id)) {
      throw new Error(`Duplicate ${label} module id: ${module.id}`);
    }
    seen.add(module.id);
  }
}

/**
 * Builds a registry from module lists. Sorting by id makes the order
 * independent of file system order. Duplicate ids and non-positive
 * decoration weights throw, naming the module.
 */
export function buildRegistry(
  archetypes: readonly ArchetypeModule[],
  decorations: readonly DecorationModule[],
): Registry {
  assertUniqueIds(archetypes, 'archetype');
  assertUniqueIds(decorations, 'decoration');
  for (const decoration of decorations) {
    if (!(decoration.weight > 0) || !Number.isFinite(decoration.weight)) {
      throw new Error(`Decoration module ${decoration.id} needs a finite weight greater than zero`);
    }
  }
  return {
    archetypes: [...archetypes].sort(byId),
    decorations: [...decorations].sort(byId),
  };
}

// Vite (and Vitest) resolve these globs at build time. A new module file is
// registered by being added to the folder; no shared file needs an edit.
const archetypeFiles = import.meta.glob<{ default: ArchetypeModule }>(
  ['./archetypes/*.ts', '!./archetypes/*.test.ts'],
  { eager: true },
);
const decorationFiles = import.meta.glob<{ default: DecorationModule }>(
  ['./decor/*.ts', '!./decor/*.test.ts'],
  { eager: true },
);

/** Every module found in `archetypes/` and `decor/`. */
export const registry: Registry = buildRegistry(
  Object.values(archetypeFiles).map((file) => file.default),
  Object.values(decorationFiles).map((file) => file.default),
);

/** The module for `id`, or the fallback archetype when `id` has no module. */
export function archetypeFor(reg: Registry, id: Archetype): ArchetypeModule {
  const module =
    reg.archetypes.find((candidate) => candidate.id === id) ??
    reg.archetypes.find((candidate) => candidate.id === FALLBACK_ARCHETYPE);
  if (module === undefined) {
    throw new Error(`Fallback archetype module "${FALLBACK_ARCHETYPE}" is missing`);
  }
  return module;
}

/** Decoration modules that fit `kind` on `archetype`, in registry order. */
export function decorationsFor(
  reg: Registry,
  kind: SlotKind,
  archetype: Archetype,
): DecorationModule[] {
  return reg.decorations.filter(
    (decoration) =>
      decoration.fits.includes(kind) &&
      (decoration.archetypes === undefined || decoration.archetypes.includes(archetype)),
  );
}
