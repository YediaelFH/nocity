/**
 * Fixture helpers for the production building kit. The identity values live in
 * `cafe.ts` / `apartment.ts`; this module only adapts them (no duplicate specs).
 */

import type { BuildingSpec } from '../contract';
import { APARTMENT_SPEC, apartmentSpec } from './apartment';

export { cafeSpec } from './cafe';
export { apartmentSpec as residentialSpec } from './apartment';

/** Roof-shape fixture derived from the apartment identity. */
export function roofSpec(style: BuildingSpec['roof'], overrides: Partial<BuildingSpec> = {}): BuildingSpec {
  const x = overrides.x ?? APARTMENT_SPEC.x;
  const z = overrides.z ?? APARTMENT_SPEC.z;
  const features: BuildingSpec['features'] =
    style === 'terrace' ? ['roof-terrace'] : style === 'mansard' ? ['dormer', 'dormer'] : [];
  const entrance = overrides.entrance ?? {
    x: x + (APARTMENT_SPEC.entrance!.x - APARTMENT_SPEC.x),
    z: z + (APARTMENT_SPEC.entrance!.z - APARTMENT_SPEC.z),
  };
  return {
    ...APARTMENT_SPEC,
    id: `roof-${style}`,
    x,
    z,
    roof: style,
    features,
    entrance,
    ...overrides,
  };
}

/** Re-export for callers that need the identity apartment factory. */
export { apartmentSpec };
