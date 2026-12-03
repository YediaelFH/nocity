# Design Document: City Renderer

## Overview

City Renderer opens on one authored neighborhood that is complete without notes. Stored Markdown supplies selectable knowledge buildings in that same place. This design separates three questions: whether both family shapes fit the neighborhood, whether an assembly contract can express a family-specific change, and whether the actual product can render and navigate the place with notes. A manually placed grown mass answers only the first question.

The legacy spike and box kit are references, not production constraints. This design does not choose assembly option A or B. User-facing growth, thread actions, walkable interiors, additional knowledge-building families, weather combinations, and full North Star fidelity remain out of scope.

## Architecture

| Boundary | Responsibility |
| --- | --- |
| Note operations and storage | Read and validate local Markdown, finish one-time lot backfill before the first Save, persist one new start entry on Save, and notify the app only after the write commits. Note capture and the reader remain independent of graphics. |
| `city-model` | Use the existing `reduceThreads` and `resolveLots` unchanged. The renderer never allocates a second address or changes a resolved one. |
| Neighborhood layout | Map each resolved lot to a reserved site with a fixed envelope, facing, sidewalk approach, and empty treatment. Own the static network of routes, landmarks, and ambient massing. |
| Building assembly | Produce deterministic architecture for a family and site independently of history and thread state. The production path is selected only after the feasibility review. |
| Scene and camera | Keep the ambient scene, site occupancy, selectable building instances, signs, and protected volumes in sync. Apply a single clearance policy to all camera motion. |

Data flows from stored Markdown through parsing, thread reduction, lot resolution, site mapping, and assembly into the scene. Selection flows back as a thread ID to the existing reader, not as geometry or text. The stage prefers WebGPU and retains WebGL 2 fallback with the same place and semantics.

## Components and Interfaces

### Spatial blockout

Start with a paper plan and a browser blockout of the same place. Use a through street or lane as the primary route, a landmark visible from more than one approach, and a focal point that gives the route a reason to continue. Tie in a side lane or service court rather than ending the street against blank scenery. Place entrances off a continuous sidewalk and use the curb, frontage rhythm, and changes in ambient massing to make approach and depth legible. Put permanent ambient masses and public structure in street-edge or non-lot strips; use forms with distinct apparent uses rather than recolored repeats. In near views, read the curb or frontage in the foreground, the route and occupied edges in the middle ground, and the next street edge or skyline in the background.

Compose the surrounding city as part of the opening frame. A canal runs along the east edge beyond the crossing, with embankment walls, a towpath and railing, planting, and at least one bridge that keeps the route connected. An elevated railway runs along the north edge behind the greater-city frontage, with piers, deck, rails, and a static train silhouette as ambient infrastructure. Neither element consumes a reservable site envelope, carries thread interaction, or implies simulation, schedules, or ridership. Continuous ambient frontage and receding massing close the west, north, and south perimeters so the block never appears to float on a ground plate; the east extension seam stays aligned with the adjacent area. Extend the ground and atmosphere far enough that the composed area reads as a fragment of a larger city in the overview.

Treat public space as a small number of composed rooms rather than a repeated per-site treatment. A fountain plaza near the landmark, a market or café terrace, a planted pocket park, and a canal-side promenade each combine paving, seating, vegetation, and lighting deliberately. Empty sites inside a room share its surface and planting, and only a few sites carry a distinct empty treatment. Ambient architecture forms continuous but varied street walls with different heights, roofs, frontages, and apparent uses; isolated pavilions and repeated furniture rows do not establish density. Preserve every reserved site's footprint, facing, entry, sidewalk approach, and route, and keep ambient volumes outside all reservable envelopes.


Use **one layout** with an empty-site layer and a review-only comparison layer. Show the four manually authored masses together on distinct reserved sites:

| Manual representation | Spatial question |
| --- | --- |
| Café initial | Does the low, complete footprint meet the sidewalk with a legible front and entrance? |
| Café grown horizontal | Can additional ground-level space fit within the site without blocking the route or shifting the entry? |
| Apartment initial | Does a complete residential mass read distinctly from the café at the same street scale? |
| Apartment grown vertical | Can a higher mass keep its base and entrance while retaining feasible sightlines, roof form, and camera clearance? |

Compare each family against an equivalent frontage and align its initial/grown entrance on the site overlay; verify both variants also fit the same site envelope when superimposed in plan. Hide all four manual masses for the zero-note review. Capture overview, street, and oblique side/rear or high views in neutral and warm light, using the same poses where states are compared. Include a site with its sidewalk and adjacent ambient mass in frame. Show the lot overlay and a seam to the neighboring layout template, not just a hero shot. Add matched overview and close views of the canal, the elevated railway, and the west or south perimeter so continuity and the absence of a stage edge can be judged.

**Owner stop:** review route legibility, empty sites, massing and the four fits before progressing to the contract probe. The grown masses are measurements of space only: no stored notes, assembled growth, triggers, or evidence for Requirement 4 are inferred from them.

### Reserved-site mapping and placement stability

An authored list of sites in the opening block cannot cover the `city-model` output. The existing `resolveLots` can keep an explicit free lot far from the origin, search a spiral around a contested lot, or claim another 4 × 4 area after one fills. An off-list result must not be hidden, clamped, or drawn on an uncomposed ground plane.

- **Total address mapping.** Decompose `[x, y]` by floor division by four into an area address `(a, b)` and local indices `(x − 4a, y − 4b)` in `0…3`. This is one-to-one for signed integer tiles, including negative coordinates. The authored opening template covers all 16 indices at `(0, 0)`; the extension template has a site at every index in every other area. This covers all resolver paths without a fixed lot cap. Keep `[x, y]` as the logical identifier and use area-relative render coordinates so a distant address cannot collapse two sites through floating-point rounding.
- **Composition before occupancy.** Each template gives every site a footprint envelope that can receive either initial family, a setback, an entry anchor aligned to its sidewalk, and a composed empty frontage such as a planted edge or pocket court. A frontage strip and clear approach remain in either occupancy state; only the replaceable inner treatment yields to the building. Routes, landmark, and permanent ambient volumes do not consume any reservable envelope. Routes at matching area edges align. Each extension includes ambient mass and foreground-to-background context, rather than a grid of naked pads. Review the origin and a representative extension seam at blockout.
- **Delivery cut line: instantiate all scene blocks at load.** Procedurally instantiate the opening block and every area block needed by the resolved snapshot before publishing its buildings, including the composed edge context for those blocks. A later Save that reaches a new area creates its block and sites as part of the insertion, not when the camera approaches. Neighbor blocks align; a distant isolated address can use a checked exterior overview without building every intervening block. There is no distance-triggered loading, unloading, or streaming in this delivery. Streaming is an optional future optimization, not a task prerequisite. An absent site record is a layout error, never a reason to substitute a lot or drop a thread.

### One-time lot backfill and stable Save

1. **Resolve from a complete snapshot.** Parse valid records for interpretation, reduce threads, and run the unchanged `resolveLots`. For each thread, use its resolved lot for *every* valid stored start entry that lacks a lot, not only the canonical start chosen by the reducer. This makes backfilled starts independent of which such entry is selected as canonical. Existing explicit lots and unreadable records are never rewritten.
2. **Patch raw front matter, never serialize a user record.** Insert one top-level `lot: [x, y]` line in the original front matter using its local line ending. If the parser treats an existing empty `lot` field as missing, fill only its value on that line without adding a duplicate key or altering its comment. Everything outside the lot insertion or value span is byte-identical: delimiters, YAML comments, unknown fields, whitespace, mixed line endings, and body. Reparse solely to validate the patch. If a location cannot be patched unambiguously without touching other text, abort backfill and report the error. Before writing, verify that no valid start still lacks a lot and that the proposed replacements do not change the resolved thread-to-lot map.
3. **Audit every start entry.** Compare each valid start's stored or proposed lot with `resolveLots`'s assignment for its thread, including noncanonical starts. Detect different threads explicitly claiming the same lot and multiple starts of one thread declaring different explicit lots; multiple starts of one thread with the same lot are not a collision. Report these conflicts with the affected entry/thread IDs and stored versus resolved coordinates; do not automatically fix any explicit claim. Missing lots may still be backfilled. After commit, distinguish a clean backfill from a completed backfill with reported conflicts: equality is required to call it clean. In either case, the scene uses the resolver's assignments, not conflicting raw claims.
4. **Save a fresh explicit lot.** In one transaction, project the latest backfilled snapshot. Scan the usual area and tile spiral for a site not in the full resolved occupied set, including lots that sort after the new note. `saveNote` continues to use the single fixed district `Loose thoughts`. Write the chosen address to the new start entry's `lot`, run `resolveLots` on the candidate snapshot, and verify that every previous thread has the same assignment and the new thread resolves to the chosen lot. Only then insert. A failed check aborts the write; it never publishes a moved city.
5. **Why a backdated or tied Save cannot move a building.** After backfill, every valid start requests an explicit lot. The new Save captures in the same fixed district and requests a coordinate absent from the entire pre-Save resolved set. Sorting it earlier by timestamp or thread-ID tie-break adds at most that extra occupied tile to the earlier prefix. Previously blocked candidates remain blocked, and the old winning tiles are not the new tile. District-area bookkeeping no longer assigns lots to unpinned starts. The pre-commit check enforces this argument and reload uses the same stored explicit lots. Multi-district import remains out of scope until `storage-import-export`.

### IndexedDB transaction boundary

Use one IndexedDB `readwrite` transaction on the Markdown object store for each backfill attempt and one for each Save. Read the current records, run synchronous parsing, planning, audit and allocation, then issue the writes in that same transaction. Continue from IndexedDB request callbacks; do not await any external promise or service inside the transaction. IndexedDB serializes transactions over the same store across tabs, so the second tab reads the first tab's committed allocation before choosing its own lot. Do not rely on an in-memory lock.

Extend `RawMarkdownStore` with transaction-scoped `replace(id, expectedRaw, newRaw)`. It compares the current raw string with `expectedRaw` in that transaction and rejects if the record is missing or differs; it never inserts. Keep `add` insert-only. Abort the whole transaction on a rejected replacement or failed verification. Only `complete` releases the first Save and the first note-derived scene after backfill, or publishes the new building after Save. On interruption, no partial replacement becomes visible; retry from a fresh snapshot. Once there are no missing lots, repeating backfill performs no writes; report any remaining placement conflicts separately.

### Stored notes, live Save, and thread identity

1. On the primary page, load valid records from the existing raw store, checking key/entry ID agreement, and finish backfill before projecting the baseline. Use the selected start entry from thread reduction, not a raw entry count, to decide whether a building exists. Waiting threads create no buildings. Read or parse failures retain the existing note error behavior and are not interpreted as a successful empty store.
2. Merge the committed baseline and Save notifications by entry ID. Do not let a late scene initialization remove a newly committed entry. Until graphics are ready, retain the latest merged snapshot. A successfully committed Save emits the parsed entry with its explicit lot and uses the same placement snapshot as the write; rejected or pending writes publish nothing.
3. Join resolved assignments to site records and maintain the scene by `thread` ID. A Save adds the new site's occupancy, instance, selection target, and collision volume together; it does not clear and rebuild the scene. Existing instance handles, lots, transforms, and anchors stay unchanged. Replaying a notification or rebuilding from the same store cannot add a duplicate. A changed presentation label never acts as an instance key.
4. Give assembly a stable family, site, and shape inputs; select from café and apartment using a stable thread-ID seed, independent of text, entry count, lighting, or order. Production renders the complete initial form only. Resolve a picked instance back to its thread and its start entry for the reader. A sign receives only the resolved thread title as literal text, fitted to the sign; it has no access to the note body. Ambient architecture and empty sites have no thread binding.

### Contract feasibility: legacy-path probe and owner decision

Build a review-only fixture for the same café at the approved blockout site. Hold its identity, resolved lot, facing, entrance, title, seed, and thread-state snapshot constant. Ask for the blockout's horizontal architectural change with no new thread event. Try the existing `Descriptor → buildBlueprint → render` path through its real ground-floor, upper-floor, roof, and slot contracts. Register the café probe deliberately rather than accepting the kit's fallback module. Record the original inputs, the first truthful attempt, any further input or contract changes tried, and which parts of the output own the change. A result that only works by modifying a staged mesh after assembly does not pass.

Render decorated and undecorated initial/changed outputs with matched site, poses, and lighting. Compare bounds, roof elevation, main entrance, clear access, and history-state fields, and rerun the inputs for repeatability. Record negative results as evidence:

| Distortion to record | Evidence |
| --- | --- |
| Fake floor count | Whether any extra floor or legacy scaffold/reopen/overlay field must carry an unrelated architectural instruction, or imply a thread event that did not happen. |
| Café height | Whether the vertical floor loop or `roofBase` moves the café upward instead of producing the intended lateral change. Compare undecorated bounds against the approved mass. |
| Decoration conceals mismatch | Whether turning decoration off exposes missing or wrong structural geometry. Awnings, props, and emissives are not evidence of a new architectural form. |
| Special cases propagate | List each interface, adapter, shared assembly branch, renderer, or state rule that would need knowledge of the exception. Distinguish a local family implementation from changes spread across layers. |

- **A — reuse:** eligible if the legacy assembly path expresses the horizontal change with truthful inputs, structural geometry, stable anchors, and invariant thread semantics, with no spreading family exceptions. Local family modules or an adapter that uses legitimate contract fields are acceptable; replacing the output or overloading count/state fields is not.
- **B — minimal boundary + two assemblers:** eligible if the legacy path needs a disqualifying distortion and a paper boundary can remove it. Keep only the shared inputs for identity, site/anchors, deterministic seed and explicit architectural intent, and outputs for structural form, bounds and stable anchors. Let café and apartment assemblers express their own spatial rules; keep labels, selection, and authoritative thread state outside both. Include the boundary sketch and affected surfaces in the decision record. The sketch itself is not the Growth_Proof.

**Owner stop:** present the browser comparisons, repeated invariant results, and A/B criteria. Do not implement a selected production contract until the owner approves it. If neither option has enough evidence, stop rather than broaden the architecture. If the legacy probe fails and B is subsequently authorized, return with a before/after café result from the same B contract before closing the feasibility gate or expanding production assets. The manual apartment grown mass is not a second contract proof requirement.

### Initial architecture, materials, and camera

After the feasibility gate, author both complete initial forms using the approved assembly path and shared material vocabulary. Distinguish use through massing, openings, and entrance treatment; keep side, rear, and roof resolved. The café frontage exposes a shallow room with visibly separated depth planes at an oblique angle. Do not make knowledge buildings larger, brighter, or more ornate because they are selectable. Neutral and warm lighting are review conditions, not note-state signals.

Use conservative exterior volumes for all ambient and knowledge buildings, including roofs and relevant protrusions. Treat camera input as a proposed path, not permission to set a pose. Before applying motion, sweep each position segment against these volumes expanded by a conservative, orientation-independent margin that encloses the camera's near plane for the segment's FOV and aspect ratio. Render along the checked segments; testing only interpolated endpoints would allow tunneling. Apply the same policy to orbit, pan, zoom and fly-to, including large frame deltas. Stop at the last safe pose or use checked exterior waypoints; if a fly-to is blocked, leave a usable exterior view with normal controls. When a newly occupied site would enclose the current pose, validate an exterior camera pose against the new volumes before publishing that scene change.

## Correctness Properties

### Property 1: Fixed inputs reproduce form and placement

*For any* valid fixed set of stored entries and layout configuration, permutations and repeat loads yield the same placed thread IDs, families, initial forms, resolved positions, facing and entrance anchors.

Pure functions under test: `projectPlacement` (application projection over unchanged `reduceThreads` and `resolveLots`), `siteForLot`, `projectScene`, and `assembleInitialData`.

**Validates: Requirements 2.7, 3.4**

### Property 2: Identical titles do not merge identities

*For any* two placed threads with distinct IDs and the same title, there are two instances, each selection opens its own thread, and any sign displays only that thread's title.

Pure function under test: `projectScene`, including the thread-ID selection binding and the title-only sign data. The browser check exercises the actual reader handoff.

**Validates: Requirements 2.2, 2.5, 2.7**

### Property 3: Every resolved lot has a site in both occupancy states

*For any* resolved lot and supported initial family, the lot maps to one distinct reserved site with an empty treatment and a connected sidewalk approach. Occupying the site changes only its replaceable interior treatment, preserves route, landmark and neighboring entrance anchors, and places the building entry on that same approach. An empty site has no thread interaction.

Pure functions under test: `siteForLot` and `projectScene` with empty and occupied inputs.

**Validates: Requirements 1.3, 1.4, 1.5, 2.3, 2.7**

### Property 4: A committed Save is an insertion

*For any* valid stored snapshot and successful new local Save, the scene adds one instance at the newly resolved lot and no prior instance is moved or replaced. Replaying the post-commit notification does not duplicate the new instance, and a reload retains its address and all prior addresses.

Pure functions under test: `planLotBackfill`, `patchLotFrontMatter`, `auditStoredLots`, `projectPlacement`, `planSavePlacement`, `mergeCommittedEntry`, and `diffScene`. Transaction and browser checks cover the commit barrier and actual instance retention.

**Validates: Requirements 2.7, 2.8, 3.4**

### Property 5: Architectural proof does not change knowledge

*For any* valid pair of initial and changed inputs to the approved proof contract that differ only in architectural intent, repeat assembly gives the same forms and preserves thread identity, family, placement, facing, entrance, public access and the exact thread-state snapshot.

Pure function under test: `assembleProofData`, the assembly-data entry point of the approved contract. Schedule Property 5 only after the owner's A/B decision; the legacy probe supplies decision evidence, not this property test.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4**

### Property 6: Accepted camera motion is continuously clear

*For any* valid exterior starting pose and sequence of orbit, pan, zoom or fly-to requests, every accepted movement segment and its swept near-plane envelope stay outside every protected building volume. Rejected motion keeps a usable exterior pose from which safe requests are still accepted.

Pure function under test: `resolveCameraMotion`, which checks the proposed swept path against the protected volumes and returns the accepted path or safe pose.

**Validates: Requirements 5.1, 5.2, 5.3**

## Error Handling

- A store read, backfill, placement invariant, or stage initialization failure must not be presented as an empty store or a successful city update. Keep note reading independent of 3D, preserve already published instances, and surface the placement or graphics failure. An aborted backfill persists none of its replacements; Save stays gated until it succeeds.
- A reported conflict among explicit claims does not hide a building or rewrite the user's lot. Publish the committed resolver-backed scene with a conflict warning, not a clean-migration message.
- If a contract probe needs an untruthful input or cannot produce the form, retain the failing evidence. Do not replace it with the manually authored blockout model.
- If a camera route is blocked, do not bypass the clearance policy to complete the shot or fly-to. Record the blocked case and use a validated exterior route or view.

## Testing Strategy

### Property and focused tests

Use one Vitest `fast-check` test per property, at least 100 cases each, tagged `Feature: city-renderer, Property N: <property text>`. Property 5 follows the A/B decision. Generate permuted entries, repeated titles, negative and distant explicit lots, and conflicted claims. Independently check unique site keys, fixed anchors, and approach connectivity; visual integration still needs review. For camera tests, use an independent swept-volume check, including segments with clear endpoints that cross a wall, close orbit, a near-plane-only collision, and a long frame step. Report shrunk failures without weakening the assertion.

Focused placement and store checks:

- **Backdated Save and timestamp tie:** verify the unchanged assignment map and instance identities before and after commit and reload, including a tied ID that sorts before an existing thread.
- **More than 16 notes:** backfill and then cross an area boundary with a Save; verify the new area and all its sites are composed and instantiated without a camera-triggered load.
- **Interrupted backfill:** abort after a replacement request but before commit; verify no partially rewritten records or derived scene, and verify that the first Save stays gated. Retry and reopen, then rerun backfill and check zero writes and stable assignments.
- **Data preservation:** use custom front matter, unknown fields, YAML comments, and a body with mixed LF, CRLF, and CR line endings. Removing the inserted lot span (or restoring the prior empty value span) must reproduce the exact original raw record. Include multiple missing-lot starts for one thread; each must get the same resolved lot without changing the resolver's assignment.
- **Conflicting explicit claims:** two starts from different threads claim the same lot; verify that the conflict is reported, both raw records stay unchanged, and the scene renders two distinct resolved lots. Also check two starts of one thread with different explicit lots, including a noncanonical start whose stored lot differs from the resolved lot.
- **Blockout composition:** every area composition includes a canal and an elevated railway outside all reservable envelopes; their extents stay clear of site frontage and sidewalk approaches; matching area edges keep the public network aligned; the representative seam keeps every route and sidewalk continuous. Visual continuity is judged only from the captured evidence.
- **Concurrent Saves in two tabs:** use two pages on the same origin and browser profile with real IndexedDB. Trigger both Saves before either finishes. Verify both commits, two distinct stored and resolved lots, no change to earlier buildings, and stable assignments for both new buildings after reread or reload.
- **Duplicate notification:** deliver the same post-commit Save twice, including before graphics readiness; verify one new scene insertion and no replacement of existing instances.
- **Rejected write or stale raw value:** verify that `replace` rejects a changed or absent value, aborts the transaction, and emits no success notification or city change.

### Browser checks and review stops

| Review | Browser evidence and decision |
| --- | --- |
| 1. Blockout | Zero-note walkthrough and four manual masses in the same spatial plan. Compare overview, street, and oblique/high shots in neutral and warm; inspect approach, empty treatment, allocated sites, depth, canal, elevated railway, perimeter continuity, and a continuation seam. Obtain owner approval before the probe. |
| 2. Contract feasibility | Matched browser shots from the legacy-path attempt, with and without decoration; include anchor/state evidence and failed attempts. Stop for the owner's A/B decision before contract implementation; close the gate only when the selected path has the actual proof. |
| 3. Architecture + material | Both assembled initial forms in context under both lights. Review coherent front/side/rear/roof, entrance approaches, café depth, and fitness with the ambient forms. Do not expand art production on a green geometry check alone. |
| 4. Complete environment | Use the primary page with real IndexedDB: start empty, save notes, see buildings appear without reload, open matching-title notes by building, reload, and confirm positions and identity. Review the full screenshot matrix and actual camera motion (normal and obstructed), follow the route from the overview, confirm WebGL 2 fallback, and review reference-laptop results. A fixture can reproduce the shot setup but cannot replace the real Save and reload checks. |

Write review records to `docs/city-renderer/reviews/<gate>/review.md`, where `<gate>` is `01-blockout`, `02-contract-feasibility`, `03-architecture-material`, or `04-complete-environment`. Each record includes the build or revision, scene and camera setup, evidence links, known gaps, and owner decision. Use relative evidence links to files that are committed with the review, including any motion evidence used for the decision. An uncoached walkthrough remains optional, not acceptance evidence required by the spec.

### Playwright screenshot matrix

Capture each row in **both neutral and warm light** using the same layout, named camera poses, viewport, and device pixel ratio. The occupied state contains both initial families; no manually placed grown assets appear in the final matrix.

| Scene state | Required views |
| --- | --- |
| Zero notes | Overview and street at matching map locations; frame at least one unoccupied reserved site together with its sidewalk, route, and neighboring frontage so its empty treatment is visible in context. |
| Occupied with both initial forms | Matching overview and street; distinct front, side, rear, roof, and near views for each family; an oblique café close-up looking through the prominent opening into shallow interior depth. |

Reuse the Playwright capture and manifest machinery in `scripts/bench/shots.mjs` and the browser setup in `scripts/bench/common.mjs`, with the City Renderer scene and shot matrix instead of the legacy `?bench` fixtures. Write the raw PNGs and `manifest.json` to `bench-results/city-renderer/<run-id>/<gate>/shots/`. Copy the shot set actually reviewed to `docs/city-renderer/reviews/<gate>/shots/` and archive the reviewed manifest as `docs/city-renderer/reviews/<gate>/shots.manifest.json`, with paths to those copies. Commit the shots, manifest, and `review.md` together with any other evidence linked by the review record. Do not link to ignored paths: `bench-results/` is raw output only, and both `bench-results/` and `*.log` stay ignored. The manifest records build, state or stored-note setup, light, camera pose, viewport, backend, and screenshot filename. Still images cannot verify the swept path.

### Reference-laptop performance

Measure the complete primary-page neighborhood on the Toshiba Portégé R30-C (Core i5-6200U, HD Graphics 520) with the **release** app and engine build. Reuse the paced launch and frame-time reporting harness in `scripts/bench/common.mjs` and `scripts/bench/run.mjs`, and the release-engine setup in `scripts/bench/vite.release.config.ts`; use the primary-page scene rather than a legacy benchmark city. Use Chromium, vsync on, and the reference 1366 × 768 viewport at DPR 1 when available; log any difference. Measure both scene states under neutral and warm light. Reset to the same starting view for each run and replay one named, timed camera path: overview orbit, pan along the route, zoom to a frontage and out, with a fly-to segment to the café in the occupied scene. Use the equivalent exterior camera waypoint via the same motion path in zero notes, not a placeholder building or fake interaction. Record the executed path and any safety clamp; report discrepancies rather than claiming that differently executed runs were identical.

Record navigation-to-first-rendered-neighborhood time separately from the warmed camera path. Record median and p95 vsync-on presented frame intervals and count frames over 50 ms as hitches. Repeat each configuration three times with the same warm-up and cache policy. Keep per-run results and report the median of run metrics; include the sample counts and individual hitch counts. Compare the new scene to legacy High **16.7 ms median / 20 ms p95**, labeling the benchmark-scene differences. Separately compare each configuration against the usability floor **33.3 ms median / 50 ms p95**. A miss is not a build failure: the owner decides with the timing and motion evidence, and the report records that decision. WebGL 2 is checked for functional parity, with no separate performance target.

Write raw timing and run records to `bench-results/city-renderer/<run-id>/04-complete-environment/performance/`, and the reviewed summary to `docs/city-renderer/reviews/04-complete-environment/performance.md`. Use a run manifest plus per-run rows:

- **Manifest:** revision, exact reproduction steps, build and engine versions, laptop/OS, browser/backend, viewport/DPR, refresh/vsync, power and cache state, warm-up duration, fixture or Save sequence, light settings, path ID, waypoints and input timings.
- **Run row:** scene, lighting, run number, time to first frame, path duration, frame sample count, median ms, p95 ms, hitch count, and path deviations.
- **Summary:** per-configuration results, legacy deltas, any usability-floor misses, evidence links and owner disposition.

## Requirements Traceability

| AC | Design coverage | Evidence |
| --- | --- | --- |
| 1.1–1.8 | Blockout, total site mapping, connected frontage, canal and elevated railway, stable public space and a larger-city perimeter | Property 3; blockout and complete environment review |
| 2.1–2.6 | Ambient massing and cues, thread-ID selection, title-only sign, shared scene lighting | Properties 2–3; material review and product browser checks |
| 2.7–2.8 | Unchanged lot resolver, byte-preserving atomic backfill, conflict audit, explicit-lot Save, and add-only scene diff | Properties 1–4; preservation, conflict, interruption, timestamp, and two-tab checks; real Save and reload on the primary page |
| 3.1–3.5 | Distinct complete initial forms, entrances, café depth, deterministic assembly | Property 1; architecture/material review and shot matrix |
| 4.1–4.4 | Review-only contract probe and approved contract evidence | Property 5; matched before/after captures and decision record |
| 5.1–5.3 | Continuous swept clearance and safe fallback | Property 6; normal and obstructed browser motion |
| 6.1–6.6 | Four owner reviews and matched visual evidence | Review records, motion evidence, and Playwright manifest |
| 7.1–7.5 | Repeatable release-build measurements, usability floor, WebGL 2 fallback | Reference-laptop report and fallback browser check |
