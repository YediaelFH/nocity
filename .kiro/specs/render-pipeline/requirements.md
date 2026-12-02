# Requirements Document

**Paused:** Keep this spec and its benchmark evidence as the original rendering baseline. The [implementation roadmap](../../../docs/implementation-plan.md#hackathon-roadmap) may reuse applicable components but does not schedule the remaining Render Pipeline batch.

## Introduction

The Render Pipeline is the shared rendering foundation for the city and the `?gallery` page: the graphics device, the camera effects, lighting, shadows, atmosphere, weather effects, quality tiers, and the way textures and meshes are prepared for the GPU. It lives in `src/render/` and replaces the visual spike's `stage.ts` as the governed implementation (decision #36).

The goal is graphics that look striking, with realistic light, shadow, atmosphere, reflections, color, and motion, at a very low resource cost. Shapes stay blocky and textures stay code-drawn pixel art (decisions #9 and #31). The reference device is old and weak, so a pipeline that holds 60 fps there should hold it on most laptops and desktops.

The techniques are chosen in the design phase, through the research in `docs/research/graphics-plan.md`. These requirements state only what must be true.

Out of scope:
- Building geometry and decorations (`building-kit`).
- Building placement, scene diffs, and floor and beacon animations (`city-renderer`, Task 5).
- Following the device clock, automatic weather changes, the Fog weather state, and the settings UI (`environment`, Task 9a).
- The choice of mood, layout, and beacon shape (Task 4c).
- Phones (decision #36).

## Glossary

- **Render_Pipeline**: The code in `src/render/` that draws the city and the gallery, excluding building placement and scene diffs.
- **Reference_Laptop**: The owner's Toshiba Portégé R30-C with an Intel Core i5-6200U and Intel HD Graphics 520, running Chromium with WebGPU.
- **Reference_Viewport**: 1366 × 768 CSS pixels at a device pixel ratio of 1, the Reference_Laptop's display.
- **Quality_Tier**: `high` or `low`.
- **Frame_Time**: The time between two consecutive presented frames, measured with `requestAnimationFrame` with vsync on, at the display's refresh rate.
- **GPU_Frame_Time**: The GPU time to render one frame, summed over all render passes, measured with WebGPU timestamp queries.
- **Hitch**: A single Frame_Time over 50 ms after the Warm_Up.
- **Warm_Up**: The first 6 seconds after the first frame of a Benchmark_Run.
- **Environment**: One time of day (`morning`, `midday`, `dusk`, `night`) combined with one weather (`clear`, `rain`).
- **Environment_Blend**: The transition from one Environment to another, lasting 10 seconds.
- **Benchmark_City**: A deterministic city generated from fixture notes with a given number of buildings: 15, 50, or 150.
- **Benchmark_View**: One fixed camera pose: overview, lane, street, three facade views, a low-angle view, and a far zoom.
- **Benchmark_Path**: A fixed camera motion of at least 10 seconds that orbits, pans, zooms in to a facade view, and zooms out.
- **Benchmark_Run**: One measurement of one Benchmark_City, Benchmark_View or Benchmark_Path, Environment, and Quality_Tier, lasting at least 6 seconds after the Warm_Up.
- **Benchmark_Tool**: A command in the repository that performs Benchmark_Runs and writes a report.
- **Shot_Set**: Screenshots of every Benchmark_View in every Environment, at the Reference_Viewport, for one Quality_Tier.
- **Spike_Baseline**: The Shot_Set of the visual spike, captured before the Render_Pipeline replaces it.
- **Real_Light**: An omni or spot light that the GPU evaluates per pixel.
- **Lamp**: Any street lamp, wall lamp, lantern, string light, shop glow, or beacon light in the city.
- **Real_Light_Budget**: The maximum number of Real_Lights active in one frame, other than the sun.

## Requirements

### Requirement 1: Hold 60 fps on the reference laptop

**User Story:** As a user on an older laptop, I want the city to move smoothly, so that it feels calm instead of sluggish.

#### Acceptance Criteria

1. WHILE the Quality_Tier is `high`, THE Render_Pipeline SHALL keep the median Frame_Time at or below 16.7 ms on the Reference_Laptop at the Reference_Viewport, in every Benchmark_View and on the Benchmark_Path, in every Environment, for the Benchmark_City of 15 buildings and the one of 50 buildings.
2. WHILE the Quality_Tier is `high`, THE Render_Pipeline SHALL keep the 95th percentile Frame_Time at or below 20 ms under the conditions of criterion 1.
3. WHILE an Environment_Blend runs, THE Render_Pipeline SHALL meet criteria 1 and 2.
4. WHILE the Quality_Tier is `low`, THE Render_Pipeline SHALL keep the median GPU_Frame_Time at or below 10 ms on the Reference_Laptop at the Reference_Viewport on WebGPU, in every Benchmark_View and on the Benchmark_Path, in every Environment, for the Benchmark_City of 15 buildings and the one of 50 buildings.
5. THE Render_Pipeline SHALL produce no Hitch during any Benchmark_Run, including when Lamps turn on or off, when the Environment changes, and when the Quality_Tier changes.
6. THE Benchmark_Tool SHALL record the Frame_Time of the Benchmark_City of 150 buildings for both Quality_Tiers, so that the cost of a large city is known.

### Requirement 2: Measure the pipeline repeatably

**User Story:** As the developer, I want one command that measures performance and captures screenshots, so that every rendering change is checked against the same numbers and frames.

#### Acceptance Criteria

1. THE Benchmark_Tool SHALL run from an npm script in a headless Chromium with WebGPU enabled, without manual steps after the dev server starts.
2. THE Benchmark_Tool SHALL repeat each Benchmark_Run at least 3 times and report the median of the runs.
3. THE Benchmark_Tool SHALL report, for each Benchmark_Run: the median and 95th percentile Frame_Time, the Hitch count, the draw call count, the mesh instance count, the active Real_Light count, the device type, and the GPU time per render pass and the median GPU_Frame_Time where the browser supports timestamp queries.
4. THE Benchmark_Tool SHALL report the time from navigation to the first rendered city frame.
5. THE Benchmark_Tool SHALL capture the Shot_Set for a given Quality_Tier.
6. THE Render_Pipeline SHALL offer switches that turn single effects off for profiling, available only through URL parameters in development builds and never in the product UI.

### Requirement 3: Keep the look striking

**User Story:** As a user, I want the city to look cozy and alive at every time of day, so that I want to come back to it.

#### Acceptance Criteria

1. WHEN the Shot_Set of the `high` Quality_Tier is compared side by side with the Spike_Baseline, THE owner SHALL find no view where the new pipeline looks worse.
2. THE Render_Pipeline SHALL sample pixel textures without visible blur in the facade views and without visible flicker during a slow camera pan in the overview.
3. WHILE the time of day is `morning` or `midday`, THE Render_Pipeline SHALL light the city mainly by the sun and sky, with buildings casting sun shadows on the `high` Quality_Tier and soft fake shadows on the `low` Quality_Tier.
4. WHILE the time of day is `dusk` or `night`, THE Render_Pipeline SHALL make windows, Lamps, and signs the main light sources, with light from Lamps visible on nearby walls and ground.
5. WHILE the time of day is `dusk` or `night` and the Quality_Tier is `high`, THE Render_Pipeline SHALL make light from Lamps visible in the air.
6. THE Render_Pipeline SHALL darken the inner corners where boxes meet, on both Quality_Tiers.
7. WHILE the weather is `rain`, THE Render_Pipeline SHALL show falling rain and wet ground that reflects the light of Lamps and windows.
8. THE Render_Pipeline SHALL animate neon signs with a soft pulse of at least 2 seconds per cycle, and SHALL turn windows on and off one at a time instead of all at once.

### Requirement 4: Keep meaning readable

**User Story:** As a user, I want my thread states to stay readable at any time of day and on any tier, so that the city never misleads me.

#### Acceptance Criteria

1. THE Render_Pipeline SHALL show every beacon in every Environment and on both Quality_Tiers, and SHALL use the beacon's vertical beam and white-gold color for nothing else.
2. THE Render_Pipeline SHALL show reopened floors in the violet accent in every Environment and on both Quality_Tiers, and SHALL use that violet for nothing else.
3. WHEN the camera shows a facade view, THE Render_Pipeline SHALL render the building's title sign legibly in every Environment.
4. THE Render_Pipeline SHALL render the same buildings, floors, beacons, reopened floors, and signs on both Quality_Tiers; tiers differ only in effects and ambient detail.
5. THE Render_Pipeline SHALL keep time of day, weather, and lighting independent of the user's notes and activity.

### Requirement 5: Light many Lamps with a fixed budget

**User Story:** As a user with a growing city, I want every lamp to look lit without the city slowing down, so that a bigger city stays smooth.

#### Acceptance Criteria

1. THE Render_Pipeline SHALL keep the number of active Real_Lights at or below the Real_Light_Budget, regardless of the number of buildings and Lamps.
2. THE Render_Pipeline SHALL show every Lamp that is on as lit, including Lamps without a Real_Light.
3. WHEN a Lamp gains or loses a Real_Light, THE Render_Pipeline SHALL fade the change over at least 0.3 seconds, so that no light pops.
4. WHEN Lamps turn on or off or the city grows, THE Render_Pipeline SHALL compile no new shaders.

### Requirement 6: Use resources sparingly

**User Story:** As a user, I want the city to start quickly and keep my laptop cool, so that opening it is never a chore.

#### Acceptance Criteria

1. THE Render_Pipeline SHALL show the first city frame within 5 seconds of navigation on the Reference_Laptop with a warm browser cache, for the Benchmark_City of 50 buildings.
2. THE Render_Pipeline SHALL share textures and materials between buildings, so that their number grows only by the per-building title signs as the city grows.
3. THE Render_Pipeline SHALL merge each building into at most one mesh per material, and SHALL merge static props per material so that their mesh count does not grow with the number of props.
4. WHERE rendering on demand is enabled, THE Render_Pipeline SHALL lower the rendering rate while the camera, the Environment, and the scene are unchanged, and SHALL return to the full rate within one frame when any of them changes.
5. THE Render_Pipeline SHALL cap the device pixel ratio at 2.

### Requirement 7: Run on WebGPU and WebGL 2

**User Story:** As a user on any modern browser, I want the city to render, so that I can use Nocity without special setup.

#### Acceptance Criteria

1. THE Render_Pipeline SHALL create a WebGPU device when available, and SHALL fall back to WebGL 2 otherwise.
2. THE Render_Pipeline SHALL render both Quality_Tiers on both device types, with the same meaning (Requirement 4).
3. THE Benchmark_Tool SHALL record the Frame_Time on WebGL 2 for the Benchmark_City of 50 buildings.

### Requirement 8: Follow the project rules

**User Story:** As the developer, I want the pipeline to follow the stack rules, so that it stays deployable and consistent with the rest of the project.

#### Acceptance Criteria

1. THE Render_Pipeline SHALL draw every texture in code on a canvas or in a shader, and SHALL load no image files.
2. THE Render_Pipeline SHALL use `CameraFrame` for post-processing.
3. THE Render_Pipeline SHALL make no network requests at runtime.
4. THE Render_Pipeline SHALL import from `src/core` only, and `src/core` SHALL not import from the Render_Pipeline.
