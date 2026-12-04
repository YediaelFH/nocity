# Requirements Document

## Introduction

Place Visual Reset targets one cohesive, warm, dense, lived-in place for the demo video. The rejected round-two reset is historical evidence; the C2 hybrid is the production development baseline, not visual approval. This spec keeps the city-renderer contracts for placement, projection, selection, Save, camera clearance, the four comparison masses, and Task 1 evidence. It changes composition, architecture, surface, and integrated presentation; it does not rewrite the application, add note families, revive `render-pipeline`, or add gameplay.

The references in `/home/rikuu/nocity-references/` and `00-visual-direction-brief.md` are the acceptance bar. This spec is judged from integrated gameplay-camera screenshots, not from component shots, tests, or frame rate.

Out of scope for this spec: thread actions (preview continuation is owned by `thread-continuation`), walkable interiors, additional knowledge-building families, transport simulation, weather combinations, new infrastructure, and full North Star fidelity.

## Glossary

- **Place**: The opening neighborhood rendered by the production city scene.
- **Public_Realm**: Streets, lane, plaza, courtyards, canal promenade, and the furniture and planting in them.
- **Ambient_Mass**: A building or structure in the Place that does not represent a thread.
- **Facade_Kit**: The deterministic vocabulary of walls, openings, balconies, awnings, signs, roofs, and roof furniture.
- **Surface_Vocabulary**: The fixed palette, material, emissive, and light roles shared by every building and prop.
- **Place_Composition**: The fixed data contract for camera anchors, paving, canal, railway, props, and vegetation.
- **Checkpoint**: An integrated capture set for a specific scene revision. The rejected round-two checkpoint remains as before-state evidence.
- **Feature_Freeze**: 11:00 WIB on 2026-12-04 for the round-two/C2 review export. After reviewing that export, the owner authorized bounded corrections to the flagged production preview only. The primary route remains frozen.

## Requirements

### Requirement 1: Open on a composed, legible place

**User Story:** As a viewer opening the demo, I want one coherent city frame that leads somewhere, so that the place reads as a real neighborhood rather than a layout of boxes.

#### Acceptance Criteria

1. WHEN the overview opens, THE Place SHALL show distinct foreground, middle ground, and background, a legible primary route, a focal point, and a landmark that orients the viewer.
2. WHEN the overview opens, THE Place SHALL keep the elevated railway out of the central third of the frame and SHALL place the canal along the right third as designed water with banks, promenade, and at least one bridge.
3. WHEN the street-level view opens, THE Place SHALL show continuous frontage on both sides with legible entrances, awnings or arcades, storefronts, and lit interiors.
4. WHEN the opening is viewed from its perimeter or extension seam, THE Place SHALL continue as part of a larger city without a visible stage edge, flat apron, or repeated box rows.
5. WHEN the canal is viewed from the overview and from the canal approach, THE Place SHALL show one continuous channel passing under the crossings and continuing through the district rather than a closed basin. Each rendered crossing SHALL meet its corresponding approaches without interrupting the water.
6. WHILE the flagged production preview is under review, THE Place SHALL show the canal, plaza, street frontages, skyline, and north railway as parts of the same neighborhood. The Nocity Tower SHALL orient the overview and be recognizable from a second approach. The railway SHALL show a supported deck, rails, and a static train behind the frontage without obscuring the main route or landmark.
7. WHEN the flagged production preview is experienced from its opening view and nearby player-accessible street and canal or plaza views, THE Place SHALL show continuous streets and sidewalks, staggered surrounding fabric, and a legible elevated railway and train as part of the neighborhood from multiple normal views without cutting off the primary composition. A dedicated review-only pose SHALL NOT satisfy this criterion. The existing matched poses SHALL remain available as before/after evidence.
8. WHEN the flagged live preview renders its initial gameplay view and its guarded Opening view in neutral or warm light, THE Place SHALL let the viewer recognize the static train and trace a supported length of railway behind the frontage to a believable continuation or termination. Visible fragments without a recognizable train, or a deck that masks the landmark or breaks the primary route in the frame, SHALL NOT satisfy this criterion.
9. WHEN the flagged preview is viewed at the unchanged Opening and Overview poses, THE Place SHALL show a distinct distant city silhouette behind the nearer fabric and railway, with enough staggered depth and east-bank continuity to avoid a bare stage edge. Distant geometry SHALL remain subordinate to Nocity Tower and SHALL NOT narrow the canal or its route connections.

### Requirement 2: Make the public realm dense and inhabited

**User Story:** As a viewer, I want streets and public rooms that look used, so that the city feels lived-in at zero notes.

#### Acceptance Criteria

1. THE Place SHALL NOT leave a bare paved rectangle larger than 2.5 by 2.5 world units dominating a reviewed view.
2. WHILE a reserved site is empty, THE Place SHALL present it as a courtyard, terrace, garden, or market frontage with paving, planting, furniture, or a small structure.
3. THE Place SHALL place seating, planting, market stalls, lamps, café terraces, and street furniture at human scale along the lane, plaza, canal promenade, and frontages.
4. WHEN the overview opens, THE Place SHALL frame it with canopy vegetation and SHALL place blossom accents near the plaza and canal without blocking the landmark or the route.
5. WHEN streets are viewed in warm light, THE Place SHALL show wet stone reflections, lamp pools, and lit shopfronts that make the public realm feel occupied.
6. WHEN the flagged production preview opens at the matched overview and street poses, THE Place SHALL use varied planting that leaves the inn, arcade, café entrances, plaza focus, and canal approaches legible. The café, inland plaza, and promenade SHALL show distinct, human-scale signs of use without blocking walking or seating space or implying note state.
7. WHEN the flagged production preview opens at the matched overview and street poses, THE Place SHALL show an unbroken primary route between two sidewalk edges, with the market and plaza focus beside rather than on that route and a distinct pedestrian connection to the canal.
8. WHEN the flagged production preview is viewed from normal gameplay and plaza poses, THE Public_Realm SHALL place varied stalls, planting and human-scale details where their use is legible without foreground props dominating the frame or impeding entrances and through-routes.

### Requirement 3: Build varied, crafted architecture

**User Story:** As a viewer, I want buildings with believable massing and detail, so that the city reads as stylized realism rather than voxel repetition.

#### Acceptance Criteria

1. EVERY visible building SHALL have a base, a body, and a top with a cornice and roof or crown, composed of two to four stacked volumes with setbacks.
2. IN every visible row, adjacent masses SHALL differ in eave height by at least 0.8 world units and SHALL differ in roof type, with at least three visible heights across the row.
3. EVERY street-facing facade SHALL include recessed windows and at least three of: sills or lintels, balconies, awnings, bay windows, signs, storefronts, arcades, shutters, flower boxes, or string lights.
4. THE landmark SHALL read as an articulated tower with a base, setbacks, a gallery or cornice, a crown, and a beacon, not as a plain pillar.
5. THE café SHALL read as a two-storey café with an open terrace, recessed lit interior, awning, sign, and roof character; the apartment SHALL read as a four-to-six-storey residence with stacked balconies, an entrance canopy, and roof character.
6. WHEN a café grows horizontally or an apartment grows vertically, THE Place SHALL preserve the entrance, base alignment, and neighbouring identity.
7. WHEN the south plaza edge and east approach are seen at player-accessible scale in neutral or warm light, THE Place SHALL show a street wall with a legible ground-floor use, openings with visible depth, and deliberately framed gaps that read as routes or courts. A continuous but blank wall, glazing painted onto a flat face, or a single backdrop plane behind the outlet SHALL NOT satisfy this criterion.

### Requirement 4: Make surfaces and light carry the atmosphere

**User Story:** As a viewer, I want warm, readable materials and dusk light, so that the city looks crafted instead of flat.

#### Acceptance Criteria

1. THE Surface_Vocabulary SHALL distinguish plaster, brick, stone, roof tile, slate, timber, iron, and fabric by texture and roughness, not only by hue.
2. WHEN warm dusk light is applied to the flagged production preview, THE Place SHALL keep the existing local warmth in amber windows, shopfronts, and lamp pools against a cooler, legible distance and ambient fill. A broad orange wash, uniform blue tint, or loss of material and landmark contrast SHALL NOT satisfy this criterion. The paired neutral view and comparison sources SHALL retain their prior lighting.
3. WHEN the neutral midday light is applied, THE Place SHALL remain rich and readable with the same matched camera pose.
4. WHEN streets and the canal are viewed, THE Place SHALL show broad wet-stone specular and puddle patches, and reflective canal water with warm reflections and ripples.
5. THE Place SHALL add no ambient occlusion pass or dependency, SHALL add no render target except the opt-in water-only prototype authorized in decision 56, and SHALL keep the added geometry and draw calls within the measured budget recorded at integration.
6. WHEN the flagged production preview shows the sunken canal in neutral or warm light, THE Place SHALL expose the water surface between the banks, separate its value and ripple response from adjacent paving, and keep the water visible on both sides of the bridge. Solid ground SHALL NOT overdraw the open channel. The default preview SHALL NOT require the opt-in reflection prototype authorized in decision 56.
7. WHEN the reversible atmosphere study is explicitly enabled on the production preview, THE Place SHALL use horizon-matched linear fog with volumetric fog off and SHALL keep practical lights dominant in the warm state while retaining visible material and street hierarchy. WHEN the study is absent, THE Place SHALL retain the existing rendering configuration.
8. WHEN the optional procedural environment atlas cannot be used, THE atmosphere candidate SHALL remain playable with no atlas. WHEN an atmosphere candidate is proposed for adoption, THE review SHALL require matched-camera neutral/warm visual evidence and valid release-build frame-time measurement; candidate implementation alone SHALL NOT change a default.

### Requirement 5: Integrate without breaking working contracts

**User Story:** As the owner, I want the visual reset to preserve the working app, so that the demo still saves, selects, and navigates correctly.

#### Acceptance Criteria

1. WHEN the production primary page opens with zero notes, THE Place SHALL render the reset scene without sample data or placeholder threads.
2. WHEN a note is saved, THE Place SHALL add its building without a reload and SHALL preserve every existing placement, facing, anchor, and selection identity.
3. THE Place SHALL preserve the four comparison masses, the `?blockout` and `?forms` review routes, camera clearance, and Task 1 review evidence.
4. WHEN the original round-two checkpoint is reviewed, THE review SHALL retain its eight integrated gameplay-camera images in `~/nocity-morning-review/round2/` as before-state evidence covering overview in both lights, street, plaza, canal, café, apartment, and landmark, judged side by side with the references.
5. WHEN Kiro verification runs for this spec, it SHALL run once at the Checkpoint or freeze boundary, not once per task.
6. WHILE the C2 hybrid is under review, THE Place SHALL keep the primary page unchanged and provide a separately selectable preview. The preview shall not substitute for primary-page Save, selection, reload, or zero-note evidence. An irreversible replacement requires owner review.
7. WHEN the production preview is opened with the target45 option, THE Place SHALL apply the measured rendering preset without changing scene data, review poses, or the unflagged configuration. WHEN the option is omitted, THE Place SHALL retain its baseline rendering settings.
8. WHEN the target45 option is evaluated, THE review SHALL compare the actual production preview with and without the option using matched neutral and warm views and a repeatable release-build benchmark. Preview results SHALL NOT stand in for the occupied and zero-note motion protocol in `city-renderer` Requirement 7.
9. WHEN a flagged production composition refinement changes ambient placement, THE Place SHALL preserve stored thread identity and site binding, the growth contract, entrance accessibility, the channel and crossing geometry, and functional route connectivity. The rendered tower and railway SHALL be registered with clearance volumes for their actual placement, and their configuration SHALL remain reversible without a change to the primary route.
10. WHEN the flagged live preview loads stored Markdown, THE Place SHALL project valid start and follow-up records through the existing reducer and assembly without writing notes on load. WHEN a stored continuation advances a café or apartment below its growth cap, THE Place SHALL render the changed form with the same site, thread, facing and entrance after reload. WHEN the user closes the reader and selects the same building again, THE reader SHALL reopen the same note without recording a thread-state Reopen action.
11. WHEN a committed continuation renders visible architectural growth in the live preview, THE review SHALL show the changed structure inside the usable, unmasked viewport without a disruptive camera reframe. This evidence SHALL NOT be inferred from a masked parity capture or a growth counter.

## Correctness Properties

### Property 1: Composition is deterministic and placement-preserving

*For any* two calls to the place composition, the returned data SHALL be deeply equal and every reserved site SHALL keep its existing footprint, facing, entry, and approach.

**Validates: Requirements 1.1, 1.2, 5.3**

### Property 2: Ambient architecture respects envelopes and neighbours

*For any* ambient mass seed, the generated geometry SHALL stay within its volume footprint except for a roof overhang of at most 0.25 world units, and adjacent seeds SHALL differ in eave height by at least 0.8 or in roof type.

**Validates: Requirements 3.1, 3.2**

### Property 3: Every review anchor is usable and distinct

*For any* required review anchor, the camera state SHALL be finite, within the orbit limits, and distinct from the other anchors, and the eight capture names SHALL map to an existing anchor.

**Validates: Requirements 5.4**

### Property 4: Canal water stays continuous through bends and crossings

*For any* interior station along the production canal centerline and sampled point in the central 70 percent of its width, the rendered water geometry SHALL cover that point, including beneath the crossings.

**Validates: Requirements 1.5**

### Property 5: Landmark placement and clearance use the same world envelope

*For any* supported tower footprint, cardinal facing, and world anchor, the world-space mesh after the scene's vertical placement SHALL remain within its registered camera protected volume, and the front entrance SHALL stay at the supplied approach.

**Validates: Requirements 1.6, 3.4, 5.9**
