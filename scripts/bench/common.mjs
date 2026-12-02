/**
 * Shared helpers of the Benchmark_Tool (`run.mjs`, and the Shot_Set capture):
 * the Chromium launch flags, the Reference_Viewport, bench page URLs, waiting
 * for `window.nocityBench`, and starting a Vite server as a child process.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Flags that enable WebGPU through Vulkan in headless Chromium. */
export const CHROMIUM_ARGS = [
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan',
  '--use-angle=vulkan',
  '--ignore-gpu-blocklist',
];

/** Extra flags of `--mode=uncapped` (diagnostic only, never pass/fail). */
export const UNCAPPED_ARGS = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

/** The Reference_Viewport: 1366 × 768 CSS pixels at a device pixel ratio of 1. */
export const VIEWPORT = { width: 1366, height: 768 };
export const DEVICE_SCALE_FACTOR = 1;

/** Vite config that serves the PlayCanvas release build (Frame_Time runs and shots). */
export const RELEASE_CONFIG = 'scripts/bench/vite.release.config.ts';
/** Vite config that serves the PlayCanvas profiler build (GPU timings). */
export const PROFILE_CONFIG = 'scripts/bench/vite.profile.config.ts';

/**
 * Which PlayCanvas build a loaded page runs (runs in the page): `debug`,
 * `profiler`, `release`, or `unknown`. It fetches the engine module the page
 * loaded and looks for code only one build has: debug assertions in the debug
 * build, CPU render timers in the profiler build.
 */
export async function pageBuild(page) {
  return page.evaluate(async () => {
    const entry = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((name) => /\/playcanvas[^/]*\.m?js(\?|$)/.test(name));
    if (!entry) return 'unknown';
    try {
      const text = await (await fetch(entry)).text();
      if (/\bDebug\d*\.assert\(/.test(text)) return 'debug';
      if (text.includes('_renderTime')) return 'profiler';
      return 'release';
    } catch {
      return 'unknown';
    }
  });
}

/**
 * Launches headless Chromium (the full browser in new headless mode, which
 * exposes WebGPU) and one browser context at the Reference_Viewport. One
 * context per pass keeps the HTTP cache warm between runs.
 */
export async function launchBrowser(mode = 'paced') {
  const args = mode === 'uncapped' ? [...CHROMIUM_ARGS, ...UNCAPPED_ARGS] : [...CHROMIUM_ARGS];
  const browser = await chromium.launch({ channel: 'chromium', headless: true, args });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR });
  return { browser, context, args };
}

/**
 * The bench page URL for one cell. `extra` adds development switches, for
 * example `{ gpu: '' }` or `{ device: 'webgl2' }`.
 */
export function benchUrl(base, { city, time, weather, tier, view, seed }, extra = {}) {
  const url = new URL(base);
  const params = new URLSearchParams();
  params.set('bench', '');
  params.set('city', String(city));
  if (seed !== undefined) params.set('seed', String(seed));
  params.set('time', time);
  params.set('weather', weather);
  params.set('quality', tier);
  params.set('view', view);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  // `?bench` reads better than `?bench=`; URLSearchParams always writes the `=`.
  url.search = params.toString().replace(/(^|&)(bench|gpu)=(?=&|$)/g, '$1$2');
  return url.toString();
}

/** Waits until the bench page is built and has rendered its first frame. */
export async function waitForBench(page, timeoutMs) {
  await page.waitForFunction(
    () => window.nocityBench?.ready === true && window.nocityBench.firstFrameMs !== null,
    null,
    {
      timeout: timeoutMs,
      polling: 100,
    },
  );
}

/** Resolves once `url` answers with an HTTP status below 500, or throws after `timeoutMs`. */
export async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not respond within ${timeoutMs} ms: ${lastError?.message ?? 'no answer'}`);
}

/** A free TCP port on 127.0.0.1. */
export async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

/**
 * Starts `vite --config <config>` on a free port as a child process and waits
 * until it serves the app. Returns its URL and a `stop()` that ends only this
 * child process.
 */
export async function startViteServer(config, timeoutMs = 60_000) {
  const port = await freePort();
  const vite = fileURLToPath(new URL('../../node_modules/vite/bin/vite.js', import.meta.url));
  // `--bypass-lock`: Vite refuses a second dev process per project otherwise, and
  // this helper server runs beside the developer's own `npm run dev`.
  const args = [
    vite,
    '--config',
    config,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--strictPort',
    '--bypass-lock',
  ];
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const url = `http://127.0.0.1:${port}/nocity/`;
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  };
  try {
    await Promise.race([
      waitForHttp(url, timeoutMs),
      new Promise((_, reject) =>
        child.once('exit', (code) => reject(new Error(`vite exited with code ${code}:\n${output}`))),
      ),
    ]);
  } catch (error) {
    stop();
    throw error;
  }
  return { url, stop };
}
