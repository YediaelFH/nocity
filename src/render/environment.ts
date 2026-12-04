/**
 * Time-of-day and weather presets, and the blend between them.
 *
 * Pure data and math: no PlayCanvas, no DOM. Weather presets layer on top of
 * time-of-day presets (`visual-style.md`), so there are no hand-made combinations.
 * Time of day and weather are ambient only; they never reflect user activity.
 */

export type TimeOfDay = 'morning' | 'midday' | 'dusk' | 'night';
export type Weather = 'clear' | 'rain';

export const TIMES_OF_DAY: readonly TimeOfDay[] = ['morning', 'midday', 'dusk', 'night'];
export const WEATHERS: readonly Weather[] = ['clear', 'rain'];

/** Seconds a change of time of day or weather takes. */
export const BLEND_SECONDS = 10;

export type Rgb = readonly [number, number, number];

/** Every value the renderer reads from the environment. Colors are sRGB. */
export interface EnvParams {
  /** Key directional light: the sun by day, a weak cool moon at night. */
  sunColor: Rgb;
  sunIntensity: number;
  /** Degrees above the horizon. */
  sunElevation: number;
  /** Degrees around the vertical axis; 0 lights from the north, 90 from the east. */
  sunAzimuth: number;
  skyColor: Rgb;
  ambientColor: Rgb;
  /** Share of windows that are lit, 0..1. */
  litWindows: number;
  /** Emissive intensity of a lit window. */
  windowGlow: number;
  /** Strength of the title signs. */
  neon: number;
  /** Street lamps, lanterns, and wall lamps, 0 (off) .. 1 (full). */
  lamps: number;
  fogColor: Rgb;
  /** Volumetric fog density at ground level. */
  fogDensity: number;
  /** Ambient in-scattering of the volumetric fog. */
  fogAmbient: number;
  bloom: number;
  brightness: number;
  contrast: number;
  saturation: number;
  tint: Rgb;
  vignette: number;
  /** Rain particle rate, 0..1. */
  rain: number;
  /** Street wetness, 0..1. */
  wetness: number;
}

export const TIME_PRESETS: Readonly<Record<TimeOfDay, EnvParams>> = {
  morning: {
    sunColor: [1, 0.8, 0.62],
    sunIntensity: 2.2,
    sunElevation: 22,
    sunAzimuth: 100,
    skyColor: [0.66, 0.75, 0.88],
    ambientColor: [0.48, 0.52, 0.64],
    litWindows: 0.28,
    windowGlow: 0.9,
    neon: 0.4,
    lamps: 0.3,
    fogColor: [0.82, 0.82, 0.88],
    fogDensity: 0.009,
    fogAmbient: 0.1,
    bloom: 0.014,
    brightness: 1.01,
    contrast: 1.03,
    saturation: 1.04,
    tint: [1, 0.98, 0.96],
    vignette: 0.24,
    rain: 0,
    wetness: 0.12,
  },
  midday: {
    sunColor: [1, 0.96, 0.88],
    sunIntensity: 2.9,
    sunElevation: 62,
    sunAzimuth: 160,
    skyColor: [0.5, 0.69, 0.92],
    ambientColor: [0.56, 0.63, 0.74],
    litWindows: 0.15,
    windowGlow: 0.62,
    neon: 0.2,
    lamps: 0,
    fogColor: [0.76, 0.82, 0.9],
    fogDensity: 0.003,
    fogAmbient: 0.12,
    bloom: 0.01,
    brightness: 1.02,
    contrast: 1.05,
    saturation: 1.06,
    tint: [1, 1, 0.99],
    vignette: 0.2,
    rain: 0,
    wetness: 0.12,
  },
  dusk: {
    sunColor: [1, 0.66, 0.42],
    sunIntensity: 2.6,
    sunElevation: 13,
    sunAzimuth: 255,
    skyColor: [0.5, 0.44, 0.64],
    ambientColor: [0.54, 0.51, 0.64],
    litWindows: 0.5,
    windowGlow: 1.9,
    neon: 1.1,
    lamps: 0.9,
    fogColor: [0.6, 0.53, 0.58],
    fogDensity: 0.007,
    fogAmbient: 0.1,
    bloom: 0.03,
    brightness: 1.15,
    contrast: 1.01,
    saturation: 1.02,
    tint: [1, 0.98, 0.95],
    vignette: 0.24,
    rain: 0,
    wetness: 0.42,
  },
  night: {
    sunColor: [0.5, 0.6, 0.95],
    sunIntensity: 0.45,
    sunElevation: 38,
    sunAzimuth: 210,
    skyColor: [0.055, 0.07, 0.16],
    ambientColor: [0.26, 0.3, 0.52],
    litWindows: 0.84,
    windowGlow: 2.6,
    neon: 1.5,
    lamps: 1,
    fogColor: [0.4, 0.43, 0.63],
    fogDensity: 0.014,
    fogAmbient: 0.05,
    bloom: 0.036,
    brightness: 1.1,
    contrast: 1.05,
    saturation: 1.06,
    tint: [0.95, 0.96, 1],
    vignette: 0.38,
    rain: 0,
    wetness: 0.5,
  },
};

/** How a weather state changes the time-of-day preset under it. */
export interface WeatherModifier {
  sunMul: number;
  /** 0 keeps the sky color, 1 turns it fully to a grey overcast tone of the same brightness. */
  overcast: number;
  ambientMul: number;
  fogDensityAdd: number;
  litWindowsAdd: number;
  saturationMul: number;
  rain: number;
  wetness: number;
}

export const WEATHER_PRESETS: Readonly<Record<Weather, WeatherModifier>> = {
  clear: {
    sunMul: 1,
    overcast: 0,
    ambientMul: 1,
    fogDensityAdd: 0,
    litWindowsAdd: 0,
    saturationMul: 1,
    rain: 0,
    wetness: 0,
  },
  rain: {
    sunMul: 0.35,
    overcast: 0.65,
    ambientMul: 1,
    fogDensityAdd: 0.012,
    litWindowsAdd: 0.12,
    saturationMul: 0.9,
    rain: 1,
    wetness: 1,
  },
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function greyOf(c: Rgb): Rgb {
  const l = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  return [l, l, l * 1.04];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** The time-of-day preset with a weather state layered on top. */
export function composeEnv(time: TimeOfDay, weather: Weather): EnvParams {
  const base = TIME_PRESETS[time];
  const w = WEATHER_PRESETS[weather];
  return {
    ...base,
    sunIntensity: base.sunIntensity * w.sunMul,
    skyColor: mixRgb(base.skyColor, greyOf(base.skyColor), w.overcast),
    fogColor: mixRgb(base.fogColor, greyOf(base.fogColor), w.overcast),
    ambientColor: [
      base.ambientColor[0] * w.ambientMul,
      base.ambientColor[1] * w.ambientMul,
      base.ambientColor[2] * w.ambientMul,
    ],
    fogDensity: base.fogDensity + w.fogDensityAdd,
    litWindows: clamp01(base.litWindows + w.litWindowsAdd),
    saturation: base.saturation * w.saturationMul,
    rain: w.rain,
    // Weather adds dampness on top of the time-of-day baseline; clear keeps it.
    wetness: clamp01(base.wetness + w.wetness),
  };
}

/** Shortest-path interpolation between two angles in degrees. */
function lerpAngle(a: number, b: number, t: number): number {
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  return a + delta * t;
}

/** Component-wise blend from `a` (t = 0) to `b` (t = 1). */
export function lerpEnv(a: EnvParams, b: EnvParams, t: number): EnvParams {
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    sunColor: mixRgb(a.sunColor, b.sunColor, t),
    sunIntensity: n(a.sunIntensity, b.sunIntensity),
    sunElevation: n(a.sunElevation, b.sunElevation),
    sunAzimuth: lerpAngle(a.sunAzimuth, b.sunAzimuth, t),
    skyColor: mixRgb(a.skyColor, b.skyColor, t),
    ambientColor: mixRgb(a.ambientColor, b.ambientColor, t),
    litWindows: n(a.litWindows, b.litWindows),
    windowGlow: n(a.windowGlow, b.windowGlow),
    neon: n(a.neon, b.neon),
    lamps: n(a.lamps, b.lamps),
    fogColor: mixRgb(a.fogColor, b.fogColor, t),
    fogDensity: n(a.fogDensity, b.fogDensity),
    fogAmbient: n(a.fogAmbient, b.fogAmbient),
    bloom: n(a.bloom, b.bloom),
    brightness: n(a.brightness, b.brightness),
    contrast: n(a.contrast, b.contrast),
    saturation: n(a.saturation, b.saturation),
    tint: mixRgb(a.tint, b.tint, t),
    vignette: n(a.vignette, b.vignette),
    rain: n(a.rain, b.rain),
    wetness: n(a.wetness, b.wetness),
  };
}

/**
 * Holds the current environment and blends toward a new target over
 * BLEND_SECONDS with an ease-in-out curve. A change during a blend starts the
 * next blend from the values on screen, so nothing jumps.
 */
export class EnvironmentBlender {
  time: TimeOfDay;
  weather: Weather;
  current: EnvParams;
  private from: EnvParams;
  private to: EnvParams;
  private elapsed = BLEND_SECONDS;

  constructor(time: TimeOfDay, weather: Weather) {
    this.time = time;
    this.weather = weather;
    this.to = composeEnv(time, weather);
    this.from = this.to;
    this.current = this.to;
  }

  set(time: TimeOfDay, weather: Weather, instant = false): void {
    this.time = time;
    this.weather = weather;
    this.from = this.current;
    this.to = composeEnv(time, weather);
    this.elapsed = instant ? BLEND_SECONDS : 0;
    if (instant) this.current = this.to;
  }

  get blending(): boolean {
    return this.elapsed < BLEND_SECONDS;
  }

  /** Advances the blend; returns true while values are still changing. */
  update(dt: number): boolean {
    if (!this.blending) return false;
    this.elapsed = Math.min(BLEND_SECONDS, this.elapsed + dt);
    const x = this.elapsed / BLEND_SECONDS;
    const eased = x * x * (3 - 2 * x);
    this.current = lerpEnv(this.from, this.to, eased);
    return true;
  }
}
