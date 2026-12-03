import { describe, expect, it } from 'vitest';
import { poseIsClear, resolveCameraMotion } from './cameraClearance';
import type { CameraMotionOptions, CameraStateLike, ProtectedVolume, Vec3Like } from './cameraClearance';

const NEAR_CLIP = 0.5;
const ASPECT = 1.5;
const FOV = 40;

const OPTIONS: CameraMotionOptions = {
  nearClip: NEAR_CLIP,
  aspect: ASPECT,
  fovAtDistance: () => FOV,
  padding: 0,
};

/** Independently computed near-plane enclosing radius for the test profile. */
const RADIUS = (() => {
  const halfHeight = NEAR_CLIP * Math.tan((FOV * Math.PI) / 180 / 2);
  const halfWidth = halfHeight * ASPECT;
  return Math.sqrt(NEAR_CLIP * NEAR_CLIP + halfHeight * halfHeight + halfWidth * halfWidth);
})();

function state(x: number, y: number, z: number, yaw: number, pitch: number, distance: number): CameraStateLike {
  return { target: { x, y, z }, yaw, pitch, distance };
}

function volume(id: string, min: [number, number, number], max: [number, number, number]): ProtectedVolume {
  return {
    id,
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
  };
}

/** Independent copy of the rig's pose math, used to audit the policy. */
function eye(s: CameraStateLike): Vec3Like {
  const yaw = (s.yaw * Math.PI) / 180;
  const pitch = (s.pitch * Math.PI) / 180;
  const cosPitch = Math.cos(pitch);
  return {
    x: s.target.x + s.distance * cosPitch * Math.sin(yaw),
    y: s.target.y + s.distance * Math.sin(pitch),
    z: s.target.z + s.distance * cosPitch * Math.cos(yaw),
  };
}

function interpolate(from: CameraStateLike, to: CameraStateLike, t: number): CameraStateLike {
  const logFrom = Math.log(from.distance);
  const logTo = Math.log(to.distance);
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

/** Euclidean point-to-AABB distance, independent of the policy's slab test. */
function distanceToVolume(point: Vec3Like, volume: ProtectedVolume): number {
  const dx = Math.max(volume.min.x - point.x, 0, point.x - volume.max.x);
  const dy = Math.max(volume.min.y - point.y, 0, point.y - volume.max.y);
  const dz = Math.max(volume.min.z - point.z, 0, point.z - volume.max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Samples the accepted path and proves the near-plane sphere stays outside. */
function expectPathClear(from: CameraStateLike, to: CameraStateLike, volumes: readonly ProtectedVolume[]): void {
  const steps = 2000;
  for (let i = 0; i <= steps; i++) {
    const position = eye(interpolate(from, to, i / steps));
    for (const volume of volumes) {
      if (distanceToVolume(position, volume) < RADIUS - 1e-3) {
        throw new Error(
          `path point ${i}/${steps} (${position.x},${position.y},${position.z}) ` +
            `is ${distanceToVolume(position, volume)} from ${volume.id ?? 'volume'}, ` +
            `inside the ${RADIUS} near-plane radius`,
        );
      }
    }
  }
}

function expectPoseOutside(position: Vec3Like, volume: ProtectedVolume): void {
  expect(distanceToVolume(position, volume)).toBeGreaterThanOrEqual(RADIUS - 1e-3);
}

describe('camera clearance policy', () => {
  it('accepts a clear path and returns the requested state', () => {
    const from = state(0, 0, 0, 0, 30, 20);
    const to = state(30, 0, 0, 0, 30, 20);
    const far = volume('far', [100, -5, -5], [110, 20, 5]);

    const result = resolveCameraMotion(from, to, [far], OPTIONS);

    expect(result.accepted).toBe(true);
    expect(result.fraction).toBe(1);
    expect(result.state).toEqual(to);
  });

  it('rejects a blocked path whose endpoints are clear (no tunnelling)', () => {
    const from = state(-10, 0, 0, 0, 0, 10);
    const to = state(10, 0, 0, 0, 0, 10);
    const wall = volume('wall', [-0.5, -10, 5], [0.5, 10, 15]);

    const result = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('wall');
    expect(result.fraction).toBeGreaterThan(0);
    expect(result.fraction).toBeLessThan(1);
    const stopped = eye(result.state);
    expect(stopped.x).toBeLessThan(-0.5 - RADIUS + 1e-2);
    expect(stopped.x).toBeGreaterThan(-0.5 - RADIUS - 0.5);
    expectPathClear(from, result.state, [wall]);
  });

  it('rejects a near-plane-only collision where the eye stays outside the box', () => {
    // The eye runs 0.5·radius past the wall's +z face: outside the volume but
    // inside the near-plane envelope.
    const nearTargetZ = RADIUS * 0.5;
    const from = state(-20, 0, nearTargetZ, 0, 0, 10);
    const to = state(20, 0, nearTargetZ, 0, 0, 10);
    const wall = volume('near-wall', [-5, -10, 5], [5, 10, 10]);

    const result = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(result.accepted).toBe(false);
    const stopped = eye(result.state);
    expect(stopped.z).toBeGreaterThan(10);
    expect(stopped.x).toBeLessThan(-5 - RADIUS + 1e-2);
    expectPathClear(from, result.state, [wall]);

    // Two radius away the same crossing is clear.
    const clearTargetZ = 10 + RADIUS * 2 - 10;
    const clearFrom = state(-20, 0, clearTargetZ, 0, 0, 10);
    const clearTo = state(20, 0, clearTargetZ, 0, 0, 10);
    expect(resolveCameraMotion(clearFrom, clearTo, [wall], OPTIONS).accepted).toBe(true);
  });

  it('stops a close orbit beside a neighbour even though the endpoint chord is clear', () => {
    const from = state(0, 0, 0, 0, 20, 6);
    const to = state(0, 0, 0, 90, 20, 6);
    const neighbour = volume('neighbour', [3.5, 0, 3.5], [4.5, 6, 4.5]);

    // The endpoints are clear, but the orbit arc passes through the box.
    expect(distanceToVolume(eye(from), neighbour)).toBeGreaterThan(RADIUS);
    expect(distanceToVolume(eye(to), neighbour)).toBeGreaterThan(RADIUS);
    const midpoint = eye(interpolate(from, to, 0.5));
    expect(distanceToVolume(midpoint, neighbour)).toBe(0);

    const result = resolveCameraMotion(from, to, [neighbour], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('neighbour');
    expect(result.fraction).toBeGreaterThan(0);
    expect(result.fraction).toBeLessThan(0.75);
    expectPoseOutside(eye(result.state), neighbour);
    expectPathClear(from, result.state, [neighbour]);
  });

  it('stops a zoom toward a facade before the near plane reaches it', () => {
    const from = state(0, 0, 0, 0, 30, 20);
    const to = state(0, 0, 0, 0, 30, 3);
    const facade = volume('facade', [-3, 0, 2], [3, 6, 4]);

    const result = resolveCameraMotion(from, to, [facade], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.state.distance).toBeGreaterThan(3.5);
    expect(eye(result.state).z).toBeGreaterThanOrEqual(4 + RADIUS - 1e-2);
    expectPathClear(from, result.state, [facade]);
  });

  it('stops a pan toward a wall', () => {
    const from = state(0, 0, 0, 0, 30, 15);
    const to = state(20, 0, 0, 0, 30, 15);
    const wall = volume('pan-wall', [10, 0, 5], [11, 10, 20]);

    const result = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.state.target.x).toBeLessThan(10 - RADIUS + 1e-2);
    expectPathClear(from, result.state, [wall]);
  });

  it('stops a fly-to whose direct path crosses a building', () => {
    const from = state(-25, 0, 0, 0, 25, 20);
    const to = state(25, 0, 0, 0, 25, 20);
    const building = volume('flyto-building', [-4, 0, 10], [4, 15, 26]);

    const result = resolveCameraMotion(from, to, [building], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(eye(result.state).x).toBeLessThan(-4 - RADIUS + 1e-2);
    expectPathClear(from, result.state, [building]);
  });

  it('does not skip a thin obstacle across a large frame delta', () => {
    const from = state(-50, 0, 0, 0, 0, 10);
    const to = state(50, 0, 0, 0, 0, 10);
    const thin = volume('thin-wall', [-0.05, -10, 5], [0.05, 10, 15]);

    const result = resolveCameraMotion(from, to, [thin], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('thin-wall');
    expect(eye(result.state).x).toBeLessThan(-0.05 - RADIUS + 1e-2);
    expectPathClear(from, result.state, [thin]);
  });

  it('leaves a safe pose from which a clear motion is still accepted', () => {
    const from = state(-10, 0, 0, 0, 0, 10);
    const to = state(10, 0, 0, 0, 0, 10);
    const wall = volume('wall', [-0.5, -10, 5], [0.5, 10, 15]);
    const blocked = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(poseIsClear(blocked.state, [wall], OPTIONS)).toBe(true);
    const away = resolveCameraMotion(
      blocked.state,
      state(blocked.state.target.x - 20, 0, blocked.state.target.z, 0, 0, 10),
      [wall],
      OPTIONS,
    );

    expect(away.accepted).toBe(true);
    expect(away.fraction).toBe(1);
    expectPathClear(blocked.state, away.state, [wall]);
  });

  it('reports an enclosed starting pose as blocked with no motion', () => {
    // Used before publishing an occupied site: the current pose is already
    // inside the new volume, so nothing can be accepted until it is moved out.
    const enclosed = state(0, 0, 0, 0, 0, 5);
    const box = volume('enclosing', [-2, -2, 3], [2, 2, 7]);

    expect(poseIsClear(enclosed, [box], OPTIONS)).toBe(false);
    const result = resolveCameraMotion(enclosed, state(10, 0, 0, 0, 0, 5), [box], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.fraction).toBe(0);
  });

  it('treats the pose as clear when no volumes are protected', () => {
    const pose = state(0, 0, 0, 0, 30, 10);
    expect(poseIsClear(pose, [], OPTIONS)).toBe(true);
    expect(resolveCameraMotion(pose, state(100, 0, 0, 0, 30, 10), [], OPTIONS).accepted).toBe(true);
  });
});
