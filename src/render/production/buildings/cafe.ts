/**
 * Production café identity: the C2 hero building expressed through the shared
 * `BuildingSpec` vocabulary, plus its eastward frontage growth stages.
 */

import { GROWTH, type BuildingSpec, type BuiltBuilding } from '../contract';
import { buildBuilding } from './index';

/** The café hero: seven metres of frontage, two storeys, gable roof, awning. */
export const CAFE_SPEC: BuildingSpec = {
  id: 'cafe-hero',
  x: 0,
  z: 0,
  width: 7.2,
  depth: 4.2,
  height: 6.4,
  ridge: 7.6,
  floors: 2,
  facing: 2,
  style: 'cafe',
  roof: 'gable',
  palette: 0,
  accent: 0,
  features: ['awning', 'balcony', 'flower-box', 'bay', 'sign'],
  setback: 0.4,
  grow: 'east',
  entrance: { x: -2.6, z: -0.35 },
  growth: { bays: 0, storeys: 0 },
};

export function buildCafe(spec: BuildingSpec = CAFE_SPEC): BuiltBuilding {
  return buildBuilding(spec);
}

/** Preview/integration factory: the identity spec re-anchored to a placed frontage. */
export function cafeSpec(overrides: Partial<BuildingSpec> = {}): BuildingSpec {
  const x = overrides.x ?? CAFE_SPEC.x;
  const z = overrides.z ?? CAFE_SPEC.z;
  return {
    ...CAFE_SPEC,
    x,
    z,
    entrance: overrides.entrance ?? { x: x + (-2.6 - CAFE_SPEC.x), z: z + (-0.35 - CAFE_SPEC.z) },
    ...overrides,
  };
}

export interface CafeGrowthStage {
  readonly id: string;
  readonly bays: number;
  readonly spec: BuildingSpec;
  readonly built: BuiltBuilding;
}

/** Stages 0..maxBays, each grown east from the same entrance anchor. */
export function cafeGrowthStages(maxBays = 3): readonly CafeGrowthStage[] {
  const count = Math.max(0, Math.round(maxBays));
  const stages: CafeGrowthStage[] = [];
  for (let bays = 0; bays <= count; bays++) {
    const spec = bays === 0 ? CAFE_SPEC : GROWTH.extendFrontage(CAFE_SPEC, bays);
    stages.push({ id: `cafe-stage-${bays}`, bays, spec, built: buildCafe(spec) });
  }
  return stages;
}
