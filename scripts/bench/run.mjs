#!/usr/bin/env node
/**
 * The Benchmark_Tool runner (render-pipeline Task 1.12): `npm run bench`.
 *
 * Measures Benchmark_Runs on the `?bench` page in headless Chromium with
 * WebGPU at the Reference_Viewport. By default it starts its own Vite server
 * with `scripts/bench/vite.release.config.ts`, which serves the PlayCanvas
 * release build the research measured (decision #41); `--url` points it at an
 * existing server instead (`npm run dev` serves the debug build). Each cell of the matrix is run `--repeats` times (at least
 * 3); the report holds the median of the runs (`aggregateRuns`).
 *
 * Per run: navigate, wait for `nocityBench.ready` and the first frame, Warm_Up
 * 6 s, then sample `requestAnimationFrame` intervals for 6 s, or until the
 * Benchmark_Path or the scripted event has ended when that takes longer.
 *
 * A profiler pass then loads the same cells from a second Vite server whose
 * config aliases `playcanvas` to the profiler build, with `?gpu`, and records
 * GPU ms per render pass and the median GPU_Frame_Time. By default it covers
 * the Low WebGPU cells, which Requirement 1.4 judges by GPU time.
 *
 * Usage: npm run bench -- [flags]
 *   --url=<dev server>        an existing server; default: start a release-build server
 *   --mode=paced|uncapped     paced (vsync on) is the only pass/fail mode
 *   --repeats=N               runs per cell, default and minimum 3
 *   --quick                   the quick matrix (one city, overview and path, two Environments, events)
 *   --city=15,50              filter by Benchmark_City
 *   --view=overview,path      filter by Benchmark_View or `path`
 *   --env=midday-clear,night  filter by Environment (`time-weather`, a time, or a weather)
 *   --tier=high,low           filter by Quality_Tier
 *   --device=webgpu|webgl2    filter by device type
 *   --event=blend,lamps,tier  only these scripted events (`none` drops event cells)
 *   --profile=low|all|none    cells that get the profiler pass, default low
 *   --out=<dir>               report directory, default bench-results
 *
 * Writes `bench-results/<date>-<git-sha>.json` after every cell and prints the
 * Markdown table at the end. Exits with status 1 when a cell fails a
 * criterion, cannot be measured (`failed`), or cannot be verified
 * (`not verified`); with status 2 on a usage error.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  BENCH_EVENTS,
  BENCH_TARGETS,
  BENCH_TIERS,
  BENCH_TIMES,
  BENCH_WEATHERS,
  MIN_REPEATS,
  WARM_UP_MS,
  aggregateRuns,
  countHitches,
  defaultMatrix,
  formatTable,
  gpuFrameMedian,
  gpuPassMedians,
  median,
  percentile,
  quickMatrix,
} from '../../src/render/bench/report.ts';
import {
  PROFILE_CONFIG,
  RELEASE_CONFIG,
  ROOT,
  benchUrl,
  launchBrowser,
  pageBuild,
  startViteServer,
  waitForBench,
  waitForHttp,
} from './common.mjs';

/** Sample window after the Warm_Up, in ms. */
const SAMPLE_MS = 6000;
/** Longest wait for `nocityBench.ready` and the first frame. */
const READY_TIMEOUT_MS = 90_000;
/** A sample window with fewer intervals than this (10 fps) is discarded and retried. */
const MIN_INTERVALS_PER_SECOND = 10;
/** Retries of one run after a failed attempt. */
const MAX_RETRIES = 2;
/** Longest time a path or event may extend the sample window. */
const MAX_ACTION_MS = 60_000;
/** Requirement 1.1 and 1.2: High median and p95 Frame_Time on cities 15 and 50. */
const HIGH_MEDIAN_MS = 16.7;
const HIGH_P95_MS = 20;
/** Requirement 1.4: Low median GPU_Frame_Time on WebGPU, cities 15 and 50. */
const LOW_GPU_MS = 10;
const JUDGED_CITIES = [15, 50];

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function usage(message) {
  console.error(`bench: ${message}`);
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
        url: { type: 'string' },
        mode: { type: 'string', default: 'paced' },
        repeats: { type: 'string', default: String(MIN_REPEATS) },
        quick: { type: 'boolean', default: false },
        city: { type: 'string' },
        view: { type: 'string' },
        env: { type: 'string' },
        tier: { type: 'string' },
        device: { type: 'string' },
        event: { type: 'string' },
        profile: { type: 'string', default: 'low' },
        out: { type: 'string', default: 'bench-results' },
      },
    }).values;
  } catch (error) {
    usage(error.message);
  }
  if (!['paced', 'uncapped'].includes(parsed.mode)) usage(`--mode must be paced or uncapped`);
  if (!['low', 'all', 'none'].includes(parsed.profile)) usage(`--profile must be low, all, or none`);
  const repeats = Number(parsed.repeats);
  if (!Number.isInteger(repeats) || repeats < MIN_REPEATS)
    usage(`--repeats must be an integer of at least ${MIN_REPEATS}`);
  const envNames = [...BENCH_TIMES, ...BENCH_WEATHERS];
  for (const time of BENCH_TIMES) for (const weather of BENCH_WEATHERS) envNames.push(`${time}-${weather}`);
  const cities = list(parsed.city, ['15', '50', '150'], 'city')?.map(Number) ?? null;
  return {
    url: parsed.url === undefined ? null : parsed.url.endsWith('/') ? parsed.url : `${parsed.url}/`,
    mode: parsed.mode,
    repeats,
    quick: parsed.quick,
    cities,
    views: list(parsed.view, BENCH_TARGETS, 'view'),
    envs: list(parsed.env, envNames, 'env'),
    tiers: list(parsed.tier, BENCH_TIERS, 'tier'),
    devices: list(parsed.device, ['webgpu', 'webgl2'], 'device'),
    events: list(parsed.event, [...BENCH_EVENTS, 'none'], 'event'),
    profile: parsed.profile,
    out: parsed.out,
  };
}

/**
 * The cells to run: the quick or the default matrix, filtered. With `--event`,
 * only the named event cells run (their view and Environment are fixed by the
 * event, so `--view` and `--env` do not apply to them).
 */
function selectCells(options) {
  const quickCity = options.cities?.length === 1 ? options.cities[0] : 15;
  const base = options.quick ? quickMatrix(quickCity) : defaultMatrix();
  const envMatches = (cell) =>
    !options.envs ||
    options.envs.some((e) => e === cell.time || e === cell.weather || e === `${cell.time}-${cell.weather}`);
  return base.filter((cell) => {
    if (options.cities && !options.cities.includes(cell.city)) return false;
    if (options.tiers && !options.tiers.includes(cell.tier)) return false;
    if (options.devices && !options.devices.includes(cell.device)) return false;
    if (options.events) {
      if (options.events.includes('none')) return cell.event === undefined && filterView(cell) && envMatches(cell);
      return cell.event !== undefined && options.events.includes(cell.event);
    }
    return filterView(cell) && envMatches(cell);
  });

  function filterView(cell) {
    return !options.views || options.views.includes(cell.view);
  }
}

/** Whether a cell gets the profiler pass. WebGL 2 cells are outside Requirement 1.4. */
function wantsProfile(cell, profile) {
  if (profile === 'none') return false;
  if (profile === 'all') return true;
  return cell.tier === 'low' && cell.device === 'webgpu';
}

function cellName(cell) {
  const parts = [`city ${cell.city}`, cell.view, `${cell.time}-${cell.weather}`, cell.tier, cell.device];
  if (cell.event) parts.push(`event ${cell.event}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// One run in the page
// ---------------------------------------------------------------------------

/**
 * Runs inside the page (serialized by Playwright; it must not use outer
 * variables). Records every `requestAnimationFrame` interval from the start of
 * the Warm_Up, starts the path or event when the sample window opens, and
 * keeps sampling until both the window and the action have ended.
 */
async function sampleInPage({ warmUpMs, sampleMs, maxActionMs, action, gpu }) {
  const bench = window.nocityBench;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const intervals = [];
  const gpuFrames = [];
  const peak = { drawCalls: 0, meshInstances: 0, realLights: 0 };
  let last = await nextFrame();
  const start = last;
  while (last - start < warmUpMs) {
    const t = await nextFrame();
    intervals.push(t - last);
    last = t;
  }
  const warmUpFrames = intervals.length;
  const before = bench.stats();
  let actionDone = action === null;
  let actionError = null;
  if (action !== null) {
    const promise = action.kind === 'path' ? bench.runPath() : bench.runEvent(action.event);
    promise.then(
      () => (actionDone = true),
      (error) => {
        actionError = String(error);
        actionDone = true;
      },
    );
  }
  const sampleStart = last;
  let lastVersion = bench.gpuFrameVersion();
  let lastStats = -Infinity;
  let timedOut = false;
  while (last - sampleStart < sampleMs || !actionDone) {
    const t = await nextFrame();
    intervals.push(t - last);
    last = t;
    if (gpu) {
      const version = bench.gpuFrameVersion();
      if (version >= 0 && version !== lastVersion) {
        lastVersion = version;
        gpuFrames.push(bench.gpuPasses());
      }
    }
    if (t - lastStats >= 250) {
      lastStats = t;
      const s = bench.stats();
      peak.drawCalls = Math.max(peak.drawCalls, s.drawCalls);
      peak.meshInstances = Math.max(peak.meshInstances, s.meshInstances);
      peak.realLights = Math.max(peak.realLights, s.realLights);
    }
    if (t - sampleStart > sampleMs + maxActionMs) {
      timedOut = true;
      break;
    }
  }
  const after = bench.stats();
  return {
    intervals,
    warmUpFrames,
    gpuFrames,
    peak,
    shadersBefore: before.shaders,
    shadersAfter: after.shaders,
    deviceType: after.deviceType,
    firstFrameMs: bench.firstFrameMs,
    buildings: bench.buildings,
    actionError,
    timedOut,
  };
}

/** One attempt at one run. Throws with the console errors when it cannot be measured. */
async function attemptRun(context, baseUrl, cell, gpu) {
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  const extra = {};
  if (cell.device === 'webgl2') extra.device = 'webgl2';
  if (gpu) extra.gpu = '';
  const view = cell.view === 'path' ? 'overview' : cell.view;
  const url = benchUrl(baseUrl, { ...cell, view }, extra);
  try {
    await page.goto(url, { waitUntil: 'load', timeout: READY_TIMEOUT_MS });
    try {
      await waitForBench(page, READY_TIMEOUT_MS);
    } catch {
      throw new Error('the bench page never reached ready');
    }
    const action = cell.event ? { kind: 'event', event: cell.event } : cell.view === 'path' ? { kind: 'path' } : null;
    const raw = await page.evaluate(sampleInPage, {
      warmUpMs: WARM_UP_MS,
      sampleMs: SAMPLE_MS,
      maxActionMs: MAX_ACTION_MS,
      action,
      gpu,
    });
    if (raw.actionError) throw new Error(`the ${action.kind} failed: ${raw.actionError}`);
    if (raw.timedOut) throw new Error(`the ${action?.kind ?? 'run'} did not end within ${MAX_ACTION_MS} ms`);
    if (raw.deviceType !== cell.device) throw new Error(`requested ${cell.device} but the page runs ${raw.deviceType}`);
    const sample = raw.intervals.slice(raw.warmUpFrames);
    const sampledMs = sample.reduce((sum, v) => sum + v, 0);
    if (sample.length < (MIN_INTERVALS_PER_SECOND * sampledMs) / 1000 || sample.length < 2) {
      throw new Error(`too few intervals: ${sample.length} in ${sampledMs.toFixed(0)} ms`);
    }
    return {
      medianMs: median(sample),
      p95Ms: percentile(sample, 95),
      meanMs: sampledMs / sample.length,
      hitches: countHitches(raw.intervals, WARM_UP_MS),
      intervals: sample.length,
      sampledMs,
      drawCalls: raw.peak.drawCalls,
      meshInstances: raw.peak.meshInstances,
      realLights: raw.peak.realLights,
      deviceType: raw.deviceType,
      shadersBefore: raw.shadersBefore,
      shadersAfter: raw.shadersAfter,
      firstFrameMs: raw.firstFrameMs,
      buildings: raw.buildings,
      gpuFrames: raw.gpuFrames.length,
      gpuFrameMs: gpuFrameMedian(raw.gpuFrames),
      gpuPassMs: gpuPassMedians(raw.gpuFrames),
    };
  } catch (error) {
    error.consoleErrors = errors;
    throw error;
  } finally {
    await page.close();
  }
}

/** One run with up to `MAX_RETRIES` retries; returns `{ ok, run | errors }`. */
async function measureRun(context, baseUrl, cell, gpu, label) {
  const failures = [];
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return { ok: true, run: await attemptRun(context, baseUrl, cell, gpu) };
    } catch (error) {
      failures.push({ attempt: attempt + 1, message: error.message, consoleErrors: error.consoleErrors ?? [] });
      console.error(`  ${label}: attempt ${attempt + 1} discarded: ${error.message}`);
    }
  }
  return { ok: false, failures };
}

/**
 * Loads the bench page once so the measured runs start with a warm cache.
 * Returns the PlayCanvas build the page runs (`release`, `debug`, `profiler`).
 */
async function warmCache(context, baseUrl) {
  const page = await context.newPage();
  try {
    await page.goto(benchUrl(baseUrl, { city: 15, time: 'midday', weather: 'clear', tier: 'high', view: 'overview' }));
    await waitForBench(page, READY_TIMEOUT_MS);
    return await pageBuild(page);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Aggregation and verdicts
// ---------------------------------------------------------------------------

function aggregatePasses(perRun) {
  if (perRun.some((p) => p === 'unsupported')) return 'unsupported';
  const names = new Set(perRun.flatMap((p) => Object.keys(p)));
  const result = {};
  for (const name of [...names].sort()) {
    const values = perRun.map((p) => p[name]).filter((v) => v !== undefined);
    // A pass seen in fewer than MIN_REPEATS runs has no backed median; leave it out.
    if (values.length >= MIN_REPEATS) result[name] = aggregateRuns(values);
  }
  return result;
}

/** The `BenchRun` of a cell: the median of each field over the repeats. */
function aggregateCell(cell, mode, runs, profileRuns) {
  const agg = (key) => aggregateRuns(runs.map((r) => r[key]));
  const gpuRuns = profileRuns ?? [];
  const gpuSupported = gpuRuns.length >= MIN_REPEATS && gpuRuns.every((r) => r.gpuFrameMs !== 'unsupported');
  const run = {
    city: cell.city,
    view: cell.view,
    time: cell.time,
    weather: cell.weather,
    tier: cell.tier,
    device: cell.device,
    mode,
    ...(cell.event ? { event: cell.event } : {}),
    medianMs: agg('medianMs'),
    p95Ms: agg('p95Ms'),
    ...(mode === 'uncapped' ? { meanMs: agg('meanMs') } : {}),
    hitches: agg('hitches'),
    drawCalls: agg('drawCalls'),
    meshInstances: agg('meshInstances'),
    realLights: agg('realLights'),
    gpuPassMs: gpuSupported ? aggregatePasses(gpuRuns.map((r) => r.gpuPassMs)) : 'unsupported',
    gpuFrameMs: gpuSupported ? aggregateRuns(gpuRuns.map((r) => r.gpuFrameMs)) : 'unsupported',
    shadersBefore: agg('shadersBefore'),
    shadersAfter: agg('shadersAfter'),
    firstFrameMs: agg('firstFrameMs'),
  };
  return run;
}

/** Rounds to 0.01 ms so timer quantization does not decide a verdict. */
const round = (ms) => Math.round(ms * 100) / 100;

/**
 * Judges one aggregated cell against Requirement 1. Returns the verdict
 * (`pass`, `fail`, `not verified`, `recorded`, or `diagnostic`) and reasons.
 */
function judge(run, cellRuns) {
  const reasons = [];
  let judged = false;
  let notVerified = false;
  const judgedCity = JUDGED_CITIES.includes(run.city);
  if (run.mode === 'paced' && run.tier === 'high' && run.device === 'webgpu' && judgedCity) {
    judged = true;
    if (round(run.medianMs) > HIGH_MEDIAN_MS)
      reasons.push(`median ${run.medianMs.toFixed(2)} ms > ${HIGH_MEDIAN_MS} ms (1.1)`);
    if (round(run.p95Ms) > HIGH_P95_MS) reasons.push(`p95 ${run.p95Ms.toFixed(2)} ms > ${HIGH_P95_MS} ms (1.2)`);
  }
  if (run.tier === 'low' && run.device === 'webgpu' && judgedCity) {
    judged = true;
    if (run.gpuFrameMs === 'unsupported') notVerified = true;
    else if (round(run.gpuFrameMs) > LOW_GPU_MS)
      reasons.push(`GPU frame ${run.gpuFrameMs.toFixed(2)} ms > ${LOW_GPU_MS} ms (1.4)`);
  }
  if (run.mode === 'paced') {
    // Any Hitch in any repeat counts, not only the median (1.5).
    const worst = Math.max(...cellRuns.map((r) => r.hitches));
    if (worst > 0) {
      judged = true;
      reasons.push(`${worst} Hitch${worst === 1 ? '' : 'es'} in a repeat (1.5)`);
    }
  }
  if (run.event) {
    judged = true;
    const grew = cellRuns.filter((r) => r.shadersAfter !== r.shadersBefore);
    if (grew.length > 0) reasons.push(`shaders compiled during the event in ${grew.length} repeat(s) (1.5, 5.4)`);
  }
  if (notVerified) reasons.push('1.4 not verified: no GPU timings (profiler pass skipped, or no timestamp queries)');
  if (reasons.length > (notVerified ? 1 : 0)) return { verdict: 'fail', reasons };
  if (notVerified) return { verdict: 'not verified', reasons };
  if (judged) return { verdict: 'pass', reasons };
  return { verdict: run.mode === 'uncapped' ? 'diagnostic' : 'recorded', reasons };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function reportPath(outDir) {
  const sha = git(['rev-parse', '--short', 'HEAD']) || 'nogit';
  const dirty = git(['status', '--porcelain']).length > 0 ? '-dirty' : '';
  const stamp = new Date()
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/:/g, '-');
  return { file: join(ROOT, outDir, `${stamp}-${sha}${dirty}.json`), sha: `${sha}${dirty}` };
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const cells = selectCells(options);
  if (cells.length === 0) usage('no matrix cell matches the filters');

  if (options.url !== null) {
    try {
      await waitForHttp(options.url, 5000);
    } catch {
      usage(`no server at ${options.url}; start one or leave out --url to start a release-build server`);
    }
  }

  const profiled = cells.filter((cell) => wantsProfile(cell, options.profile));
  const { file, sha } = reportPath(options.out);
  mkdirSync(join(ROOT, options.out), { recursive: true });
  console.error(
    `bench: ${cells.length} cell(s) × ${options.repeats} repeats, mode ${options.mode}; profiler pass on ${profiled.length} cell(s)`,
  );

  let profileServer = null;
  let releaseServer = null;
  const stopServer = () => {
    profileServer?.stop();
    releaseServer?.stop();
  };
  process.once('exit', stopServer);
  process.once('SIGINT', () => {
    stopServer();
    process.exit(130);
  });

  if (options.url === null) {
    releaseServer = await startViteServer(RELEASE_CONFIG);
    options.url = releaseServer.url;
    console.error(`bench: release-build server at ${options.url}`);
  }

  const { browser, context, args } = await launchBrowser(options.mode);
  const report = {
    createdAt: new Date().toISOString(),
    gitSha: sha,
    url: options.url,
    /** PlayCanvas build of the Frame_Time runs, detected in the page. */
    build: null,
    profileUrl: null,
    /** PlayCanvas build of the profiler pass, detected in the page. */
    profileBuild: null,
    mode: options.mode,
    repeats: options.repeats,
    browser: browser.version(),
    chromiumArgs: args,
    viewport: { width: 1366, height: 768, deviceScaleFactor: 1 },
    warmUpMs: WARM_UP_MS,
    sampleMs: SAMPLE_MS,
    cells: [],
  };
  const save = () => writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);

  try {
    report.build = await warmCache(context, options.url);
    console.error(`bench: Frame_Time runs use the PlayCanvas ${report.build} build`);
    if (report.build !== 'release')
      console.error('bench: warning: numbers are not comparable with the research (release build)');
    if (profiled.length > 0) {
      profileServer = await startViteServer(PROFILE_CONFIG);
      report.profileUrl = profileServer.url;
      report.profileBuild = await warmCache(context, profileServer.url);
      console.error(`bench: profiler pass uses the PlayCanvas ${report.profileBuild} build`);
    }

    for (const [index, cell] of cells.entries()) {
      const name = cellName(cell);
      console.error(`[${index + 1}/${cells.length}] ${name}`);
      const runs = [];
      const failures = [];
      for (let r = 0; r < options.repeats && failures.length === 0; r++) {
        const result = await measureRun(context, options.url, cell, false, `run ${r + 1}`);
        if (result.ok) runs.push(result.run);
        else failures.push(...result.failures);
      }
      const entry = {
        cell,
        status: 'failed',
        verdict: 'failed',
        reasons: [],
        run: null,
        repeats: runs,
        profileRepeats: [],
        failures,
      };
      if (failures.length === 0) {
        let profileRuns = null;
        if (wantsProfile(cell, options.profile)) {
          profileRuns = [];
          for (let r = 0; r < options.repeats; r++) {
            const result = await measureRun(context, profileServer.url, cell, true, `profile ${r + 1}`);
            if (result.ok) profileRuns.push(result.run);
            else {
              entry.profileFailures = result.failures;
              break;
            }
          }
          entry.profileRepeats = profileRuns;
        }
        const run = aggregateCell(cell, options.mode, runs, profileRuns);
        const { verdict, reasons } = judge(run, runs);
        Object.assign(entry, {
          status: 'ok',
          verdict,
          reasons,
          run,
          gpuSource: profileRuns ? 'profiler' : 'not measured',
        });
        console.error(
          `  median ${run.medianMs.toFixed(2)} ms, p95 ${run.p95Ms.toFixed(2)} ms, GPU ${
            run.gpuFrameMs === 'unsupported' ? 'unsupported' : `${run.gpuFrameMs.toFixed(2)} ms`
          } → ${verdict}${reasons.length ? `: ${reasons.join('; ')}` : ''}`,
        );
      } else {
        entry.reasons = [failures.at(-1).message];
        console.error(`  failed: ${entry.reasons[0]}`);
      }
      report.cells.push(entry);
      save();
    }
  } finally {
    await browser.close();
    stopServer();
  }

  const done = report.cells.filter((c) => c.status === 'ok');
  console.log(`Build: ${report.build}${report.profileBuild ? `; profiler pass: ${report.profileBuild}` : ''}`);
  console.log(formatTable(done.map((c) => c.run)));
  const flagged = report.cells.filter(
    (c) => c.verdict !== 'pass' && c.verdict !== 'recorded' && c.verdict !== 'diagnostic',
  );
  console.log('');
  const counts = {};
  for (const c of report.cells) counts[c.verdict] = (counts[c.verdict] ?? 0) + 1;
  console.log(
    `Verdicts: ${Object.entries(counts)
      .map(([k, v]) => `${v} ${k}`)
      .join(', ')}`,
  );
  for (const c of flagged) {
    console.log(`- ${c.verdict}: ${cellName(c.cell)}${c.reasons.length ? ` (${c.reasons.join('; ')})` : ''}`);
    for (const f of c.failures ?? []) {
      for (const message of f.consoleErrors.slice(0, 5)) console.log(`  console: ${message}`);
    }
  }
  console.log('');
  console.log(`Report: ${file}`);
  process.exitCode = flagged.length > 0 ? 1 : 0;
}

await main();
