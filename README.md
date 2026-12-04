# Nocity

**Notes that build a city.** Save a thought and it becomes a building in a neighborhood you can explore. Select the building to read the thought again. Café and apartment are the two note-building families.

Thoughts are stored as plain Markdown records in the browser. The PlayCanvas scene is rebuilt from those records when you return. This is Nocity's **Frankenstein** entry for Kiroween 2026.

> Status: in development. Live build: <https://yediaelfh.github.io/nocity/>

## Stack

- Vite + TypeScript (strict), vanilla DOM
- PlayCanvas engine (WebGPU with WebGL 2 fallback), code only, no editor
- Local-first Markdown storage in IndexedDB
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

Project code: [MIT](LICENSE). See [third-party assets](docs/third-party-assets.md) for the license and sources of the bundled preview models.
