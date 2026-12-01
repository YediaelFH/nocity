# Benchmark checkpoint after render-pipeline Task 3

Checkpoint Task 4 of `render-pipeline`: the pipeline after Task 2 (tier settings and the lamp light pool) and Task 3 (static batching), compared with the before numbers in `docs/research/bench-baseline.md`.

## Setup

Same as the baseline, so the comparison is like for like:

| Item | Value |
| --- | --- |
| Date | 2026-12-01 (runs from 09:34 to 10:34 UTC) |
| Git sha | `8f39e6c` (Task 3 commit). The tree was dirty only in `tasks.md`, `tasks.meta.json`, and the untracked, unimported `src/render/bakedAo.ts` |
| Build | PlayCanvas 2.24.3 release build for Frame_Time runs, profiler build for GPU timings (both started by the runner) |
| Device, browser, viewport | Reference_Laptop, Playwright Chromium 159, 1366 × 768 at DPR 1, WebGPU |
| Mode and repeats | `paced`, 3 repeats per cell, median of the runs |
| Cells | The same three invocations as the baseline: `--quick`; reduced part A (`--city=15,50 --view=overview,lane --env=midday-clear,dusk-clear,night-rain --event=none`, 30 cells incl. six WebGL 2 cells); reduced part B (`--city=15,50 --view=facade-tallest,facade-beacon,facade-reopened --env=night-rain --event=none`, 12 cells) |

Raw reports (gitignored): `bench-results/task-4/quick/2026-12-01T09-34-21-8f39e6c-dirty.json`, `bench-results/task-4/reduced-a/2026-12-01T09-51-43-8f39e6c-dirty.json`, `bench-results/task-4/reduced-b/2026-12-01T10-21-17-8f39e6c-dirty.json`.

`npx vitest run`: 24 files, 201 tests, all passed. `npm run typecheck`: clean.

## Summary

Of the 56 cells, 52 failed before. Now 42 fail, 8 pass, and 6 are WebGL 2 cells that are only recorded (all six now have no Hitch and a p95 of 16.7–16.8 ms).

- **Draw calls and mesh instances (Task 3).** Down by about 73 % in every cell: the 15-building overview 676 → 184 draw calls and 329 → 76 mesh instances; the 50-building overview 2385 → 601 and 1196 → 286.
- **Real_Lights (Task 2).** Capped at 16 on High and 6 on Low in every cell (before: up to 45 at 15 buildings and 138 at 50). The `tier` event reports 16 on Low because it mixes frames of both tiers.
- **1.1, High median ≤ 16.7 ms.** Now met in every High cell. The 50-building overview went from 33.2–33.3 ms (30 fps) to 16.7 ms, and the 50-building lane at dusk from 16.8 to 16.7 ms.
- **1.2, High p95 ≤ 20 ms.** Now met in 8 High cells: the overview at dusk and night on both cities, the lane at night on both cities, the 15-building beacon facade, and the quick night-rain overview. Still failing at 33.2–33.4 ms (one dropped frame in at least 5 % of frames): every midday cell, the lane at dusk, the Benchmark_Path, the `blend` and `lamps` events, and five of the six night-rain facade views. No cell is at 50 ms any more (before: eight cells).
- **1.4, Low median GPU_Frame_Time ≤ 10 ms.** Not improved: 11.7–13.3 ms (before 11.6–13.4 ms). In reduced part A every Low cell is 0.2–1.2 ms slower, but the full-screen passes that do not depend on the scene (Compose, Downsample, SceneHalf, Upsample) rose by the same 5–15 %, and the quick-matrix Low cells moved by −0.8 to +0.2 ms. That pattern points at the GPU clock state in paced mode rather than at a higher scene cost. This is a hypothesis; it was not verified. Forward stays at 7.4–10.1 ms on Low with 6 Real_Lights.
- **1.5, no Hitches and no shader compiles.** Hitches dropped sharply: the worst repeat per High cell is now 0–1 in most cells (before up to 9). Remaining: the quick path at midday (6 in one repeat), the quick overview at midday (3), the `blend` event (2), and the `tier` event (5 on High, 4 on Low), which still compiles shaders on both tiers in all three repeats (High 43 → 85, Low 23 → 70).
- **First frame (6.1, target ≤ 5 s).** 1.2–1.6 s for 15 buildings and 1.6–1.95 s for 50. The 50-building facade cells start 100–380 ms later than before (for example 1572 → 1953 ms), which is plausibly the batch build. The 50-building overview and lane cells start 50–190 ms earlier.

The remaining High p95 failures cluster in Environments with a sun (midday, dusk) and in close facade views at night in rain. Later tasks cover these: baked AO replacing SSAO (Task 5), fog tuning (Task 6), the shadow schedule (Task 7), and the shader warm-up for the `tier` event. This checkpoint did not profile which of them matters most.

## Shot review (Requirement 3.1 and 5.2)

The candidate High Shot_Set was captured with `npm run shots -- --tier=high` (64 of 64 shots on WebGPU, release build, sha `8f39e6c`). The side-by-side sheets were built against the stored Spike_Baseline PNGs from Task 1.14 (`bench-results/shots/baseline/high/`, copied to `bench-results/task-4/shots/baseline/high/`). I reviewed the overview, lane, and three facade views at dusk and night, clear and rain, at half and full resolution. The two columns show different buildings: the spike block uses its own threads, and the Benchmark_City has more beacons. Both have the central plaza with lantern strings and the street lamps around the block, so the lamp glow can be compared.

| View | Dusk clear | Dusk rain | Night clear | Night rain |
| --- | --- | --- | --- | --- |
| Overview | Glow lost on the ground | Plaza dimmer; streets better | Glow lost on the ground | Plaza dimmer; streets better |
| Lane | Plaza somewhat dimmer | OK | Plaza somewhat dimmer | OK |
| Facade views (tallest, beacon, reopened) | OK | OK | OK | OK |

- **Bulbs stay lit (5.2 holds).** Every Lamp that is on still looks lit through its emissive bulb: lanterns, shop glows, street lamp heads, and beacons, in every view and Environment reviewed.
- **The light pools on the ground are mostly gone in the overview at dusk and night, clear weather (3.4, 3.1).** In the baseline the whole plaza floor and the sidewalks next to the street lamps sit in warm pools. In the candidate the plaza floor is dark except near the beacon buildings, and the sidewalks show only faint spots under the street lamps. The lane view loses less, because the camera target is near the plaza and the pool hands its Real_Lights to the lamps there. Evidence: `docs/research/shots/task-4/overview-plaza-night-dusk-clear.jpg` (night clear on top, dusk clear below; baseline left, candidate right).
- **Rain is equal or better.** With wet ground, the glow decals and rain streaks give each street lamp a visible pool and a reflection on the road. The overview and lane streets look richer than the baseline. The plaza floor is still dimmer than in the baseline.
- **Facade views lose nothing.** Lanterns, shop glows, and street lamps light nearby walls, signs stay legible, and the beacon light washes the neighboring walls.
- **The change predates batching.** The overview and lane night shots captured during Task 3.2 (manifest sha `abebf73`) are nearly identical to the current ones (PSNR 47.9 and 48.2 dB). So batching did not cause the change; it comes from the Task 2 light pool and decals.

Likely cause (not fixed here, needs an owner decision):

1. On dry ground, a Lamp without a Real_Light shows its ground glow decal at `GLOW_DRY = 0.35` (`src/render/lampState.ts:257`), against `GLOW_WET = 1.25` in rain. That is too dim to stand in for the pool of light a Real_Light used to cast.
2. Each lantern string is one Lamp at its lowest point, with one decal of size 4.5 (`src/render/block.ts:440–450`). In the spike, every one of those Lamps was a Real_Light. Now a plaza with several strings gets a few small glow spots.
3. The pool ranks Lamps by distance to the camera target with a +6 bonus for beacons (`chooseLamps` and the bonus table in `src/render/lightPool.ts:31` and `:85`). In the overview of the beacon-rich Benchmark_City, most of the 16 Real_Lights go to beacons near the center rather than to plaza lanterns.

Other notes:

- The first page load of the shot run logged one 404 (`morning-clear: 1 page error(s)`). It is probably the browser's automatic favicon request. I did not investigate it.

## Tables

The arrow shows baseline → after. "Max Hitches/repeat" is the worst repeat, which the verdict uses. "GPU frame ms" and "Forward ms" come from the profiler pass on Low WebGPU cells.

### Quick matrix

| City | View | Env | Tier | Device | Event | Median ms | p95 ms | Max Hitches/repeat | Draw calls | Mesh inst. | Real lights | GPU frame ms (Low) | Forward ms (Low) | First frame ms | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | overview | midday-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 1 → 3 | 676 → 184 | 329 → 76 | 18 → 16 | n/a → n/a | n/a → n/a | 1385 → 1562 | fail → fail |
| 15 | overview | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 16.8 | 1 → 0 | 705 → 188 | 331 → 78 | 45 → 16 | n/a → n/a | n/a → n/a | 1341 → 1416 | fail → pass |
| 15 | path | midday-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 0 → 6 | 981 → 255 | 332 → 79 | 18 → 16 | n/a → n/a | n/a → n/a | 1399 → 1505 | fail → fail |
| 15 | path | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.2 | 4 → 1 | 705 → 192 | 334 → 81 | 45 → 16 | n/a → n/a | n/a → n/a | 1368 → 1399 | fail → fail |
| 15 | overview | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 354 → 104 | 339 → 91 | 8 → 6 | 12.22 → 12.36 | 8.18 → 8.24 | 1330 → 1343 | fail → fail |
| 15 | overview | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 356 → 108 | 341 → 93 | 8 → 6 | 11.86 → 11.73 | 8.02 → 7.47 | 1294 → 1336 | fail → fail |
| 15 | path | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.8 | 1 → 0 | 354 → 105 | 347 → 94 | 8 → 6 | 12.18 → 11.98 | 8.25 → 7.93 | 1290 → 1341 | fail → fail |
| 15 | path | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.8 | 1 → 0 | 356 → 108 | 349 → 96 | 8 → 6 | 12.33 → 12.23 | 8.63 → 8.10 | 1313 → 1388 | fail → fail |
| 15 | overview | dusk-clear | high | webgpu | blend | 16.7 → 16.7 | 49.9 → 33.4 | 8 → 2 | 1020 → 259 | 329 → 76 | 45 → 16 | n/a → n/a | n/a → n/a | 1397 → 1454 | fail → fail |
| 15 | overview | dusk-clear | high | webgpu | lamps | 16.7 → 16.7 | 33.4 → 33.3 | 1 → 0 | 703 → 185 | 329 → 76 | 45 → 16 | n/a → n/a | n/a → n/a | 1365 → 1414 | fail → fail |
| 15 | overview | night-rain | high | webgpu | tier | 16.7 → 16.7 | 33.3 → 16.8 | 4 → 5 | 985 → 252 | 341 → 93 | 45 → 16 | n/a → n/a | n/a → n/a | 1352 → 1391 | fail → fail |
| 15 | overview | dusk-clear | low | webgpu | blend | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 354 → 105 | 339 → 91 | 8 → 6 | 11.82 → 12.06 | 7.88 → 7.56 | 1296 → 1368 | fail → fail |
| 15 | overview | dusk-clear | low | webgpu | lamps | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 354 → 105 | 339 → 91 | 8 → 6 | 12.98 → 12.18 | 8.73 → 8.14 | 1276 → 1350 | fail → fail |
| 15 | overview | night-rain | low | webgpu | tier | 16.7 → 16.7 | 33.3 → 16.8 | 5 → 4 | 705 → 188 | 341 → 93 | 45 → 16 | 13.44 → 13.27 | 8.32 → 3.72 | 1183 → 1228 | fail → fail |

### Reduced matrix, part A: overview and lane

| City | View | Env | Tier | Device | Event | Median ms | p95 ms | Max Hitches/repeat | Draw calls | Mesh inst. | Real lights | GPU frame ms (Low) | Forward ms (Low) | First frame ms | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | overview | midday-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 0 → 1 | 676 → 184 | 329 → 76 | 18 → 16 | n/a → n/a | n/a → n/a | 1259 → 1305 | fail → fail |
| 15 | overview | dusk-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 16.8 | 1 → 0 | 703 → 185 | 329 → 76 | 45 → 16 | n/a → n/a | n/a → n/a | 1236 → 1303 | fail → pass |
| 15 | overview | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 16.8 | 2 → 0 | 705 → 188 | 331 → 78 | 45 → 16 | n/a → n/a | n/a → n/a | 1357 → 1274 | fail → pass |
| 15 | lane | midday-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 4 → 1 | 670 → 182 | 329 → 76 | 18 → 16 | n/a → n/a | n/a → n/a | 1374 → 1297 | fail → fail |
| 15 | lane | dusk-clear | high | webgpu | - | 16.7 → 16.7 | 50.0 → 33.4 | 9 → 1 | 697 → 183 | 329 → 76 | 45 → 16 | n/a → n/a | n/a → n/a | 1405 → 1299 | fail → fail |
| 15 | lane | night-rain | high | webgpu | - | 16.7 → 16.7 | 50.0 → 16.7 | 5 → 0 | 699 → 186 | 331 → 78 | 45 → 16 | n/a → n/a | n/a → n/a | 1394 → 1255 | fail → pass |
| 15 | overview | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 354 → 104 | 339 → 91 | 8 → 6 | 11.75 → 12.82 | 7.80 → 8.54 | 1306 → 1214 | fail → fail |
| 15 | overview | dusk-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 354 → 105 | 339 → 91 | 8 → 6 | 12.41 → 12.57 | 8.30 → 7.92 | 1379 → 1218 | fail → fail |
| 15 | overview | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 356 → 108 | 341 → 93 | 8 → 6 | 12.15 → 12.78 | 8.27 → 8.22 | 1376 → 1216 | fail → fail |
| 15 | lane | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 351 → 104 | 339 → 91 | 8 → 6 | 12.68 → 13.14 | 9.35 → 9.73 | 1366 → 1223 | fail → fail |
| 15 | lane | dusk-clear | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 351 → 105 | 339 → 91 | 8 → 6 | 12.15 → 12.76 | 8.92 → 9.31 | 1293 → 1219 | fail → fail |
| 15 | lane | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 353 → 108 | 341 → 93 | 8 → 6 | 12.61 → 13.08 | 9.32 → 9.64 | 1313 → 1228 | fail → fail |
| 50 | overview | midday-clear | high | webgpu | - | 33.2 → 16.7 | 33.4 → 33.3 | 2 → 1 | 2385 → 601 | 1196 → 286 | 40 → 16 | n/a → n/a | n/a → n/a | 2029 → 1841 | fail → fail |
| 50 | overview | dusk-clear | high | webgpu | - | 33.3 → 16.7 | 50.0 → 16.8 | 6 → 0 | 2483 → 602 | 1196 → 286 | 138 → 16 | n/a → n/a | n/a → n/a | 1898 → 1819 | fail → pass |
| 50 | overview | night-rain | high | webgpu | - | 33.2 → 16.7 | 49.9 → 16.7 | 2 → 0 | 2485 → 605 | 1198 → 288 | 138 → 16 | n/a → n/a | n/a → n/a | 1877 → 1754 | fail → pass |
| 50 | lane | midday-clear | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 1 → 0 | 711 → 266 | 1196 → 286 | 40 → 16 | n/a → n/a | n/a → n/a | 1864 → 1766 | fail → fail |
| 50 | lane | dusk-clear | high | webgpu | - | 16.8 → 16.7 | 50.0 → 33.3 | 9 → 0 | 744 → 267 | 1196 → 286 | 138 → 16 | n/a → n/a | n/a → n/a | 1908 → 1794 | fail → fail |
| 50 | lane | night-rain | high | webgpu | - | 16.7 → 16.7 | 50.0 → 16.8 | 7 → 0 | 746 → 270 | 1198 → 288 | 138 → 16 | n/a → n/a | n/a → n/a | 1792 → 1704 | fail → pass |
| 50 | overview | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.8 | 0 → 0 | 1230 → 349 | 1215 → 336 | 8 → 6 | 11.75 → 12.54 | 7.19 → 7.44 | 1769 → 1677 | fail → fail |
| 50 | overview | dusk-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 1230 → 350 | 1215 → 336 | 8 → 6 | 11.70 → 12.48 | 7.13 → 7.39 | 1767 → 1720 | fail → fail |
| 50 | overview | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.8 | 0 → 0 | 1232 → 353 | 1217 → 338 | 8 → 6 | 11.60 → 12.78 | 7.16 → 7.75 | 1748 → 1698 | fail → fail |
| 50 | lane | midday-clear | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 371 → 144 | 1215 → 336 | 8 → 6 | 12.13 → 13.08 | 9.00 → 9.85 | 1724 → 1645 | fail → fail |
| 50 | lane | dusk-clear | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 371 → 145 | 1215 → 336 | 8 → 6 | 12.40 → 13.17 | 9.22 → 9.78 | 1707 → 1640 | fail → fail |
| 50 | lane | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 373 → 148 | 1217 → 338 | 8 → 6 | 12.74 → 13.13 | 9.59 → 9.82 | 1721 → 1659 | fail → fail |
| 50 | overview | midday-clear | high | webgl2 | - | 16.7 → 16.7 | 33.4 → 16.8 | 1 → 0 | 2385 → 601 | 1196 → 286 | 40 → 16 | n/a → n/a | n/a → n/a | 1403 → 1520 | fail → recorded |
| 50 | overview | dusk-clear | high | webgl2 | - | 16.7 → 16.7 | 33.4 → 16.8 | 1 → 0 | 2483 → 602 | 1196 → 286 | 138 → 16 | n/a → n/a | n/a → n/a | 1427 → 1522 | fail → recorded |
| 50 | overview | night-rain | high | webgl2 | - | 16.7 → 16.7 | 33.4 → 16.8 | 0 → 0 | 2485 → 605 | 1198 → 288 | 138 → 16 | n/a → n/a | n/a → n/a | 1388 → 1484 | recorded → recorded |
| 50 | overview | midday-clear | low | webgl2 | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 1230 → 349 | 1215 → 336 | 8 → 6 | n/a → n/a | n/a → n/a | 1296 → 1367 | recorded → recorded |
| 50 | overview | dusk-clear | low | webgl2 | - | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 1230 → 350 | 1215 → 336 | 8 → 6 | n/a → n/a | n/a → n/a | 1276 → 1393 | recorded → recorded |
| 50 | overview | night-rain | low | webgl2 | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 1232 → 353 | 1217 → 338 | 8 → 6 | n/a → n/a | n/a → n/a | 1276 → 1395 | recorded → recorded |

### Reduced matrix, part B: night facade views

| City | View | Env | Tier | Device | Event | Median ms | p95 ms | Max Hitches/repeat | Draw calls | Mesh inst. | Real lights | GPU frame ms (Low) | Forward ms (Low) | First frame ms | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | facade-tallest | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.5 → 33.3 | 3 → 0 | 355 → 150 | 334 → 81 | 45 → 16 | n/a → n/a | n/a → n/a | 1199 → 1240 | fail → fail |
| 15 | facade-beacon | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 16.8 | 0 → 0 | 350 → 154 | 334 → 81 | 45 → 16 | n/a → n/a | n/a → n/a | 1189 → 1255 | fail → pass |
| 15 | facade-reopened | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.3 | 1 → 0 | 347 → 146 | 334 → 81 | 45 → 16 | n/a → n/a | n/a → n/a | 1196 → 1266 | fail → fail |
| 15 | facade-tallest | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.8 | 0 → 0 | 183 → 85 | 349 → 96 | 8 → 6 | 13.30 → 12.86 | 10.36 → 10.09 | 1151 → 1210 | fail → fail |
| 15 | facade-beacon | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 181 → 87 | 349 → 96 | 8 → 6 | 12.99 → 13.06 | 9.56 → 9.86 | 1182 → 1210 | fail → fail |
| 15 | facade-reopened | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 178 → 82 | 349 → 96 | 8 → 6 | 13.15 → 12.97 | 9.59 → 9.57 | 1159 → 1212 | fail → fail |
| 50 | facade-tallest | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.4 | 0 → 1 | 344 → 158 | 1210 → 300 | 138 → 16 | n/a → n/a | n/a → n/a | 1568 → 1700 | fail → fail |
| 50 | facade-beacon | night-rain | high | webgpu | - | 16.7 → 16.7 | 33.4 → 33.3 | 4 → 0 | 363 → 158 | 1210 → 300 | 138 → 16 | n/a → n/a | n/a → n/a | 1573 → 1682 | fail → fail |
| 50 | facade-reopened | night-rain | high | webgpu | - | 16.7 → 16.7 | 50.0 → 33.4 | 9 → 0 | 1325 → 419 | 1210 → 300 | 138 → 16 | n/a → n/a | n/a → n/a | 1624 → 1774 | fail → fail |
| 50 | facade-tallest | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 178 → 87 | 1260 → 350 | 8 → 6 | 12.41 → 12.25 | 6.97 → 8.70 | 1584 → 1832 | fail → fail |
| 50 | facade-beacon | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.8 → 16.8 | 0 → 0 | 187 → 89 | 1260 → 350 | 8 → 6 | 13.11 → 12.48 | 10.20 → 9.79 | 1572 → 1953 | fail → fail |
| 50 | facade-reopened | night-rain | low | webgpu | - | 16.7 → 16.7 | 16.7 → 16.7 | 0 → 0 | 672 → 237 | 1260 → 350 | 8 → 6 | 13.00 → 11.73 | 9.71 → 8.85 | 1580 → 1869 | fail → fail |

## Fix: restore dry lamp glow

The owner chose to fix the lost ground glow before Task 5 (decision #42). The change touches only decals and the pool's beacon bonus. The Real_Light count, the budgets, and the fade rules are unchanged.

### Values

| Setting | Before | After | Where |
| --- | --- | --- | --- |
| `GLOW_DRY` (glow brightness on dry ground) | 0.35 | 1.0 (`GLOW_WET` stays 1.25) | `src/render/lampState.ts` |
| Lantern string glow | One decal of side 4.5 per string, at its lowest point | One decal of side 6 under each of the string's 8 lanterns, strength × 0.3. Still one Lamp and one Real_Light candidate per string. The rain streak stays a single 4.5 decal under the lowest point | `src/render/block.ts` (`LANTERN_GLOW`, `LANTERN_GLOW_SCALE`, `LANTERN_STREAK`) |
| Street lamp glow | Side 3.5 under the head (over the road) | Side 7 under the pole (on the sidewalk tiles), strength × 0.5. The rain streak stays 3.5 under the head | `STREET_GLOW`, `STREET_GLOW_SCALE`, `STREET_STREAK` |
| Shop glow | Side 2.6 | Side 5, strength × 1. The rain streak stays 2.6 | `SHOP_GLOW`, `SHOP_GLOW_SCALE`, `SHOP_STREAK` |
| Beacon roof glow | None | Side 3.5 on the roof under the lantern, strength × 0.9, no streak. A larger decal reached past small roofs and floated over the street | `BEACON_ROOF_GLOW`, `BEACON_ROOF_GLOW_SCALE` |
| Beacon pool bonus | +6 | +2 | `LAMP_BONUS.beacon`, `src/render/lightPool.ts` |

New `LampSpec` fields `glowPoints`, `glowScale`, and `streakSize` (`src/render/lamps.ts`) carry the decal layout. The pure `decalAnchors` helper in `lampState.ts` computes it once per Lamp. Every decal of a Lamp shares the Lamp's strength and Real_Light weight, so a hand-over still crossfades all of them, and extra glow points never take a Real_Light. The values were tuned over four shot iterations on the 15-building overview and lane against the Spike_Baseline.

The decal shader dims additive glow with fog transmittance, so the brighter dry glow cannot shine through fog. The decal adds light without reading the ground color. Placing the street glow under the pole matters for that reason: on the dark road, a large decal looked like a hazy blob, while on the light sidewalk tiles it reads as a pool of light, as in the spike.

### Real_Lights per Lamp kind (High, 16 lights)

Read with a temporary probe through the new `nocityBench.lightsByKind()` diagnostic, clear weather. Dusk and night are identical.

| City · view | Beacon +6 | Beacon +2 |
| --- | --- | --- |
| 15 · overview | beacon 10, shop 4, lantern 2 | beacon 8, shop 6, lantern 2 |
| 15 · lane | beacon 10, shop 4, lantern 2 | beacon 8, shop 6, lantern 2 |
| 15 · street | beacon 8, shop 4, street 4 | beacon 7, shop 5, street 4 |
| 50 · overview | beacon 10, shop 3, street 3 | street 8, shop 5, beacon 3 |
| 50 · lane | beacon 10, shop 4, lantern 2 | beacon 9, shop 4, lantern 2, street 1 |
| 50 · street | beacon 8, shop 5, street 3 | shop 7, street 5, beacon 4 |

Lamps only receive a light of their own type, and the budget is split 8 omni and 8 spot. In the 15-building city, all 8 beacons that keep a light at +2 are upward beam spot lights, which have no nearby street lamp to compete with. The two beacon roof lights that held omni slots at +6 went to shops. In the 50-building overview, the spot slots move from beams to the street lamps around the camera target.

### Shot review after the fix

High Shot_Set (`--env=dusk-clear,night-clear,dusk-rain,night-rain --view=overview,lane,facade-tallest,facade-beacon`, 16 of 16 shots) and Low overview at night clear, against `bench-results/shots/baseline/`. Sheets are in `bench-results/shots/sheets/` (gitignored).

| View | Dusk clear | Night clear | Dusk rain | Night rain |
| --- | --- | --- | --- | --- |
| Overview | Comparable | Comparable | Plaza and sidewalks better than before the fix; comparable to the baseline | Same as dusk rain |
| Lane | Comparable | Comparable | OK | OK |
| Facade tallest | OK | OK | OK | OK |
| Facade beacon | OK | OK | OK | OK |
| Low overview | – | Comparable: pools around the block, plaza warm, beams visible | – | – |

- **Plaza and sidewalks (3.4, 3.1).** The plaza floor shows a warm pool along every lantern string. Each street lamp casts a pool on the sidewalk around its pole, and the shop glows join along the building fronts. The baseline's light is still somewhat more even, because a Real_Light also lights the ground in proportion to its color while a decal only adds light. Evidence: `docs/research/shots/task-4/overview-plaza-night-dusk-clear-fix.jpg` (night clear on top, dusk clear below; columns: baseline, checkpoint candidate, fix).
- **Nothing is blown out.** The brightest spot is the base of each street lamp pole, which stays below white. Rain streaks are unchanged, and the wet plaza is somewhat brighter than at the checkpoint without washing out.
- **Beacons (4.1).** Every beacon shows its white-gold beam (kit geometry, independent of the pool) in every reviewed view. The beams also show in the 50-building overview on High at dusk and night and on Low at night, clear weather, captured with a temporary probe because the Shot_Set uses the 15-building city. The new roof decal shows a white-gold glow on the roof at any distance. At midday, the decal adds only a faint brightening on the sunlit roof. Lost: when the camera is away from a beacon, its roof light no longer holds a Real_Light, so the strong white-gold wash on neighboring walls that the checkpoint showed in the lane view (two beacon buildings at dusk in rain) is gone. The spike baseline did not show that wash in the lane view either. Close facade views still have it.

### Benchmark after the fix

Release build, paced (vsync on), WebGPU, 3 repeats, sha `934e000` plus the uncommitted fix. Raw reports (gitignored) are in `bench-results/task-4-fix/`.

Quick matrix, High (checkpoint → fix; max Hitches per repeat):

| Cell | Median ms | p95 ms | Max Hitches | Draw calls | Verdict |
| --- | --- | --- | --- | --- | --- |
| 15 overview midday-clear | 16.7 → 16.7 | 33.4 → 33.4 | 3 → 1 | 184 → 185 | fail → fail |
| 15 overview night-rain | 16.7 → 16.7 | 16.8 → 16.7 | 0 → 0 | 188 → 188 | pass → pass |
| 15 path midday-clear | 16.7 → 16.7 | 33.4 → 33.4 | 6 → 3 | 255 → 256 | fail → fail |
| 15 path night-rain | 16.7 → 16.7 | 33.2 → 33.3 | 1 → 1 | 192 → 188 | fail → fail |
| 15 overview dusk-clear `blend` | 16.7 → 16.7 | 33.4 → 33.4 | 2 → 1 | 259 → 259 | fail → fail |
| 15 overview dusk-clear `lamps` | 16.7 → 16.7 | 33.3 → 33.4 | 0 → 1 | 185 → 185 | fail → fail |
| 15 overview night-rain `tier` | 16.7 → 16.7 | 16.8 → 16.8 | 5 → 5 | 252 → 252 | fail → fail |

50-building overview, High: dusk clear 16.7 / 16.8 ms (pass, as at the checkpoint), night rain 16.7 / 16.8 ms (pass, as at the checkpoint), and night clear 16.7 / 33.4 ms with 1 Hitch (fail). The checkpoint did not measure night clear. An A/B run of the checkpoint commit in a temporary worktree also failed that cell (16.7 / 33.3 ms), so the failure predates the fix.

High GPU_Frame_Time (profiler pass, `--profile=all`), 50-building overview at night clear:

| Build | GPU frame ms | Forward ms | Volumetric fog ms |
| --- | --- | --- | --- |
| Checkpoint commit | 16.11 | 3.61 | 2.90 |
| Fix, beacon bonus temporarily +6 (decals only) | 15.85 | 3.65 | 2.61 |
| Fix, run 1 | 17.49 | 4.13 | 3.20 |
| Fix, run 2 | 16.22 | 3.74 | 2.85 |

The new decals cost about 0.04 ms of Forward time, well within the 0.4 ms decal budget. The beacon bonus change hands spot lights to street lamps, whose wide cones cover more pixels than the narrow upward beams. Forward rose by 0.1–0.5 ms between the two runs. In run 1, the passes that do not depend on the scene (TAA, Compose) were also about 5 % slower, which points at the GPU clock state. The lane at night clear measured 17.60 → 17.80 ms with equal Forward time. Fog tuning (Task 6) and baked AO (Task 5) are the planned GPU savings.

`npx vitest run`: 24 files, 206 tests, all passed (Properties 1–3 included). `npm run typecheck` and `npm run build`: clean.
