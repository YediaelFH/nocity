---
inclusion: always
---

# Tech stack and conventions

## Current production scope

Use the PlayCanvas npm engine, not the PlayCanvas Editor. Retain WebGPU with WebGL 2 fallback, pure TypeScript in `src/core`, and local Markdown as the source of truth.

- Start with programmatically authored modular assets. The old browser-generated-only rule describes the spike; it does not forbid offline-authored or licensed assets packed with the app. This does not authorize image generation, remote asset service dependencies, or new runtime dependencies.
- The exact narrow-FOV spike preset and legacy effect settings are not production constraints. The old `render-pipeline` batch stays paused; measure the new scene before adopting more of its techniques.

## Stack

- **Build:** Vite, TypeScript in strict mode, vanilla DOM (no UI framework).
- **Rendering:** `playcanvas` npm package, code only. Never use the PlayCanvas Editor.
  - Create the device with WebGPU preferred and WebGL 2 as fallback. Cap `maxPixelRatio` at 2.
  - Post-processing uses `CameraFrame` only. Legacy script post effects are deprecated.
  - Volumetric fog requires a perspective camera. Use a narrow FOV (about 15–20°) placed far away for a near-isometric look.
- **Storage:** IndexedDB via `idb-keyval`. Raw Markdown strings are the source of truth.
- **Parsing:** `yaml` for front matter.
- **Zip:** `fflate`.
- **Tests:** Vitest and fast-check. Run with `npx vitest run` (never watch mode in agent sessions).
- **Deploy:** GitHub Actions to GitHub Pages, Vite `base: '/nocity/'`.

## Rules

- `src/core` is pure TypeScript: no DOM, no PlayCanvas, no IndexedDB, no `Date.now()` or `Math.random()`. All randomness comes from a seeded PRNG (hash of the thread `id` fed to mulberry32).
- Every change to `src/core` keeps all property tests passing.
- No backend, no network calls at runtime, no API keys.
- No image generation. Programmatically authored modular assets remain the default; offline-authored or licensed assets are allowed as "Current production scope" describes. The spike-era rule was code-drawn textures and code-built geometry only.
- Keep dependencies minimal. Ask before adding a new runtime dependency.
- All repository artifacts are written in English.
