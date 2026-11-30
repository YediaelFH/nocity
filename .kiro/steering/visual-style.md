---
inclusion: fileMatch
fileMatchPattern: 'src/render/**'
---

# Visual style

## Target

A cinematic, rain-soaked night city that feels alive. High fidelity that balances realism and pixel art. Never a flat, lifeless low-poly look, and never a screen-wide "censored" pixelation.

Internal style references only (never named in the pitch or UI): Anno: Mutationem (primary: ambiance, cinematic lighting, color grading, reflections), Nivalis, Cyberpunk 2077.

## Principles

1. **Pixel lives in materials and shapes, not the screen.** Blocky, voxel-like geometry. Small pixel-art textures drawn in code onto canvas, sampled with nearest filtering. Lighting, bloom, and fog render at full resolution.
2. **Light comes from the city.** Neon, windows, street lamps, and signs are the main light sources. Keep shadows deep so neon reads clearly. Moonlight is a weak cool fill at most.
3. **Air carries the light.** Volumetric fog lit by local omni and spot lights, rain, and steam make light visible in space.
4. **Everything moves a little.** Neon flicker, rain, steam vents, windows turning on and off, drifting drones.

## Palette

- Base: deep blue-black and desaturated teal for structures and ground.
- Neon accents: magenta, cyan, amber. Use at most two accents per building.
- Beacon: a single, distinct warm white-gold reserved for "explained". Do not use it anywhere else.
- Reopened floors: a distinct accent band (violet) that is not used for decoration.

## Texel density

- Aim for a consistent texel density across buildings (for example, 16 texels per world unit). Do not mix resolutions on one building.

## Camera

- Perspective camera, narrow FOV (about 15–20°), placed far away for a near-isometric diorama view.
- Orbit 360°, pan, zoom. Pitch clamped to 20–60°.
- Touch: one-finger pan, pinch zoom, two-finger rotate.
- Fly-to on building completion and on selection.

## Effects (CameraFrame)

- High tier: HDR bloom, volumetric fog with local lights, SSAO, color grading, vignette, TAA.
- Low tier: bloom, simple height fog or none, no SSAO, fewer particles, fewer lights.

## Readability

- The neon sign shows the thread title only, in a code-defined pixel font, truncated to fit.
- UI text overlays must stay readable over the city; use a dark translucent panel behind forms.
