/**
 * The `?bench` page (render-pipeline Task 1.9). It builds a Benchmark_City from
 * `benchCity` fixture notes through the core pipeline (parse, reduce, lots,
 * descriptors, kit), renders it with the spike's blocks, materials, lamps, and
 * props, and lets the Benchmark_Tool drive it through `window.nocityBench`.
 *
 * URL parameters:
 * - `city` = 15 | 50 | 150 (default 15)
 * - `seed` = unsigned integer (default 2026)
 * - `time` = morning | midday | dusk | night (default dusk)
 * - `weather` = clear | rain (default clear)
 * - `quality` (or `tier`) = high | low (default high)
 * - `view` = a Benchmark_View name (default overview)
 *
 * The stage reads the development-only switches (`off`, `device`, `gpu`).
 * The page has no debug panel.
 */
import { BoundingBox, Vec3 } from 'playcanvas';
import { parseEntry, reduceThreads, resolveLots } from '../../core';
import type { Entry } from '../../core';
import { SpikeBlock } from '../block';
import type { BuildingView, SpikeThread } from '../block';
import { CameraRig } from '../cameraRig';
import type { CameraState } from '../cameraRig';
import { TIMES_OF_DAY, WEATHERS } from '../environment';
import type { TimeOfDay, Weather } from '../environment';
import { BLOCK_TILES, BLOCK_X, BLOCK_Z, PERIOD_X, PERIOD_Z, laneRect } from '../layout';
import { Rain } from '../rain';
import { facadeView } from '../spike';
import { Stage } from '../stage';
import type { Quality } from '../stage';
import { BENCH_CITY_SIZES, benchCity } from './benchCity';
import type { BenchCitySize } from './benchCity';
import type { BenchEvent } from './report';
import { BENCH_VIEWS } from './shots';
import type { BenchView } from './shots';

const DEFAULT_SEED = 2026;
/** Farthest camera distance; the far-zoom view uses it. */
const MAX_DISTANCE = 220;
/** The spike's overview distance for one block. */
const OVERVIEW_DISTANCE = 95;
/** Length of the Benchmark_Path in seconds. */
export const PATH_SECONDS = 12;
/** The `lamps` event toggles every non-beacon Lamp off and on in steps of this many seconds. */
const LAMP_TOGGLE_SECONDS = 1;
const LAMPS_EVENT_SECONDS = 6;
/** The `tier` event switches the tier, switches it back after half the time, and ends. */
const TIER_EVENT_SECONDS = 6;

/** Counters the Benchmark_Tool records for one Benchmark_Run. */
export interface BenchStats {
  /** Draw calls of the last rendered frame. */
  drawCalls: number;
  /**
   * Visible mesh instances in the scene's layers (`Stage.meshInstanceCount`):
   * a batch counts once, the meshes it merged do not.
   */
  meshInstances: number;
  /** Pooled omni and spot lights (Real_Lights) with intensity above zero, without the sun. */
  realLights: number;
  deviceType: string;
  /** Shaders the device has created so far. */
  shaders: number;
  /** Frames per second, averaged over half a second by the stage. */
  fps: number;
}

/** The hook the Benchmark_Tool drives (`scripts/bench/`). */
export interface NocityBench {
  /** True once the city is built and the first frame can render. */
  ready: boolean;
  /** `performance.now()` at the first rendered frame after `ready`, or null before it. */
  firstFrameMs: number | null;
  city: BenchCitySize;
  seed: number;
  buildings: number;
  blocks: number;
  views: readonly BenchView[];
  setView(view: BenchView): void;
  setEnvironment(time: TimeOfDay, weather: Weather, instant?: boolean): void;
  setQuality(quality: Quality): void;
  /** Runs the 12 s Benchmark_Path from the overview; resolves when it ends. */
  runPath(): Promise<void>;
  /** Runs one scripted event; resolves when it ends. Rejects while another event runs. */
  runEvent(event: BenchEvent): Promise<void>;
  stats(): BenchStats;
  /** Lit Real_Lights per Lamp kind this frame; a diagnostic for tuning the light pool. */
  lightsByKind(): Record<string, number>;
  /** GPU ms per render pass of the latest timed frame, or null without the profiler build and `?gpu`. */
  gpuPasses(): Record<string, number> | null;
  /**
   * The device render version that `gpuPasses()` describes, or -1 without timings.
   * Timings arrive a few frames late, so the runner uses it to count each frame once.
   */
  gpuFrameVersion(): number;
}

declare global {
  interface Window {
    nocityBench?: NocityBench;
  }
}

/** One District_Area of the Benchmark_City, ready for a `SpikeBlock`. */
interface BlockPlan {
  area: readonly [number, number];
  threads: SpikeThread[];
  parks: [number, number][];
}

/** A task that runs inside the frame loop; returns true when it has finished. */
type FrameTask = (dt: number) => boolean;

function param<T extends string>(
  params: URLSearchParams,
  names: readonly string[],
  allowed: readonly T[],
  fallback: T,
): T {
  for (const name of names) {
    const value = params.get(name);
    if (value !== null && (allowed as readonly string[]).includes(value)) return value as T;
  }
  return fallback;
}

/**
 * Runs the fixture notes through the core pipeline and groups the placed
 * threads by District_Area, in Placement_Order of each area's first thread.
 * Lots become block-local tiles; the empty tiles of each area become parks.
 */
function planCity(city: BenchCitySize, seed: number): BlockPlan[] {
  const entries: Entry[] = benchCity(city, seed).map((note) => {
    const result = parseEntry(note.text);
    if (!result.ok) throw new Error(`Bench note ${note.path}: ${result.error.message}`);
    return result.entry;
  });
  const threads = reduceThreads(entries);
  const byId = new Map(threads.map((t) => [t.thread, t] as const));
  const plans = new Map<string, BlockPlan>();
  for (const { thread, lot } of resolveLots(threads)) {
    const t = byId.get(thread);
    if (!t) continue;
    const a = Math.floor(lot[0] / BLOCK_TILES);
    const b = Math.floor(lot[1] / BLOCK_TILES);
    const key = `${a},${b}`;
    let plan = plans.get(key);
    if (!plan) plans.set(key, (plan = { area: [a, b], threads: [], parks: [] }));
    plan.threads.push({
      thread,
      title: t.title ?? thread,
      lot: [lot[0] - a * BLOCK_TILES, lot[1] - b * BLOCK_TILES],
      floors: t.floors,
      reopenedFloors: [...t.reopenedFloors],
      beacon: t.beacon,
      district: t.district ?? '',
    });
  }
  for (const plan of plans.values()) {
    const taken = new Set(plan.threads.map((t) => `${t.lot[0]},${t.lot[1]}`));
    for (let y = 0; y < BLOCK_TILES; y++) {
      for (let x = 0; x < BLOCK_TILES; x++) if (!taken.has(`${x},${y}`)) plan.parks.push([x, y]);
    }
  }
  return [...plans.values()];
}

const smoothstep = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Signed shortest turn from yaw `a` to yaw `b`, in degrees. */
const yawDelta = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/** Interpolates two camera states: yaw the short way, distance in log space. */
function lerpState(a: CameraState, b: CameraState, k: number): CameraState {
  return {
    target: new Vec3().lerp(a.target, b.target, k),
    yaw: a.yaw + yawDelta(a.yaw, b.yaw) * k,
    pitch: a.pitch + (b.pitch - a.pitch) * k,
    distance: Math.exp(Math.log(a.distance) + (Math.log(b.distance) - Math.log(a.distance)) * k),
  };
}

/**
 * The camera state of the Benchmark_Path at time `t` (seconds): orbit 90°
 * (0–3 s), pan 10 units (3–5 s), fly to `facade` (5–8.5 s), zoom out (8.5–12 s).
 */
export function pathState(t: number, start: CameraState, facade: CameraState): CameraState {
  const orbited: CameraState = { ...start, target: start.target.clone(), yaw: start.yaw + 90 };
  const panned: CameraState = { ...orbited, target: orbited.target.clone().add(new Vec3(10, 0, 0)) };
  const near: CameraState = { ...facade, yaw: panned.yaw + yawDelta(panned.yaw, facade.yaw) };
  const segments: [number, CameraState, CameraState][] = [
    [3, start, orbited],
    [5, orbited, panned],
    [8.5, panned, near],
    [PATH_SECONDS, near, panned],
  ];
  let from = 0;
  for (const [end, a, b] of segments) {
    if (t <= end) return lerpState(a, b, smoothstep((t - from) / (end - from)));
    from = end;
  }
  return lerpState(near, panned, 1);
}

/** The Benchmark_Views of a built city. Lane, street, and low angle look at the first district. */
function benchViews(plans: readonly BlockPlan[], buildings: readonly BuildingView[]): Record<BenchView, CameraState> {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { area } of plans) {
    minX = Math.min(minX, area[0] * PERIOD_X);
    maxX = Math.max(maxX, area[0] * PERIOD_X + BLOCK_X);
    minZ = Math.min(minZ, area[1] * PERIOD_Z);
    maxZ = Math.max(maxZ, area[1] * PERIOD_Z + BLOCK_Z);
  }
  const center = new Vec3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  // One block keeps the spike's overview; bigger cities zoom out to fit, up to the far zoom.
  const fit = OVERVIEW_DISTANCE * Math.max((maxX - minX) / BLOCK_X, (maxZ - minZ) / BLOCK_Z);
  const overviewDistance = Math.min(MAX_DISTANCE, Math.max(OVERVIEW_DISTANCE, fit));

  const first = plans[0];
  if (!first || buildings.length === 0) throw new Error('Benchmark_City has no buildings');
  const ox = first.area[0] * PERIOD_X;
  const oz = first.area[1] * PERIOD_Z;
  const lane = laneRect(first.area[0], first.area[1]);
  const laneMid = (lane.z0 + lane.z1) / 2;

  const tallest = buildings.reduce((best, b) => (b.height > best.height ? b : best));
  const beacon =
    buildings.find((b) => b.descriptor.beacon && b !== tallest) ??
    buildings.find((b) => b.descriptor.beacon) ??
    tallest;
  const hasReopen = (b: BuildingView) => b.descriptor.reopenedFloors.length > 0;
  const reopened =
    buildings.find((b) => hasReopen(b) && b !== tallest && b !== beacon) ?? buildings.find(hasReopen) ?? tallest;

  return {
    overview: { target: center.clone(), yaw: 35, pitch: 38, distance: overviewDistance },
    lane: { target: new Vec3(ox + BLOCK_X / 2, 1.5, oz + BLOCK_Z / 2), yaw: 70, pitch: 24, distance: 34 },
    street: { target: new Vec3(ox + BLOCK_X / 2, 1, oz + BLOCK_Z + 2), yaw: 15, pitch: 22, distance: 40 },
    'facade-tallest': facadeView(tallest),
    'facade-beacon': facadeView(beacon),
    'facade-reopened': facadeView(reopened),
    // Down the lane from its east end at the lowest allowed pitch: past the last
    // lantern pole, below the lantern strings, and beside the tree line.
    'low-angle': { target: new Vec3(ox + BLOCK_X * 0.35, 0.8, laneMid - 3), yaw: 90, pitch: 10, distance: 12 },
    'far-zoom': { target: center.clone(), yaw: 35, pitch: 38, distance: MAX_DISTANCE },
  };
}

export async function createBenchPage(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const cityParam = Number(params.get('city') ?? 15);
  const city = BENCH_CITY_SIZES.find((size) => size === cityParam) ?? 15;
  const seedParam = Number(params.get('seed') ?? DEFAULT_SEED);
  const seed = Number.isSafeInteger(seedParam) && seedParam >= 0 ? seedParam >>> 0 : DEFAULT_SEED;
  let time = param<TimeOfDay>(params, ['time'], TIMES_OF_DAY, 'dusk');
  let weather = param<Weather>(params, ['weather'], WEATHERS, 'clear');
  const quality = param<Quality>(params, ['quality', 'tier'], ['high', 'low'], 'high');
  const initialView = param<BenchView>(params, ['view'], BENCH_VIEWS, 'overview');

  const plans = planCity(city, seed);
  const stage = await Stage.create(canvas, { time, weather, quality });
  // One block per district on the PERIOD_X × PERIOD_Z grid; only the first draws the wide street plane.
  const blocks = plans.map(
    (plan, i) =>
      new SpikeBlock(stage, {
        threads: plan.threads,
        parkLots: plan.parks,
        offset: { x: plan.area[0] * PERIOD_X, z: plan.area[1] * PERIOD_Z },
        streetPlane: i === 0,
      }),
  );
  const buildings = blocks.flatMap((b) => b.buildings);

  // The city is static: one shadow map fitted to all buildings, as on the spike page.
  const casters = new BoundingBox();
  buildings.forEach((b, i) => (i === 0 ? casters.copy(b.bounds) : casters.add(b.bounds)));
  casters.halfExtents.x += 2;
  casters.halfExtents.z += 2;
  stage.setShadowCasterBounds(casters);
  const rain = new Rain(stage, 2200);

  const views = benchViews(plans, buildings);
  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: MAX_DISTANCE,
    initial: views.overview,
  });
  rig.jumpTo(views[initialView]);
  rig.onViewChanged = () => {
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
  };
  rig.onTap = (x, y) => {
    for (const block of blocks) {
      const view = block.pick(x, y);
      if (view) {
        rig.flyTo(facadeView(view));
        return;
      }
    }
  };
  stage.setFocus(rig.current.target, rig.current.distance);

  const tasks: FrameTask[] = [];
  stage.onUpdate((dt) => {
    for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i]!(dt)) tasks.splice(i, 1);
    rig.update(dt);
    stage.setFocus(rig.current.target, rig.current.distance);
    for (const block of blocks) block.update();
    rain.update(dt, rig.current.target.x, rig.current.target.z, rig.current.distance);
  });

  let pathRunning = false;
  let eventRunning = false;

  const runPath = (): Promise<void> => {
    if (pathRunning) return Promise.reject(new Error('The Benchmark_Path is already running'));
    pathRunning = true;
    const start = views.overview;
    const facade = views['facade-tallest'];
    rig.jumpTo(start);
    let t = 0;
    return new Promise((resolve) => {
      tasks.push((dt) => {
        t = Math.min(PATH_SECONDS, t + dt);
        rig.jumpTo(pathState(t, start, facade));
        if (t < PATH_SECONDS) return false;
        pathRunning = false;
        resolve();
        return true;
      });
    });
  };

  const setEnvironment = (nextTime: TimeOfDay, nextWeather: Weather, instant = false) => {
    time = nextTime;
    weather = nextWeather;
    stage.setEnvironment(time, weather, instant);
  };

  /** Each event returns the frame task that runs it; the task returns true when the event ends. */
  const events: Record<BenchEvent, () => FrameTask> = {
    // A 10 s Environment_Blend to the next time of day, same weather.
    blend: () => {
      const next = TIMES_OF_DAY[(TIMES_OF_DAY.indexOf(time) + 1) % TIMES_OF_DAY.length] ?? 'night';
      setEnvironment(next, weather, false);
      return () => !stage.env.blending;
    },
    // Every non-beacon Lamp turns off and on again each second: it is removed
    // from the pool (its Real_Light and decals fade out) and registered again,
    // so the pool hands its lights over without adding light entities.
    lamps: () => {
      const toggled = blocks.flatMap((b) => b.lamps).filter((l) => l.spec.kind !== 'beacon');
      let elapsed = 0;
      let wasOff = false;
      return (dt) => {
        elapsed += dt;
        const done = elapsed >= LAMPS_EVENT_SECONDS;
        const off = !done && Math.floor(elapsed / LAMP_TOGGLE_SECONDS) % 2 === 0;
        if (off && !wasOff) for (const lamp of toggled) stage.lamps.remove(lamp.id);
        if (!off && wasOff) for (const lamp of toggled) lamp.id = stage.lamps.add(lamp.spec);
        wasOff = off;
        return done;
      };
    },
    // Switch to the other tier, back after half the event, then end.
    tier: () => {
      const original = stage.quality;
      stage.setQuality(original === 'high' ? 'low' : 'high');
      let elapsed = 0;
      let restored = false;
      return (dt) => {
        elapsed += dt;
        if (!restored && elapsed >= TIER_EVENT_SECONDS / 2) {
          stage.setQuality(original);
          restored = true;
        }
        return elapsed >= TIER_EVENT_SECONDS;
      };
    },
  };

  const runEvent = (event: BenchEvent): Promise<void> => {
    if (eventRunning) return Promise.reject(new Error('A scripted event is already running'));
    const make = events[event];
    if (!make) return Promise.reject(new Error(`Unknown event ${String(event)}`));
    eventRunning = true;
    const step = make();
    return new Promise((resolve) => {
      tasks.push((dt) => {
        if (!step(dt)) return false;
        eventRunning = false;
        resolve();
        return true;
      });
    });
  };

  const profiler = (): { enabled: boolean; passTimings: Map<string, number>; renderVersion: number } | undefined =>
    stage.device.gpuProfiler ?? undefined;

  const bench: NocityBench = {
    ready: false,
    firstFrameMs: null,
    city,
    seed,
    buildings: buildings.length,
    blocks: blocks.length,
    views: BENCH_VIEWS,
    setView: (view) => {
      const state = views[view];
      if (!state) throw new Error(`Unknown Benchmark_View ${String(view)}`);
      rig.jumpTo(state);
    },
    setEnvironment,
    setQuality: (q) => stage.setQuality(q),
    runPath,
    runEvent,
    stats: () => ({
      drawCalls: stage.app.stats.drawCalls.total,
      meshInstances: stage.meshInstanceCount(),
      realLights: stage.lamps.activeRealLights(),
      deviceType: stage.deviceType,
      shaders: stage.device.shaders.length,
      fps: stage.fps,
    }),
    lightsByKind: () => ({ ...stage.lamps.activeRealLightsByKind() }),
    gpuPasses: () => {
      const p = profiler();
      if (!p?.enabled || p.passTimings.size === 0) return null;
      return Object.fromEntries(p.passTimings);
    },
    gpuFrameVersion: () => {
      const p = profiler();
      return p?.enabled ? p.renderVersion : -1;
    },
  };
  window.nocityBench = bench;
  stage.app.once('frameend', () => {
    bench.firstFrameMs = performance.now();
  });
  bench.ready = true;
  return { deviceType: stage.deviceType };
}
