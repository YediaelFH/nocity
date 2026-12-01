/**
 * Vite config for the Benchmark_Tool's profiler pass (render-pipeline Task 1.12).
 *
 * It extends the project config and aliases `playcanvas` to the engine's
 * profiler build, which has `device.gpuProfiler` (WebGPU timestamp queries,
 * per-pass GPU timings) and `app.stats`. The runner starts it with
 * `vite --config scripts/bench/vite.profile.config.ts` on a free port and loads
 * the bench page with `?gpu`. It uses its own dependency cache so it never
 * touches the cache of a regular dev server running at the same time.
 */
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import baseConfig from '../../vite.config';

const root = fileURLToPath(new URL('../..', import.meta.url));
const profilerBuild = fileURLToPath(new URL('../../node_modules/playcanvas/build/playcanvas.prf.mjs', import.meta.url));

export default mergeConfig(baseConfig, {
  root,
  cacheDir: 'node_modules/.vite-bench-profile',
  resolve: {
    alias: [{ find: /^playcanvas$/, replacement: profilerBuild }],
  },
});
