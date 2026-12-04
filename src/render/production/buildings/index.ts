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

/**
 * Bake pose that puts the kit's front plane on the footprint's front edge.
 *
 * The facade kit authors the front at local z = 0 with the body extending to
 * -depth, but plan specs give `x`/`z` as the footprint centre. Baking at the
 * centre pushed every building half its depth behind its footprint, into the
 * lane or row behind it. The origin moves forward by depth/2 along the facing.
 */
export function footprintPose(spec: BuildingSpec): { x: number; z: number; yaw: number } {
  const pose = localPose(spec);
  const rad = (pose.yaw * Math.PI) / 180;
  const half = spec.depth / 2;
  return { x: pose.x + half * Math.sin(rad), z: pose.z + half * Math.cos(rad), yaw: pose.yaw };
}

export function buildBuilding(spec: BuildingSpec): BuiltBuilding {
  const builder = new MeshBuilder();
  const ctx = { builder, groundY: 0 };
  buildFacadeBuilding(spec, ctx);
  buildRoof(spec, ctx);
  return {
    id: spec.id,
    meshes: bakeMeshes(builder, footprintPose(spec)),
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
