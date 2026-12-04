/**
 * Opt-in linear horizon fog for the production preview (`place-visual` 5.39).
 *
 * This is a reversible atmosphere candidate, not a default. Nothing here runs
 * until the scene integrator explicitly calls `applyCandidateHorizonFog`; the
 * unflagged preview, the shared `Stage`, the quality tiers, TAA, SSAO, bloom,
 * shadows and every existing preset stay untouched.
 *
 * ## What the candidate changes
 *
 * - The scene fog becomes `FOG_LINEAR` for a fixed world-space range. Linear
 *   fog is the approved direction because it fades distance without the
 *   sun-coloured volumetric veil.
 * - The fog colour is the approved dusk haze for the active light state. Warm
 *   is a violet-grey haze authored for this candidate; neutral keeps the
 *   production neutral sky horizon. Both are authored sRGB bytes.
 * - The volumetric fog pass is disabled. Its scale, steps and local-light
 *   settings are left as the shared preset wrote them, so re-enabling the pass
 *   restores the previous configuration.
 * - SSAO is forced off and the vignette is capped at 0.2, the two settings the
 *   blue-hour review found responsible for crushing secondary shadows. Both are
 *   re-asserted on drift like the fog.
 *
 * ## Colour space (checked against PlayCanvas 2.24.3)
 *
 * `Scene.fog` is a `FogParams`. Its `color` is documented and implemented as
 * sRGB: `setFogConstants()` writes `Color.linear(fogParams.color)` into the
 * shader's linear `fog_color` uniform. The candidate therefore sets the
 * authored sRGB bytes divided by 255 and must not pre-linearise them; doing so
 * would darken the haze a second time.
 *
 * ## Re-assertion
 *
 * `Stage.applyEnvironment` rewrites `scene.fog` from the environment (the High
 * tier forces `FOG_NONE`; the Low tier rewrites colour and range) and can run
 * again after `setEnvironment`, `setQuality`, `markViewChanged` or a weather
 * blend. The candidate re-applies through `Stage.onUpdate`, which runs after
 * `applyEnvironment` in the same tick, and only writes on drift so the
 * per-frame cost is a handful of comparisons. Calling the function again with
 * the other light state retargets the existing listener instead of stacking a
 * second one.
 *
 * Pure data and state: no PlayCanvas objects are allocated, no render target,
 * no DOM, no clock and no randomness.
 */
import { FOG_LINEAR, SSAOTYPE_NONE } from 'playcanvas';
import { PRODUCTION_SKY_HORIZON } from '../performance/presets';
import type { SliceLight } from '../../slice/c2/contract';

/**
 * Authored linear-fog range in world units.
 *
 * The matched gameplay anchors sit roughly 30-45 m from the place, so fog does
 * not begin inside the focus and the street, café, canal and near frontage keep
 * their material response. The furthest authored enclosure corner is about
 * 125 m from the Overview; 5.49 pushes both stops back so that corner sits
 * under half haze instead of near saturation. That keeps the silhouette
 * layers behind the near fabric readable and stops the pale horizon colour
 * reading as a flat card, while distant fabric still fades before the fog
 * reaches full strength. These are scene distances, not screen-space or
 * view-distance values: the same skyline fades the same way from every anchor.
 */
export const HORIZON_FOG_RANGE = { start: 45, end: 190 } as const;

/**
 * The approved dusk haze per light state, as sRGB bytes.
 *
 * Warm is a violet-grey haze that sits behind the warm practicals without
 * matching the sky gradient, so distant masses read as darker silhouettes
 * instead of dissolving into the horizon. Neutral keeps the production neutral
 * horizon unchanged.
 */
export const CANDIDATE_DUSK_HAZE = {
  warm: [100, 92, 126],
  neutral: PRODUCTION_SKY_HORIZON.neutral,
} as const;

/** The blue-hour review caps the vignette here so secondary shadows stay open. */
const CANDIDATE_VIGNETTE_MAX = 0.2;

/** Candidate bloom strength: enough halo for windows and bulbs, no veil. */
export const CANDIDATE_BLOOM = 0.07;

/** Tolerance for comparing authored colour channels and distances. */
const EPSILON = 1e-6;

/**
 * The slice of `Stage` the candidate needs.
 *
 * `Stage` satisfies this directly. Tests and alternative hosts can provide the
 * same shape without constructing a PlayCanvas device. `onUpdate` runs after
 * the Stage environment pass, which is what makes the re-assertion durable.
 */
export interface CandidateHorizonFogTarget {
  readonly app: {
    readonly scene: {
      readonly fog: {
        type: string;
        /** sRGB `Color`; read for drift checks and updated in place. */
        readonly color: {
          readonly r: number;
          readonly g: number;
          readonly b: number;
          set(r: number, g: number, b: number): unknown;
        };
        start: number;
        end: number;
      };
    };
  };
  readonly frame: {
    readonly volumetricFog: { enabled: boolean };
    /** SSAO effect; forced to `SSAOTYPE_NONE` so secondary shadows stay open. */
    readonly ssao: { type: string };
    /** Vignette effect; its intensity is capped, never raised. */
    readonly vignette: { intensity: number };
    /** Bloom effect; pinned to the candidate halo strength when present. */
    readonly bloom?: { intensity: number };
    /** Present on `CameraFrame`; called only when the values changed. */
    update?(): void;
  };
  onUpdate(listener: () => void): void;
}

interface ActiveCandidate {
  light: SliceLight;
}

/** One listener per host; a later light choice retargets it. */
const active = new WeakMap<CandidateHorizonFogTarget, ActiveCandidate>();

/** Authored dusk haze in sRGB bytes, as the fog colour must be written. */
export function candidateHorizonRgb(light: SliceLight): readonly [number, number, number] {
  return CANDIDATE_DUSK_HAZE[light];
}

function apply(target: CandidateHorizonFogTarget, light: SliceLight): void {
  const fog = target.app.scene.fog;
  const [red, green, blue] = candidateHorizonRgb(light);
  const color = fog.color;
  let changed = false;

  if (fog.type !== FOG_LINEAR) {
    fog.type = FOG_LINEAR;
    changed = true;
  }
  if (
    Math.abs(color.r - red / 255) > EPSILON ||
    Math.abs(color.g - green / 255) > EPSILON ||
    Math.abs(color.b - blue / 255) > EPSILON
  ) {
    color.set(red / 255, green / 255, blue / 255);
    changed = true;
  }
  if (Math.abs(fog.start - HORIZON_FOG_RANGE.start) > EPSILON) {
    fog.start = HORIZON_FOG_RANGE.start;
    changed = true;
  }
  if (Math.abs(fog.end - HORIZON_FOG_RANGE.end) > EPSILON) {
    fog.end = HORIZON_FOG_RANGE.end;
    changed = true;
  }

  const volumetric = target.frame.volumetricFog;
  if (volumetric.enabled) {
    volumetric.enabled = false;
    changed = true;
  }

  // SSAO at radius 12 darkens whole blocks, so the candidate turns it off.
  const ssao = target.frame.ssao;
  if (ssao.type !== SSAOTYPE_NONE) {
    ssao.type = SSAOTYPE_NONE;
    changed = true;
  }

  // Cap only: a lower authored vignette is left alone, a higher one is pulled
  // back to the review maximum.
  const vignette = target.frame.vignette;
  if (vignette.intensity > CANDIDATE_VIGNETTE_MAX) {
    vignette.intensity = CANDIDATE_VIGNETTE_MAX;
    changed = true;
  }

  // Lit windows and bulbs need a visible halo to read as evening practicals.
  const bloom = target.frame.bloom;
  if (light === 'warm' && bloom !== undefined && Math.abs(bloom.intensity - CANDIDATE_BLOOM) > EPSILON) {
    bloom.intensity = CANDIDATE_BLOOM;
    changed = true;
  }

  // `CameraFrame` copies effect settings into their passes on `update()`.
  if (changed) target.frame.update?.();
}

/**
 * Enable the reversible horizon-fog candidate on the production preview.
 *
 * Call only when the opt-in atmosphere study is active. The first call applies
 * the values immediately and registers the re-assertion after the Stage
 * environment pass; a later call with a different light state updates that same
 * listener, so warm/neutral cannot fight over the fog. Returns nothing and
 * allocates no resources. Only hosts whose integrator calls it are affected;
 * the unflagged preview never registers the listener.
 */
export function applyCandidateHorizonFog(target: CandidateHorizonFogTarget, light: SliceLight): void {
  const existing = active.get(target);
  if (existing === undefined) {
    active.set(target, { light });
    target.onUpdate(() => {
      const current = active.get(target);
      if (current !== undefined) apply(target, current.light);
    });
  } else {
    existing.light = light;
  }
  apply(target, light);
}
