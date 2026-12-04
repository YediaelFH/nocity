/**
 * The production frame-time matrix: measurement targets and A/B switch combos.
 *
 * Plain data plus URL builders, shared by `scripts/bench/production-perf.mjs`
 * (runtime-imported through Node's type stripping) and its tests. No I/O: the
 * builders only construct URLs from a server base.
 *
 * Two targets are production city routes (`?place` on the production scene,
 * one city-wide anchor and one gameplay-like street anchor) and two are the C2
 * review slice in its two light states. The A/B combos are the development
 * switches from `src/render/devSwitches.ts` plus the production quality tier.
 *
 * `CITY2_TARGETS` is the opt-in Requirement 5.8 set: the `?city2` production
 * preview at street and overview in both lights, compared with and without the
 * URL-selected `preset=target45` preview. It is not part of the default run set.
 */
import type { DevSwitchName } from '../../devSwitches';

export type PerfSuite = 'production' | 'c2' | 'city2';

/** How the harness decides a page is ready to sample. */
export type ReadinessMode = 'place' | 'slice' | 'city2';

/**
 * One A/B switch combo. `off` is the `?off=` set; `quality` overrides the
 * production tier. The C2 slice has no quality parameter, so quality overrides
 * only apply to production targets. `preset` is the URL-selected preview preset
 * of the `?city2` route; it is applied by the page, never by the inspector.
 */
export interface AbVariant {
  id: string;
  label: string;
  off: readonly DevSwitchName[];
  quality: 'low' | null;
  /** `?preset=` value for `?city2&source=production`; absent means the shipped rendering. */
  preset?: 'target45';
}

/** One measured page: its route, readiness contract and camera pose. */
export interface PerfTarget {
  id: string;
  suite: PerfSuite;
  label: string;
  readiness: ReadinessMode;
  /**
   * `window.nocityPlace.show(anchor)` value for production targets; `null` for
   * C2, whose fixed review camera is the gameplay view.
   */
  anchor: string | null;
  /** C2 light state; `null` for production targets. */
  light: 'warm' | 'neutral' | null;
  /** Builds the page URL from the server base, e.g. `http://127.0.0.1:5173/nocity/`. */
  url(base: string, variant?: AbVariant): string;
}

/**
 * Production city route shared by both anchors: dusk, clear, high, fixture notes.
 * The anchor is applied at runtime through `window.nocityPlace.show(anchor)`,
 * not through the URL, so it is not a parameter here.
 */
function productionUrl(base: string, variant?: AbVariant): string {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('place', '');
  params.set('device', 'webgl2');
  params.set('time', 'dusk');
  params.set('weather', 'clear');
  params.set('quality', variant?.quality ?? 'high');
  params.set('fixture', 'notes');
  if (variant !== undefined && variant.off.length > 0) params.set('off', variant.off.join(','));
  // `?place` reads better than `?place=`; URLSearchParams always writes the `=`.
  url.search = params.toString().replace(/(^|&)place=(?=&|$)/, '$1place');
  return url.toString();
}

/** C2 slice route, gameplay camera, WebGL2. */
function c2Url(base: string, light: 'warm' | 'neutral', variant?: AbVariant): string {
  const url = new URL('slice.html', base);
  const params = new URLSearchParams({ approach: 'C2', light, device: 'webgl2', view: 'gameplay' });
  if (variant !== undefined && variant.off.length > 0) params.set('off', variant.off.join(','));
  url.search = params.toString();
  return url.toString();
}

/**
 * `?city2` production preview route, WebGL2. The camera anchor is applied at
 * runtime through `window.nocityCity2.show(anchor)`, so it is not a parameter
 * here. `preset=target45` is the only URL-selectable preview preset; omitting the
 * variant keeps the shipped rendering.
 */
function city2Url(base: string, light: 'warm' | 'neutral', variant?: AbVariant): string {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('city2', '');
  params.set('source', 'production');
  params.set('light', light);
  params.set('device', 'webgl2');
  if (variant?.preset !== undefined) params.set('preset', variant.preset);
  // `?city2` reads better than `?city2=`; URLSearchParams always writes the `=`.
  url.search = params.toString().replace(/(^|&)city2=(?=&|$)/, '$1city2');
  return url.toString();
}

/**
 * The opt-in `--city2` comparison: the shipped production preview versus the
 * URL-selected `target45` preset, at the same named anchors, in both lights.
 * The harness pairs each baseline run with a preset run of the same target.
 */
export const CITY2_PRESET_VARIANT: AbVariant = {
  id: 'preset-target45',
  label: 'target45 preset (URL)',
  off: [],
  quality: null,
  preset: 'target45',
};

export const CITY2_TARGETS: readonly PerfTarget[] = [
  {
    id: 'city2-street-warm',
    suite: 'city2',
    label: 'City2 production · street warm',
    readiness: 'city2',
    anchor: 'street',
    light: 'warm',
    url: (base, variant) => city2Url(base, 'warm', variant),
  },
  {
    id: 'city2-street-neutral',
    suite: 'city2',
    label: 'City2 production · street neutral',
    readiness: 'city2',
    anchor: 'street',
    light: 'neutral',
    url: (base, variant) => city2Url(base, 'neutral', variant),
  },
  {
    id: 'city2-overview-warm',
    suite: 'city2',
    label: 'City2 production · overview warm',
    readiness: 'city2',
    anchor: 'overview',
    light: 'warm',
    url: (base, variant) => city2Url(base, 'warm', variant),
  },
  {
    id: 'city2-overview-neutral',
    suite: 'city2',
    label: 'City2 production · overview neutral',
    readiness: 'city2',
    anchor: 'overview',
    light: 'neutral',
    url: (base, variant) => city2Url(base, 'neutral', variant),
  },
];

export const CITY2_TARGET_IDS = CITY2_TARGETS.map((target) => target.id);

/**
 * The default run set, in order: city-wide overview, gameplay-like street,
 * then the C2 slice in warm and neutral. Every other entry is derived.
 */
export const PRODUCTION_TARGETS: readonly PerfTarget[] = [
  {
    id: 'production-overview',
    suite: 'production',
    label: 'Production city · overview anchor',
    readiness: 'place',
    anchor: 'overview',
    light: null,
    url: (base, variant) => productionUrl(base, variant),
  },
  {
    id: 'production-street',
    suite: 'production',
    label: 'Production city · street anchor',
    readiness: 'place',
    anchor: 'street',
    light: null,
    url: (base, variant) => productionUrl(base, variant),
  },
  {
    id: 'c2-warm',
    suite: 'c2',
    label: 'C2 slice · warm',
    readiness: 'slice',
    anchor: null,
    light: 'warm',
    url: (base, variant) => c2Url(base, 'warm', variant),
  },
  {
    id: 'c2-neutral',
    suite: 'c2',
    label: 'C2 slice · neutral',
    readiness: 'slice',
    anchor: null,
    light: 'neutral',
    url: (base, variant) => c2Url(base, 'neutral', variant),
  },
];

/**
 * The A/B combos of `--matrix`: one switch off at a time, plus the production
 * low quality tier. Production runs them on the street anchor and C2 on warm;
 * the harness applies quality overrides to production targets only.
 */
export const AB_VARIANTS: readonly AbVariant[] = [
  { id: 'off-lights', label: 'lights off', off: ['lights'], quality: null },
  { id: 'off-decals', label: 'decals off', off: ['decals'], quality: null },
  { id: 'off-shadows', label: 'shadows off', off: ['shadows'], quality: null },
  { id: 'off-fog', label: 'fog off', off: ['fog'], quality: null },
  { id: 'off-fogLights', label: 'fog lights off', off: ['fogLights'], quality: null },
  { id: 'off-bloom', label: 'bloom off', off: ['bloom'], quality: null },
  { id: 'off-taa', label: 'taa off', off: ['taa'], quality: null },
  { id: 'off-ssao', label: 'ssao off', off: ['ssao'], quality: null },
  { id: 'off-batching', label: 'batching off', off: ['batching'], quality: null },
  { id: 'quality-low', label: 'quality low', off: [], quality: 'low' },
];

/** Targets the matrix runs apply to: production street and C2 warm. */
export const MATRIX_TARGET_IDS = ['production-street', 'c2-warm'] as const;

/**
 * Variants that change a production-only parameter are filtered out per target,
 * so a C2 run never carries a switch the C2 route would ignore.
 */
export function variantsForTarget(target: PerfTarget): readonly AbVariant[] {
  return target.suite === 'production' ? AB_VARIANTS : AB_VARIANTS.filter((variant) => variant.quality === null);
}
