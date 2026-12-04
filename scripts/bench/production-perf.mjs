#!/usr/bin/env node
/**
 * Production frame-time harness (release build, WebGL2, vsync-on).
 *
 * Measures the two production targets (`?place` anchors `overview` and `street`)
 * and the C2 review slice (`warm` / `neutral`) on the acceptance device, plus an
 * optional A/B switch matrix. The method is fixed by the lead:
 *
 * 1. headed Chromium (`headless: false`) at 1366 × 768 CSS px, DPR 1, with the
 *    shared `CHROMIUM_ARGS` from `common.mjs`; a real display gives a true 60 Hz
 *    vsync cadence. A headed launch failure is recorded and exits non-zero; it
 *    never falls back to headless. `--headless` is a debugging opt-out only.
 * 2. the PlayCanvas inspector hook is installed with `addInitScript`, before any
 *    page script, so `globalThis.__playcanvasApps` holds the live app.
 * 3. per run: navigate, wait for the target's readiness contract, settle
 *    1200 ms of rendered frames, then keep 30 discarded + N sampled consecutive
 *    requestAnimationFrame intervals (raw arrays stay in the JSON).
 * 4. engine stats are read through the hook as plain values: draw calls, frame
 *    timings, GPU frame time, VRAM, live light components, visible mesh
 *    instances, and the WebGL renderer string. Missing engine data is recorded
 *    as null, never invented.
 * 5. the run fails unless the device is `webgl2` and the renderer names the
 *    HD Graphics 520 (SwiftShader invalidates the measurement). The PlayCanvas
 *    build is recorded with `pageBuild` and must be `release`.
 *
 * Usage:
 *   node scripts/bench/production-perf.mjs
 *   node scripts/bench/production-perf.mjs --only=production --samples=120
 *   node scripts/bench/production-perf.mjs --matrix --repeats=3
 *   node scripts/bench/production-perf.mjs --matrix --probes --only=production
 *   node scripts/bench/production-perf.mjs --profile --only=production,c2
 *   node scripts/bench/production-perf.mjs --city2
 *   node scripts/bench/production-perf.mjs --city2 --pairs=3 --only=city2-street-warm
 *   node scripts/bench/production-perf.mjs --city2-water
 *   node scripts/bench/production-perf.mjs --city2-water --pairs=3 --only=city2-street-warm
 *   node scripts/bench/production-perf.mjs --url=http://127.0.0.1:5173/nocity/
 *
 * `--city2` is the opt-in Requirement 5.8 comparison: the shipped
 * `?city2&source=production&light=...&device=webgl2` page versus the same page
 * with `&preset=target45`, interleaved baseline/preset for `--pairs` pairs
 * (default 3). Camera anchors are applied through `window.nocityCity2.show()`,
 * never through the inspector. The run records the live `renderSettings()` and
 * `cameraState()` of both sides; a shipped/preset settings mismatch fails the
 * run, and a paired pose mismatch fails the batch. Screenshots are deliberately
 * outside this timed tool: use the release server and the existing Playwright
 * capture harness (`scripts/bench/place-shots.mjs` is the template) as a
 * separate step.
 *
 * `--city2-water` is the opt-in water-reflection comparison on the same
 * preview: the `&water=off` page (shipped material) versus the `&water=reflect`
 * page, interleaved for `--pairs` pairs (default 3) on the four `city2-*`
 * anchors. Both sides keep
 * `?city2&source=production&light=...&device=webgl2`; only the `water` flag
 * differs, so the same pose, preset and unowned render settings are required
 * across a pair. The recorded `waterFlag` is the flag that was requested, and
 * `url` is the exact query the run used. Each run records its own median/p95
 * rAF frame time, draw calls and engine frame timings; the batch `water`
 * section holds the paired deltas and a compact table is printed to stderr.
 *
 * Each invocation is one batch under `sections[baseline | matrix | profile | city2 | city2-water]` of
 * `<out>/perf.json`, so a killed process leaves partial evidence and earlier
 * batches survive. `--profile` switches to the profiler build and `?gpu`; its
 * absolute numbers are attribution only and are not comparable to release.
 *
 * `--out=<dir>` sets the evidence directory (default
 * `/home/rikuu/nocity-morning-review/production/perf`). `<out>/perf.json` is
 * rewritten after every run, so a killed process leaves partial evidence.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join, relative } from 'node:path';
import { chromium } from 'playwright';
import {
  CHROMIUM_ARGS,
  DEVICE_SCALE_FACTOR,
  PROFILE_CONFIG,
  RELEASE_CONFIG,
  ROOT,
  VIEWPORT,
  pageBuild,
  startViteServer,
  waitForHttp,
} from './common.mjs';
import {
  CITY2_PRESET_VARIANT,
  CITY2_TARGETS,
  MATRIX_TARGET_IDS,
  PRODUCTION_TARGETS,
  variantsForTarget,
} from '../../src/render/production/performance/matrix.ts';
import { shippedProductionPreset, target45Preset } from '../../src/render/production/performance/presets.ts';
import { PRODUCTION_BUDGET, classifyPacing } from '../../src/render/production/perf.ts';
import {
  framesAtOrBelow,
  hitchCount,
  summarizeIntervals,
  vsyncMissRate,
} from '../../src/render/production/performance/frameStats.ts';

const SCHEMA = 'nocity.production.perf/v1';
const DEFAULT_OUT = '/home/rikuu/nocity-morning-review/production/perf';
const READY_TIMEOUT = 90_000;
const SETTLE_MS = 1200;
const WARMUP_FRAMES = 30;
const MAX_ATTEMPTS = 3;
const GUARD_RENDERER = 'HD Graphics 520';
const QUIET_WAIT_MS = 240_000;
const QUIET_POLL_MS = 20_000;
/** A host is quiet only below this 1-minute load and with no chromium process at >= 100% CPU. */
const QUIET_LOADAVG = 1.6;
const LAUNCH_ARGS = [...CHROMIUM_ARGS, '--window-position=0,0', '--window-size=1366,768'];

/**
 * Runtime-only diagnostic variants (applied through the inspector hook, then
 * discarded with the page). They are not product settings. `--probes` runs the
 * street-only probes on production-street and `probe-target45` on production
 * street and c2-warm; `--matrix` adds the A/B switch combos on top.
 */
const STREET_PROBE_VARIANTS = [
  {
    id: 'probe-lights-6',
    label: 'probe: keep the 6 nearest lights',
    off: [],
    quality: null,
    probe: 'lights-6',
  },
  {
    id: 'probe-shadow-1024',
    label: 'probe: sun shadow 1024 with THISFRAME updates (moving-camera worst case, not a 2048->1024 comparison)',
    off: [],
    quality: null,
    probe: 'shadow-1024',
  },
];

/** The `target45Preset` knobs applied at runtime (see performance/presets.ts). */
const TARGET45_PROBE_VARIANT = {
  id: 'probe-target45',
  label: 'probe: target45 preset (8 lights, fog 0.35/8, no SSAO)',
  off: [],
  quality: null,
  probe: 'target45',
};

/**
 * The `--city2-water` flag pair. Both sides are the shipped
 * `?city2&source=production` preview; `?water=off` keeps the current water
 * material and `?water=reflect` opts into the reflection. The flag is selected
 * by the URL, never by an inspector mutation.
 */
const WATER_FLAGS = [
  { id: 'water-off', label: 'water off (shipped material)', value: 'off' },
  { id: 'water-reflect', label: 'water reflect', value: 'reflect' },
];
const WATER_OFF = WATER_FLAGS[0];
const WATER_REFLECT = WATER_FLAGS[1];

function usageError(message) {
  throw new Error(`${message}\n\n${usage()}`);
}

function usage() {
  return [
    'usage: node scripts/bench/production-perf.mjs [options]',
    '  --only=production,c2   restrict the suites (default: all); city2 accepts --only=city2 or a city2-* id',
    '  --matrix               also run the A/B switch combos',
    '  --probes               add the runtime light/shadow/target45 probes to the baseline run set',
    '  --pair                 interleaved A/B: baseline, probe-target45, baseline, probe-target45 per target',
    '  --pairs=<n>            pairs for --pair (default 2) or --city2/--city2-water (default 3)',
    '  --city2                opt-in: shipped vs URL preset=target45 on the City2 preview (street/overview, both lights)',
    '  --city2-water          opt-in: &water=off vs &water=reflect on the City2 preview (street/overview, both lights)',
    '  --profile              profiler build + ?gpu (attribution only, not comparable to release)',
    '  --out=<dir>            evidence directory',
    '  --samples=<n>          kept rAF intervals per run (default 300)',
    '  --repeats=<n>          repeats per run (default 1)',
    '  --headless             debugging opt-out of the headed launch',
    '  --url=<server>         use an existing server, e.g. http://127.0.0.1:5173/nocity/',
  ].join('\n');
}

function parsePositiveInt(value, flag) {
  if (!/^\d+$/.test(value) || Number(value) < 1) usageError(`${flag} needs a positive integer, got "${value}"`);
  return Number(value);
}

function parseArgs(argv) {
  const options = {
    only: null,
    matrix: false,
    probes: false,
    pair: false,
    pairs: 2,
    pairsExplicit: false,
    city2: false,
    city2Water: false,
    profile: false,
    out: DEFAULT_OUT,
    samples: 300,
    repeats: 1,
    headless: false,
    url: null,
  };
  for (const arg of argv) {
    if (arg === '--matrix') options.matrix = true;
    else if (arg === '--probes') options.probes = true;
    else if (arg === '--pair') options.pair = true;
    else if (arg === '--city2') options.city2 = true;
    else if (arg === '--city2-water') options.city2Water = true;
    else if (arg === '--profile') options.profile = true;
    else if (arg === '--headless') options.headless = true;
    else if (arg.startsWith('--only=')) {
      const suites = arg
        .slice('--only='.length)
        .split(',')
        .map((suite) => suite.trim())
        .filter(Boolean);
      // Target ids are also accepted so `--city2 --only=city2-street-warm` can
      // narrow the comparison without adding a second selector.
      const unknown = suites.filter(
        (suite) => !['production', 'c2', 'city2'].includes(suite) && !/^(production|c2|city2)-/.test(suite),
      );
      if (unknown.length > 0) {
        usageError(`--only accepts production, c2, city2, or a target id, got "${unknown.join(',')}"`);
      }
      options.only = suites;
    } else if (arg.startsWith('--out=')) {
      options.out = arg.slice('--out='.length);
      if (options.out === '') usageError('--out needs a directory');
    } else if (arg.startsWith('--samples=')) {
      options.samples = parsePositiveInt(arg.slice('--samples='.length), '--samples');
    } else if (arg.startsWith('--repeats=')) {
      options.repeats = parsePositiveInt(arg.slice('--repeats='.length), '--repeats');
    } else if (arg.startsWith('--pairs=')) {
      options.pairs = parsePositiveInt(arg.slice('--pairs='.length), '--pairs');
      options.pairsExplicit = true;
    } else if (arg.startsWith('--url=')) {
      options.url = arg.slice('--url='.length);
      if (options.url === '') usageError('--url needs a server URL');
      // A directory base keeps `new URL('slice.html', base)` inside the app.
      if (!options.url.endsWith('/')) options.url += '/';
    } else usageError(`unknown argument "${arg}"`);
  }
  if (options.city2 && (options.pair || options.matrix || options.probes)) {
    usageError('--city2 is its own comparison; it cannot be combined with --pair, --matrix, or --probes');
  }
  // The water comparison is a release-only URL A/B; anything else would make the
  // two sides differ by more than the water flag.
  if (options.city2Water && (options.city2 || options.pair || options.matrix || options.probes || options.profile)) {
    usageError(
      '--city2-water is its own comparison; it cannot be combined with --city2, --pair, --matrix, --probes, or --profile',
    );
  }
  // The City2 comparisons are three interleaved pairs unless --pairs is explicit.
  if ((options.city2 || options.city2Water) && !options.pairsExplicit) options.pairs = 3;
  return options;
}

/** Chromium/Gpu process census via `ps`; %CPU is the process-lifetime average `ps` reports. */
function processCensus() {
  let chromiumProcesses = 0;
  let busyChromiumProcessesAll = 0;
  try {
    const out = execFileSync('ps', ['-eo', 'pcpu,comm'], { encoding: 'utf8' });
    for (const line of out.split('\n').slice(1)) {
      const match = line.trim().match(/^([\d.]+)\s+(.+)$/);
      if (match === null || !/chrom/i.test(match[2])) continue;
      chromiumProcesses += 1;
      if (Number(match[1]) >= 100) busyChromiumProcessesAll += 1;
    }
  } catch {
    // `ps` unavailable: record the absence rather than guessing.
  }
  const loads = loadavg().map((value) => Number(value.toFixed(2)));
  return {
    cpuCount: cpus().length,
    loadavg: loads,
    chromiumProcesses,
    // Includes this harness's own browser tree (excluded only when checked before launch).
    busyChromiumProcessesAll,
    quiet: busyChromiumProcessesAll === 0 && (loads[0] ?? Number.POSITIVE_INFINITY) < QUIET_LOADAVG,
  };
}

/** Waits for a host with no other chromium capture above 100% CPU, in 20 s polls, up to 4 min. */
async function waitForQuietHost() {
  const started = Date.now();
  let census = processCensus();
  while (!census.quiet && Date.now() - started < QUIET_WAIT_MS) {
    console.error(
      `production-perf: host busy (loadavg ${census.loadavg[0]}, ${census.busyChromiumProcessesAll} chromium process(es) >= 100% CPU); waiting ${
        QUIET_POLL_MS / 1000
      }s`,
    );
    await new Promise((resolve) => setTimeout(resolve, QUIET_POLL_MS));
    census = processCensus();
  }
  return { ...census, waitedSeconds: Math.round((Date.now() - started) / 1000) };
}

/** Every `.ts` file under `src/render`, sorted, so the hash set is stable. */
function renderSourceFiles() {
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.ts')) files.push(relative(ROOT, full));
    }
  };
  walk(join(ROOT, 'src/render'));
  return files.sort();
}

/** Pins the measured scene: git HEAD, dirty state, and content hashes of `src/render`. */
function sourceProvenance() {
  const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  const head = git(['rev-parse', 'HEAD']);
  const status = git(['status', '--porcelain', '--', 'src/render']);
  const files = renderSourceFiles().map((file) => {
    const bytes = readFileSync(join(ROOT, file));
    return { file, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  });
  return {
    head,
    dirty: status !== '',
    gitStatus: status === '' ? 'clean for src/render' : status.split('\n'),
    files,
  };
}

/**
 * Installed with `context.addInitScript`, before any page script. Chains an
 * earlier hook (a devtools extension's) and registers apps from Engine 2.23.
 * Standalone on purpose: Playwright serializes this function into the page.
 */
function installInspectorHook() {
  const key = Symbol.for('playcanvas.inspector');
  const previous = globalThis[key];
  const apps = (globalThis.__playcanvasApps ??= new Map());
  if (!previous?.playcanvasApps) {
    globalThis[key] = {
      playcanvasApps: apps,
      register(app, info) {
        apps.set(app, info);
        previous?.register?.(app, info);
      },
      unregister(app) {
        apps.delete(app);
        previous?.unregister?.(app);
      },
    };
  }
}

/** Resolves after `ms` of rendered frames, starting on the next frame. */
function settleForMs(ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => (now - start >= ms ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
}

/**
 * Samples consecutive rAF intervals: `warmupFrames` discarded then `sampleFrames`
 * kept. Returns every interval; the caller slices the warm-up off.
 */
function sampleIntervals({ warmupFrames, sampleFrames }) {
  return new Promise((resolve) => {
    const all = [];
    let previous = null;
    const step = (now) => {
      if (previous !== null) {
        all.push(now - previous);
        if (all.length >= warmupFrames + sampleFrames) {
          resolve(all);
          return;
        }
      }
      previous = now;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/** One more rendered frame, so the engine stats read after the sample are from a full frame. */
function nextRenderedFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** Page state read before sampling: device identity, renderer, viewport, visibility. */
function readPageState() {
  const canvas = document.querySelector('canvas#city') ?? document.querySelector('canvas');
  const place = globalThis.nocityPlace ?? null;
  const slice = globalThis.nocitySlice ?? null;
  const city2 = globalThis.nocityCity2 ?? null;
  let vendor = null;
  let renderer = null;
  let glVersion = null;
  try {
    const gl = canvas?.getContext('webgl2');
    if (gl) {
      glVersion = gl.getParameter(gl.VERSION) ?? null;
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      if (debug) {
        vendor = gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) ?? null;
        renderer = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) ?? null;
      } else {
        vendor = gl.getParameter(gl.VENDOR) ?? null;
        renderer = gl.getParameter(gl.RENDERER) ?? null;
      }
    }
  } catch {
    // Leave the renderer unknown: the guard then fails the run instead of guessing.
  }
  const city2State =
    city2 === null
      ? null
      : {
          ready: city2.ready,
          source: city2.source,
          deviceType: city2.deviceType,
          cameraState: city2.cameraState(),
          preset: city2.preset(),
          renderSettings: city2.renderSettings(),
          clearance: city2.clearance(),
        };
  return {
    deviceType: place?.deviceType ?? slice?.deviceType ?? city2?.deviceType ?? 'unknown',
    renderer,
    vendor,
    glVersion,
    visibility: document.visibilityState,
    viewport: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      canvasWidth: canvas?.width ?? null,
      canvasHeight: canvas?.height ?? null,
    },
    placeReady: place?.ready ?? null,
    sliceSceneReady: slice?.sceneReady ?? null,
    renderedFrames: slice?.renderedFrames ?? null,
    city2: city2State,
  };
}

/** Page state read after sampling: the pose actually rendered and the frame counter. */
function readAfterState() {
  const place = globalThis.nocityPlace ?? null;
  const slice = globalThis.nocitySlice ?? null;
  const city2 = globalThis.nocityCity2 ?? null;
  return {
    visibility: document.visibilityState,
    place:
      place === null
        ? null
        : {
            ready: place.ready,
            cameraState: place.cameraState() ?? null,
            anchors: place.anchors(),
          },
    slice:
      slice === null
        ? null
        : {
            sceneReady: slice.sceneReady,
            renderedFrames: slice.renderedFrames,
            approach: slice.approach,
            light: slice.light,
            view: slice.view,
            deviceType: slice.deviceType,
          },
    city2:
      city2 === null
        ? null
        : {
            ready: city2.ready,
            source: city2.source,
            deviceType: city2.deviceType,
            cameraState: city2.cameraState(),
            preset: city2.preset(),
            renderSettings: city2.renderSettings(),
            clearance: city2.clearance(),
          },
  };
}

/**
 * Engine stats through `globalThis.__playcanvasApps`: plain values only, null
 * where the release build does not populate a field (never synthesized).
 */
function readEngineStats() {
  const apps = globalThis.__playcanvasApps;
  if (!apps || apps.size === 0) {
    return { hook: null, reason: 'no PlayCanvas app in globalThis.__playcanvasApps' };
  }
  const app = [...apps.keys()][0];
  if (!app) return { hook: null, reason: 'the app registry contained no app' };

  const numberOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const stats = app.stats;
  const draws = stats?.drawCalls ?? null;
  const frame = stats?.frame ?? null;

  // Non-directional lights only: the sun belongs to the Stage, not the light budget.
  const lightComponents = app.root.findComponents('light').filter((light) => light.type !== 'directional');
  let enabledLights = 0;
  for (const light of lightComponents) {
    if (light.enabled && light.intensity > 0) enabledLights += 1;
  }

  let meshInstances = 0;
  let visibleMeshInstances = 0;
  // `layerList` holds the opaque and transparent part of the same Layer, so a
  // layer appears twice with the same `meshInstances`; count each layer once.
  const seenLayers = new Set();
  for (const layer of app.scene.layers.layerList) {
    if (seenLayers.has(layer)) continue;
    seenLayers.add(layer);
    const list = layer.meshInstances;
    if (!list) continue;
    for (const instance of list) {
      meshInstances += 1;
      if (layer.enabled && instance.visible !== false) visibleMeshInstances += 1;
    }
  }

  const gpu = stats?.gpu;
  let gpuPasses = null;
  if (gpu instanceof Map) {
    gpuPasses = {};
    for (const [pass, time] of gpu) {
      if (typeof time === 'number' && Number.isFinite(time)) gpuPasses[pass] = Number(time.toFixed(2));
    }
  }

  const batcherStats = stats?.batcher;
  const batcher =
    batcherStats && typeof batcherStats === 'object'
      ? {
          createTime: numberOrNull(batcherStats.createTime),
          updateLastFrameTime: numberOrNull(batcherStats.updateLastFrameTime),
        }
      : null;

  return {
    hook: true,
    appCount: apps.size,
    drawCalls: {
      forward: numberOrNull(draws?.forward),
      shadow: numberOrNull(draws?.shadow),
      total: numberOrNull(draws?.total),
    },
    frame: {
      ms: numberOrNull(frame?.ms),
      fps: numberOrNull(frame?.fps),
      forwardTime: numberOrNull(frame?.forwardTime),
      shadowMapTime: numberOrNull(frame?.shadowMapTime),
      cullTime: numberOrNull(frame?.cullTime),
      lightClustersTime: numberOrNull(frame?.lightClustersTime),
      materials: numberOrNull(frame?.materials),
      shaders: numberOrNull(frame?.shaders),
      shadowMapUpdates: numberOrNull(frame?.shadowMapUpdates),
      primitives: numberOrNull(frame?.primitives),
      updateTime: numberOrNull(frame?.updateTime),
      renderTime: numberOrNull(frame?.renderTime),
    },
    gpuFrameTime: numberOrNull(stats?.gpuFrameTime),
    vramTotalBytes: numberOrNull(stats?.vramTotalBytes),
    lights: { total: lightComponents.length, enabled: enabledLights },
    meshInstances: { total: meshInstances, visible: visibleMeshInstances },
    gpuPasses,
    batcher,
  };
}

/**
 * Submitted-geometry census at sample end: what the visible frame actually asks
 * the GPU to draw, and how the render components are batched. Plain values only.
 */
function readGeometryCensus() {
  const apps = globalThis.__playcanvasApps;
  if (!apps || apps.size === 0) return { hook: null, reason: 'no PlayCanvas app in globalThis.__playcanvasApps' };
  const app = [...apps.keys()][0];
  if (!app) return { hook: null, reason: 'the app registry contained no app' };

  const layers = [];
  const byMaterial = new Map();
  let visibleInstances = 0;
  let submittedTriangles = 0;

  // One Layer can appear twice (opaque and transparent parts); count it once.
  const seenLayers = new Set();
  for (const layer of app.scene.layers.layerList) {
    if (seenLayers.has(layer)) continue;
    seenLayers.add(layer);
    const list = layer.meshInstances;
    if (!list) continue;
    let layerVisible = 0;
    for (const instance of list) {
      if (!layer.enabled || instance.visible === false) continue;
      layerVisible += 1;
      visibleInstances += 1;
      const mesh = instance.mesh;
      if (mesh && Array.isArray(mesh.primitive)) {
        for (const primitive of mesh.primitive) {
          if (typeof primitive?.count === 'number') submittedTriangles += primitive.count / 3;
        }
      }
      const material = instance.material;
      const key = material ? material.name || String(material.id) : '(none)';
      byMaterial.set(key, (byMaterial.get(key) ?? 0) + 1);
    }
    layers.push({ name: layer.name, instances: list.length, visible: layerVisible, enabled: layer.enabled });
  }

  const topMaterials = [...byMaterial.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([name, count]) => ({ name, count }));

  const renderComponents = app.root.findComponents('render');
  let batched = 0;
  let loose = 0;
  const batchGroups = new Set();
  const loosePrefixes = new Map();
  for (const component of renderComponents) {
    const group = component.batchGroupId;
    if (typeof group === 'number' && group >= 0) {
      batched += 1;
      batchGroups.add(group);
    } else {
      loose += 1;
      const rawName = component.entity?.name ?? '';
      const prefix = rawName.replace(/[\s0-9:_.-]+$/, '') || '(unnamed)';
      loosePrefixes.set(prefix, (loosePrefixes.get(prefix) ?? 0) + 1);
    }
  }
  const topLoosePrefixes = [...loosePrefixes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([prefix, count]) => ({ prefix, count }));

  const batcherStats = app.stats?.batcher ?? null;

  return {
    hook: true,
    visibleInstances,
    submittedTriangles: Math.round(submittedTriangles),
    layers,
    topMaterials,
    renderComponents: {
      total: renderComponents.length,
      batched,
      loose,
      distinctBatchGroups: batchGroups.size,
    },
    topLoosePrefixes,
    batcher:
      batcherStats === null
        ? null
        : {
            createTime: typeof batcherStats.createTime === 'number' ? Number(batcherStats.createTime.toFixed(2)) : null,
            updateLastFrameTime:
              typeof batcherStats.updateLastFrameTime === 'number'
                ? Number(batcherStats.updateLastFrameTime.toFixed(2))
                : null,
          },
  };
}

/**
 * Probe: keep the 6 non-directional lights nearest the camera target enabled,
 * disable the rest. Diagnostic only; the page is closed after the run.
 */
async function applyLightProbe() {
  const id = 'probe-lights-6';
  const apps = globalThis.__playcanvasApps;
  if (!apps || apps.size === 0) return { id, status: 'unsupported', reason: 'no PlayCanvas app' };
  const app = [...apps.keys()][0];
  if (!app) return { id, status: 'unsupported', reason: 'empty app registry' };

  const lights = app.root
    .findComponents('light')
    .filter((light) => light.type !== 'directional' && light.enabled && light.intensity > 0);
  if (lights.length <= 6) {
    return {
      id,
      status: 'applied',
      disabled: 0,
      kept: lights.length,
      lightsReverted: false,
      revertedLights: [],
      note: 'already at or below 6 enabled lights',
    };
  }

  const cameras = app.root.findComponents('camera');
  const camera = cameras.find((candidate) => candidate.enabled) ?? cameras[0];
  const state = globalThis.nocityPlace?.cameraState?.() ?? null;
  let target = state?.target ?? null;
  if (!target && camera?.entity) {
    const position = camera.entity.getPosition();
    const forward = camera.entity.forward;
    target = [position.x + forward.x * 20, position.y + forward.y * 20, position.z + forward.z * 20];
  }
  if (!target) return { id, status: 'unsupported', reason: 'no camera target' };

  const distanceSq = (light) => {
    const position = light.entity.getPosition();
    const dx = position.x - target[0];
    const dy = position.y - target[1];
    const dz = position.z - target[2];
    return dx * dx + dy * dy + dz * dz;
  };

  const sorted = lights
    .map((light) => ({ light, distanceSq: distanceSq(light) }))
    .sort((a, b) => a.distanceSq - b.distanceSq);
  const disabledLights = sorted.slice(6).map((entry) => entry.light);
  let disabled = 0;
  for (const light of disabledLights) {
    light.enabled = false;
    disabled += 1;
  }

  // One rendered frame, then re-read: the Stage lamp pool may re-enable a light.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const revertedLights = disabledLights
    .filter((light) => light.enabled)
    .map((light) => ({ enabled: light.enabled, intensity: light.intensity }));

  return {
    id,
    status: 'applied',
    disabled,
    kept: Math.min(6, lights.length),
    target,
    keptDistances: sorted.slice(0, 6).map((entry) => Number(Math.sqrt(entry.distanceSq).toFixed(2))),
    lightsReverted: revertedLights.length > 0,
    revertedLights,
  };
}

/**
 * Probe: force the sun shadow map to 1024 and this-frame updates. `1` is the
 * engine's SHADOWUPDATE_THISFRAME value (the constant is not exposed through the
 * component). Unsupported if the light rejects the assignment.
 */ function applyShadowProbe() {
  const id = 'probe-shadow-1024';
  const apps = globalThis.__playcanvasApps;
  if (!apps || apps.size === 0) return { id, status: 'unsupported', reason: 'no PlayCanvas app' };
  const app = [...apps.keys()][0];
  if (!app) return { id, status: 'unsupported', reason: 'empty app registry' };

  const sun = app.root.findComponents('light').find((light) => light.type === 'directional');
  if (!sun) return { id, status: 'unsupported', reason: 'no directional light' };

  try {
    const before = { shadowResolution: sun.shadowResolution, shadowUpdateMode: sun.shadowUpdateMode };
    sun.shadowResolution = 1024;
    sun.shadowUpdateMode = 1;
    return {
      id,
      status: 'applied',
      before,
      after: { shadowResolution: sun.shadowResolution, shadowUpdateMode: sun.shadowUpdateMode },
    };
  } catch (error) {
    return { id, status: 'unsupported', reason: String(error?.message ?? error) };
  }
}

/**
 * Probe: apply the `target45Preset` knobs at runtime. `camera.camera.framePasses`
 * holds `FramePassCameraFrame` wrappers, not the CameraFrame itself: the frame is
 * `pass.cameraFrame` (or, defensively, a pass that already looks like a frame).
 * Sets fog 0.35 / 8 steps / no local omni, SSAO `'none'`, keeps TAA (0.75), bloom
 * and sun shadows untouched, keeps the 8 nearest enabled non-directional lights
 * (C2 already has 6, so nothing is disabled there), waits one rendered frame and
 * re-reads the state to prove it stuck. Returns the applied and previous values;
 * unsupported with a reason if the pass is missing or an assignment throws.
 */
async function applyTarget45Probe() {
  const id = 'probe-target45';
  const apps = globalThis.__playcanvasApps;
  if (!apps || apps.size === 0) return { id, status: 'unsupported', reason: 'no PlayCanvas app' };
  const app = [...apps.keys()][0];
  if (!app) return { id, status: 'unsupported', reason: 'empty app registry' };

  const cameras = app.root.findComponents('camera');
  const camera = cameras.find((candidate) => candidate.enabled) ?? cameras[0];
  const passes = camera?.camera?.framePasses ?? [];

  // `FramePassCameraFrame` wraps the real frame as `pass.cameraFrame`; a plain
  // pass is only accepted if it already carries the CameraFrame properties.
  let frame = null;
  for (const pass of passes) {
    for (const candidate of [pass?.cameraFrame, pass]) {
      if (candidate && 'volumetricFog' in candidate && 'ssao' in candidate && 'taa' in candidate) {
        frame = candidate;
        break;
      }
    }
    if (frame !== null) break;
  }
  if (frame === null) {
    return { id, status: 'unsupported', reason: 'CameraFrame not found in camera.camera.framePasses' };
  }

  const readFrameState = () => ({
    fog: {
      scale: frame.volumetricFog.scale,
      steps: frame.volumetricFog.steps,
      localOmniLights: frame.volumetricFog.localOmniLights,
    },
    ssao: { type: frame.ssao.type },
    taa: { enabled: frame.taa.enabled, renderScale: frame.rendering?.renderTargetScale ?? null },
    bloom: { intensity: frame.bloom?.intensity ?? null },
    shadows: { shadowResolution: sun ? sun.shadowResolution : null },
  });

  const sun = app.root.findComponents('light').find((light) => light.type === 'directional');
  const before = readFrameState();

  // Plan the light budget before touching the frame: the 8 nearest enabled
  // non-directional lights to the camera target. C2 has 6 enabled and is left as is.
  const lights = app.root
    .findComponents('light')
    .filter((light) => light.type !== 'directional' && light.enabled && light.intensity > 0);
  const keptLights = Math.min(8, lights.length);
  let target = null;
  let toDisable = [];
  if (lights.length > 8) {
    const state = globalThis.nocityPlace?.cameraState?.() ?? null;
    target = state?.target ?? null;
    if (!target && camera?.entity) {
      const position = camera.entity.getPosition();
      const forward = camera.entity.forward;
      target = [position.x + forward.x * 20, position.y + forward.y * 20, position.z + forward.z * 20];
    }
    if (target === null) {
      return {
        id,
        status: 'unsupported',
        framePassFound: true,
        reason: 'no camera target for the light selection',
        before,
      };
    }
    const distanceSq = (light) => {
      const position = light.entity.getPosition();
      const dx = position.x - target[0];
      const dy = position.y - target[1];
      const dz = position.z - target[2];
      return dx * dx + dy * dy + dz * dz;
    };
    toDisable = lights
      .map((light) => ({ light, distanceSq: distanceSq(light) }))
      .sort((a, b) => a.distanceSq - b.distanceSq)
      .slice(8)
      .map((entry) => entry.light);
  }

  try {
    frame.volumetricFog.scale = 0.35;
    frame.volumetricFog.steps = 8;
    frame.volumetricFog.localOmniLights = false;
    // SSAOTYPE_NONE is the string 'none' in this engine.
    frame.ssao.type = 'none';
    frame.update();
  } catch (error) {
    try {
      frame.volumetricFog.scale = before.fog.scale;
      frame.volumetricFog.steps = before.fog.steps;
      frame.volumetricFog.localOmniLights = before.fog.localOmniLights;
      frame.ssao.type = before.ssao.type;
      frame.update();
    } catch {
      // Best-effort revert; the page is closed after the run either way.
    }
    return {
      id,
      status: 'unsupported',
      framePassFound: true,
      reason: String(error?.message ?? error),
      before,
    };
  }

  let disabledLights = 0;
  for (const light of toDisable) {
    light.enabled = false;
    disabledLights += 1;
  }

  // One rendered frame, then prove the knobs (and the disabled lights) stuck.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const after = readFrameState();
  const revertedLights = toDisable
    .filter((light) => light.enabled)
    .map((light) => ({ enabled: light.enabled, intensity: light.intensity }));

  return {
    id,
    status: 'applied',
    framePassFound: true,
    fog: after.fog,
    ssao: after.ssao,
    keptLights,
    disabledLights,
    target,
    lightsReverted: revertedLights.length > 0,
    revertedLights,
    before,
    after,
  };
}

/** Waits for the target's readiness contract; production then applies its camera anchor. */
async function waitForReady(page, target) {
  if (target.readiness === 'city2') {
    await page.waitForFunction(() => globalThis.nocityCity2?.ready === true, null, {
      timeout: READY_TIMEOUT,
      polling: 100,
    });
    if (target.anchor !== null) {
      // The anchor is runtime state, not a URL parameter; `show` awaits one frame.
      await page.evaluate((anchor) => globalThis.nocityCity2.show(anchor), target.anchor);
      await page.evaluate(nextRenderedFrame);
    }
    return;
  }
  if (target.readiness === 'place') {
    await page.waitForFunction(() => globalThis.nocityPlace?.ready === true, null, {
      timeout: READY_TIMEOUT,
      polling: 100,
    });
    if (target.anchor !== null) {
      await page.evaluate((anchor) => globalThis.nocityPlace.show(anchor), target.anchor);
      // `show` awaits one rendered frame; one more proves the pose reached the screen.
      await page.evaluate(nextRenderedFrame);
    }
    return;
  }
  await page.waitForFunction(
    () => globalThis.nocitySlice?.sceneReady === true && globalThis.nocitySlice.renderedFrames >= 2,
    null,
    { timeout: READY_TIMEOUT, polling: 50 },
  );
}

function deviceProblems(pageState) {
  const problems = [];
  if (pageState.deviceType !== 'webgl2') problems.push(`deviceType "${pageState.deviceType}" is not webgl2`);
  if (pageState.renderer === null || !pageState.renderer.includes(GUARD_RENDERER)) {
    problems.push(
      `renderer "${pageState.renderer ?? 'unknown'}" does not contain "${GUARD_RENDERER}" (SwiftShader or wrong GPU)`,
    );
  }
  return problems;
}

function buildProblems(build, expectedBuild) {
  return build === expectedBuild ? [] : [`PlayCanvas build is "${build}", expected "${expectedBuild}"`];
}

/**
 * Requirement 5.8 needs the live render settings, not just the flag: compare the
 * `window.nocityCity2` snapshot with the preset the URL asked for. `null` means
 * the shipped configuration. Only the knobs the preview preset owns are checked;
 * TAA/bloom/shadows parity is checked across each pair.
 */
function city2SettingsProblems(city2State, presetId) {
  if (city2State === null || city2State === undefined) return ['window.nocityCity2 is missing'];
  const problems = [];
  if (city2State.ready !== true) problems.push('window.nocityCity2.ready is not true');
  if (city2State.source !== 'production') problems.push(`source "${city2State.source}" is not production`);
  const settings = city2State.renderSettings;
  if (settings === null || settings === undefined) {
    return [...problems, 'window.nocityCity2.renderSettings() returned null'];
  }
  const expected = presetId === 'target45' ? target45Preset : shippedProductionPreset;
  if (settings.realLights !== expected.realLights) {
    problems.push(`realLights ${settings.realLights} != expected ${expected.realLights}`);
  }
  const fog = settings.volumetricFog;
  if (fog === undefined || fog === null) {
    problems.push('volumetricFog settings are missing');
  } else {
    if (fog.enabled !== expected.volumetricFog.enabled)
      problems.push(`fog.enabled ${fog.enabled} != expected ${expected.volumetricFog.enabled}`);
    if (fog.scale !== expected.volumetricFog.scale)
      problems.push(`fog.scale ${fog.scale} != expected ${expected.volumetricFog.scale}`);
    if (fog.steps !== expected.volumetricFog.steps)
      problems.push(`fog.steps ${fog.steps} != expected ${expected.volumetricFog.steps}`);
    if (fog.localOmniLights !== expected.volumetricFog.localOmniLights) {
      problems.push(`fog.localOmniLights ${fog.localOmniLights} != expected ${expected.volumetricFog.localOmniLights}`);
    }
  }
  if (settings.ssao?.type !== expected.ssao.type) {
    problems.push(`ssao.type "${settings.ssao?.type}" != expected "${expected.ssao.type}"`);
  }
  if (settings.ssao?.scale !== expected.ssao.scale) {
    problems.push(`ssao.scale ${settings.ssao?.scale} != expected ${expected.ssao.scale}`);
  }
  if (presetId === null) {
    if (city2State.preset !== null) problems.push('preset() is not null on an unflagged run');
  } else {
    if (city2State.preset?.id !== presetId) {
      problems.push(`preset() id "${city2State.preset?.id}" != "${presetId}"`);
    } else if (JSON.stringify(city2State.preset.settings) !== JSON.stringify(settings)) {
      problems.push('preset().settings does not match renderSettings()');
    }
  }
  return problems;
}

/** Render settings the preview preset deliberately does not own; they must match across a pair. */
function sharedCity2Settings(settings) {
  if (settings === null || settings === undefined) return null;
  return { taa: settings.taa, bloom: settings.bloom, sunShadows: settings.sunShadows };
}

/** Same orbit pose within float serialization noise. */
function sameCameraPose(a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (!Array.isArray(a.target) || !Array.isArray(b.target)) return false;
  const close = (left, right) => Math.abs(left - right) <= 1e-6;
  return (
    a.target.every((value, index) => close(value, b.target[index])) &&
    close(a.yaw, b.yaw) &&
    close(a.pitch, b.pitch) &&
    close(a.distance, b.distance)
  );
}

/** `?gpu` enables the profiler build's GPU pass timings; the flag is valueless. */
function withGpu(url) {
  const parsed = new URL(url);
  parsed.searchParams.set('gpu', '');
  return parsed.toString().replace(/(^|&)gpu=(?=&|$)/, '$1gpu');
}

/**
 * Applies the `?water=` flag to a City2 preview URL. `URLSearchParams` rewrites
 * the bare `?city2` as `city2=`, so the bare form is restored to keep the query
 * exactly like the one a person would open.
 */
function withWaterFlag(url, value) {
  const parsed = new URL(url);
  const params = parsed.searchParams;
  params.set('water', value);
  parsed.search = params.toString().replace(/(^|&)city2=(?=&|$)/, '$1city2');
  return parsed.toString();
}

const round2 = (value) => Number(value.toFixed(2));
const round4 = (value) => Number(value.toFixed(4));

function roundSummary(summary) {
  return {
    median: round2(summary.median),
    p95: round2(summary.p95),
    mean: round2(summary.mean),
    min: round2(summary.min),
    max: round2(summary.max),
  };
}

/**
 * Measures one target (optionally under one A/B variant and repeat) with a fresh
 * page per attempt. Returns the complete JSON entry; never throws for a run
 * failure, so the caller can always write the partial evidence file.
 */
async function runOne(context, plan, options, base) {
  const { target, variant, repeat, water } = plan;
  const id = [target.id, variant === null ? null : variant.id, water === undefined ? null : water.id, `r${repeat}`]
    .filter(Boolean)
    .join('·');
  const baseUrl = target.url(base, variant ?? undefined);
  const flaggedUrl = water === undefined ? baseUrl : withWaterFlag(baseUrl, water.value);
  const url = options.profile ? withGpu(flaggedUrl) : flaggedUrl;
  const expectedBuild = options.profile ? 'profiler' : 'release';
  const entry = {
    id,
    target: target.id,
    suite: target.suite,
    label:
      variant !== null
        ? `${target.label} · ${variant.label}`
        : water !== undefined
          ? `${target.label} · ${water.label}`
          : target.label,
    anchor: target.anchor,
    variant: variant === null ? null : variant.id,
    variantLabel: variant === null ? null : variant.label,
    variantPreset: variant?.preset ?? null,
    water: water === undefined ? null : water.id,
    waterFlag: water === undefined ? null : water.value,
    probe: plan.probe ?? null,
    pair: plan.pair ?? null,
    profile: options.profile,
    repeat,
    url,
    urlQuery: new URL(url).search,
    status: 'failed',
    attempts: 0,
    warnings: [],
  };
  let kept = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    entry.attempts = attempt;
    entry.startedAt = new Date().toISOString();
    entry.loadBefore = processCensus();
    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: READY_TIMEOUT });
      await waitForReady(page, target);

      const pageState = await page.evaluate(readPageState);
      entry.pageState = pageState;
      entry.deviceType = pageState.deviceType;
      entry.renderer = pageState.renderer;
      entry.vendor = pageState.vendor;
      entry.glVersion = pageState.glVersion;
      const earlyProblems = deviceProblems(pageState);
      if (earlyProblems.length > 0) {
        entry.status = 'invalid';
        entry.error = earlyProblems.join('; ');
        break;
      }
      if (target.suite === 'city2') {
        const city2Problems = city2SettingsProblems(pageState.city2, variant?.preset ?? null);
        if (city2Problems.length > 0) {
          entry.status = 'invalid';
          entry.error = city2Problems.join('; ');
          break;
        }
      }

      if (plan.probe === 'lights-6' || plan.probe === 'shadow-1024' || plan.probe === 'target45') {
        const probeFn =
          plan.probe === 'lights-6'
            ? applyLightProbe
            : plan.probe === 'shadow-1024'
              ? applyShadowProbe
              : applyTarget45Probe;
        entry.probeResult = await page.evaluate(probeFn);
        if (entry.probeResult.status !== 'applied') {
          entry.warnings.push(`probe ${plan.probe} unsupported: ${entry.probeResult.reason ?? 'unknown'}`);
        }
        // The 500 ms probe settle is covered by the regular SETTLE_MS below.
      }

      await page.evaluate(settleForMs, SETTLE_MS);
      const intervals = await page.evaluate(sampleIntervals, {
        warmupFrames: WARMUP_FRAMES,
        sampleFrames: options.samples,
      });
      entry.warmup = { frames: WARMUP_FRAMES, discarded: intervals.slice(0, WARMUP_FRAMES) };
      const candidate = intervals.slice(WARMUP_FRAMES);
      if (candidate.length !== options.samples) {
        entry.error = `kept ${candidate.length} intervals, expected ${options.samples}`;
        continue;
      }
      kept = candidate;

      await page.evaluate(nextRenderedFrame);
      entry.build = await pageBuild(page);
      entry.engine = await page.evaluate(readEngineStats);
      if (entry.probeResult !== null && entry.probeResult !== undefined) {
        // Keep the frame's shadow evidence next to the probe: THISFRAME probes must show a per-frame shadow pass.
        entry.probeResult.engineShadow = {
          shadowMapTime: entry.engine?.frame?.shadowMapTime ?? null,
          shadowMapUpdates: entry.engine?.frame?.shadowMapUpdates ?? null,
          drawCalls: entry.engine?.drawCalls?.total ?? null,
        };
      }
      entry.geometry = await page.evaluate(readGeometryCensus);
      entry.after = await page.evaluate(readAfterState);

      const afterCity2Problems =
        target.suite === 'city2' ? city2SettingsProblems(entry.after.city2, variant?.preset ?? null) : [];
      const problems = [
        ...deviceProblems(pageState),
        ...buildProblems(entry.build, expectedBuild),
        ...afterCity2Problems,
      ];
      if (problems.length > 0) {
        entry.status = 'invalid';
        entry.error = problems.join('; ');
        break;
      }
      if (entry.engine.hook !== true) {
        entry.warnings.push(`engine stats unavailable: ${entry.engine.reason ?? 'hook absent'}`);
      }
      // The release build does not call stats.updateDetailed() and has no GPU profiler.
      entry.engine.perPassTimings = entry.build !== 'release';
      entry.status = 'ok';
      delete entry.error;
      break;
    } catch (error) {
      entry.error = String(error?.message ?? error);
      if (attempt < MAX_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 1200));
    } finally {
      await page.close().catch(() => {});
      entry.loadAfter = processCensus();
      entry.finishedAt = new Date().toISOString();
    }
  }

  if (entry.status === 'ok' && kept !== null) {
    const summary = summarizeIntervals(kept);
    const hitches = hitchCount(kept, PRODUCTION_BUDGET.hitchMs);
    const missRate = vsyncMissRate(kept, PRODUCTION_BUDGET.frameMs);
    const pacing = classifyPacing({ ...summary, hitches, vsyncMissRate: missRate }, summary.count);
    entry.intervalsMs = kept;
    entry.summary = {
      ms: roundSummary(summary.ms),
      fps: roundSummary(summary.fps),
      count: summary.count,
      totalMs: round2(summary.totalMs),
      hitches,
      hitchesPerSample: PRODUCTION_BUDGET.hitchesPerSample,
      vsyncMissRate: round4(missRate),
      framesAtOrBelowP95Ms: framesAtOrBelow(kept, PRODUCTION_BUDGET.p95Ms),
      verdict: pacing.verdict,
      reasons: pacing.reasons,
    };
  }

  return entry;
}

/** One schedule entry per page load, in execution order. */
function buildSchedule(options) {
  // `--city2-water` is its own comparison set: `&water=off` alternates with
  // `&water=reflect` for the same target, so host drift hits both sides.
  if (options.city2Water) {
    const waterTargets = CITY2_TARGETS.filter(
      (target) => options.only === null || options.only.includes('city2') || options.only.includes(target.id),
    );
    if (waterTargets.length === 0) throw new Error('--city2-water --only selected no city2 target');
    const schedule = [];
    for (const target of waterTargets) {
      for (let pair = 1; pair <= options.pairs; pair++) {
        schedule.push({ target, variant: null, water: WATER_OFF, repeat: pair, pair });
        schedule.push({ target, variant: null, water: WATER_REFLECT, repeat: pair, pair });
      }
    }
    return schedule;
  }

  // `--city2` is its own comparison set. Each target alternates the unflagged
  // page with the URL-selected preset, so host drift hits both sides of a pair.
  if (options.city2) {
    const city2Targets = CITY2_TARGETS.filter(
      (target) => options.only === null || options.only.includes('city2') || options.only.includes(target.id),
    );
    if (city2Targets.length === 0) throw new Error('--city2 --only selected no city2 target');
    const schedule = [];
    for (const target of city2Targets) {
      for (let pair = 1; pair <= options.pairs; pair++) {
        schedule.push({ target, variant: null, repeat: pair, pair });
        schedule.push({ target, variant: CITY2_PRESET_VARIANT, repeat: pair, pair });
      }
    }
    return schedule;
  }

  const targets = PRODUCTION_TARGETS.filter((target) => options.only === null || options.only.includes(target.suite));
  const byId = new Map(targets.map((target) => [target.id, target]));

  // --pair is its own focused run set: baseline, probe-target45, repeated.
  if (options.pair) {
    const schedule = [];
    for (const id of ['production-street', 'c2-warm']) {
      const target = byId.get(id);
      if (target === undefined) continue;
      for (let pair = 1; pair <= options.pairs; pair++) {
        schedule.push({ target, variant: null, repeat: pair, pair });
        schedule.push({ target, variant: TARGET45_PROBE_VARIANT, probe: 'target45', repeat: pair, pair });
      }
    }
    if (!schedule.some((entry) => entry.probe)) throw new Error('--pair scheduled no probe runs');
    return schedule;
  }

  const schedule = [];
  for (const target of targets) {
    for (let repeat = 1; repeat <= options.repeats; repeat++) schedule.push({ target, variant: null, repeat });
  }
  if (options.matrix) {
    for (const target of targets) {
      if (!MATRIX_TARGET_IDS.includes(target.id)) continue;
      for (const variant of variantsForTarget(target)) {
        for (let repeat = 1; repeat <= options.repeats; repeat++) schedule.push({ target, variant, repeat });
      }
    }
  }

  // Probes are independent of --matrix: the street-only diagnostics plus the
  // target45 preset on production street and c2-warm.
  if (options.probes) {
    const byId = new Map(targets.map((target) => [target.id, target]));
    const street = byId.get('production-street');
    if (street !== undefined) {
      for (const probe of STREET_PROBE_VARIANTS) {
        for (let repeat = 1; repeat <= options.repeats; repeat++) {
          schedule.push({ target: street, variant: probe, probe: probe.probe, repeat });
        }
      }
    }
    for (const target of [street, byId.get('c2-warm')]) {
      if (target === undefined) continue;
      for (let repeat = 1; repeat <= options.repeats; repeat++) {
        schedule.push({ target, variant: TARGET45_PROBE_VARIANT, probe: TARGET45_PROBE_VARIANT.probe, repeat });
      }
    }
  }
  return schedule;
}

function summarizeRuns(runs) {
  const verdicts = { 'stable-60': 0, 'stable-45': 0, unstable: 0, over: 0 };
  const lines = [];
  for (const run of runs) {
    if (run.status !== 'ok' || run.summary === undefined) continue;
    verdicts[run.summary.verdict] += 1;
    lines.push({
      id: run.id,
      target: run.target,
      anchor: run.anchor,
      variant: run.variant,
      probe: run.probe,
      probeStatus: run.probe ? (run.probeResult?.status ?? null) : null,
      count: run.summary.count,
      medianMs: run.summary.ms.median,
      p95Ms: run.summary.ms.p95,
      meanMs: run.summary.ms.mean,
      medianFps: run.summary.fps.median,
      p95Fps: run.summary.fps.p95,
      meanFps: run.summary.fps.mean,
      hitches: run.summary.hitches,
      vsyncMissRate: run.summary.vsyncMissRate,
      drawCalls: run.engine?.drawCalls?.total ?? null,
      submittedTriangles: run.geometry?.submittedTriangles ?? null,
      verdict: run.summary.verdict,
    });
  }
  return {
    planned: runs.length,
    ok: runs.filter((run) => run.status === 'ok').length,
    invalid: runs.filter((run) => run.status === 'invalid').length,
    failed: runs.filter((run) => run.status === 'failed').length,
    verdicts,
    lines,
  };
}

/**
 * Baseline-vs-probe comparison for the current batch: same target, same repeat,
 * unmodified baseline run. `deltaMs` is probe mean minus baseline mean.
 */
function summarizeProbes(runs) {
  const comparisons = [];
  const unsupported = [];
  for (const probe of runs) {
    if (probe.probe === null || probe.probe === undefined) continue;
    const probeStatus = probe.probeResult?.status ?? null;
    if (probe.status !== 'ok' || probe.summary === undefined || probeStatus !== 'applied') {
      unsupported.push({
        id: probe.id,
        target: probe.target,
        probe: probe.probe,
        repeat: probe.repeat,
        status: 'probe-unsupported',
        reason:
          probe.probeResult?.reason ??
          probe.error ??
          (probe.summary === undefined ? 'run failed before sampling' : `probe status "${probeStatus}"`),
      });
      continue;
    }
    const baseline = runs.find(
      (run) =>
        run.variant === null &&
        run.target === probe.target &&
        run.repeat === probe.repeat &&
        run.status === 'ok' &&
        run.summary !== undefined,
    );
    comparisons.push({
      id: probe.id,
      target: probe.target,
      probe: probe.probe,
      repeat: probe.repeat,
      baselineMeanMs: baseline === undefined ? null : baseline.summary.ms.mean,
      baselineMeanFps: baseline === undefined ? null : baseline.summary.fps.mean,
      probeMeanMs: probe.summary.ms.mean,
      probeMeanFps: probe.summary.fps.mean,
      deltaMs: baseline === undefined ? null : round2(probe.summary.ms.mean - baseline.summary.ms.mean),
      deltaFps: baseline === undefined ? null : round2(probe.summary.fps.mean - baseline.summary.fps.mean),
      applied: probe.probeResult ?? null,
    });
  }
  return comparisons.length === 0 && unsupported.length === 0 ? null : { comparisons, unsupported };
}

/** All batches of the file in startedAt order, for the aggregate top level. */
function allBatchesInOrder(report) {
  return Object.values(report.sections)
    .flatMap((section) => section.batches)
    .sort((a, b) => String(a.startedAt ?? '').localeCompare(String(b.startedAt ?? '')));
}

/** Merge every batch's probe comparison; each entry names the batch it came from. */
function mergeProbes(batches) {
  const comparisons = [];
  const unsupported = [];
  for (const batch of batches) {
    if (batch.probe === null || batch.probe === undefined) continue;
    comparisons.push(
      ...(batch.probe.comparisons ?? []).map((entry) => ({ ...entry, batchStartedAt: batch.startedAt })),
    );
    unsupported.push(
      ...(batch.probe.unsupported ?? []).map((entry) => ({ ...entry, batchStartedAt: batch.startedAt })),
    );
  }
  return comparisons.length === 0 && unsupported.length === 0 ? null : { comparisons, unsupported };
}

/** Merge every batch's paired A/B comparison; each pair entry names its batch. */
function mergePairs(batches) {
  const pairs = [];
  const summary = {};
  for (const batch of batches) {
    if (batch.pair === null || batch.pair === undefined) continue;
    for (const entry of batch.pair.pairs ?? []) pairs.push({ ...entry, batchStartedAt: batch.startedAt });
    for (const [target, value] of Object.entries(batch.pair.summary ?? {})) {
      (summary[target] ??= []).push({ ...value, batchStartedAt: batch.startedAt });
    }
  }
  return pairs.length === 0 ? null : { pairs, summary };
}

/** Aggregate batch results: any invalid wins, then any partial/running. */
function combineResults(batches) {
  const relevant = batches.filter((batch) => !(batch.result === 'running' && batch.runs.length === 0));
  if (relevant.length === 0) return 'running';
  if (relevant.some((batch) => batch.result === 'invalid')) return 'invalid';
  if (relevant.some((batch) => batch.result === 'partial' || batch.result === 'running')) return 'partial';
  return 'ok';
}

/** Middle value (mean of the two middles for an even count); null for an empty list. */
function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Paired A/B comparison for `--pair`: each probe-target45 run is matched with
 * the baseline run of the same target and pair index. A pair is only compared
 * when both runs completed and the probe was applied; otherwise it is listed
 * as not-compared with a reason and kept out of the medians.
 */
function summarizePairs(runs) {
  const pairs = [];
  for (const probe of runs) {
    if (probe.probe !== 'target45') continue;
    if (probe.pair === null || probe.pair === undefined) continue;
    const baseline = runs.find(
      (run) =>
        run.target === probe.target && run.pair === probe.pair && (run.pair ?? null) !== null && run.variant === null,
    );
    const applied = probe.probeResult?.status === 'applied';
    const usable =
      probe.status === 'ok' &&
      probe.summary !== undefined &&
      applied &&
      baseline !== undefined &&
      baseline.status === 'ok' &&
      baseline.summary !== undefined;
    pairs.push({
      target: probe.target,
      pair: probe.pair,
      status: usable ? 'compared' : 'not-compared',
      baselineId: baseline === undefined ? null : baseline.id,
      probeId: probe.id,
      baselineMeanMs: baseline?.summary?.ms.mean ?? null,
      probeMeanMs: probe.summary?.ms.mean ?? null,
      deltaMs: usable ? round2(probe.summary.ms.mean - baseline.summary.ms.mean) : null,
      baselineMedianMs: baseline?.summary?.ms.median ?? null,
      probeMedianMs: probe.summary?.ms.median ?? null,
      deltaMedianMs: usable ? round2(probe.summary.ms.median - baseline.summary.ms.median) : null,
      baselineLoad: baseline?.loadBefore ?? null,
      probeLoad: probe.loadBefore ?? null,
      reason: usable
        ? null
        : (probe.probeResult?.reason ?? probe.error ?? (applied ? 'baseline run unavailable' : 'probe not applied')),
    });
  }
  if (pairs.length === 0) return null;

  const summary = {};
  for (const target of new Set(pairs.map((entry) => entry.target))) {
    const compared = pairs.filter((entry) => entry.target === target && entry.status === 'compared');
    const deltas = compared.map((entry) => entry.deltaMs);
    const direction =
      deltas.length === 0
        ? 'none'
        : deltas.every((delta) => delta < 0)
          ? 'faster'
          : deltas.every((delta) => delta > 0)
            ? 'slower'
            : deltas.every((delta) => delta === 0)
              ? 'flat'
              : 'mixed';
    summary[target] = {
      pairs: compared.length,
      droppedPairs: pairs.filter((entry) => entry.target === target && entry.status !== 'compared').length,
      medianDeltaMs: deltas.length === 0 ? null : round2(median(deltas)),
      medianDeltaMedianMs: compared.length === 0 ? null : round2(median(compared.map((entry) => entry.deltaMedianMs))),
      allSameDirection: direction === 'faster' || direction === 'slower' || direction === 'flat',
      direction,
    };
  }
  return { pairs, summary };
}

/** Per-target aggregate of a paired comparison (City2 preset and water flag); shared by one batch and the merged file. */
function summarizePairedTargets(pairs) {
  const summary = {};
  for (const target of new Set(pairs.map((entry) => entry.target))) {
    const compared = pairs.filter((entry) => entry.target === target && entry.status === 'compared');
    const deltas = compared.map((entry) => entry.deltaMs);
    const direction =
      deltas.length === 0
        ? 'none'
        : deltas.every((delta) => delta < 0)
          ? 'faster'
          : deltas.every((delta) => delta > 0)
            ? 'slower'
            : deltas.every((delta) => delta === 0)
              ? 'flat'
              : 'mixed';
    const targetPairs = pairs.filter((entry) => entry.target === target);
    summary[target] = {
      pairs: compared.length,
      droppedPairs: targetPairs.length - compared.length,
      poseMatch: targetPairs.every((entry) => entry.poseMatch === true),
      sharedSettingsMatch: targetPairs.every((entry) => entry.sharedSettingsMatch === true),
      medianDeltaMs: deltas.length === 0 ? null : round2(median(deltas)),
      medianDeltaMedianMs: compared.length === 0 ? null : round2(median(compared.map((entry) => entry.deltaMedianMs))),
      allSameDirection: direction === 'faster' || direction === 'slower' || direction === 'flat',
      direction,
    };
  }
  return summary;
}

/**
 * Requirement 5.8 paired comparison: every preset run is matched with the
 * unflagged run of the same target and pair index. Settings were already
 * required to match the URL configuration in `runOne`; here the pair must also
 * render the same pose and keep the preset's unowned knobs identical.
 */
function summarizeCity2(runs) {
  const city2Runs = runs.filter((run) => run.target?.startsWith('city2-'));
  if (city2Runs.length === 0) return null;
  const pairs = [];
  const problems = [];
  for (const presetRun of city2Runs) {
    if (presetRun.variant !== CITY2_PRESET_VARIANT.id) continue;
    if (presetRun.pair === null || presetRun.pair === undefined) continue;
    const baseline = city2Runs.find(
      (run) => run.target === presetRun.target && run.pair === presetRun.pair && run.variant === null,
    );
    const baselineState = baseline?.after?.city2 ?? null;
    const presetState = presetRun.after?.city2 ?? null;
    const baselineSettings = baselineState?.renderSettings ?? null;
    const presetSettings = presetState?.renderSettings ?? null;
    const baselinePose = baselineState?.cameraState ?? null;
    const presetPose = presetState?.cameraState ?? null;
    const poseMatch = sameCameraPose(baselinePose, presetPose);
    const sharedSettingsMatch =
      sharedCity2Settings(baselineSettings) !== null &&
      JSON.stringify(sharedCity2Settings(baselineSettings)) === JSON.stringify(sharedCity2Settings(presetSettings));
    const usable =
      presetRun.status === 'ok' &&
      presetRun.summary !== undefined &&
      baseline !== undefined &&
      baseline.status === 'ok' &&
      baseline.summary !== undefined &&
      poseMatch &&
      sharedSettingsMatch;
    const reason = usable
      ? null
      : (presetRun.error ??
        baseline?.error ??
        (baseline === undefined
          ? 'baseline run unavailable'
          : !poseMatch
            ? 'paired camera poses differ'
            : !sharedSettingsMatch
              ? 'unowned render settings differ across the pair'
              : 'run failed before sampling'));
    if (!usable) {
      problems.push({ target: presetRun.target, pair: presetRun.pair, reason });
    }
    pairs.push({
      target: presetRun.target,
      pair: presetRun.pair,
      status: usable ? 'compared' : 'not-compared',
      baselineId: baseline?.id ?? null,
      presetId: presetRun.id,
      baselineMeanMs: baseline?.summary?.ms.mean ?? null,
      presetMeanMs: presetRun.summary?.ms.mean ?? null,
      deltaMs: usable ? round2(presetRun.summary.ms.mean - baseline.summary.ms.mean) : null,
      baselineMedianMs: baseline?.summary?.ms.median ?? null,
      presetMedianMs: presetRun.summary?.ms.median ?? null,
      deltaMedianMs: usable ? round2(presetRun.summary.ms.median - baseline.summary.ms.median) : null,
      poseMatch,
      sharedSettingsMatch,
      baselineCameraState: baselinePose,
      presetCameraState: presetPose,
      baselineSettings,
      presetSettings,
      baselineLoad: baseline?.loadBefore ?? null,
      presetLoad: presetRun.loadBefore ?? null,
      reason,
    });
  }
  if (pairs.length === 0) return null;
  return { pairs, summary: summarizePairedTargets(pairs), problems };
}

/** Merge every batch's City2 pairs; each entry names its batch. */
function mergeCity2(batches) {
  const pairs = [];
  const problems = [];
  for (const batch of batches) {
    if (batch.city2 === null || batch.city2 === undefined) continue;
    for (const entry of batch.city2.pairs ?? []) pairs.push({ ...entry, batchStartedAt: batch.startedAt });
    for (const entry of batch.city2.problems ?? []) problems.push({ ...entry, batchStartedAt: batch.startedAt });
  }
  return pairs.length === 0 && problems.length === 0
    ? null
    : { pairs, summary: summarizePairedTargets(pairs), problems };
}

/**
 * `--city2-water` paired comparison: every `&water=reflect` run is matched with
 * the `&water=off` run of the same target and pair index. The URL flag is the
 * only intended difference, so the pair must render the same pose and keep the
 * preview's unowned render settings identical; otherwise it is not compared.
 */
function summarizeWater(runs) {
  const waterRuns = runs.filter((run) => run.water !== null && run.water !== undefined);
  if (waterRuns.length === 0) return null;
  const pairs = [];
  const problems = [];
  for (const reflect of waterRuns) {
    if (reflect.waterFlag !== WATER_REFLECT.value) continue;
    if (reflect.pair === null || reflect.pair === undefined) continue;
    const baseline = waterRuns.find(
      (run) => run.target === reflect.target && run.pair === reflect.pair && run.waterFlag === WATER_OFF.value,
    );
    const baselineState = baseline?.after?.city2 ?? null;
    const reflectState = reflect.after?.city2 ?? null;
    const baselineSettings = baselineState?.renderSettings ?? null;
    const reflectSettings = reflectState?.renderSettings ?? null;
    const baselinePose = baselineState?.cameraState ?? null;
    const reflectPose = reflectState?.cameraState ?? null;
    const poseMatch = sameCameraPose(baselinePose, reflectPose);
    const sharedSettingsMatch =
      sharedCity2Settings(baselineSettings) !== null &&
      JSON.stringify(sharedCity2Settings(baselineSettings)) === JSON.stringify(sharedCity2Settings(reflectSettings));
    const usable =
      reflect.status === 'ok' &&
      reflect.summary !== undefined &&
      baseline !== undefined &&
      baseline.status === 'ok' &&
      baseline.summary !== undefined &&
      poseMatch &&
      sharedSettingsMatch;
    const reason = usable
      ? null
      : (reflect.error ??
        baseline?.error ??
        (baseline === undefined
          ? 'baseline run unavailable'
          : !poseMatch
            ? 'paired camera poses differ'
            : !sharedSettingsMatch
              ? 'unowned render settings differ across the pair'
              : 'run failed before sampling'));
    if (!usable) {
      problems.push({ target: reflect.target, pair: reflect.pair, reason });
    }
    pairs.push({
      target: reflect.target,
      pair: reflect.pair,
      status: usable ? 'compared' : 'not-compared',
      baselineId: baseline?.id ?? null,
      reflectId: reflect.id,
      baselineWaterFlag: baseline?.waterFlag ?? null,
      reflectWaterFlag: reflect.waterFlag,
      baselineUrlQuery: baseline?.urlQuery ?? null,
      reflectUrlQuery: reflect.urlQuery,
      baselineMeanMs: baseline?.summary?.ms.mean ?? null,
      reflectMeanMs: reflect.summary?.ms.mean ?? null,
      deltaMs: usable ? round2(reflect.summary.ms.mean - baseline.summary.ms.mean) : null,
      baselineMedianMs: baseline?.summary?.ms.median ?? null,
      reflectMedianMs: reflect.summary?.ms.median ?? null,
      deltaMedianMs: usable ? round2(reflect.summary.ms.median - baseline.summary.ms.median) : null,
      baselineP95Ms: baseline?.summary?.ms.p95 ?? null,
      reflectP95Ms: reflect.summary?.ms.p95 ?? null,
      deltaP95Ms: usable ? round2(reflect.summary.ms.p95 - baseline.summary.ms.p95) : null,
      baselineDrawCalls: baseline?.engine?.drawCalls?.total ?? null,
      reflectDrawCalls: reflect.engine?.drawCalls?.total ?? null,
      poseMatch,
      sharedSettingsMatch,
      baselineCameraState: baselinePose,
      reflectCameraState: reflectPose,
      baselineSettings,
      reflectSettings,
      baselineLoad: baseline?.loadBefore ?? null,
      reflectLoad: reflect.loadBefore ?? null,
      reason,
    });
  }
  if (pairs.length === 0) return null;
  return { pairs, summary: summarizePairedTargets(pairs), problems };
}

/** Merge every batch's water pairs; each entry names its batch. */
function mergeWater(batches) {
  const pairs = [];
  const problems = [];
  for (const batch of batches) {
    if (batch.water === null || batch.water === undefined) continue;
    for (const entry of batch.water.pairs ?? []) pairs.push({ ...entry, batchStartedAt: batch.startedAt });
    for (const entry of batch.water.problems ?? []) problems.push({ ...entry, batchStartedAt: batch.startedAt });
  }
  return pairs.length === 0 && problems.length === 0
    ? null
    : { pairs, summary: summarizePairedTargets(pairs), problems };
}

/**
 * Compact `--city2-water` table on stderr, so stdout stays the JSON document.
 * `paired delta` is this run's median minus its paired run's median.
 */
function printWaterTable(batch) {
  if (batch.water === null || batch.water === undefined) return;
  const header = ['target', 'water', 'median ms', 'p95 ms', 'FPS', 'draws', 'paired delta ms'];
  const rows = [header];
  for (const run of batch.runs) {
    if (run.water === null || run.water === undefined) continue;
    const partner = batch.runs.find(
      (other) =>
        other !== run &&
        other.water !== null &&
        other.water !== run.water &&
        other.target === run.target &&
        other.pair === run.pair,
    );
    const measured = run.status === 'ok' && run.summary !== undefined;
    const paired = measured && partner?.status === 'ok' && partner.summary !== undefined;
    rows.push([
      run.target,
      run.waterFlag ?? 'unknown',
      measured ? run.summary.ms.median.toFixed(2) : '—',
      measured ? run.summary.ms.p95.toFixed(2) : '—',
      measured ? run.summary.fps.median.toFixed(1) : '—',
      run.engine?.drawCalls?.total ?? '—',
      paired ? (run.summary.ms.median - partner.summary.ms.median).toFixed(2) : '—',
    ]);
  }
  const widths = header.map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)));
  console.error('production-perf: --city2-water paired medians (paired delta = row minus its pair)');
  for (const row of rows) {
    console.error(`  ${row.map((cell, column) => String(cell).padEnd(widths[column])).join('  ')}`);
  }
}

function computeResult(runs, errors) {
  if (runs.length === 0) return errors.length > 0 ? 'invalid' : 'running';
  if (runs.some((run) => run.status === 'invalid') || errors.length > 0) return 'invalid';
  if (runs.some((run) => run.status !== 'ok')) return 'partial';
  return 'ok';
}

/** Reads an earlier report so a multi-batch evidence file survives process restarts. */
function readExistingReport(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed?.schema !== SCHEMA) return null;
    const sections = parsed.sections ?? {};
    // Phase-1 evidence has top-level runs and no sections; keep it as `legacy`.
    if (parsed.sections === undefined && Array.isArray(parsed.runs) && parsed.runs.length > 0) {
      sections.legacy = {
        batches: [
          {
            section: 'legacy',
            startedAt: parsed.startedAt,
            finishedAt: parsed.finishedAt,
            flags: parsed.flags,
            method: parsed.method,
            sources: parsed.sources,
            load: parsed.load,
            runs: parsed.runs,
            summary: parsed.summary,
            result: parsed.result,
            errors: parsed.errors ?? [],
          },
        ],
      };
    }
    return sections;
  } catch {
    return null;
  }
}

/** The method block of one batch; profile mode changes the build and what the timings mean. */
function buildMethod(options) {
  const profile = options.profile;
  const config = profile ? PROFILE_CONFIG : RELEASE_CONFIG;
  const method = {
    summary:
      'Playwright headed Chromium at 1366x768 DPR 1; per run wait for the target readiness contract, ' +
      `settle ${SETTLE_MS} ms of rendered frames, discard ${WARMUP_FRAMES} warm-up rAF intervals, keep ` +
      '--samples consecutive requestAnimationFrame intervals (raw arrays in runs[].intervalsMs)',
    sampling: 'requestAnimationFrame callback timestamps (ms, performance.now origin); no engine timer query',
    warmupDiscardedFrames: WARMUP_FRAMES,
    keptSamples: options.samples,
    repeats: options.repeats,
    percentile: 'nearest-rank: sorted[ceil(p*n)-1], p in {0.5, 0.95}',
    settleMsBeforeSampling: SETTLE_MS,
    readiness: {
      production: 'window.nocityPlace.ready === true, then window.nocityPlace.show(anchor) and one more frame',
      c2: 'window.nocitySlice.sceneReady === true && window.nocitySlice.renderedFrames >= 2',
      city2: 'window.nocityCity2.ready === true, then window.nocityCity2.show(anchor) and one more frame',
    },
    engineStats: profile
      ? 'Read through the PlayCanvas inspector hook (first app), plain values only. The profiler build calls ' +
        'stats.updateDetailed() and ?gpu enables device.gpuProfiler, so frame.* timings and runs[].engine.gpuPasses ' +
        'populate. frame.ms/frame.fps are the most recent frame values; runs[].summary aggregates the sample.'
      : 'Read through the PlayCanvas inspector hook globalThis.__playcanvasApps (first app), plain values only; ' +
        'absent data is null. The release build does not call stats.updateDetailed() and has no GPU profiler, ' +
        'so forwardTime/shadowMapTime/cullTime/lightClustersTime stay 0 and gpuFrameTime is null; ' +
        "frame.ms/frame.fps are the engine's most recent frame values, while runs[].summary aggregates the sample.",
    build: `${config} (playcanvas ${profile ? 'profiler' : 'release'} build through the alias)${profile ? ' + ?gpu' : ''}`,
    chromium: {
      headless: options.headless,
      channel: 'chromium',
      args: LAUNCH_ARGS,
      viewport: VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE_FACTOR,
      note: 'paced launch: no --disable-gpu-vsync / --disable-frame-rate-limit; headed window gives the 60 Hz vsync',
    },
    hostCheck:
      '`ps -eo pcpu,comm` chromium census. quiet requires no chromium process at >= 100% CPU AND a 1-minute ' +
      `loadavg below ${QUIET_LOADAVG}; it is never true above loadavg 2.0. load.hostBefore is captured before the ` +
      'Vite server and the browser start; per-run loadBefore/loadAfter use busyChromiumProcessesAll, which includes ' +
      'this harness own browser tree (ps %CPU is a process-lifetime average, so it under-reports short bursts). ' +
      'The harness waits up to 4 minutes in 20 s polls for a quiet host before launching.',
    guard: { deviceType: 'webgl2', rendererContains: GUARD_RENDERER, build: profile ? 'profiler' : 'release' },
    geometryCensus:
      'runs[].geometry: visible mesh instances per layer, top materials, submitted triangles (primitive count / 3), ' +
      'render components batched (batchGroupId >= 0) vs loose (-1), distinct batch groups, top loose name prefixes.',
    caveat: profile
      ? 'PROFILER ATTRIBUTION ONLY: profiler absolute ms is NOT comparable to the release baseline (instrumentation ' +
        'changes the frame). Use it to rank CPU render/cull/shadow contributions and GPU passes, then confirm deltas ' +
        'in release mode.'
      : 'rAF cadence includes compositor and vsync pacing; it bounds the app frame time from above and is not a GPU timer.',
  };
  if (options.probes) {
    method.probes =
      'probe-* runs are runtime-only diagnostics applied through the inspector hook and discarded with the page. ' +
      'probe-target45 (production street and c2-warm) applies performance/presets.ts target45: 8 nearest enabled ' +
      'lights, fog 0.35/8 spot-only, SSAO none; TAA 0.75, bloom and 2048 sun shadows untouched. The light probes ' +
      'are diagnostic and may be confounded: the Stage lamp pool can re-enable a disabled light, which ' +
      'probeResult.lightsReverted/revertedLights records, so a slower light probe is not proof that lights are cheap. ' +
      'probe-shadow-1024 sets shadowUpdateMode 1 (THISFRAME), which re-renders the shadow map every frame: it is a ' +
      'moving-camera worst case, NOT evidence for a 2048 to 1024 resolution change. The batch `probe` section ' +
      'compares each applied probe mean with the unmodified baseline mean of the same target and repeat; ' +
      'unsupported probes are listed under probe.unsupported and never compared.';
  }
  if (options.pair) {
    method.pair =
      '`--pair` interleaves baseline, probe-target45, baseline, probe-target45 per target (production-street and ' +
      `c2-warm) for ${options.pairs} pairs, so host drift affects both sides of each pair. The batch \`pair\` section ` +
      'reports per-pair baselineMeanMs, probeMeanMs, deltaMs, baselineMedianMs, probeMedianMs, deltaMedianMs and the ' +
      'loadBefore of both runs, plus a per-target summary with the median delta and a direction-stability flag ' +
      '(allSameDirection/direction). Pairs with a failed run or an unsupported probe are not compared.';
  }
  if (options.city2) {
    method.city2 =
      '`--city2` compares the shipped `?city2&source=production&light=...&device=webgl2` page with the same page ' +
      'plus `&preset=target45`. The preset is selected by the URL, never by an inspector mutation. Each target ' +
      `runs baseline, preset, baseline, preset ... for ${options.pairs} interleaved pairs; camera anchors are ` +
      'applied through `window.nocityCity2.show(anchor)` and the recorded renderSettings()/cameraState() prove the ' +
      'actual configuration and the same pose. A shipped/preset settings mismatch fails the run; a paired pose or ' +
      'unowned-settings mismatch fails the batch. Screenshots are outside this timed tool: use the separate ' +
      'Playwright capture step with the release server (place-shots.mjs is the template).';
  }
  if (options.city2Water) {
    method.city2Water =
      '`--city2-water` compares `?city2&source=production&light=...&device=webgl2&water=off` with the same page ' +
      'plus `&water=reflect`. The flag is selected by the URL, never by an inspector mutation. Each target runs ' +
      `off, reflect, off, reflect ... for ${options.pairs} interleaved pairs; camera anchors are applied through ` +
      '`window.nocityCity2.show(anchor)`. Every run records the exact `url`/`urlQuery` and the requested ' +
      '`waterFlag`; the batch `water` section reports per-pair mean/median/p95 deltas (reflect minus off), draw ' +
      'calls, and requires the same pose and the preview unowned render settings across a pair. The compact table ' +
      'goes to stderr, so stdout stays the JSON document.';
  }
  method.aggregate =
    'Top-level runs/summary/probe/pair/city2/water aggregate every batch in perf.json in startedAt order; ' +
    'the per-batch detail stays intact in sections[].batches[] and is never overwritten by a later invocation.';
  return method;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.out, { recursive: true });
  const outFile = join(options.out, 'perf.json');
  const section = options.profile
    ? 'profile'
    : options.city2Water
      ? 'city2-water'
      : options.city2
        ? 'city2'
        : options.matrix
          ? 'matrix'
          : 'baseline';

  const startedAt = new Date().toISOString();
  const host = await waitForQuietHost();
  const sources = sourceProvenance();
  const existingSections = readExistingReport(outFile);

  const report = {
    schema: SCHEMA,
    startedAt,
    finishedAt: null,
    out: outFile,
    sections: existingSections ?? {},
    method: null,
    flags: null,
    server: null,
    sources,
    load: { hostBefore: host, before: host, after: null },
    runs: [],
    summary: summarizeRuns([]),
    probe: null,
    pair: null,
    city2: null,
    water: null,
    result: null,
    errors: [],
  };
  report.sections[section] ??= { batches: [] };

  const batch = {
    section,
    startedAt,
    finishedAt: null,
    flags: {
      only: options.only,
      matrix: options.matrix,
      probes: options.probes,
      pair: options.pair,
      pairs: options.pairs,
      city2: options.city2,
      city2Water: options.city2Water,
      profile: options.profile,
      samples: options.samples,
      repeats: options.repeats,
      headless: options.headless,
      url: options.url,
    },
    method: buildMethod(options),
    server: null,
    sources,
    load: { hostBefore: host, before: host, after: null },
    runs: [],
    summary: summarizeRuns([]),
    probe: null,
    pair: null,
    city2: null,
    water: null,
    result: null,
    errors: [],
  };
  // Push before the browser starts: a killed process still leaves the batch header.
  report.sections[section].batches.push(batch);

  let server = null;
  let browser = null;
  let context = null;
  let base = options.url;

  const write = () => {
    const now = new Date().toISOString();
    batch.finishedAt = now;
    batch.summary = summarizeRuns(batch.runs);
    batch.probe = summarizeProbes(batch.runs);
    batch.pair = summarizePairs(batch.runs);
    batch.city2 = summarizeCity2(batch.runs);
    batch.water = summarizeWater(batch.runs);
    // A comparison pair that did not keep the same pose or the unowned settings
    // is a failed comparison, even when every individual run measured a valid frame.
    const comparisonProblems = [
      ...(batch.city2 === null ? [] : batch.city2.problems),
      ...(batch.water === null ? [] : batch.water.problems),
    ];
    batch.result = comparisonProblems.length > 0 ? 'invalid' : computeResult(batch.runs, batch.errors);

    // The top level mirrors the whole file, not just this invocation: every
    // earlier batch keeps its runs (also in sections[].batches[]) and the
    // aggregates are recomputed over all of them in startedAt order.
    const batches = allBatchesInOrder(report);
    report.finishedAt = now;
    report.method = batch.method;
    report.flags = batch.flags;
    report.server = batch.server;
    report.load = batch.load;
    report.runs = batches.flatMap((entry) => entry.runs);
    report.summary = summarizeRuns(report.runs);
    report.probe = mergeProbes(batches);
    report.pair = mergePairs(batches);
    report.city2 = mergeCity2(batches);
    report.water = mergeWater(batches);
    report.result = combineResults(batches);
    report.errors = batches.flatMap((entry) => entry.errors);
    writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
  };

  try {
    const config = options.profile ? PROFILE_CONFIG : RELEASE_CONFIG;
    if (base === null) {
      server = await startViteServer(config);
      base = server.url;
    } else {
      await waitForHttp(base, 20_000);
    }
    batch.server = { url: base, owned: server !== null, config };
    report.server = batch.server;

    // Headed on purpose: a real display gives the true 60 Hz vsync. A launch
    // failure is recorded and exits non-zero; there is no headless fallback.
    browser = await chromium.launch({
      channel: 'chromium',
      headless: options.headless,
      args: LAUNCH_ARGS,
    });
    context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR });
    await context.addInitScript(installInspectorHook);
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));

    write();

    const schedule = buildSchedule(options);
    if (schedule.length === 0) throw new Error('no runs scheduled');

    for (const plan of schedule) {
      const entry = await runOne(context, plan, options, base);
      batch.runs.push(entry);
      write();
      const measured =
        entry.summary === undefined
          ? ''
          : ` median ${entry.summary.ms.median} ms / ${entry.summary.fps.median} fps, p95 ${entry.summary.ms.p95} ms, verdict ${entry.summary.verdict}`;
      console.error(`production-perf: ${entry.id} ${entry.status}${measured}${entry.error ? ` (${entry.error})` : ''}`);
      if (entry.status === 'invalid') {
        batch.errors.push(`${entry.id}: ${entry.error}`);
        break;
      }
    }
  } catch (error) {
    batch.errors.push(String(error?.stack ?? error));
  } finally {
    if (browser !== null) await browser.close().catch(() => {});
    if (server !== null) server.stop();
    batch.load.after = processCensus();
    report.load.after = batch.load.after;
    write();
  }

  if (options.city2Water) printWaterTable(batch);

  console.log(
    JSON.stringify(
      {
        file: outFile,
        section,
        schema: SCHEMA,
        result: batch.result,
        fileResult: report.result,
        quiet: batch.load.hostBefore.quiet,
        host: batch.load.hostBefore,
        runs: batch.summary.lines,
        city2: batch.city2,
        water: batch.water,
        errors: batch.errors,
      },
      null,
      2,
    ),
  );
  process.exitCode = batch.result === 'ok' ? 0 : 1;
}

await main();
