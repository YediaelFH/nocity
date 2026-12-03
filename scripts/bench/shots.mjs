#!/usr/bin/env node
/**
 * Shot_Set capture of the Benchmark_Tool (render-pipeline Task 1.13):
 * `npm run shots`.
 *
 * Captures `shotList(tier)` (every Benchmark_View in every Environment) at the
 * Reference_Viewport in headless Chromium with WebGPU, and builds side-by-side
 * sheets (Spike_Baseline left, candidate right, one sheet per Environment).
 *
 * - Candidate: the 15-building Benchmark_City on the `?bench` page. By default
 *   the script starts its own Vite server with
 *   `scripts/bench/vite.release.config.ts` (the PlayCanvas release build,
 *   decision #41); `--url` points it at an existing server. Each Environment loads the page once with its time, weather,
 *   and tier in the URL (no Environment_Blend), then every view is set through
 *   `nocityBench.setView`.
 * - Baseline (`--baseline --url=<spike server>`): the spike page of commit
 *   `2162afe`, served from a worktree (serve it with the release build too;
 *   see `docs/research/bench-baseline.md`). Each Environment loads
 *   `?time=…&weather=…&quality=…&ui=0` once; the views are set through
 *   `window.nocitySpike` with the same camera states the spike's own `view`
 *   and `focus` parameters use. Facade views pick the spike building by the
 *   bench page's rule (tallest, a beacon building, a building with reopened
 *   floors). The low-angle and far-zoom views use the bench page's camera
 *   states for a block at the origin. A view the spike page cannot reach is
 *   recorded as missing and shown as `baseline missing` in the sheet.
 *
 * The PlayCanvas build of each capture (`release`, `debug`, `profiler`) is
 * detected in the page and recorded in `manifest.json`.
 *
 * Every shot waits for the page to be ready and then for `--settle` ms of
 * rendered frames, so TAA and the shadow map have converged.
 *
 * Usage: npm run shots -- [flags]
 *   --tier=high|low|high,low   Quality_Tier(s), default high
 *   --baseline                 capture the Spike_Baseline (requires --url)
 *   --url=<server>             an existing server; default: start a release-build server
 *   --view=overview,lane       only these Benchmark_Views
 *   --env=dusk-rain,night      only these Environments (`time-weather`, a time, or a weather)
 *   --settle=MS                rendered time before each screenshot, default 1500
 *   --sheets-only              build sheets from existing captures, capture nothing
 *   --no-sheets                capture only
 *   --sheet-scale=F            image scale in the sheets, default 0.5
 *   --sheet-quality=Q          JPEG quality of the sheets (1–100), default 80
 *   --out=<dir>                output root, default bench-results/shots
 *
 * Output (relative to `--out`):
 *   <tier>/<name>.png                  candidate shots, plus manifest.json
 *   baseline/<tier>/<name>.png         baseline shots, plus manifest.json
 *   sheets/<tier>/<time>-<weather>.jpg side-by-side sheets (and their .html)
 *
 * Exits with status 1 when a shot fails, with status 2 on a usage error.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BENCH_VIEWS, SHOT_TIMES, SHOT_WEATHERS, shotList } from '../../src/render/bench/shots.ts';
import {
  RELEASE_CONFIG,
  ROOT,
  VIEWPORT,
  benchUrl,
  launchBrowser,
  pageBuild,
  startViteServer,
  waitForBench,
  waitForHttp,
} from './common.mjs';

/** The Benchmark_City of the Shot_Set. */
const SHOT_CITY = 15;
/** Longest wait for a page to become ready. */
const READY_TIMEOUT_MS = 90_000;
const TIERS = ['high', 'low'];

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function usage(message) {
  console.error(`shots: ${message}`);
  process.exit(2);
}

function list(value, allowed, name) {
  if (value === undefined) return null;
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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
        tier: { type: 'string', default: 'high' },
        baseline: { type: 'boolean', default: false },
        url: { type: 'string' },
        view: { type: 'string' },
        env: { type: 'string' },
        settle: { type: 'string', default: '1500' },
        'sheets-only': { type: 'boolean', default: false },
        'no-sheets': { type: 'boolean', default: false },
        'sheet-scale': { type: 'string', default: '0.5' },
        'sheet-quality': { type: 'string', default: '80' },
        out: { type: 'string', default: 'bench-results/shots' },
      },
    }).values;
  } catch (error) {
    usage(error.message);
  }
  if (parsed.baseline && parsed.url === undefined && !parsed['sheets-only']) {
    usage('--baseline needs --url=<spike server> (the dev server of a 2162afe worktree)');
  }
  if (parsed['sheets-only'] && parsed['no-sheets']) usage('--sheets-only and --no-sheets exclude each other');
  const settle = Number(parsed.settle);
  if (!Number.isFinite(settle) || settle < 0) usage('--settle must be a number of milliseconds');
  const sheetScale = Number(parsed['sheet-scale']);
  if (!(sheetScale > 0 && sheetScale <= 1)) usage('--sheet-scale must be in (0, 1]');
  const sheetQuality = Number(parsed['sheet-quality']);
  if (!Number.isInteger(sheetQuality) || sheetQuality < 1 || sheetQuality > 100)
    usage('--sheet-quality must be an integer in 1–100');
  const envNames = [...SHOT_TIMES, ...SHOT_WEATHERS];
  for (const time of SHOT_TIMES) for (const weather of SHOT_WEATHERS) envNames.push(`${time}-${weather}`);
  const url = parsed.url;
  return {
    tiers: list(parsed.tier, TIERS, 'tier'),
    baseline: parsed.baseline,
    url: url === undefined ? null : url.endsWith('/') ? url : `${url}/`,
    views: list(parsed.view, BENCH_VIEWS, 'view'),
    envs: list(parsed.env, envNames, 'env'),
    settle,
    sheetsOnly: parsed['sheets-only'],
    sheets: !parsed['no-sheets'],
    sheetScale,
    sheetQuality,
    out: join(ROOT, parsed.out),
  };
}

const envName = (time, weather) => `${time}-${weather}`;

function envMatches(options, time, weather) {
  return !options.envs || options.envs.some((e) => e === time || e === weather || e === envName(time, weather));
}

/** The selected shots of one tier, grouped by Environment in capture order. */
function selectShots(options, tier) {
  const groups = new Map();
  for (const shot of shotList(tier)) {
    if (options.views && !options.views.includes(shot.view)) continue;
    if (!envMatches(options, shot.time, shot.weather)) continue;
    const key = envName(shot.time, shot.weather);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(shot);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** Hides the status line so only the canvas shows (the spike prints the device type there). */
const HIDE_OVERLAYS = '#status { display: none !important; }';

/** Resolves after `ms` of rendered frames (runs in the page). */
function renderFor(ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (t) => (t - start >= ms ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
}

/**
 * The candidate source: the `?bench` page. `open` loads one Environment,
 * `show` sets one view.
 */
const candidateSource = {
  label: 'candidate',
  async open(page, base, tier, time, weather) {
    await page.goto(benchUrl(base, { city: SHOT_CITY, time, weather, tier, view: 'overview' }), {
      waitUntil: 'load',
      timeout: READY_TIMEOUT_MS,
    });
    await waitForBench(page, READY_TIMEOUT_MS);
    return page.evaluate(() => ({
      deviceType: window.nocityBench.stats().deviceType,
      buildings: window.nocityBench.buildings,
    }));
  },
  async show(page, view) {
    await page.evaluate((v) => window.nocityBench.setView(v), view);
    return true;
  },
};

/**
 * Runs in the spike page: the camera state of a Benchmark_View, built from
 * `window.nocitySpike`, or null when the spike cannot show it. Mirrors
 * `benchViews` in `src/render/bench/benchPage.ts` for one block at the origin.
 */
function spikeShow(view) {
  const spike = window.nocitySpike;
  const { views, block, facadeView, rig } = spike;
  const buildings = block?.buildings ?? [];
  const at = (x, y, z) => views.overview.target.clone().set(x, y, z);
  const tallest = buildings.reduce((best, b) => (best === null || b.height > best.height ? b : best), null);
  const beacon =
    buildings.find((b) => b.descriptor.beacon && b !== tallest) ??
    buildings.find((b) => b.descriptor.beacon) ??
    tallest;
  const hasReopen = (b) => b.descriptor.reopenedFloors.length > 0;
  const reopened =
    buildings.find((b) => hasReopen(b) && b !== tallest && b !== beacon) ?? buildings.find(hasReopen) ?? tallest;
  // The spike's lane view targets the block center, which gives the block size.
  const blockX = views.lane ? views.lane.target.x * 2 : null;
  const blockZ = views.lane ? views.lane.target.z * 2 : null;
  let state = null;
  switch (view) {
    case 'overview':
    case 'lane':
    case 'street':
      state = views[view] ?? null;
      break;
    case 'facade-tallest':
      state = tallest && facadeView ? facadeView(tallest) : null;
      break;
    case 'facade-beacon':
      state = beacon && facadeView ? facadeView(beacon) : null;
      break;
    case 'facade-reopened':
      state = reopened && facadeView ? facadeView(reopened) : null;
      break;
    case 'low-angle':
      // The lane's middle is the block's middle along z.
      state =
        blockX !== null && blockZ !== null
          ? { target: at(blockX * 0.35, 0.8, blockZ / 2 - 3), yaw: 90, pitch: 10, distance: 12 }
          : null;
      break;
    case 'far-zoom':
      state = views.overview ? { ...views.overview, target: views.overview.target.clone(), distance: 220 } : null;
      break;
  }
  if (!state || !rig) return false;
  rig.jumpTo(state);
  return true;
}

/** The baseline source: the spike page of commit 2162afe. */
const baselineSource = {
  label: 'baseline',
  async open(page, base, tier, time, weather) {
    const url = new URL(base);
    url.search = new URLSearchParams({ time, weather, quality: tier, ui: '0' }).toString();
    await page.goto(url.toString(), { waitUntil: 'load', timeout: READY_TIMEOUT_MS });
    await page.waitForFunction(() => window.nocitySpike !== undefined, null, {
      timeout: READY_TIMEOUT_MS,
      polling: 100,
    });
    return page.evaluate(() => ({
      deviceType: window.nocitySpike.stage?.deviceType ?? 'unknown',
      buildings: window.nocitySpike.block?.buildings?.length ?? 0,
    }));
  },
  async show(page, view) {
    return page.evaluate(spikeShow, view);
  },
};

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function readManifest(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Captures the selected shots of one tier into `dir`; returns the number of failed shots.
 *
 * Exported for the city-renderer capture scripts. The default call is the legacy
 * Shot_Set. `selection.groups` supplies a caller-built Map of Environment name to
 * shots, a shot may carry a `meta` object copied into its manifest entry, and
 * `selection` may add manifest fields (`city`, `gitSha`, `viewport`, `metadata`)
 * without changing the legacy CLI output.
 */
export async function captureTier(context, options, source, tier, dir, selection = {}) {
  mkdirSync(dir, { recursive: true });
  const manifestFile = join(dir, 'manifest.json');
  const previous = readManifest(manifestFile);
  const manifest = {
    source: source.label,
    tier,
    city: selection.city ?? (source === candidateSource ? SHOT_CITY : 'spike block'),
    url: options.url,
    gitSha:
      selection.gitSha ??
      (source === candidateSource ? git(['rev-parse', '--short', 'HEAD']) || 'nogit' : 'see url (2162afe worktree)'),
    updatedAt: new Date().toISOString(),
    viewport: { ...VIEWPORT, deviceScaleFactor: 1, ...selection.viewport },
    settleMs: options.settle,
    ...selection.metadata,
    shots: previous?.tier === tier ? (previous.shots ?? {}) : {},
  };
  const save = () => writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  let failed = 0;
  const groups = selection.groups ?? selectShots(options, tier);
  let index = 0;
  const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
  for (const [env, shots] of groups) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    try {
      const { time, weather } = shots[0];
      let info;
      try {
        info = await source.open(page, options.url, tier, time, weather);
        await page.addStyleTag({ content: HIDE_OVERLAYS });
        // Shaders compile and the first shadow map renders in the first frames.
        await page.evaluate(renderFor, Math.max(options.settle, 1000) * 2);
      } catch (error) {
        for (const shot of shots) {
          index++;
          failed++;
          manifest.shots[shot.name] = {
            view: shot.view,
            time,
            weather,
            status: 'failed',
            error: error.message,
            errors,
          };
          console.error(`[${index}/${total}] ${shot.name}: failed: ${error.message}`);
        }
        save();
        continue;
      }
      manifest.deviceType = info.deviceType;
      manifest.build = await pageBuild(page);
      for (const shot of shots) {
        index++;
        const entry = { view: shot.view, time, weather, ...shot.meta };
        try {
          const shown = await source.show(page, shot.view);
          if (!shown) {
            Object.assign(entry, { status: 'missing', reason: `the ${source.label} page cannot show this view` });
            console.error(`[${index}/${total}] ${shot.name}: ${source.label} missing`);
          } else {
            await page.evaluate(renderFor, options.settle);
            const file = `${shot.name}.png`;
            await page.screenshot({ path: join(dir, file), type: 'png' });
            Object.assign(entry, { status: 'ok', file, deviceType: info.deviceType });
            console.error(`[${index}/${total}] ${shot.name}`);
          }
        } catch (error) {
          failed++;
          Object.assign(entry, { status: 'failed', error: error.message, errors: [...errors] });
          console.error(`[${index}/${total}] ${shot.name}: failed: ${error.message}`);
        }
        manifest.shots[shot.name] = entry;
        save();
      }
    } finally {
      await page.close();
    }
    if (errors.length > 0) console.error(`  ${env}: ${errors.length} page error(s), first: ${errors[0]}`);
  }
  save();
  return failed;
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

const escapeHtml = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** One sheet cell: the image, or a placeholder with the reason it is missing. */
function cell(dir, sheetDir, name, manifest, missingLabel, w, h) {
  const entry = manifest?.shots?.[name];
  const file = join(dir, `${name}.png`);
  const stale = entry && entry.status !== 'ok';
  if (existsSync(file) && !stale) {
    return `<img src="${escapeHtml(relative(sheetDir, file))}" width="${w}" height="${h}" alt="${escapeHtml(name)}">`;
  }
  const reason =
    entry?.status === 'missing'
      ? entry.reason
      : entry?.status === 'failed'
        ? `capture failed: ${entry.error}`
        : 'not captured';
  return `<div class="missing" style="width:${w}px;height:${h}px"><b>${escapeHtml(missingLabel)}</b><span>${escapeHtml(reason)}</span></div>`;
}

/** The HTML of one sheet: one row per Benchmark_View, baseline left, candidate right. */
function sheetHtml({ tier, time, weather, rows, w }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(`${tier} ${time} ${weather}`)}</title>
<style>
  body { margin: 0; padding: 16px; background: #14161c; color: #e8e6e0; font: 14px/1.3 system-ui, sans-serif; width: max-content; }
  h1 { font-size: 20px; margin: 0 0 12px; }
  table { border-collapse: separate; border-spacing: 8px 6px; }
  th { text-align: left; font-weight: 600; color: #b8b4aa; }
  td.view { vertical-align: top; width: 120px; font-weight: 600; }
  img, .missing { display: block; }
  .missing { box-sizing: border-box; border: 2px dashed #6a5f80; background: #1e1b26; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 6px; text-align: center; padding: 12px; color: #c9bfe0; }
  .missing b { font-size: 18px; }
  .missing span { font-size: 12px; color: #8f88a3; }
</style></head><body>
<h1>Shot_Set · ${escapeHtml(tier)} · ${escapeHtml(time)} ${escapeHtml(weather)}</h1>
<table>
<tr><th></th><th style="width:${w}px">Spike_Baseline (2162afe)</th><th style="width:${w}px">Candidate</th></tr>
${rows.map((r) => `<tr><td class="view">${escapeHtml(r.view)}</td><td>${r.baseline}</td><td>${r.candidate}</td></tr>`).join('\n')}
</table></body></html>
`;
}

/** Builds one JPEG sheet per selected Environment of `tier`; returns the written paths. */
async function buildSheets(context, options, tier) {
  const candidateDir = join(options.out, tier);
  const baselineDir = join(options.out, 'baseline', tier);
  const sheetDir = join(options.out, 'sheets', tier);
  mkdirSync(sheetDir, { recursive: true });
  const candidateManifest = readManifest(join(candidateDir, 'manifest.json'));
  const baselineManifest = readManifest(join(baselineDir, 'manifest.json'));
  const w = Math.round(VIEWPORT.width * options.sheetScale);
  const h = Math.round(VIEWPORT.height * options.sheetScale);
  const written = [];
  const page = await context.newPage();
  try {
    for (const [env, shots] of selectShots(options, tier)) {
      const { time, weather } = shots[0];
      const rows = shots.map((shot) => ({
        view: shot.view,
        baseline: cell(baselineDir, sheetDir, shot.name, baselineManifest, 'baseline missing', w, h),
        candidate: cell(candidateDir, sheetDir, shot.name, candidateManifest, 'candidate missing', w, h),
      }));
      const htmlFile = join(sheetDir, `${env}.html`);
      writeFileSync(htmlFile, sheetHtml({ tier, time, weather, rows, w }));
      await page.setViewportSize({ width: 2 * w + 200, height: 800 });
      await page.goto(pathToFileURL(htmlFile).toString(), { waitUntil: 'load' });
      const jpg = join(sheetDir, `${env}.jpg`);
      await page.screenshot({ path: jpg, type: 'jpeg', quality: options.sheetQuality, fullPage: true });
      written.push(jpg);
      console.error(`sheet ${relative(ROOT, jpg)}`);
    }
  } finally {
    await page.close();
  }
  return written;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const anyShot = options.tiers.some((tier) => selectShots(options, tier).size > 0);
  if (!anyShot) usage('no shot matches the filters');

  let server = null;
  if (!options.sheetsOnly) {
    if (options.url !== null) {
      try {
        await waitForHttp(options.url, 5000);
      } catch {
        usage(`no server at ${options.url}; start one or leave out --url to start a release-build server`);
      }
    } else {
      server = await startViteServer(RELEASE_CONFIG);
      process.once('exit', () => server.stop());
      options.url = server.url;
      console.error(`shots: release-build server at ${options.url}`);
    }
  }

  const { browser, context } = await launchBrowser('paced');
  let failed = 0;
  try {
    if (!options.sheetsOnly) {
      const source = options.baseline ? baselineSource : candidateSource;
      for (const tier of options.tiers) {
        const dir = options.baseline ? join(options.out, 'baseline', tier) : join(options.out, tier);
        console.error(`shots: ${source.label} · ${tier} → ${relative(ROOT, dir)}`);
        failed += await captureTier(context, options, source, tier, dir);
      }
    }
    if (options.sheets) {
      for (const tier of options.tiers) await buildSheets(context, options, tier);
    }
  } finally {
    await browser.close();
    server?.stop();
  }
  if (failed > 0) console.error(`shots: ${failed} shot(s) failed; see manifest.json`);
  process.exitCode = failed > 0 ? 1 : 0;
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) await main();
