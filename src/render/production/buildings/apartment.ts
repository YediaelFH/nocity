/**
 * Production apartment identity: a taller three-storey neighbour mass with a
 * hip roof, repeated balconies and a central-east entrance, plus its storey
 * growth stages.
 */

import { GROWTH, type BuildingSpec, type BuiltBuilding } from '../contract';
import { buildBuilding } from './index';

/** The apartment hero: three storeys, hip roof, balconies over a residential front. */
export const APARTMENT_SPEC: BuildingSpec = {
  id: 'apartment-hero',
  x: 0,
  z: 0,
  width: 8.4,
  depth: 5.6,
  height: 9.2,
  ridge: 10.6,
  floors: 3,
  facing: 2,
  style: 'apartment',
  roof: 'hip',
  palette: 2,
  accent: 1,
  features: ['balcony', 'balcony', 'bay', 'shutters', 'flower-box'],
  setback: 0.25,
  grow: 'east',
  entrance: { x: 1.6, z: -0.22 },
  growth: { bays: 0, storeys: 0 },
};

export function buildApartment(spec: BuildingSpec = APARTMENT_SPEC): BuiltBuilding {
  return buildBuilding(spec);
}

/** Preview/integration factory: the identity spec re-anchored to a placed frontage. */
export function apartmentSpec(overrides: Partial<BuildingSpec> = {}): BuildingSpec {
  const x = overrides.x ?? APARTMENT_SPEC.x;
  const z = overrides.z ?? APARTMENT_SPEC.z;
  return {
    ...APARTMENT_SPEC,
    x,
    z,
    entrance: overrides.entrance ?? { x: x + (1.6 - APARTMENT_SPEC.x), z: z + (-0.22 - APARTMENT_SPEC.z) },
    ...overrides,
  };
}

export interface ApartmentGrowthStage {
  readonly id: string;
  readonly storeys: number;
  readonly spec: BuildingSpec;
  readonly built: BuiltBuilding;
}

/** Stages 0..maxStoreys, each adding storeys without moving the footprint. */
export function apartmentGrowthStages(maxStoreys = 2): readonly ApartmentGrowthStage[] {
  const count = Math.max(0, Math.round(maxStoreys));
  const stages: ApartmentGrowthStage[] = [];
  for (let storeys = 0; storeys <= count; storeys++) {
    const spec = storeys === 0 ? APARTMENT_SPEC : GROWTH.addStoreys(APARTMENT_SPEC, storeys);
    stages.push({ id: `apartment-stage-${storeys}`, storeys, spec, built: buildApartment(spec) });
  }
  return stages;
}
