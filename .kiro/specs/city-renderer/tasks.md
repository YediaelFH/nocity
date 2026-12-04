# Implementation Plan: City Renderer

## Overview

Prove the neighborhood layout first, including its canal, elevated railway, and larger-city perimeter, then use the legacy café probe to inform the owner's A/B decision. Only the approved assembly path proceeds to the café proof and the two complete initial forms. After the architecture review, finish the store/backfill task before starting the Save/placement/scene task: both touch the note and storage boundaries. Finish camera clearance and verify the actual primary-page neighborhood.

Conventions for every task:

- Keep `reduceThreads` and `resolveLots` unchanged. Use strict TypeScript and keep the design's pure functions independent of browser and engine APIs.
- Run one Vitest `fast-check` test per property with at least 100 runs, tagged `// Feature: city-renderer, Property N: <property text>`. Run browser checks separately from the default Vitest suite.
- The blockout masses and assembly proof are review-only. Do not add user-facing growth, thread actions, walkable interiors, additional knowledge-building families, weather combinations, full North Star fidelity, multi-district import, or streaming.
- For each visual gate, record the owner's decision and link the reviewed evidence from `docs/city-renderer/reviews/<gate>/review.md` to files tracked in the repository. Keep raw runs under ignored `bench-results/`; archive the reviewed shots in `shots/` with `shots.manifest.json` beside the review record. A build, screenshot set, or geometry test does not substitute for owner approval.

## Tasks

- [x] 1. Build the spatial blockout and review views
  - [x] 1.1 Lay out one neighborhood with empty and occupied site layers
    - Compose the primary route, landmark, focal point, secondary route or service space, continuous sidewalk and frontages. Give the ambient masses distinct forms and apparent uses, with foreground, middle ground, and background in the reviewed views.
    - Map every signed resolved lot to a site using the 4 × 4 opening and extension templates; preserve facing, approach and the public network. Show a representative extension seam and empty sites that already belong to the place.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.7_
  - [x] 1.2 Capture the spatial feasibility comparison
    - Put manually authored café initial, café grown horizontal, apartment initial, and apartment grown vertical on distinct sites in the same scene. Compare initial and grown envelopes and entrance alignment. Hide all four for the zero-note shots.
    - Capture matched overview, street, and oblique side/rear or high views in neutral and warm light, including the lot overlay and a reserved site with its sidewalk and adjacent ambient frontage. Do not use these masses as an assembly proof or connect them to notes.
    - _Requirements: 1.1, 1.4, 1.6, 6.1_
  - [x] 1.3 Revise the blockout composition for the review gate
    - Replace the staged perimeter: continue the composed place into a larger city on the west, north, and south, and keep the east extension seam aligned. A canal with embankments, towpath, planting, and a bridge runs along the east edge; an elevated railway with piers, deck, rails, and a static train silhouette runs behind the north frontage. Both stay outside every reservable envelope and imply no simulation or ridership.
    - Treat public space as a few composed rooms: a fountain plaza, a market or café terrace, a planted pocket park, and a canal-side promenade. Share paving and planting across empty sites inside a room, remove repeated furniture rows, and keep only a few distinct empty treatments.
    - Make ambient architecture read as a continuous but varied city edge through massing, height, roof, frontage, and apparent use rather than isolated pavilions. Preserve the reserved-site mapping, footprints, facings, entrances, sidewalks, routes, and the four manual comparison masses.
    - Recapture the matched overview, street, lane, reserved-site, seam, site, comparison-street, and comparison-overlay poses in neutral and warm light, and add matched canal, railway, and perimeter views. Preserve the first review set as superseded evidence. Typecheck, tests, property tests, and the build must pass.
    - _Requirements: 1.2, 1.3, 1.4, 1.6, 1.7, 1.8_

- [x] 2. Checkpoint: obtain approval of the revised blockout
  - Review the zero-note walkthrough, four manual fits, route legibility, site treatments, depth, the extension seam, the canal, the elevated railway, and the larger-city perimeter. Record approval or requested changes in `docs/city-renderer/reviews/01-blockout/review.md`, with the reviewed shots and manifest.
  - Stop here until the blockout is approved. Do not start the contract probe before approval.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 6.1, 6.6_

- [x] 3. Probe contract feasibility through the legacy café path
  - [x] 3.1 Build and run the review-only fixture through `buildBlueprint`
    - Use the approved café site and deliberately register the café probe so it cannot pass through a fallback archetype. Try to express horizontal change using the existing descriptor, ground, upper floor, roof and slot path. Keep identity, lot, facing, entrance, title, seed, and the thread-state snapshot fixed. Do not substitute a separately staged mesh.
    - Repeat inputs and capture matched initial/changed poses with and without decoration. Record bounds, roof elevation, access, anchors, state, and negative results.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 6.2_
  - [x] 3.2 Prepare the decision evidence
    - Record fake floor counts, unintended café height, decoration masking structural mismatch, and special cases spreading across layers. Evaluate A (reuse under truthful inputs) and B (minimal boundary with two family assemblers) against `design.md`. If relevant, show B's boundary sketch and affected surfaces as decision evidence, not an implemented proof.
    - _Requirements: 4.1, 4.2, 4.3, 6.2_

- [x] 4. Checkpoint: obtain and record the owner's A/B decision
  - Present the probe and both options. Record the owner's decision and the matched evidence in `docs/city-renderer/reviews/02-contract-feasibility/review.md`. Stop before production contract work until the owner chooses a path. If neither is supportable, retain the evidence and stop rather than expanding scope.
  - After the evidence is available and the owner has chosen A or B, append the decision, its rationale, and links to the tracked evidence in `docs/decisions.md`. Do not add a decision entry while the choice is pending.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 6.2, 6.6_

- [x] 5. Implement only the approved assembly path and complete the café proof
  - [x] 5.1 Produce comparable initial and changed outputs through the approved contract
    - Reuse the legacy path only if A was approved; if B was approved, use the agreed minimal boundary and family-specific assemblers. Keep the changed café input review-only and separate from stored notes, thread state, or user controls.
    - Demonstrate the actual horizontal architectural change in the same approved site, preserving identity, family, position, facing, entrance, access, neighboring entrances, and landmarks. Hold history, reopen events, and explicit explanation status constant.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 6.2_
  - [x] 5.2 Test the approved assembly proof
    - Exercise `assembleProofData` only after Task 4. Compare repeat outputs and the unchanged thread-state snapshot using the approved contract, not just the legacy decision fixture.
    - **Property 5: Architectural proof does not change knowledge**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4**

- [x] 6. Checkpoint: close the feasibility review with actual proof
  - Attach the approved-path comparison and invariant evidence to the feasibility record. Obtain owner acceptance before starting final asset work; if B was selected after a failed legacy probe, present the working B comparison before closing the same gate.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 6.2, 6.6_

- [ ] 7. Build the complete café and apartment initial forms and final ambient architecture
  - Use deterministic family/shape inputs and the approved assembly path. Distinguish café and apartment by silhouette and use; resolve the front, side, rear, roof, and sidewalk entrance of each. Show shallow depth through the café frontage opening at an oblique near angle.
  - Bring the approved ambient blockout masses to final quality. Vary their forms, frontages, and apparent uses beyond recoloring or decoration. Use coherent materials and public-space details to connect those frontages to the primary and secondary routes and reinforce the landmark without obscuring it.
  - Use a shared material vocabulary and neutral and warm review lights. Do not rank buildings by note status through size, brightness, or ornament; keep ambient lighting and decoration independent of notes.
  - _Requirements: 1.2, 1.3, 1.6, 2.1, 2.4, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 8. Checkpoint: review initial architecture and materials in context
  - Show both assembled initial forms in the neighborhood under both lights. Review approaches, all major surfaces, and café depth; record the owner's decision and evidence in `docs/city-renderer/reviews/03-architecture-material/review.md`.
  - In the same review, assess the final ambient architecture from overview and street in both lights: distinct forms, frontages and apparent uses, coherent materials, and public-space details that support the routes and landmark. Check that ambient and knowledge buildings belong to the same place without using scale or brightness as a thread cue. Record ambient fitness in the architecture and materials decision.
  - _Requirements: 1.2, 1.3, 1.6, 2.1, 2.4, 3.1, 3.2, 3.3, 3.5, 6.3, 6.6_

- [x] 9. Implement the store transaction boundary and lot backfill
  - [x] 9.1 Extend the raw Markdown store adapter in `src/storage/markdownStore.ts`
    - Use one IndexedDB `readwrite` transaction for the read, synchronous plan, and write requests. Use IndexedDB serialization across tabs, not an in-memory lock or external awaits inside the transaction. Keep `add` insert-only. Make `replace(id, expectedRaw, newRaw)` reject a missing or changed value and resolve replacement success only after the transaction commits.
    - _Requirements: 2.7, 2.8_
  - [x] 9.2 Extend `RawMarkdownStore` and plan and apply byte-preserving lot backfill in the note operations
    - Add the transaction API to `RawMarkdownStore` in `src/notes.ts` and update every implementation, including the in-memory test store.
    - Use the full validated snapshot and unchanged resolver. Patch only the raw `lot` line or empty value span for every missing-lot start of each thread. Preserve all other text byte-for-byte and verify that resolved assignments are unchanged. Do not parse and serialize existing user records.
    - Compare each valid start to its thread's resolved lot. Report explicit claims colliding across threads or disagreeing within a thread. Do not rewrite explicit claims or report a clean backfill when conflicts remain. Keep the resolver-backed snapshot available without substituting raw conflicting claims.
    - Gate the first Save and note-derived scene on the committed backfill. Abort atomically on failure, retry from a fresh snapshot, and leave reruns with no missing lots write-free. Keep this task limited to store/backfill; do not wire live allocation or the scene diff.
    - _Requirements: 2.7, 2.8_
  - [x] 9.3 Add focused backfill and adapter tests
    - Test interrupted backfill and retry, idempotence, stale or absent raw values on `replace`, and commit-only publication. Test byte preservation of custom front matter, unknown fields, YAML comments, and mixed line endings. Check all missing-lot starts of the same thread, two threads claiming the same lot, and noncanonical starts with conflicting explicit lots.
    - _Requirements: 2.7, 2.8_

- [ ] 10. Connect Save, placement, and the primary-page scene
  - [x] 10.1 Allocate and publish a committed Save
    - Start only after Task 9 is complete; this task shares `src/notes.ts` and the storage boundary with it. Use the completed-transaction API from Task 9.
    - In one IndexedDB `readwrite` transaction, read the latest backfilled snapshot, choose a free lot for the fixed capture district, store it in the new start, and re-resolve the candidate snapshot. Require every prior assignment to remain unchanged and the new thread to resolve to the chosen lot before inserting. Notify the scene only after commit.
    - _Requirements: 2.7, 2.8_
  - [x] 10.2 Project the stored city and apply an add-only scene diff
    - Wire the primary page to the committed baseline and merge notifications by entry ID, without dropping entries during graphics initialization. Render one building per placed thread and none for waiting threads. Instantiate the opening and all required procedural area blocks before publishing their buildings; create a newly required block with the Save insertion, not on camera approach.
    - Preserve existing instance handles, lots, facing and anchors. Keep selection bound to the thread ID and hand off to the existing reader; a sign gets only literal title text. Ambient buildings and empty sites have no thread binding. Report stored placement conflicts while rendering resolver-assigned lots. Keep capture and reading usable without graphics.
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 2.2, 2.3, 2.5, 2.7, 2.8, 3.4_
  - [x] 10.3 Add placement and scene property tests
    - **Property 1: Fixed inputs reproduce form and placement**
    - **Validates: Requirements 2.7, 3.4**
    - **Property 2: Identical titles do not merge identities**
    - **Validates: Requirements 2.2, 2.5, 2.7**
    - **Property 3: Every resolved lot has a site in both occupancy states**
    - **Validates: Requirements 1.3, 1.4, 1.5, 2.3, 2.7**
    - **Property 4: A committed Save is an insertion**
    - **Validates: Requirements 2.7, 2.8, 3.4**
  - [ ] 10.4 Exercise edge cases in the primary-page integration
    - Check backdated and tied Saves, a Save beyond 16 notes, duplicate commit notification before graphics readiness, and a rejected write. For two concurrent Saves from tabs sharing real IndexedDB, verify distinct stored and resolved lots, unchanged previous instances, and stable placement on reload.
    - _Requirements: 1.4, 1.5, 2.7, 2.8, 3.4_

- [ ] 11. Enforce continuous camera clearance
  - [ ] 11.1 Apply one clearance policy to all camera motion
    - Check orbit, pan, zoom, and fly-to against ambient and knowledge-building protected volumes using the swept near-plane margin. Accept only clear motion segments; preserve a usable exterior pose on obstruction. Check the exterior pose before publishing an occupied site that would enclose the camera.
    - _Requirements: 5.1, 5.2_
  - [x] 11.2 Test the sweep and recovery
    - Use an independent swept-volume check against `resolveCameraMotion`, including a blocked path with clear endpoints, near-plane-only clipping, and a large frame delta. Demonstrate normal movement, close orbit beside a neighbor, zoom toward a façade, pan toward a wall, and a fly-to whose direct path crosses a building.
    - **Property 6: Accepted camera motion is continuously clear**
    - **Validates: Requirements 5.1, 5.2, 5.3**

- [ ] 12. Capture complete-environment evidence and measure the release build
  - [ ] 12.1 Verify the real product flow and capture the final Playwright matrix
    - Use the primary page and real IndexedDB to visit zero notes, Save without reload, open the correct matching-title threads by selecting their buildings, and reload without changing placement. Verify WebGL 2 fallback renders the same place and preserves building meaning.
    - Separately rerun the renderer-failure scenario from `scripts/verify-thought-capture.mjs` against the current primary-page renderer. Force renderer initialization to fail and verify the unavailable state. With real IndexedDB, save a body-only thought, open it immediately through the existing reader, and reload while graphics still fail to find and read the same title and complete body.
    - Reuse the capture harness in `scripts/bench/`. Capture matching overview and street views for zero notes and both families occupied in neutral and warm light; frame an empty reserved site in its surroundings. Capture front, side, rear, roof, and near views for both families, including the oblique café close-up. Record motion separately from stills.
    - _Requirements: 1.1, 1.4, 1.6, 2.2, 2.7, 2.8, 3.1, 3.2, 3.3, 3.5, 5.3, 6.4, 6.5, 7.4_
  - [ ] 12.2 Run the reference-laptop protocol
    - Reuse the `scripts/bench/` release setup and paced harness. Run three repeats per state and light on the reference laptop with the same timed camera path and vsync on. Report first frame, median and p95 presented frame time, hitch count over 50 ms, the run manifest, and any path deviations.
    - Report legacy comparison at 16.7 ms median / 20 ms p95 separately from the usability floor of 33.3 ms median / 50 ms p95. Record misses for evidence-based owner disposition, not automatic build failure.
    - _Requirements: 7.1, 7.2, 7.3, 7.5_

- [ ] 13. Checkpoint: complete the owner's environment review
  - Walk the owner from overview to close views in the primary page; review camera motion, note interactions, the full shot matrix, WebGL 2 behavior, and the performance results. Record any usability-floor decision.
  - Archive the reviewed material in `docs/city-renderer/reviews/04-complete-environment/`, including `review.md`, `shots/`, `shots.manifest.json`, and `performance.md`. Check that every linked evidence file is tracked with its review and that all four review decisions are recorded.
  - _Requirements: 5.3, 6.4, 6.5, 6.6, 7.4, 7.5_

## Notes

- The uncoached walkthrough is optional. The six property tests and four owner reviews are required.
- Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build` before batch verification. Browser checks and reference-laptop evidence are separate from these commands.
