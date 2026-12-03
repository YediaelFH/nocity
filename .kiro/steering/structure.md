---
inclusion: always
---

# Repository structure

## Production data flow

Keep dependencies one way. Knowledge history and lot allocation supply data to a deterministic building assembly; the renderer turns assembly output into visuals. The descriptor-to-box path below describes the legacy spike and is not a required production format. Ordinary visual improvements must not require changes to knowledge data, lot allocation, or the growth behavior.

```
.kiro/
  steering/        Always-on context for Kiro
  specs/           One folder per feature spec
  hooks/           Automated checks
docs/
  decisions.md     Decision log: date, decision, reason
  implementation-plan.md
src/
  core/            Pure logic: parser, serializer, thread reducer, lot resolver,
                   building descriptor generator, recommendations
    kit/           Building kit: legacy archetype and decoration modules that return box lists (spike reference; not a production requirement)
  render/          PlayCanvas code: scene, camera, materials, textures, building builder
  storage/         IndexedDB, import, export
  ui/              DOM overlays: home, capture, building panel, settings
  main.ts          Wiring
samples/           English fixture notes (.md) used by tests and "Load sample city"
  demo/            Files used in the demo video import scene
```

## Conventions

- Data flows one way: Markdown strings → parser → reducer → lot resolver → building assembly → renderer. The descriptor-generator and building-kit stages are the legacy spike path (see "Production data flow"); production assembly follows the approved city-renderer contract.
- `src/render` and `src/ui` may import from `src/core`. `src/core` never imports from them.
- Tests live next to the code as `*.test.ts`.
- During implementation, each spec task may be committed locally as a checkpoint. After Kiro CLI verifies a batch, squash the checkpoints into one delivery commit named for the spec and task range, for example `render-pipeline: tasks 5.3-5.8 - <summary>`. The delivery commit includes code, tests, `tasks.md`, and `tasks.meta.json`.
- When the owner changes their mind, update the spec's `requirements.md` first, then reconcile `design.md` and `tasks.md`, then add an entry to `docs/decisions.md`.
