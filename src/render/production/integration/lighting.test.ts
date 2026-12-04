/**
 * Production dusk-balance tests (`place-visual` 5.7).
 *
 * Pure Vitest: no PlayCanvas and no DOM. The point-light rig and the dusk
 * overrides are pure data, so the tests prove the production-only isolation,
 * the cooler ambient fill, the readable amber locals, and the unchanged light
 * roles/budget/placement of the comparison sources.
 */
import { Color } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import { TIME_PRESETS } from '../../environment';
import type { BuildingSpec, PlacePlan } from '../contract';
import { GAMEPLAY, anchorFromPose } from '../contract';
import { applyFrameTuning, productionDuskBalance, productionLightingBalance, productionLocalLights } from './lighting';
import type { FrameTuningTarget, LocalLightSpec } from './lighting';

const DUSK_AMBIENT = TIME_PRESETS.dusk.ambientColor;

const luminance = (c: readonly [number, number, number]): number => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];

const CAFE: BuildingSpec = {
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

function planWithLamps(lamps = 2): PlacePlan {
  return {
    id: 'test',
    bounds: { x0: -10, z0: -10, x1: 10, z1: 10 },
    buildings: [CAFE],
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
    props: Array.from({ length: lamps }, (_, index) => ({
      id: `lamp-${index}`,
      kind: 'lamp-post' as const,
      x: -3 + index * 6,
      z: 2,
      yaw: 0,
      scale: 1,
    })),
    vegetation: [],
    anchors: { gameplay: anchorFromPose(GAMEPLAY) },
  };
}

const roles = (lights: readonly LocalLightSpec[]): string[] =>
  lights.map((light) => `${light.role}:${light.name}:${light.position.join(',')}`);

describe('productionDuskBalance', () => {
  it('applies only to the production source in warm light', () => {
    expect(productionDuskBalance('warm', 'production', DUSK_AMBIENT)).not.toBeNull();
    expect(productionDuskBalance('warm', 'place', DUSK_AMBIENT)).toBeNull();
    expect(productionDuskBalance('warm', 'c2', DUSK_AMBIENT)).toBeNull();
    expect(productionDuskBalance('neutral', 'production', TIME_PRESETS.midday.ambientColor)).toBeNull();
  });

  it('cools the ambient fill without darkening it into crushed shadows', () => {
    const balance = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    expect(balance).not.toBeNull();
    if (balance === null) return;

    const from = DUSK_AMBIENT;
    const to = balance.ambient;
    // Cooler means a stronger blue bias than the warm-violet dusk preset.
    expect(to[2] / to[0]).toBeGreaterThan(from[2] / from[0]);
    // Depth must not come from a blanket darkening of the whole fill.
    expect(luminance(to)).toBeGreaterThanOrEqual(luminance(from) * 0.8);
    expect(luminance(to)).toBeLessThanOrEqual(luminance(from));
    for (const channel of to) expect(channel).toBeGreaterThanOrEqual(0);
    for (const channel of to) expect(channel).toBeLessThanOrEqual(1);
    // The caller's env value is never mutated.
    expect(DUSK_AMBIENT).toEqual(TIME_PRESETS.dusk.ambientColor);
  });

  it('keeps amber windows, bulbs and the frame readable instead of flat', () => {
    const balance = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    expect(balance).not.toBeNull();
    if (balance === null) return;

    // Amber emissives stay at least as strong as the C2 warm values.
    expect(balance.materials.interior).toBeGreaterThan(0.95);
    expect(balance.materials.windowGlow).toBeGreaterThan(0.7);
    expect(balance.materials.bulb).toBeGreaterThanOrEqual(3.4);
    // No blanket underexposure, no flat desaturation, no warm tint wash.
    expect(balance.exposure).toBeGreaterThanOrEqual(0.86);
    expect(balance.exposure).toBeLessThanOrEqual(0.92);
    expect(balance.grading.saturation).toBeGreaterThanOrEqual(0);
    expect(balance.grading.contrast).toBeGreaterThan(0.06);
    expect(balance.grading.tint[2]).toBeGreaterThan(balance.grading.tint[0]);
  });
});

describe('productionLocalLights', () => {
  it('retunes colour, intensity and reach without moving or resizing the rig', () => {
    const plan = planWithLamps();
    const balance = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    const base = productionLocalLights('warm', plan, null);
    const dusk = productionLocalLights('warm', plan, balance);

    // Hero, awning, two lamp pools, sky fill and cool rim: within the 5-7 budget.
    expect(base.length).toBeGreaterThanOrEqual(5);
    expect(base.length).toBeLessThanOrEqual(7);
    expect(roles(dusk)).toEqual(roles(base));

    for (const light of dusk) {
      const before = base.find((candidate) => candidate.name === light.name);
      expect(before).toBeDefined();
      if (before === undefined) continue;
      if (light.role === 'sky' || light.role === 'rim') {
        // Cooler fill, not a stronger warm wash.
        expect(light.color[2] / light.color[0]).toBeGreaterThan(before.color[2] / before.color[0]);
      } else {
        expect(light.intensity).toBeGreaterThan(before.intensity);
        // Local pools get tighter, so the warm area stays local.
        expect(light.range).toBeLessThanOrEqual(before.range);
      }
    }
  });

  it('falls back to one street fill when the plan has no lamp posts', () => {
    const plan = planWithLamps(0);
    const lights = productionLocalLights('neutral', plan, null);

    expect(lights.length).toBeGreaterThanOrEqual(5);
    expect(lights.length).toBeLessThanOrEqual(7);
    expect(lights.some((light) => light.role === 'street')).toBe(true);
    expect(lights.some((light) => light.role === 'lamp')).toBe(false);
  });

  it('keeps every rig position derived from the plan', () => {
    const plan = planWithLamps();
    const lights = productionLocalLights('warm', plan, null);

    // Café faces south (+z): the hero sits in front of the storefront.
    expect(lights.find((light) => light.role === 'hero')?.position).toEqual([0, 2.4, 4.2]);
    expect(lights.find((light) => light.name === 'city2-lamp-0')?.position).toEqual([-3, 3.1, 2]);
    expect(lights.find((light) => light.name === 'city2-lamp-1')?.position).toEqual([3, 3.1, 2]);
  });
});

const warmRoles = new Set<string>(['hero', 'awning', 'lamp', 'street']);
const sumIntensity = (lights: readonly LocalLightSpec[], warm: boolean): number =>
  lights
    .filter((light) => warmRoles.has(light.role) === warm)
    .reduce((total, light) => total + light.intensity, 0);

describe('productionLightingBalance', () => {
  it('is a no-op unless warm production opts in', () => {
    const dusk = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    // Omitted flag: exactly the existing dusk treatment.
    expect(productionLightingBalance('warm', 'production', DUSK_AMBIENT, false)).toEqual(dusk);
    // Neutral production and the comparison sources stay base-tuned even when opted in.
    expect(productionLightingBalance('neutral', 'production', TIME_PRESETS.midday.ambientColor, true)).toBeNull();
    expect(productionLightingBalance('warm', 'place', DUSK_AMBIENT, true)).toBeNull();
    expect(productionLightingBalance('warm', 'c2', DUSK_AMBIENT, true)).toBeNull();
  });

  it('meaningfully changes the opted warm production balance', () => {
    const dusk = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    const blue = productionLightingBalance('warm', 'production', DUSK_AMBIENT, true);
    expect(dusk).not.toBeNull();
    expect(blue).not.toBeNull();
    if (dusk === null || blue === null) return;

    expect(blue).not.toEqual(dusk);
    expect(blue.sun).toBeDefined();
    expect(blue.exposure).not.toBe(dusk.exposure);
    expect(blue.ambient[2]).not.toBe(dusk.ambient[2]);
    expect(blue.materials.bulb).not.toBe(dusk.materials.bulb);
  });

  it('keeps the opt-in balance soft, practical-led and grounded', () => {
    const dusk = productionDuskBalance('warm', 'production', DUSK_AMBIENT);
    const blue = productionLightingBalance('warm', 'production', DUSK_AMBIENT, true);
    const plan = planWithLamps();
    expect(dusk).not.toBeNull();
    expect(blue).not.toBeNull();
    if (dusk === null || blue === null) return;

    // Cooler, dimmer key that still clears the shadow threshold (Stage: 0.4).
    expect(blue.sun).toBeDefined();
    const sun = blue.sun;
    if (sun === undefined) return;
    expect(sun.intensity).toBeLessThan(TIME_PRESETS.dusk.sunIntensity);
    expect(sun.intensity).toBeGreaterThanOrEqual(0.4);
    expect(sun.color[2]).toBeGreaterThan(sun.color[0]);
    expect(sun.color).toEqual([0.7, 0.76, 0.98]);
    expect(sun.intensity).toBe(0.7);

    // Legible fill: still a lift over the dusk balance, cool but not a blue
    // wash. 5.49 calibrated the blue bias; 5.56 lowers the fill so the
    // practicals, not the ambient, carry the frame.
    expect(luminance(blue.ambient)).toBeGreaterThanOrEqual(luminance(dusk.ambient) * 0.95);
    expect(luminance(blue.ambient)).toBeLessThanOrEqual(luminance(dusk.ambient) * 1.3);
    expect(blue.ambient[2] / blue.ambient[0]).toBeLessThan(1.5);
    expect(blue.ambient[0]).toBeCloseTo(0.456, 6);
    expect(blue.ambient[1]).toBeCloseTo(0.468, 6);
    expect(blue.ambient[2]).toBeCloseTo(0.612, 6);

    // At unity: recovered shadows without a blown frame or daylight-bright
    // facades. 5.56 trades the extra exposure for a stronger grade.
    expect(blue.exposure).toBeGreaterThan(dusk.exposure);
    expect(blue.exposure).toBeGreaterThanOrEqual(1.0);
    expect(blue.exposure).toBeLessThanOrEqual(1.08);
    expect(blue.exposure).toBe(1.0);
    expect(blue.grading.contrast).toBe(0.09);
    expect(blue.grading.saturation).toBe(0.06);
    expect(blue.grading.tint).toEqual([0.99, 0.99, 1.02]);

    // Same roles, placement and count: the 5-7 light budget is untouched.
    const base = productionLocalLights('warm', plan, dusk);
    const lights = productionLocalLights('warm', plan, blue);
    expect(roles(lights)).toEqual(roles(base));
    expect(lights.length).toBeLessThanOrEqual(7);

    // Practicals soften against the dusk balance but still dominate the cool
    // fill, which stays present as a subordinate ambient lift. No range grows
    // into a floodlight.
    expect(sumIntensity(lights, true)).toBeLessThan(sumIntensity(base, true));
    expect(sumIntensity(lights, true)).toBeGreaterThan(sumIntensity(lights, false));
    expect(sumIntensity(lights, false)).toBeGreaterThan(0);
    for (const light of lights) {
      expect(light.range).toBeGreaterThan(0);
      if (warmRoles.has(light.role)) expect(light.range).toBeLessThanOrEqual(12);
    }

    // Emissive authority follows the practicals.
    expect(blue.materials.windowGlow).toBeGreaterThan(dusk.materials.windowGlow);
    expect(blue.materials.bulb).toBeGreaterThan(dusk.materials.bulb);
    expect(blue.materials.windowGlow).toBe(2.2);
    expect(blue.materials.sign).toBe(0.6);
    expect(blue.materials.bulb).toBe(5.0);
    // Only the blue-hour candidate opts lit windows out of scene fog; the
    // plain dusk balance keeps fog on via the omitted field.
    expect(blue.windowFog).toBe(false);
    expect(dusk.windowFog).toBeUndefined();
  });
});


/** A fake stage matching the frame-tuning surface, with one registered listener. */
function fakeStage(): {
  target: FrameTuningTarget;
  tick: () => void;
  ambient: Color;
  sun: { color: Color; intensity: number };
  tint: () => Color;
} {
  const ambient = new Color(...DUSK_AMBIENT);
  const sun = { color: new Color(...TIME_PRESETS.dusk.sunColor), intensity: TIME_PRESETS.dusk.sunIntensity };
  let currentTint = new Color(1, 0.98, 0.95);
  const grading = {
    contrast: 1.01,
    saturation: 1.02,
    get tint(): Color {
      return currentTint;
    },
    set tint(value: Color) {
      currentTint = value;
    },
  };
  let listener: ((dt: number) => void) | null = null;
  const target: FrameTuningTarget = {
    frame: { grading, update: () => undefined },
    env: { current: { contrast: 1.01, saturation: 1.02 } },
    app: { scene: { ambientLight: ambient } },
    sun: { light: sun },
    onUpdate: (next) => {
      listener = next;
    },
  };
  return {
    target,
    tick: () => listener?.(1 / 60),
    ambient,
    sun,
    tint: () => currentTint,
  };
}

describe('applyFrameTuning', () => {
  it('restores the dusk ambient and tint after a Stage environment rewrite', () => {
    const { target, tick, ambient, tint } = fakeStage();
    const balance = productionDuskBalance('warm', 'production', TIME_PRESETS.dusk.ambientColor);
    expect(balance).not.toBeNull();
    if (balance === null) return;

    applyFrameTuning(target, balance.grading, balance);
    expect(ambient.r).toBeCloseTo(balance.ambient[0]);

    // Stage.applyEnvironment rewrites these from the environment on the tick.
    ambient.copy(new Color(...DUSK_AMBIENT));
    target.frame.grading.contrast = 1.01;
    target.frame.grading.saturation = 1.02;
    target.frame.grading.tint = new Color(1, 0.98, 0.95);
    tick();

    expect(ambient.r).toBeCloseTo(balance.ambient[0]);
    expect(ambient.g).toBeCloseTo(balance.ambient[1]);
    expect(ambient.b).toBeCloseTo(balance.ambient[2]);
    expect(tint().b).toBeCloseTo(balance.grading.tint[2]);
    expect(target.frame.grading.contrast).toBeCloseTo(1.01 + balance.grading.contrast);
  });

  it('re-asserts the blue-hour sun and fill after a Stage environment rewrite', () => {
    const { target, tick, ambient, sun } = fakeStage();
    const balance = productionLightingBalance('warm', 'production', DUSK_AMBIENT, true);
    expect(balance).not.toBeNull();
    if (balance === null || balance.sun === undefined) return;

    applyFrameTuning(target, balance.grading, balance);
    expect(sun.intensity).toBeCloseTo(balance.sun.intensity);

    // Stage.applyEnvironment rewrites ambient, tint and the directional light.
    ambient.copy(new Color(...DUSK_AMBIENT));
    sun.color = new Color(...TIME_PRESETS.dusk.sunColor);
    sun.intensity = TIME_PRESETS.dusk.sunIntensity;
    target.frame.grading.tint = new Color(1, 0.98, 0.95);
    tick();

    expect(sun.color.r).toBeCloseTo(balance.sun.color[0]);
    expect(sun.color.g).toBeCloseTo(balance.sun.color[1]);
    expect(sun.color.b).toBeCloseTo(balance.sun.color[2]);
    expect(sun.intensity).toBeCloseTo(balance.sun.intensity);
    expect(ambient.b).toBeCloseTo(balance.ambient[2]);
    // Grounding survives: the re-asserted key is dimmer but above the shadow cut.
    expect(sun.intensity).toBeGreaterThanOrEqual(0.5);
    expect(sun.intensity).toBeLessThan(TIME_PRESETS.dusk.sunIntensity);
  });

  it('leaves the environment ambient, tint and sun alone without the dusk balance', () => {
    const { target, tick, ambient, sun, tint } = fakeStage();
    applyFrameTuning(target, { contrast: 0.06, saturation: -0.01 }, null);

    // The environment's own values survive a rewrite; only the offset is ours.
    ambient.copy(new Color(...DUSK_AMBIENT));
    sun.color = new Color(...TIME_PRESETS.dusk.sunColor);
    sun.intensity = TIME_PRESETS.dusk.sunIntensity;
    target.frame.grading.tint = new Color(1, 0.98, 0.95);
    tick();

    expect(ambient.r).toBeCloseTo(DUSK_AMBIENT[0]);
    expect(sun.intensity).toBeCloseTo(TIME_PRESETS.dusk.sunIntensity);
    expect(tint().b).toBeCloseTo(0.95);
    expect(target.frame.grading.contrast).toBeCloseTo(1.01 + 0.06);
  });
});
