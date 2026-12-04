/**
 * Machine-readable production quality presets and their runtime application.
 *
 * The preset data is pure; `applyProductionPreset` writes only the useful knobs
 * through the public Stage surface so a preview flag cannot touch scene data.
 *
 * The three presets are the measured state of the production scene on the
 * acceptance device (Intel HD 520, 1366 × 768, WebGL2) and the design-aligned
 * proposal derived from the phase-2 profile in
 * `/home/rikuu/nocity-morning-review/production/perf/perf.json`. They describe
 * knobs that already exist; nothing here changes the runtime.
 *
 * Measured GPU deltas (profiler build, `sections.profile`, profile matrix,
 * street baseline GPU frame 21.58 ms): all lights off −5.25 ms, fog off
 * −4.40 ms, SSAO off −2.42 ms, quality-low bundle −9.73 ms. Release rAF deltas
 * over the same baseline: off-lights −2.90 ms, off-fog −3.06 ms, off-ssao
 * −3.06 ms with draw calls 1009 → 521. The frame is GPU-bound: CPU render is
 * 5.1–6.8 ms while the GPU frame is 21.6–23.3 ms.
 */

export interface ProductionPreset {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  /** Real_Light_Budget: pooled non-directional lights, sun excluded. */
  readonly realLights: number;
  readonly volumetricFog: {
    readonly enabled: boolean;
    /** Fog render target scale relative to the frame. */
    readonly scale: number;
    /** Raymarch steps. */
    readonly steps: number;
    /** Local light scattering in the fog (off means spot-only). */
    readonly localOmniLights: boolean;
  };
  readonly ssao: {
    readonly type: 'lighting' | 'none';
    readonly scale: number;
  };
  readonly taa: {
    readonly enabled: boolean;
    /** Render target scale; below 1 only makes sense with TAA upscaling. */
    readonly renderScale: number;
  };
  readonly bloom: { readonly enabled: boolean };
  readonly sunShadows: {
    readonly enabled: boolean;
    readonly resolution: number;
  };
  readonly batching: { readonly enabled: boolean };
  /** Measured GPU frame delta range (ms, negative is faster) and where it came from. */
  readonly expected: {
    readonly gpuMsDelta: readonly [number, number];
    readonly source: string;
  };
}

/**
 * What `Stage` applies today on the High tier — the measured baseline.
 *
 * - `realLights` 16: `stage.ts:235` applies `TIERS[quality].realLightBudget`,
 *   and `TIERS.HIGH.realLightBudget` is 16 (`tiers.ts:48`).
 * - fog on, scale 0.5, local omni lights on: `stage.ts:298-300`; raymarch steps
 *   are set explicitly to 12 by `stage.ts:172` (`fog.steps = 12`).
 * - SSAO `lighting` at scale 0.5: `stage.ts:293-296`.
 * - TAA on with render scale 0.75: `stage.ts:52` (`HIGH_RENDER_SCALE`) and
 *   `stage.ts:288-291`.
 * - bloom on: `stage.ts:301` and `stage.ts:352`.
 * - sun shadows on at 2048: `stage.ts:137-151`; static-camera reuse via
 *   `SHADOWUPDATE_NONE`.
 * - batching on: `stage.ts:125` (`DistrictBatching`).
 *
 * Note: `TIERS.HIGH` already declares fog 0.35 / 8 steps / spot-only
 * (`tiers.ts:53`), but `applyQuality` overrides it with the 0.5 / local-omni
 * values above, so the shipped preset is the stage's values, not the table's.
 */
export const shippedProductionPreset: ProductionPreset = {
  id: 'shipped',
  label: 'Shipped production (High tier)',
  summary: 'Current High tier: 16 lights, fog 0.5 with local lights, SSAO, TAA 0.75, bloom, shadows 2048.',
  realLights: 16,
  volumetricFog: { enabled: true, scale: 0.5, steps: 12, localOmniLights: true },
  ssao: { type: 'lighting', scale: 0.5 },
  taa: { enabled: true, renderScale: 0.75 },
  bloom: { enabled: true },
  sunShadows: { enabled: true, resolution: 2048 },
  batching: { enabled: true },
  expected: {
    gpuMsDelta: [0, 0],
    source:
      'Reference baseline: 3 × 300-sample release rAF runs (perf.json sections.baseline, 2026-12-04) and ' +
      'profiler GPU frame 21.69 (street) to 23.31 ms (overview) in sections.profile. Profiler absolute ms is ' +
      'attribution only, not comparable to release.',
  },
};

/**
 * The measured, design-aligned 45 fps proposal.
 *
 * It restores the declared design instead of inventing a look: `TIERS.HIGH`
 * already specifies fog 0.35 / 8 steps / spot-only (`tiers.ts:53`), and
 * `visual-style.md` calls for baked AO instead of SSAO, so SSAO goes to `none`.
 * The light budget drops 16 → 8, the largest measured GPU lever (all lights
 * off −5.25 ms).
 *
 * What is deliberately kept:
 * - TAA on at render scale 0.75: turning TAA off measured worse (+6.2 GPU ms,
 *   +6.58 ms release mean on the street anchor) because the render scale jumps
 *   to 1.0; the 0.75 upscale is a win, not a cost.
 * - Bloom on: a visual-contract item, measured under 1 ms (bloom off −0.72 ms
 *   release, −0.41 ms GPU).
 * - Sun shadows on at 2048: a visual-contract item; all shadows off measured
 *   −2.23 ms release (static camera reuses the map), not worth the look.
 */
export const target45Preset: ProductionPreset = {
  id: 'target45',
  label: 'Target 45 fps (measured, design-aligned)',
  summary: '8 lights, fog 0.35/8 spot-only, no SSAO, TAA 0.75, bloom on, shadows 2048.',
  realLights: 8,
  volumetricFog: { enabled: true, scale: 0.35, steps: 8, localOmniLights: false },
  ssao: { type: 'none', scale: 0.5 },
  taa: { enabled: true, renderScale: 0.75 },
  bloom: { enabled: true },
  sunShadows: { enabled: true, resolution: 2048 },
  batching: { enabled: true },
  expected: {
    gpuMsDelta: [-9.0, -5.0],
    source:
      'Measured GPU deltas vs the street baseline (perf.json sections.profile, profile matrix, 2026-12-04): ' +
      'off-lights −5.25 ms, off-fog −4.40 ms, off-ssao −2.42 ms. This preset halves the light budget and applies ' +
      'the fog reduction partially, so the expected range is the partial sum, −5.0 to −9.0 ms.',
  },
};

/**
 * `target45` plus one reserve knob: TAA render scale 0.75 → 0.6.
 *
 * Not a default. The research measured ≈1.8 ms for this change
 * (`docs/research/graphics-findings.md:48`), but it softens the pixel textures,
 * so it stays a lever for a scene that cannot otherwise hold 45 fps.
 */
export const leanReservePreset: ProductionPreset = {
  id: 'leanReserve',
  label: 'Lean reserve (target45 + TAA upscale 0.6)',
  summary: 'target45 with TAA 0.6: a reserve knob, not a default (softens pixel textures).',
  realLights: target45Preset.realLights,
  volumetricFog: { ...target45Preset.volumetricFog },
  ssao: { ...target45Preset.ssao },
  taa: { enabled: true, renderScale: 0.6 },
  bloom: { ...target45Preset.bloom },
  sunShadows: { ...target45Preset.sunShadows },
  batching: { ...target45Preset.batching },
  expected: {
    gpuMsDelta: [-10.8, -6.8],
    source:
      'target45 range plus the research measurement for render scale 0.75 → 0.6 (~1.8 ms, ' +
      'docs/research/graphics-findings.md:48). The 0.6 knob itself was not re-measured in perf.json.',
  },
};

/** Preview presets a route may select by id. Only `target45` is wired today. */
export const productionPresets = Object.freeze({ target45: target45Preset });

export type ProductionPresetId = keyof typeof productionPresets;

/**
 * The reversible preview flag: `?city2&source=production&preset=target45`.
 *
 * Returns `null` for every other source, an unknown id, or no id, so the C2
 * slice, the `place` before-state, the primary page, and unflagged production
 * keep their existing rendering settings.
 */
export function previewPresetFor(source: string, value: string | null): ProductionPreset | null {
  if (source !== 'production' || value === null) return null;
  return Object.hasOwn(productionPresets, value) ? productionPresets[value as ProductionPresetId] : null;
}

/** The knobs a preview preset owns at runtime. */
export interface AppliedPresetSettings {
  readonly id: string;
  /** Pooled non-directional light budget. Scene-owned direct lights stay as authored. */
  readonly realLights: number;
  readonly volumetricFog: {
    readonly enabled: boolean;
    readonly scale: number;
    readonly steps: number;
    readonly localOmniLights: boolean;
    /** `spot-only` keeps spot scattering and drops omni scattering. */
    readonly localSpotLights: boolean;
  };
  readonly ssao: { readonly type: 'lighting' | 'none'; readonly scale: number };
}

/** Runtime render state, read from the public Stage surface for verification. */
export interface ProductionRenderSettings {
  readonly realLights: number;
  readonly volumetricFog: AppliedPresetSettings['volumetricFog'];
  readonly ssao: { readonly type: string; readonly scale: number };
  readonly taa: { readonly enabled: boolean; readonly renderScale: number; readonly sharpness: number };
  readonly bloom: { readonly enabled: boolean; readonly intensity: number };
  readonly sunShadows: { readonly enabled: boolean };
}

/**
 * The minimal public `Stage` surface the preset uses. No inspector or private
 * field is touched, and no scene data, camera pose, or authored light changes.
 */
export interface ProductionRenderTarget {
  readonly lamps: {
    readonly budget: number;
    setBudget(budget: number): void;
  };
  readonly frame: {
    readonly volumetricFog: {
      enabled: boolean;
      scale: number;
      steps: number;
      localOmniLights: boolean;
      localSpotLights: boolean;
    };
    readonly ssao: { type: string; scale: number };
    readonly taa: { enabled: boolean };
    readonly rendering: { renderTargetScale: number; sharpness: number };
    readonly bloom: { intensity: number };
    update(): void;
  };
  readonly sun: { readonly light: { castShadows: boolean } | null | undefined };
}

/** The runtime knobs `applyProductionPreset` owns, derived from the preset. */
export function appliedPresetSettings(preset: ProductionPreset): AppliedPresetSettings {
  return {
    id: preset.id,
    realLights: preset.realLights,
    volumetricFog: {
      enabled: preset.volumetricFog.enabled,
      scale: preset.volumetricFog.scale,
      steps: preset.volumetricFog.steps,
      localOmniLights: preset.volumetricFog.localOmniLights,
      // The preset stores omni scattering; `false` is its documented spot-only state.
      localSpotLights: true,
    },
    ssao: { type: preset.ssao.type, scale: preset.ssao.scale },
  };
}

/**
 * Applies the useful knobs of a measured preset through the public `Stage`.
 *
 * TAA/upscale, bloom, sun shadows, and batching are deliberately not written:
 * `target45` keeps them at the shipped semantics, and Stage re-derives them
 * from the environment or quality tier every frame. Writing them here would
 * either duplicate Stage ownership or drift the unflagged look.
 */
export function applyProductionPreset(target: ProductionRenderTarget, preset: ProductionPreset): AppliedPresetSettings {
  const applied = appliedPresetSettings(preset);
  target.lamps.setBudget(applied.realLights);
  const fog = target.frame.volumetricFog;
  fog.enabled = applied.volumetricFog.enabled;
  fog.scale = applied.volumetricFog.scale;
  fog.steps = applied.volumetricFog.steps;
  fog.localOmniLights = applied.volumetricFog.localOmniLights;
  fog.localSpotLights = applied.volumetricFog.localSpotLights;
  target.frame.ssao.type = applied.ssao.type;
  target.frame.ssao.scale = applied.ssao.scale;
  target.frame.update();
  return applied;
}

/** Reads the live render settings, for the route API and smoke evidence. */
export function readProductionRenderSettings(target: ProductionRenderTarget): ProductionRenderSettings {
  const fog = target.frame.volumetricFog;
  const rendering = target.frame.rendering;
  return {
    realLights: target.lamps.budget,
    volumetricFog: {
      enabled: fog.enabled,
      scale: fog.scale,
      steps: fog.steps,
      localOmniLights: fog.localOmniLights,
      localSpotLights: fog.localSpotLights,
    },
    ssao: { type: target.frame.ssao.type, scale: target.frame.ssao.scale },
    taa: {
      enabled: target.frame.taa.enabled,
      renderScale: rendering.renderTargetScale,
      sharpness: rendering.sharpness,
    },
    bloom: { enabled: target.frame.bloom.intensity > 0, intensity: target.frame.bloom.intensity },
    sunShadows: { enabled: target.sun.light?.castShadows ?? false },
  };
}

/** One line for reports and logs, e.g. `target45: 8 lights, fog 0.35/8 spot-only, ...`. */
export function summarizePreset(preset: ProductionPreset): string {
  const fog = preset.volumetricFog;
  const fogText = fog.enabled
    ? `fog ${fog.scale}/${fog.steps} ${fog.localOmniLights ? 'local lights' : 'spot-only'}`
    : 'fog off';
  const ssaoText = preset.ssao.type === 'none' ? 'no SSAO' : `SSAO ${preset.ssao.scale}`;
  const taaText = preset.taa.enabled ? `TAA ${preset.taa.renderScale}` : 'no TAA';
  const bloomText = preset.bloom.enabled ? 'bloom' : 'no bloom';
  const shadowsText = preset.sunShadows.enabled ? `shadows ${preset.sunShadows.resolution}` : 'no shadows';
  return `${preset.id}: ${preset.realLights} lights, ${fogText}, ${ssaoText}, ${taaText}, ${bloomText}, ${shadowsText}`;
}

/** Stable knob order of `diffPreset`; only knobs that exist on `ProductionPreset`. */
const KNOBS: ReadonlyArray<{
  knob: string;
  value: (preset: ProductionPreset) => string | number | boolean;
}> = [
  { knob: 'realLights', value: (preset) => preset.realLights },
  { knob: 'volumetricFog.enabled', value: (preset) => preset.volumetricFog.enabled },
  { knob: 'volumetricFog.scale', value: (preset) => preset.volumetricFog.scale },
  { knob: 'volumetricFog.steps', value: (preset) => preset.volumetricFog.steps },
  { knob: 'volumetricFog.localOmniLights', value: (preset) => preset.volumetricFog.localOmniLights },
  { knob: 'ssao.type', value: (preset) => preset.ssao.type },
  { knob: 'ssao.scale', value: (preset) => preset.ssao.scale },
  { knob: 'taa.enabled', value: (preset) => preset.taa.enabled },
  { knob: 'taa.renderScale', value: (preset) => preset.taa.renderScale },
  { knob: 'bloom.enabled', value: (preset) => preset.bloom.enabled },
  { knob: 'sunShadows.enabled', value: (preset) => preset.sunShadows.enabled },
  { knob: 'sunShadows.resolution', value: (preset) => preset.sunShadows.resolution },
  { knob: 'batching.enabled', value: (preset) => preset.batching.enabled },
];

/** Changed knobs from `from` to `to`, in the stable order above. */
export function diffPreset(
  from: ProductionPreset,
  to: ProductionPreset,
): Array<{ knob: string; from: string | number | boolean; to: string | number | boolean }> {
  const changes = [];
  for (const { knob, value } of KNOBS) {
    const before = value(from);
    const after = value(to);
    if (before !== after) changes.push({ knob, from: before, to: after });
  }
  return changes;
}
