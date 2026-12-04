#!/usr/bin/env node
/**
 * `?place` checkpoint captures for the visual reset (workstream D).
 *
 * This runner reuses the Benchmark_Tool helpers in `common.mjs`: the release
 * alias Vite server, the Reference_Viewport browser, build detection and HTTP
 * waiting. It does not run `npm run build`; the route only needs the
 * release-alias dev server, exactly like `city-blockout-shots.mjs`.
 *
 * It opens the production scene through the `?place` route, waits for
 * `window.nocityPlace.ready`, hides the status and note containers, applies one
 * composition anchor per shot, and writes the eight checkpoint PNGs plus a
 * manifest into `/home/rikuu/nocity-morning-review/round2/` by default.
 *
 * Usage:
 *   node scripts/bench/place-shots.mjs [flags]
 *     --out=<dir>       Output directory (default the round-2 review folder)
 *     --settle=<ms>     Rendered time before each screenshot, default 1500
 *     --url=<server>    Existing server; default starts the release-alias server
 *     --only=<list>     Only these anchors or file names, comma separated
 *     --device=<gpu>    webgpu | webgl2; appends ?device=<value>
 *     --name-template=  Output name pattern with {name} and {device}
 *     --feasibility     Overview WebGPU/WebGL2 warm+neutral proof set
 *     --anchor-check    Re-apply each anchor and compare the camera states
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  RELEASE_CONFIG,
  ROOT,
  VIEWPORT,
  launchBrowser,
  pageBuild,
  startViteServer,
  waitForHttp,
} from './common.mjs';

const READY_TIMEOUT_MS = 90_000;
const DEFAULT_OUT = '/home/rikuu/nocity-morning-review/round2';
const BACKEND_NOTE =
  'Playwright Chromium is launched with --enable-unsafe-webgpu --enable-features=Vulkan ' +
  '--use-angle=vulkan --ignore-gpu-blocklist, which enables experimental WebGPU on this Intel HD 520 ' +
  '(Skylake); a default browser on the same GPU reports webgl2. Visual acceptance therefore uses the webgl2 renders.';

/**
 * The checkpoint set. Grouping by `(time, fixture)` loads each page once; the
 * filenames are the contract's exact names.
 */
const SHOTS = [
  { file: '01-overview-neutral', anchor: 'overview', time: 'midday', fixture: 'none' },
  { file: '02-overview-warm', anchor: 'overview', time: 'dusk', fixture: 'none' },
  { file: '03-street-warm', anchor: 'street', time: 'dusk', fixture: 'none' },
  { file: '04-plaza-neutral', anchor: 'plaza', time: 'midday', fixture: 'none' },
  { file: '05-canal-warm', anchor: 'canal', time: 'dusk', fixture: 'none' },
  { file: '06-cafe-warm', anchor: 'cafe', time: 'dusk', fixture: 'notes' },
  { file: '07-apartment-neutral', anchor: 'apartment', time: 'midday', fixture: 'notes' },
  { file: '08-landmark-warm', anchor: 'landmark', time: 'dusk', fixture: 'none' },
];

/**
 * Backend-feasibility proof: the same overview pose on WebGPU and WebGL 2,
 * warm and neutral. Device `null` means no `?device=` override.
 */
const FEASIBILITY_SHOTS = [
  { file: 'overview-webgpu', anchor: 'overview', time: 'dusk', fixture: 'none', device: null },
  { file: 'overview-webgl2', anchor: 'overview', time: 'dusk', fixture: 'none', device: 'webgl2' },
  { file: 'overview-neutral-webgpu', anchor: 'overview', time: 'midday', fixture: 'none', device: null },
  { file: 'overview-neutral-webgl2', anchor: 'overview', time: 'midday', fixture: 'none', device: 'webgl2' },
];

function usage(message) {
  console.error(`place-shots: ${message}`);
  process.exit(2);
}

function parseOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      options: {
        out: { type: 'string', default: DEFAULT_OUT },
        settle: { type: 'string', default: '1500' },
        url: { type: 'string' },
        only: { type: 'string' },
        device: { type: 'string' },
        'name-template': { type: 'string' },
        feasibility: { type: 'boolean', default: false },
        'anchor-check': { type: 'boolean', default: false },
      },
    }).values;
  } catch (error) {
    usage(error.message);
  }
  const settle = Number(parsed.settle);
  if (!Number.isFinite(settle) || settle < 0) usage('--settle must be a number of milliseconds');
  if (parsed.device !== undefined && parsed.device !== 'webgpu' && parsed.device !== 'webgl2') {
    usage(`unknown --device "${parsed.device}"; expected webgpu or webgl2`);
  }
  const out = isAbsolute(parsed.out) ? parsed.out : join(ROOT, parsed.out);
  const only =
    parsed.only === undefined
      ? null
      : parsed.only
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
  return {
    out,
    settle,
    url: parsed.url ?? null,
    only,
    device: parsed.device ?? null,
    nameTemplate: parsed['name-template'] ?? null,
    feasibility: parsed.feasibility,
    anchorCheck: parsed['anchor-check'],
  };
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function placeUrl(base, { time, fixture, device }) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('place', '');
  params.set('fixture', fixture);
  params.set('time', time);
  params.set('weather', 'clear');
  params.set('quality', 'high');
  params.set('ui', '0');
  if (device !== null && device !== undefined) params.set('device', device);
  url.search = params.toString().replace(/(^|&)(place)=/g, '$1$2');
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

function cameraClose(a, b) {
  if (!a || !b) return false;
  const values = [
    [a.target[0], b.target[0]],
    [a.target[1], b.target[1]],
    [a.target[2], b.target[2]],
    [a.yaw, b.yaw],
    [a.pitch, b.pitch],
    [a.distance, b.distance],
  ];
  return values.every(([left, right]) => Number.isFinite(left) && Math.abs(left - right) < 1e-3);
}

function selectShots(options) {
  if (options.feasibility) return FEASIBILITY_SHOTS;
  if (options.only === null) return SHOTS;
  return SHOTS.filter((shot) => options.only.includes(shot.file) || options.only.includes(shot.anchor));
}

function groupShots(shots, options) {
  const groups = new Map();
  for (const shot of shots) {
    const device = shot.device ?? options.device ?? null;
    const key = `${shot.time}|${shot.fixture}|${device ?? 'auto'}`;
    if (!groups.has(key)) {
      groups.set(key, {
        time: shot.time,
        fixture: shot.fixture,
        device,
        requestedDevice: device ?? 'auto',
        actualDevice: 'unknown',
        shots: [],
      });
    }
    groups.get(key).shots.push(shot);
  }
  return groups;
}

/** Output PNG name for one shot, honouring `--name-template`. */
function shotFileName(shot, options, group) {
  const template = options.nameTemplate;
  if (template === null) return `${shot.file}.png`;
  const name = template
    .replaceAll('{name}', shot.file)
    .replaceAll('{device}', group?.requestedDevice ?? 'auto');
  return `${name}.png`;
}

function isNavigationError(error) {
  const message = String(error?.message ?? error);
  return /Execution context was destroyed|Target page, context or browser has been closed|navigat/i.test(message);
}

async function preparePage(page, options, group, manifest) {
  await page.goto(placeUrl(options.url, group), { waitUntil: 'load', timeout: READY_TIMEOUT_MS });
  await page.waitForFunction(() => window.nocityPlace?.ready === true, null, {
    timeout: READY_TIMEOUT_MS,
    polling: 100,
  });
  // Concurrent workstreams edit modules while this runs. Wait one short beat
  // and re-check that the page was not replaced by a Vite reload.
  await page.waitForTimeout(600);
  if (!(await page.evaluate(() => window.nocityPlace?.ready === true))) {
    throw new Error('page replaced by a navigation before capture');
  }
  const statusText = await page.evaluate(
    () => document.querySelector('#status')?.textContent?.trim() ?? '',
  );
  const deviceType = await page.evaluate(
    () =>
      window.nocityPlace?.deviceType ||
      (document.querySelector('#status')?.textContent?.split('·').pop()?.trim() ?? 'unknown'),
  );
  group.actualDevice = deviceType || (statusText.includes('·') ? statusText.split('·').pop().trim() : 'unknown');
  await page.addStyleTag({
    content: '#status, #thought-capture { display: none !important; }',
  });
  // Shaders compile and the shadow map renders in the first frames.
  await page.evaluate(renderFor, Math.max(options.settle, 1000) * 2);
  manifest.build = await pageBuild(page);
  manifest.deviceType = group.actualDevice;
}

async function captureGroup(context, options, group, manifest) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  try {
    await preparePage(page, options, group, manifest);

    for (const shot of group.shots) {
      const entry = {
        file: shotFileName(shot, options, group),
        anchor: shot.anchor,
        time: shot.time,
        fixture: shot.fixture,
        requestedDevice: group.requestedDevice,
        actualDevice: group.actualDevice,
        camera: null,
        status: 'failed',
      };
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await page.evaluate(async (anchor) => {
            await window.nocityPlace.show(anchor);
          }, shot.anchor);
          await page.evaluate(renderFor, options.settle);
          entry.camera = await page.evaluate(() => window.nocityPlace.cameraState());
          if (options.anchorCheck) {
            const again = await page.evaluate(async (anchor) => {
              await window.nocityPlace.show(anchor);
              return window.nocityPlace.cameraState();
            }, shot.anchor);
            entry.anchorCheck = cameraClose(entry.camera, again);
            if (!entry.anchorCheck) {
              console.error(`  ANCHOR MISMATCH ${shot.file}`);
            }
          }
          await page.screenshot({ path: join(options.out, entry.file), type: 'png' });
          entry.status = 'ok';
          delete entry.error;
          console.error(`place-shots: ${shot.file}`);
          break;
        } catch (error) {
          entry.error = error.message;
          if (isNavigationError(error) && attempt < 3) {
            console.error(`place-shots: ${shot.file} reloaded (attempt ${attempt}); retrying`);
            await preparePage(page, options, group, manifest).catch(() => undefined);
            continue;
          }
          console.error(`place-shots: ${shot.file} failed: ${error.message}`);
          break;
        }
      }
      if (errors.length > 0) entry.errors = [...errors];
      manifest.shots[shot.file] = entry;
    }
  } finally {
    if (errors.length > 0) {
      console.error(`  ${group.time}/${group.fixture}: ${errors.length} page error(s), first: ${errors[0]}`);
    }
    await page.close();
  }
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const shots = selectShots(options);
  if (shots.length === 0) usage('no shot matches the filters');
  if (!options.feasibility && options.only === null && shots.length !== SHOTS.length) {
    throw new Error(`the checkpoint set must contain ${SHOTS.length} shots, found ${shots.length}`);
  }

  mkdirSync(options.out, { recursive: true });

  let server = null;
  if (options.url !== null) {
    try {
      await waitForHttp(options.url, 5000);
    } catch {
      usage(`no server at ${options.url}; start one or leave out --url to start a release-alias server`);
    }
  } else {
    server = await startViteServer(RELEASE_CONFIG);
    process.once('exit', () => server.stop());
    options.url = server.url;
    console.error(`place-shots: release-alias server at ${options.url}`);
  }

  const run = new Date().toISOString().replace(/[:.]/g, '-');
  const groups = groupShots(shots, options);
  const manifest = {
    generatedAt: new Date().toISOString(),
    run,
    gitSha: git(['rev-parse', '--short', 'HEAD']) || 'nogit',
    build: 'unknown',
    deviceType: 'unknown',
    requestedDevice: options.feasibility ? 'mixed' : (options.device ?? 'auto'),
    nameTemplate: options.nameTemplate,
    viewport: { ...VIEWPORT, deviceScaleFactor: 1 },
    settleMs: options.settle,
    ...(options.feasibility ? { backendNote: BACKEND_NOTE } : {}),
    shots: {},
  };

  const { browser, context } = await launchBrowser('paced');
  try {
    // Keep the optimizer's one-time reload out of the checkpoint opens; the
    // groups still retry if a concurrent edit reloads a page.
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));

    // One warm-up load lets Vite finish dependency optimization and its
    // one-time full reload before any checkpoint page is opened.
    const warm = await context.newPage();
    try {
      await warm.goto(placeUrl(options.url, { time: 'midday', fixture: 'none' }), {
        waitUntil: 'load',
        timeout: READY_TIMEOUT_MS,
      });
      await warm
        .waitForFunction(() => window.nocityPlace?.ready === true, null, {
          timeout: 30_000,
          polling: 100,
        })
        .catch(() => undefined);
      await warm.waitForTimeout(800);
    } catch {
      // A warm-up failure is not an evidence failure; the groups retry.
    } finally {
      await warm.close();
    }

    for (const group of groups.values()) {
      let lastError = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await captureGroup(context, options, group, manifest);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (!isNavigationError(error) || attempt === 3) break;
          console.error(
            `place-shots: group ${group.time}/${group.fixture} reloaded (attempt ${attempt}); retrying`,
          );
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      if (lastError !== null) {
        for (const shot of group.shots) {
          manifest.shots[shot.file] ??= {
            file: shotFileName(shot, options, group),
            anchor: shot.anchor,
            time: shot.time,
            fixture: shot.fixture,
            requestedDevice: group.requestedDevice,
            actualDevice: group.actualDevice,
            camera: null,
            status: 'failed',
            error: lastError.message,
          };
        }
        console.error(`place-shots: group ${group.time}/${group.fixture} failed: ${lastError.message}`);
      }
    }
  } finally {
    await browser.close();
    server?.stop();
  }

  const manifestFile = join(options.out, 'manifest.json');
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

  const missing = shots.filter((shot) => {
    const entry = manifest.shots[shot.file];
    const group = [...groups.values()].find((candidate) => candidate.shots.includes(shot));
    const file = entry?.file ?? shotFileName(shot, options, group);
    return entry?.status !== 'ok' || !existsSync(join(options.out, file));
  });
  for (const shot of missing) {
    const entry = manifest.shots[shot.file];
    console.error(`  MISSING ${shot.file}: ${entry?.error ?? entry?.status ?? 'not captured'}`);
  }
  const ok = shots.length - missing.length;
  console.error(
    `place-shots: ${ok}/${shots.length} ok · out=${relative(ROOT, options.out)} build=${manifest.build} backend=${manifest.deviceType} viewport=${JSON.stringify(VIEWPORT)}`,
  );
  console.error(`  manifest=${relative(ROOT, manifestFile)}`);
  if (missing.length > 0) {
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) await main();
