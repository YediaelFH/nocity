---
inclusion: always
---

# Repository structure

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
    kit/           Building kit: archetype and decoration modules that return box lists
  render/          PlayCanvas code: scene, camera, materials, textures, building builder
  storage/         IndexedDB, import, export
  ui/              DOM overlays: home, capture, building panel, settings
  main.ts          Wiring
samples/           English fixture notes (.md) used by tests and "Load sample city"
  demo/            Files used in the demo video import scene
```

## Conventions

- Data flows one way: Markdown strings → parser → reducer → lot resolver → descriptor generator → building kit → renderer.
- `src/render` and `src/ui` may import from `src/core`. `src/core` never imports from them.
- Tests live next to the code as `*.test.ts`.
- One commit per spec task, with a message that names the spec and task.
- When the owner changes their mind, update the spec's `requirements.md` first, then reconcile `design.md` and `tasks.md`, then add an entry to `docs/decisions.md`.
