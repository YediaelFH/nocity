/**
 * Production lighting.
 *
 * The base tuning mirrors the validated C2 micro-slice tuning in
 * `../../slice/c2/lighting.ts` and MUST stay in sync with it: the material
 * emissive balance, exposure, grading offsets and the warm/cool point-light
 * ratio are the look that was approved in C2. Only the light positions are
 * re-derived from the district plan, because the C2 module is coupled to the
 * micro-slice coordinates and cannot be called for a district.
 *
 * The material family is tuned in place before any building clones it, so the
 * plasters and cloths cloned by `materials.ts` inherit the same balance.
 *
 * ## Production-only dusk balance
 *
 * `place-visual` 5.7 adds one deliberate divergence from the C2 base: when the
 * resolved scene source is `production` (including `source=auto`, which resolves
 * to production) and the state is `warm`, the adapter also cools the live
 * ambient fill, keeps the amber emissive family and street-lamp pools, and
 * re-asserts a mild grading tint. The comparison sources (`place`, `c2`) keep
 * the original C2 treatment, and the neutral state is untouched, so the review
 * seam still compares like with like.
 *
 * The override is per scene, not a change to Stage or the environment presets:
 * `Stage` rewrites `scene.ambientLight`, grading and tint from the environment
 * whenever it changes, so the dusk values are re-asserted on every update, in
 * the same way the grading offset already was. Light placement and the 5-7
 * light budget stay derived from the plan; only colour, intensity and reach of
 * the existing roles change.
 *
 * `place-visual` 5.40 adds an opt-in blue-hour refinement of that production
 * warm balance: a weaker, cooler sun, a modest cool ambient lift kept above the
 * shadow floor, a slightly higher exposure, and stronger amber practicals with
 * little extra reach. It is a strict refinement of the dusk balance, so the
 * omitted flag, the neutral state and the comparison sources cannot reach it.
 * The sun is re-asserted through the same frame-tuning listener because `Stage`
 * rewrites the directional colour and intensity with the environment.
 *
 * `place-visual` 5.45 calibrates that refinement once from the matched pilot:
 * the cool ambient is lifted a little closer to the dusk-balance luminance and
 * pulled slightly off pure blue, and the exposure sits near the top of its
 * authored range. The goal is readable shadow value on the street and opposing
 * frontage without turning the fill into a uniform blue grade; the practical
 * roles, count, placement and intensity hierarchy are unchanged. Neutral and
 * the comparison sources never enter this branch.
 *
 * `place-visual` 5.49 recalibrates the same branch from the Opus review: a
 * stronger, slightly cooler ambient lift, a small exposure rise, a neutral
 * grade, and a softer practical hierarchy that lights the café's neighbours
 * instead of spotlighting the café alone.
 */
import { Color, Entity, Vec3 } from 'playcanvas';
import type { SliceMaterials } from '../../slice/cAssets';
import type { SliceLight } from '../../slice/c2/contract';
import type { Stage } from '../../stage';
import type { BuildingSpec, PlacePlan } from '../contract';

type Rgb = readonly [number, number, number];

/** The resolved scene source; `auto` reaches the adapter as `production`. */
export type ProductionLightSource = 'production' | 'place' | 'c2';

export interface GradingOffset {
  readonly contrast: number;
  readonly saturation: number;
}

/** Same offsets as `slice/c2/lighting.ts`. */
const WARM_GRADING: GradingOffset = { contrast: 0.06, saturation: -0.01 };
const NEUTRAL_GRADING: GradingOffset = { contrast: 0.05, saturation: -0.02 };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Where the dusk ambient fill is pulled: a cool blue-violet with no red bias. */
const DUSK_AMBIENT_TARGET: Rgb = [0.3, 0.4, 0.58];
/** Share of the dusk ambient target mixed into the environment ambient. */
const DUSK_AMBIENT_MIX = 0.5;

/** Roles of the one local rig; every role is owned by the plan or the scene bounds. */
export type ProductionLightRole = 'hero' | 'awning' | 'lamp' | 'street' | 'sky' | 'rim';

export interface LocalLightSpec {
  readonly role: ProductionLightRole;
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly color: Rgb;
  readonly intensity: number;
  readonly range: number;
}

/** Per-role warm-light override used by the production dusk balance. */
export interface LocalLightOverride {
  readonly color: Rgb;
  readonly intensity: number;
  readonly range: number;
}

/** The production warm-state overrides; `null` means keep the C2 treatment. */
export interface DuskBalance {
  /** Absolute live ambient fill for the scene, replacing the environment value. */
  readonly ambient: Rgb;
  /** Paving albedo; a cooler sett keeps the floor from reading as an orange wash. */
  readonly paving: Rgb;
  readonly exposure: number;
  readonly grading: GradingOffset & { readonly tint: Rgb };
  readonly materials: {
    readonly interior: number;
    readonly windowGlow: number;
    readonly sign: number;
    readonly bulb: number;
    readonly glassOpacity: number;
    readonly glassEmissive: number;
  };
  readonly lights: Readonly<Partial<Record<ProductionLightRole, LocalLightOverride>>>;
  /** Optional key-light re-assertion; used by the blue-hour refinement only. */
  readonly sun?: {
    readonly color: Rgb;
    readonly intensity: number;
  };
  /**
   * Whether lit windows take scene fog. Omitted keeps fog on; the blue-hour
   * refinement turns it off so distant windows stay readable as warm specks.
   */
  readonly windowFog?: boolean;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * The production warm-state dusk balance, or `null` when the C2 treatment must
 * stay exactly as-is.
 *
 * Only `production` + `warm` diverges. `place` and `c2` are comparison sources,
 * and neutral is the matched midday state, so both keep the base tuning.
 */
export function productionDuskBalance(
  light: SliceLight,
  source: ProductionLightSource,
  ambient: Rgb,
): DuskBalance | null {
  if (light !== 'warm' || source !== 'production') return null;
  return {
    ambient: mixRgb(ambient, DUSK_AMBIENT_TARGET, DUSK_AMBIENT_MIX),
    paving: [0.56, 0.58, 0.59],
    exposure: 0.88,
    grading: { contrast: 0.08, saturation: 0.02, tint: [0.97, 0.99, 1.03] },
    materials: {
      interior: 1.05,
      windowGlow: 0.82,
      sign: 0.9,
      bulb: 3.8,
      glassOpacity: 0.18,
      glassEmissive: 0.09,
    },
    lights: {
      hero: { color: [1, 0.74, 0.46], intensity: 2.9, range: 10 },
      awning: { color: [1, 0.7, 0.42], intensity: 1.15, range: 7 },
      lamp: { color: [1, 0.65, 0.36], intensity: 3.7, range: 7.5 },
      street: { color: [1, 0.68, 0.4], intensity: 2.2, range: 10 },
      sky: { color: [0.44, 0.62, 0.92], intensity: 1.55, range: 42 },
      rim: { color: [0.38, 0.54, 0.9], intensity: 1.0, range: 30 },
    },
  };
}

/**
 * Where blue hour pulls the ambient: cooler than dusk, but at least as
 * luminous as the dusk balance so unlit street and frontage keep a readable
 * value instead of crushing to black. Lifted and slightly de-blued in 5.45;
 * 5.49 lifts both the value and the blue bias toward the approved target.
 */
const BLUE_HOUR_AMBIENT_TARGET: Rgb = [0.42, 0.45, 0.6];
/** Share of the blue-hour ambient target mixed into the environment ambient. */
const BLUE_HOUR_AMBIENT_MIX = 0.7;

/**
 * The blue-hour refinement of a dusk balance.
 *
 * The sun drops to a cool key that still casts the grounding shadows (Stage
 * disables shadows below 0.4), the ambient fill meets or slightly exceeds the
 * dusk-balance luminance, exposure sits just above unity, and the amber
 * practicals keep local authority without a wide reach. The values are
 * deliberately bounded: no uniform blue tint and no floodlighting of the
 * streets. 5.49 softens the practical hierarchy so the café's neighbours are
 * lit too.
 */
function refineBlueHour(ambient: Rgb): DuskBalance {
  return {
    ambient: mixRgb(ambient, BLUE_HOUR_AMBIENT_TARGET, BLUE_HOUR_AMBIENT_MIX),
    paving: [0.53, 0.56, 0.6],
    // Just above unity: a small shadow-floor lift that keeps the amber
    // practicals dominant instead of brightening the whole frame.
    // 5.56: the 5.49 balance read flat (plaster brighter than the windows).
    // A lower cool fill, a weaker sky point light and much hotter practicals
    // restore the value hierarchy: windows > lamp pools > walls > roads.
    exposure: 1.0,
    grading: { contrast: 0.09, saturation: 0.06, tint: [0.99, 0.99, 1.02] },
    materials: {
      interior: 1.8,
      windowGlow: 2.2,
      // Lower than the other practicals: bloom smeared the café lettering.
      sign: 0.6,
      bulb: 5.0,
      glassOpacity: 0.16,
      glassEmissive: 0.11,
    },
    lights: {
      hero: { color: [1, 0.72, 0.44], intensity: 2.4, range: 11 },
      awning: { color: [1, 0.68, 0.4], intensity: 1.0, range: 7 },
      lamp: { color: [1, 0.63, 0.34], intensity: 3.6, range: 9 },
      street: { color: [1, 0.66, 0.38], intensity: 2.45, range: 10 },
      // Faint cool fills: stronger values tinted whole facades blue.
      sky: { color: [0.46, 0.58, 0.88], intensity: 0.35, range: 45 },
      rim: { color: [0.42, 0.54, 0.86], intensity: 0.3, range: 40 },
    },
    sun: { color: [0.7, 0.76, 0.98], intensity: 0.7 },
    windowFog: false,
  };
}

/**
 * Resolve the production balance for one scene: the plain dusk balance when the
 * blue-hour flag is absent, and the blue-hour refinement only when the dusk
 * balance exists. Neutral and the comparison sources therefore see exactly the
 * same values with or without the flag.
 */
export function productionLightingBalance(
  light: SliceLight,
  source: ProductionLightSource,
  ambient: Rgb,
  blueHour: boolean,
): DuskBalance | null {
  const dusk = productionDuskBalance(light, source, ambient);
  if (!blueHour || dusk === null) return dusk;
  return refineBlueHour(ambient);
}

/**
 * The point 1.2 m in front of a building's façade, at `height`.
 * The front edge follows the facing (0 north, 1 east, 2 south, 3 west).
 */
function frontPoint(spec: BuildingSpec, height: number, out: number): [number, number, number] {
  switch (spec.facing) {
    case 0:
      return [spec.x, height, spec.z - spec.depth / 2 - out];
    case 1:
      return [spec.x + spec.width / 2 + out, height, spec.z];
    case 3:
      return [spec.x - spec.width / 2 - out, height, spec.z];
    case 2:
    default:
      return [spec.x, height, spec.z + spec.depth / 2 + out];
  }
}

function tuned(spec: LocalLightSpec, dusk: DuskBalance | null): LocalLightSpec {
  const override = dusk?.lights[spec.role];
  if (override === undefined) return spec;
  return { ...spec, color: override.color, intensity: override.intensity, range: override.range };
}

/**
 * The local rig for one plan, before entities exist.
 *
 * Five to seven lights total: hero/near fill, up to two lamp pools, one sky
 * fill, one cool rim and one warm awning uplight. When a plan has no lamp-post
 * props a single street fill replaces the pools so the count stays in range.
 * The dusk balance changes colour/intensity/reach only; roles, count and
 * positions stay exactly the plan's.
 */
export function productionLocalLights(light: SliceLight, plan: PlacePlan, dusk: DuskBalance | null): LocalLightSpec[] {
  const warm = light === 'warm';
  const specs: LocalLightSpec[] = [];
  const push = (spec: LocalLightSpec): void => {
    specs.push(tuned(spec, dusk));
  };

  const hero = plan.buildings.find((spec) => spec.style === 'cafe') ?? plan.buildings[0];
  if (hero) {
    push({
      role: 'hero',
      name: 'city2-hero-fill',
      position: frontPoint(hero, 2.4, 1.2),
      color: [1, 0.76, 0.5],
      intensity: warm ? 2.4 : 0.85,
      range: 12,
    });
    push({
      role: 'awning',
      name: 'city2-awning-uplight',
      position: frontPoint(hero, 2.5, 1.4),
      color: [1, 0.72, 0.46],
      intensity: warm ? 1.0 : 0.35,
      range: 8,
    });
  }

  const lamps = plan.props.filter((prop) => prop.kind === 'lamp-post').slice(0, 2);
  lamps.forEach((lamp, index) => {
    push({
      role: 'lamp',
      name: `city2-lamp-${index}`,
      position: [lamp.x, 3.1, lamp.z],
      color: [1, 0.66, 0.38],
      intensity: warm ? 3.5 : 0.8,
      range: 8.5,
    });
  });
  if (lamps.length === 0) {
    push({
      role: 'street',
      name: 'city2-street-fill',
      position: [0, 3.2, 6],
      color: [1, 0.7, 0.44],
      intensity: warm ? 2.0 : 0.7,
      range: 12,
    });
  }

  const { x0, z0, x1, z1 } = plan.bounds;
  push({
    role: 'sky',
    name: 'city2-sky-fill',
    position: [x1, 8, z1],
    color: [0.52, 0.66, 0.9],
    intensity: warm ? 1.2 : 1.4,
    range: 45,
  });
  push({
    role: 'rim',
    name: 'city2-cool-rim',
    position: [x0, 5, z0],
    color: [0.46, 0.58, 0.82],
    intensity: warm ? 0.7 : 0.65,
    range: 32,
  });
  return specs;
}

/** The minimal stage surface the frame tuning owns; `Stage` satisfies it. */
export interface FrameTuningTarget {
  readonly frame: {
    readonly grading: { contrast: number; saturation: number; tint: Color };
    update(): void;
  };
  readonly env: { readonly current: { readonly contrast: number; readonly saturation: number } };
  readonly app: { readonly scene: { readonly ambientLight: Color } };
  /** The directional key light; optional so a frame-only target still satisfies it. */
  readonly sun?: { readonly light?: { color: Color; intensity: number } };
  onUpdate(listener: (dt: number) => void): void;
}

/**
 * Re-asserts the grading offset (and, for the production dusk balance, the
 * ambient fill, grading tint and optional blue-hour sun) on top of the stage
 * environment. `Stage` rewrites those values whenever the environment changes,
 * so they are re-applied on every update and the frame is updated only on drift.
 */
export function applyFrameTuning(target: FrameTuningTarget, offset: GradingOffset, dusk: DuskBalance | null): void {
  const frame = target.frame;
  const grading = frame.grading;
  const ambientTarget = dusk === null ? null : new Color(dusk.ambient[0], dusk.ambient[1], dusk.ambient[2]);
  const tintTarget = dusk === null ? null : new Color(dusk.grading.tint[0], dusk.grading.tint[1], dusk.grading.tint[2]);
  const sunTarget = dusk?.sun === undefined ? null : new Color(...dusk.sun.color);
  const sunIntensity = dusk?.sun?.intensity ?? null;
  const apply = (): void => {
    const env = target.env.current;
    const contrast = clamp(env.contrast + offset.contrast, 0.5, 1.5);
    const saturation = clamp(env.saturation + offset.saturation, 0, 2);
    let changed = false;
    if (Math.abs(grading.contrast - contrast) > 1e-4) {
      grading.contrast = contrast;
      changed = true;
    }
    if (Math.abs(grading.saturation - saturation) > 1e-4) {
      grading.saturation = saturation;
      changed = true;
    }
    if (
      tintTarget !== null &&
      (Math.abs(grading.tint.r - tintTarget.r) > 1e-4 ||
        Math.abs(grading.tint.g - tintTarget.g) > 1e-4 ||
        Math.abs(grading.tint.b - tintTarget.b) > 1e-4)
    ) {
      grading.tint = tintTarget;
      changed = true;
    }
    if (changed) frame.update();
    if (ambientTarget !== null) {
      const ambient = target.app.scene.ambientLight;
      if (
        Math.abs(ambient.r - ambientTarget.r) > 1e-4 ||
        Math.abs(ambient.g - ambientTarget.g) > 1e-4 ||
        Math.abs(ambient.b - ambientTarget.b) > 1e-4
      ) {
        ambient.copy(ambientTarget);
      }
    }
    const sun = target.sun?.light;
    if (sunTarget !== null && sunIntensity !== null && sun) {
      if (
        Math.abs(sun.color.r - sunTarget.r) > 1e-4 ||
        Math.abs(sun.color.g - sunTarget.g) > 1e-4 ||
        Math.abs(sun.color.b - sunTarget.b) > 1e-4
      ) {
        sun.color = sunTarget;
      }
      if (Math.abs(sun.intensity - sunIntensity) > 1e-4) sun.intensity = sunIntensity;
    }
  };
  apply();
  target.onUpdate(apply);
}

/**
 * Tune the shared material family and add the district point lights.
 *
 * The base values are the C2 micro-slice balance; the production balance
 * (warm production only) overrides the per-scene material instances after the
 * base pass so the comparison sources and the neutral state keep the original
 * treatment. `blueHour` is an opt-in refinement of that warm production
 * balance: it changes nothing when the balance is absent.
 */
export function applyProductionLighting(
  stage: Stage,
  root: Entity,
  materials: SliceMaterials,
  light: SliceLight,
  plan: PlacePlan,
  source: ProductionLightSource,
  blueHour = false,
): void {
  const warm = light === 'warm';
  const balance = productionLightingBalance(light, source, stage.env.current.ambientColor, blueHour);

  materials.interior.emissiveIntensity = balance?.materials.interior ?? (warm ? 0.95 : 0.72);
  materials.interior.update();
  materials.windowGlow.emissiveIntensity = balance?.materials.windowGlow ?? (warm ? 0.7 : 0.42);
  materials.windowGlow.useFog = balance?.windowFog ?? true;
  materials.windowGlow.update();
  materials.sign.emissive = new Color(1, 0.85, 0.62);
  materials.sign.emissiveIntensity = balance?.materials.sign ?? (warm ? 0.8 : 0.5);
  materials.sign.gloss = 0.28;
  materials.sign.update();
  materials.bulb.emissiveIntensity = balance?.materials.bulb ?? (warm ? 3.4 : 1.2);
  materials.bulb.update();

  materials.glass.opacity = balance?.materials.glassOpacity ?? (warm ? 0.2 : 0.22);
  materials.glass.emissiveIntensity = balance?.materials.glassEmissive ?? (warm ? 0.07 : 0.05);
  materials.glass.update();

  // The exposure stays close to the C2 warm value; the dusk separation comes
  // from the cooler ambient and the local pools, not from darkening the frame.
  stage.app.scene.exposure = balance?.exposure ?? (warm ? 0.86 : 0.92);

  const paving = balance?.paving ?? [0.6, 0.58, 0.55];
  materials.paving.diffuse = new Color(paving[0], paving[1], paving[2]);
  materials.paving.update();

  applyFrameTuning(stage, balance?.grading ?? (warm ? WARM_GRADING : NEUTRAL_GRADING), balance);

  for (const spec of productionLocalLights(light, plan, balance)) {
    pointLight(root, spec);
  }
}

function pointLight(root: Entity, spec: LocalLightSpec): void {
  const entity = new Entity(spec.name);
  entity.addComponent('light', {
    type: 'point',
    color: new Color(spec.color[0], spec.color[1], spec.color[2]),
    intensity: spec.intensity,
    range: spec.range,
    castShadows: false,
  });
  entity.setPosition(new Vec3(spec.position[0], spec.position[1], spec.position[2]));
  root.addChild(entity);
}
