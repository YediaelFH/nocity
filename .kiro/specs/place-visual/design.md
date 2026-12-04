# Design Document: Place Visual Reset

## Overview

This is a presentation reset of the production opening scene. The app, storage, projection, selection, Save, camera clearance, and the four comparison masses stay owned by `city-renderer`; this spec changes how the place is composed, built, surfaced, and captured. It does not duplicate `city-renderer` requirements and does not revive `render-pipeline`; it reuses the existing Stage, materials, mesh, batching, lamp, and shot-capture components.

The original round-two implementation is recorded below for traceability. The current candidate uses the C2 hybrid follow-up boundary. A green build is not acceptance; the owner and an independent reviewer judge integrated screenshots against the references.

## Boundaries

| Boundary | Responsibility | Owned files |
| --- | --- | --- |
| Composition | Fixed contract, camera anchors, paving/courtyard plan, canal and railway profiles, prop and vegetation placement | `src/render/place/contract.ts`, `composition.ts`, `ground.ts`, `seeds.ts` |
| Architecture | Facade kit, ambient masses, articulated landmark, café and apartment initial forms and growth | `src/render/place/architecture/**`, `src/render/assembly/cafe.ts`, `apartment.ts` |
| Surface | Palette, textures, emissive windows, sky, fog, exposure, wet light, vegetation, furniture, street life | `src/render/cityMaterials.ts`, `pixelTextures.ts`, `environment.ts`, `src/render/place/props.ts`, `vegetation.ts` |
| Integration | Production scene wiring, `?place` review route, fixture, capture script, checkpoint evidence | `src/render/cityScene.ts`, `src/main.ts`, `src/render/place/placeReview.ts`, `scripts/bench/place-shots.mjs` |

Composition placement is authoritative. Architecture consumes ambient volumes and must not move them. Surface consumes composition seeds and must not invent placements. Integration consumes all four and must not redesign them. A change to the contract is made only by the composition owner and rebroadcast before another workstream relies on it.

## Fixed contracts

### PlaceComposition

`src/render/place/contract.ts` is pure data with no PlayCanvas import. It exports:

- `PlacePoint`, `PlaceAnchorId` (`overview`, `street`, `plaza`, `canal`, `cafe`, `apartment`, `landmark`), `PlaceCameraAnchor` (`target`, `yaw`, `pitch`, `distance`).
- `PlacePavingPatch` and `PlacePavingKind` (`street`, `sidewalk`, `lane`, `plaza`, `promenade`, `courtyard`, `towpath`, `crossing`), `PlaceFeatureSeed` (`fountain`, `well`, `kiosk`, `stage`, `monument`, `market-stall`).
- `PlaceCanalPlan` (centreline points, per-segment widths, water level, bank width, promenade width, bridges, stepped banks, moorings) and `PlaceRailwayPlan` (path, width, deck height, pier spacing, retaining wall, train position).
- `PlacePropKind` and `PlacePropSeed`; `PlaceVegetationSeed`; `PlaceGroundPlan` with patches, features, and crossings.
- `PlaceComposition` and `buildPlaceComposition(): PlaceComposition`.

The contract is the only source of camera anchors and public-realm placement. It does not own reserved sites; it reads them.

### Material and facade vocabulary

The existing `Box` / `MaterialId` / `lookup(palette, accent)` system is kept. No new `MaterialId` and no second mesh format.

- Palette indexes 0..5 mean warm cream plaster, terracotta/brick, sage/olive plaster, slate blue-grey, warm stone, dusty rose. Each must differ in texture and roughness, not only tint.
- Accent indexes 0..4 mean dusty red, deep green, amber, coral, and cream fabric.
- Local kit space is x east, z south, front +z, ground y 0, footprint centred on x/z. Ambient and family builders return `Box[]` with a palette and accent; integration places the entity at the site or volume anchor.
- Facade vocabulary: `storefront`, `windowBay`, `balcony`, `awning`, `bayWindow`, `cornice`, `stringCourse`, `pilaster`, `shutter`, `flowerBox`, `hangingSign`, `dormer`, `chimney`, `roofTerrace`, `waterTank`, `arcade`, `vine`, `stringLights`.
- Ambient style vocabulary: `shophouse`, `townhouse`, `arcade`, `inn`, `workshop`, `warehouse`, `garden-house`, `market-hall`, `corner-tower`, `landmark`; roof vocabulary: `gable`, `hip`, `mansard`, `flat`, `terrace`, `sawtooth`.

### Camera and capture

The existing `CameraRig` remains the only camera. `?place` mounts the production `createCityScene`, applies anchors from the contract, and exposes `window.nocityPlace = { ready, show(anchorId), cameraState(), anchors() }`. Capture uses the existing release-alias Vite server and Playwright helpers; no duplicate camera, renderer, or screenshot stack.

## Integration order

1. Composition publishes `contract.ts`, then composition data and ground builders.
2. Architecture and surface start in parallel against the contract; integration builds the `?place` route, fixture, and capture script with fallbacks.
3. Integration wires finished modules incrementally into `cityScene` without clearing and rebuilding on Save.
4. Checkpoint at 08:00 WIB: eight integrated captures, both lights, judged against references.
5. Repair inside the owning workstream; feature freeze at 11:00 WIB.
6. One Kiro verification at the checkpoint or freeze boundary, one final batch commit.

## C2 hybrid follow-up

Keep `?city2&source=production` as the review seam. The district and ground builders supply place data; `buildBuilding` supplies smooth grouped meshes through the existing production contract. Keep the C2 slice as comparison evidence, not a second full scene to port; retain the previous primary page and comparison routes. Existing C2-derived surfaces, props and lighting may be reused at their current boundaries. Do not move reserved buildings or rewrite family growth, storage or navigation to repair a review composition. Preview sites do not replace the authoritative `city-renderer` lot mapping.

Concentrate the remaining composition pass on the water edge, the oversized unprogrammed apron, and an overview that clearly relates public rooms, route and landmark. Keep the café frontage as the street anchor and the railway behind the main composition. Use existing public-space and ground roles and keep ambient fabric ownership separate. A tighter crop without a readable continuation or evidence of frontage at street height does not pass.

Expose `?city2&source=production&preset=target45` as a reversible preview of the existing measured preset. It must use the actual production scene, not the old `?place` benchmark target or inspector mutation. Unflagged rendering, reference sources and the primary page retain their existing treatment. Compare matched overview and street evidence in neutral/warm light as relevant, keeping the scene and poses fixed; separately record headed release-build pacing on the reference laptop. Report actual knobs, frame times and hitch counts, distinguishing static preview measurements from the full City Renderer motion protocol.

### Post-review canal correction

Use the canal and its crossings to make the east edge a recognizable continuation of the neighborhood. Prioritize joined water and bank geometry through a gentle change of direction, a readable opening beneath a bridge, and a promenade that meets the crossing. Both road approaches and the rendered crossings must agree on distance along the canal centerline; a declared bridge fraction denotes a fraction of the total centerline length, not an index or a per-segment fraction. Keep reserved footprints and entry approaches, the preview camera contract, and the shared material system unchanged.

Compare the changed preview against the rejected 11:00 export at matched overview and canal poses in neutral and warm light; an additional along-channel view may diagnose continuity but cannot replace the matched views. Check connectivity and crossings against generated geometry, not just plan metadata. The canal correction does not resolve the outstanding landmark, railway, ambient architecture, lighting, planting, or public-life work, and does not reopen the primary route.

### Independent preview corrections

Develop two frontage treatments for the existing west-row inn and arcade within their current envelopes and entrances. The architecture builder owns the existing frontages' geometry and uses the current material keys. Do not move or substitute their lots, change family geometry, or apply a new palette as a proxy for use or silhouette. The frontage comparison should remain convincing in neutral light, independently of the dusk treatment.

Tune the dusk balance in the production lighting adapter, using the existing stage and per-scene material instances. The scene passes its resolved source to the adapter so the comparison sources keep their original treatment. Leave the neutral treatment, shared Stage and environment defaults, material definitions, authored light placement inputs, and preset controls unchanged. A smaller area of local warm light against a cooler background should retain legible façades and a clear near-to-far separation; dull or crushed shadows do not count as depth.

These two corrections and the canal authoring may overlap because they consume existing contracts and have exclusive write scopes. Review their renders in sequence through the same capture setup, then inspect the combined scene. Defer all new or relocated plaza, planting, public-life, landmark and rail placement until the canal/ground increment lands and the shared district/scene ownership is released.

### Bounded plaza and landmark preparation

Keep layout decisions separate from geometry and dressing. The existing `corner-pocket` public-space and focus envelopes already define an inland room. Replace its generic focal treatment within that envelope, preserving all route approaches and adjacent paving, and reuse the current preview stone and water materials. The designed-ground integration owns this local focal treatment; it does not own or relocate the room, canal, or vegetation.

Author one articulated Nocity Tower geometry builder using the existing `BuildingSpec`/`BuiltBuilding` mesh contract. Treat the base, setbacks, gallery and crown as an ambient orientation cue, not a thread status or a beacon beam. Use supplied footprint, height, facing and anchor parameters, without claiming a district location. Location, rail separation, protected volume registration and actual sightlines remain a later integration decision once the spatial plan is pinned. A component test can preserve the asset increment but does not prove the landmark exists in the rendered neighborhood.

### Backdrop-only dusk correction

The isolated production-lighting view retains cool shadows on rear walls, but the broad peach backdrop and visible enclosure join remain. Address those two background defects without retuning local light or changing the district: the production warm sky uses a continuous gradient with a cool upper field and a restrained warm horizon. Keep the existing neutral and comparison backdrop paths, and review where the new backdrop meets the existing atmosphere. This is not a change to fog, Stage defaults, the skyline layout, or the warm lighting adapter.

### Integrated flagged district

Use an additive candidate plan in `production/place/district.ts` until the scene switches to it in one integration task. Preserve the existing `buildPlacePlan()` output, inherited frontage and backdrop specs, reserved sites, canal/crossings, fountain focus, and named camera anchors. The existing preview is the before-state until wiring; filling the old rail field early would activate the rejected legacy slab renderer. The candidate uses the existing `PlacePlan` contract and a single ambient spec with stable id `nocity-tower`, in the background row. Route and clearance tests are structural evidence, not assertions about screen visibility.

- **Tower.** North-east gap behind the frontage: world footprint centre `(12.7, -30.7)` in x/z, 4.8 m wide and deep, eave 11.5 m and planned crown 17 m, facing south. Keep the south approach aligned to x = 12.7 from the north sidewalk to the front threshold. Reserve x = 11.55–13.85 from z = −17.6 to −28.3 as the pedestrian strip; connect it to existing paving without moving the sidewalk or any feature. The building is not a note site. The kit keeps its local front-plane origin; the tower boundary translates a world-footprint-centred spec to this origin, keeps explicit world entrance semantics, and reports a protected volume containing the rotated mesh with the same plate lift as the rendered entity. Check its true footprint and extrema for all four facings, including a non-square case. Do not change other kit placement or reuse a plan-only volume as the proof.
- **Rail.** Straight north corridor segment from `(3.6, -24.6)` to `(14.7, -24.6)`, 1.9 m wide, deck top 4.0 m, nominal pier cadence 3.7 m, no retaining wall, static train centre at 0.56 of total path length. Use supported spans and two rail lines, with a compact recognizable static silhouette and restrained lit windows. Keep the full geometry within the corridor in plan and no higher than 6.1 m above the plate. Keep piers out of the tower approach strip; protect actual raised deck/train and pier extents without treating the pedestrian gap as solid ground-to-roof. Neither a solid slab nor a centre-frame barrier passes. The raised relation to the frontage and the east-end skyline must be judged in context, not from corridor coordinates alone.
- **Dressing.** Consume the fixed room, paving, entrance and crossing data in a focused production preview module. Use existing furniture, available material/mesh roles and bounded, deterministic placement; differentiate canopy silhouette and height, substitute low planting near important openings, leave the café frontage, inn and arcade readable, and preserve both canal crossings and the tower approach. Place a few visible, noninteractive signs of use in the café terrace, fountain plaza and promenade; keep furniture and people-scale cues at the edges of circulation. The flagged integration replaces redundant old canopy and furniture fallbacks rather than stacking both. Retain the existing lights, façade geometry and family behavior.
- **Atmosphere and evidence.** First read the assembled result with the accepted local-light direction and corrected background. If the scene atmosphere still gives a broad orange cast, make one bounded blue-hour trial in the production warm lighting adapter, preserving the neutral, comparison and shared Stage paths. The references show cool, legible distant masses and pools of warmth beneath windows and lamps; a darker or uniformly blue image does not solve the problem. Defer cosmetic water tuning, new architecture variants and all new behavior until the integrated scene is judged. An alternative is adding more isolated frontage assets first; it could improve individual façades yet still leave the overview looking like a stage. Expose the complete route and existing façades together first to distinguish occlusion, scale and layout from asset quality.

Use the existing release-engine alias and capture helpers. Record actual poses and source provenance for matched neutral/warm overview and street, and the smallest extra approach set needed to show the corrected canal, plaza use and tower/rail relation. Include static clearance results for the new geometry and keep primary-page Save, real canvas selection and reload evidence separate. Neither fixture preview nor static pose clearance closes City Renderer 11.1 or the occupied and zero-note motion protocol.

### Bounded composition and live-preview follow-up

The integrated preview remains the before-state, not an immutable layout. The owner authorized reversible placement, orientation, setback and dressing refinements after 18:02; the earlier pinned tower and railway poses remain reproducible before-state evidence. Preserve thread-to-site identity, persistence, growth semantics, accessible entrances, functional routes, and the original matched review poses. Keep canal geometry and crossings for this increment. The 17:15 overview shows an apron rather than a south street wall and the street view ends visually against a row instead of carrying into the next block.

- **Visible wet channel.** The opaque base in `production/scene.ts` intersects the sightline above the negative-height water. Split the production-only base so its upper surface stops at the bank and any bed is below the water. Use the actual canal section geometry for the cut or prove an equivalent open envelope at bends and crossings. Preserve the banks, bridge deck and landings; leave the comparison sources' base and the reflection flag untouched. Inspect the existing material after removing occlusion before considering any tint change.
- **Public-room hierarchy.** Keep the through-street visually continuous; place the pocket focus beside it and treat the opposite sidewalk, narrow market edge, south room and canal connection as different spaces. Reuse the existing clusters by spatial function, declining decoration that interrupts circulation or has no frontage, seat or path to serve. Leave existing building identity and anchors alone. The district owns room and route placement; dressing consumes that plan rather than owning a second set of incompatible offsets.
- **Outer fabric and rail.** Replace repetitive scene-level context rows where visible with economical staggered blocks and a defined outlet, not the same kit at greater quantity. Test more than one ordinary view and make the north railway read as part of the opening place; protect its actual rail solids and keep the main route and tower clear. Reuse grouped geometry and materials with a cost no higher than the replaced context for the first pass. The reversible composition candidate uses x = 3.8–13.0 at z = −24.6 and a deck top of 7.2 m in the existing `PlaceRailwayPlan`; the earlier pinned dimensions remain before-state evidence. Keep the train static and retain the same protection mechanism. A tighter crop, an isolated rail render, or additional clutter could satisfy mesh checks yet leave the neighborhood looking sealed.
- **Parallel contract.** Public-room work owns the inner district plan, ground and dressing. `composeOuterDistrict(plan)` in `integration/context.ts` returns `{ plan, meshes }`, changing only `plan.railway` and supplying grouped perimeter meshes at plate-local height. A single scene integration task applies that plan before clearance, lifts the grouped meshes once onto the production plate, and preserves the prior comparison path. Capture the water fix first, the inner district when ready, and then the composed views. In the live preview, ordinary view controls reuse guarded scene anchors; the production `opening` candidate is separate from the preserved `gameplay` and matched evidence anchors. A diagnostic orbit does not count as a player control. Do not infer continuous camera clearance from individual camera poses.

- **Reserved growth envelope.** The café's built mass is 4.2 m wide (x -3.50..0.70) and its authored site rect (x -3.50..3.50) reserves the remaining 2.8 m as a terrace. One growth bay fills that terrace exactly, so the grown footprint stops at the site edge and the side lane (x 4.20..6.80) and the right neighbour stay clear. The site rect, not a comment, is the hard envelope: `noteSites.ts` clamps frontage growth to whole bays that fit the site and then asserts the grown footprint inside it, failing loudly instead of clipping. The explicit café entrance `(-1.50, -0.35)` does not move. The reserved terrace is furnished as a terrace at zero growth (Requirement 2.2) rather than left as a gap.
- **Root promotion readiness.** `src/routing.ts` resolves the single entry point and exposes one named switch, `PRODUCTION_ROOT_ENABLED`. While it is `false`, the bare root keeps the legacy `cityScene.ts` and `?legacy` is a per-visit escape hatch. Flipping it routes the bare root through the same page and lifecycle as `?city2&live`; the switch stays off until a verified candidate and explicit owner acceptance.

The live preview consumes the full read-only Markdown snapshot for projection; the note list still shows starts. Preserve canonical record validation and merge committed Saves. The `thread-continuation` spec owns the actual user-triggered increment, including browser proof without fixture writes; this spec owns the places, sightlines and compatible geometry. Compare actual meshes and entrance/placement at the same camera, not just diagnostic growth counters. Assess the existing notebook beside the city without retheming it in this pass.

### Rail sightline and frontage recovery

The `17c22f9` integrated images are before evidence, not the delivery build. The neutral overview already shows two carriages and a long deck over the north roofs; the neutral Opening shows only a partial strip among the roofs, and the warm gameplay view has no identifiable train. The south-wall diagnostic shows flat window rectangles above the market with no readable ground-floor use. The warm Street view shows an orange veil over what reads as a closed outlet even where route geometry continues. The overview and layout references use a supported rail line behind the neighborhood and a deeper city behind it; the street and public-space references use recessed openings, active wall bases, and framed lanes to make the same depth legible at ground level.

- **Rail as a middle-distance layer.** Use the unchanged gameplay and Opening sightlines to find a visible span in the existing north corridor. First test moving the static consist along the existing supported line into a shared sightline gap; keep a legible side or three-quarter silhouette, track/deck edge and visible support in context. If needed, try one bounded corridor adjustment or reshape only immediately adjacent ambient occluders owned by the outer composition. Preserve the tower approach, canal and crossings, note sites, routes, and inner plan; retain the deck's grounded continuation or believable abutments. Reuse the actual mesh and protection path. Stop for review if the required views cannot share a gap without hiding the tower or changing protected composition. Reject simply extending the deck again, brightening a hidden train, raising a uniform wall across the skyline, or rotating the camera to find it.
- **Frontage as architecture.** Rework only the visible south/plaza and east-facing runs; spend triangles on ground-floor entrances or arcade recesses with returns, reveals, several real bay widths, and wraps at turns. Keep shared plinth and cornice datums at the walk while varying roof silhouettes above them. Align the existing sidewalk and market edge to those thresholds, with furniture off the walking line. Let an existing gap reveal a quieter mid-distance block and an offset far skyline rather than plug it head-on. Economize on hidden faces and distant window detail to pay for the near wall; no second full building kit or new materials. More near-window quads, another prop row, or fog alone could leave the foreground reading as a blank set.
- **Ownership and order.** Task 5.30 owns the north rail path, train, pier and abutment geometry and associated outer-context sightline adjustments. Near frontage, skyline and east-bank module authoring can proceed without its files; Task 5.31 takes the short `context.ts` integration window after Task 5.30 releases it and repeats the same rail sightlines. No worker is interrupted to shorten a lease. The integrator keeps the existing preview scene contract.
- **Outcome and comparison.** Necessary: unchanged normal cameras, rail legibility in neutral as well as warm, active south/east frontages, layered depth, and protected gameplay invariants. Optional: an extra diagnostic pose. Defer broader environment redesign, substitute camera angles, transport behaviors, and optional surface effects. A train that is technically in frame and geometrically protected can still read as a roof stripe; a wall can be spatially continuous yet offer the player nowhere to orient. Prefer the shared sightline and purposeful street gaps over a uniform height increase or extra far density, even if the latter would make individual screenshots busier.
- **Atmosphere isolation.** Judge geometry first with the existing preset. Record the approved blue-hour, linear horizon fog and procedural environment-atlas directions separately as reversible rendering candidates (decision #61). No new atmosphere work or adoption is part of Tasks 5.30, 5.31 or 5.34, and a lighting candidate cannot close an occlusion or frontage failure.

### Layered urban fabric and parallel candidate authoring

Use the layered-silhouette approach with a bounded inhabited-ground treatment (decision #63). Put real geometry at near focal points, simple shapes in the distance and variation at the parcel scale. Existing views and growth bounds stay fixed; a scene that passes from one locked view could still read like a stage when orbiting, so inspect normal approaches and transitions. Party-wall or roof-system refactors, general batching/instancing, camera/lens changes and expanded prop catalogs are not pre-freeze prerequisites.

- **Skyline:** `integration/skyline.ts` exports `emitProductionSkyline(builder, plan)` using the existing `MeshBuilder` and `PlacePlan` contracts. Author quiet, varied, grouped silhouettes inside the authored backdrop and outside navigable land; frame but do not imitate or overtake the Tower. It must read under the current neutral/warm preset without relying on the fog candidate. Integrate via `context.ts` after rail releases it.
- **Near frontage:** `integration/nearFrontage.ts` exports `emitNearContextFrontage(builder, spec)` for the bounded south/east street tier. The spec supplies `x0`, `x1`, `z0`, `z1`, `side` (`south`/`east`), `eave` and `body` (`MaterialKey`); the helper emits the body with actual recesses, near wall articulation and corner returns. The caller continues to own block layout, roof and ground. A solid body behind cosmetic frames does not produce a recess. Reduce complexity behind the visible layer instead of framing every distant window.
- **Public realm:** `integration/dressing.ts` owns distinct but bounded stalls, planting and their placement. Preserve all clearance, paths, entry thresholds and growth space. Use larger-looking canopies via species/silhouette and spacing within current controls before requesting any shared scene change. Keep out of the rail sightline and prefer fewer purposeful props to more density.
- **Canal and east-bank continuation:** `integration/canal.ts` owns architectural detailing at existing crossings and a geometry-only `emitEastBankContinuation(builder, plan)` candidate for the outer composer. Keep water continuous and open; any cap must read as a bridge, framed continuation, or passage beyond the frame, not a dam. Use only the canal's actual surface vocabulary in its builder; evaluate east-bank output with existing context meshes to avoid overlap. An unsafe variation stays open rather than changing crossing, clearance or channel contracts.
- **Technical art:** use a production-only opt-in `?art=blue-hour`; `&atlas=on` selects the optional atlas in that candidate, with absence or load failure retaining no-atlas blue-hour. `integration/previewAtmosphere.ts` owns `applyCandidateHorizonFog(stage, light)`; `integration/lighting.ts` owns an optional final blue-hour argument to its current lighting adapter; `integration/environmentAtlas.ts` owns `attachCandidateEnvironmentAtlas(stage, light)` with owned resources and explicit disposal; `integration/water.ts` and `integration/materials.ts` own bounded optional surface responses. Modules must not depend on other unlanded workers' implementation. One serial integration owner attaches reversible candidates in `scene.ts` after the environment authoring handoff, preserving shared Stage, SSAO, TAA, legacy, existing preset selectors, and unflagged output. Use prefiltered, checked-in procedural texture data, not runtime render-target generation. Do not auto-promote any candidate.
- **Growth visibility:** prove the real, unmasked Save/Continue flow at the ordinary live viewport, including apartment growth near the note panel. Neither lens shift nor forced fly-to is authorized by this comparison. Record any occlusion separately and bring an undisruptive change proposal to review if the existing view cannot show the event.

### Bounded calibration from the combined pilot

The matched release pilot confirmed two functional modes (linear fog with or without a loaded environment atlas) but not artistic acceptance. Warm Street loses the low orange veil and keeps the café as a pocket of amber light, but unlit surfaces collapse to near-black and the back row reads as a pale painted card. Warm Overview turns the canal into an almost black trough in both opt-in variants. The neutral review still sees the route end against the far wall; a larger skyline by itself does not change that foreground-to-background relationship. These are visual findings, not performance measurements.

- Calibrate the reversible fog/blue-hour adapter once against the existing matched frames. Keep the same sky-color source and scene-local ownership; recover legible streets and roof/body separation without bringing back a warm veil, a uniform blue grade, or daylight-bright facades. Preserve the same practical-light roles and all omitted-setting behavior. Keep the atlas bytes fixed for this pass so its separate contribution remains judgeable.
- Calibrate the candidate water material independently. Keep the flatter ripple profile and a readable blue-grey surface and bridge/fountain relationship in both branches, including no atlas. Do not hide failure by raising uniform emissive back to the shipped striped look or by enabling the planar reflection prototype.
- Test a narrow west-outlet sightline through the existing outer fabric rather than raising more distant blocks. Adjust only the immediately relevant far backdrop footprints, preserving the existing sidewalk/carriageway connection, site and rail geometry, and the near-frontage and skyline contracts. Use the unchanged Street pose to judge actual perceived continuation. Do not re-aim the camera or modify the canal to fix the west outlet.
- Stop tuning any lane that cannot make a visible improvement without violating its protected composition or default behavior. Use one matched capture set of the affected poses, retain the pilot as the before-state, and keep unresolved visual requirements open. No new pass, performance assumption, or scope expansion is authorized by this comparison.

### Live-preview reader clearance

The unmasked `d7785d7` gameplay capture proves that the apartment grows and reloads, but does not show the event: the added storey projects into the upper left, behind the 390-by-744-pixel Thoughts panel at 1366-by-768. Test one desktop live-preview panel layout that leaves this part of the city visible. Make the panel fit its content up to a bounded, internally scrollable height; keep the reader, history and Continue control present and operable, including with long content. Use the preview mounting boundary to isolate the layout from the primary route and preserve the existing narrow-screen treatment. This is a presentation-only adjustment, not a renderer or note-store change.

Re-run the real café and apartment Save/Continue flows at the unchanged gameplay camera in the normal unmasked viewport, and judge the actual geometry before and after with the reader open. Also check keyboard focus and scroll access, a narrow viewport, and the bare primary route. A user-selected guarded view remains available but is not a substitute for proving the unchanged gameplay frame. Do not move the camera, reassign sites, hide the panel during the action, or change how focus and persistence work. If the real geometry remains obscured, Task 5.44 stays open.

## Correctness Properties

### Property 1: Composition is deterministic and placement-preserving

*For any* two calls to `buildPlaceComposition`, the data SHALL be deeply equal, and every reserved site SHALL keep its footprint, facing, entry, and approach.

**Validates: Requirements 1.1, 1.2, 5.3**

### Property 2: Ambient architecture respects envelopes and neighbours

*For any* ambient mass seed, the generated geometry SHALL stay within its volume footprint except for a roof overhang of at most 0.25 world units, and adjacent seeds SHALL differ in eave height by at least 0.8 or in roof type.

**Validates: Requirements 3.1, 3.2**

### Property 3: Every review anchor is usable and distinct

*For any* required review anchor, the camera state SHALL be finite, within orbit limits, and distinct from the other anchors, and the eight capture names SHALL map to an existing anchor.

**Validates: Requirements 5.4**

### Property 4: Canal water stays continuous through bends and crossings

*For any* interior station along the production canal centerline and sampled point in the central 70 percent of its width, the rendered water geometry SHALL cover that point, including beneath the crossings.

**Validates: Requirements 1.5**

### Property 5: Landmark placement and clearance use the same world envelope

*For any* supported tower footprint, cardinal facing, and world anchor, the world-space mesh after the scene's vertical placement SHALL remain within its registered camera protected volume, and the front entrance SHALL stay at the supplied approach.

**Validates: Requirements 1.6, 3.4, 5.9**

### Property 6: Live note placement is append-only and one note per site

*For any* ordered list of stored threads and any prefix of that list, note-site assignment SHALL be deterministic, SHALL leave every thread already assigned on its existing site, and SHALL place at most one thread per note site in the fixed site order.

**Validates: Requirements 5.2, 5.3, 5.6**

### Property 7: An open-channel sight column is free of base terrain

*For any* interior station and sampled point within the central 70 percent of the integrated canal width, no production base terrain SHALL intersect the vertical sight column at or above the water plane. The separate bridge geometry may cover that column.

**Validates: Requirements 1.5, 4.6**

### Property 8: Growth stages stay inside their site envelope and clear of neighbours, routes and entrances

*For any* ordered list of stored threads and any thread's growth stage, the rebuilt footprint SHALL stay inside its authored site rect, the café's grown geometry SHALL keep the side lane and the right neighbour clear, and the entrance anchor SHALL not move or become covered by the growth.

**Validates: Requirements 1.1, 1.3, 2.1, 2.7, 5.9**

### Property 9: Rail clearance encloses emitted solids

*For any* supported straight north railway candidate with valid path, approach lengths, and train position, each emitted rail-solid vertex in the scene's actual world coordinates SHALL be inside at least one registered protected volume. The current railway entity is added at the root with no extra plate translation. The deck and train volume SHALL NOT turn a ground-level pedestrian underpass into a single ground-to-roof solid.

**Validates: Requirements 1.6, 5.9**

## Testing strategy

- Pure property tests with `fast-check` (at least 100 runs), tagged `// Feature: place-visual, Property N: <text>`; one property per test; run in the normal Vitest suite.
- Layout tests: determinism, no site/frontage/entry overlap for canal and railway, paving and seed bounds, canal bridge/step/mooring counts, anchor validity.
- Architecture tests: footprint bounds, silhouette and roof variance, landmark articulation, café terrace depth, apartment balcony count, entrance alignment, growth invariants.
- Surface tests: material role coverage and API preservation; vegetation/prop budgets and no overlap with water or envelopes.
- Integration: `npx tsc --noEmit`, one full `npx vitest run`, one `npm run build`, primary-page smoke (zero notes, Save, select), and the eight-image checkpoint.
- Flagged follow-up: prove candidate plan parity for all unchanged fields, rail/approach separation, rendered tower AABB containment with the actual plate lift, dressing bounds, and source isolation. Capture integrated paired views before a conditional local atmosphere pass; if it changes, repeat only the affected pairs and retain both results.
- Rail and frontage recovery: exercise the default gameplay view and actual live view controls for Opening, Street, Overview, Plaza and Canal in neutral and warm from the same release-build candidate, with normal rendering settings. Preserve the actual camera poses and before/after render settings; any TAA-off parity comparison is separate from visual evidence. Recheck the shared sightline after frontage work, the before/after geometry and draw counts on the same settings, camera transitions, zero-note live/fixed parity, and the café and apartment initial/grown forms and entrance/placement after reload. Capture and verify in separate, bounded sessions. Do not convert hidden or blocked views, still-frame timing, or instrumented geometry tests into a visual or performance PASS.
- Visual acceptance is separate from all of the above and belongs to the owner and an independent reviewer with the references in hand.
