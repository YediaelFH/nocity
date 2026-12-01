# Graphics research findings

Output of `docs/research/graphics-plan.md` Phases 1–3 for the `render-pipeline` spec (Task 4b). The research was time-boxed to about half a day (decision #37): desk research covers every track, and four techniques were prototyped and measured. The recommended pipeline is in `.kiro/specs/render-pipeline/design.md`.

Content from the sources below was rephrased for compliance with licensing restrictions.

## Method and setup

- **Machine:** the Reference_Laptop (Intel Core i5-6200U, Intel HD Graphics 520), Chromium from Playwright, WebGPU through Vulkan, 1366 × 768 at pixel ratio 1. PlayCanvas 2.24.3.
- **Lab page:** the spike block with toggles (`src/render/lab.ts`, `labFlags.ts`): `?lab=ao`, `pool` (with `pool=N`), `spotfog`, `batch`, `?blocks=N` (1, 4 = 60 buildings, 10 = 150 buildings), `?device=webgl2`, and `?gpu` for per-pass GPU timings. Prototype code is throwaway unless the design adopts it.
- **Per-pass GPU time:** the PlayCanvas profiler build (`playcanvas.prf.mjs`) aliased by a temporary Vite config outside the repository. `device.gpuProfiler.passTimings` works on this GPU: WebGPU timestamp queries are available in headless Chromium.
- **CPU time:** `app.stats.frame` in the profiler build (`renderTime`, `forwardTime`, `cullTime`).
- **Frame time:** `requestAnimationFrame` intervals, 6 s after a 6 s warm-up, 2–3 runs, median of runs. Temporary scripts lived in `/tmp`; no dependency was added.

### A measurement finding that affects Requirement 1

With vsync off (`--disable-gpu-vsync --disable-frame-rate-limit`), Chromium does not pace `requestAnimationFrame` to the GPU. Intervals become bimodal: in a scene whose GPU work is 12 ms, the median interval was 6 ms and the 95th percentile 31–58 ms, with many "hitches" over 50 ms that are queueing artifacts, not real stalls. Waiting on `GPUQueue.onSubmittedWorkDone()` did not help, because Chromium resolves those promises in batches. The same runs with vsync on (60 Hz) gave clean, repeatable numbers: a scene either presents every frame (median 16.7, p95 16.8) or drops frames (p95 33.3).

So the numbers below use two modes:
- **vsync on** for pass/fail at 60 fps (High tier), where median and p95 of presented intervals are meaningful;
- **vsync off, mean interval** and **GPU pass sums** for headroom, and for the Low tier, whose 10 ms target is below one vsync interval. With a light GPU load (Low), vsync-off medians were stable.

This conflicts with the glossary's Frame_Time definition ("with vsync off"); see Open question 1 in the design.

## Baseline (visual spike, High, dusk overview, 15 buildings)

| Pass (GPU, ms) | Spike |
| --- | --- |
| Depth prepass | 0.60 |
| SSAO + depth-aware blur | 0.87 + 0.76 |
| Forward (33 real lights) | 4.89 |
| Volumetric fog + combine (scale 0.5, 12 steps, omni and spot) | 3.50 + 0.57 |
| TAA with upscaling (0.75) | 3.82 |
| Bloom (half scene, down, up) | 0.84 |
| Compose (tone mapping, grading, vignette, sharpening) | 2.08 |
| **Sum** | **17.93** |

Other spike numbers: 663 draw calls (forward plus prepass), 312 mesh instances, 33 lights. With vsync on: median 16.7 ms, **p95 33.3 ms** (drops frames), mean 18.7 ms. Low tier: median 8.0 ms (vsync off). At 60 buildings (`blocks=4`) the spike's High GPU sum is 24.4 ms (Forward alone 11.9 ms with 132 lights) and the frame is 29 ms.

## Track findings

Each entry: visual gain, cost on the Reference_Laptop (measured where marked **M**, estimated otherwise), PlayCanvas support, fit with the constraints, sources.

### R1. Resource budget and frame pacing

- **The High tier is GPU-bound on fixed full-resolution passes, and CPU-bound on draw calls as the city grows.** TAA (3.8 ms) and Compose (2.1 ms) cost about 6 ms regardless of content (**M**). The CPU side was a surprise: `renderTime` was 10.3 ms for 15 buildings and 17.6 ms for 60 buildings, about 20 µs per draw call on this CPU with WebGPU (**M**). Intel's guide for integrated GPUs lists bloom, tone mapping, atmospheric effects, and dynamic AO as the full-screen effects to watch, and warns that multi-pass rendering costs a memory round trip per render target because the GPU shares system memory ([Intel Integrated Graphics Developer's Guide](https://www.intel.com/content/dam/develop/external/us/en/documents/intel-integrated-graphics-performance-developer-s-guide-v2-7-1-166010.pdf), [Developer's Guide for Intel Processor Graphics](https://www.intel.com/content/dam/develop/external/us/en/documents/4th-gen-core-graphics-dev-guide.pdf)).
- **Render on demand:** `app.autoRender = false` with `app.renderNextFrame = true` on change is built in ([PlayCanvas, General Guidelines](https://developer.playcanvas.com/user-manual/optimization/guidelines/), [Render on Demand](https://developer.playcanvas.com/user-manual/gaussian-splatting/building/render-on-demand/)). The city is never fully static (neon pulse, rain, window drift), so the gain is a lower idle rate rather than zero work. TAA needs a few extra frames to settle after a stop. Optional (decision #36); not prototyped.
- **Dynamic resolution:** `rendering.renderTargetScale` 0.75 → 0.6 saved 1.8 ms (**M**), but softens pixel textures. Kept as a reserve knob, not a default.
- **Thermal drift:** back-to-back runs on this laptop differ by up to about 5% (spike README); the benchmark repeats runs and reports medians.

### R2. Lighting

- **Fixed pool of real lights (prototyped, adopted).** Forward cost drops from 4.89 ms (33 lights) to 3.33 ms (16) and 2.72 ms (8) (**M**). At 60 buildings the spike would have 132 lights and an 11.9 ms Forward pass; with a pool of 16 it is 4.4 ms (**M**). A shipped web technique does the same: a fixed pool handed to the nearest lamps a few times per second, fade-out then fade-in on hand-over, a hold margin against flicker between equal lamps, and every other lamp drawn as glow, beam, and ground pool decals that crossfade with the real light ([Feature Library, Many lamps, few lights](https://featurelibrary.com/parts/lamp-lights/)). Just Cause 3 drew distant artist-placed lights as point sprites without loading the lights ([Persson, Practical Clustered Shading, SIGGRAPH 2015](http://newq.net/dl/pub/s2015_practical.pdf)). PlayCanvas's clustered lighting stores lights in textures, so adding, removing, or disabling a light does not recompile shaders ([PlayCanvas, Clustered Lighting](https://developer.playcanvas.com/user-manual/graphics/lighting/clustered-lighting/)); confirmed: lamps turning off at midday compiled no shaders (**M**, `device.shaders.length` 34 → 34).
- **Visible cost of the pool:** without fake light pools, lamps outside the pool lose their glow on the ground. In the dusk overview the street-lamp pools at the far block edges went dark (`docs/research/shots/dusk-spike-vs-candidate.jpg`). The design adds ground-glow decals that crossfade with the real light.
- **Baked lamp light into vertex colors:** buildings never move, so static lamp light could be baked. Rejected for now: lamps fade with the time of day and lamp positions change with every new building, so the bake would need per-phase data. Ground glow decals give most of the look for less.
- **Code-generated sky and ambient:** `DynamicSkyEffect` (2.24) renders an analytic sky, generates scene lighting from it, and syncs the sun light ([PlayCanvas, Dynamic Sky](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/dynamic-sky/)). It does not work together with the volumetric fog, and the high-angle camera barely shows sky. Rejected; the flat clear color plus ambient presets stay.
- **Emissive windows and signs feeding bloom:** already in the spike and kept; bloom costs 0.84 ms (**M**).

### R3. Shadows and ambient occlusion

- **Baked voxel-style AO (prototyped, adopted).** Each face corner is darkened by the boxes that touch it from outside, with the side-side-corner rule and a quad diagonal flip against interpolation artifacts ([0fps, Ambient occlusion for Minecraft-like worlds](https://0fps.net/2013/07/03/ambient-occlusion-for-minecraft-like-worlds/); similar rules in [Spacefarer](https://playspacefarer.com/ambient-occlusion/)). The kit's boxes are not on a grid, so the prototype tests occupancy at points 0.1 units outside each corner, using a spatial hash over the building's own boxes, and treats points below the ground as occupied (`src/render/bakedAo.ts`). It costs nothing per frame; SSAO and its blur cost 1.63 ms and also removed the depth prepass (0.6 ms), because nothing else needed it (**M**). The darkening is subtler than SSAO where a small box meets a large wall, since the wall's own corners are far away; it shows best at wall bottoms, under window boxes, and around roof props. It also gives the Low tier AO for free (Requirement 3.6).
- **Sun shadows:** PCF3 with fixed `shadowBounds` around the casters, rendered only on change, as in the spike ([PlayCanvas, Shadows](https://developer.playcanvas.com/user-manual/graphics/lighting/shadows/)). **Finding:** during a 10 s environment blend the sun moves every frame, so the shadow map re-renders every frame. At 60 buildings this pushed p95 to 33.3 ms (**M**). Throttling shadow updates to one frame in six during a blend brought p95 back to 16.8 ms (**M**).
- **Lamp shadows:** not needed. Omni shadows render the scene six times per light (PlayCanvas, Shadows); lamp light near walls reads fine without them.
- **Low tier:** soft blob shadows under buildings (spike) plus baked AO.

### R4. Atmosphere and weather

- **Volumetric fog tuning (prototyped, adopted).** Fog `scale` 0.5 → 0.35 and `steps` 12 → 8 cut fog from 3.50 to about 1.25 ms (**M**) with no visible loss after TAA in the shot set. Only spot lights scatter (`localOmniLights = false`, so the beacon beam and street-lamp cones stay): fog 3.50 → 3.12 ms on its own (**M**). The pool also caps the number of scattering lights. PlayCanvas documents that local-light fog cost grows with the number of lights, their screen coverage, and `localSteps`, that omni lights cost more than spots, and that TAA hides the raymarch noise ([PlayCanvas, Volumetric Fog](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/volumetric-fog/)). The spike's note that `scale` 0.35 lowered fps came from the unreliable vsync-off intervals.
- **Fake light cones** (additive cone mesh, edge fade by view angle, length falloff, soft depth fade) are the classic cheap alternative to raymarching ([John Chapman, Good Enough Volumetrics for Spotlights](http://john-chapman-graphics.blogspot.com/2013/01/good-enough-volumetrics-for-spotlights.html), [Gamedev Hub, Volumetric Lighting the HL2 way](https://tront.xyz/tutorials/volumetric-lighting/)). Useful for the Low tier, which has no volumetric fog. The beacon beam is already kit geometry with an additive material, so it reads on both tiers. Not prototyped.
- **Wet streets:** screen-space reflections are too expensive on this GPU. Cheap options, in order of cost: darken and gloss the ground (spike), glow decals under lamps (spike), vertical light streaks under bright sources masked to wet areas, as in the PS2 era *Need for Speed* ([GameDev.net thread](https://gamedev.net/forums/topic/280855-reflection-on-wet-street-at-night/2780053/)), and a half-resolution planar reflection of emissive sources only. A three.js developer dropped SSR for a manual half-resolution planar mirror and found the reflection had to be weighted by brightness and roughness to read as wet ([Anderson Mancini, A wet street without SSR](https://andersonmancini.dev/blog/wet-ground-without-ssr)). Fresnel and puddle masks matter more than reflection accuracy ([fxguide, making wet environments](https://www.fxguide.com/fxfeatured/game-environments-partc/)). Recommended: stretched streak decals per lamp, drawn through the same instanced decal system as the light pools; planar reflection rejected for cost.
- **Rain:** the spike's two scrolled static meshes (2 draw calls) stay. Splashes and drips are optional polish.
- **Fog weather preset:** belongs to Task 9a; the fog settings above leave room for a denser preset.

### R5. Materials and textures

- **Pixel sampling:** the spike already uses nearest magnification with trilinear minification and mipmaps, which is the standard fix for distant shimmer ([Taos Engine, Textures](https://taosengine.com/book/chapters/05-textures.html), [TIGSource thread](https://forums.tigsource.com/index.php?topic=57826.0)). "Smooth pixel" filtering (linear filtering with a derivative-based sub-texel ramp) removes the remaining stair-step aliasing at grazing angles at almost no cost ([CptPotato, Smooth Pixel Filtering](https://github.com/CptPotato/GodotThings/blob/master/SmoothPixelFiltering/README.md), [Bumbershoot, sharp bilinear](https://bumbershootsoft.wordpress.com/2025/10/11/sharp-bilinear-filters-big-clean-pixels-for-pixel-art/)). It needs a shader chunk override in GLSL and WGSL. Deferred: TAA already hides most of it on High.
- **Interior mapping:** a ray into an imagined box behind each window gives real parallax for the cost of a textured quad ([vidar.games, Interior mapping](https://vidar.games/posts/interior-mapping/), [Harry Alisavakis](https://halisavakis.com/my-take-on-shaders-interior-mapping/)). Stretch goal only, as the spike recommended; the flat interior atlas reads well from the high camera.
- **Shader chunks:** overrides must provide both GLSL and WGSL, set `shaderChunksVersion`, and keep the instancing path ([PlayCanvas skills, override-shader-chunks](https://github.com/playcanvas/skills/blob/main/skills/override-shader-chunks/SKILL.md), [Material API](https://api.playcanvas.com/engine/classes/Material.html)).
- **Texture memory:** all textures are small canvases shared through `CityMaterials`; only title signs are per building. Fine as is; a sign atlas per district would remove the per-building sign material (see R6).
- **Shader variants:** each material property combination is a shader; fewer variants mean fewer compiles ([PlayCanvas, General Guidelines](https://developer.playcanvas.com/user-manual/optimization/guidelines/)). Measured: 34 shaders at start, 13 more when rain first appears, 12 more on the first switch to Low (scene fog type changes every lit shader) (**M**). These compile in the frame that first needs them.

### R6. Geometry, draw calls, and scaling

- **Static batching (prototyped, adopted).** PlayCanvas `BatchManager` (enabled through `AppOptions.batchManager`) merged the block's meshes per material: draw calls 331 → 102 at 15 buildings, 757 → 228 at 60, and 245 at 150; CPU `renderTime` at 60 buildings 17.6 → 5.75 ms (**M**). Batching requires the same material, layer, and a 65,535-vertex limit per batch ([PlayCanvas, Batching](https://developer.playcanvas.com/user-manual/graphics/advanced-rendering/batching/)). Batches do not follow later enable toggles, so each detail level and each tier needs its own group, and a district is rebatched when a building changes.
- **Hardware instancing** draws many copies in one call, with no per-instance culling ([PlayCanvas, Hardware Instancing](https://developer.playcanvas.com/user-manual/graphics/advanced-rendering/hardware-instancing/)). Right for glow, beam, streak, and pool decals; not for unique buildings.
- **Hidden faces between touching boxes:** removing them would cut vertices and overdraw a little; low priority because the GPU cost is in full-screen passes.
- **Scaling:** with the candidate pipeline, GPU sums were 12.0, 13.2, and 12.8 ms at 15, 60, and 150 buildings (**M**, the overview camera frames about the same area). Load time grows: 1.8 s, 2.9 s, and 5.1 s until the stage is ready (**M**).

### R7. Post-processing and color

- **TAA with upscaling at 0.75** stays. It is the largest fixed cost (3.9 ms), but turning upscaling off at full resolution made Forward and fog nearly double (sum 16.2 ms) (**M**), and SMAA would leave fog noise and pixel-texture shimmer. `rendering.sharpness` 0.5 costs about 0.7 ms inside Compose (**M**); kept, because it restores pixel edges after TAA ([PlayCanvas, Modern Post Processing](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/)).
- **SMAA on Low:** `SmaaEffect` is available as an add-on effect, with presets from low to ultra ([PlayCanvas, Modern Post Processing](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/), [SmaaEffect API](https://api.playcanvas.com/engine/classes/SmaaEffect.html)). Low has 1–3 ms of headroom; SMAA Low preset is an option, not a default.
- **Grading:** the spike's per-preset brightness, contrast, saturation, and tint stay. A code-generated LUT (`colorLUT`) would allow richer grading but adds a texture and a pass; deferred.
- **Film grain, chromatic aberration (`fringing`), lens flare:** cost without serving the cozy target; not used.

### R8. Motion and life

- Neon pulse, window drift, and rain exist in the spike. The neon pulse calls `material.update()` on every sign every frame; with 150 signs that is a CPU cost. Setting the uniform per mesh instance (`meshInstance.setParameter`) or one shared time uniform avoids it.
- Swaying plants and laundry need a `transformCoreVS` chunk override in GLSL and WGSL ([PlayCanvas forum, swaying leaves](https://forum.playcanvas.com/t/vertex-shader-for-swaying-branches-and-leaves/39788)). Polish; deferred.
- Everything that moves needs a redraw, so on-demand rendering can only lower the rate (for example 30 fps idle), not stop it, unless motion pauses when idle.

### R9. Time of day and sky

- The high-angle, narrow-FOV camera shows little sky, so a clear color gradient is enough. `DynamicSkyEffect` is rejected because it does not combine with volumetric fog (see R2). Golden and blue hour can be added as presets later without pipeline changes.

### R10. Loading and startup

- Time until the stage is ready: 1.6–2.3 s at 15 buildings, 2.5–3.4 s at 60, 5.0–5.1 s at 150 (**M**, warm cache). Requirement 6.1 (5 s for 50 buildings) has margin.
- **Shader warm-up:** WebGPU creates render pipelines synchronously in the frame that first draws them; another engine measured 86–129 ms stalls for a wave of new variants ([Babylon.js forum](https://forum.babylonjs.com/t/webgpu-creating-render-pipelines-asynchronously-so-a-new-material-does-not-stall-the-frame-that-first-draws-it/64471)). PlayCanvas added `AppBase#precompile` for exactly this ([engine commit 93b5104](https://github.com/playcanvas/engine/commit/93b5104e5a05562887f2182ae5c99645f2d0c448)), but it ships in 2.25, which is still in beta; 2.24.3 does not have it. The design uses a manual warm-up: render one frame of every variant state at startup behind the loading screen. Pipeline caches make a second creation nearly free ([Web Coding Center, pipeline caching](https://webcodingcenter.com/webgpu/render-pipelines-and-vertex-state--pipeline-caching-and-compilation-hints.html)).
- **Baked AO cost at build time:** the spatial hash keeps it near-linear in box count; not timed separately, included in the load times above.

### R11. Art direction references (techniques only)

- **Nivalis / Cloudpunk (ION LANDS):** voxel assets lit by full 3D lighting, with dense signage and fog; the art lead describes building everything from many small blocks into a 3D pixel style ([4Gamer interview](https://www.4gamer.net/games/572/G057261/20231002024/), [Taipei Game Show interview](https://www.youtube.com/watch?v=jAS_v0ufb-0)). Techniques: emissive signage feeding bloom, fog that carries colored light, many small props per facade. Nocity already uses all three.
- **Anno: Mutationem:** pixel-art sprites in 3D environments, where lighting and shadows on the sprites sell the integration; neon city and a sunlit town side by side ([PlayStation Blog](https://blog.playstation.com/2020/08/06/the-cyberpunk-world-of-anno-mutationem-comes-to-ps4/), [Film Stories interview](https://filmstories.co.uk/features/swords-sprites-and-cyberpunk-exploring-the-world-of-anno-mutationem/), [NookGaming preview](https://www.nookgaming.com/anno-mutationem-demo-preview/)). Technique: the same pixel assets read differently under day and night lighting, which is Nocity's time-of-day approach.
- **Tiny Glade:** warmth comes from bounce light and AO in corners; the sky is hand-tuned gradients rather than physical scattering; SSAO is used at low strength on top of GI for corner detail ([Graphics Programming Conference 2024 talk](https://www.youtube.com/watch?v=jusWW2pPnA0), [Digital Foundry](https://www.digitalfoundry.net/articles/digitalfoundry-2024-tiny-glade-proves-the-power-of-bespoke-game-engines-and-graphics-tech)). Takeaways for Nocity: corner AO (baked) and a warm ground-bounce tint on walls near lit ground; hand-tuned presets instead of a physical sky.
- **3D pixel-art renderers (t3ssel8r style):** low-resolution render, texel-snapped camera, outlines, toon light ([David Holland, 3D Pixel Art Rendering](https://www.davidhol.land/articles/3d-pixel-art-rendering/), [Games in Progress, t3ssel8r](https://www.gamesinprogress.com/indie-game-developers/t3ssel8r/subpixel-camera-for-a-3d-pixel-art-game-engine)). Contrast only: Nocity's rule keeps the screen at full resolution (decision #9), so these screen-space techniques are excluded.

## Prototype results (release build, Reference_Laptop)

Candidate High = baked AO, SSAO off, light pool of 16, spot-only fog scattering, fog scale 0.35 / 8 steps, static batching. Candidate Low = the same AO and batching, pool of 6.

### High tier, vsync on (60 Hz), median / p95 ms, 3 runs

| View and environment | Buildings | Spike | Candidate |
| --- | --- | --- | --- |
| Overview, dusk | 15 | 16.7 / 33.3 | 16.7 / 16.8 |
| Overview, morning | 15 | | 16.7 / 16.7 |
| Overview, night, rain | 15 | | 16.7 / 16.8 |
| Lane, night | 15 | | 16.7 / 16.8 |
| Street, night, rain | 15 | | 16.7 / 16.8 |
| Facade, night | 15 | 16.7 / 33.4 | 16.7 / 16.8 |
| Facade, dusk, rain | 15 | | 16.7 / 16.8 |
| Orbit path (25°/s) | 15 | | 16.7 / 16.8 |
| Environment blend to night rain | 15 | 16.7 / 33.4 | 16.7 / 16.7 |
| Overview, dusk | 60 | | 16.7 / 16.8 |
| Overview, night, rain | 60 | | 16.7 / 16.7 |
| Orbit path (25°/s) | 60 | | 16.7 / 16.8 |
| Environment blend to night rain | 60 | | 16.7 / **33.3** (16.7 / 16.8 with shadow updates throttled) |
| Overview, dusk | 150 | | 16.7 / 16.7 |
| WebGL 2: overview, dusk | 15 | 16.7 / 33.3 | 16.7 / 16.8 |
| WebGL 2: overview, dusk | 60 | | 16.7 / 16.8 |
| WebGL 2: facade, night | 15 | | 16.7 / 16.8 |

No hitch over 50 ms in any vsync-on run.

### GPU passes, profiler build, overview dusk (ms)

| Pass | Spike (15) | Candidate (15) | Candidate (60) | Candidate (150) |
| --- | --- | --- | --- | --- |
| Prepass | 0.60 | 0 | 0 | 0 |
| SSAO + blur | 1.63 | 0 | 0 | 0 |
| Forward | 4.89 | 3.33 | 4.37 | 4.73 |
| Fog + combine | 4.07 | 1.88 | 2.05 | 1.87 |
| TAA | 3.82 | 3.88 | 4.21 | 4.64 |
| Bloom | 0.84 | 0.84 | 0.92 | 0.98 |
| Compose | 2.08 | 2.08 | 2.22 | 2.44 |
| **Sum** | **17.93** | **12.01** | **13.77** | **14.66** |

Closer views cost more in Forward (facade at night: Forward 5.73 ms, sum 13.9 ms with the pool of 16). CPU `renderTime` at 60 buildings: 17.6 ms unbatched, 5.75 ms batched.

### Low tier, vsync off, median / p95 ms

| Buildings | Spike | Candidate |
| --- | --- | --- |
| 15 | 8.0 / 9.2 | 6.6 / 7.8 |
| 60 | 12.8 / 15.1 (unbatched) | 8.8 / 10.8 |
| 150 | | 9.8 / 11.6 |

### Shots

Side-by-side crops (spike left, candidate right) in `docs/research/shots/`: dusk overview, midday overview, lane at night, street in night rain, facade at night. Differences: the candidate loses lamp glow on the ground at the block edges (fixed in the design by glow decals), and has slightly weaker contact darkening under small props than SSAO. The owner rates the shots in Task 4c.

## Scoring

Visual impact and risk: 1 (low) to 3 (high). Cost is GPU ms per frame on the Reference_Laptop at 15 buildings unless noted; negative means a saving.

| Technique | Visual impact | Cost High | Cost Low | Effort | Risk | Constraint fit | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Light pool (16 High, 6 Low) with fades | 1 (keeps look near view) | −1.6 (−7.5 at 60 bldg) | −0.3 | Medium | 2 (popping, budget) | Pure logic, testable | **Adopt** |
| Ground glow decals for unpooled lamps | 2 | +0.2 est. (instanced, additive) | +0.2 est. | Medium | 1 | Code-drawn glow texture | **Adopt** |
| Baked voxel AO, SSAO off | 2 (both tiers) | −2.2 (SSAO + prepass) | 0 | Medium | 1 | Pure logic, testable | **Adopt** |
| Fog scale 0.35, 8 steps, spot-only | 0 visible | −2.2 | n/a | Low | 1 | `CameraFrame` | **Adopt** |
| Static batching per district | 0 | CPU −12 ms at 60 bldg | CPU, −4 ms frame at 60 | Medium | 2 (rebatch on change) | Built in | **Adopt** |
| Shadow updates throttled during blends | 0 | removes 16 ms spikes | n/a | Low | 1 | Built in | **Adopt** |
| Shader warm-up at startup | 0 | removes first-use stalls | same | Low | 2 (missed variants) | Built in | **Adopt** |
| One scene fog type on both tiers | 0 | 0 | avoids 12 compiles | Low | 1 | Built in | **Adopt** |
| Wet-street streak decals | 2 | +0.2 est. | +0.2 est. | Low | 1 | Code-drawn | Adopt (rain only) |
| Render on demand (lower idle rate) | 0 | idle saving | idle saving | Low | 1 | Built in | Optional |
| Render scale 0.6 | −1 (softer) | −1.8 | n/a | Low | 1 | `CameraFrame` | Reserve knob |
| Sharpness off | −1 | −0.7 | n/a | Low | 1 | | Reject |
| TAA without upscaling | 0 | +4.2 | n/a | Low | 1 | | Reject |
| Fake light cones on Low | 1 | n/a | +0.3 est. | Medium | 1 | Code-drawn | Later |
| SMAA on Low | 1 | n/a | +0.8 est. | Low | 1 | Add-on effect | Later |
| Smooth pixel filtering | 1 | ≈0 | ≈0 | Medium (GLSL + WGSL chunks) | 2 | Shader chunk | Later |
| Interior mapping | 2 | +0.3 est. | +0.3 est. | High | 2 | Shader chunk | Stretch |
| Planar reflection of the street | 2 | +3 est. | n/a | High | 3 | Extra camera | Reject |
| Screen-space reflections | 2 | +4 est. | n/a | High | 3 | Not in `CameraFrame` | Reject |
| `DynamicSkyEffect` | 0 (sky barely visible) | +1 est. | +1 est. | Low | 2 (no fog) | Add-on effect | Reject |
| Baked lamp light | 2 | 0 | 0 | High | 3 (rebake per phase) | | Reject |
