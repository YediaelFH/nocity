# Visual spike: one cozy city block

Implementation plan Task 4. A timeboxed spike, not a spec. It answers three questions before the `city-renderer` and `environment` specs: does the mood work, does the layout from decision #33 work, and is the frame rate good enough on the owner's devices.

**Status:** done with an exception (decision #36). The owner likes the graphics, but High missed 60 fps on the reference laptop. The rendering foundation gets its own spec first (`render-pipeline`, Task 4b). The review of mood, layout, and beacon follows it (Task 4c).

## How to run

```bash
npm run dev
# open http://localhost:5173/nocity/
```

The default page is the spike until the Task 5 city renderer replaces it. `?gallery` opens the kit gallery under the same lighting (decision #30).

| URL parameter | Values | Effect |
| --- | --- | --- |
| `time` | `morning`, `midday`, `dusk`, `night` | Starting time of day (default `dusk`) |
| `weather` | `clear`, `rain` | Starting weather (default `clear`) |
| `quality` | `high`, `low` | Quality tier (default `high`) |
| `view` | `overview`, `lane`, `street` | Starting camera view |
| `focus` | `0`–`14` | Start at the facade view of one building |
| `ui` | `0` | Hide the debug panel |
| `off` | `fog,foglights,ssao,taa,shadows,bloom,lights` | Development only: switch effects off for profiling |

The debug panel switches time, weather, and quality, and shows FPS and the device type. Changes blend over 10 seconds. Tapping a building flies the camera to a balcony-height view of its facade. For automation, `window.nocitySpike` exposes `{ stage, block, rig, views, facadeView, meshes }`.

## What was built

All files are in `src/render/` unless noted.

| File | Content |
| --- | --- |
| `environment.ts` | Four time-of-day presets and two weather modifiers layered on top (no hand-made combinations). Smoothstep blend over 10 s that starts from the values on screen. |
| `pixelFont.ts` | 3×5 pixel font for title signs; titles are truncated with "…" to fit. |
| `pixelTextures.ts` | Seeded canvas textures at 16 texels per world unit: plaster, brick, wood, roof tiles, paving, asphalt, striped fabric, window interiors (8 variants: shelves, lamps, curtains, plants), shop interiors (4 variants), sign faces. Nearest filtering, except the soft glow decal. |
| `cityMaterials.ts` | Materials per palette and accent; updated only when the environment changes, except the slow neon pulse on signs. |
| `boxMesh.ts` | Merges a building's boxes into one mesh per material. Window boxes are split into 5 light groups so windows turn on and off by time of day. Face-atlas UVs for windows, shop glass, and signs. |
| `stage.ts` | Device (WebGPU, then WebGL 2), `CameraFrame` effects, sun, quality tiers, light control. |
| `cameraRig.ts` | Orbit, pan, zoom, touch gestures, fly-to. FOV 18° far, widening to 40° close. Pitch 20–60° far, down to 10° close. |
| `layout.ts`, `block.ts` | One 4×4 District_Area block (decision #33), 15 kit buildings, one park lot, a 9-unit central lane with lantern strings, cafe tables, and a tree; streets with lamps; low-detail blueprints when the camera is far on Low. |
| `rain.ts` | Rain streaks as one static mesh drawn twice and scrolled (2 draw calls). |
| `spike.ts`, `gallery.ts`, `src/ui/debugPanel.ts` | Spike page, gallery on the shared stage, debug panel. |

Quality tiers:

| | High | Low |
| --- | --- | --- |
| Anti-aliasing | TAA with upscaling from 0.75 render scale, sharpness 0.5 | None |
| Fog | Volumetric fog with local lights (12 steps, 6 local steps) | Linear scene fog |
| Ambient occlusion | SSAO (lighting type) | None |
| Sun shadows | PCF3, 2048, fitted to the block, rendered only when the sun changes | Soft fake shadow under each building |
| Local lights | All (33 in the spike block) | At most 8, chosen per light |
| Pixel ratio | Up to 2 | 1 |
| Bloom, grading, vignette | Yes | Yes |

## Screenshots

All at 1366×768, High tier unless noted.

| | |
| --- | --- |
| ![Morning](morning.jpg) Morning | ![Midday](midday.jpg) Midday |
| ![Dusk](dusk.jpg) Dusk | ![Night](night.jpg) Night |
| ![Dusk rain, street view](dusk-rain-street.jpg) Dusk, rain, street view | ![Night, Low tier](night-low-tier.jpg) Night, Low tier |
| ![Night facade view](night-facade-view.jpg) Night, facade view after tapping a building | ![Gallery at dusk](gallery-dusk.jpg) Gallery at dusk |

## Performance

**Laptop:** Intel Core i5-6200U with Intel HD Graphics 520, display 1366×768 at pixel ratio 1. Chromium (headless, Vulkan), WebGPU. FPS is the average of `requestAnimationFrame` over 6 s after a 6 s warm-up, with vsync off. Back-to-back runs differ by up to about 5 fps, most likely from thermal throttling, so the tables show ranges over two runs.

### Final numbers

| View | High | Low |
| --- | --- | --- |
| Overview, dusk | 50–56 | 104 |
| Overview, night | 47–52 | |
| Overview, morning | 47–55 | |
| Overview, dusk, rain | 46–49 | 104 (night, rain) |
| Facade view, night | 45–48 | |
| Overview, night, phone-sized 390×844 viewport on the laptop | | 150 |

The owner's phone has not been measured yet.

### Where the time went (before optimizing)

Dusk overview, High, one effect off at a time:

| Off | FPS |
| --- | --- |
| Nothing (baseline) | 44 |
| TAA | 48 |
| SSAO | 47 |
| Volumetric fog | 49 |
| Fog from local lights | 47 |
| Sun shadows | 51 |
| Local lights | 46 |
| All effects and lights | 127 |

The same scene runs at 85 fps at 480×270, so the High tier is limited by pixel work on this GPU, not by the CPU or draw calls. No single effect dominates; each costs 1.5–3.5 ms.

### Optimizations tried

Each was applied at runtime to the same dusk overview. Sources are listed below the table.

| Change | FPS | Kept |
| --- | --- | --- |
| Baseline | 41 | |
| Stop fog scattering from shop lights, lanterns, and beacon glow (`volumetricScattering = 0`) | 42 | No: small gain, loses glow in the air |
| Fog `steps` 24→12, `localSteps` 12→6 | 44 | Yes |
| Fog `scale` 0.5→0.35 | 40 | No |
| PCF1 and 1024 shadow map | 41 | No |
| Lighter SSAO (scale 0.35, 8 samples) | 42 | No |
| Render scale 0.75 with TAA upscaling and sharpness 0.5 | 47 | Yes |
| Fog steps plus render scale (kept set) | 48–59 | Yes |
| Sun shadow map fitted to fixed bounds around the block, rendered only when the sun or scene changes | Same when idle; no shadow pass while the camera moves | Yes |

Side-by-side crops of the kept set against the baseline showed no visible loss in the pixel textures or signs. Fixed shadow bounds also keep the shadow texel density the same at every zoom level.

Sources:
- PlayCanvas, [Volumetric Fog](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/volumetric-fog/): cost scales with `scale`, `steps`, and the screen coverage of omni lights; TAA smooths raymarch noise.
- PlayCanvas, [Modern Post Processing, TAA Upscaling](https://developer.playcanvas.com/user-manual/graphics/posteffects/cameraframe/): `renderTargetScale` with `taa.upscale` recovers detail at full resolution.
- PlayCanvas, [Shadows, Shadow Bounds](https://developer.playcanvas.com/user-manual/graphics/lighting/shadows/): with `shadowBounds` and `SHADOWUPDATE_NONE`, static casters render once.
- PlayCanvas, [Clustered Lighting](https://developer.playcanvas.com/user-manual/graphics/lighting/clustered-lighting/): keep cells and `maxLightsPerCell` small. In the spike, `cells = 16×4×16` lowered FPS, so the default grid stays.

## Findings

What worked:
- Code-drawn pixel textures at one texel density, with warm window interiors, read as pixel art up close without a screen-wide pixel filter.
- Time-of-day presets with weather layered on top blend cleanly; no hand-made combinations were needed.
- Decision #33 layout: every facade faces a street or the central lane, and the lane with lanterns, tables, and the park is where the block feels lived-in.
- The beacon (rooftop lantern with a white-gold beam) stays readable at all four times of day, including midday.
- The violet reopened-floor band stays distinct from decoration.
- Fake glow decals under lamps give a cheap wet-street look in rain.
- Low tier runs at about twice the High frame rate and still keeps the mood at dusk and night.

What did not work or was changed:
- A pink and purple dusk filled the fog with pink. The palette moved to a cool blue base with warm lights.
- Rain streaks scaled with view distance blew up near the camera until the divisor went to 40.
- Interiors and signs rendered upside down until the atlas V coordinate was flipped.
- Finer light clustering (16×4×16 cells) cost frames instead of saving them.

## Go/no-go against Task 4

| Criterion | Result |
| --- | --- |
| Owner approves mood, layout, and beacon | Moved to Task 4c, after the `render-pipeline` spec |
| Laptop High ≥ 50 fps | Borderline: 50–56 in the dusk overview, 45–49 in rain and close facade views. The target is now 60 fps (decision #36). |
| Owner's phone Low ≥ 30 fps | Dropped for now (decision #36); Low runs at 104 fps on the laptop |

## Open issues

- Measure High in the owner's normal browser as well as headless Chromium.
- The Fog weather preset is deferred to Task 9a, as planned.
- Gallery labels still crowd in the decoration row at the default view; zooming in separates them.
- `meshes()` reports about 312 mesh instances for 15 buildings plus props. This is fine for one block but grows with the city.
- The spike block uses 33 real lights for 15 buildings. A full city needs a fixed light budget.

## Recommendations for the `render-pipeline` spec

These are inputs to the spec's design phase, not decisions.

1. **Keep the kept optimizations as the High tier defaults:** TAA upscaling at 0.75, fog 12/6 steps, and sun shadows fitted to fixed bounds around the city (refit only when a building is added).
2. **A fixed light budget:** give real lights only to the lamps nearest the camera target, and draw every other lamp as an emissive bulb plus a ground glow decal, cross-fading at the hand-over. The spike already has the decals. Technique: [Many lamps, few lights](https://featurelibrary.com/parts/lamp-lights/).
3. **Baked ambient occlusion in `boxMesh.ts`:** darken vertices where boxes meet, as in voxel engines ([0 FPS, Ambient occlusion for Minecraft-like worlds](https://0fps.net/2013/07/03/ambient-occlusion-for-minecraft-like-worlds/)). This gives Low tier AO for free and may let High drop SSAO. The kit's boxes are not on a voxel grid, so this needs a small design step.
4. **Merge static props per material across a district** to keep mesh instances flat as the city grows.
5. **Interior mapping** ([Joost van Dongen](https://www.gamedeveloper.com/programming/interior-mapping-rendering-real-rooms-without-geometry)) would give windows real depth, but needs a custom shader chunk. It is a stretch goal only; the flat interior atlas already reads well from the high-angle camera.
