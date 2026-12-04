/**
 * Production camera-clearance adapter.
 *
 * Kiro 11.1 found that the clearance policy exists but the production scene did
 * not consume it. This module wires `cameraClearance.ts` into the `?city2` path
 * only: the legacy `cityScene.ts` keeps its own rig untouched.
 *
 * The policy is pure math over `CameraStateLike` and `ProtectedVolume`; this
 * adapter only converts between the orbit anchor the scene publishes and those
 * shapes, and adds the "resolve to a usable exterior pose" fallback the district
 * route needs (the rig can stop at a blocked pose; a review camera must land
 * somewhere that can still be captured).
 */
import type {
  CameraMotionOptions,
  CameraStateLike,
  ProtectedVolume,
  Vec3Like,
} from '../../cameraClearance';
import { cameraPositionFor, nearPlaneRadius, poseIsClear, resolveCameraMotion } from '../../cameraClearance';
import type { CameraAnchor, PlacePlan } from '../contract';

export { poseIsClear };
export type { CameraMotionOptions, CameraStateLike, ProtectedVolume };

/** A resolved pose plus why it changed, for logs and stats. */
export interface ResolvedExteriorPose {
  anchor: CameraAnchor;
  adjusted: boolean;
  blockedBy?: string;
}

interface BoxLike {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

/**
 * One conservative AABB per planned building, standing on the plate.
 *
 * The spec footprint/height is the floor. When a built box list is supplied (a
 * production `buildBuilding(spec)` result), its boxes are unioned in so an
 * overhanging roof or balcony is protected too.
 */
export function collectProtectedVolumes(
  plan: PlacePlan,
  builtBoxes?: (spec: BuildingPlanLike) => readonly BoxLike[] | null,
): ProtectedVolume[] {
  const volumes: ProtectedVolume[] = [];
  for (const spec of [...plan.buildings, ...plan.background]) {
    let minX = spec.x - spec.width / 2;
    let minY = 0;
    let minZ = spec.z - spec.depth / 2;
    let maxX = spec.x + spec.width / 2;
    let maxY = Math.max(spec.height, spec.ridge);
    let maxZ = spec.z + spec.depth / 2;
    const boxes = builtBoxes?.(spec) ?? null;
    if (boxes !== null) {
      for (const box of boxes) {
        minX = Math.min(minX, box.x - box.w / 2);
        minY = Math.min(minY, box.y - box.h / 2);
        minZ = Math.min(minZ, box.z - box.d / 2);
        maxX = Math.max(maxX, box.x + box.w / 2);
        maxY = Math.max(maxY, box.y + box.h / 2);
        maxZ = Math.max(maxZ, box.z + box.d / 2);
      }
    }
    volumes.push({
      id: spec.id,
      min: { x: minX, y: minY, z: minZ },
      max: { x: maxX, y: maxY, z: maxZ },
    });
  }
  return volumes;
}

/** The shape the box-union callback needs; `BuildingSpec` satisfies it. */
export interface BuildingPlanLike {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  ridge: number;
}

/**
 * Mirror of `CameraRig.clearanceOptions`: near clip from the live camera,
 * aspect from the canvas, and the scene's own vertical FOV.
 */
export function clearanceOptions(
  canvas: HTMLCanvasElement,
  fovAtDistance: (distance: number) => number,
  nearClip = 0.5,
): CameraMotionOptions {
  return {
    nearClip,
    aspect: canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 1,
    fovAtDistance,
  };
}

/** Orbit anchor → the clearance policy's state shape. */
export function stateFromAnchor(anchor: CameraAnchor): CameraStateLike {
  return {
    target: { x: anchor.target[0], y: anchor.target[1], z: anchor.target[2] },
    yaw: anchor.yaw,
    pitch: anchor.pitch,
    distance: anchor.distance,
  };
}

/** Clearance state → the published anchor shape (exact inverse). */
export function anchorFromState(state: CameraStateLike): CameraAnchor {
  return {
    target: [state.target.x, state.target.y, state.target.z],
    yaw: state.yaw,
    pitch: state.pitch,
    distance: state.distance,
  };
}

const sameAnchor = (a: CameraAnchor, b: CameraAnchor): boolean =>
  Math.abs(a.target[0] - b.target[0]) < 1e-6 &&
  Math.abs(a.target[1] - b.target[1]) < 1e-6 &&
  Math.abs(a.target[2] - b.target[2]) < 1e-6 &&
  Math.abs(a.yaw - b.yaw) < 1e-6 &&
  Math.abs(a.pitch - b.pitch) < 1e-6 &&
  Math.abs(a.distance - b.distance) < 1e-6;

function blockedVolumeId(
  state: CameraStateLike,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions,
): string | undefined {
  const position = cameraPosition(state);
  const margin = nearMargin(state, options);
  for (const volume of volumes) {
    if (inside(position, volume, margin)) return volume.id;
  }
  return undefined;
}

/** Local copies of the policy's position/margin math (kept private to the test). */

function cameraPosition(state: CameraStateLike): Vec3Like {
  return cameraPositionFor(state);
}

function nearMargin(state: CameraStateLike, options: CameraMotionOptions): number {
  const nearClip = options.nearClip ?? 0.5;
  const aspect = options.aspect ?? 1;
  const fov = options.fovAtDistance?.(state.distance) ?? 60;
  return nearPlaneRadius(fov, aspect, nearClip) + (options.padding ?? 0.05);
}

function inside(
  position: Vec3Like,
  volume: ProtectedVolume,
  margin: number,
): boolean {
  return (
    position.x >= volume.min.x - margin &&
    position.x <= volume.max.x + margin &&
    position.y >= volume.min.y - margin &&
    position.y <= volume.max.y + margin &&
    position.z >= volume.min.z - margin &&
    position.z <= volume.max.z + margin
  );
}

/** True when the pose is clear; the id of the blocking volume when not. */
export function firstBlocking(
  anchor: CameraAnchor,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions,
): string | undefined {
  const state = stateFromAnchor(anchor);
  if (poseIsClear(state, volumes, options)) return undefined;
  return blockedVolumeId(state, volumes, options);
}

function widen(candidate: CameraAnchor): CameraAnchor {
  return {
    target: [...candidate.target] as [number, number, number],
    yaw: candidate.yaw,
    pitch: Math.min(85, candidate.pitch + 8),
    distance: candidate.distance * 1.4,
  };
}

/**
 * Resolve a desired exterior pose.
 *
 * Runs the swept motion; an accepted motion returns the desired pose. A blocked
 * motion returns the last clear pose, verified with `poseIsClear`. If the
 * current/returned pose is still blocked (the start pose was already inside a
 * volume), each fallback anchor is tried in order; if none is clear the pose is
 * widened by stepping distance ×1.4 and pitch +8° (up to four steps) until a
 * clear candidate appears, and the last candidate is returned regardless.
 */
export function resolveExteriorPose(
  current: CameraAnchor,
  desired: CameraAnchor,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions,
  fallbacks: readonly (CameraAnchor | undefined)[] = [],
): ResolvedExteriorPose {
  const currentState = stateFromAnchor(current);
  const desiredState = stateFromAnchor(desired);
  const blockedBy = firstBlocking(desired, volumes, options);

  if (blockedBy === undefined) {
    return { anchor: desired, adjusted: false };
  }

  const motion = resolveCameraMotion(currentState, desiredState, volumes, options);
  if (motion.accepted) {
    // A degenerate motion can report accepted while both ends sit inside.
    return { anchor: desired, adjusted: false };
  }
  const lastClear = motion.state;
  const lastClearAnchor = anchorFromState(lastClear);
  if (poseIsClear(lastClear, volumes, options)) {
    return { anchor: lastClearAnchor, adjusted: true, blockedBy: motion.blockedBy ?? blockedBy };
  }

  for (const fallback of fallbacks) {
    if (fallback === undefined) continue;
    if (poseIsClear(stateFromAnchor(fallback), volumes, options)) {
      return {
        anchor: {
          target: [fallback.target[0], fallback.target[1], fallback.target[2]],
          yaw: fallback.yaw,
          pitch: fallback.pitch,
          distance: fallback.distance,
        },
        adjusted: !sameAnchor(fallback, desired),
        blockedBy: motion.blockedBy ?? blockedBy,
      };
    }
  }

  let candidate = desired;
  for (let step = 0; step < 4; step++) {
    candidate = widen(candidate);
    if (poseIsClear(stateFromAnchor(candidate), volumes, options)) {
      return { anchor: candidate, adjusted: true, blockedBy: motion.blockedBy ?? blockedBy };
    }
  }
  return { anchor: candidate, adjusted: true, blockedBy: motion.blockedBy ?? blockedBy };
}

/** The last blocking volume id for a pose, for handle diagnostics. */
export function poseBlockedBy(
  anchor: CameraAnchor,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions,
): string | undefined {
  return firstBlocking(anchor, volumes, options);
}
