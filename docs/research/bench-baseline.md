# Benchmark baseline: the spike pipeline before render-pipeline Task 2

Before numbers for `render-pipeline` (Task 1.14), measured with the Benchmark_Tool on the current pipeline, which at this point is still the visual spike's `stage.ts` (Task 1 only removed the lab wiring and added the bench page). Every later checkpoint compares against these tables.

## Setup

| Item | Value |
| --- | --- |
| Date | 2026-12-01 (runs from 03:17 to 04:17 UTC) |
| Git sha | `2719fb9` with the uncommitted Task 1 changes (reports are named `…-2719fb9-dirty.json`) |
| Build | PlayCanvas 2.24.3 **release** build for the Frame_Time runs (`scripts/bench/vite.release.config.ts`, decision #41); **profiler** build for the GPU timings. Both were detected in the page and recorded in each JSON report. |
| Device | Reference_Laptop: Toshiba Portégé R30-C, Intel Core i5-6200U, Intel HD Graphics 520 (Skylake GT2); Linux 6.18 (xanmod), Mesa 25.0.7 |
| Browser | Playwright Chromium 159.0.8154.6, headless, `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist` |
| Viewport | Reference_Viewport 1366 × 768, device pixel ratio 1 |
| Mode | `paced` (vsync on, decision #38) |
| Repeats | 3 per cell; the table shows the median of the three runs |
| Run | Warm_Up 6 s, then 6 s of samples (longer when the Benchmark_Path or a scripted event runs) |
| Profiler pass | Low tier WebGPU cells only (`--profile=low`, the default), 3 more runs each; High cells show `unsupported` because they were not profiled |

## Cells

Three invocations of `npm run bench` (the release-build server was started by the runner each time):

1. **Quick matrix** (`--quick`): city 15; overview and the Benchmark_Path; midday clear and night rain; High and Low; WebGPU; plus the scripted events `blend` (dusk clear), `lamps` (dusk clear), and `tier` (night rain) on both tiers. 14 cells.
2. **Reduced matrix, part A** (`--city=15,50 --view=overview,lane --env=midday-clear,dusk-clear,night-rain --event=none`): cities 15 and 50; overview and lane; midday clear, dusk clear, and night rain; both tiers; WebGPU. 24 cells. The filters also kept the default matrix's six WebGL 2 cells for the 50-building city (overview in the same three Environments, both tiers), so this run has 30 cells.
3. **Reduced matrix, part B, the night facade views** (`--city=15,50 --view=facade-tallest,facade-beacon,facade-reopened --env=night-rain --event=none`): cities 15 and 50; all three facade views; night rain; both tiers; WebGPU. 12 cells.

Raw reports (gitignored): `bench-results/baseline/quick/2026-12-01T03-17-37-2719fb9-dirty.json`, `bench-results/baseline/reduced-a/2026-12-01T03-34-48-2719fb9-dirty.json`, `bench-results/baseline/reduced-b/2026-12-01T04-04-29-2719fb9-dirty.json`.

Reading the tables: "Hitches" is the median over the three repeats, while the verdict counts a Hitch in any repeat. "Real lights", "Draw calls", and "Mesh instances" are the peak values seen during the sample window. "GPU frame ms" is the median GPU_Frame_Time of the profiler pass, summed over all passes.

## Results against Requirement 1

Every judged cell fails at least one criterion, as expected before the pipeline changes. 52 of 56 cells fail. The other four are WebGL 2 cells with no Hitch, which are only recorded (Requirement 7.3) and have no frame-time target.

- **1.1, High median ≤ 16.7 ms.** Fails on the 50-building overview in all three Environments (median 33.2–33.3 ms, so 30 fps) and on the 50-building lane at dusk (16.8 ms). Every other High cell has a median of 16.7 ms.
- **1.2, High p95 ≤ 20 ms.** Fails in every High WebGPU cell: p95 is 33.3–33.5 ms (one dropped frame in at least 5 % of frames), and 49.9–50.0 ms in the lane at dusk and in night rain, the 50-building overview at dusk and in night rain, the 50-building reopened facade, and the `blend` event.
- **1.4, Low median GPU_Frame_Time ≤ 10 ms.** Fails in every Low WebGPU cell: 11.6–13.4 ms. The Forward pass alone takes 7.0–10.4 ms (with up to 8 Real_Lights), Compose 2.0–3.8 ms.
- **1.5, no Hitches and no shader compiles during events.** Hitches appear in most High cells (up to 9 in one repeat in the lane at dusk, the 50-building reopened facade, and 8 in the `blend` event) and in two Low path cells and the Low `tier` event. The `tier` event compiles shaders on both tiers in all three repeats (High 36 → 64, Low 19 → 55).
- **Recorded only:** the WebGL 2 cells for the 50-building city hold a 16.7 ms median on both tiers (p95 33.4 ms on High). Two of them still fail 1.5 with one Hitch in one repeat.

Observations to keep in mind for later checkpoints (not investigated here):

- The 50-building overview on High runs at 30 fps on WebGPU (median 33.2 ms) but at 60 fps on WebGL 2 (16.7 ms), with the same draw calls (2385–2485) and 40–138 Real_Lights.
- Low's GPU_Frame_Time (about 12 ms at 15 buildings) is higher than the vsync-off Low frame interval in the research (6.6 ms). One possible cause is that the paced GPU clocks down between frames; this is a hypothesis only.
- The `tier` event cells mix frames from both tiers, so their GPU pass list contains High passes (TAA, SSAO, volumetric fog).
- The first rendered frame arrives 1.2–1.4 s after navigation for 15 buildings and 1.6–2.0 s for 50 buildings.

## Shot_Set

The Spike_Baseline Shot_Set was captured from commit `2162afe` in a temporary worktree outside the repository, served with the release build through a temporary Vite config that aliased `playcanvas` to the worktree's `playcanvas.mjs`. The candidate Shot_Set was captured from the current pipeline's `?bench` page (15-building Benchmark_City) with `npm run shots -- --tier=high` and `--tier=low`. All 64 shots per tier and source succeeded on WebGPU; no view was `baseline missing`.

The side-by-side sheets (baseline left, candidate right, one per Environment and tier, scale 0.3, JPEG quality 72, 4.3 MB in total) are in `docs/research/shots/baseline/high/` and `docs/research/shots/baseline/low/`. The two columns show different buildings: the spike block uses its own fixture threads, and the candidate uses the Benchmark_City, which has more beacons. The lighting, materials, rain, and post-processing match, as expected while the stage is unchanged.

## Tables

### Quick matrix

| City | View | Time | Weather | Tier | Device | Mode | Event | Median ms | p95 ms | Mean ms | Hitches | Draw calls | Mesh instances | Real lights | GPU frame ms | GPU pass ms | Shaders before | Shaders after | First frame ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | overview | midday | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 676 | 329 | 18 | unsupported | unsupported | 40 | 40 | 1385 |
| 15 | overview | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 1 | 705 | 331 | 45 | unsupported | unsupported | 36 | 36 | 1341 |
| 15 | path | midday | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 981 | 332 | 18 | unsupported | unsupported | 40 | 40 | 1399 |
| 15 | path | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 4 | 705 | 334 | 45 | unsupported | unsupported | 36 | 36 | 1368 |
| 15 | overview | midday | clear | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 354 | 339 | 8 | 12.22 | Compose 2.79, Downsample 0.46, Forward 8.18, SceneHalf 0.47, Upsample 0.25 | 18 | 18 | 1330 |
| 15 | overview | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 356 | 341 | 8 | 11.86 | Compose 2.66, Downsample 0.44, Forward 8.02, SceneHalf 0.46, Upsample 0.24 | 19 | 19 | 1294 |
| 15 | path | midday | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 354 | 347 | 8 | 12.18 | Compose 2.59, Downsample 0.42, Forward 8.25, SceneHalf 0.46, Upsample 0.23 | 18 | 18 | 1290 |
| 15 | path | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 356 | 349 | 8 | 12.33 | Compose 2.56, Downsample 0.42, Forward 8.63, SceneHalf 0.44, Upsample 0.23 | 19 | 19 | 1313 |
| 15 | overview | dusk | clear | high | webgpu | paced | blend | 16.70 | 49.90 | - | 4 | 1020 | 329 | 45 | unsupported | unsupported | 40 | 40 | 1397 |
| 15 | overview | dusk | clear | high | webgpu | paced | lamps | 16.70 | 33.40 | - | 0 | 703 | 329 | 45 | unsupported | unsupported | 40 | 40 | 1365 |
| 15 | overview | night | rain | high | webgpu | paced | tier | 16.70 | 33.30 | - | 4 | 985 | 341 | 45 | unsupported | unsupported | 36 | 64 | 1352 |
| 15 | overview | dusk | clear | low | webgpu | paced | blend | 16.70 | 16.80 | - | 0 | 354 | 339 | 8 | 11.82 | Compose 2.76, Downsample 0.45, Forward 7.88, SceneHalf 0.45, Upsample 0.25 | 18 | 18 | 1296 |
| 15 | overview | dusk | clear | low | webgpu | paced | lamps | 16.70 | 16.80 | - | 0 | 354 | 339 | 8 | 12.98 | Compose 2.99, Downsample 0.49, Forward 8.73, SceneHalf 0.49, Upsample 0.27 | 18 | 18 | 1276 |
| 15 | overview | night | rain | low | webgpu | paced | tier | 16.70 | 33.30 | - | 4 | 705 | 341 | 45 | 13.44 | Compose 2.74, DepthAwareBlur 0.70, Downsample 0.45, Forward 8.32, Prepass 0.62, SceneHalf 0.46, Ssao 0.86, TAA 3.84, Upsample 0.25, VolumetricFog 1.72, VolumetricFogCombine 0.60 | 19 | 55 | 1183 |

Verdicts:

- fail | 15 overview midday-clear high webgpu | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 15 overview night-rain high webgpu | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 15 path midday-clear high webgpu | p95 33.40 ms > 20 ms (1.2)
- fail | 15 path night-rain high webgpu | p95 33.40 ms > 20 ms (1.2); 4 Hitches in a repeat (1.5)
- fail | 15 overview midday-clear low webgpu | GPU frame 12.22 ms > 10 ms (1.4)
- fail | 15 overview night-rain low webgpu | GPU frame 11.86 ms > 10 ms (1.4)
- fail | 15 path midday-clear low webgpu | GPU frame 12.18 ms > 10 ms (1.4); 1 Hitch in a repeat (1.5)
- fail | 15 path night-rain low webgpu | GPU frame 12.33 ms > 10 ms (1.4); 1 Hitch in a repeat (1.5)
- fail | 15 overview dusk-clear high webgpu event blend | p95 49.90 ms > 20 ms (1.2); 8 Hitches in a repeat (1.5)
- fail | 15 overview dusk-clear high webgpu event lamps | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 15 overview night-rain high webgpu event tier | p95 33.30 ms > 20 ms (1.2); 4 Hitches in a repeat (1.5); shaders compiled during the event in 3 repeat(s) (1.5, 5.4)
- fail | 15 overview dusk-clear low webgpu event blend | GPU frame 11.82 ms > 10 ms (1.4)
- fail | 15 overview dusk-clear low webgpu event lamps | GPU frame 12.98 ms > 10 ms (1.4)
- fail | 15 overview night-rain low webgpu event tier | GPU frame 13.44 ms > 10 ms (1.4); 5 Hitches in a repeat (1.5); shaders compiled during the event in 3 repeat(s) (1.5, 5.4)

### Reduced matrix, part A: overview and lane

| City | View | Time | Weather | Tier | Device | Mode | Event | Median ms | p95 ms | Mean ms | Hitches | Draw calls | Mesh instances | Real lights | GPU frame ms | GPU pass ms | Shaders before | Shaders after | First frame ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | overview | midday | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 676 | 329 | 18 | unsupported | unsupported | 40 | 40 | 1259 |
| 15 | overview | dusk | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 703 | 329 | 45 | unsupported | unsupported | 40 | 40 | 1236 |
| 15 | overview | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 2 | 705 | 331 | 45 | unsupported | unsupported | 36 | 36 | 1357 |
| 15 | lane | midday | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 3 | 670 | 329 | 18 | unsupported | unsupported | 40 | 40 | 1374 |
| 15 | lane | dusk | clear | high | webgpu | paced | - | 16.70 | 50.00 | - | 9 | 697 | 329 | 45 | unsupported | unsupported | 40 | 40 | 1405 |
| 15 | lane | night | rain | high | webgpu | paced | - | 16.70 | 50.00 | - | 4 | 699 | 331 | 45 | unsupported | unsupported | 36 | 36 | 1394 |
| 15 | overview | midday | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 354 | 339 | 8 | 11.75 | Compose 2.73, Downsample 0.45, Forward 7.80, SceneHalf 0.46, Upsample 0.25 | 18 | 18 | 1306 |
| 15 | overview | dusk | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 354 | 339 | 8 | 12.41 | Compose 2.81, Downsample 0.47, Forward 8.30, SceneHalf 0.49, Upsample 0.25 | 18 | 18 | 1379 |
| 15 | overview | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 356 | 341 | 8 | 12.15 | Compose 2.76, Downsample 0.45, Forward 8.27, SceneHalf 0.45, Upsample 0.24 | 19 | 19 | 1376 |
| 15 | lane | midday | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 351 | 339 | 8 | 12.68 | Compose 2.27, Downsample 0.38, Forward 9.35, SceneHalf 0.43, Upsample 0.20 | 18 | 18 | 1366 |
| 15 | lane | dusk | clear | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 351 | 339 | 8 | 12.15 | Compose 2.20, Downsample 0.37, Forward 8.92, SceneHalf 0.42, Upsample 0.19 | 18 | 18 | 1293 |
| 15 | lane | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 353 | 341 | 8 | 12.61 | Compose 2.24, Downsample 0.37, Forward 9.32, SceneHalf 0.43, Upsample 0.20 | 19 | 19 | 1313 |
| 50 | overview | midday | clear | high | webgpu | paced | - | 33.20 | 33.40 | - | 1 | 2385 | 1196 | 40 | unsupported | unsupported | 40 | 40 | 2029 |
| 50 | overview | dusk | clear | high | webgpu | paced | - | 33.30 | 50.00 | - | 1 | 2483 | 1196 | 138 | unsupported | unsupported | 40 | 40 | 1898 |
| 50 | overview | night | rain | high | webgpu | paced | - | 33.20 | 49.90 | - | 2 | 2485 | 1198 | 138 | unsupported | unsupported | 36 | 36 | 1877 |
| 50 | lane | midday | clear | high | webgpu | paced | - | 16.70 | 33.40 | - | 1 | 711 | 1196 | 40 | unsupported | unsupported | 40 | 40 | 1864 |
| 50 | lane | dusk | clear | high | webgpu | paced | - | 16.80 | 50.00 | - | 8 | 744 | 1196 | 138 | unsupported | unsupported | 40 | 40 | 1908 |
| 50 | lane | night | rain | high | webgpu | paced | - | 16.70 | 50.00 | - | 4 | 746 | 1198 | 138 | unsupported | unsupported | 36 | 36 | 1792 |
| 50 | overview | midday | clear | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 1230 | 1215 | 8 | 11.75 | Compose 3.26, Downsample 0.52, Forward 7.19, SceneHalf 0.49, Upsample 0.29 | 18 | 18 | 1769 |
| 50 | overview | dusk | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 1230 | 1215 | 8 | 11.70 | Compose 3.22, Downsample 0.52, Forward 7.13, SceneHalf 0.47, Upsample 0.29 | 18 | 18 | 1767 |
| 50 | overview | night | rain | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 1232 | 1217 | 8 | 11.60 | Compose 3.06, Downsample 0.50, Forward 7.16, SceneHalf 0.48, Upsample 0.28 | 19 | 19 | 1748 |
| 50 | lane | midday | clear | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 371 | 1215 | 8 | 12.13 | Compose 2.12, Downsample 0.36, Forward 9.00, SceneHalf 0.42, Upsample 0.19 | 18 | 18 | 1724 |
| 50 | lane | dusk | clear | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 371 | 1215 | 8 | 12.40 | Compose 2.20, Downsample 0.36, Forward 9.22, SceneHalf 0.39, Upsample 0.19 | 18 | 18 | 1707 |
| 50 | lane | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 373 | 1217 | 8 | 12.74 | Compose 2.17, Downsample 0.36, Forward 9.59, SceneHalf 0.39, Upsample 0.19 | 19 | 19 | 1721 |
| 50 | overview | midday | clear | high | webgl2 | paced | - | 16.70 | 33.40 | - | 0 | 2385 | 1196 | 40 | unsupported | unsupported | 25 | 25 | 1403 |
| 50 | overview | dusk | clear | high | webgl2 | paced | - | 16.70 | 33.40 | - | 0 | 2483 | 1196 | 138 | unsupported | unsupported | 25 | 25 | 1427 |
| 50 | overview | night | rain | high | webgl2 | paced | - | 16.70 | 33.40 | - | 0 | 2485 | 1198 | 138 | unsupported | unsupported | 22 | 22 | 1388 |
| 50 | overview | midday | clear | low | webgl2 | paced | - | 16.70 | 16.80 | - | 0 | 1230 | 1215 | 8 | unsupported | unsupported | 12 | 12 | 1296 |
| 50 | overview | dusk | clear | low | webgl2 | paced | - | 16.70 | 16.80 | - | 0 | 1230 | 1215 | 8 | unsupported | unsupported | 12 | 12 | 1276 |
| 50 | overview | night | rain | low | webgl2 | paced | - | 16.70 | 16.80 | - | 0 | 1232 | 1217 | 8 | unsupported | unsupported | 13 | 13 | 1276 |

Verdicts:

- fail | 15 overview midday-clear high webgpu | p95 33.40 ms > 20 ms (1.2)
- fail | 15 overview dusk-clear high webgpu | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 15 overview night-rain high webgpu | p95 33.40 ms > 20 ms (1.2); 2 Hitches in a repeat (1.5)
- fail | 15 lane midday-clear high webgpu | p95 33.40 ms > 20 ms (1.2); 4 Hitches in a repeat (1.5)
- fail | 15 lane dusk-clear high webgpu | p95 50.00 ms > 20 ms (1.2); 9 Hitches in a repeat (1.5)
- fail | 15 lane night-rain high webgpu | p95 50.00 ms > 20 ms (1.2); 5 Hitches in a repeat (1.5)
- fail | 15 overview midday-clear low webgpu | GPU frame 11.75 ms > 10 ms (1.4)
- fail | 15 overview dusk-clear low webgpu | GPU frame 12.41 ms > 10 ms (1.4)
- fail | 15 overview night-rain low webgpu | GPU frame 12.15 ms > 10 ms (1.4)
- fail | 15 lane midday-clear low webgpu | GPU frame 12.68 ms > 10 ms (1.4)
- fail | 15 lane dusk-clear low webgpu | GPU frame 12.15 ms > 10 ms (1.4)
- fail | 15 lane night-rain low webgpu | GPU frame 12.61 ms > 10 ms (1.4)
- fail | 50 overview midday-clear high webgpu | median 33.20 ms > 16.7 ms (1.1); p95 33.40 ms > 20 ms (1.2); 2 Hitches in a repeat (1.5)
- fail | 50 overview dusk-clear high webgpu | median 33.30 ms > 16.7 ms (1.1); p95 50.00 ms > 20 ms (1.2); 6 Hitches in a repeat (1.5)
- fail | 50 overview night-rain high webgpu | median 33.20 ms > 16.7 ms (1.1); p95 49.90 ms > 20 ms (1.2); 2 Hitches in a repeat (1.5)
- fail | 50 lane midday-clear high webgpu | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 50 lane dusk-clear high webgpu | median 16.80 ms > 16.7 ms (1.1); p95 50.00 ms > 20 ms (1.2); 9 Hitches in a repeat (1.5)
- fail | 50 lane night-rain high webgpu | p95 50.00 ms > 20 ms (1.2); 7 Hitches in a repeat (1.5)
- fail | 50 overview midday-clear low webgpu | GPU frame 11.75 ms > 10 ms (1.4)
- fail | 50 overview dusk-clear low webgpu | GPU frame 11.70 ms > 10 ms (1.4)
- fail | 50 overview night-rain low webgpu | GPU frame 11.60 ms > 10 ms (1.4)
- fail | 50 lane midday-clear low webgpu | GPU frame 12.13 ms > 10 ms (1.4)
- fail | 50 lane dusk-clear low webgpu | GPU frame 12.40 ms > 10 ms (1.4)
- fail | 50 lane night-rain low webgpu | GPU frame 12.74 ms > 10 ms (1.4)
- fail | 50 overview midday-clear high webgl2 | 1 Hitch in a repeat (1.5)
- fail | 50 overview dusk-clear high webgl2 | 1 Hitch in a repeat (1.5)
- recorded | 50 overview night-rain high webgl2 | 
- recorded | 50 overview midday-clear low webgl2 | 
- recorded | 50 overview dusk-clear low webgl2 | 
- recorded | 50 overview night-rain low webgl2 |

### Reduced matrix, part B: night facade views

| City | View | Time | Weather | Tier | Device | Mode | Event | Median ms | p95 ms | Mean ms | Hitches | Draw calls | Mesh instances | Real lights | GPU frame ms | GPU pass ms | Shaders before | Shaders after | First frame ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | facade-tallest | night | rain | high | webgpu | paced | - | 16.70 | 33.50 | - | 2 | 355 | 334 | 45 | unsupported | unsupported | 36 | 36 | 1199 |
| 15 | facade-beacon | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 350 | 334 | 45 | unsupported | unsupported | 36 | 36 | 1189 |
| 15 | facade-reopened | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 1 | 347 | 334 | 45 | unsupported | unsupported | 36 | 36 | 1196 |
| 15 | facade-tallest | night | rain | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 183 | 349 | 8 | 13.30 | Compose 2.00, Downsample 0.34, Forward 10.36, SceneHalf 0.39, Upsample 0.18 | 19 | 19 | 1151 |
| 15 | facade-beacon | night | rain | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 181 | 349 | 8 | 12.99 | Compose 2.37, Downsample 0.40, Forward 9.56, SceneHalf 0.44, Upsample 0.21 | 19 | 19 | 1182 |
| 15 | facade-reopened | night | rain | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 178 | 349 | 8 | 13.15 | Compose 2.48, Downsample 0.42, Forward 9.59, SceneHalf 0.45, Upsample 0.22 | 19 | 19 | 1159 |
| 50 | facade-tallest | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 0 | 344 | 1210 | 138 | unsupported | unsupported | 36 | 36 | 1568 |
| 50 | facade-beacon | night | rain | high | webgpu | paced | - | 16.70 | 33.40 | - | 1 | 363 | 1210 | 138 | unsupported | unsupported | 36 | 36 | 1573 |
| 50 | facade-reopened | night | rain | high | webgpu | paced | - | 16.70 | 50.00 | - | 4 | 1325 | 1210 | 138 | unsupported | unsupported | 36 | 36 | 1624 |
| 50 | facade-tallest | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 178 | 1260 | 8 | 12.41 | Compose 3.83, Downsample 0.64, Forward 6.97, SceneHalf 0.61, Upsample 0.34 | 19 | 19 | 1584 |
| 50 | facade-beacon | night | rain | low | webgpu | paced | - | 16.70 | 16.80 | - | 0 | 187 | 1260 | 8 | 13.11 | Compose 1.99, Downsample 0.34, Forward 10.20, SceneHalf 0.39, Upsample 0.18 | 19 | 19 | 1572 |
| 50 | facade-reopened | night | rain | low | webgpu | paced | - | 16.70 | 16.70 | - | 0 | 672 | 1260 | 8 | 13.00 | Compose 2.31, Downsample 0.38, Forward 9.71, SceneHalf 0.38, Upsample 0.21 | 19 | 19 | 1580 |

Verdicts:

- fail | 15 facade-tallest night-rain high webgpu | p95 33.50 ms > 20 ms (1.2); 3 Hitches in a repeat (1.5)
- fail | 15 facade-beacon night-rain high webgpu | p95 33.40 ms > 20 ms (1.2)
- fail | 15 facade-reopened night-rain high webgpu | p95 33.40 ms > 20 ms (1.2); 1 Hitch in a repeat (1.5)
- fail | 15 facade-tallest night-rain low webgpu | GPU frame 13.30 ms > 10 ms (1.4)
- fail | 15 facade-beacon night-rain low webgpu | GPU frame 12.99 ms > 10 ms (1.4)
- fail | 15 facade-reopened night-rain low webgpu | GPU frame 13.15 ms > 10 ms (1.4)
- fail | 50 facade-tallest night-rain high webgpu | p95 33.40 ms > 20 ms (1.2)
- fail | 50 facade-beacon night-rain high webgpu | p95 33.40 ms > 20 ms (1.2); 4 Hitches in a repeat (1.5)
- fail | 50 facade-reopened night-rain high webgpu | p95 50.00 ms > 20 ms (1.2); 9 Hitches in a repeat (1.5)
- fail | 50 facade-tallest night-rain low webgpu | GPU frame 12.41 ms > 10 ms (1.4)
- fail | 50 facade-beacon night-rain low webgpu | GPU frame 13.11 ms > 10 ms (1.4)
- fail | 50 facade-reopened night-rain low webgpu | GPU frame 13.00 ms > 10 ms (1.4)
