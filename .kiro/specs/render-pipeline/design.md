# Design Document: Render Pipeline

**Paused:** The measurements, chosen techniques, and target scene below describe the original batch. Re-evaluate applicable techniques against the [release route](../../../docs/implementation-plan.md#release-and-submission) before considering resumption.

## Overview

The Render Pipeline replaces the visual spike's `src/render/stage.ts` with a governed rendering foundation for the city and the `?gallery` page. It keeps the spike's look (pixel materials and shapes, full-resolution light, decisions #9 and #31) and changes how that look is paid for.

The research behind this design is in `docs/research/graphics-findings.md` (time-boxed, decision #37). Its main measurements on the Reference_Laptop:

- The spike's High tier costs 17.9 ms of GPU time per frame at 15 buildings and drops frames (vsync-on p95 33.3 ms). At 60 buildings its Forward pass alone is 11.9 ms because every Lamp is a Real_Light, and the CPU spends 17.6 ms submitting 757 draw calls.
- Four prototyped changes bring High to 12.0 ms GPU at 15 buildings, 13.8 ms at 60, and 14.7 ms at 150, and hold every presented frame at 60 Hz (p95 16.7–16.8 ms) in every tested view and Environment, on WebGPU and WebGL 2. Low runs at a median vsync-off frame interval of 6.6 ms (15 buildings) and 8.8 ms (60); its pass condition is the median GPU_Frame_Time (decision #39), which the Benchmark_Tool measures.

The recommended pipeline, in one paragraph: a fixed pool of Real_Lights (16 on High, 6 on Low) is handed to the Lamps nearest the camera target with fades, and every other Lamp is drawn lit through its emissive bulb and an instanced ground-glow decal. Ambient occlusion is baked into vertex colors when meshes are built, so SSAO and the depth prepass go away and Low gets AO too. Volumetric fog runs at a lower resolution and step count, with only spot lights scattering. Buildings and props are merged per district and material with static batching. Sun shadows render only when the sun or the scene changes, and at most every sixth frame during an Environment_Blend. All shader variants are compiled behind the loading screen. A Playwright Benchmark_Tool measures all of this repeatably.

### Recommended pipelines

| Stage | High | Low |
| --- | --- | --- |
| Device | WebGPU, WebGL 2 fallback; pixel ratio ≤ 2 | Same; pixel ratio 1 |
| Geometry | High detail blueprints, batched per district and material | Low detail when the camera distance is ≥ 30, batched the same way |
| Ambient occlusion | Baked vertex AO | Baked vertex AO |
| Real_Lights | Pool of 16, fades 0.35 s | Pool of 6, fades 0.35 s |
| Unpooled Lamps | Emissive bulb + instanced ground glow decal | Same |
| Sun shadows | PCF3, 2048, fixed caster bounds, on change only | Blob shadow decal under each building |
| Fog | Volumetric, scale 0.35, 8 steps, 6 local steps, spot lights only | Linear scene fog |
| Anti-aliasing | TAA with upscaling from 0.75, sharpness 0.5 | None (SMAA is a later option) |
| Bloom, grading, vignette | Yes | Yes |
| Rain | Two scrolled streak meshes; wet ground; streak decals under Lamps | Same |

### Frame budget

Measured values are from the profiler build at the overview (`graphics-findings.md`); "Budget" is the allowance the implementation must stay within at 50 buildings in any Benchmark_View. The targets are a median Frame_Time of 16.7 ms and a p95 of 20 ms on High, measured with vsync on (decision #38), and a median GPU_Frame_Time of 10 ms on Low, measured with WebGPU timestamp queries (decision #39) (Requirement 1).

**High (GPU):**

| Pass | Measured, 15 / 60 buildings | Budget |
| --- | --- | --- |
| Sun shadow map | 0 when idle; amortized during a blend | ≤ 3.0 on frames that render it, at most 1 in 6 frames |
| Forward (opaque + transparent) | 3.33 / 4.37 (5.73 in a night facade view) | 6.0 |
| Lamp decals (glow, streaks) | not measured (instanced, additive) | 0.4 |
| Volumetric fog + combine | 1.88 / 2.05 | 2.4 |
| TAA with upscaling | 3.88 / 4.21 | 4.3 |
| Bloom | 0.84 / 0.92 | 1.0 |
| Compose (tone map, grading, vignette, sharpening) | 2.08 / 2.22 | 2.3 |
| **GPU total** | **12.0 / 13.8** | **≤ 14.5 on non-shadow frames** |
| Headroom to 16.7 ms | 4.7 / 2.9 | ≥ 2.2 |

**High (CPU):** ≤ 8 ms per frame at 50 buildings (measured 5.75 ms render time at 60 buildings with batching), so the CPU never becomes the limit.

**Low:**

| Pass | Budget (GPU) |
| --- | --- |
| Forward | 4.5 |
| Lamp decals and blob shadows | 0.5 |
| Bloom | 0.8 |
| Compose | 1.9 |
| **GPU total** | **≤ 7.7** |
| CPU | ≤ 5 |

Measured Low frame medians: 6.6 ms at 15 buildings, 8.8 ms at 60, 9.8 ms at 150 (vsync-off frame intervals from the research, a diagnostic only). The Low pass condition is the median GPU_Frame_Time, whose budget is the GPU total above.

### Design decisions

| # | Decision | Rationale | Alternatives rejected |
| --- | --- | --- | --- |
| D1 | Fixed Real_Light pool with fades, decals for the rest | Forward cost scales with lights per pixel: 4.9 → 3.3 ms at 15 buildings, 11.9 → 4.4 ms at 60. Clustered lighting means no shader rebuilds when lights change. | All lights real (spike); baked lamp light (rebake per phase and per new building). |
| D2 | Baked vertex AO replaces SSAO on both tiers | Saves 2.2 ms (SSAO, blur, and the prepass it forced), works on Low, costs nothing per frame. | SSAO at lower settings (still 1.6 ms and nothing on Low). |
| D3 | Fog scale 0.35, 8 steps, spot-only scattering | Fog 4.1 → 1.9 ms with no visible loss after TAA; the beacon beam and lamp cones are spot lights. | Fake cones on High (more code, the fog already exists). |
| D4 | Static batching per district and material | CPU 17.6 → 5.75 ms at 60 buildings; draw calls 757 → 228. | Instancing (buildings are unique); manual merging (the built-in batcher already does it). |
| D5 | Shadow update scheduler | A blend re-rendered the shadow map every frame (p95 33.3 ms at 60 buildings); one in six frames restored 16.8 ms. | Real-time shadows; freezing the sun during blends (visible jump at the end). |
| D6 | One shader variant set for both tiers, warmed up at startup | Switching to Low changed the scene fog type and compiled 12 shaders; first rain compiled 13. Compiles in a visible frame cause Hitches. | `AppBase#precompile` (only in PlayCanvas 2.25 beta); accepting first-use stalls. |
| D7 | TAA upscaling at 0.75 and sharpness 0.5 stay | Turning upscaling off cost 4.2 ms more; sharpening costs 0.7 ms and restores pixel edges. | SMAA on High (fog noise, texture shimmer); render scale 0.6 (kept as a reserve knob). |
| D8 | Frame_Time pass/fail with vsync on; Low pass/fail by GPU_Frame_Time from WebGPU timestamp queries; vsync off only as an optional headroom diagnostic | With vsync off, Chromium's `requestAnimationFrame` intervals were bimodal (median 6 ms, p95 31–58 ms for 12 ms of GPU work). With vsync on, results were stable and repeatable, but presented intervals cannot drop below the 16.7 ms refresh interval, so Low's 10 ms target is checked on GPU time. Decisions #38 and #39. | Vsync-off medians as a pass condition (misleading); `onSubmittedWorkDone` timing (resolved in batches). |

## Architecture

```mermaid
flowchart LR
  subgraph core[src/core, pure]
    D[Descriptors and lots]
    K[Building kit box lists]
  end
  subgraph pure[src/render, pure modules]
    T[tiers.ts<br/>TierSettings]
    E[environment.ts<br/>presets and blend]
    P[lightPool.ts<br/>selection and fades]
    A[bakedAo.ts<br/>corner AO]
    S[shadowSchedule.ts]
    R[pacing.ts<br/>render on demand]
    V[devSwitches.ts]
    B[bench/benchCity.ts<br/>fixture notes]
  end
  subgraph pc[src/render, PlayCanvas]
    ST[stage.ts<br/>device, app, camera]
    F[cameraFrame.ts<br/>CameraFrame per tier]
    L[lamps.ts<br/>real lights and decals]
    M[cityMaterials.ts]
    BM[boxMesh.ts]
    BT[batching.ts]
    SH[sun.ts]
    W[warmup.ts]
    RN[rain.ts]
  end
  D --> K --> BM
  A --> BM --> BT
  T --> ST & F & L & BT
  E --> ST
  P --> L
  S --> SH
  R --> ST
  V --> ST
  M --> BM
  B --> D
  ST --> F & L & SH & W & RN
```

Data flows one way, as in `structure.md`: core box lists → `boxMesh.ts` (with baked AO) → batches per district → the stage renders them. `src/render` imports from `src/core`; `src/core` imports nothing from `src/render` (Requirement 8.4).

### Frame loop

```mermaid
sequenceDiagram
  participant App as AppBase update
  participant Stage
  participant Env as EnvironmentBlender
  participant Pool as LightPool
  participant Sun as Sun shadows
  participant Pace as Pacing
  App->>Stage: tick(dt)
  Stage->>Env: update(dt)
  Env-->>Stage: current params, blending?
  Stage->>Pool: choose(lamps, focus) every 0.25 s
  Stage->>Pool: step(dt)
  Stage->>Stage: apply weights to real lights and decals
  Stage->>Sun: shouldRender(frame, sunChanged, sceneChanged)
  Stage->>Pace: decide(changes)
  Pace-->>App: renderNextFrame or skip
```

### Module layout

`stage.ts` of the spike is split. Files marked "pure" import neither PlayCanvas nor the DOM and are unit- and property-tested in Node.

| File | Kind | Content |
| --- | --- | --- |
| `src/render/stage.ts` | PlayCanvas | Rewritten. Creates the device and app, the camera, and wires the modules below. Public API listed under Components. |
| `src/render/tiers.ts` | Pure | `TierSettings` table for `high` and `low`: pool size, fog, AA, pixel ratio cap, detail rule. |
| `src/render/cameraFrame.ts` | PlayCanvas | Builds and updates `CameraFrame` from `TierSettings` and environment params. |
| `src/render/lightPool.ts` | Pure | `chooseLamps`, `LightPool` (adopted from the lab prototype). |
| `src/render/lamps.ts` | PlayCanvas | Lamp registry, the Real_Light entities of the pool, instanced glow and streak decals. |
| `src/render/bakedAo.ts` | Pure | `Occupancy`, `aoLevel`, `cornerAo`, `flipQuad` (adopted from the lab prototype). |
| `src/render/boxMesh.ts` | PlayCanvas | Existing; always writes AO vertex colors. |
| `src/render/batching.ts` | PlayCanvas | District batch groups per tier and detail level; rebatch on change. |
| `src/render/shadowSchedule.ts` | Pure | Decides on which frames the sun shadow map renders. |
| `src/render/sun.ts` | PlayCanvas | Directional light, fixed shadow bounds, applies the schedule. |
| `src/render/pacing.ts` | Pure | Render-on-demand decision. |
| `src/render/warmup.ts` | PlayCanvas | Compiles every shader variant behind the loading screen. |
| `src/render/devSwitches.ts` | Pure | Parses development-only URL switches. |
| `src/render/environment.ts`, `cityMaterials.ts`, `pixelTextures.ts`, `pixelFont.ts`, `rain.ts`, `cameraRig.ts` | Existing | Kept; changes listed under Components. |
| `src/render/bench/benchCity.ts` | Pure | Deterministic fixture notes for Benchmark_Cities of 15, 50, and 150 buildings. |
| `src/render/bench/benchPage.ts` | PlayCanvas | `?bench` page: builds a Benchmark_City, exposes `window.nocityBench`. |
| `scripts/bench/run.mjs`, `scripts/bench/shots.mjs` | Node, Playwright | The Benchmark_Tool. |
| `src/render/lab.ts`, `labFlags.ts` | Lab | Removed once the adopted parts move to the modules above. |

## Components and Interfaces

### Stage (`stage.ts`)

```ts
export type Quality = 'high' | 'low';

export interface StageOptions {
  time: TimeOfDay;
  weather: Weather;
  quality: Quality;
  /** Development only: parsed by devSwitches.ts, empty in production builds. */
  switches?: DevSwitches;
}

export class Stage {
  static create(canvas: HTMLCanvasElement, options: StageOptions): Promise<Stage>;
  readonly app: AppBase;
  readonly device: GraphicsDevice;
  readonly camera: Entity;
  readonly materials: CityMaterials;
  readonly lamps: Lamps;
  readonly quality: Quality;
  setEnvironment(time: TimeOfDay, weather: Weather, instant?: boolean): void;
  setQuality(quality: Quality): void;
  /** Called by the city renderer after adding or changing buildings in a district. */
  markSceneChanged(district: string): void;
  /** Where the camera looks; the light pool ranks Lamps by distance to it. */
  setFocus(target: Vec3, distance: number): void;
  onUpdate(listener: (dt: number) => void): void;
  /** Resolves after warm-up; the city is shown after this. */
  readonly ready: Promise<void>;
}
```

`create` picks the device (`createGraphicsDevice` with `[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]`, Requirement 7.1), enables `BatchManager`, sets clustered lighting with shadows, cookies, and area lights off, `maxLights` 64, and `maxLightsPerCell` 16, then builds the camera frame and sun, and runs the warm-up before resolving `ready`.

### Tier settings (`tiers.ts`, pure)

```ts
export interface TierSettings {
  realLightBudget: number;        // 16 high, 6 low
  pixelRatioCap: number;          // 2 high, 1 low (both ≤ 2, Requirement 6.5)
  renderScale: number;            // 0.75 high (TAA upscaling), 1 low
  taa: boolean;                   // true high
  sharpness: number;              // 0.5 high, 0 low
  volumetricFog: null | { scale: number; steps: number; localSteps: number; spotOnly: boolean };
  sunShadows: boolean;            // true high
  blobShadows: boolean;           // true low
  lowDetailFromDistance: number;  // Infinity high, 30 low
  rainStreaks: number;            // 2200 high, 1200 low
}
export const TIERS: Readonly<Record<Quality, TierSettings>>;
```

Tiers differ only in effects and ambient detail. Meaning elements (floors, reopened floors, beacons, signs) are never controlled by a tier setting (Requirement 4.4).

### Camera frame (`cameraFrame.ts`)

Wraps `CameraFrame` (Requirement 8.2). `applyTier(tier)` sets TAA, upscaling, render scale, sharpness, fog quality, and bloom; `applyEnvironment(env)` sets fog density and colors, bloom intensity, grading, and vignette, then calls `frame.update()` only when a value changed. SSAO stays `SSAOTYPE_NONE` on both tiers (baked AO replaces it). Fog uses `localOmniLights = false`, `localSpotLights = true`.

Scene fog: on both tiers `scene.fog.type = FOG_LINEAR`, so lit shaders are identical across tiers (D6). On High, `fog.start` and `fog.end` are set beyond the far clip, so the linear fog has no visible effect and the volumetric fog does the work.

### Lamps (`lamps.ts`) and the light pool (`lightPool.ts`, pure)

Every Lamp is registered once with its position, kind, color, base intensity, and decal size:

```ts
export type LampKind = 'street' | 'wall' | 'lantern' | 'string' | 'shop' | 'beacon';
export interface LampSpec {
  position: Vec3Like;
  kind: LampKind;
  color: Rgb;
  intensity: number;
  range: number;
  /** Spot lights (street lamps, beacon beams) scatter in the volumetric fog. */
  spot?: { innerAngle: number; outerAngle: number; pitch: number };
  glowSize: number;
  /** Extra ground glow centers (decal instances only); default one under `position`. */
  glowPoints?: readonly { x: number; z: number }[];
  /** Strength multiplier of each glow decal, for overlapping decals. Default 1. */
  glowScale?: number;
  /** Side of the rain streak decal under `position`. Default `glowSize`. */
  streakSize?: number;
}
export class Lamps {
  add(spec: LampSpec): number;   // returns the lamp id
  remove(id: number): void;
  update(dt: number, env: EnvParams, focus: Vec3Like): void;
}
```

- **Pool:** `Lamps` owns `budget` Real_Light entities created once at startup (half omni, half spot, matching the kinds that need each), never added or removed afterwards. `LightPool.choose` runs every 0.25 s with the camera target as focus; `LightPool.step` runs every frame. A pooled light is moved to its Lamp, given the Lamp's color and range, and set to `intensity × lampStrength × weight`.
- **Selection rule:** score = distance to the focus − bonus (beacons +2, shop lights +1); Lamps already wanted get a hold margin of 2 world units; ties break by the smaller id. Only Lamps that are on take part. The beacon bonus was +6 until checkpoint 4 (decision #42), when it pulled most Real_Lights to beacons in the city center, away from the lamps near the camera target. A beacon's beam is kit geometry and its roof has a glow decal, so neither depends on a Real_Light (Requirement 4.1).
- **Fades:** weights move by `dt / 0.35 s`. An outgoing Lamp fades to zero before an incoming one may start, so at most `budget` Lamps hold a Real_Light at any time (Requirement 5.1), and every change takes at least 0.35 s (Requirement 5.3).
- **Decals:** each Lamp has a ground glow decal (and, in rain, a vertical streak decal) drawn by one instanced mesh per decal type with an additive unlit material and the code-drawn radial glow texture. Per-instance data: position, size, color, and strength. Strength = `lampStrength × (1 − 0.6 × weight)`, so the decal dims while the real light fades in and the hand-over is a crossfade. A Lamp that is on is therefore always lit by its emissive bulb and its decal (Requirement 5.2). Decals fade with distance by the fog density, so additive glow does not shine through fog.
- **Decal layout (`LampSpec.glowPoints`, `glowScale`, `streakSize`; pure `decalAnchors` in `lampState.ts`):** a Lamp may list several ground glow points. They are decal instances only: they share the Lamp's strength and weight, so they crossfade together and never take a Real_Light. A lantern string is one Lamp (one Real_Light candidate at its lowest point) with a glow decal under each lantern, dimmed by `glowScale` because the decals overlap. A street lamp's glow lies under its pole, on the sidewalk, and its rain streak stays under the head, on the road. A beacon's roof light has a glow decal on its own roof and no streak, so the white-gold glow stays on the beacon. Glow brightness is 1.0 on dry ground and 1.25 on wet ground (`GLOW_DRY`, `GLOW_WET`). Sizes follow the pools of light the spike's Real_Lights cast (decision #42).
- **Shaders:** clustered lighting evaluates lights from textures, so moving, dimming, or disabling pooled lights compiles nothing; decal meshes exist from startup (Requirement 5.4).

### Baked ambient occlusion (`bakedAo.ts`, pure; `boxMesh.ts`)

For every face corner of every box, three sample points just outside the corner (offset 0.1 world units along the normal and the two in-plane directions) are tested against the occupancy of all boxes passed to the same mesh build: the building's own boxes for buildings, the builder's props for props. Points below the ground count as occupied. The corner's level comes from the voxel rule (both sides → 0, else 3 minus the occupied count) and maps to brightness `[0.5, 0.68, 0.84, 1]`. A quad is split along its brighter diagonal. Colors are written with `setColors32`, and every lit material sets `aoVertexColor = true` (ambient only; `occludeDirect` stays false so lamp light is not dimmed). Requirement 3.6.

### Batching (`batching.ts`)

One batch group per district, tier, and detail level, with `dynamic = false` and `maxAabbSize` equal to the district size (16 world units plus streets), so each district renders as roughly one draw call per shared material. Title signs stay separate mesh instances (one material each). Decals, rain, the pool's lights, and blob shadows are not batched. When the city renderer reports a change in a district, `batching.ts` marks that group dirty (`app.batcher.markGroupDirty`), and the rebuild runs on the next frame. Requirement 6.3.

The tier switch swaps which detail group is enabled; both groups exist from startup, so a switch compiles nothing and creates no meshes.

### Sun and shadow schedule (`sun.ts`, `shadowSchedule.ts`, pure)

```ts
export interface ShadowInput {
  frame: number;           // frame counter
  sunMoved: boolean;       // direction changed by more than 0.05° since the last render
  sceneChanged: boolean;   // a building or district was added or changed
  blending: boolean;       // an Environment_Blend is running
  lastRenderFrame: number;
}
export function shouldRenderShadows(input: ShadowInput): boolean;
```

Rules: render when the scene changed; when the sun moved and no blend runs; during a blend, render at most once every 6 frames and once more on the frame the blend ends. Shadows use fixed `shadowBounds` around all buildings (refit only when the scene changes), PCF3, 2048, so their texel density never depends on zoom. Shadows are off when the sun intensity is below 0.4 and on the Low tier, which uses blob shadow decals (Requirement 3.3).

### Shader warm-up (`warmup.ts`)

Before `ready` resolves, behind the loading overlay, the stage renders a few frames that make every variant visible at least once: rain and wet ground on, every decal type with non-zero strength, the beacon, the reopened band, a sign, both detail groups, and the shadow pass. Then it restores the real Environment and Quality_Tier. With one fog type on both tiers (D6), a later tier switch reuses the same shaders. The warm-up checks `device.shaders.length` before and after a full pass through the Environments; the Benchmark_Tool records the count, and any growth after `ready` is a failure (Requirements 1.5 and 5.4). When PlayCanvas 2.25 is stable, `AppBase#precompile` can replace the manual warm-up.

### Rendering on demand (`pacing.ts`, pure)

Optional (Requirement 6.4, decision #36). `app.autoRender = false`; each update calls

```ts
export interface PacingInput {
  cameraMoved: boolean; envBlending: boolean; sceneChanged: boolean;
  lampFading: boolean; raining: boolean; sinceLastRender: number; settleFrames: number;
}
export function shouldRender(input: PacingInput, idleInterval: number): boolean;
```

It renders on any change, keeps rendering for 8 settle frames after a change so TAA converges, and otherwise renders at an idle interval of 1/30 s (neon pulse and window drift keep moving). Rain counts as a change. The switch is a `TierSettings`-independent stage option, off by default until the owner decides.

### Device and fallback

`createGraphicsDevice` with WebGPU first and WebGL 2 second (Requirement 7.1). Both device types run the same tiers, materials, and meaning elements (Requirement 7.2). All shader chunk overrides, if any are added later, are supplied in both GLSL and WGSL. If device creation fails, the app shows the existing message "Nocity needs a browser with WebGPU or WebGL 2."

### Development switches (`devSwitches.ts`, pure)

```ts
export interface DevSwitches {
  off: ReadonlySet<'fog' | 'fogLights' | 'taa' | 'shadows' | 'bloom' | 'lights' | 'decals' | 'ao' | 'batching'>;
  device?: 'webgpu' | 'webgl2';
  gpuTimings: boolean;
}
export function parseDevSwitches(search: string, dev: boolean): DevSwitches;
```

`parseDevSwitches` returns empty switches when `dev` is false. `stage.ts` passes `import.meta.env.DEV`, so production builds ignore the URL parameters, and the product UI never sets them (Requirement 2.6). URL form: `?off=fog,ssao`, `?device=webgl2`, `?gpu`.

### Materials and textures (`cityMaterials.ts`, `pixelTextures.ts`)

Unchanged in principle: one `CityMaterials` per stage, textures and materials cached and shared by key; only title signs create a material and two textures per building (Requirement 6.2). Changes:

- Every lit material sets `aoVertexColor = true`.
- The neon pulse no longer calls `material.update()` per sign per frame: the pulse phase becomes a per-mesh-instance parameter and the time a shared uniform, so the CPU cost does not grow with the number of signs.
- Textures stay canvas-drawn with nearest magnification and trilinear minification (Requirements 3.2 and 8.1).

### Benchmark_Tool (`scripts/bench/`, `src/render/bench/`)

**Scene.** `?bench&city=15|50|150` builds a Benchmark_City: `benchCity.ts` deterministically generates fixture Markdown notes (thread ids, titles, districts, follow-ups with reopens and explanations) from a fixed seed, which run through the real core pipeline (parse, reduce, lots, descriptors, kit). The page builds them with the same `boxMesh`, batching, lamps, and props as the city. Until the city renderer (Task 5) exists, it places buildings with `layout.ts` and adds the spike's lane, park, and street props per district. Benchmark_Views are fixed camera states: overview, lane, street, three facade views (the tallest, a beacon building, a building with reopened floors), a low-angle view (pitch 10°), and a far zoom (distance 220). The Benchmark_Path is a 12 s scripted motion: orbit 90°, pan 10 units, fly to a facade view, zoom out.

**Runner.** Frame_Time runs (and Shot_Set captures) use the PlayCanvas release build through `scripts/bench/vite.release.config.ts`, a dev server the runner starts itself unless `--url` names an existing one, because `npm run dev` loads the debug build and the research measured the release build (decision #41). `npm run bench` runs `scripts/bench/run.mjs` with Playwright (dev dependency, decision #36) in headless Chromium with `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist`. Each Benchmark_Run: navigate, wait for `window.nocityBench.ready`, warm up 6 s, sample 6 s, repeated 3 times (configurable, minimum 3), median of runs reported (Requirement 2.2). Two modes:

- `--mode=paced` (default, used for all pass/fail): vsync on (decision #38). Reports median and p95 of presented `requestAnimationFrame` intervals and Hitches.
- `--mode=uncapped` (optional diagnostic for headroom, never used for pass/fail): `--disable-gpu-vsync --disable-frame-rate-limit`. Reports median, p95, and mean intervals.

The profiler pass loads the page through `vite --config scripts/bench/vite.profile.config.ts`, which aliases `playcanvas` to `playcanvas.prf.mjs`, so `device.gpuProfiler.passTimings` and `app.stats` are available. It reports GPU time per pass where `timestamp-query` is supported, CPU render time, and draw calls. For each sampled frame it sums the pass times into one GPU_Frame_Time and reports the median over the sample window; this median is the Low tier's pass condition (Requirement 1.4, decision #39).

**Report fields** (Requirement 2.3, 2.4): per run, median and p95 Frame_Time, mean (uncapped diagnostic only), Hitch count, draw calls, mesh instances, active Real_Lights, device type, GPU ms per pass and the median GPU_Frame_Time summed over all passes (each `unsupported` without timestamp queries), shader count before and after the run, and time from navigation to the first rendered city frame (`performance.now()` at the first frame after `ready`, relative to `navigationStart`). Output: `bench-results/<date>-<git-sha>.json` plus a Markdown table printed to the terminal. `bench-results/` is in `.gitignore`; selected reports are copied into `docs/research/`.

**Matrix.** The default matrix covers Requirement 1: Benchmark_Cities 15 and 50, every Benchmark_View and the Benchmark_Path, every Environment, both Quality_Tiers, on WebGPU; plus the 150-building city on both tiers (Requirement 1.6) and the 50-building city on WebGL 2 (`--device=webgl2`, Requirement 7.3). Blends, Lamp changes, and tier switches run as scripted events inside a sample window (Requirements 1.3, 1.5). `--quick` runs a 15-building subset for everyday checks.

**Shots.** `npm run shots -- --tier=high|low` captures the Shot_Set (every Benchmark_View × every Environment at the Reference_Viewport) into `bench-results/shots/<tier>/` as PNG, plus a side-by-side sheet against the Spike_Baseline (Requirement 2.5). The Spike_Baseline is captured once from the spike commit (`git worktree` of `2162afe`, `?time=…&weather=…&view=…&ui=0`) before the spike's stage is replaced, and its compressed sheets are stored in `docs/research/shots/baseline/`.

## Data Models

```ts
/** Every value the renderer reads from the environment (existing, environment.ts). */
interface EnvParams { /* sun, sky, ambient, litWindows, windowGlow, neon, lamps, fog, bloom, grading, rain, wetness */ }

/** One Lamp, as the pool sees it (lightPool.ts). */
interface PoolLamp { id: number; x: number; y: number; z: number; bonus: number; on: boolean; }

interface PoolOptions { budget: number; fadeSeconds: number; hold: number; }
const POOL_HIGH: PoolOptions = { budget: 16, fadeSeconds: 0.35, hold: 2 };
const POOL_LOW: PoolOptions = { budget: 6, fadeSeconds: 0.35, hold: 2 };

/** AO level of one face corner: 0 fully occluded … 3 open (bakedAo.ts). */
type AoLevel = 0 | 1 | 2 | 3;
const AO_LEVELS = [0.5, 0.68, 0.84, 1] as const;

/** Per-instance decal data (lamps.ts), 8 floats per instance. */
interface DecalInstance { x: number; y: number; z: number; size: number; r: number; g: number; b: number; strength: number; }

/** One Benchmark_Run result (scripts/bench). */
interface BenchRun {
  city: 15 | 50 | 150;
  view: string;              // Benchmark_View name or 'path'
  time: TimeOfDay;
  weather: Weather;
  tier: Quality;
  device: 'webgpu' | 'webgl2';
  mode: 'paced' | 'uncapped';
  event?: 'blend' | 'lamps' | 'tier';
  medianMs: number;
  p95Ms: number;
  meanMs?: number;           // uncapped diagnostic only
  hitches: number;
  drawCalls: number;
  meshInstances: number;
  realLights: number;
  gpuPassMs: Record<string, number> | 'unsupported';
  gpuFrameMs: number | 'unsupported';  // median GPU_Frame_Time, summed over all passes
  shadersBefore: number;
  shadersAfter: number;
  firstFrameMs: number;
}
```

Benchmark fixture notes are generated, not stored: `benchCity(count, seed)` returns `{ path: string; text: string }[]` of Markdown strings in the format the `city-model` parser reads, so the core stays the single source of truth.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Most of this feature is hardware performance and `CameraFrame` configuration, which are checked by the Benchmark_Tool and the Shot_Set, not by property tests (see Testing Strategy). The properties below cover the pure logic the pipeline adds: the light pool, the baked AO, the shadow schedule, the dev-switch guard, and the benchmark aggregation. Each is implemented by a single property-based test with fast-check, at least 100 runs, tagged `Feature: render-pipeline, Property N: <text>`.

### Property 1: The Real_Light budget is never exceeded

*For all* sequences of lamp sets, focus points, and time steps fed to `LightPool`, the number of lamps whose weight is above zero after any `step` is at most `budget`.

**Validates: Requirements 5.1**

### Property 2: Every light change takes at least the fade time

*For all* lamps and time steps, a lamp's weight changes by at most `dt / fadeSeconds` per `step`, so a light never jumps from off to full (or full to off) in less than `fadeSeconds`.

**Validates: Requirements 5.3**

### Property 3: Lamp selection is deterministic and focus-ranked

*For all* lamp sets and focus points, `chooseLamps` returns at most `budget` lamps, all of which are on, and the result does not depend on the order of the input lamps (ties break by id); and no excluded on-lamp scores better than an included one by more than the hold margin.

**Validates: Requirements 5.1, 3.4**

### Property 4: Isolated geometry is unoccluded, contact darkens

*For all* single boxes above the ground, every face corner that does not touch the ground gets AO level 3 (full brightness), and *for all* box sets, any corner whose two side neighbors are occupied gets level 0 (darkest).

**Validates: Requirements 3.6**

### Property 5: Adding geometry never brightens a corner

*For all* box sets and any added box, the AO level of every existing face corner stays the same or decreases (more occlusion never means more light). AO brightness always lies in [0.5, 1].

**Validates: Requirements 3.6**

### Property 6: Shadows are throttled during a blend

*For all* sequences of `ShadowInput`, when a scene change occurs the shadow map renders that frame; while a blend runs and nothing changed in the scene, two shadow renders are never fewer than 6 frames apart.

**Validates: Requirements 1.3, 1.5**

### Property 7: Development switches are off in production

*For all* query strings, `parseDevSwitches(search, false)` returns the empty switch set; and `parseDevSwitches(search, true)` accepts only the known switch names and ignores the rest.

**Validates: Requirements 2.6**

### Property 8: The benchmark aggregate is the median of at least three runs

*For all* arrays of at least three run values, the aggregate equals the statistical median of the array; *for all* arrays of fewer than three, the aggregator reports an error instead of a number.

**Validates: Requirements 2.2**

### Property 9: The benchmark report carries every field

*For all* generated `BenchRun` values, the formatted report row contains every field named in Requirement 2.3, with the GPU-per-pass field present as a map or the literal `unsupported`, the median GPU_Frame_Time present as a number or the literal `unsupported`, and the first-frame time present.

**Validates: Requirements 2.3, 2.4**

### Property 10: The neon pulse period is at least two seconds

*For all* times and phases, the neon pulse function is periodic with a period of at least 2 seconds (its angular frequency is at most π rad/s), and its value stays within its configured bounds.

**Validates: Requirements 3.8**

### Property 11: Window groups light up at distinct, ramped thresholds

*For all* lit-window fractions ramping from 0 to 1, the five window groups reach their "on" state at distinct fractions rather than all at once, so windows turn on one at a time.

**Validates: Requirements 3.8**

## Error Handling

- **No WebGPU and no WebGL 2.** `createGraphicsDevice` rejects; `main.ts` catches and shows the existing message, and no stage is built (Requirement 7.1).
- **Lost graphics device.** PlayCanvas raises `devicelost`/`devicerestored`. On restore, the stage refits the sun shadow bounds, marks every batch group dirty, and re-runs the warm-up before rendering again, so no compile lands in a visible frame.
- **Timestamp queries unsupported.** The Benchmark_Tool checks `device.supportsTimestampQueries` (and that it runs the profiler build); when absent, `gpuPassMs` and `gpuFrameMs` are reported as `unsupported` and frame-time results still stand (Requirement 2.3). Requirement 1.4 cannot be verified without timestamp queries: its Low cells are reported as `not verified`, never as passing, and the run exits with a failure status. The Reference_Laptop's WebGPU device must expose `timestamp-query` for a 1.4 verdict. WebGL 2 runs are outside 1.4, which is WebGPU only.
- **Benchmark run too short or zero frames.** A run that collects fewer than a minimum number of sampled intervals, or whose page never reaches `ready`, is discarded and retried up to twice; if it still fails the cell is reported as `failed` with the console errors, never as a passing number.
- **Fewer than three runs.** The aggregator throws rather than returning a median of one or two runs (Property 8), so a misconfigured matrix cannot report an unbacked number.
- **Lamp removed while pooled.** `Lamps.remove` clears the lamp from the pool's wanted set and lets its weight fade to zero; the freed Real_Light returns to the pool. A pooled Real_Light entity is never destroyed, so the light count — and the shader set — stays fixed (Requirement 5.4).
- **Batch over the vertex limit.** A district whose merged mesh would exceed 65,535 vertices per material splits into more than one batch (the engine does this); the renderer logs it in development so the district size stays within one batch where possible.
- **Unknown or malformed dev switch.** Ignored; `parseDevSwitches` keeps only known names (Property 7).

## Testing Strategy

The feature is validated on three levels, because most of it is performance and look, not pure logic.

**1. Property tests (pure logic), with fast-check, ≥ 100 runs each, in `src/render/*.test.ts`.** One test per property above, tagged `Feature: render-pipeline, Property N: <text>`. They cover `lightPool.ts` (Properties 1–3), `bakedAo.ts` (4–5), `shadowSchedule.ts` (6), `devSwitches.ts` (7), the benchmark aggregate and report builder (8–9), and the extracted pure helpers of `cityMaterials.ts` for the neon pulse and window groups (10–11). These pure modules import neither PlayCanvas nor the DOM, so they run in the Node test environment like the rest of `src/core` and `src/render` tests. `npx vitest run` stays green.

**2. Example and configuration unit tests.** Small example tests assert the fixed data the properties cannot: `TIERS.high.sunShadows` and `TIERS.low.blobShadows` are true (3.3); `TIERS.high.volumetricFog` is non-null and spot-only (3.5); both tiers use the same scene fog type so lit shaders match (D6); the time presets make the sun the key light at morning and midday and the Lamps the key light at dusk and night (3.3, 3.4); the rain weather preset raises rain and wetness over any time preset and streak-decal strength is zero when wetness is zero (3.7); `canvasTexture` sets nearest magnification with mipmaps (3.2); `shotList(tier)` enumerates 8 views × 8 environments with unique names (2.5); and the pixel ratio cap is ≤ 2 on both tiers (6.5). The benchmark report schema includes the 150-building cells for both tiers (1.6).

**3. Integration and visual checks, through the Benchmark_Tool and Shot_Set.** The frame-time, hitch, draw-call, first-frame, and shader-count requirements are hardware behavior on the Reference_Laptop and are verified by the Benchmark_Tool, not by unit tests (Requirements 1.1, 1.2, 1.4, 1.6, 2.1, 6.1). Pass/fail conditions:

- Paced mode (vsync on): every High cell at cities 15 and 50 presents at 60 Hz (median ≤ 16.7 ms, p95 ≤ 20 ms), including during blends, Lamp hand-overs, and tier switches (1.1–1.3, 1.5).
- Profiler pass on WebGPU: Low median GPU_Frame_Time ≤ 10 ms at cities 15 and 50, in every Benchmark_View, on the Benchmark_Path, and in every Environment (1.4). A cell without timestamp queries counts as `not verified`, not as a pass. Uncapped mode is not a pass condition.
- `shadersAfter == shadersBefore` for every scripted event after `ready`, and `hitches == 0` (1.5, 5.4).
- `firstFrameMs ≤ 5000` for the 50-building city with a warm cache (6.1).
- The 150-building city and the WebGL 2 50-building city are recorded (1.6, 7.3).

The owner reviews the Shot_Set against the Spike_Baseline in Task 4c for the look requirements that cannot be automated (3.1, and the visual parts of 3.2, 3.4, 3.7, 4.1–4.3): every beacon shows with its white-gold beam and nothing else uses that beam or color (4.1); reopened floors show in violet and nothing else uses that violet (4.2); the title sign is legible in a facade view in every Environment (4.3). The Shot_Set is captured on both tiers to confirm the same buildings, floors, beacons, reopened floors, and signs appear on each (4.4), and that time of day, weather, and lighting do not depend on the notes (4.5) — the Benchmark_City is deterministic, so the same fixtures always produce the same scene.

Property-based testing is the right tool for the pure pipeline logic (clear inputs and outputs, large input spaces, invariants). It is deliberately not used for the rendering itself: frame time, GPU pass cost, and visual fidelity do not have a "for all inputs" form, vary with the physical device, and are better served by repeated measurement and side-by-side review.

## Requirements Traceability

Every acceptance criterion maps to a concrete design element. "Property N" refers to the Correctness Properties above; "Bench" to the Benchmark_Tool; "Shots" to the Shot_Set review (Task 4c).

| AC | How the design satisfies it | Verified by |
| --- | --- | --- |
| 1.1 | Light pool (D1), baked AO (D2), fog tuning (D3), batching (D4) bring High to 12–14.7 ms GPU; frame budget table | Bench paced, cities 15 & 50 |
| 1.2 | Same, with the shadow schedule (D5) removing the blend spikes; p95 budget 20 ms | Bench paced p95 |
| 1.3 | Shadow schedule throttles updates during a blend; blends run inside a sample window | Property 6, Bench event 'blend' |
| 1.4 | Low tier settings (no fog raymarch, no SSAO, pool of 6, blob shadows); Low GPU budget ≤ 7.7 ms | Bench profiler pass: median GPU_Frame_Time, Low, WebGPU |
| 1.5 | Shader warm-up (D6), fixed light count (D1), one fog type both tiers; no compile in a visible frame | Property 6, Bench events: hitches 0, shaders unchanged |
| 1.6 | Benchmark matrix includes the 150-building city on both tiers | Report schema test, Bench |
| 2.1 | `npm run bench` runs `scripts/bench/run.mjs` headless with WebGPU flags | Smoke run |
| 2.2 | Runner repeats ≥ 3 times, reports median of runs | Property 8 |
| 2.3 | `BenchRun` fields and report builder cover all listed metrics, including `gpuFrameMs` (median GPU_Frame_Time) | Property 9 |
| 2.4 | `firstFrameMs` measured from navigation to first city frame | Property 9, smoke run |
| 2.5 | `npm run shots` captures 8 views × 8 environments per tier + baseline sheet | `shotList` example test, smoke run |
| 2.6 | `parseDevSwitches` returns empty in production; URL-only switches | Property 7 |
| 3.1 | Candidate pipeline keeps the spike look; glow decals restore lost lamp glow | Shots |
| 3.2 | Nearest magnification + mipmaps; TAA + sharpness; render scale reserve | `canvasTexture` example test, Shots |
| 3.3 | Tier table: sun shadows on High, blob shadows on Low; morning/midday presets sun-led | Example tests, Shots |
| 3.4 | Dusk/night presets Lamp-led; pool + decals put lamp light on walls and ground | Example tests, Property 3, Shots |
| 3.5 | High volumetric fog, spot lights scatter (beacon beams, lamp cones) | Example test, Shots |
| 3.6 | Baked vertex AO on both tiers (`bakedAo.ts`, `aoVertexColor`) | Properties 4, 5 |
| 3.7 | Rain preset raises rain and wetness; wet-ground gloss + streak decals | Example test, Shots |
| 3.8 | Extracted neon-pulse and window-group helpers | Properties 10, 11 |
| 4.1 | Beacon beam is kit geometry with a reserved additive material and white-gold color; drawn on both tiers | Shots |
| 4.2 | Reopened band uses the reserved violet material on both tiers | Shots |
| 4.3 | Title signs render per building in both tiers; facade views in the Shot_Set | Shots |
| 4.4 | Meaning elements never depend on `TierSettings`; both detail groups carry the same overlay boxes | Shots both tiers, example test |
| 4.5 | Environment is ambient only; the Benchmark_City is deterministic from fixtures, independent of activity | Example test, Bench determinism |
| 5.1 | Fixed Real_Light pool, fades enforce the cap | Properties 1, 3 |
| 5.2 | Every on-Lamp lit by its emissive bulb and an instanced ground glow decal | Example test (decal strength), Shots |
| 5.3 | Fade of ≥ 0.35 s on every hand-over | Property 2 |
| 5.4 | Clustered lighting + fixed light count + warm-up: no shader compile on Lamp or city change | Property 6/warm-up, Bench shaders unchanged |
| 6.1 | Shared materials, batching, warm-up keep first-frame time low (measured 2.9 s at 60) | Bench firstFrameMs |
| 6.2 | `CityMaterials` shares textures/materials; only signs are per building | Example test, code review |
| 6.3 | `batching.ts` merges per district and material; static props merged | Bench draw calls, code review |
| 6.4 | `pacing.ts` render-on-demand lowers the idle rate, full rate within one frame on change | Property-style test of `shouldRender`, optional |
| 6.5 | Pixel ratio cap ≤ 2 in both tiers | Example test |
| 7.1 | `createGraphicsDevice([WEBGPU, WEBGL2])`, fallback message on failure | Smoke run, `?device=webgl2` |
| 7.2 | Same tiers, materials, meaning on both device types | Bench WebGL 2, Shots |
| 7.3 | Benchmark records WebGL 2 for the 50-building city | Bench `--device=webgl2` |
| 8.1 | All textures canvas-drawn; no image files loaded | Code review, existing rule |
| 8.2 | Post-processing through `CameraFrame` only | Code review |
| 8.3 | No network requests at runtime | Code review, existing rule |
| 8.4 | `src/render` imports `src/core`; `src/core` never imports `src/render` | Code review, module layout |

## Open Questions

Resolved: the former Open question 1 (Frame_Time measured with vsync off in the glossary versus vsync on in this design) is settled by decision #38, which measures Frame_Time with vsync on. Its follow-up for the Low tier is settled by decision #39, which checks criterion 1.4 by median GPU_Frame_Time on WebGPU.

1. **Beacon shape and layout are still provisional (decisions #28, #33).** This pipeline renders whatever the kit and city renderer produce; it does not settle the beacon shape or the layout, which stay for Task 4c. No requirement depends on the final shape beyond "a vertical beam in white-gold, used for nothing else" (4.1), which the design keeps.
2. **Render-on-demand default (Requirement 6.4).** The design builds it but leaves it off by default until the owner confirms the idle rate and the TAA settle count feel right, since a wrong idle rate can make the neon pulse or rain stutter.
