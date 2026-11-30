# Nocity

**Notes that build a city.** Every question, opinion, or idea you write becomes a building in a neon night city. Each time you come back to it, the building gains a floor. When you can finally explain it, its rooftop beacon lights up.

Your notes are plain Markdown files, and a real-time game engine (PlayCanvas) rebuilds the whole city from them. Import the same files on any device, in any order, and you get the same city. Nocity is an entry in the **Frankenstein** category of Kiroween 2026.

> Status: in development. Setup instructions, the live demo link, and screenshots will be added as the build progresses.

## Planned stack

- Vite + TypeScript
- PlayCanvas engine (WebGPU with WebGL 2 fallback), code only, no editor
- Local-first storage in IndexedDB, with Markdown export and import
- Vitest and fast-check for tests

## Built with Kiro

This repository keeps its Kiro artifacts in [`.kiro/`](.kiro): steering files, specs, and hooks. The decision log is in [`docs/decisions.md`](docs/decisions.md) and the implementation plan is in [`docs/implementation-plan.md`](docs/implementation-plan.md).

## License

[MIT](LICENSE)
