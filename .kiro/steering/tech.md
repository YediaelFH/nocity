---
inclusion: always
---

# Tech stack and conventions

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
- No image generation and no pre-rendered art. All textures are drawn in code onto canvas; all geometry is built in code.
- Keep dependencies minimal. Ask before adding a new runtime dependency.
- All repository artifacts are written in English.
