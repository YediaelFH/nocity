# Nocity

**Notes that build a city.** Every question, opinion, or idea you write becomes a building in a cozy neon city that moves from morning to night. Each time you come back to it, the building gains a floor. When you can finally explain it, its rooftop beacon lights up.

Your notes are plain Markdown files, and a real-time game engine (PlayCanvas) rebuilds the whole city from them. Import the same files on any device, in any order, and you get the same city. Nocity is an entry in the **Frankenstein** category of Kiroween 2026.

> Status: in development. Live build: <https://yediaelfh.github.io/nocity/>

## Stack

- Vite + TypeScript (strict), vanilla DOM
- PlayCanvas engine (WebGPU with WebGL 2 fallback), code only, no editor
- Local-first storage in IndexedDB, with Markdown export and import
- Vitest and fast-check for tests

## Run locally

Requires Node.js 24 or newer.

```bash
npm install
npm run dev      # start the dev server
npm test         # run unit and property tests once
npm run build    # typecheck and build into dist/
```

Every push to `main` runs the tests, builds the app, and deploys it to GitHub Pages through [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

## Built with Kiro

This repository keeps its Kiro artifacts in [`.kiro/`](.kiro): steering files, specs, and hooks. The decision log is in [`docs/decisions.md`](docs/decisions.md) and the implementation plan is in [`docs/implementation-plan.md`](docs/implementation-plan.md). The development workflow, verification loop, and tooling are documented in [`docs/technical-development.md`](docs/technical-development.md).

## License

[MIT](LICENSE)
