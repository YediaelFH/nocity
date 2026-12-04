/**
 * Production building seam.
 *
 * `buildBuilding(spec)` derives the local kit description, builds the smooth
 * chamfered façade and roof into a `MeshBuilder`, and bakes the buckets into
 * world-space `BuiltMesh` records. It never returns boxes and never throws for a
 * well-typed spec: even an unrecognised style still gets the chamfered mass.
 */

import type { BuildingSpec, BuiltBuilding } from '../contract';
import { localPose } from './contract';
import { buildFacadeBuilding } from './facadeKit';
import { bakeMeshes, MeshBuilder } from './kit';
import { buildRoof } from './roof';

export function buildBuilding(spec: BuildingSpec): BuiltBuilding {
  const builder = new MeshBuilder();
  const ctx = { builder, groundY: 0 };
  buildFacadeBuilding(spec, ctx);
  buildRoof(spec, ctx);
  return {
    id: spec.id,
    meshes: bakeMeshes(builder, localPose(spec)),
    palette: spec.palette,
    accent: spec.accent,
  };
}

export { buildRoof } from './roof';
export { buildFacadeBuilding, buildBuildingGeometry } from './facadeKit';
export {
  awningRuns,
  deriveBuilding,
  entranceLocal,
  entranceWorld,
  footprintMinX,
  localPose,
  specEnvelope,
  tintsFor,
  validateDerived,
} from './contract';
export { bakeMeshes, MeshBuilder } from './kit';
export { cafeSpec, residentialSpec, roofSpec } from './fixtures';
export type {
  BuildingSpec,
  BuiltBuilding,
  DerivedBuilding,
  DerivedFront,
  DerivedRoof,
  FeatureKind,
  FeatureSpec,
  FrontageKind,
  KitBuilder,
  KitContext,
  MaterialKey,
  RoofStyle,
  UV,
  Vec3,
} from './contract';
