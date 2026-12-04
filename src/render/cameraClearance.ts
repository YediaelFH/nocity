/**
 * Continuous camera clearance.
 *
 * `CameraRig.place` derives the camera position from
 * `target + distance * (cos(pitch)·sin(yaw), sin(pitch), cos(pitch)·cos(yaw))`.
 * `resolveCameraMotion` uses the same pose math to sweep every proposed motion
 * segment against conservative building AABBs, expanded by a radius that
 * encloses the camera's near plane for the current vertical FOV and aspect
 * ratio. The radius is orientation-independent, so it protects the near plane
 * for any yaw and pitch along the segment.
 *
 * Only accepted segments are returned. On obstruction the function returns the
 * last clear pose, so callers never apply a motion that crosses a protected
 * volume. Pure math: no PlayCanvas, DOM, or storage.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** The transform `CameraRig` keeps in `current` and `desired`. */
export interface CameraStateLike {
  target: Vec3Like;
  yaw: number;
  pitch: number;
  distance: number;
}

/** A conservative exterior volume of an ambient or knowledge building. */
export interface ProtectedVolume {
  /** Optional stable identity, reported when this volume blocks a motion. */
  id?: string;
  /** World-space minimum corner. */
  min: Vec3Like;
  /** World-space maximum corner. */
  max: Vec3Like;
}

export interface CameraMotionOptions {
  /** Camera near clip distance in world units. Defaults to 0.5. */
  nearClip?: number;
  /** Viewport width / height. Defaults to 1. */
  aspect?: number;
  /**
   * Vertical field of view in degrees at a camera distance. The rig passes its
   * own `fovFor`; without it the policy assumes a conservative 60°.
   */
  fovAtDistance?: (distance: number) => number;
  /** Extra safety on top of the near-plane radius. Defaults to 0.05. */
  padding?: number;
}

export interface CameraMotionResult {
  /** False when the proposed motion was obstructed and a safe pose returned. */
  accepted: boolean;
  /** Fraction of the requested state change that the returned pose represents. */
  fraction: number;
  /** The pose to apply: the requested `to` when clear, else the last clear pose. */
  state: CameraStateLike;
  /** The volume that blocked the motion, when `accepted` is false. */
  blockedBy?: string;
}

const DEFAULT_NEAR_CLIP = 0.5;
const DEFAULT_ASPECT = 1;
/** Wider than the rig's widest FOV, so a missing profile stays conservative. */
const DEFAULT_FOV = 60;
const DEFAULT_PADDING = 0.05;
/** Maximum yaw/pitch change per sampled sub-segment. */
const ROTATION_STEP_DEGREES = 1;
/**
 * Maximum |ln(distance ratio)| per sampled sub-segment. Target interpolation is
 * linear, but distance is interpolated in log space, so a combined pan and zoom
 * follows a curved eye path. Rotation alone does not bound that curvature; this
 * keeps the straight-chord approximation within a small fraction of the
 * near-plane radius.
 */
const DISTANCE_STEP_LOG = 0.01;
const MAX_SUBDIVISIONS = 720;
const BISECTION_STEPS = 24;
const DEG = Math.PI / 180;

/**
 * Radius of the sphere centred on the eye that encloses the near plane for a
 * vertical FOV and aspect ratio. `nearClip` is the view-space depth of the near
 * plane; its half-height is `nearClip · tan(fov / 2)`.
 */
export function nearPlaneRadius(fovDegrees: number, aspect: number, nearClip: number): number {
  const halfHeight = nearClip * Math.tan((fovDegrees * DEG) / 2);
  const halfWidth = halfHeight * aspect;
  return Math.sqrt(nearClip * nearClip + halfHeight * halfHeight + halfWidth * halfWidth);
}

/** World-space camera position for a state, matching `CameraRig.place`. */
export function cameraPositionFor(state: CameraStateLike): Vec3Like {
  const yaw = state.yaw * DEG;
  const pitch = state.pitch * DEG;
  const cosPitch = Math.cos(pitch);
  return {
    x: state.target.x + state.distance * cosPitch * Math.sin(yaw),
    y: state.target.y + state.distance * Math.sin(pitch),
    z: state.target.z + state.distance * cosPitch * Math.cos(yaw),
  };
}

function marginFor(state: CameraStateLike, options: CameraMotionOptions): number {
  const fov = options.fovAtDistance?.(state.distance) ?? DEFAULT_FOV;
  const aspect = options.aspect ?? DEFAULT_ASPECT;
  const nearClip = options.nearClip ?? DEFAULT_NEAR_CLIP;
  return nearPlaneRadius(fov, aspect, nearClip) + (options.padding ?? DEFAULT_PADDING);
}

/** True when the state's near-plane envelope does not intersect any volume. */
export function poseIsClear(
  state: CameraStateLike,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions = {},
): boolean {
  if (volumes.length === 0) return true;
  const position = cameraPositionFor(state);
  const margin = marginFor(state, options);
  for (const volume of volumes) {
    if (
      position.x >= volume.min.x - margin &&
      position.x <= volume.max.x + margin &&
      position.y >= volume.min.y - margin &&
      position.y <= volume.max.y + margin &&
      position.z >= volume.min.z - margin &&
      position.z <= volume.max.z + margin
    ) {
      return false;
    }
  }
  return true;
}

/** Interpolates the state at `t`; distance is interpolated in log space. */
function stateAt(from: CameraStateLike, to: CameraStateLike, t: number): CameraStateLike {
  const logFrom = Math.log(Math.max(1e-6, from.distance));
  const logTo = Math.log(Math.max(1e-6, to.distance));
  return {
    target: {
      x: from.target.x + (to.target.x - from.target.x) * t,
      y: from.target.y + (to.target.y - from.target.y) * t,
      z: from.target.z + (to.target.z - from.target.z) * t,
    },
    yaw: from.yaw + (to.yaw - from.yaw) * t,
    pitch: from.pitch + (to.pitch - from.pitch) * t,
    distance: Math.exp(logFrom + (logTo - logFrom) * t),
  };
}

/**
 * Slab test between a swept segment and one volume expanded by `margin`. An
 * exact segment test avoids tunnelling through thin obstacles regardless of
 * how large the frame delta is.
 */
function segmentHitsVolume(a: Vec3Like, b: Vec3Like, volume: ProtectedVolume, margin: number): boolean {
  const stretch = (
    axis: 'x' | 'y' | 'z',
    tMin: number,
    tMax: number,
  ): { tMin: number; tMax: number; miss: boolean } => {
    const low = volume.min[axis] - margin;
    const high = volume.max[axis] + margin;
    const start = a[axis];
    const delta = b[axis] - start;
    if (Math.abs(delta) < 1e-12) {
      if (start < low || start > high) return { tMin, tMax, miss: true };
      return { tMin, tMax, miss: false };
    }
    let near = (low - start) / delta;
    let far = (high - start) / delta;
    if (near > far) {
      const swap = near;
      near = far;
      far = swap;
    }
    const nextMin = Math.max(tMin, near);
    const nextMax = Math.min(tMax, far);
    return { tMin: nextMin, tMax: nextMax, miss: nextMin > nextMax };
  };

  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const result = stretch(axis, tMin, tMax);
    if (result.miss) return false;
    tMin = result.tMin;
    tMax = result.tMax;
  }
  return true;
}

function firstBlockingVolume(
  a: Vec3Like,
  b: Vec3Like,
  volumes: readonly ProtectedVolume[],
  margin: number,
): ProtectedVolume | undefined {
  for (const volume of volumes) {
    if (segmentHitsVolume(a, b, volume, margin)) return volume;
  }
  return undefined;
}

function segmentClear(
  a: CameraStateLike,
  b: CameraStateLike,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions,
): boolean {
  const margin = Math.max(marginFor(a, options), marginFor(b, options));
  return firstBlockingVolume(cameraPositionFor(a), cameraPositionFor(b), volumes, margin) === undefined;
}

/**
 * Resolves a requested state change into an accepted pose.
 *
 * The proposed motion is sampled so a curved orbit or a log-space zoom stays
 * within a small fraction of the near-plane radius, then each straight
 * sub-segment is tested exactly against the expanded volumes. On obstruction
 * the clear fraction is found by bisection and returned, so the camera stops
 * at the last safe pose and can continue with any clear input from there.
 */
export function resolveCameraMotion(
  from: CameraStateLike,
  to: CameraStateLike,
  volumes: readonly ProtectedVolume[],
  options: CameraMotionOptions = {},
): CameraMotionResult {
  if (volumes.length === 0) {
    return { accepted: true, fraction: 1, state: to };
  }

  const rotation = Math.max(Math.abs(to.yaw - from.yaw), Math.abs(to.pitch - from.pitch));
  const distanceRatio = Math.abs(
    Math.log(Math.max(1e-6, to.distance) / Math.max(1e-6, from.distance)),
  );
  const steps = Math.max(
    1,
    Math.min(
      MAX_SUBDIVISIONS,
      Math.ceil(Math.max(rotation / ROTATION_STEP_DEGREES, distanceRatio / DISTANCE_STEP_LOG)),
    ),
  );

  for (let i = 0; i < steps; i++) {
    const startFraction = i / steps;
    const endFraction = (i + 1) / steps;
    const start = i === 0 ? from : stateAt(from, to, startFraction);
    const end = stateAt(from, to, endFraction);
    const margin = Math.max(marginFor(start, options), marginFor(end, options));
    const blocked = firstBlockingVolume(cameraPositionFor(start), cameraPositionFor(end), volumes, margin);
    if (blocked === undefined) continue;

    // Bisect the first blocked sub-segment for the furthest clear pose.
    let low = startFraction;
    let high = endFraction;
    for (let iteration = 0; iteration < BISECTION_STEPS; iteration++) {
      const middle = (low + high) / 2;
      const candidate = stateAt(from, to, middle);
      if (segmentClear(start, candidate, volumes, options)) low = middle;
      else high = middle;
    }
    return {
      accepted: false,
      fraction: low,
      state: low === startFraction ? start : stateAt(from, to, low),
      blockedBy: blocked.id,
    };
  }

  return { accepted: true, fraction: 1, state: to };
}
