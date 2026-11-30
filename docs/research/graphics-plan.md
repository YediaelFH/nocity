# Graphics research plan

## Goal

Find the rendering approach that makes Nocity look striking while costing as little GPU, CPU, memory, battery, and load time as possible. "Realistic" means the graphics: light, shadow, atmosphere, reflections, color, and motion. Shapes stay blocky and textures stay code-drawn pixel art (`visual-style.md`, decisions #9 and #31).

This research is the design phase of the `render-pipeline` Feature Spec (Task 4b, decisions #35 and #36). The requirements live in `.kiro/specs/render-pipeline/requirements.md`; the research produces `design.md` and `tasks.md`. Implementation happens under the spec's tasks.

## Constraints

From steering. These are fixed for the research.

- PlayCanvas engine from npm, code only. WebGPU preferred, WebGL 2 fallback. Post-processing through `CameraFrame` only.
- No image files, no pre-rendered art, no image generation. All textures are drawn in code on canvas; all geometry is built in code.
- No backend and no network calls at runtime.
- Ask before adding a runtime dependency.
- `src/core` stays pure; rendering choices never change what the city means (one element, one meaning).
- Two tiers: High and Low. The reference device for High is the owner's laptop (Toshiba Portégé R30-C, Intel HD Graphics 520). Phones are out of scope for now (decision #36).

## Baseline

From the visual spike (`docs/visual-spike/README.md`), laptop with Intel HD Graphics 520 at 1366×768:

- High: 45–56 fps. Limited by pixel work: the same scene runs at 85 fps at 480×270 and at 127 fps with all effects and lights off.
- Low: about 104 fps.
- 15 buildings, about 312 mesh instances, 33 real lights.
- Phone: not measured.

## How "striking" and "efficient" are measured

**Efficient** has measurable budgets. The authoritative values are in the spec's requirements.

| Metric | High (reference laptop) | Low |
| --- | --- | --- |
| Frame time while moving | ≤ 16.6 ms (60 fps) | Recorded |
| Frame time while idle | Optional: render less often or stop (see R1) | Same |
| GPU time per effect | Recorded per pass | Recorded per pass |
| Draw calls | Recorded at 15, 50, and 150 buildings | Same |
| GPU memory (textures and targets) | Recorded | Recorded |
| Time to first frame | Recorded, cold and warm | Recorded |
| Shader variants compiled | Recorded | Recorded |

**Striking** is judged by eye on a fixed shot set, so every technique is compared on the same frames:

- 8 camera views (overview, lane, street, three facade views, low angle, far zoom) × 4 times of day × 2 weathers.
- Side-by-side crops against the baseline.
- A checklist from `visual-style.md`: light follows the time of day, air carries light, everything moves a little, pixel detail stays sharp, beacon and violet floors stay readable.
- The owner gives the final rating.

## Research tracks

Each track lists the questions, the candidate techniques to look into, and how they are measured. Candidates are starting points; the research may add or drop some.

### R1. Resource budget and frame pacing
- How much does each pass cost on each tier, in milliseconds?
- Can the city render on demand? This is optional (decision #36). It is static most of the time. Candidates: `autoRender = false` with `renderNextFrame()` after camera moves and while blends or animations run, a few extra frames for TAA to settle, and a lower idle frame rate for rain and neon pulse.
- Automatic quality: dynamic resolution driven by frame time, tier selection on first run, thermal throttling on phones.
- Heat and throttling on the reference laptop. Phones later.

### R2. Lighting
- Sun and sky: sky gradient or cheap atmospheric scattering, ambient from a code-generated environment (spherical harmonics or a small cube map drawn in code).
- Many lamps with a fixed budget: a pool of real lights moved to the lamps nearest the camera target, with all other lamps drawn as emissive bulbs, glow sprites, and ground light pools.
- Baked lighting: lamp and window light baked into vertex colors at mesh build time, since buildings do not move.
- Fake bounce light (warm ground bounce on walls, sky fill), without real global illumination.
- Emissive windows and signs feeding bloom.

### R3. Shadows and ambient occlusion
- Sun shadows: fixed bounds (kept in the spike), cascades, filter types, resolution, update only on change.
- Contact shadows and soft fake shadows for Low.
- Ambient occlusion baked into vertices where boxes meet (voxel-style AO) versus SSAO. Does baked AO let High drop SSAO?
- Shadows from street lamps: needed, or faked?

### R4. Atmosphere and weather
- Volumetric fog cost and quality settings; height fog for Low; fog cards and light cones as cheap volumetrics.
- Rain: streak meshes, splashes, drips; particle cost.
- Wet streets: screen-space reflections versus planar reflections versus fake reflections (stretched glow decals, reflection of emissive sources only), puddle masks, roughness changes.
- Steam from kitchens, mist, dust in light beams.
- Fog weather preset (Task 9a).

### R5. Materials and textures
- Texel density, nearest filtering, and distance shimmer: mipmaps for nearest-filtered pixel art, texture arrays, anisotropic filtering.
- Code-drawn maps beyond color: emissive, roughness, and normal or height maps generated from the same pixel patterns.
- Window interiors: current flat atlas versus interior mapping (fake room depth in the shader) or a cheap parallax offset.
- Texture memory: atlas sizes, sharing across buildings, generating textures off the main thread (`OffscreenCanvas` in a worker).
- Material and shader count: fewer materials, shared shaders.

### R6. Geometry, draw calls, and scaling
- Mesh merging per building and per district, instancing for repeated props, static batching.
- Removing hidden faces between touching boxes.
- Level of detail by distance, culling, vertex format size.
- How cost grows from 15 to 150 buildings.

### R7. Post-processing and color
- Tone mapping choice, color grading per time of day (code-generated lookup table versus current parameters).
- Bloom quality and cost, TAA with upscaling, sharpening, vignette, film grain, chromatic aberration (cost versus effect).
- Anti-aliasing on Low: none, FXAA or SMAA, or TAA upscaling at a low render scale.

### R8. Motion and life
- Windows turning on and off, neon pulse, swaying plants and laundry in a vertex shader, lantern sway, birds or moths near lamps, cars or people as simple moving lights.
- Which animations need a full redraw and which can run at a low rate.

### R9. Time of day and sky
- Sky dome or gradient, sun and moon discs, stars, clouds as cheap layers, horizon haze.
- Golden hour and blue hour presets.

### R10. Loading and startup
- Shader compile time and warm-up, WebGPU pipeline creation, texture generation time, bundle size, first frame time on a phone.

### R11. Art direction references
- What makes the reference mood work, broken down into techniques: Anno: Mutationem and Nivalis (primary, internal only, per `visual-style.md`), plus stylized games known for looking rich at low cost, such as Townscaper and Tiny Glade.
- Output: a list of concrete techniques with where they appear, not a mood board. No reference images are stored in the repository.

## Method

### Phase 0: Measurement tools
- Per-pass GPU timing with the PlayCanvas profiler build and `device.gpuProfiler` (WebGPU timestamp queries), plus frame time, draw calls, and memory from `app.stats`. Verify that timestamp queries work in the test browser.
- The fixed shot set and a repeatable benchmark (camera path, warm-up, several runs, median).
- Move the spike's capture scripts into `scripts/bench/`, with Playwright as a dev dependency (allowed by decision #36).

### Phase 1: Desk research
- Web research with Exa, one sub-agent per group of tracks running in parallel, each with several query angles.
- Source priority: official engine and API docs (PlayCanvas, WebGPU, WebGL), conference talks (GDC, SIGGRAPH), developer write-ups of shipped games, then practitioner blogs. Forum posts only to confirm engine behavior.
- Each finding records: the technique, the visual gain, the expected cost on each tier, PlayCanvas support (built in, shader chunk, or custom pass), fit with the constraints, and the sources.

### Phase 2: Prototypes
- Shortlisted techniques are built behind toggles on a lab page (for example `?lab=baked-ao`), on the spike block, so each one can be measured and compared on the shot set.
- Prototype code is throwaway unless the spec later adopts it.

### Phase 3: Synthesis
- A scoring table per technique: visual gain, cost in milliseconds per tier, implementation effort, risk, and fit with the constraints.
- A recommended pipeline for High and Low, with the frame budget split across passes.
- `design.md` and `tasks.md` for the `render-pipeline` spec. If the research shows a requirement is wrong, update `requirements.md` first and log the change in `docs/decisions.md`.

Each phase ends with usable output, so the research can stop after any phase if the submission schedule needs it.

## Deliverables

| File | Content |
| --- | --- |
| `docs/research/graphics-plan.md` | This plan |
| `docs/research/graphics-findings.md` | Findings per track, with sources and measurements |
| `docs/research/shots/` | Comparison shots (compressed) |
| `.kiro/specs/render-pipeline/` | Requirements first; design and tasks after Phase 3 |

## Owner answers (decision #36)

1. Target device: the owner's laptop. Phones are out of scope for now.
2. Frame budget: 60 fps on High on the laptop.
3. Rendering on demand: allowed, not required.
4. Playwright as a dev dependency: allowed.
5. Order: this research runs as Task 4b, before the mood, layout, and beacon review (Task 4c).
