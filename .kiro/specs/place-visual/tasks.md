# Implementation Plan: Place Visual Reset

## Overview

Replace the rejected voxel-like opening with one warm, dense, inhabited place, without rewriting the app. The shared `PlaceComposition` contract and material/facade vocabulary are fixed in the design before parallel work. Four workstreams own disjoint files: composition, architecture, surface, and integration. The first integrated checkpoint is due 08:00 WIB on 2026-12-04; the 11:00 WIB freeze applies to the review export and the primary route. Only bounded, owner-directed corrections to the flagged preview follow that review.

Conventions for every task:

- Keep `city-model` placement, projection, selection, Save, camera clearance, the four comparison masses, and Task 1 evidence unchanged.
- Consume the design's fixed contracts; do not create a second camera, material system, mesh format, or screenshot stack.
- Run targeted `npx tsc --noEmit` and targeted Vitest while iterating. Integration runs the full suite and release build once.
- Property tests run in the normal Vitest suite, one property per test, `fast-check` with at least 100 runs, tagged `// Feature: place-visual, Property N: <text>`.
- Visual acceptance is from integrated gameplay-camera screenshots, judged against `/home/rikuu/nocity-references/`. Component shots and passing tests do not approve the scene.
- Do not add note families, user-facing growth, transport simulation, weather combinations, infrastructure, or full North Star fidelity.

## Tasks

Tasks 1–4 record the original round-two approach. Its checkpoint was rejected; the C2 hybrid follow-up is tracked separately below. Historical tasks are not automatically accepted by the follow-up.

- [ ] 1. Compose the opening place
  - [ ] 1.1 Publish the fixed `PlaceComposition` contract
    - Create `src/render/place/contract.ts` with the types, anchor ids, paving/prop/vegetation/canal/railway shapes, and `buildPlaceComposition()` from the design. Keep it pure data with no PlayCanvas import. Report the path before the other workstreams rely on it.
    - _Requirements: 1.1, 1.2, 5.3_
  - [ ] 1.2 Plan the public realm ground
    - Replace the empty grid plate with varied street, sidewalk, lane, plaza, courtyard, promenade, and towpath paving; add curbs, steps, crossings, and public features. Make the lane a pedestrian boulevard with a central allée, market frontage, and café spill-out. No bare paved rectangle larger than 2.5 by 2.5 world units.
    - _Requirements: 2.1, 2.2, 2.3_
  - [ ] 1.3 Design the canal and railway as ambient context
    - Canal: north-to-south centreline with a gentle kink, water width 3.2..4.6 varying by segment, stone banks, two arched bridges, stepped-bank segments, moorings, and a promenade. Railway: pushed to the north street edge, deck top 3.4..4.0, piers and retaining wall, ambient train silhouette, clear of the hero view's central third.
    - _Requirements: 1.2, 1.4, 2.2_
  - [ ] 1.4 Place vegetation, street furniture, and camera anchors
    - Produce 60..140 prop seeds and 25..60 vegetation seeds covering the lane, plaza, canal promenade, empty-site courtyards, and frontages. Define the seven anchors. The overview keeps the canal on the right third, the landmark in the upper third, and the railway out of the central third.
    - _Requirements: 1.1, 1.2, 2.3, 2.4_
  - [ ] 1.5 Test composition determinism and placement preservation
    - **Property 1: Composition is deterministic and placement-preserving**
    - **Validates: Requirements 1.1, 1.2, 5.3**
    - Add bounds, no-overlap (sites, frontages, entries, sidewalks, water), bridge/step/mooring counts, and anchor validity tests.
    - _Requirements: 1.1, 1.2, 1.4, 5.3_

- [ ] 2. Build varied, crafted architecture
  - [ ] 2.1 Implement the facade kit and ambient masses
    - Build base/body/top masses with 2..4 stacked volumes and setbacks, recessed windows, sills/lintels, balconies, awnings, storefronts, signs, cornices, dormers, chimneys, roof terraces, and water tanks. Vary height, style, palette, roof, and features by volume seed; at least three heights per row and no identical neighbours. Stay inside each ambient volume footprint.
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ] 2.2 Rebuild the landmark as an articulated tower
    - Replace the pillar with Nocity Tower: stone base and arched entry, corner buttresses, shaft with two setbacks, clock band or lit vertical sign, gallery with railing, crown or spire, and beacon lantern. Keep the existing volume footprint with at most 0.15 overhang per side.
    - _Requirements: 3.4_
  - [ ] 2.3 Rebuild the café initial form
    - Two storeys, deep open terrace with tables, chairs, umbrellas and planters, recessed lit interior with counter and pendant lights, awning, sign, pitched or mansard roof with dormer/chimney. Keep the public form API, entrance anchor, and horizontal-growth behaviour.
    - _Requirements: 3.5, 3.6_
  - [ ] 2.4 Rebuild the apartment initial form
    - Four to six storeys with a narrower upper setback, stacked balconies with railings and French doors, entrance canopy and steps, roof terrace with pergola, water tank, stair head, and chimney. Keep vertical-growth behaviour and entrance/base anchors.
    - _Requirements: 3.5, 3.6_
  - [ ] 2.5 Test architecture bounds, variance, and growth
    - **Property 2: Ambient architecture respects envelopes and neighbours**
    - **Validates: Requirements 3.1, 3.2**
    - Add silhouette/roof variance, landmark articulation, café terrace depth, apartment balcony count, entrance alignment, and growth-preservation tests. Existing assembly and forms tests stay green without weakening.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [ ] 3. Rework surface, light, vegetation, and street life
  - [ ] 3.1 Rework the material palette and textures
    - Keep the six palette indexes and five accents but make plaster, brick, stone, roof tile, slate, timber, iron, and fabric distinct in texture and roughness. Reduce pastel uniformity; add plinth and tonal variation. Preserve every public `CityMaterials` method and type.
    - _Requirements: 4.1_
  - [ ] 3.2 Rework warm dusk, neutral midday, fog, sky, and wet light
    - Add a low warm sun, cool sky fill, peach-to-violet sky, gentle depth fog, amber emissive windows and shopfronts (35..60% lit), lamp pools, wet-stone specular with puddles, and reflective canal water with ripples. Neutral keeps the same pose and remains rich. No new render target or ambient-occlusion pass.
    - _Requirements: 4.2, 4.3, 4.4, 4.5_
  - [ ] 3.3 Add structural vegetation
    - Build faceted canopy trees 3.5..6.5 tall, blossom trees, shrubs, vines, and flower beds from the composition seeds. Frame the overview with tall canopies, accent the plaza and canal with blossom, and keep the landmark and route visible. Merge by material to stay within the draw-call and triangle budget.
    - _Requirements: 2.4, 4.5_
  - [ ] 3.4 Add furniture and public-space life
    - Place human-scale benches, café tables and chairs, umbrellas, market stalls, lamp posts with glow, bollards, signboards, bicycles, flower carts, laundry lines, and a cat from the composition seeds. Cluster them into terraces, market rows, promenades, and courtyard edges; no isolated prop on a bare pad.
    - _Requirements: 2.2, 2.3, 2.5_
  - [ ] 3.5 Test materials and surface budgets
    - Cover material-role lookup, API preservation, vegetation/prop bounds, no overlap with water or envelopes, and the draw-call/triangle budgets recorded at integration.
    - _Requirements: 4.1, 4.5_

- [ ] 4. Integrate the production scene and capture the checkpoint
  - [ ] 4.1 Wire the reset into the production city scene
    - Replace the legacy ground, canal, railway, ambient mass, landmark, and public-realm geometry with the composition, architecture, and surface modules. Keep additive Save application, projection, selection by thread id, occlusion, camera clearance, the four comparison masses, and the `?blockout`/`?forms` routes untouched.
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 4.2 Add the `?place` review route, fixture, and capture API
    - Mount the production `createCityScene` for `?place` with zero-note and café/apartment fixture states. Hide the note UI. Expose `window.nocityPlace = { ready, show(anchorId), cameraState(), anchors() }` using the existing `CameraRig` and contract anchors. Add `scripts/bench/place-shots.mjs` using the existing release-alias server and Playwright helpers.
    - _Requirements: 5.1, 5.4_
  - [ ] 4.3 Capture the 08:00 WIB checkpoint
    - Write eight integrated gameplay-camera images to `~/nocity-morning-review/round2/`: overview neutral and warm, street warm, plaza neutral, canal warm, café warm, apartment neutral, landmark warm. Report the path as soon as 8/8 exist; do not wait for polish.
    - _Requirements: 5.4_
  - [ ] 4.4 Test anchors and preserve the primary-page flow
    - **Property 3: Every review anchor is usable and distinct**
    - **Validates: Requirements 5.4**
    - Verify zero notes renders, a Save adds a building without reload, selection opens the matching thread, WebGL 2 still renders, and capture names map to anchors. Full `npx tsc --noEmit`, one `npx vitest run`, and one `npm run build`.
    - _Requirements: 5.1, 5.2, 5.4_
  - [ ] 4.5 Freeze, verify, and archive
    - Stop visual changes at 11:00 WIB. Run one Kiro verification for this spec at the checkpoint or freeze boundary, not per task. Archive the reviewed checkpoint, manifest, and decision record under `docs/place-visual/reviews/` with links to tracked evidence. Create the final batch commit only after verification; include code, tests, `tasks.md`, and `tasks.meta.json`.
    - _Requirements: 5.3, 5.4, 5.5_

- [ ] 5. Evaluate the C2 hybrid production preview
  - [ ] 5.1 Apply the existing target45 preset behind a reversible production preview option
    - Wire the measured preset into `?city2&source=production&preset=target45` and verify runtime settings and unflagged parity. Do not retune the shared default or modify the primary or comparison routes.
    - Keep the wiring in `src/render/production/index.ts`, `src/render/production/scene.ts` and the existing preset module and tests.
    - _Requirements: 4.5, 5.6, 5.7_
  - [ ] 5.2 Close the most visible overview and street composition gaps
    - Use the existing production district and ground seams for one bounded pass on the visible canal edge, public-room density, and overview framing. Keep reserved sites and the architectural vocabulary; do not edit building kit or ambient-fabric specs.
    - Keep the changes in `src/render/production/place/district.ts`, `src/render/production/place/ground.ts`, `src/render/production/integration/canal.ts`, `src/render/production/integration/designGround.ts`, and focused tests.
    - Keep the district determinism and clearance tests passing; capture integrated overview and street in matched neutral and warm light after implementation.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.3, 2.4, 5.6_
  - [ ] 5.3 Exercise both real preview configurations in the evidence harness
    - Add an opt-in `city2` comparison to `scripts/bench/production-perf.mjs` and the existing benchmark matrix and tests. Compare URL-selected configurations, not inspector mutations. Keep legacy target IDs, modes and defaults.
    - In the opt-in comparison, record the actual backend, preset, camera pose, frame-time percentiles and hitches at the same named view. Capture matched neutral and warm images from the production preview. Keep the capture outside the timed samples.
    - _Requirements: 4.5, 5.6, 5.7, 5.8_
  - [ ] 5.4 Checkpoint: compare the actual production preview and record blockers
    - Review the release-build pacing and integrated shots against the visual direction. Keep static timing separate from the City Renderer motion protocol, and keep in-context growth and real product interaction distinct from kit/fixture proof.
    - _Requirements: 3.6, 4.2, 4.3, 5.3, 5.7, 5.8_
  - [ ] 5.5 Make the east canal read as a through-channel
    - After the rejected preview checkpoint, correct the canal, banks, crossing geometry and immediate landings in `src/render/production/place/district.ts`, `src/render/production/place/ground.ts`, `src/render/production/integration/canal.ts`, and focused tests. Retain placement, clearance and seam coverage. Check actual bridge placement against independently computed centerline distance and street approach alignment, and check for breaks in the water at bends and crossings.
    - **Property 4: Canal water stays continuous through bends and crossings**
    - **Validates: Requirements 1.5**
    - At the next review boundary, capture integrated overview and canal views in matched neutral and warm light through the existing production preview. Keep the rejected export intact. Do not benchmark or retune `target45` as part of this correction.
    - _Requirements: 1.2, 1.4, 1.5, 4.5, 5.3, 5.6_
  - [ ] 5.6 Differentiate two existing west-row frontages
    - Use `src/render/production/buildings/facadeKit.ts` and `src/render/production/buildings/facadeKit.test.ts` to distinguish the existing inn and arcade by entrance, depth and façade articulation within their current envelopes; keep note-building geometry, shared material roles, and the production plan unchanged. Verify geometry and entrance preservation and inspect the integrated west frontage in matched overview and street views in both lights.
    - _Requirements: 1.3, 3.1, 3.2, 3.3, 3.6, 5.3, 5.6_
  - [ ] 5.7 Separate warm local light from dusk ambient fill
    - Use `src/render/production/integration/lighting.ts`, `src/render/production/integration/lighting.test.ts`, and the lighting call in `src/render/production/scene.ts`. Apply the correction only to the production source in warm light. Preserve the neutral and comparison treatments, Stage/material defaults, light budget, and existing preset controls. Inspect matched production street and overview views against the prior warm and neutral results to check the façade legibility, warmth and atmospheric depth.
    - _Requirements: 2.5, 4.2, 4.3, 4.5, 5.6, 5.7_
  - [ ] 5.8 Compose a focal point within the existing inland pocket plaza
    - Use `src/render/production/integration/designGround.ts`, `src/render/production/integration/designGround.test.ts`, and only the designed-ground material lookup in `src/render/production/scene.ts`. Give `corner-pocket` a small, readable fountain and a place to stop instead of its generic disc and planter. Keep the existing room and its usable approaches, reuse the preview's existing materials, and leave other rooms, paving, props, lights, and the canal alone.
    - Verify deterministic geometry, the existing focus envelope, retained approaches and unchanged output for plans without this room. Review the flagged plaza at the same pose in neutral and warm light.
    - _Requirements: 1.1, 2.1, 2.3, 4.5, 5.3, 5.6_
  - [ ] 5.9 Prepare the articulated ambient landmark geometry
    - Author `src/render/production/buildings/landmark.ts` and `src/render/production/buildings/landmark.test.ts` using the existing mesh and material vocabulary. Provide a recognizable base, setbacks, gallery and crown within the supplied envelope. Test mesh validity, dimensional fit, facing and deterministic output. Do not wire a district position, alter note-building behavior or claim a skyline pass from isolated geometry.
    - Review the integrated tower's visibility from the overview and another approach in both lights only after placement and clearance are resolved.
    - _Requirements: 1.1, 3.4, 4.5, 5.3, 5.6_
  - [ ] 5.10 Correct the production warm backdrop
    - Use `src/render/production/integration/sky.ts`, `src/render/production/integration/sky.test.ts`, and only the sky-enclosure block in `src/render/production/scene.ts`. Correct the visible enclosure join and restrain the warm hue to the horizon, with cooler sky above. Keep the current neutral and comparison output, local light/preset settings, and shared Stage/material defaults. Add no render target or dependency.
    - Verify background continuity and production-warm isolation, then inspect the overview and street at matching neutral and warm poses against the isolated lighting export. If the remaining color issue is in the scene atmosphere rather than the backdrop, report it separately.
    - _Requirements: 4.2, 4.3, 4.5, 5.6, 5.7_
  - [ ] 5.11 Pin one integrated production preview plan
    - Use `src/render/production/place/district.ts` and `src/render/production/place/district.test.ts` to publish the additive candidate and the tower, north rail, and approach envelopes from the design. Preserve the currently rendered plan and named poses until wiring; check determinism, unchanged reserved and existing placements, canal/crossings, room foci, and all unchanged plan fields, plus separation of new plan elements.
    - _Requirements: 1.1, 1.2, 1.4, 1.6, 2.6, 5.3, 5.6, 5.9_
  - [ ] 5.12 Adapt tower placement and protect the rendered envelope
    - After the entrance repair and district plan are preserved, use `src/render/production/buildings/landmark.ts` and `src/render/production/buildings/landmark.test.ts` to expose the world-centred tower build and containment contract at its final vertical placement. Independently check rotated mesh extent, front threshold, and overhangs, including all four facings; keep other kit builders and camera policy unchanged. Do not wire the scene or reopen entrance geometry.
    - **Property 5: Landmark placement and clearance use the same world envelope**
    - **Validates: Requirements 1.6, 3.4, 5.9**
  - [ ] 5.13 Build the elevated north railway and static silhouette
    - Use `src/render/production/integration/railway.ts` and `src/render/production/integration/railway.test.ts` to build grouped deck, piers, rails and train meshes from the pinned `PlaceRailwayPlan`. Supply protection for the rendered solids without filling the approach gap. Verify extents, material groups, connected deck, support bearings, plausible train placement, clear corridor and no output for an empty plan. Do not modify the canal builder or wire the scene.
    - _Requirements: 1.2, 1.4, 1.6, 4.5, 5.3, 5.6, 5.9_
  - [ ] 5.14 Uncover frontage and dress the connected public rooms
    - Use `src/render/production/integration/dressing.ts` and `src/render/production/integration/dressing.test.ts` to publish production-only dressing from the pinned plan. Break up repeated large canopies, preserve the rooms' approaches and seating zones, and make café terrace, fountain pocket and promenade use visible without note cues or simulation. Verify determinism, bounds, exclusions, and bounded geometry or instance count. Do not change district planning or wire the scene.
    - _Requirements: 1.3, 2.1, 2.3, 2.4, 2.6, 3.3, 4.5, 5.6_
  - [ ] 5.15 Assemble the flagged production scene
    - Use `src/render/production/scene.ts` to consume the reviewed district plan, world tower and world protection data, railway, and dressing. Retain the existing integration pathways for comparison sources and `target45`; leave the main page, kit proofs and note UI unchanged. Verify the preview mounts with the repaired canal, fountain, façades, tower, rail, and dressing, and that the added clearance data is actually installed. Review the same static poses before making continuous-clearance claims.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.6, 3.4, 4.5, 5.3, 5.6, 5.7, 5.9_
  - [ ] 5.16 Checkpoint: capture and judge the assembled place
    - Build and capture one stable release-engine WebGL 2 revision: matched neutral/warm overview and street, plus only the extra canal/plaza and tower/rail approach evidence needed. Run full tests and preserve the default-route browser proof separately from fixtures. Compare in context against all five references with an independent image-capable review and record decisions, known misses, source provenance and exact actual poses. Do not claim stable 45 FPS, continuous camera coverage or visual acceptance from static metrics.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.5, 2.6, 3.4, 4.2, 4.3, 4.5, 5.3, 5.6, 5.9_
  - [ ] 5.17 If warranted, try one bounded production blue-hour adjustment
    - Only if the assembled comparison identifies a remaining air/fill color problem, use `src/render/production/integration/lighting.ts` and `src/render/production/integration/lighting.test.ts` for a production-warm-only trial. Retain amber accents, material contrast, existing light budgets, neutral and comparison light, preset settings, shared Stage, and the same poses. Reassess with only the affected matched views. Record a hold if the remaining gap cannot be closed inside the approved scope.
    - _Requirements: 2.5, 4.2, 4.3, 4.5, 5.6, 5.7_
  - [ ] 5.18 Run the real note flow on the flagged production preview
    - Mount the existing note UI with the production scene behind `?city2&live`, leaving `/`, `?place`, `?c2` and the `target45` path unchanged. Promote a bounded, ordered subset of existing frontage masses to note-capable sites without moving reserved sites, camera anchors, the canal or its crossings, and document which masses and why.
    - Occupying a site replaces that ambient mass instead of stacking on it; placement is stable per thread id and saving a new note never moves an existing one. Save adds the building without a reload, clicking a placed building opens the matching thread in the existing reader, and a reload reproduces the same placements. Show at least one growth state from the existing assembly contract; add no new knowledge semantics or second note model.
    - Verify with `npx tsc --noEmit`, targeted Vitest, and a browser pass on the real store covering Save → building appears → click → reader → reload → growth. Keep the primary-route proof separate; this does not switch the default renderer.
    - _Requirements: 5.1, 5.2, 5.3, 5.6_
  - [ ] 5.19 Prove a reproducible clean-checkout build
    - Track the runtime dependency closure of the preview routes and the inherited primary-renderer state that the day's primary-route evidence was produced against, without merging unrelated churn. From a detached clean checkout, run `npx tsc --noEmit`, the full Vitest suite and the release build, and record the commit, command output and file list. Do not claim a clean build from a dirty working tree.
    - _Requirements: 5.3, 5.6_
