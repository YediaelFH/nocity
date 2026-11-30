/**
 * Public surface of the city model.
 *
 * Exports are listed by name on purpose. Internal helpers (`spiral.ts`,
 * `hash.ts`, `prng.ts`, `math.ts`) and the test-only `arbitraries.ts` are not
 * re-exported, so callers in `src/render`, `src/ui`, and `src/storage` depend
 * only on the five pipeline functions and their data types.
 */

export { FLOOR_CAP, createdTime, normalizeBody, entriesEqual } from './entry';
export type { Entry, EventKind, Kind, Lot } from './entry';

export { parseEntry } from './parse';
export type { ParseError, ParseErrorCode, ParseResult } from './parse';

export { serializeEntry } from './serialize';

export { reduceThreads } from './reduce';
export type { Thread } from './reduce';

export { resolveLots } from './lots';
export type { LotAssignment } from './lots';

export {
  generateDescriptor,
  PALETTE_COUNT,
  ACCENT_COUNT,
  ROOF_STYLES,
  ARCHETYPES,
  DECOR_SEED_RANGE,
} from './descriptor';
export type { Archetype, Descriptor, RoofStyle, ThreadShapeInput } from './descriptor';
