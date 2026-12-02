# Implementation plan: Nocity

Deadline: Devpost submission before **Saturday, December 5, 2026, 05:00 WIB**. Target: submit on the evening of December 4.

Product context lives in [`.kiro/steering/product.md`](../.kiro/steering/product.md). Decisions and their reasons live in [`decisions.md`](decisions.md).

## Hackathon roadmap

The [approved direction](decisions.md#playable-city-reassessment) and [reassessment evidence](research/fundamental-reassessment.md) replace the old delivery order. This is a release plan, not an executable Kiro spec. Open or revise one spec only when its feature is ready. Review requirements, design, and tasks separately, then implement and verify. The remaining `render-pipeline` batch is paused.

### Functional PKM

1. **First Feature Spec candidate: `thought-capture`.** From the primary app page, capture and save a thought as local Markdown, then find and read it after reload. Prove this from a fresh browser without a completed 3D renderer. Minimal persistence and a way to find the note are part of the capability; import/export, continuation, explanation, reopening, and architectural growth are not.
2. **Next capabilities:** build on stored Markdown to support returning to and developing a thread, including dated history and independent explain/reopen status. Then prove transfer of Markdown and a non-conflicting round trip. Agree on the handling of unsafe imports before exposing that path; the [historical conflict and reopen findings](research/fundamental-reassessment.md#verified-findings) must not be mistaken for solved legacy issues.

### Cohesive opening place

Build one place that feels inhabited before it contains a note. Give it a recognizable route and landmark, a meaningful side or rear space, and a readable overview. Integrated near views keep those same spatial relationships. **Dependency:** the functional note flow comes first; this work should not wait for the full asset catalog or advanced effects.

### Two architectural growth models

Integrate café and apartment in that same place. Both start as complete, recognizable buildings. Prove one meaningful physical change per family without moving the building's entrance, neighbors, or surrounding landmarks. Knowledge history remains complete independently of physical growth. **Dependency:** the shared scene and thread-action contract; review the [proposed mechanisms](research/fundamental-reassessment.md#proposed-decisions--not-approved) only when their feature is ready.

### Integrated playtest

**Release integration target, not a spec:** a fresh visitor can first enjoy an empty place, capture and return to a thought, develop or reopen it, and restore a non-conflicting Markdown export. An explicit sample route should let a judge experience both growth models without writing many notes. Use one URL, normal controls, and one environment. No developer-only route or narration.

**Minimum shippable quality:** plausible proportions, distinct family silhouettes, coherent sides and roof, an oblique café close-up with visible interior depth, and an orbit that does not pass through neighbors. Use Playwright CLI on the same scene from overview, street, front, side, rear, roof, and near angles, under neutral and warm light. Review empty, initial, and grown states with the owner before expanding asset production. Build success and geometry tests do not approve art.

Keep correctness checks in the owning specs: deterministic history and import outcomes in the note features, and stable anchors and bounded repeatable assembly in architectural growth. The integrated playtest complements those tests; it does not replace them.

### Release and submission

Exercise the public release from a fresh logged-out browser, verify the standalone core flow and WebGL 2 fallback, and measure load time, orbit frame pacing, and growth hitches on the reference laptop. Keep the legacy High target (16.7 ms median / 20 ms p95) as a comparison and report gaps, not as a claim about the new scene. Prepare the playable link, repository/license, disclosures, and public video under three minutes. Target the evening of December 4; the Devpost deadline remains December 5 at 05:00 WIB.

**Cut order:** trim automatic weather, expensive effects, decorative breadth, extra interior detail, and recommendations beyond basic note retrieval before cutting core PKM, Markdown round trip, the two recognizable growth examples, or independent playtest. Add enhancements only after the release path is ready. Long-term North Star fidelity, more families, branching growth, and walkable interiors are not release gates.

## Historical plan before the reassessment

The following architecture sketch, milestones, deadlines, and cut order document the earlier plan. Reuse components and evidence where appropriate; do not treat this section as the active backlog.

## Architecture

```mermaid
flowchart LR
  UI[Capture & building panel UI] -->|new entry| SER[Serializer]
  SER --> MD[(IndexedDB: raw .md strings)]
  FILES[.md / .zip files] <-->|import / export| MD
  MD --> PARSE[Parser]
  PARSE --> REDUCE[Thread reducer]
  REDUCE --> LOTS[Lot resolver]
  LOTS --> GEN[Seeded building generator]
  GEN --> DESC[Building descriptors]
  DESC --> R[PlayCanvas renderer + diff animator]
```

## Entry file format

```markdown
---
id: 2026-11-30-k3f9
thread: 2026-11-30-k3f9
event: start            # start | continue | explained | reopen
kind: question          # question | opinion | idea (start only, optional)
title: Orders up, revenue down
district: Work
lot: [3, -2]            # start only; tile coordinates
created: 2026-11-30T19:42:00+07:00
---
I don't get why orders went up but revenue went down.

## What's your best guess right now?
Maybe the discount campaign.
```

- Thread state is reduced from entries sorted by (`created`, `id`):
  - `floors` = number of entries, capped for rendering.
  - `beacon` = state set by the last `explained` or `reopen` event.
  - `reopenedFloors` = indices of `reopen` entries.
  - `waiting` = true when entries exist but the start entry is missing.
- The descriptor is a pure function of (thread id, floors, reopened indices, beacon, title, district). It includes an `archetype` and a `decorSeed` for the building kit (decision #27).
- The building kit turns a descriptor into a list of boxes. The renderer merges them into a few meshes per building (decision #29).
- Lot resolver:
  - An existing `lot` is kept unless two threads claim the same tile. The thread whose start entry is earliest keeps the tile (ties by smaller `thread` id); the other moves to the nearest free tile in a fixed spiral order (decisions #19, #22).
  - New threads get the nearest free tile next to their district, or the next free district area on a spiral for a new district. The chosen lot is written into the file.

## Kiro artifacts

- **Steering:** `product.md`, `tech.md`, `structure.md`, `visual-style.md`, `kiroween-2026.md`, `workspace-workflow.md`.
- **Specs:** `city-model`, `building-kit`, `city-renderer`, `storage-import-export`, `thought-capture`, `thread-actions`, `home-recommendation`, `environment`.
- **Hooks:**
  - `test-core-on-save`: on save in `src/core/`, run `npx vitest run src/core`.
  - `typecheck-on-save`: on save of `.ts` files, run `npx tsc --noEmit`.
  - `spec-sync-check`: on save of any `requirements.md`, ask the agent to reconcile `design.md` and `tasks.md`.

## Tasks

### Task 1: Repository bootstrap, steering, and public GitHub repo
- Public repo `YediaelFH/nocity`, MIT license, README stub, `.gitignore` (never ignoring `.kiro/`), steering files, decision log, this plan.
- Personal entrant details stay in a local-only steering file excluded with `.git/info/exclude`.
- **Done when:** the public repo shows the README, the MIT license in About, and `.kiro/steering/`.

### Task 2: App skeleton, test harness, hooks, and live deploy
- Vite + vanilla TypeScript; install `playcanvas`, `vitest`, `fast-check`, `yaml`, `fflate`, `idb-keyval`.
- Full-window canvas, WebGPU device with WebGL 2 fallback, `maxPixelRatio` ≤ 2.
- Narrow-FOV perspective camera, dark ground plane, one box.
- GitHub Actions: install, test, build, deploy to Pages (`base: '/nocity/'`).
- The three hooks and one trivial test in `src/core`.
- **Done when:** the live Pages URL shows the scene on laptop and phone and the Actions run is green.

### Task 3: City model core (spec `city-model`) with property-based tests
- Feature Spec (Requirements-First) with EARS acceptance criteria; run Analyze Requirements.
- `parseEntry`, `serializeEntry`, `reduceThreads`, `resolveLots`, `generateDescriptor` (seeded mulberry32 from a hash of `id`).
- `samples/` with about 10 English fixture notes across 3 districts, covering continue, explained, and reopen.
- fast-check properties:
  - P1 parse/serialize round-trip.
  - P2 input order does not change descriptors.
  - P3 duplicate files are idempotent.
  - P4 adding an entry changes only its own thread, and no other lot moves.
  - P5 body text changes do not change shape fields.
  - P6 an orphan follow-up stays `waiting` and attaches when its parent arrives.
  - P7 lot conflicts resolve the same way regardless of order.
- **Done when:** `npm test` passes. Deliberately breaking the lot resolver shows a shrunk counterexample, which is recorded in `decisions.md` for the write-up.

### Task 4: Visual spike, one cozy city block (done with an exception, decision #36)
- **Outcome:** built and measured; results in `docs/visual-spike/README.md`. The owner likes the graphics. The frame rate fell short (High 45–56 fps on the reference laptop), so the owner's review of mood, layout, and beacon moves to Task 4c, after Task 4b. The phone criterion is dropped for now.
- A spike, not a spec: explore freely, then record the results. The parts that work become the `city-renderer` and `environment` specs and the `building-kit` updates listed under decision #34.
- One district block laid out as in `visual-style.md` "City layout": rows of 4–6 kit buildings (`buildBlueprint` and `boxesToEntity`) side by side, every facade facing a street or the wide central lane, and one empty lot shown as a small park (decision #33).
- Life where the camera looks: roofs, balconies, terraces, and ground-floor fronts. Windows show code-drawn pixel interiors (shelves, lamps, curtains, plants) behind recessed panes.
- Code-drawn canvas pixel textures (plaster, brick, wood, roof tiles, paving, striped fabric) with nearest filtering; warm emissive windows that turn on and off by time of day; one title sign per building in a code-defined pixel font. No decorative neon (decision #32).
- Lanterns on strings across the lane, wall lamps, and street lamps as local lights.
- `CameraFrame`: bloom, volumetric fog with local lights, grading, vignette. Soft neon pulse, glossy street when wet (fake reflections under lamps if real ones are costly).
- Four time-of-day presets (Morning, Midday, Dusk, Night) and two weather presets (Clear, Rain), switchable from a debug control, with a 10-second blend.
- The beacon as a rooftop lantern with a vertical beam, shown at every time of day (decision #28).
- Camera: orbit, pan, zoom, touch gestures. Pitch 20–60° when far, down to about 10° when close. More small details appear when zoomed in. Tapping a building flies to a balcony-height view of its facade.
- High/Low toggle and FPS readout.
- The `?gallery` page uses the spike's lighting, so modules are reviewed in their real look (decision #30).
- Results in `docs/visual-spike/README.md`: what worked, what did not, FPS numbers on laptop and phone, and screenshots of each time of day in `docs/visual-spike/`.
- **Go when:** the owner approves the mood, the layout, and the beacon, laptop High ≥ 50 fps, owner's phone Low ≥ 30 fps. If no-go, drop volumetric fog on Low or fall back to height fog plus bloom, and log the decision.
### Task 4b: Render pipeline foundation (spec `render-pipeline`)
- Feature Spec for the shared stage: quality tiers, frame budget, lighting budget, shadows, ambient occlusion, fog and weather effects, post-processing, texture and mesh efficiency, and a repeatable benchmark (decision #36).
- Requirements first. The design phase follows `docs/research/graphics-plan.md`: web research, prototypes on a lab page, and measurements.
- **Done when:** the High tier holds 60 fps on the reference laptop (decision #36) in every benchmark view, the visual checklist passes on the fixed shot set, and the benchmark runs from the repository.

### Task 4c: Mood, layout, and beacon review
- With the Task 4b pipeline in place, the owner reviews and, if needed, explores mood, layout (decision #33), and the beacon (decision #28).
- **Done when:** the owner confirms or replaces #28 and #33 in `docs/decisions.md`.

### Task 4a: Building kit contract (spec `building-kit`)
- Feature Spec for `src/core/kit/`: box and material types, the archetype and decoration module interfaces, per-floor decoration seeding, budgets, and the fallback for archetypes without a module.
- `city-model` task 13: `archetype` and `decorSeed` in descriptors (decision #27).
- Property tests that every module must pass: same seed gives the same boxes, boxes stay inside the lot, adding a floor leaves lower floors unchanged, and the box count stays under budget.
- One reference archetype and a few reference decorations.
- A `?gallery` page that shows every archetype at 1, 4, and 12 floors.
- **Done when:** the gallery renders the reference archetype, and the kit tests pass for every module in the folder.
- Decoration modules are added against this contract in parallel with Task 4. After Task 4, the shophouse reference is raised to the target level of detail; the other archetype modules follow it, in parallel with Tasks 5–9. One commit per module task.

### Task 5: City renderer from descriptors (spec `city-renderer`)
- `BuildingBuilder` from descriptors through the building kit, with each building's boxes merged into a few meshes: scaffold look at 1 floor, stacked floors, violet reopened floors, beacon on/off, truncated title sign.
- District ground plates with labels.
- Scene diff keyed by thread id; changed buildings animate (floor rises, beacon ignites). Camera fly-to helper.
- **Done when:** the live URL renders the sample city from Markdown fixtures and reloading gives an identical city.

### Task 6: Storage, import/export, and settings (spec `storage-import-export`)
- Raw Markdown in IndexedDB keyed by entry `id`; the city is always rebuilt from the store.
- Import `.md` (multiple) and `.zip`, reporting imported and skipped counts. Export `nocity-notes-YYYY-MM-DD.zip`.
- Settings: Load sample city (clearly labeled), Clear data (with confirmation), quality toggle.
- **Done when:** export → clear → import restores the identical city, and importing a single `explained` follow-up lights the beacon on an existing building without moving anything.

### Task 7: Thought capture flow (spec `thought-capture`)
- Sentence-starter chips, textarea, editable auto-suggested title, district chips (default "Loose thoughts"), Save.
- Save writes a start entry with a resolved lot; the scaffold appears and the camera flies to it.
- Optional kind question and kind-specific prompt appended to the same entry.
- Mobile: city on top, form below, keyboard never hides the form. Desktop: side by side.
- **Done when:** on a phone, a thought is captured in under 30 seconds and a scaffold rises.

### Task 8: Building panel and thread actions (spec `thread-actions`)
- Tap (raycast) opens a panel with title, district, and dated history.
- Continue, I can explain this now (1–2 sentences required), Reopen ("What made you doubt it?"). Each writes a new entry and triggers the diff animation.
- **Done when:** continue → explain → reopen works on one building, and the building never shrinks.

### Task 9: Home screen and recommendations (spec `home-recommendation`)
- Pure `recommend(threads)`: the pick is the most recently active open thread; two alternatives; a "Why this?" string; an empty city shows sentence starters directly.
- Tapping the pick flies to the building and opens Continue.
- **Done when:** a sample city shows a pick card with a reason that leads straight into Continue.

### Task 9a: Time of day and weather (spec `environment`)
- Time of day follows the device clock by default; Settings offer Auto, Morning, Midday, Dusk, and Night (decision #25).
- Weather changes automatically and slowly; Settings offer Auto, Clear, Rain, and Fog (decision #26). Fog is added to the two spike presets.
- Weather presets layer on top of time-of-day presets, and every change blends over about 10 seconds.
- **Done when:** the city blends between all four times of day and all three weather states, and a manual choice survives a reload.

### Task 10: Mobile, performance, and accessibility polish
- Automatic quality tier with manual override; capped lights on Low.
- Loading screen, `prefers-reduced-motion`, readable sizes, focus states, keyboard support.
- Manual checklist in `docs/qa-checklist.md`.

### Task 11 (stretch, only if ahead by December 4 midday): "Work on this" focus screen
- Thread question pinned, optional 25-minute timer, one textarea. Finishing saves a `continue` entry. Typing is never cut off when time runs out.

### Task 12: Submission package
- README with live URL, setup, how to try it, architecture, license.
- `docs/kiro-usage.md` with concrete evidence: the property counterexample, hook files, a spec change from a change of mind, any Bugfix Specs.
- Demo video under 3 minutes, public on YouTube:
  1. 10-second capture.
  2. Return, continue, explain, beacon lights.
  3. Empty session: import one note, then one follow-up, beacon lights.
  4. Export, clear, import: same city.
  5. Visual flyover.
- Devpost text in English, Frankenstein category. Personal bonus details only in the Devpost form.
- Verify the live URL in a fresh logged-out browser and confirm "Submitted" status.

## Schedule (WIB)

| Day | Tasks |
| --- | --- |
| Nov 30 (tonight) | Task 1, Task 2 |
| Dec 1 | Task 3 (done), Task 4a (done), Task 4 (timeboxed), decoration modules |
| Dec 2 | Detailed shophouse reference, Task 5, Task 6, archetype modules |
| Dec 3 | Task 7, Task 8, Task 9, archetype and decoration modules |
| Dec 4 | Task 9a, Task 10, Task 11 if ahead, Task 12, submit by evening |

## Cut order if behind

1. Task 11.
2. Automatic weather changes and the Fog state (keep one fixed weather).
3. Rain and volumetric fog on the Low tier.
4. Time of day reduced to Midday and Night.
5. Kind-specific prompts (replace with one generic prompt).
6. Archetypes reduced from six modules to three (shophouse, apartment, cafe); the others fall back. Fewer decoration modules.
7. Recommendation alternatives (keep only the pick).
8. Zip import (keep multiple `.md` import).

Never cut: the Task 3 properties, the Task 6 round-trip demo, and Task 12.
