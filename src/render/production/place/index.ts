/**
 * Composition seam for the production integration.
 *
 * `buildPlacePlan()` is the single plan entry point; every shape comes from the
 * shared production contract (`../contract`). The review scene and the
 * deterministic tests consume this module.
 */
export { buildPlacePlan, DISTRICT } from './district';
export {
  GROUND_DRAIN_MATERIAL,
  GROUND_KERB_MATERIAL,
  GROUND_MATERIAL,
  buildProductionGround,
  groundMaterialFor,
} from './ground';
export type { PlacePavingKind } from './ground';
export type {
  AnchorMap,
  BuildingSpec,
  CameraAnchor,
  PlaceCanalPlan,
  PlaceGroundPlan,
  PlacePlan,
  PlacePropSeed,
  PlaceRailwayPlan,
  PlaceVegetationSeed,
  PublicSpaceSpec,
  SiteSpec,
  StreetSpec,
} from '../contract';
