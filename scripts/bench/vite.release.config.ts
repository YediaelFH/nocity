/**
 * Vite config for the Benchmark_Tool's Frame_Time runs and Shot_Set captures
 * (render-pipeline Task 1.14, decision #41).
 *
 * The project's dev server resolves `playcanvas` to the engine's debug build
 * (the package's `development` export condition), which runs extra checks and
 * is slower than the release build the research measured. This config extends
 * the project config and aliases `playcanvas` to the release build, so paced
 * Frame_Time numbers compare with `docs/research/graphics-findings.md` and the
 * targets. `npm run bench` and `npm run shots` start it with
 * `vite --config scripts/bench/vite.release.config.ts` on a free port unless
 * `--url` points at an existing server. It uses its own dependency cache so it
 * never touches the cache of a regular dev server running at the same time.
 *
 * Development only: it is never used by `npm run build`.
 */
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import baseConfig from '../../vite.config';

const root = fileURLToPath(new URL('../..', import.meta.url));
const releaseBuild = fileURLToPath(new URL('../../node_modules/playcanvas/build/playcanvas.mjs', import.meta.url));

export default mergeConfig(baseConfig, {
  root,
  cacheDir: 'node_modules/.vite-bench-release',
  resolve: {
    alias: [{ find: /^playcanvas$/, replacement: releaseBuild }],
  },
});
