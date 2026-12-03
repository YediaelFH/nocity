---
inclusion: fileMatch
fileMatchPattern: 'src/render/**'
---

# Visual style

## Current art direction

This section takes precedence over the spike-era rules below for geometry, pixel style, palette and sign styling, family count, layout, camera presets, time and weather schedules, and effects. The older sections remain references, not active release requirements where superseded.

The violet reopened-floor band and the per-entry floor grammar are legacy spike references, not current product requirements (decision #45). Café and apartment are the only knowledge-building families for the playable city.

- The North Star is a reference for warmth, human scale, depth, materials, and a lived-in place. Do not reduce it to one camera angle or treat its full fidelity as a release gate. Pixel and blocky styles are optional, not required.
- Compose a whole place even when it has no notes. Keep the overview useful as a map and close views intimate. Front, side, rear, and roof should make architectural sense without all using the same level of decoration.
- Café and apartment should read as distinct, complete families at the first stage. Show convincing interior depth through prominent openings without requiring walkable interiors. Keep ambient elements distinguishable from note-state markers.
- Keep time and weather ambient. A readable neutral and warm scene matters before additional presets or automated transitions.
- Review actual browser motion and views across angles, scales, and lighting with the owner before expanding visual asset production; geometry and build checks do not establish artistic quality.

## Target

A cozy neon city that feels lived-in and calm. Warm windows, small shops, plants, and lanterns, with neon as an accent rather than the main mood. The city moves through four times of day and changing weather. High fidelity that balances realism and pixel art. Never a flat, lifeless low-poly look, and never a screen-wide "censored" pixelation.

Internal style references only (never named in the pitch or UI): Anno: Mutationem and Nivalis (primary: ambiance, cinematic lighting, color grading, quiet lived-in streets). Cyberpunk 2077 is a reference for material and signage detail only, not for mood.

Mood target, described in words (the owner's reference image is not stored in the repository): a high-angle view of a rainy street corner at dusk. Every window glows warm and shows a room behind it: shelves, lamps, curtains, plants. Paper lanterns hang on strings across the street. A cafe has a terrace with tables, chairs, and warm bulbs under a fabric awning. Balconies and rooftops are full of plants, AC units, water tanks, solar panels, and small gardens. The wet street reflects the warm light. The scene feels inhabited even with no one in view.

The style stays pixel art: blocky shapes and code-drawn pixel textures. Curves (arches, rounded corners, curved awnings) are built from stepped boxes or drawn into textures, never from smooth low-poly geometry. **Legacy spike rule:** pixel and blocky styling is optional under the current direction; see "Current art direction".

## Principles

1. **Pixel lives in materials and shapes, not the screen.** Blocky, voxel-like geometry. Small pixel-art textures drawn in code onto canvas, sampled with nearest filtering. Lighting, bloom, and fog render at full resolution.
2. **Light follows the time of day.** By day, a low sun and the sky light the city. At dusk and night, windows, street lamps, lanterns, and signs become the main light sources, and moonlight is a weak cool fill at most.
3. **Air carries the light.** Fog, rain, and steam from kitchens make light visible in space.
4. **Everything moves a little, and slowly.** Neon pulses softly instead of flickering sharply. Rain, steam, swaying plants, and windows turning on and off.
5. **Abundant, small decoration.** Every building has many small details: balconies, AC units, plants, awnings, laundry lines, shutters, signboards, water tanks, roof gardens. Decorations never hide the floor stack, the violet reopened floors, or the beacon.

## Palette

- Base: soft indigo and desaturated teal for structures and ground at night; warm stone, cream, and terracotta tones by day.
- Warm light: amber and soft orange for windows, lamps, and lanterns.
- Neon accents: soft pink, mint, and amber. At most one neon sign and two accent colors per building.
- Neon is only for the title sign. No decorative neon icons or pictograms. Decorative glow comes from lanterns, string lights, wall lamps, and windows.
- Beacon: a single, distinct white-gold vertical beam reserved for "explained". Do not use a vertical beam or this color anywhere else.
- Reopened floors: a distinct accent band (violet) that is not used for decoration.

## Building variety

- **Playable city:** café and apartment are the only release families. Each needs one complete initial form and one meaningful growth proof. The six-archetype and descriptor-seeding text below is legacy spike reference, not a release requirement (decision #45).
- Six archetypes: shophouse, apartment, cafe, slim tower, garden house, and market stack. Each must look right from 1 floor (scaffold) to 12 floors.
- Archetype and decorations come from the Descriptor (`archetype`, `decorSeed`). Each floor's decorations are seeded from `decorSeed` and the floor index, so adding a floor never changes the floors below.
- Archetype and decorations are ambient variety only and carry no information.

## City layout

- Reviewed at the approved `city-renderer` blockout gate. The spike-era rule below remains a reference for density and street orientation.
- Buildings stand side by side in rows, like shophouses, so the city feels dense.
- Every front facade faces open space: a street or a wide central lane inside the block (with trees, lanterns, and cafe tables). No facade faces a neighbor's wall.
- A building's facing comes from its lot position, never from its neighbors, so it never changes when notes are added.
- Empty lots become small parks or plazas, never filler buildings, because a building always means a thread. Group empty sites into a few composed public rooms rather than repeating one treatment per site.
- A canal and an elevated railway are ambient context in the opening place. The canal runs along the east edge with embankments, a towpath, planting, and a bridge; the railway runs behind the north frontage as a viaduct with piers, deck, rails, and a static train silhouette. Neither is simulated.
- The opening place continues into a larger city on its west, north, and south perimeters, with a believable extension seam to the east. It must not read as a stage on a ground plate.
- Life goes where the high-angle camera looks most: roofs, balconies, terraces, and ground-floor fronts. Side walls stay mostly plain.
- More small details appear as the camera zooms in, and tapping a building flies the camera to a balcony-height view of its facade, like looking across the street from a neighbor's balcony.

## Time of day

- Four phases: Morning, Midday, Dusk, and Night.
- Default: follow the device clock. Settings offer a manual choice for each phase.
- Each phase is a preset: sun direction and color, sky color, ambient light, share of lit windows, and neon strength. Phase changes blend over about 10 seconds.

## Weather

- Three states: Clear, Rain, and Fog.
- Default: change automatically and slowly, every few minutes. Settings can lock one state.
- Each state is a preset: fog density, rain particle rate, and street wetness. Weather presets layer on top of the time-of-day preset; there are no hand-made combinations.
- Weather is ambient only. It never reflects the user's activity or progress.

## Texel density

- Aim for a consistent texel density across buildings (for example, 16 texels per world unit). Do not mix resolutions on one building.

## Camera

- Perspective camera, narrow FOV (about 15–20°), placed far away for a near-isometric diorama view.
- Orbit 360°, pan, zoom. Pitch clamped to 20–60° when far away; the visual spike tests a lower limit (about 10°) when zoomed in close.
- Touch: one-finger pan, pinch zoom, two-finger rotate.
- Fly-to on building completion and on selection.

## Effects (CameraFrame)

- Both tiers: ambient occlusion baked into vertex colors where boxes meet (no SSAO), a fixed pool of real lights moved to the lamps nearest the camera target with all other lamps drawn as emissive bulbs and ground glow decals, bloom, color grading, and vignette.
- High tier: HDR bloom, volumetric fog lit by spot lights only, TAA with upscaling, sun shadows rendered only when the sun or the scene changes.
- Low tier: linear scene fog, no TAA, no sun shadows (a soft blob shadow under each building instead), fewer decorations, fewer particles, fewer real lights.
- Merge each building's boxes into at most one mesh per material, and batch buildings and props per district and material to keep draw calls low.
- The `render-pipeline` design holds the exact settings and frame budgets.

## Readability

- The neon sign shows the thread title only, in a code-defined pixel font, truncated to fit.
- UI text overlays must stay readable over the city in every time of day; use a translucent panel behind forms.
