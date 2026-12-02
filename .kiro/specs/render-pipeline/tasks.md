# Implementation Plan: Render Pipeline

**Paused:** Do not schedule this batch. Existing task state and evidence remain as recorded; reassess against the new scene before any decision to resume.

## Overview

This plan replaces the visual spike's `src/render/stage.ts` with the governed pipeline from `design.md`, one measurable change at a time. Task 1 builds the Benchmark_Tool and captures the Spike_Baseline before anything in the pipeline changes. The next tasks land the largest frame-rate wins first, in the order the research measured them (`docs/research/graphics-findings.md`): the Real_Light pool (Forward 11.9 → 4.4 ms at 60 buildings), static batching (CPU 17.6 → 5.75 ms), baked AO replacing SSAO (−2.2 ms), fog tuning (4.1 → 1.9 ms), and the shadow schedule (blend p95 33.3 → 16.8 ms). Warm-up, material motion, render on demand, and cleanup follow. Every task leaves the spike page, `?gallery`, and `?bench` working.

Conventions for every task:

- Code is TypeScript in strict mode. Modules marked "pure" in the design import neither PlayCanvas nor the DOM and run in the Node test environment.
- `src/core` is not changed. The pipeline reads core output only (Requirement 8.4). No new runtime dependencies; Playwright is a dev dependency only (decision #36). No image files are loaded at runtime, all textures are drawn in code, post-processing uses `CameraFrame` only, and there are no network requests at runtime.
- Tests sit next to the code as `*.test.ts` and run with `npx vitest run` (never watch mode). Property tests use fast-check with `{ numRuns: 100 }` or more and start with the tag comment `// Feature: render-pipeline, Property N: <property text>`. Each property is one test.
- Test sub-tasks are marked optional with `*` per the workflow convention; core implementation sub-tasks are required.
- During implementation, each numbered top-level task may be committed locally as a checkpoint. After Kiro CLI verifies a batch, squash the checkpoints into one delivery commit named for the spec and task range, for example `render-pipeline: tasks 5.3-5.8 - <summary>`. The delivery commit includes code, tests, `tasks.md`, and `tasks.meta.json`. Stage files by name. Checkpoints commit only when they save a report or needed fixes.
- Benchmark checks run against a dev server started as a background process (`npm run dev`). A full matrix takes hours (9 views and path × 8 Environments × 2 tiers × 2 cities × 3 repeats × 12 s ≈ 3 h), so intermediate checkpoints use `--quick` or filters; only the final checkpoint runs the full matrix.

## Tasks

- [x] 1. Build the Benchmark_Tool and capture the Spike_Baseline (commit: `render-pipeline: task 1 - benchmark tool and spike baseline`)
  - [x] 1.1 Set the uncommitted lab prototype aside
    - Save the current lab diff (`git diff -- src/render/block.ts src/render/boxMesh.ts src/render/spike.ts src/render/stage.ts`) to `docs/research/lab-prototype.patch` as research evidence before editing those files
    - Remove the `?lab=` and `?blocks=` wiring from `block.ts`, `boxMesh.ts`, `spike.ts`, and `stage.ts` by editing them back to the committed spike behavior (restore `stage.setShadowCasterBounds(casters)` before the update loop in `spike.ts`); do not use `git checkout` or `git reset`
    - Delete `src/render/lab.ts` and `src/render/labFlags.ts`; the multi-block placement in `addLabBlocks` moves to the bench page in 1.9
    - Leave `src/render/bakedAo.ts` and `src/render/lightPool.ts` untracked and unimported; Tasks 2 and 5 adopt them
    - Confirm `npx vitest run` and `npm run typecheck` pass and the spike page renders as at commit `2162afe`
    - _Requirements: 2.6_
  - [x] 1.2 Implement `src/render/devSwitches.ts` (pure) and wire it into the stage
    - Export `DevSwitches` and `parseDevSwitches(search, dev)` as in the design: `?off=` keeps only the known names `fog`, `fogLights`, `taa`, `shadows`, `bloom`, `lights`, `decals`, `ao`, `batching` (plus `ssao` while SSAO still exists, removed in Task 5); `?device=webgl2`; `?gpu`
    - Return empty switches when `dev` is false
    - Replace the spike stage's own `?off=` parsing with `parseDevSwitches(window.location.search, import.meta.env.DEV)`, honor `device: 'webgl2'` in `createGraphicsDevice`, and enable `device.gpuProfiler` when `gpuTimings` is set
    - _Requirements: 2.6, 7.1_
  - [x] 1.3 Write property test for development switches in `src/render/devSwitches.test.ts`
    - **Property 7: Development switches are off in production**
    - **Validates: Requirements 2.6**
  - [x] 1.4 Implement `src/render/bench/benchCity.ts` (pure)
    - `benchCity(count, seed)` returns `{ path, text }[]` Markdown notes in the `city-model` format for 15, 50, or 150 buildings, deterministic from the seed, spread over districts of at most 15 buildings each, with follow-ups that include reopens and explanations so beacons and reopened floors appear
    - Use `mulberry32` and `fnv1a32` from `src/core`; no `Math.random` or `Date.now`
    - _Requirements: 1.1, 1.4, 1.6, 4.5_
  - [x] 1.5 Write unit tests for `benchCity` in `src/render/bench/benchCity.test.ts`
    - Each size parses through the core pipeline (parse, reduce, lots, descriptors) with zero errors and yields exactly 15, 50, or 150 threads
    - The same seed yields identical notes; the 15-building city has at least one beacon and one reopened floor
    - _Requirements: 1.6, 4.5_
  - [x] 1.6 Implement `src/render/bench/report.ts` (pure)
    - Export the `BenchRun` type from the design, `median`, `percentile`, `countHitches(intervals, warmUp)` (Frame_Time over 50 ms after the Warm_Up), `aggregateRuns(values)` that throws for fewer than 3 values, `gpuFrameMedian(perFramePassTimes)` that sums all passes per frame and returns the median or `'unsupported'`, and `formatRow(run)` and `formatTable(runs)` for the Markdown report
    - Export `defaultMatrix()` and `quickMatrix()`: cities 15 and 50 × every Benchmark_View and the Benchmark_Path × every Environment × both tiers on WebGPU, plus the 150-building city on both tiers and the 50-building city on WebGL 2; scripted events `blend`, `lamps`, `tier`
    - Use only erasable TypeScript syntax so `scripts/bench/*.mjs` can import it through Node 24 type stripping
    - _Requirements: 1.6, 2.2, 2.3, 2.4, 7.3_
  - [x] 1.7 Write property test for run aggregation in `src/render/bench/report.test.ts`
    - **Property 8: The benchmark aggregate is the median of at least three runs**
    - **Validates: Requirements 2.2**
  - [x] 1.8 Write property test and matrix examples for the report row in `src/render/bench/report.test.ts`
    - **Property 9: The benchmark report carries every field**
    - Example: `defaultMatrix()` contains the 150-building cells for both tiers and the WebGL 2 cell for the 50-building city
    - **Validates: Requirements 2.3, 2.4, 1.6, 7.3**
  - [x] 1.9 Implement the `?bench` page in `src/render/bench/benchPage.ts`
    - Extend `SpikeBlock` in `block.ts` to take a thread list and a block offset (the spike keeps its current threads); place one block per district on a grid of `PERIOD_X` × `PERIOD_Z`, hiding duplicate street planes, as `addLabBlocks` did
    - Build `benchCity(city, seed)` through the core pipeline and the same `boxMesh`, materials, lamps, and props as the spike
    - Define the Benchmark_Views (overview, lane, street, facade of the tallest, of a beacon building, of a building with reopened floors, low angle at pitch 10°, far zoom at distance 220) and the 12 s Benchmark_Path (orbit 90°, pan 10 units, fly to a facade view, zoom out)
    - Expose `window.nocityBench` with `ready`, `setView`, `setEnvironment(time, weather, instant)`, `setQuality`, `runPath`, `runEvent('blend' | 'lamps' | 'tier')`, `stats()` (draw calls, mesh instances, active Real_Lights, device type, shader count), `gpuPasses()` (per-pass ms or `null`), and `firstFrameMs` (`performance.now()` at the first rendered frame after `ready`)
    - Route `?bench` in `src/main.ts`; `?bench` hides the debug panel
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 2.3, 2.4_
  - [x] 1.10 Implement `shotList(tier)` in `src/render/bench/shots.ts` (pure)
    - Enumerate every Benchmark_View × every Environment (8 × 8) for one Quality_Tier with unique, file-safe names
    - _Requirements: 2.5_
  - [x] 1.11 Write unit test for `shotList` in `src/render/bench/shots.test.ts`
    - 64 entries per tier, unique names, every view and Environment present
    - _Requirements: 2.5_
  - [x] 1.12 Implement the runner `scripts/bench/run.mjs`
    - Add `playwright` as a dev dependency, install Chromium with `npx playwright install chromium`, and add `"bench": "node scripts/bench/run.mjs"` to `package.json`
    - Launch headless Chromium with `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist` at the Reference_Viewport (1366 × 768, device pixel ratio 1) against the running dev server
    - Per Benchmark_Run: navigate, wait for `nocityBench.ready`, Warm_Up 6 s, sample 6 s of `requestAnimationFrame` intervals; repeat `--repeats` times (default and minimum 3) and report the median of runs through `aggregateRuns`
    - Modes: `--mode=paced` (default, vsync on, the only pass/fail mode) and `--mode=uncapped` (`--disable-gpu-vsync --disable-frame-rate-limit`, diagnostic only)
    - Profiler pass: start `vite --config scripts/bench/vite.profile.config.ts` (aliases `playcanvas` to `playcanvas.prf.mjs`), load with `?gpu`, record per-pass GPU ms and the median GPU_Frame_Time; report `unsupported` without timestamp queries and mark Low 1.4 cells `not verified` with a failing exit status
    - Discard and retry a run up to twice when it never reaches `ready` or collects too few intervals; report `failed` with console errors after that
    - Flags: `--quick`, `--city`, `--view`, `--env`, `--tier`, `--device=webgl2`, `--event`
    - Write `bench-results/<date>-<git-sha>.json` and print the Markdown table; add `bench-results/` to `.gitignore`
    - _Requirements: 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 7.3_
  - [x] 1.13 Implement Shot_Set capture `scripts/bench/shots.mjs`
    - Add `"shots": "node scripts/bench/shots.mjs"`; `--tier=high|low` captures `shotList(tier)` on the 15-building Benchmark_City into `bench-results/shots/<tier>/` as PNG
    - `--baseline --url=<spike server>` captures the same list from the spike commit through its URL parameters (`?time=…&weather=…&view=…&focus=…&ui=0`) and `window.nocitySpike`; views the spike cannot reach are marked `baseline missing` in the sheet
    - Build side-by-side sheets (baseline left, candidate right, one per Environment) by screenshotting a generated local HTML page, saved as compressed JPEG; no new dependencies
    - _Requirements: 2.5, 3.1_
  - [x] 1.14 Capture the Spike_Baseline and the before numbers
    - Create a worktree of commit `2162afe` outside the repository, install its dependencies, start its dev server on a second port as a background process, and run `npm run shots -- --baseline --tier=high` and `--tier=low` against it; store the compressed sheets in `docs/research/shots/baseline/`; remove the worktree afterwards
    - Run `npm run bench -- --quick` and a reduced matrix (overview, lane, night facade; midday clear, dusk clear, night rain; both tiers; cities 15 and 50) on the current pipeline, and save the table to `docs/research/bench-baseline.md`
    - Run `npx vitest run` and `npm run build`
    - _Requirements: 2.1, 2.5, 3.1_
  - [x] 1.15 Commit task 1
    - Stage the files of this task by name and commit `render-pipeline: task 1 - benchmark tool and spike baseline`

- [x] 2. Tier settings and the lamp light pool (commit: `render-pipeline: task 2 - tier settings and lamp light pool`)
  - [x] 2.1 Implement `src/render/tiers.ts` (pure)
    - Export `TierSettings` and `TIERS` with the High and Low values from the design table (pool 16 and 6, pixel ratio cap 2 and 1, render scale 0.75 and 1, TAA, sharpness, fog settings, sun or blob shadows, low-detail distance, rain streak count); no meaning element is controlled by a tier field
    - Move the `Quality` type here and re-export it from `stage.ts`
    - _Requirements: 4.4, 5.1, 6.5_
  - [x] 2.2 Write example tests for tier settings in `src/render/tiers.test.ts`
    - `pixelRatioCap ≤ 2` on both tiers; `TIERS.high.sunShadows` and `TIERS.low.blobShadows` are true; pool sizes are 16 and 6
    - _Requirements: 3.3, 5.1, 6.5_
  - [x] 2.3 Adopt `src/render/lightPool.ts` as the governed module
    - Match the design: `PoolLamp`, `PoolOptions`, `POOL_HIGH`, `POOL_LOW` (replace `DEFAULT_POOL`), `chooseLamps` (score = distance − bonus, beacons +6, shop +1, hold margin 2, ties by smaller id, only lamps that are on), and `LightPool.choose`, `step`, `weight`
    - Ensure an outgoing lamp fades to zero before an incoming lamp may start, so at most `budget` weights are above zero
    - Add pure `decalStrength(lampStrength, weight)` = `lampStrength × (1 − 0.6 × weight)` and `streakStrength(lampStrength, weight, wetness)`, which is zero when wetness is zero
    - _Requirements: 5.1, 5.2, 5.3, 3.4, 3.7_
  - [x] 2.4 Write property test for the light budget in `src/render/lightPool.test.ts`
    - **Property 1: The Real_Light budget is never exceeded**
    - **Validates: Requirements 5.1**
  - [x] 2.5 Write property test for fade time in `src/render/lightPool.test.ts`
    - **Property 2: Every light change takes at least the fade time**
    - **Validates: Requirements 5.3**
  - [x] 2.6 Write property test for lamp selection in `src/render/lightPool.test.ts`
    - **Property 3: Lamp selection is deterministic and focus-ranked**
    - **Validates: Requirements 5.1, 3.4**
  - [x] 2.7 Write example tests for decal strength in `src/render/lightPool.test.ts`
    - An on-lamp's decal strength is above zero for every weight in [0, 1]; streak strength is zero at wetness 0
    - _Requirements: 5.2, 3.7_
  - [x] 2.8 Implement `src/render/lamps.ts`
    - `LampKind`, `LampSpec`, and `Lamps` with `add`, `remove`, and `update(dt, env, focus)` as in the design
    - Create `budget` Real_Light entities once (half omni, half spot); move, color, and dim them by pool weight; never add or destroy light entities after startup; `remove` fades the lamp out and frees its light
    - One instanced ground-glow decal mesh and one instanced rain-streak decal mesh, created at startup, with an additive unlit material and the code-drawn `radialGlow` texture; 8 floats per instance; strengths from `decalStrength` and `streakStrength`; fade by fog density
    - Street lamps and beacon lights use spot specs so they can scatter in the fog (Task 6)
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 3.4, 3.7, 8.1_
  - [x] 2.9 Wire the pool into the stage, the spike block, and the bench page
    - Replace `stage.lights`, `CityLight`, and `LOW_LIGHT_CAP` with `stage.lamps`; `block.ts` registers a `LampSpec` per Lamp instead of creating light entities
    - Add `Stage.setFocus(target, distance)` and call it from the camera rig update in `spike.ts` and the bench page; pool size from `TIERS[quality].realLightBudget`
    - Honor `?off=lights` and `?off=decals`; `nocityBench.stats()` reports the active Real_Light count from the pool
    - Run `npx vitest run`, `npm run typecheck`, and `npm run bench -- --quick --tier=high`; check that active Real_Lights never exceed 16
    - _Requirements: 1.1, 5.1, 5.2, 5.4_
  - [x] 2.10 Commit task 2
    - Commit `render-pipeline: task 2 - tier settings and lamp light pool`

- [x] 3. Static batching per district (commit: `render-pipeline: task 3 - static batching`)
  - [x] 3.1 Implement `src/render/batching.ts`
    - One batch group per district and detail level with `dynamic = false` and `maxAabbSize` equal to the district size plus streets; `markDistrictDirty(district)` calls `app.batcher.markGroupDirty`
    - Title signs, decals, rain, pooled lights, puddles, and blob shadows stay unbatched
    - Both detail groups exist from startup; the detail switch by camera distance (`lowDetailFromDistance`) and the tier switch enable one group and disable the other, so no mesh is created on a switch
    - Log in development when a district splits into more than one batch per material
    - _Requirements: 6.2, 6.3, 5.4_
  - [x] 3.2 Wire batching into the stage, block, and bench page
    - Pass `BatchManager` in `AppOptions` in `Stage.create`; add `Stage.markSceneChanged(district)`
    - Assign batch groups when blocks build; replace the per-building detail toggles in `SpikeBlock.update` with the group switch
    - Honor `?off=batching`; check draw calls and mesh instances with `npm run bench -- --quick`
    - _Requirements: 1.1, 6.3_
  - [x] 3.3 Commit task 3
    - Commit `render-pipeline: task 3 - static batching`

- [x] 4. Checkpoint: quick benchmark against the baseline
  - Run `npx vitest run`, `npm run bench -- --quick`, and the reduced matrix from 1.14 on cities 15 and 50; compare with `docs/research/bench-baseline.md`
  - Run `npm run shots -- --tier=high` and review the overview, lane, and night facade sheets against the Spike_Baseline for lost lamp glow
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 3.1, 5.2_

- [ ] 5. Baked ambient occlusion replaces SSAO (commit: `render-pipeline: task 5 - baked vertex ao`)
  - [x] 5.1 Adopt `src/render/bakedAo.ts` as the governed module
    - Match the design: `Occupancy` over the boxes of one mesh build with points below the ground counted as occupied, sample offset 0.1, `aoLevel` voxel rule, `AO_LEVELS = [0.5, 0.68, 0.84, 1]`, `cornerAo`, and `flipQuad` along the brighter diagonal
    - _Requirements: 3.6_
  - [x] 5.2 Write property test for isolated and contact corners in `src/render/bakedAo.test.ts`
    - **Property 4: Isolated geometry is unoccluded, contact darkens**
    - **Validates: Requirements 3.6**
  - [ ] 5.3 Write property test for monotonic occlusion in `src/render/bakedAo.test.ts`
    - **Property 5: Adding geometry never brightens a corner**
    - **Validates: Requirements 3.6**
  - [~] 5.4 Bake AO in every mesh build and remove SSAO
    - `boxMesh.ts` always writes AO vertex colors with `setColors32` (occupancy from the build's boxes, or from `aoOccluders` when given); `PropBuilder` in `block.ts` passes all boxes of the builder as occluders; buildings pass `groundY: 0`, props `groundY: PLATE`
    - Every lit material in `cityMaterials.ts` sets `aoVertexColor = true` and keeps `occludeDirect = false`
    - Set SSAO to `SSAOTYPE_NONE` on both tiers and remove the depth prepass it forced; drop `ssao` from the dev switch names and honor `?off=ao`
    - Check `?gallery` still renders, then `npm run bench -- --quick`
    - _Requirements: 1.1, 3.6_
  - [ ] 5.5 Commit task 5
    - Commit `render-pipeline: task 5 - baked vertex ao`

- [ ] 6. CameraFrame module and fog tuning (commit: `render-pipeline: task 6 - camera frame and fog`)
  - [ ] 6.1 Implement `src/render/cameraFrame.ts` and the scene-fog helper
    - Move all `CameraFrame` setup out of `stage.ts`: `applyTier(tier)` sets TAA, upscaling from `renderScale`, sharpness, bloom, and fog quality (scale 0.35, 8 steps, 6 local steps, `localOmniLights = false`, `localSpotLights = true`); `applyEnvironment(env)` sets fog density and colors, bloom intensity, grading, and vignette, and calls `frame.update()` only when a value changed
    - Add pure `sceneFogFor(tier, env, farClip)` to `tiers.ts`: `FOG_LINEAR` on both tiers, with start and end beyond the far clip on High
    - Honor `?off=fog`, `fogLights`, `taa`, and `bloom`
    - _Requirements: 3.5, 8.2, 1.1_
  - [ ] 6.2 Wire `cameraFrame.ts` into `stage.ts`
    - The stage applies the tier on create and on `setQuality`, and the Environment each frame from the blender; the gallery keeps working
    - Check `npm run bench -- --quick` and the dusk and night shots for visible lamp cones and beacon beams in the fog
    - _Requirements: 3.5, 8.2_
  - [ ] 6.3 Write example tests for fog settings in `src/render/tiers.test.ts`
    - `TIERS.high.volumetricFog` is non-null and spot-only; `TIERS.low.volumetricFog` is null; `sceneFogFor` returns the same fog type for both tiers
    - _Requirements: 3.5, 5.4_
  - [ ] 6.4 Commit task 6
    - Commit `render-pipeline: task 6 - camera frame and fog`

- [ ] 7. Sun shadows on a schedule, blob shadows on Low (commit: `render-pipeline: task 7 - shadow schedule`)
  - [ ] 7.1 Implement `src/render/shadowSchedule.ts` (pure)
    - `ShadowInput` and `shouldRenderShadows` as in the design: render on a scene change, when the sun moved more than 0.05° and no blend runs, at most once every 6 frames during a blend, and once on the frame the blend ends
    - _Requirements: 1.3, 1.5_
  - [ ] 7.2 Write property test for the shadow schedule in `src/render/shadowSchedule.test.ts`
    - **Property 6: Shadows are throttled during a blend**
    - **Validates: Requirements 1.3, 1.5**
  - [ ] 7.3 Implement `src/render/sun.ts` and wire it in
    - Directional light with PCF3 and a 2048 shadow map, `shadowUpdateMode` driven by `shouldRenderShadows`, fixed `shadowBounds` around all buildings refit only on `markSceneChanged`
    - Shadows off when the sun intensity is below 0.4 and on Low; Low shows the existing blob shadow under each building
    - Honor `?off=shadows`; run `npm run bench -- --quick --event=blend` and check p95 during the blend
    - _Requirements: 1.2, 1.3, 3.3_
  - [ ] 7.4 Write example tests for the Environment presets in `src/render/environment.test.ts`
    - Morning and midday presets make the sun the key light and dusk and night make Lamps the key light; the rain modifier raises rain and wetness over every time preset; `composeEnv` depends only on time and weather
    - _Requirements: 3.3, 3.4, 3.7, 4.5_
  - [ ] 7.5 Commit task 7
    - Commit `render-pipeline: task 7 - shadow schedule`

- [ ] 8. Checkpoint: frame-rate matrix on WebGPU
  - Run `npx vitest run`, then `npm run bench -- --city=15,50` (paced, both tiers, every view, the path, and every Environment) and the profiler pass for Low; run the `blend`, `lamps`, and `tier` events
  - Check criteria 1.1–1.5: High median ≤ 16.7 ms and p95 ≤ 20 ms; Low median GPU_Frame_Time ≤ 10 ms; zero Hitches. Fix regressions in the responsible task's module before continuing
  - Capture `npm run shots -- --tier=high` and `--tier=low` and compare the sheets with the Spike_Baseline
  - Save the table to `docs/research/bench-after-task-7.md` and commit `render-pipeline: task 8 - checkpoint benchmark`
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 3.1_

- [ ] 9. Shader warm-up and the final Stage API (commit: `render-pipeline: task 9 - shader warm-up`)
  - [ ] 9.1 Implement `src/render/warmup.ts`
    - Behind the loading overlay, render frames that show every variant once: rain and wet ground, both decal types with non-zero strength, the beacon, the reopened band, a sign, both detail groups, the shadow pass, and each Environment; then restore the real Environment and Quality_Tier
    - Record `device.shaders.length` before and after; expose the count for the bench
    - _Requirements: 1.5, 5.4_
  - [ ] 9.2 Complete the `Stage` API from the design
    - `Stage.create` resolves `ready` after warm-up; `setEnvironment`, `setQuality` (no shader compile, no mesh creation), `markSceneChanged`, `setFocus`, and `onUpdate` match the design
    - Handle `devicelost` and `devicerestored`: refit shadow bounds, mark every batch group dirty, and re-run the warm-up before rendering again
    - `main.ts`, `spike.ts`, `gallery.ts`, and the bench page show the city only after `ready`; keep the fallback message "Nocity needs a browser with WebGPU or WebGL 2." when device creation fails
    - Run the `tier` and `lamps` events with `npm run bench -- --quick` and check `shadersAfter == shadersBefore` and zero Hitches; check `firstFrameMs` for the 50-building city
    - _Requirements: 1.5, 5.4, 6.1, 7.1, 7.2_
  - [ ] 9.3 Commit task 9
    - Commit `render-pipeline: task 9 - shader warm-up`

- [ ] 10. Material motion, texture sampling, and rain (commit: `render-pipeline: task 10 - material motion`)
  - [ ] 10.1 Extract pure material helpers into `src/render/materialParams.ts`
    - `neonPulse(time, phase)` with an angular frequency of at most π rad/s and fixed bounds; `windowGroupOn(group, litFraction)` with distinct ramped thresholds for the `WINDOW_GROUPS = 5` groups; `PIXEL_SAMPLING` (nearest magnification, trilinear minification with mipmaps)
    - _Requirements: 3.2, 3.8_
  - [ ] 10.2 Write property test for the neon pulse in `src/render/materialParams.test.ts`
    - **Property 10: The neon pulse period is at least two seconds**
    - **Validates: Requirements 3.8**
  - [ ] 10.3 Write property test for window groups in `src/render/materialParams.test.ts`
    - **Property 11: Window groups light up at distinct, ramped thresholds**
    - **Validates: Requirements 3.8**
  - [ ] 10.4 Use the helpers in `cityMaterials.ts`, `pixelTextures.ts`, and `rain.ts`
    - The neon pulse uses a shared time uniform and a per-mesh-instance phase parameter; no `material.update()` per sign per frame
    - Window groups follow `windowGroupOn`; `canvasTexture` applies `PIXEL_SAMPLING`; textures and materials stay shared by key, with only title signs per building
    - Rain streak count comes from `TIERS[quality].rainStreaks`; wet ground gloss follows `wetness`
    - Check the dusk and night-rain shots and `npm run bench -- --quick --city=50`
    - _Requirements: 3.2, 3.7, 3.8, 6.2_
  - [ ] 10.5 Write example test for texture sampling in `src/render/materialParams.test.ts`
    - `PIXEL_SAMPLING` uses nearest magnification and mipmapped minification
    - _Requirements: 3.2_
  - [ ] 10.6 Commit task 10
    - Commit `render-pipeline: task 10 - material motion`

- [ ] 11. Render on demand behind an option, off by default (commit: `render-pipeline: task 11 - render on demand`)
  - [ ] 11.1 Implement `src/render/pacing.ts` (pure)
    - `PacingInput` and `shouldRender(input, idleInterval)`: render on any change (camera, blend, scene, lamp fade, rain), keep rendering for 8 settle frames, otherwise at an idle interval of 1/30 s
    - _Requirements: 6.4_
  - [ ] 11.2 Write tests for `shouldRender` in `src/render/pacing.test.ts`
    - For all inputs with any change flag set, `shouldRender` is true (full rate within one frame); with no change and inside the idle interval after settling, it is false
    - _Requirements: 6.4_
  - [ ] 11.3 Wire pacing into the stage as `StageOptions.renderOnDemand`, default `false`
    - When enabled, set `app.autoRender = false` and set `app.renderNextFrame = true` on each update where `shouldRender` returns true
    - _Requirements: 6.4_
  - [ ] 11.4 Commit task 11
    - Commit `render-pipeline: task 11 - render on demand`

- [ ] 12. Remove lab remnants and enforce the project rules (commit: `render-pipeline: task 12 - cleanup and rule checks`)
  - [ ] 12.1 Remove remaining lab references and align the module layout
    - Search `src/` for `lab`, `?lab=`, `?blocks=`, `DEFAULT_POOL`, and `LOW_LIGHT_CAP` and remove what is left; update the header comments of `spike.ts` and `stage.ts` to list only the URL parameters that remain
    - Confirm every module listed in the design's module layout exists and no other render module duplicates its role
    - _Requirements: 2.6, 8.4_
  - [ ] 12.2 Write an architecture test in `src/render/architecture.test.ts`
    - Read source files with `node:fs`: no file in `src/core` imports `playcanvas`, `src/render`, or `src/ui`; no file in `src/render` references `fetch(`, `XMLHttpRequest`, `WebSocket`, `new Image`, or an image file extension; no `postEffects` or legacy post-effect scripts; no reference to `labFlags` or `?lab=`; `devSwitches` is the only reader of `?off=`
    - _Requirements: 2.6, 8.1, 8.2, 8.3, 8.4_
  - [ ] 12.3 Write a meaning test in `src/render/meaning.test.ts`
    - For generated descriptors, the high and low detail box lists from the kit contain the same floor, reopened-band, beacon, and sign overlay boxes; `TierSettings` has no field that controls a meaning element
    - _Requirements: 4.1, 4.2, 4.4_
  - [ ] 12.4 Commit task 12
    - Commit `render-pipeline: task 12 - cleanup and rule checks`

- [ ] 13. Final checkpoint: full benchmark and Shot_Set
  - Run `npx vitest run`, `npm run typecheck`, and `npm run build`
  - Run the full `npm run bench` matrix (cities 15 and 50 on both tiers with every event, the 150-building city on both tiers, the 50-building city on WebGL 2) and the profiler pass; check every criterion in the design's Testing Strategy, including `firstFrameMs ≤ 5000` for 50 buildings and unchanged shader counts
  - Capture `npm run shots -- --tier=high` and `--tier=low` with side-by-side sheets against the Spike_Baseline
  - Save the report and selected sheets to `docs/research/render-pipeline-results.md` and `docs/research/shots/final/`, and commit `render-pipeline: task 13 - final benchmark report`
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.5, 6.1, 7.2, 7.3_

- [ ] 14. Owner review of the High Shot_Set against the Spike_Baseline
  - Present the side-by-side sheets from Task 13 to the owner, one per Environment and view
  - The owner confirms no view looks worse than the spike (3.1), every beacon shows its white-gold beam and nothing else uses it (4.1), reopened floors show in violet and nothing else uses it (4.2), and title signs are legible in the facade views (4.3), on both tiers (4.4)
  - Record the outcome as an entry in `docs/decisions.md`; for any view judged worse, reopen the responsible task, fix it, and re-run Task 13 for the affected cells
  - Commit `render-pipeline: task 14 - owner shot review`
  - _Requirements: 3.1, 4.1, 4.2, 4.3, 4.4_

## Notes

- Tasks marked with `*` are optional test sub-tasks and can be skipped for a faster MVP; removing the `*` makes them required.
- Each task references specific acceptance criteria for traceability; property tests map to Properties 1–11 in `design.md`.
- The Spike_Baseline is captured in Task 1, before Task 2 changes the stage. The lab diff is preserved in `docs/research/lab-prototype.patch`; `bakedAo.ts` and `lightPool.ts` stay untracked until Tasks 5 and 2 adopt and commit them.
- Task 11 is the most deferrable step: Requirement 6.4 only applies where rendering on demand is enabled, and it stays off by default (design Open question 2).
- The beacon shape and the layout stay provisional (decisions #28 and #33); this plan renders whatever the kit and the city renderer produce.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.4", "1.6", "1.10"] },
    { "id": 2, "tasks": ["1.3", "1.5", "1.7", "1.9", "1.11"] },
    { "id": 3, "tasks": ["1.8", "1.12"] },
    { "id": 4, "tasks": ["1.13"] },
    { "id": 5, "tasks": ["1.14"] },
    { "id": 6, "tasks": ["1.15"] },
    { "id": 7, "tasks": ["2.1", "2.3"] },
    { "id": 8, "tasks": ["2.2", "2.4", "2.8"] },
    { "id": 9, "tasks": ["2.5", "2.9"] },
    { "id": 10, "tasks": ["2.6"] },
    { "id": 11, "tasks": ["2.7"] },
    { "id": 12, "tasks": ["2.10"] },
    { "id": 13, "tasks": ["3.1"] },
    { "id": 14, "tasks": ["3.2"] },
    { "id": 15, "tasks": ["3.3"] },
    { "id": 16, "tasks": ["4"] },
    { "id": 17, "tasks": ["5.1"] },
    { "id": 18, "tasks": ["5.2", "5.4"] },
    { "id": 19, "tasks": ["5.3"] },
    { "id": 20, "tasks": ["5.5"] },
    { "id": 21, "tasks": ["6.1"] },
    { "id": 22, "tasks": ["6.2", "6.3"] },
    { "id": 23, "tasks": ["6.4"] },
    { "id": 24, "tasks": ["7.1", "7.4"] },
    { "id": 25, "tasks": ["7.2", "7.3"] },
    { "id": 26, "tasks": ["7.5"] },
    { "id": 27, "tasks": ["8"] },
    { "id": 28, "tasks": ["9.1"] },
    { "id": 29, "tasks": ["9.2"] },
    { "id": 30, "tasks": ["9.3"] },
    { "id": 31, "tasks": ["10.1"] },
    { "id": 32, "tasks": ["10.2", "10.4"] },
    { "id": 33, "tasks": ["10.3"] },
    { "id": 34, "tasks": ["10.5"] },
    { "id": 35, "tasks": ["10.6"] },
    { "id": 36, "tasks": ["11.1"] },
    { "id": 37, "tasks": ["11.2", "11.3"] },
    { "id": 38, "tasks": ["11.4"] },
    { "id": 39, "tasks": ["12.1"] },
    { "id": 40, "tasks": ["12.2", "12.3"] },
    { "id": 41, "tasks": ["12.4"] },
    { "id": 42, "tasks": ["13"] },
    { "id": 43, "tasks": ["14"] }
  ]
}
```
