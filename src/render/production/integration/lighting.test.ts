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
import { applyFrameTuning, productionDuskBalance, productionLocalLights } from './lighting';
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

/** A fake stage matching the frame-tuning surface, with one registered listener. */
function fakeStage(): { target: FrameTuningTarget; tick: () => void; ambient: Color; tint: () => Color } {
  const ambient = new Color(...DUSK_AMBIENT);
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
    onUpdate: (next) => {
      listener = next;
    },
  };
  return {
    target,
    tick: () => listener?.(1 / 60),
    ambient,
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

  it('leaves the environment ambient and tint alone without the dusk balance', () => {
    const { target, tick, ambient, tint } = fakeStage();
    applyFrameTuning(target, { contrast: 0.06, saturation: -0.01 }, null);

    // The environment's own values survive a rewrite; only the offset is ours.
    ambient.copy(new Color(...DUSK_AMBIENT));
    target.frame.grading.tint = new Color(1, 0.98, 0.95);
    tick();

    expect(ambient.r).toBeCloseTo(DUSK_AMBIENT[0]);
    expect(tint().b).toBeCloseTo(0.95);
    expect(target.frame.grading.contrast).toBeCloseTo(1.01 + 0.06);
  });
});
