# Technical Development

Nocity is developed with Kiro as the primary agent workspace. This document
records the development workflow, the verification loop, and the official tools
and skills used during the build.

## Spec-driven development

Kiro Specs turn each feature into three reviewed artifacts:

- `requirements.md` — user stories and acceptance criteria in EARS notation.
- `design.md` — architecture, data flow, correctness properties, and testing strategy.
- `tasks.md` — numbered implementation tasks with requirement references.

The workflow is requirements-first. A Feature Spec moves from requirements to
design to tasks, and implementation starts only after the task list is approved.
Bugfix Specs use `bugfix.md` with current, expected, and unchanged behavior.
Quick Specs are reserved for small, well-understood work.

Before design, requirements are checked for logical inconsistencies,
ambiguities, conflicting constraints, unstated assumptions, and missing edge
cases. The current specs live under `.kiro/specs/`.

During implementation, each task may be committed locally as a checkpoint. After
Kiro CLI verifies a batch, the checkpoints are squashed into one delivery commit
named for the spec and task range, for example:

```text
render-pipeline: tasks 5.3-5.8 - camera frame and fog
```

The delivery commit includes code, tests, `tasks.md`, and `tasks.meta.json`.
Kiro CLI runs the batch verification in headless spec mode: it reads the existing
implementation, runs the relevant tests, marks the tasks complete, and records
the result in the spec metadata. Verifying a batch once amortizes Kiro CLI
startup and context-loading cost, reducing token use and wall-clock time while
local checkpoints keep each task recoverable. The final squash keeps delivery
history focused on the verified increment.

## Steering

Always-on project context lives in `.kiro/steering/`:

| File | Purpose |
| --- | --- |
| `product.md` | Product direction, core loop, visual grammar, core promise |
| `tech.md` | Stack, rendering rules, storage, tests, deployment |
| `structure.md` | Repository layout, data flow, conventions |
| `visual-style.md` | Visual target, palette, camera, effects, readability |
| `workspace-workflow.md` | Chat and repository language, brainstorming workflow |
| `kiroween-2026.md` | Kiroween schedule, rules, and submission checklist |

`visual-style.md` loads only for `src/render/**`. Personal entrant details are
kept in a local-only steering file that is excluded from Git and is never copied
into tracked files.

## Hooks

Kiro Hooks automate repeatable checks:

| Hook | Trigger | Action |
| --- | --- | --- |
| `typecheck-on-save` | any `.ts` file saved | `npx tsc --noEmit` |
| `test-core-on-save` | any `src/core/**/*.ts` saved | `npx vitest run src/core` |
| `spec-sync-check` | a spec `requirements.md` saved | report drift and propose exact edits without writing to the spec or decision log |

Command hooks have a 120-second timeout. Tests always run once, never in watch
mode.

## Correctness and property-based testing

Property-based tests follow Kiro's Correctness conventions:

- Correctness properties are extracted from the EARS acceptance criteria during
  the design phase.
- Each property maps to one or more requirements.
- Each property is one test, using `fast-check` with at least 100 runs.
- Every test starts with a tag:

  ```ts
  // Feature: <spec-name>, Property <n>: <property text>
  ```

- A failure reports the smallest counterexample produced by shrinking.
- The fix may change the implementation, the test, or the requirement, but the
  three must stay consistent.

The `pbtResults` section in a spec's `tasks.meta.json` records property-test
execution status and timestamps. Property tests live next to the code as
`*.test.ts`.

## Toolchain

| Tool | Version | Role |
| --- | --- | --- |
| Node.js | 24+ | Runtime for Vite, tests, and scripts |
| Vite | 8 | Dev server and production build |
| TypeScript | 7 (strict) | Application and tooling types |
| PlayCanvas | 2.24 | WebGPU renderer with WebGL 2 fallback |
| Vitest | 5 | Unit, example, and property tests |
| fast-check | 4 | Property-based test generation and shrinking |
| Playwright | 1.65 | Benchmark runs and Shot_Set capture |
| Prettier | 3 | Code formatting |

### Formatting

Prettier is configured in `.prettierrc.json` with single quotes, a 120-column
print width, trailing commas, semicolons, and LF endings. `.prettierignore`
excludes generated output, benchmark results, documentation, fixtures, and
`.kiro/`.

Available commands:

```bash
npm run format        # write formatting
npm run format:check  # check formatting
```

Formatting is applied incrementally to edited files. A repository-wide format is
a separate mechanical change, made when it will not obscure feature work.

### Browser verification

Playwright CLI uses `.playwright/cli.config.json`:

- Chromium full build (`channel: "chromium"`), not the headless shell.
- WebGPU enabled with Vulkan flags, matching the benchmark browser.
- Reference viewport: 1366 × 768 at device scale factor 1.
- Isolated profile for repeatable checks.

Typical commands:

```bash
npx playwright cli open http://localhost:5173/nocity/
npx playwright cli eval "navigator.gpu ? 'webgpu' : 'no-webgpu'"
npx playwright cli console
npx playwright cli screenshot --filename=check.png
npx playwright cli close
```

### Benchmark and shots

```bash
npm run bench -- --quick
npm run shots
```

Benchmarks run the PlayCanvas release build unless `--url` points at an existing
server. Frame time is measured with vsync on. High tier targets a median of
16.7 ms and a p95 of 20 ms; Low tier targets a median GPU frame time of 10 ms.
Reports are written to `bench-results/`, which is not committed.

## MCP, Powers, and Agent Skills

Only official sources are used.

| Tool | Type | Official source | Used for |
| --- | --- | --- | --- |
| Context7 | MCP server | Upstash (`upstash/context7`) | Current library and framework documentation, including PlayCanvas, Vite, and Vitest |
| Exa | Kiro Power (`exa`) | Exa | Web research, graphics references, and external sources |
| PlayCanvas Skills | Agent Skills | `playcanvas/skills` | Engine conventions, app lifecycle, effects, lighting, draw calls, runtime inspection, pixel verification, examples, and shader chunks |
| Playwright CLI Skill | Agent Skill + CLI | Microsoft (`microsoft/playwright-cli`) | Browser automation, console inspection, and visual verification |

Context7 is configured as a Kiro MCP server in the user-level Kiro MCP
configuration. Exa is installed as the `exa` Kiro Power, so it is not added as a
separate MCP server. Both activate only when relevant to the task.

The official PlayCanvas skills used by the project are:

- `apply-conventions`
- `build-app`
- `add-effects`
- `light-scene`
- `reduce-draw-calls`
- `inspect-runtime`
- `verify-pixels`
- `find-examples`
- `override-shader-chunks`

They live under `.kiro/skills/` and load on demand from their descriptions.
The official Playwright CLI skill lives alongside them.

No unofficial WebGPU skill, community skill pack, or unvetted MCP server is used.
The project does not use image generation, runtime network calls, or pre-rendered
art.

### How the tools support the spec phases

| Phase | Primary support |
| --- | --- |
| Requirements | Exa for research and source discovery; Context7 for library constraints |
| Design | Context7 for API behavior; PlayCanvas skills for engine patterns |
| Tasks | Repository conventions and requirement mapping |
| Implementation | PlayCanvas skills, TypeScript strict mode, Vitest, fast-check |
| Verification | Playwright CLI, `verify-pixels`, benchmark reports, Shot_Set |
| Change management | `docs/decisions.md` and spec reconciliation |

## Verification checklist

Before a task is considered complete:

```bash
npx tsc --noEmit
npx vitest run
npm run build
```

For rendering work, also run the smallest relevant benchmark or Shot_Set and
inspect the result. For `src/core` changes, run `npx vitest run src/core` and
keep every property test passing.

## Repository rules

- `src/core` is pure TypeScript: no DOM, PlayCanvas, IndexedDB, `Date.now()`, or
  `Math.random()`. Randomness comes from the seeded PRNG.
- Data flows one way: Markdown → parser → reducer → lot resolver → descriptor →
  building kit → renderer.
- No backend, no runtime network calls, no API keys, no image generation.
- Keep dependencies minimal; ask before adding a runtime dependency.
- Tests live next to the code as `*.test.ts`.
- All repository artifacts are written in English. Chat with the owner is in
  Indonesian.
- `.kiro/` is tracked. Personal steering files stay excluded from Git.

## Project records

Development records live alongside the code:

- `.kiro/specs/` — requirements, design, tasks, and task metadata.
- `.kiro/steering/` — project context and conventions.
- `.kiro/hooks/` — automated typecheck, core tests, and spec sync.
- `.kiro/skills/` — the official Agent Skills used during development.
- `docs/decisions.md` — product and technical decisions with reasons.
- `docs/research/` — benchmark reports and visual comparisons.
- `tasks.meta.json` — property-test results and task execution metadata.
