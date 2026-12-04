#!/usr/bin/env node
/**
 * Old-vs-city2 capture for the production integration workstream.
 *
 * For each light state it opens the old `?place` page and the `?city2` page on
 * the same district, jumps both to `street` and `overview`, and writes matched
 * PNGs plus a manifest. WebGL2 is forced and asserted; a uniform frame (ImageMagick
 * standard deviation < 0.1) is a failure and never replaces a previous image.
 *
 * Run once: `node src/render/production/integration/capture.mjs`
 * Output: /home/rikuu/nocity-morning-review/production/integration/
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  RELEASE_CONFIG,
  VIEWPORT,
  launchBrowser,
  pageBuild,
  startViteServer,
} from '../../../../scripts/bench/common.mjs';

const OUT = '/home/rikuu/nocity-morning-review/production/integration';
const MANIFEST = join(OUT, 'manifest.json');
const LIGHTS = ['warm', 'neutral'];
const ANCHORS = ['street', 'overview'];
const SOURCES = ['place', 'production', 'c2'];
const DEFAULT_SOURCES = ['place'];
const READY_TIMEOUT_MS = 120_000;
const SETTLE_MS = 1500;
const MIN_STDDEV = 0.1;
const ATTEMPTS = 3;

function gitSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function renderFor(ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => (now - start >= ms ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
}

function standardDeviation(file) {
  const text = execFileSync('magick', ['identify', '-format', '%[fx:standard_deviation]', file], {
    encoding: 'utf8',
  }).trim();
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`magick returned "${text}"`);
  return value;
}

function oldUrl(base, light) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('place', '');
  params.set('fixture', 'none');
  params.set('time', light === 'warm' ? 'dusk' : 'midday');
  params.set('weather', 'clear');
  params.set('quality', 'high');
  params.set('device', 'webgl2');
  url.search = params.toString();
  return url.toString();
}

function city2Url(base, light, source) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('city2', '');
  params.set('source', source);
  params.set('light', light);
  params.set('device', 'webgl2');
  url.search = params.toString();
  return url.toString();
}

/** Switch proof: production district with the clearance policy disabled. */
function clearanceOffUrl(base) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('city2', '');
  params.set('source', 'production');
  params.set('clearance', 'off');
  params.set('light', 'warm');
  params.set('device', 'webgl2');
  url.search = params.toString();
  return url.toString();
}

/** `--source=place,production` (default `place`). */
function parseSources(argv) {
  const flag = argv.find((arg) => arg.startsWith('--source='));
  const raw = flag === undefined ? DEFAULT_SOURCES.join(',') : flag.slice('--source='.length);
  const sources = raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (sources.length === 0) throw new Error('--source needs at least one value');
  for (const source of sources) {
    if (!SOURCES.includes(source)) {
      throw new Error(`unknown source "${source}"; expected one of ${SOURCES.join(', ')}`);
    }
  }
  return sources;
}

const PARITY = process.argv.includes('--parity');
const CLEARANCE_OFF = process.argv.includes('--clearance-off');

/** Eye position implied by an orbit anchor, for the parity record. */
function eyeOf(anchor) {
  if (anchor === null || anchor === undefined || !Array.isArray(anchor.target)) return null;
  const rad = Math.PI / 180;
  const yaw = anchor.yaw * rad;
  const pitch = anchor.pitch * rad;
  const horizontal = anchor.distance * Math.cos(pitch);
  return [
    Number((anchor.target[0] + horizontal * Math.sin(yaw)).toFixed(4)),
    Number((anchor.target[1] + anchor.distance * Math.sin(pitch)).toFixed(4)),
    Number((anchor.target[2] + horizontal * Math.cos(yaw)).toFixed(4)),
  ];
}

/** Stable key of one shot, for merging an earlier manifest. */
function shotKey(shot) {
  return `${shot.page}|${shot.source}${shot.switchProof ? '-proof' : ''}|${shot.light}|${shot.anchor}`;
}

/** The output name for one city2 shot (place keeps its existing names). */
function city2File(source, anchor, light) {
  if (source === 'c2') return `city2-c2-components-${light}.png`;
  return source === 'place' ? `city2-${anchor}-${light}.png` : `city2-${source}-${anchor}-${light}.png`;
}

/** Opens one page and waits for its ready contract; collects errors and city2 logs. */
async function openReady(context, url, apiName, errors, infos) {
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
    else if (message.type() === 'info' && message.text().includes('city2:')) infos.push(message.text());
  });
  await page.goto(url, { waitUntil: 'load', timeout: READY_TIMEOUT_MS });
  await page.waitForFunction(
    (name) => window[name]?.ready === true,
    apiName,
    { timeout: READY_TIMEOUT_MS, polling: 100 },
  );
  const deviceType = await page.evaluate((name) => window[name]?.deviceType ?? 'unknown', apiName);
  if (deviceType !== 'webgl2') {
    throw new Error(`expected deviceType webgl2, got "${deviceType}"`);
  }
  return page;
}

async function screenshotValidated(page, file, tag) {
  mkdirSync(OUT, { recursive: true });
  let lastStddev = 0;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const temp = join(OUT, `.${tag}.attempt-${attempt}.png`);
    try {
      await page.evaluate(renderFor, SETTLE_MS);
      await page.screenshot({ path: temp, type: 'png' });
      lastStddev = standardDeviation(temp);
      if (lastStddev >= MIN_STDDEV) {
        renameSync(temp, file);
        return { status: 'ok', stddev: lastStddev };
      }
      unlinkSync(temp);
      console.error(`capture: ${tag} attempt ${attempt} is uniform (${lastStddev.toFixed(4)}); retrying`);
    } catch (error) {
      try {
        unlinkSync(temp);
      } catch {
        // Missing temp file is fine.
      }
      if (attempt === ATTEMPTS) return { status: 'failed', stddev: lastStddev, reason: String(error?.message ?? error) };
    }
  }
  return { status: 'failed', stddev: lastStddev, reason: `uniform after ${ATTEMPTS} attempts` };
}

async function main() {
  const sources = parseSources(process.argv.slice(2));
  mkdirSync(OUT, { recursive: true });
  const manifest = {
    timestamp: new Date().toISOString(),
    gitSha: gitSha(),
    build: 'dev (release-alias vite config)',
    deviceType: 'webgl2',
    viewport: { ...VIEWPORT, deviceScaleFactor: 1 },
    settleMs: SETTLE_MS,
    sources,
    shots: [],
    primarySmoke: null,
    errors: [],
  };
  const write = () => writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

  // Keep evidence from an earlier run for shots this run does not overwrite.
  let previousShots = [];
  if (existsSync(MANIFEST)) {
    try {
      previousShots = JSON.parse(readFileSync(MANIFEST, 'utf8'))?.shots ?? [];
    } catch {
      previousShots = [];
    }
  }
  const writeMerged = () => {
    const keys = new Set(manifest.shots.map(shotKey));
    const kept = previousShots
      .filter((shot) => !keys.has(shotKey(shot)) && typeof shot.file === 'string' && existsSync(join(OUT, shot.file)))
      .map((shot) => {
        // Earlier runs predate the flags: mark fallback-box production shots as
        // interim so they can never read as owner evidence.
        if (shot.page === 'city2' && shot.stats?.source === 'production' && (shot.stats.meshes ?? 0) === 0) {
          return { ...shot, interim: true, fallbackBuildMass: true };
        }
        return shot;
      });
    writeFileSync(MANIFEST, `${JSON.stringify({ ...manifest, shots: [...kept, ...manifest.shots] }, null, 2)}\n`);
  };

  /** One page load; captures every requested anchor on it. */
  const capturePage = async ({ kind, source, light, url, apiName }) => {
    const errors = [];
    const infos = [];
    let page = null;
    try {
      page = await openReady(context, url, apiName, errors, infos);
      const anchors = await page.evaluate((name) => window[name].anchors(), apiName);
      const wanted =
        source === 'c2' ? ['gameplay'] : PARITY && source === 'production' ? [...ANCHORS, 'gameplay'] : ANCHORS;
      const build = await pageBuild(page);
      for (const anchor of wanted) {
        if (!anchors.includes(anchor)) {
          manifest.shots.push({ page: kind, source, light, anchor, status: 'skipped', reason: 'anchor not exposed' });
          continue;
        }
        await page.evaluate(async ({ name, id }) => window[name].show(id), { name: apiName, id: anchor });
        const cameraState = await page.evaluate((name) => window[name].cameraState(), apiName);
        const stats =
          kind === 'city2'
            ? await page.evaluate((name) => window[name].stats(), apiName)
            : null;
        const clearance =
          kind === 'city2'
            ? await page.evaluate((name) => window[name].clearance(), apiName)
            : null;
        const file =
          kind === 'old'
            ? `old-${anchor}-${light}.png`
            : anchor === 'gameplay'
              ? source === 'c2' && !PARITY
                ? `city2-c2-components-${light}.png`
                : `parity-${source}-${light}.png`
              : city2File(source, anchor, light);
        const result = await screenshotValidated(page, join(OUT, file), file.replace(/\.png$/, ''));
        const fallbackBuildMass = stats?.source === 'production' && (stats.meshes ?? 0) === 0;
        const entry = {
          page: kind,
          source: kind === 'city2' ? source : 'place',
          light,
          anchor,
          url,
          build,
          deviceType: 'webgl2',
          cameraState,
          cameraEye: cameraState === null ? null : eyeOf(cameraState),
          cameraFov: anchor === 'gameplay' || anchor === 'topdown' ? (anchor === 'topdown' ? 35 : 42) : null,
          stats,
          clearance,
          clearanceLogs: [...infos],
          file,
          ...result,
        };
        if (anchor === 'gameplay') entry.parity = true;
        if (source === 'c2') {
          entry.componentProof = true;
          entry.note = 'C2 slice components, not production integration';
        }
        if (kind === 'city2') {
          entry.interim = fallbackBuildMass;
          entry.fallbackBuildMass = fallbackBuildMass;
          // The plan has two note sites; their `site:` volumes must be present.
          if (stats?.source === 'production' && stats.clearance) {
            entry.siteVolumes = stats.siteVolumes;
            if (entry.siteVolumes !== 2) {
              manifest.errors.push({
                page: kind,
                source,
                light,
                anchor,
                error: `expected 2 site volumes, got ${entry.siteVolumes}`,
              });
            }
          }
        }
        manifest.shots.push(entry);
        if (errors.length > 0) entry.errors = [...errors];
        console.error(`capture: ${file} → ${result.status} (${result.stddev.toFixed(4)})`);
        writeMerged();
      }
    } catch (error) {
      manifest.errors.push({
        page: kind,
        source,
        light,
        url,
        error: String(error?.message ?? error),
        pageErrors: errors,
      });
      console.error(`capture: ${kind}/${source}/${light} failed: ${error?.message ?? error}`);
    } finally {
      await page?.close();
    }
  };

  const server = await startViteServer(RELEASE_CONFIG);
  const { browser, context } = await launchBrowser('paced');
  try {
    if (CLEARANCE_OFF) {
      // Switch proof only: production district with ?clearance=off.
      const url = clearanceOffUrl(server.url);
      const errors = [];
      const infos = [];
      let page = null;
      try {
        page = await openReady(context, url, 'nocityCity2', errors, infos);
        await page.evaluate(async ({ name, id }) => window[name].show(id), {
          name: 'nocityCity2',
          id: 'gameplay',
        });
        const stats = await page.evaluate(() => window.nocityCity2.stats());
        const clearance = await page.evaluate(() => window.nocityCity2.clearance());
        const cameraState = await page.evaluate(() => window.nocityCity2.cameraState());
        const file = 'city2-production-clearance-off-warm.png';
        const result = await screenshotValidated(page, join(OUT, file), 'clearance-off-warm');
        const proofOk = stats.clearance === false && stats.volumes === 0 && clearance.enabled === false;
        const entry = {
          page: 'city2',
          source: 'production',
          light: 'warm',
          anchor: 'gameplay',
          url,
          build: await pageBuild(page),
          deviceType: 'webgl2',
          cameraState,
          cameraEye: cameraState === null ? null : eyeOf(cameraState),
          stats,
          clearance,
          clearanceLogs: [...infos],
          file,
          switchProof: true,
          note: 'clearance switch proof, not owner evidence',
          proofOk,
          ...result,
        };
        if (errors.length > 0) entry.errors = [...errors];
        manifest.shots.push(entry);
        if (!proofOk) {
          manifest.errors.push({
            page: 'city2',
            source: 'production',
            light: 'warm',
            url,
            error: `clearance-off proof failed: clearance=${String(stats.clearance)} volumes=${String(stats.volumes)} enabled=${String(clearance.enabled)}`,
          });
        }
        console.error(`capture: ${file} → ${result.status} proofOk=${proofOk}`);
        writeMerged();
      } catch (error) {
        manifest.errors.push({
          page: 'city2',
          source: 'production',
          light: 'warm',
          url,
          error: String(error?.message ?? error),
          pageErrors: errors,
        });
        console.error(`capture: clearance-off proof failed: ${error?.message ?? error}`);
      } finally {
        await page?.close();
      }
    } else {
      for (const light of LIGHTS) {
        await capturePage({
          kind: 'old',
          source: 'place',
          light,
          url: oldUrl(server.url, light),
          apiName: 'nocityPlace',
        });
        for (const source of sources) {
          await capturePage({
            kind: 'city2',
            source,
            light,
            url: city2Url(server.url, light, source),
            apiName: 'nocityCity2',
          });
        }
      }
    }

    // Primary route smoke: the `?` page must still load its note UI and city.
    try {
      const page = await context.newPage();
      await page.goto(server.url, { waitUntil: 'load', timeout: READY_TIMEOUT_MS });
      await page.waitForSelector('#city', { timeout: READY_TIMEOUT_MS });
      await page.waitForSelector('#thought-capture', { timeout: READY_TIMEOUT_MS });
      await page.evaluate(renderFor, 4000);
      const status = await page.evaluate(() => document.querySelector('#status')?.textContent ?? '');
      manifest.primarySmoke = {
        url: server.url,
        noteUi: true,
        status,
        ok: !/unavailable/i.test(status),
      };
      await page.close();
    } catch (error) {
      manifest.primarySmoke = { url: server.url, ok: false, error: String(error?.message ?? error) };
    }
  } finally {
    writeMerged();
    await context.close();
    await browser.close();
    server.stop();
  }

  const ok = manifest.shots.filter((shot) => shot.status === 'ok').length;
  console.error(`capture: ${ok}/${manifest.shots.length} shots ok → ${OUT}`);
  if (ok === 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`capture failed: ${error?.stack ?? error}`);
  process.exitCode = 1;
});
