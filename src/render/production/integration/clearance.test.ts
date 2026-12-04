/**
 * Camera-clearance integration tests (Kiro 11.1).
 *
 * Pure Vitest: a minimal `PlacePlan`, no PlayCanvas, no DOM. Proves the
 * production adapter produces conservative volumes, resolves blocked poses to a
 * clear exterior pose, and round-trips anchors exactly.
 */
import { describe, expect, it } from 'vitest';
import type { BuildingSpec, CameraAnchor, PlacePlan } from '../contract';
import { GAMEPLAY, anchorFromPose } from '../contract';
import {
  anchorFromState,
  collectProtectedVolumes,
  poseIsClear,
  resolveExteriorPose,
  stateFromAnchor,
} from './clearance';
import type { CameraMotionOptions } from './clearance';

const OPTIONS: CameraMotionOptions = {
  nearClip: 0.5,
  aspect: 1.66,
  fovAtDistance: () => 42,
};

const BUILDING: BuildingSpec = {
  id: 'test-cafe',
  x: 0,
  z: 0,
  width: 4,
  depth: 6,
  height: 5,
  ridge: 6.5,
  floors: 2,
  facing: 2,
  style: 'cafe',
  roof: 'gable',
  palette: 0,
  accent: 0,
  features: ['storefront'],
  setback: 0.2,
};

function minimalPlan(): PlacePlan {
  return {
    id: 'test',
    bounds: { x0: -10, z0: -10, x1: 10, z1: 10 },
    buildings: [BUILDING],
    background: [],
    streets: [],
    publicSpaces: [],
    sites: [],
    ground: { patches: [], features: [], crossings: [] },
    canal: {
      points: [],
      widths: [],
      waterY: -0.35,
      bankWidth: 0,
      promenadeWidth: 0,
      bridges: [],
      steppedBanks: [],
      moorings: [],
    },
    railway: { points: [], width: 0, deckY: 0, pierEvery: 0, wallHeight: 0, trainAt: 0 },
    props: [],
    vegetation: [],
    anchors: { gameplay: anchorFromPose(GAMEPLAY) },
  };
}

/** A clear pose well outside the test building. */
const CLEAR: CameraAnchor = { target: [0, 0, 0], yaw: 0, pitch: 10, distance: 20 };
/** A pose whose eye sits inside the test building's AABB. */
const INSIDE: CameraAnchor = { target: [0, 1, 0], yaw: 0, pitch: 0, distance: 2 };

describe('collectProtectedVolumes', () => {
  it('returns one conservative AABB per planned building', () => {
    const volumes = collectProtectedVolumes(minimalPlan());
    expect(volumes).toHaveLength(1);
    const [volume] = volumes;
    expect(volume?.id).toBe('test-cafe');
    expect(volume?.min).toEqual({ x: -2, y: 0, z: -3 });
    expect(volume?.max).toEqual({ x: 2, y: 6.5, z: 3 });
  });

  it('unions a built box list into the same AABB', () => {
    const volumes = collectProtectedVolumes(minimalPlan(), () => [
      { x: 0, y: 7.2, z: 0, w: 1, h: 1, d: 1 },
    ]);
    expect(volumes[0]?.max.y).toBe(7.7);
    expect(volumes[0]?.min.x).toBe(-2);
  });
});

describe('resolveExteriorPose', () => {
  it('accepts a clear desired pose unchanged', () => {
    const volumes = collectProtectedVolumes(minimalPlan());
    const desired: CameraAnchor = { ...CLEAR, yaw: 90 };
    const result = resolveExteriorPose(CLEAR, desired, volumes, OPTIONS);
    expect(result.adjusted).toBe(false);
    expect(result.anchor).toEqual(desired);
    expect(poseIsClear(stateFromAnchor(result.anchor), volumes, OPTIONS)).toBe(true);
  });

  it('rejects a pose inside a volume and returns a clear pose', () => {
    const volumes = collectProtectedVolumes(minimalPlan());
    const result = resolveExteriorPose(CLEAR, INSIDE, volumes, OPTIONS, [CLEAR]);
    expect(result.adjusted).toBe(true);
    expect(poseIsClear(stateFromAnchor(result.anchor), volumes, OPTIONS)).toBe(true);
    expect(result.blockedBy).toBe('test-cafe');
  });

  it('falls back to the first clear fallback anchor when the start pose is blocked', () => {
    const volumes = collectProtectedVolumes(minimalPlan());
    const fallback: CameraAnchor = { ...CLEAR, yaw: 180 };
    const result = resolveExteriorPose(INSIDE, INSIDE, volumes, OPTIONS, [INSIDE, fallback]);
    expect(result.adjusted).toBe(true);
    expect(result.anchor).toEqual(fallback);
    expect(poseIsClear(stateFromAnchor(result.anchor), volumes, OPTIONS)).toBe(true);
  });
});

describe('anchor/state round-trip', () => {
  it('stateFromAnchor and anchorFromState agree within 1e-6', () => {
    const anchor = anchorFromPose(GAMEPLAY);
    const back = anchorFromState(stateFromAnchor(anchor));
    expect(Math.abs(back.target[0] - anchor.target[0])).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(back.target[1] - anchor.target[1])).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(back.target[2] - anchor.target[2])).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(back.yaw - anchor.yaw)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(back.pitch - anchor.pitch)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(back.distance - anchor.distance)).toBeLessThanOrEqual(1e-6);
  });
});
