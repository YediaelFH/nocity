/**
 * Development-only URL switches for profiling (pure: no PlayCanvas, no DOM).
 *
 * URL form: `?off=fog,taa` turns single effects off, `?device=webgl2` forces a
 * device type, and `?gpu` enables GPU pass timings. Production builds pass
 * `dev = false` and always get the empty switch set, and the product UI never
 * sets these parameters (Requirement 2.6).
 */

/**
 * Effects that `?off=` can turn off. `ssao` stays only while SSAO exists;
 * baked vertex AO replaces it in render-pipeline Task 5.
 */
export const DEV_SWITCH_NAMES = [
  'fog',
  'fogLights',
  'taa',
  'shadows',
  'bloom',
  'lights',
  'decals',
  'ao',
  'batching',
  'ssao',
] as const;

export type DevSwitchName = (typeof DEV_SWITCH_NAMES)[number];

export type DevDevice = 'webgpu' | 'webgl2';

const DEVICES: readonly DevDevice[] = ['webgpu', 'webgl2'];

export interface DevSwitches {
  /** Effects switched off for profiling. */
  off: ReadonlySet<DevSwitchName>;
  /** Forced device type; absent means WebGPU with WebGL 2 as fallback. */
  device?: DevDevice;
  /** Enables the GPU profiler for per-pass timings (`?gpu`). */
  gpuTimings: boolean;
}

function isSwitchName(value: string): value is DevSwitchName {
  return (DEV_SWITCH_NAMES as readonly string[]).includes(value);
}

function isDevice(value: string): value is DevDevice {
  return (DEVICES as readonly string[]).includes(value);
}

/** The switch set that changes nothing; production builds always get this. */
export function emptyDevSwitches(): DevSwitches {
  return { off: new Set<DevSwitchName>(), gpuTimings: false };
}

/**
 * Parses development switches from a URL query string (with or without the
 * leading `?`). Returns the empty switch set when `dev` is false. Unknown or
 * malformed values are ignored; `?off=` may be repeated and its names are
 * comma-separated, matched exactly.
 */
export function parseDevSwitches(search: string, dev: boolean): DevSwitches {
  if (!dev) return emptyDevSwitches();
  const params = new URLSearchParams(search);
  const off = new Set<DevSwitchName>();
  for (const value of params.getAll('off')) {
    for (const name of value.split(',')) {
      const trimmed = name.trim();
      if (isSwitchName(trimmed)) off.add(trimmed);
    }
  }
  const switches: DevSwitches = { off, gpuTimings: params.has('gpu') };
  const device = params.get('device');
  if (device !== null && isDevice(device)) switches.device = device;
  return switches;
}
