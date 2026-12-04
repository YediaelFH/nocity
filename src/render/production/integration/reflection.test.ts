/**
 * Node-safe checks for the opt-in water reflection.
 *
 * These cover the URL flag, the update policy, the target-size clamp and the
 * water-plane mirror matrix. Nothing here constructs a device, a render target,
 * or a camera, so the suite runs without a GPU.
 */
import { Mat4, Vec3 } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import {
  WATER_REFLECTION_INTERVAL,
  WATER_REFLECTION_MAX_HEIGHT,
  WATER_REFLECTION_MAX_WIDTH,
  reflectionDue,
  reflectionMirrorMatrix,
  reflectionTargetSize,
  waterFlagFrom,
} from './reflection';
import type { ReflectionPose } from './reflection';

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe('waterFlagFrom', () => {
  it('enables only the exact reflect value', () => {
    expect(waterFlagFrom(params('city2&water=reflect'))).toBe('reflect');
    expect(waterFlagFrom(params('city2&water=off'))).toBe('off');
    expect(waterFlagFrom(params('city2'))).toBe('off');
    expect(waterFlagFrom(params('city2&water='))).toBe('off');
    expect(waterFlagFrom(params('city2&water=REFLECT'))).toBe('off');
    expect(waterFlagFrom(params('city2&water=on'))).toBe('off');
  });
});

describe('reflectionTargetSize', () => {
  it('caps a 1366x768 canvas at 512x256 and keeps its aspect ratio', () => {
    const size = reflectionTargetSize(1366, 768, 16384);
    expect(size.width).toBeLessThanOrEqual(WATER_REFLECTION_MAX_WIDTH);
    expect(size.height).toBeLessThanOrEqual(WATER_REFLECTION_MAX_HEIGHT);
    expect(size.width).toBeLessThanOrEqual(Math.floor(1366 / 2));
    expect(size.height).toBeLessThanOrEqual(Math.floor(768 / 2));
    expect(size.width / size.height).toBeCloseTo(1366 / 768, 2);
  });

  it('uses half of a canvas that is already smaller than the caps', () => {
    expect(reflectionTargetSize(400, 300, 16384)).toEqual({ width: 200, height: 150 });
  });

  it('never exceeds the device texture limit', () => {
    const size = reflectionTargetSize(1366, 768, 64);
    expect(size.width).toBeLessThanOrEqual(64);
    expect(size.height).toBeLessThanOrEqual(64);
    expect(size.width).toBeGreaterThan(0);
    expect(size.height).toBeGreaterThan(0);
  });

  it('falls back to 1x1 for unusable dimensions', () => {
    expect(reflectionTargetSize(0, 0, 0)).toEqual({ width: 1, height: 1 });
    expect(reflectionTargetSize(Number.NaN, 768, 16384)).toEqual({ width: 1, height: 1 });
  });
});

describe('reflectionMirrorMatrix', () => {
  it('reflects a known point about the canal plane at y -1.15', () => {
    const matrix = reflectionMirrorMatrix(-1.15);
    const reflected = new Vec3();
    matrix.transformPoint(new Vec3(3, 5, 7), reflected);
    expect(reflected.x).toBeCloseTo(3, 6);
    expect(reflected.y).toBeCloseTo(-7.3, 6);
    expect(reflected.z).toBeCloseTo(7, 6);
  });

  it('leaves points on the plane in place', () => {
    const matrix = reflectionMirrorMatrix(-1.15);
    const reflected = new Vec3();
    matrix.transformPoint(new Vec3(2, -1.15, -4), reflected);
    expect(reflected.y).toBeCloseTo(-1.15, 6);
  });

  it('is its own inverse', () => {
    const matrix = reflectionMirrorMatrix(0.42);
    const point = new Vec3(-8, 3.5, 11);
    const once = new Vec3();
    const twice = new Vec3();
    matrix.transformPoint(point, once);
    matrix.transformPoint(once, twice);
    expect(twice.x).toBeCloseTo(point.x, 6);
    expect(twice.y).toBeCloseTo(point.y, 6);
    expect(twice.z).toBeCloseTo(point.z, 6);
  });

  it('agrees with the engine setReflection contract for a horizontal plane', () => {
    const matrix = reflectionMirrorMatrix(0);
    const data = matrix.data;
    expect(data[0]).toBe(1);
    expect(data[5]).toBe(-1);
    expect(data[10]).toBe(1);
    expect(data[13]).toBe(0);
  });
});

const poseA: ReflectionPose = { position: [1, 8, 20], rotation: [0, 0, 0, 1], fov: 50 };
const poseB: ReflectionPose = { position: [2, 8, 20], rotation: [0, 0, 0, 1], fov: 50 };
const base = { lastRenderFrame: 0, lastPose: poseA, lastSignature: 'warm:shipped' } as const;

describe('reflectionDue', () => {
  it('exposes the documented cadence', () => {
    expect(WATER_REFLECTION_INTERVAL).toBe(3);
  });

  it('renders the first time', () => {
    expect(
      reflectionDue(
        { lastRenderFrame: null, lastPose: null, lastSignature: null },
        { frame: 0, pose: poseA, signature: 'warm:shipped' },
      ),
    ).toBe(true);
  });

  it('never renders twice in one frame', () => {
    expect(reflectionDue(base, { frame: 0, pose: poseB, signature: 'warm:shipped' })).toBe(false);
    expect(reflectionDue(base, { frame: 0, pose: poseA, signature: 'neutral:shipped' })).toBe(false);
  });

  it('freezes while the pose and light signature are static', () => {
    for (let frame = 1; frame < 40; frame++) {
      expect(reflectionDue(base, { frame, pose: poseA, signature: 'warm:shipped' })).toBe(false);
    }
  });

  it('throttles a moving camera to one pass per interval', () => {
    expect(reflectionDue(base, { frame: 1, pose: poseB, signature: 'warm:shipped' })).toBe(false);
    expect(reflectionDue(base, { frame: 2, pose: poseB, signature: 'warm:shipped' })).toBe(false);
    expect(reflectionDue(base, { frame: 3, pose: poseB, signature: 'warm:shipped' })).toBe(true);
  });

  it('honours a custom interval', () => {
    const history = { lastRenderFrame: 10, lastPose: poseA, lastSignature: 'warm:shipped' } as const;
    expect(reflectionDue(history, { frame: 15, pose: poseB, signature: 'warm:shipped' }, 5)).toBe(true);
    expect(reflectionDue(history, { frame: 14, pose: poseB, signature: 'warm:shipped' }, 5)).toBe(false);
  });

  it('renders immediately on a light or preset change', () => {
    expect(reflectionDue(base, { frame: 1, pose: poseA, signature: 'neutral:shipped' })).toBe(true);
    expect(reflectionDue(base, { frame: 1, pose: poseA, signature: 'warm:target45' })).toBe(true);
  });

  it('treats sub-epsilon pose noise as static', () => {
    const jittered: ReflectionPose = {
      position: [1 + 1e-9, 8, 20],
      rotation: [0, 0, 0, 1 + 1e-9],
      fov: 50 + 1e-9,
    };
    expect(reflectionDue(base, { frame: 3, pose: jittered, signature: 'warm:shipped' })).toBe(false);
  });
});

describe('mat4 sanity', () => {
  it('keeps the identity transform usable in this node test environment', () => {
    const point = new Vec3(1, 2, 3);
    const out = new Vec3();
    new Mat4().transformPoint(point, out);
    expect(out.equals(point)).toBe(true);
  });
});
