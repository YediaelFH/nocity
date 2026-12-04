#!/usr/bin/env node
/**
 * Focused visual feasibility capture (`05-feasibility.md`).
 *
 * Renders the café-frontage slices on `/nocity/slice.html` at the
 * Reference_Viewport and writes the PNGs plus a `manifest.json` into
 * `/home/rikuu/nocity-morning-review/feasibility/`.
 *
 * Capture rules:
 * - One page reload per light state; a live page never switches light.
 * - Wait for `window.nocitySlice.sceneReady === true` and `renderedFrames >= 2`
 *   (the entry counts rAF frames and flips `sceneReady` only after the module's
 *   assets settled plus two frames of the last lighting/time change), then
 *   settle 500–1000 ms of rendered frames.
 * - Camera shots use `window.nocitySlice.showCamera(name)`; A/B/C without
 *   camera support report `['default']` and are captured once per light.
 * - Every screenshot lands in a temp path and must pass an ImageMagick
 *   standard-deviation check; a sky-only/blank frame is retried up to 3 times
 *   and never replaces an existing good final image.
 *
 * Usage: node scripts/bench/slice-shots.mjs [flags]
 *   --only=A,B|C|C2        Approaches, default A,B,C,C2
 *   --light=neutral,warm   Light states, default neutral,warm
 *   --device=webgl2|webgpu Requested graphics device, default webgl2
 *   --out=<dir>            Output root, default the feasibility review folder
 *   --settle=<ms>          Rendered settle after readiness, 500–1000, default 750
 *   --url=<server>         Existing server; default: start the release-alias one
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { RELEASE_CONFIG, ROOT, VIEWPORT, launchBrowser, pageBuild, startViteServer, waitForHttp } from './common.mjs';

const APPROACHES = ['A', 'B', 'C', 'C2'];
const LIGHTS = ['neutral', 'warm'];
const DEVICES = ['webgl2', 'webgpu'];
const DEFAULT_OUT = '/home/rikuu/nocity-morning-review/feasibility';
const DEFAULT_SETTLE_MS = 750;
const MIN_SETTLE_MS = 500;
const MAX_SETTLE_MS = 1000;
const READY_TIMEOUT_MS = 90_000;
const MIN_STDDEV = 0.1;
const SCREENSHOT_ATTEMPTS = 3;

/** A/B/C keep the original feasibility camera on every shot. */
const CAMERA_FIXED = Object.freeze({
  eye: [10.5, 5.2, 15.5],
  target: [0, 2.4, 0],
  fov: 35,
  near: 0.1,
  far: 200,
});
const CAMERA_C2_GAMEPLAY = Object.freeze({
  eye: [12.5, 4.6, 15.2],
  target: [0, 2.6, 0],
  fov: 42,
  near: 0.1,
  far: 200,
});
const CAMERA_C2_TOPDOWN = Object.freeze({
  eye: [0, 40, 1.5],
  target: [0, 0, -1.5],
  fov: 35,
  near: 0.1,
  far: 200,
});

/**
 * The shot set. Each shot is one image; shots sharing an approach and light
 * share one page load. `initial` shots use the module's own opening pose (the
 * `camera` name is recorded for comparison). C2's extra poses are warm, as the
 * owner's capture plan specifies.
 */
const SHOTS = Object.freeze({
  A: [
    { suffix: 'neutral', light: 'neutral', view: 'default', camera: 'default', initial: true },
    { suffix: 'warm', light: 'warm', view: 'default', camera: 'default', initial: true },
  ],
  B: [
    { suffix: 'neutral', light: 'neutral', view: 'default', camera: 'default', initial: true },
    { suffix: 'warm', light: 'warm', view: 'default', camera: 'default', initial: true },
  ],
  C: [
    { suffix: 'neutral', light: 'neutral', view: 'default', camera: 'default', initial: true },
    { suffix: 'warm', light: 'warm', view: 'default', camera: 'default', initial: true },
  ],
  // C2 selects its pose with `?view=`; every C2 shot is a fresh page load.
  C2: [
    { suffix: 'neutral', light: 'neutral', view: 'gameplay', camera: 'gameplay', initial: true },
    { suffix: 'warm', light: 'warm', view: 'gameplay', camera: 'gameplay', initial: true },
    { suffix: 'gameplay', light: 'warm', view: 'gameplay', camera: 'gameplay', initial: true },
    { suffix: 'topdown', light: 'neutral', view: 'topdown', camera: 'topdown', initial: true },
  ],
});

const CAMERA_POSES = Object.freeze({
  default: CAMERA_FIXED,
  gameplay: CAMERA_C2_GAMEPLAY,
  topdown: CAMERA_C2_TOPDOWN,
});

/** Hide anything an approach might add on top of the canvas; the slice has no UI. */
const HIDE_OVERLAYS = '#status, #thought-capture, .overlay, [data-overlay] { display: none !important; }';

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function usage(message) {
  console.error(`slice-shots: ${message}`);
  process.exit(2);
}

function list(value, allowed, name) {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) usage(`--${name} needs at least one value`);
  for (const item of items) {
    if (!allowed.includes(item)) usage(`unknown ${name} "${item}"; expected one of ${allowed.join(', ')}`);
  }
  return items;
}

function parseOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      options: {
        only: { type: 'string', default: APPROACHES.join(',') },
        light: { type: 'string', default: LIGHTS.join(',') },
        device: { type: 'string', default: 'webgl2' },
        out: { type: 'string', default: DEFAULT_OUT },
        settle: { type: 'string', default: String(DEFAULT_SETTLE_MS) },
        url: { type: 'string' },
      },
    }).values;
  } catch (error) {
    usage(error.message);
  }
  if (!DEVICES.includes(parsed.device))
    usage(`unknown device "${parsed.device}"; expected one of ${DEVICES.join(', ')}`);
  const settle = Number(parsed.settle);
  if (!Number.isFinite(settle) || settle < MIN_SETTLE_MS || settle > MAX_SETTLE_MS)
    usage(`--settle must be between ${MIN_SETTLE_MS} and ${MAX_SETTLE_MS} ms`);
  const url = parsed.url ?? null;
  return {
    approaches: list(parsed.only, APPROACHES, 'approach'),
    lights: list(parsed.light, LIGHTS, 'light'),
    device: parsed.device,
    settle,
    out: isAbsolute(parsed.out) ? parsed.out : join(ROOT, parsed.out),
    url: url === null ? null : url.endsWith('/') ? url : `${url}/`,
  };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function sliceUrl(base, { approach, light, view, device }) {
  const url = new URL('slice.html', base);
  const params = new URLSearchParams();
  params.set('approach', approach);
  params.set('light', light);
  params.set('device', device);
  // C2 selects its camera through the page `view` switch; A/B/C use `default`.
  if (approach === 'C2') params.set('view', view);
  url.search = params.toString();
  return url.toString();
}

/** Resolves after `ms` of rendered frames (runs in the page). */
function renderFor(ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => (now - start >= ms ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
}

const WAIT_SCENE = () => window.nocitySlice?.sceneReady === true && window.nocitySlice.renderedFrames >= 2;

/**
 * Opens one approach/light page and waits for the scene contract. Returns the
 * page plus the scene metadata, or an error string when the module is missing
 * or broken.
 */
async function openScene(context, options, approach, light, view) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(sliceUrl(options.url, { approach, light, view, device: options.device }), {
        waitUntil: 'load',
        timeout: READY_TIMEOUT_MS,
      });
      await page.waitForFunction(() => window.nocitySlice !== undefined, null, {
        timeout: READY_TIMEOUT_MS,
        polling: 100,
      });
      const outcome = await page.evaluate(async (timeoutMs) => {
        const slice = window.nocitySlice;
        if (!slice) return { status: 'error', error: 'window.nocitySlice is missing' };
        return Promise.race([
          slice.ready.then(
            () => ({ status: 'ready' }),
            (error) => ({ status: 'error', error: String((error && error.message) || error) }),
          ),
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ status: 'timeout', error: `ready did not settle within ${timeoutMs} ms` }),
              timeoutMs,
            ),
          ),
        ]);
      }, READY_TIMEOUT_MS);
      if (outcome.status !== 'ready') {
        await page.close();
        return { page: null, errors, error: outcome.error ?? outcome.status };
      }
      await page.waitForFunction(WAIT_SCENE, null, { timeout: READY_TIMEOUT_MS, polling: 100 });
      const scene = await page.evaluate(() => ({
        deviceType: window.nocitySlice.deviceType,
        cameras: window.nocitySlice.cameras,
        sceneReady: window.nocitySlice.sceneReady,
        renderedFrames: window.nocitySlice.renderedFrames,
        pageError: document.documentElement.dataset.sliceError ?? null,
        c2Stats: (() => {
          const raw = document.querySelector('#city')?.dataset.c2Stats;
          if (!raw) return null;
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        })(),
      }));
      return { page, errors, scene };
    } catch (error) {
      lastError = String(error?.message ?? error);
      if (
        /Execution context was destroyed|Target page, context or browser has been closed|navigat/i.test(lastError) &&
        attempt < 3
      ) {
        console.error(`slice-shots: ${approach}/${light} reloaded while opening (attempt ${attempt}); retrying`);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      break;
    }
  }
  await page.close();
  return { page: null, errors, error: lastError };
}

/** The ImageMagick standard deviation (0–1) of a PNG; throws when it cannot be read. */
function standardDeviation(file) {
  const text = execFileSync('magick', ['identify', '-format', '%[fx:standard_deviation]', file], {
    encoding: 'utf8',
  }).trim();
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`magick returned "${text}"`);
  return value;
}

function shotKey(approach, suffix) {
  return `${approach}/${suffix}`;
}

function writeManifest(file, manifest) {
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Successful images from an earlier run for pairs not selected this time. */
function previousImages(file, out, selected) {
  if (!existsSync(file)) return {};
  try {
    const images = JSON.parse(readFileSync(file, 'utf8'))?.images ?? {};
    const kept = {};
    for (const [key, entry] of Object.entries(images)) {
      if (selected.has(key)) continue;
      if (entry?.status !== 'ok' || typeof entry.file !== 'string') continue;
      if (existsSync(join(out, entry.file))) kept[key] = entry;
    }
    return kept;
  } catch {
    return {};
  }
}

/**
 * Screenshots one ready pose, validating each attempt in a temp file. A frame
 * below `MIN_STDDEV` is retried; after the attempts it fails and leaves any
 * existing good final image untouched.
 */
async function screenshotValidated(page, options, finalFile, suffix) {
  let lastStddev = 0;
  for (let attempt = 1; attempt <= SCREENSHOT_ATTEMPTS; attempt++) {
    const tempFile = join(dirname(finalFile), `.${suffix}.attempt-${attempt}.png`);
    try {
      await page.evaluate(renderFor, options.settle);
      await page.screenshot({ path: tempFile, type: 'png' });
      lastStddev = standardDeviation(tempFile);
      if (lastStddev >= MIN_STDDEV) {
        renameSync(tempFile, finalFile);
        return { status: 'ok', stddev: lastStddev };
      }
      unlinkSync(tempFile);
      console.error(
        `slice-shots: ${suffix} attempt ${attempt} is uniform (stddev ${lastStddev.toFixed(4)} < ${MIN_STDDEV}); retrying`,
      );
    } catch (error) {
      try {
        unlinkSync(tempFile);
      } catch {
        // The temp file may not exist when the screenshot itself failed.
      }
      if (attempt === SCREENSHOT_ATTEMPTS)
        return { status: 'failed', stddev: lastStddev, reason: String(error?.message ?? error) };
    }
  }
  return {
    status: 'failed',
    stddev: lastStddev,
    reason: `frame is uniform (stddev ${lastStddev.toFixed(4)} < ${MIN_STDDEV}) after ${SCREENSHOT_ATTEMPTS} attempts`,
  };
}

/** Captures the selected shots of one approach/light on one page load. */
async function captureGroup(context, options, approach, light, view, shots, manifest, manifestFile) {
  const baseFields = {
    approach,
    light,
    view,
    deviceType: 'unknown',
    build: 'dev',
    engineBuild: 'unknown',
    viewport: { ...VIEWPORT, deviceScaleFactor: 1 },
    settleMs: options.settle,
  };
  const entries = new Map();
  for (const shot of shots) {
    const key = shotKey(approach, shot.suffix);
    const entry = {
      ...baseFields,
      camera: shot.camera,
      cameraPose: CAMERA_POSES[shot.camera] ?? CAMERA_FIXED,
      // The pose actually requested. The narrower gameplay fallback target
      // (-1.0, 2.6, 0) is only for a cropped left neighbour and was not used.
      targetUsed: (CAMERA_POSES[shot.camera] ?? CAMERA_FIXED).target,
      targetFallback: false,
      file: `${approach}/${shot.suffix}.png`,
      sceneReady: false,
      renderedFrames: 0,
      stddev: 0,
      status: 'failed',
    };
    entries.set(shot.suffix, entry);
    manifest.images[key] = entry;
  }

  const opened = await openScene(context, options, approach, light, view);
  try {
    if (!opened.page) {
      for (const [suffix, entry] of entries) {
        entry.reason = opened.error ?? 'page did not open';
        if (opened.errors.length > 0) entry.errors = [...opened.errors];
        console.error(`slice-shots: ${approach}/${suffix} failed: ${entry.reason}`);
      }
      return;
    }

    const { page, errors, scene } = opened;
    for (const [suffix, entry] of entries) entry.deviceType = scene.deviceType;

    if (errors.length > 0)
      console.error(`slice-shots: ${approach}/${light}/${view}: ${errors.length} page error(s), first: ${errors[0]}`);

    for (const shot of shots) {
      const entry = entries.get(shot.suffix);
      const key = shotKey(approach, shot.suffix);
      const finalFile = join(options.out, entry.file);
      mkdirSync(dirname(finalFile), { recursive: true });
      try {
        if (!shot.initial) {
          if (!scene.cameras?.includes(shot.camera)) {
            entry.reason = `approach ${approach} does not expose camera "${shot.camera}" (has ${(scene.cameras ?? []).join(', ') || 'none'})`;
            console.error(`slice-shots: ${key} failed: ${entry.reason}`);
            writeManifest(manifestFile, manifest);
            continue;
          }
          await page.evaluate(async (name) => window.nocitySlice.showCamera(name), shot.camera);
          await page.waitForFunction(WAIT_SCENE, null, { timeout: READY_TIMEOUT_MS, polling: 100 });
        }
        const before = await page.evaluate(() => ({
          sceneReady: window.nocitySlice.sceneReady,
          renderedFrames: window.nocitySlice.renderedFrames,
        }));
        if (!before.sceneReady || before.renderedFrames < 2) {
          entry.reason = `scene not ready (sceneReady=${before.sceneReady}, renderedFrames=${before.renderedFrames})`;
          console.error(`slice-shots: ${key} failed: ${entry.reason}`);
          writeManifest(manifestFile, manifest);
          continue;
        }

        await page.addStyleTag({ content: HIDE_OVERLAYS });
        entry.engineBuild = await pageBuild(page);
        const result = await screenshotValidated(page, options, finalFile, `${approach}-${shot.suffix}`);
        Object.assign(entry, result);
        const after = await page.evaluate(() => ({
          sceneReady: window.nocitySlice.sceneReady,
          renderedFrames: window.nocitySlice.renderedFrames,
          deviceType: window.nocitySlice.deviceType,
        }));
        entry.sceneReady = after.sceneReady;
        entry.renderedFrames = after.renderedFrames;
        entry.deviceType = after.deviceType;
        if (entry.status === 'ok') {
          delete entry.reason;
          console.error(
            `slice-shots: ${key} → ${finalFile} (${entry.deviceType}, stddev ${entry.stddev.toFixed(4)}, frames ${entry.renderedFrames})`,
          );
        } else {
          console.error(`slice-shots: ${key} failed: ${entry.reason}`);
        }
      } catch (error) {
        entry.status = 'failed';
        entry.reason = String(error?.message ?? error);
        console.error(`slice-shots: ${key} failed: ${entry.reason}`);
      }
      if (errors.length > 0) entry.errors = [...errors];
      if (approach === 'C2') entry.perf = scene.c2Stats;
      writeManifest(manifestFile, manifest);
    }
  } finally {
    await opened.page?.close();
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const selectedShots = options.approaches.flatMap((approach) =>
    SHOTS[approach].filter((shot) => options.lights.includes(shot.light)),
  );
  if (selectedShots.length === 0) usage('no shot matches the filters');

  if (options.url !== null) {
    try {
      await waitForHttp(options.url, 5000);
    } catch {
      usage(`no server at ${options.url}; start one or leave out --url to start a release-alias server`);
    }
  }

  mkdirSync(options.out, { recursive: true });
  const manifestFile = join(options.out, 'manifest.json');
  const selected = new Set();
  for (const approach of options.approaches) {
    for (const shot of SHOTS[approach]) {
      if (shot.light === undefined || !options.lights.includes(shot.light)) continue;
      selected.add(shotKey(approach, shot.suffix));
    }
  }
  const manifest = {
    generatedAt: new Date().toISOString(),
    // The proof runs against a Vite dev server; no `vite build` is involved.
    build: 'dev',
    url: options.url,
    requestedDevice: options.device,
    viewport: { ...VIEWPORT, deviceScaleFactor: 1 },
    settleMs: options.settle,
    images: previousImages(manifestFile, options.out, selected),
  };

  let server = null;
  if (options.url === null) {
    server = await startViteServer(RELEASE_CONFIG);
    process.once('exit', () => server.stop());
    options.url = server.url;
    manifest.url = options.url;
    console.error(`slice-shots: release-alias server at ${options.url}`);
  }

  const { browser, context } = await launchBrowser('paced');
  let ok = 0;
  let skipped = 0;
  let failed = 0;
  try {
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
    for (const approach of options.approaches) {
      const groups = new Map();
      for (const shot of SHOTS[approach]) {
        if (!options.lights.includes(shot.light)) continue;
        const key = `${shot.light}|${shot.view}`;
        if (!groups.has(key)) groups.set(key, { light: shot.light, view: shot.view, shots: [] });
        groups.get(key).shots.push(shot);
      }
      for (const group of groups.values()) {
        await captureGroup(context, options, approach, group.light, group.view, group.shots, manifest, manifestFile);
        for (const shot of group.shots) {
          const entry = manifest.images[shotKey(approach, shot.suffix)];
          if (entry?.status === 'ok') ok++;
          else if (/^\s*slice approach .* module missing/.test(entry?.reason ?? '')) skipped++;
          else failed++;
        }
      }
    }
  } finally {
    await browser.close();
    server?.stop();
    writeManifest(manifestFile, manifest);
  }

  const total = selectedShots.length;
  console.log(
    `slice-shots: ${ok}/${total} rendered, ${skipped} skipped, ${failed} failed · device=${options.device} build=dev settle=${options.settle}ms out=${options.out}`,
  );
  process.exitCode = ok === 0 ? 1 : 0;
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) await main();
