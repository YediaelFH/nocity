#!/usr/bin/env node
/**
 * City Renderer Task 1.3 blockout capture: the revised spatial composition.
 *
 * This runner is a thin adapter over the existing Shot_Set machinery in
 * `shots.mjs` and browser/server helpers in `common.mjs`. It does not duplicate
 * screenshot, manifest, settle or Playwright capture logic. The page exposes
 * the revised shot matrix and the review comparison data; this script groups
 * those shots by `time-weather`, passes them to `captureTier`, and reports any
 * `missing` capture (which the legacy failed-only counter does not count).
 *
 * The page is the review-only `?blockout` route:
 * - a composed fragment of the larger city west, north and south, with the
 *   canal and its bridge on the east edge and the elevated railway behind the
 *   north frontage,
 * - four public rooms (fountain plaza, market terrace, pocket park and
 *   canal-side promenade) shared by the empty reserved sites,
 * - four manual masses on reserved `[0,0]`…`[3,0]` (café initial/grown and
 *   apartment initial/grown) in the opening block,
 * - every other site empty, so zero-note shots hide all four,
 * - lot overlay and entry markers for envelope / entrance comparison.
 *
 * Output: `bench-results/city-renderer/<run-id>/01-blockout/shots/` by default,
 * with PNGs, `manifest.json`, and a reproducible `comparison.json`.
 *
 * Usage:
 *   node scripts/bench/city-blockout-shots.mjs [flags]
 *   --run=<id>          Output run id, default a UTC timestamp
 *   --out=<dir>         Output shots directory (default as above)
 *   --url=<server>      Existing server; default starts the release-build server
 *   --settle=<ms>       Rendered time before each screenshot, default 1500
 *   --view=<id,...>     Only these shot ids or full names
 *   --light=neutral,warm Only these review lights
 *   --probe             Capture the Task 3.1 contract probe on `?blockout&probe=1`
 *                       into `bench-results/city-renderer/<run>/02-contract-feasibility/`
 *                       and write `probe.json` instead of `comparison.json`
 *   --proof             Capture the Task 5.1 assembly proof on `?blockout&proof=1`
 *                       into `bench-results/city-renderer/<run>/02-contract-feasibility/proof/`
 *                       and write `proof.json` (bounds, anchors, invariants)
 *   --forms             Capture the Task 7.1/8 initial forms on `?blockout&forms=1`
 *                       into `bench-results/city-renderer/<run>/03-architecture-material/shots/`
 *                       and write `forms.json` (bounds, anchors, fit, depth)
 *   --smoke             Short filter: neutral zero-overview, compare-overview, compare-overlay
 *
 * The output directory must be absent or empty. This runner never deletes a
 * caller path; use a fresh `--run` (the default) or an empty `--out`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { RELEASE_CONFIG, ROOT, launchBrowser, pageBuild, startViteServer, waitForHttp } from './common.mjs';
import { captureTier } from './shots.mjs';

const GATE = '01-blockout';
const PROBE_GATE = '02-contract-feasibility';
const PROOF_GATE = '02-contract-feasibility/proof';
const FORMS_GATE = '03-architecture-material';
const READY_TIMEOUT_MS = 90_000;
const TIER = 'high';
const SMOKE_IDS = new Set(['zero-overview', 'compare-overview', 'compare-overlay']);
const PROBE_SMOKE_IDS = new Set([
  'probe-initial-decorated-probeStreet',
  'probe-changed-decorated-probeStreet',
  'probe-initial-bare-probeStreet',
  'probe-changed-bare-probeStreet',
]);
const PROOF_SMOKE_IDS = new Set([
  'proof-initial-probeStreet',
  'proof-developed-probeStreet',
  'proof-initial-proofClose',
  'proof-developed-proofClose',
]);
const FORMS_SMOKE_IDS = new Set([
  'forms-overview',
  'forms-street',
  'cafe-near',
  'apartment-front',
  'apartment-near',
]);
const LIGHTS = ['neutral', 'warm'];

function usage(message) {
  console.error(`city-blockout-shots: ${message}`);
  process.exit(2);
}

function parseOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      options: {
        run: { type: 'string' },
        out: { type: 'string' },
        url: { type: 'string' },
        settle: { type: 'string', default: '1500' },
        view: { type: 'string' },
        light: { type: 'string' },
        smoke: { type: 'boolean', default: false },
        probe: { type: 'boolean', default: false },
        proof: { type: 'boolean', default: false },
        forms: { type: 'boolean', default: false },
      },
    }).values;
  } catch (error) {
    usage(error.message);
  }

  const modes = [parsed.probe, parsed.proof, parsed.forms].filter(Boolean).length;
  if (modes > 1) usage('--probe, --proof and --forms are separate review modes; pass only one');
  const settle = Number(parsed.settle);
  if (!Number.isFinite(settle) || settle < 0) usage('--settle must be a number of milliseconds');
  const run = parsed.run ?? new Date().toISOString().replace(/[:.]/g, '-');
  const gate = parsed.forms ? FORMS_GATE : parsed.proof ? PROOF_GATE : parsed.probe ? PROBE_GATE : GATE;
  const out = parsed.out
    ? isAbsolute(parsed.out)
      ? parsed.out
      : join(ROOT, parsed.out)
    : join(ROOT, 'bench-results', 'city-renderer', run, gate, 'shots');
  const views =
    parsed.view === undefined
      ? null
      : parsed.view
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
  const lights =
    parsed.light === undefined
      ? null
      : parsed.light
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);

  for (const light of lights ?? []) {
    if (!LIGHTS.includes(light)) usage(`unknown light "${light}"; expected ${LIGHTS.join(', ')}`);
  }

  return {
    run,
    out,
    url: parsed.url ?? null,
    settle,
    views,
    lights,
    smoke: parsed.smoke,
    probe: parsed.probe,
    proof: parsed.proof,
    forms: parsed.forms,
  };
}

/** Refuses any existing non-empty output path; never deletes a caller path. */
function prepareOutput(out) {
  if (existsSync(out)) {
    if (!statSync(out).isDirectory()) usage(`output path ${out} is not a directory`);
    if (readdirSync(out).length > 0) usage(`output directory ${out} is not empty; use a fresh --run or an empty --out`);
  }
  mkdirSync(out, { recursive: true });
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function blockoutUrl(base, { time, weather, probe, proof, forms }) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('blockout', '');
  if (probe) params.set('probe', '1');
  if (proof) params.set('proof', '1');
  if (forms) params.set('forms', '1');
  params.set('time', time);
  params.set('weather', weather);
  params.set('quality', TIER);
  params.set('ui', '0');
  url.search = params.toString().replace(/(^|&)(blockout|probe|proof|forms)=(?=&|$)/g, '$1$2');
  return url.toString();
}

/** Set before capture so the module-level source opens the right review route. */
let reviewMode = 'blockout';

/** The capture source for the `?blockout` review route. */
const shotByName = new Map();
const source = {
  label: 'city-blockout',
  async open(page, base, _tier, time, weather) {
    await page.goto(
      blockoutUrl(base, {
        time,
        weather,
        probe: reviewMode === 'probe',
        proof: reviewMode === 'proof',
        forms: reviewMode === 'forms',
      }),
      {
        waitUntil: 'load',
        timeout: READY_TIMEOUT_MS,
      },
    );
    await page.waitForFunction(() => window.nocityBlockout?.ready === true, null, {
      timeout: READY_TIMEOUT_MS,
      polling: 100,
    });
    return page.evaluate(() => ({ deviceType: window.nocityBlockout.deviceType }));
  },
  async show(page, name) {
    return page.evaluate((shotName) => window.nocityBlockout.setShot(shotName), name);
  },
};

function selectShots(matrix, options) {
  let selected = matrix;
  if (options.smoke) {
    const ids = options.forms
      ? FORMS_SMOKE_IDS
      : options.proof
        ? PROOF_SMOKE_IDS
        : options.probe
          ? PROBE_SMOKE_IDS
          : SMOKE_IDS;
    selected = selected.filter((shot) => shot.meta.light === 'neutral' && ids.has(shot.id));
  }
  if (options.lights) selected = selected.filter((shot) => options.lights.includes(shot.meta.light));
  if (options.views) {
    selected = selected.filter((shot) => options.views.includes(shot.id) || options.views.includes(shot.name));
  }
  return selected;
}

function groupShots(selected) {
  const groups = new Map();
  for (const shot of selected) {
    const key = `${shot.time}-${shot.weather}`;
    if (!groups.has(key)) groups.set(key, []);
    const captureShot = {
      name: shot.name,
      view: shot.name,
      time: shot.time,
      weather: shot.weather,
      meta: { ...shot.meta, group: key },
    };
    groups.get(key).push(captureShot);
    shotByName.set(captureShot.name, captureShot);
  }
  return groups;
}

function readManifest(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function cameraClose(a, b) {
  if (!a || !b) return false;
  const values = [
    [a.target.x, b.target.x],
    [a.target.y, b.target.y],
    [a.target.z, b.target.z],
    [a.yaw, b.yaw],
    [a.pitch, b.pitch],
    [a.distance, b.distance],
  ];
  return values.every(([left, right]) => Math.abs(left - right) < 1e-6);
}

function checkTiedPoses(manifest, expected) {
  const byKey = new Map();
  for (const name of expected) {
    const shot = shotByName.get(name);
    if (!shot?.meta.camera) continue;
    const key = `${shot.meta.light}:${shot.meta.pose}`;
    const previous = byKey.get(key);
    if (previous && !cameraClose(previous.meta.camera, shot.meta.camera)) {
      return `pose ${key} is not tied between matched states`;
    }
    byKey.set(key, shot);
  }
  for (const [key, shot] of byKey) {
    if (manifest.shots?.[shot.name]?.status !== 'ok') continue;
    if (!shot.meta.camera) return `pose ${key} has no recorded camera state`;
  }
  return null;
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  reviewMode = options.forms ? 'forms' : options.proof ? 'proof' : options.probe ? 'probe' : 'blockout';
  prepareOutput(options.out);

  let server = null;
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
    console.error(`city-blockout-shots: release-build server at ${options.url}`);
  }

  const { browser, context } = await launchBrowser('paced');
  try {
    // Probe the page once for its deterministic shot matrix and review data.
    const probe = await context.newPage();
    let matrix;
    let comparison;
    let probeData;
    let proofData;
    let formsData;
    let probeBuild;
    try {
      const info = await source.open(probe, options.url, TIER, 'midday', 'clear');
      matrix = await probe.evaluate(() => window.nocityBlockout.shotMatrix());
      comparison =
        options.probe || options.proof || options.forms ? null : await probe.evaluate(() => window.nocityBlockout.comparison());
      probeData = options.probe ? await probe.evaluate(() => window.nocityBlockout.probe()) : null;
      proofData = options.proof ? await probe.evaluate(() => window.nocityBlockout.proof()) : null;
      formsData = options.forms ? await probe.evaluate(() => window.nocityBlockout.forms()) : null;
      probeBuild = await pageBuild(probe);
      if (!Array.isArray(matrix) || matrix.length === 0) throw new Error('the blockout page exposed no shot matrix');
      if (new Set(matrix.map((shot) => shot.name)).size !== matrix.length)
        throw new Error('the blockout shot matrix has duplicate names');
      if (options.probe && !probeData) throw new Error('the probe page exposed no contract-probe data');
      if (options.proof && !proofData) throw new Error('the proof page exposed no assembly-proof data');
      if (options.forms && !formsData) throw new Error('the forms page exposed no initial-form data');
      if (options.forms && formsData.forms?.length !== 2) throw new Error('the forms page did not expose both families');
      // Resolve each pose once before capture, so the manifest records the pose
      // actually applied and tied states can be checked without trusting names.
      for (const shot of matrix) {
        const camera = await probe.evaluate((name) => {
          const shown = window.nocityBlockout.setShot(name);
          return shown ? window.nocityBlockout.cameraState() : null;
        }, shot.name);
        if (!camera) throw new Error(`the blockout page cannot show ${shot.name}`);
        shot.meta.camera = camera;
      }
      console.error(`city-blockout-shots: probe build=${probeBuild} backend=${info.deviceType}`);
    } finally {
      await probe.close();
    }

    const selected = selectShots(matrix, options);
    if (selected.length === 0) usage('no shot matches the filters');
    const groups = groupShots(selected);
    const expected = selected.map((shot) => shot.name);

    console.error(`city-blockout-shots: ${expected.length} shot(s) in ${groups.size} environment(s)`);
    const failed = await captureTier(context, { url: options.url, settle: options.settle }, source, TIER, options.out, {
      city: options.forms
        ? 'Nocity initial forms (review-only café and apartment through the B boundary)'
        : options.proof
          ? 'Nocity assembly proof (review-only café on site 0,0, B boundary)'
          : options.probe
            ? 'Nocity contract probe (review-only café on site 0,0)'
            : 'Nocity blockout (opening + composed city fragment)',
      gitSha: git(['rev-parse', '--short', 'HEAD']) || 'nogit',
      metadata: {
        scene: options.forms
          ? 'city-assembly-forms'
          : options.proof
            ? 'city-assembly-proof'
            : options.probe
              ? 'city-contract-probe'
              : 'city-blockout',
        gate: options.forms ? FORMS_GATE : options.proof ? PROOF_GATE : options.probe ? PROBE_GATE : GATE,
        run: options.run,
        noteBinding: 'none',
        reviewLayer: options.forms
          ? 'review-only initial forms from the B assemblers at the approved café and apartment sites; intent initial only'
          : options.proof
            ? 'review-only café through the B assembly boundary; initial/developed differ only in architectural intent, state snapshot constant'
            : options.probe
              ? 'review-only café built through Descriptor -> buildBlueprint; initial/changed by floor count, decoration on/off'
              : 'four manual masses on reserved sites; canal, viaduct and public rooms ambient',
        lights: [...groups.keys()],
        reviewData: options.forms ? 'forms.json' : options.proof ? 'proof.json' : options.probe ? 'probe.json' : 'comparison.json',
        ...(options.proof || options.probe || options.forms ? {} : { comparison }),
      },
      groups,
    });

    const manifestFile = join(options.out, 'manifest.json');
    const manifest = readManifest(manifestFile);
    if (manifest.tier !== TIER) throw new Error(`manifest tier is ${manifest.tier}, expected ${TIER}`);
    if (!manifest.build || !manifest.deviceType || !manifest.viewport)
      throw new Error('manifest is missing build, backend or viewport');
    const statuses = expected.map((name) => ({ name, entry: manifest.shots?.[name] }));
    const missing = statuses.filter(({ entry }) => entry?.status === 'missing');
    const failedEntries = statuses.filter(({ entry }) => entry?.status !== 'ok' && entry?.status !== 'missing');
    const filesMissing = statuses.filter(
      ({ name, entry }) => entry?.status === 'ok' && !existsSync(join(options.out, `${name}.png`)),
    );
    const noCamera = statuses.filter(({ entry }) => entry?.status === 'ok' && !entry.camera);
    const tiedPoseError = checkTiedPoses(manifest, expected);

    const metadata = {
      generatedAt: new Date().toISOString(),
      run: options.run,
      gitSha: manifest.gitSha,
      build: manifest.build ?? probeBuild,
      deviceType: manifest.deviceType,
      viewport: manifest.viewport,
      settleMs: manifest.settleMs,
      manifest: 'manifest.json',
    };
    if (options.forms) {
      writeFileSync(join(options.out, 'forms.json'), `${JSON.stringify({ ...formsData, ...metadata }, null, 2)}\n`);
    } else if (options.proof) {
      writeFileSync(join(options.out, 'proof.json'), `${JSON.stringify({ ...proofData, ...metadata }, null, 2)}\n`);
    } else if (options.probe) {
      writeFileSync(join(options.out, 'probe.json'), `${JSON.stringify({ ...probeData, ...metadata }, null, 2)}\n`);
    } else {
      writeFileSync(
        join(options.out, 'comparison.json'),
        `${JSON.stringify({ ...comparison, ...metadata }, null, 2)}\n`,
      );
    }

    for (const { name, entry } of statuses) {
      if (entry?.status === 'ok') continue;
      const reason = entry?.status === 'missing' ? entry.reason : (entry?.error ?? entry?.status ?? 'not captured');
      console.error(`  ${entry?.status === 'missing' ? 'MISSING' : 'FAILED'} ${name}: ${reason}`);
    }
    for (const { name } of filesMissing) console.error(`  MISSING FILE ${name}.png`);
    for (const { name } of noCamera) console.error(`  MISSING CAMERA POSE ${name}`);

    const ok = expected.length - missing.length - failedEntries.length - filesMissing.length - noCamera.length;
    console.error(
      `city-blockout-shots: ${ok}/${expected.length} ok · ${missing.length} missing · ${failedEntries.length} failed · ${filesMissing.length} missing-file · ${noCamera.length} missing-pose`,
    );
    console.error(
      `  output=${relative(ROOT, options.out)} build=${manifest.build ?? probeBuild} backend=${manifest.deviceType} viewport=${JSON.stringify(manifest.viewport)}`,
    );
    if (tiedPoseError) console.error(`  POSE CHECK FAILED: ${tiedPoseError}`);
    if (
      failed > 0 ||
      missing.length > 0 ||
      failedEntries.length > 0 ||
      filesMissing.length > 0 ||
      noCamera.length > 0 ||
      tiedPoseError !== null
    ) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server?.stop();
  }
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) await main();
