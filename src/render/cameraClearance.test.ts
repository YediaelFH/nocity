import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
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

/**
 * Minimum Euclidean distance between a straight segment and an AABB, computed
 * without the policy's slab test. Distance to a convex set along a segment is
 * convex, so a coarse scan followed by ternary refinement finds the minimum.
 * This audits the swept volume, not just sampled eye points: a thin wall
 * between two clear endpoints still yields a small distance.
 */
function segmentDistanceToVolume(a: Vec3Like, b: Vec3Like, volume: ProtectedVolume): number {
  const at = (t: number): Vec3Like => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  let best = Infinity;
  let bestT = 0;
  const coarse = 16;
  for (let i = 0; i <= coarse; i++) {
    const t = i / coarse;
    const distance = distanceToVolume(at(t), volume);
    if (distance < best) {
      best = distance;
      bestT = t;
    }
  }
  let low = Math.max(0, bestT - 1 / coarse);
  let high = Math.min(1, bestT + 1 / coarse);
  for (let i = 0; i < 40; i++) {
    const left = low + (high - low) / 3;
    const right = high - (high - low) / 3;
    if (distanceToVolume(at(left), volume) <= distanceToVolume(at(right), volume)) high = right;
    else low = left;
  }
  return Math.min(best, distanceToVolume(at((low + high) / 2), volume));
}

/**
 * Smallest segment-to-volume distance along the interpolated camera curve.
 * The curve is sampled more finely than the policy samples it, so the audit
 * measures the true path rather than the policy's straight chords.
 */
function minimumSweptClearance(
  from: CameraStateLike,
  to: CameraStateLike,
  volumes: readonly ProtectedVolume[],
): number {
  if (volumes.length === 0) return Infinity;
  const rotation = Math.max(Math.abs(to.yaw - from.yaw), Math.abs(to.pitch - from.pitch));
  const distanceRatio = Math.abs(Math.log(Math.max(1e-6, to.distance) / Math.max(1e-6, from.distance)));
  const steps = Math.min(
    1024,
    Math.max(96, Math.ceil(rotation * 2), Math.ceil(distanceRatio / 0.005)),
  );
  let minimum = Infinity;
  let previous = eye(from);
  for (let i = 1; i <= steps; i++) {
    const position = eye(interpolate(from, to, i / steps));
    for (const volume of volumes) {
      minimum = Math.min(minimum, segmentDistanceToVolume(previous, position, volume));
    }
    previous = position;
  }
  return minimum;
}

/**
 * Samples the accepted path and proves the near-plane sphere stays outside.
 * The 5e-3 tolerance is the residual chord error of sampling a curve; it is
 * far below the near-plane radius, so an accepted path that clips the envelope
 * still fails.
 */
function expectPathClear(from: CameraStateLike, to: CameraStateLike, volumes: readonly ProtectedVolume[]): void {
  const clearance = minimumSweptClearance(from, to, volumes);
  if (clearance < RADIUS - 5e-3) {
    throw new Error(
      `swept path clearance ${clearance} is inside the ${RADIUS} near-plane radius ` +
        `(from ${JSON.stringify(from)} to ${JSON.stringify(to)})`,
    );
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

// ---------------------------------------------------------------------------
// Independent swept-volume audit
// ---------------------------------------------------------------------------

describe('independent swept-volume audit', () => {
  it('accepts normal movement and measures the swept path as clear', () => {
    const from = state(0, 0, 0, 0, 30, 20);
    const to = state(30, 0, 0, 0, 30, 20);
    const far = volume('far', [100, -5, -5], [110, 20, 5]);

    const result = resolveCameraMotion(from, to, [far], OPTIONS);

    expect(result.accepted).toBe(true);
    expect(minimumSweptClearance(from, result.state, [far])).toBeGreaterThanOrEqual(RADIUS - 5e-3);
    expectPathClear(from, result.state, [far]);
  });

  it('rejects a blocked path whose endpoints are clear', () => {
    const from = state(-10, 0, 0, 0, 0, 10);
    const to = state(10, 0, 0, 0, 0, 10);
    const wall = volume('wall', [-0.5, -10, 5], [0.5, 10, 15]);

    // Each endpoint's near-plane envelope is clear ...
    expect(poseIsClear(from, [wall], OPTIONS)).toBe(true);
    expect(poseIsClear(to, [wall], OPTIONS)).toBe(true);
    // ... while the independently measured swept path intersects it.
    expect(minimumSweptClearance(from, to, [wall])).toBeLessThan(RADIUS);

    const result = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('wall');
    expectPathClear(from, result.state, [wall]);
  });

  it('detects near-plane clipping while the eye never enters the box', () => {
    const nearTargetZ = RADIUS * 0.5;
    const from = state(-20, 0, nearTargetZ, 0, 0, 10);
    const to = state(20, 0, nearTargetZ, 0, 0, 10);
    const wall = volume('near-wall', [-5, -10, 5], [5, 10, 10]);

    // The eye itself stays outside the box at every sample ...
    expect(distanceToVolume(eye(from), wall)).toBeGreaterThan(0);
    expect(distanceToVolume(eye(to), wall)).toBeGreaterThan(0);
    expect(distanceToVolume(eye(interpolate(from, to, 0.5)), wall)).toBeGreaterThan(0);
    // ... yet the swept near-plane envelope clips the box.
    expect(minimumSweptClearance(from, to, [wall])).toBeLessThan(RADIUS);

    const result = resolveCameraMotion(from, to, [wall], OPTIONS);

    expect(result.accepted).toBe(false);
    expectPathClear(from, result.state, [wall]);
  });

  it('stops a combined pan and zoom whose curved path clips a building the chord misses', () => {
    // Distance interpolates in log space while the target pans linearly, so the
    // eye follows a curve below the straight endpoint chord. The chord clears
    // this low building; the true path dips through it.
    const from = state(0, 0, -10, 0, 10, 16);
    const to = state(0, 0, 4, 0, 10, 4);
    const blocker = volume('curve-blocker', [-0.5, 0, 4.5], [0.5, 2, 5]);

    expect(poseIsClear(from, [blocker], OPTIONS)).toBe(true);
    expect(poseIsClear(to, [blocker], OPTIONS)).toBe(true);
    const midpoint = eye(interpolate(from, to, 0.25));
    expect(distanceToVolume(midpoint, blocker)).toBe(0);
    // The straight endpoint chord stays clear (the policy's single old step).
    expect(segmentDistanceToVolume(eye(from), eye(to), blocker)).toBeGreaterThan(RADIUS);

    const result = resolveCameraMotion(from, to, [blocker], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('curve-blocker');
    expect(result.fraction).toBeGreaterThan(0);
    expect(result.fraction).toBeLessThan(0.5);
    expectPathClear(from, result.state, [blocker]);
  });

  it('does not tunnel through a thin obstacle across a large frame delta', () => {
    const from = state(-500, 0, 0, 0, 0, 10);
    const to = state(500, 0, 0, 0, 0, 10);
    const thin = volume('thin-wall', [-0.05, -10, 5], [0.05, 10, 15]);

    expect(minimumSweptClearance(from, to, [thin])).toBeLessThan(RADIUS);

    const result = resolveCameraMotion(from, to, [thin], OPTIONS);

    expect(result.accepted).toBe(false);
    expect(result.blockedBy).toBe('thin-wall');
    expectPathClear(from, result.state, [thin]);
  });
});

// ---------------------------------------------------------------------------
// Property 6
// ---------------------------------------------------------------------------

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

type CameraMove =
  | { kind: 'orbit'; dYaw: number }
  | { kind: 'pitch'; dPitch: number }
  | { kind: 'zoom'; factor: number }
  | { kind: 'pan'; dx: number; dz: number }
  | { kind: 'fly'; target: { x: number; y: number; z: number }; pitch: number; distance: number };

const exteriorPoseArb: fc.Arbitrary<CameraStateLike> = fc.record({
  target: fc.record({
    x: fc.double({ min: -30, max: 30, noNaN: true }),
    y: fc.double({ min: -2, max: 6, noNaN: true }),
    z: fc.double({ min: -30, max: 30, noNaN: true }),
  }),
  yaw: fc.double({ min: -180, max: 180, noNaN: true }),
  pitch: fc.double({ min: 10, max: 60, noNaN: true }),
  distance: fc.double({ min: 5, max: 60, noNaN: true }),
});

const volumesArb: fc.Arbitrary<ProtectedVolume[]> = fc.array(
  fc
    .record({
      id: fc.integer({ min: 0, max: 2 }).map((n) => `building-${n}`),
      x: fc.double({ min: -28, max: 28, noNaN: true }),
      y: fc.double({ min: -1, max: 4, noNaN: true }),
      z: fc.double({ min: -28, max: 28, noNaN: true }),
      width: fc.double({ min: 2, max: 12, noNaN: true }),
      height: fc.double({ min: 2, max: 18, noNaN: true }),
      depth: fc.double({ min: 2, max: 12, noNaN: true }),
    })
    .map(({ id, x, y, z, width, height, depth }) =>
      volume(id, [x, y, z], [x + width, y + height, z + depth]),
    ),
  { minLength: 1, maxLength: 3 },
);

const moveArb: fc.Arbitrary<CameraMove> = fc.oneof(
  fc.record({ kind: fc.constant('orbit' as const), dYaw: fc.double({ min: -120, max: 120, noNaN: true }) }),
  fc.record({ kind: fc.constant('pitch' as const), dPitch: fc.double({ min: -40, max: 40, noNaN: true }) }),
  fc.record({ kind: fc.constant('zoom' as const), factor: fc.double({ min: 0.4, max: 2.5, noNaN: true }) }),
  fc.record({
    kind: fc.constant('pan' as const),
    dx: fc.double({ min: -15, max: 15, noNaN: true }),
    dz: fc.double({ min: -15, max: 15, noNaN: true }),
  }),
  fc.record({
    kind: fc.constant('fly' as const),
    target: fc.record({
      x: fc.double({ min: -35, max: 35, noNaN: true }),
      y: fc.double({ min: -2, max: 6, noNaN: true }),
      z: fc.double({ min: -35, max: 35, noNaN: true }),
    }),
    pitch: fc.double({ min: 10, max: 60, noNaN: true }),
    distance: fc.double({ min: 4, max: 70, noNaN: true }),
  }),
);

/** Applies one input the way `CameraRig` clamps it, then resolves it. */
function applyMove(current: CameraStateLike, move: CameraMove): CameraStateLike {
  const next: CameraStateLike = {
    target: { ...current.target },
    yaw: current.yaw,
    pitch: current.pitch,
    distance: current.distance,
  };
  switch (move.kind) {
    case 'orbit':
      next.yaw = current.yaw + move.dYaw;
      break;
    case 'pitch':
      next.pitch = clamp(current.pitch + move.dPitch, 10, 60);
      break;
    case 'zoom':
      next.distance = clamp(current.distance * move.factor, 4, 70);
      break;
    case 'pan':
      next.target.x += move.dx;
      next.target.z += move.dz;
      break;
    case 'fly':
      next.target = { ...move.target };
      next.pitch = clamp(move.pitch, 10, 60);
      next.distance = clamp(move.distance, 4, 70);
      break;
  }
  return next;
}

describe('city-renderer camera clearance (Task 11.2)', () => {
  // Feature: city-renderer, Property 6: Accepted camera motion is continuously clear
  it('Property 6: accepted camera motion is continuously clear', { timeout: 90_000 }, () => {
    /** **Validates: Requirements 5.1, 5.2, 5.3** */
    fc.assert(
      fc.property(
        exteriorPoseArb,
        volumesArb,
        fc.array(moveArb, { minLength: 1, maxLength: 4 }),
        (start, volumes, moves) => {
          // Property 6 only concerns a valid exterior starting pose.
          fc.pre(poseIsClear(start, volumes, OPTIONS));

          let current = start;
          for (const move of moves) {
            const requested = applyMove(current, move);
            const result = resolveCameraMotion(current, requested, volumes, OPTIONS);

            if (result.accepted) {
              // The whole accepted segment and its swept near-plane envelope
              // stay outside every protected volume.
              expect(result.fraction).toBe(1);
              expectPathClear(current, result.state, volumes);
            } else {
              // The returned pose is the last clear one, and the traversed
              // part of the requested path is clear too.
              expect(result.fraction).toBeGreaterThanOrEqual(0);
              expect(result.fraction).toBeLessThan(1);
              expect(poseIsClear(result.state, volumes, OPTIONS)).toBe(true);
              expectPathClear(current, result.state, volumes);
              // A usable exterior pose: the reverse request is accepted.
              expect(resolveCameraMotion(result.state, current, volumes, OPTIONS).accepted).toBe(true);
            }

            current = result.state;
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});
