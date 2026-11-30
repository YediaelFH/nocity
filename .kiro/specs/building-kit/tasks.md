# Implementation Plan: Building Kit

## Overview

This plan builds the kit contract first (types, seeds, registry, overlays, Assembler, contract tests), then the renderer side (box mesher and gallery), then the remaining archetype and decoration modules. After task 12, each module task is independent: it adds one file, or a few, in `src/core/kit/archetypes/` or `src/core/kit/decor/`, and the contract tests check it automatically.

Conventions for every task:

- Code in `src/core/kit/` is pure TypeScript in strict mode: no DOM, no PlayCanvas, no IndexedDB, no `Date.now()`, no `Math.random()`.
- Tests sit next to the code as `*.test.ts` and run with `npx vitest run` (never watch mode).
- Property tests use fast-check with `{ numRuns: 100 }` or more and start with `// Feature: building-kit, Property K<n>: <property text>`.
- Each numbered top-level task is one commit. The message names the spec and the task, for example `feat(building-kit): task 5 shophouse archetype`. Checkpoints only commit if they needed fixes.
- Module tasks follow the "Adding a module" checklist in `design.md`.

## Tasks

- [ ] 1. Define kit types and constants (commit: `feat(building-kit): task 1 types and constants`)
  - [ ] 1.1 Create `src/core/kit/types.ts` with `MaterialId`, `Box`, `Vec3`, `SlotKind`, `Facing`, `Slot`, `SignAnchor`, `Part`, `GroundPart`, `RoofPart`, `Frame`, `Rng`, `FloorContext`, `RoofContext`, `ArchetypeModule`, `DecorationModule`, `DetailLevel`, and `Blueprint` as in the design
    - _Requirements: 1.1, 1.2, 3.1, 3.4, 4.1_
  - [ ] 1.2 Create `src/core/kit/constants.ts` with `TILE_SIZE`, the three budgets, `ROOF_MAX_HEIGHT`, `SLOT_FILL_RATE`, `LOW_DETAIL_KEEP`, `RESERVED_MATERIALS`, and `BEACON_BEAM_HEIGHT`
    - _Requirements: 4.5, 5.6, 6.3, 6.5, 7.1_

- [ ] 2. Implement seeds and the frame (commit: `feat(building-kit): task 2 seeds and frame`)
  - [ ] 2.1 Create `src/core/kit/seed.ts` with `floorSeed`, `roofSeed`, and `subRng`, using `fnv1a32` and `mulberry32` from `src/core`
    - _Requirements: 2.2_
  - [ ] 2.2 Create `src/core/kit/frame.ts` with `frameOf(descriptor)`
    - _Requirements: 6.1_
  - [ ] 2.3 Write `src/core/kit/seed.test.ts`: fixed seed values, and different floor indices give different seeds
    - _Requirements: 2.2_

- [ ] 3. Build the module registry (commit: `feat(building-kit): task 3 module registry`)
  - [ ] 3.1 Create `src/core/kit/registry.ts` with `buildRegistry`, `registry` (discovered with `import.meta.glob`, excluding `*.test.ts`), `archetypeFor` with the `shophouse` fallback, and `decorationsFor`
    - _Requirements: 1.3, 1.4, 3.2, 3.3, 4.2, 4.3_
  - [ ] 3.2 Write `src/core/kit/registry.test.ts`: sorting by id, duplicate ids throw with the id in the message, fallback, and `decorationsFor` filtering by `fits` and `archetypes`
    - _Requirements: 1.4, 3.2, 3.3, 4.2, 4.3_

- [ ] 4. Add box helpers and reference decorations (commit: `feat(building-kit): task 4 box helpers and reference decorations`)
  - [ ] 4.1 Create `src/core/kit/boxes.ts` with `box`, `slab`, `within`, and `clampToSlot`
    - _Requirements: 4.6_
  - [ ] 4.2 Create `src/core/kit/decor/ac-unit.ts` (fits `facade`), `src/core/kit/decor/plant-pot.ts` (fits `ledge`, `balcony`, `ground`, `roof`), and `src/core/kit/decor/awning.ts` (fits `facade`, uses `fabric`)
    - _Requirements: 4.1, 4.6, 5.6, 10.2_

- [ ] 5. Build the shophouse reference archetype (commit: `feat(building-kit): task 5 shophouse archetype`)
  - [ ] 5.1 Create `src/core/kit/archetypes/shophouse.ts`
    - Ground floor: shopfront with `glass`, a rolling `shutter`, a `door`, a sign anchor above the shopfront on the south facade, and `facade` and `ground` Slots
    - Upper floor: narrow `wall` block with `window` boxes, a `trim` ledge, and `facade` and `ledge` Slots; no dependence on the floor count
    - Roof: a parapet or roof shape chosen from `frame.roofStyle`, a beacon anchor at the highest point, and `roof` Slots
    - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 10.1_

- [ ] 6. Build the overlays (commit: `feat(building-kit): task 6 overlays`)
  - [ ] 6.1 Create `src/core/kit/overlays.ts` with the scaffold, reopen bands, sign, and beacon lantern and beam as in the design
    - _Requirements: 2.4, 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 6.2 Write `src/core/kit/overlays.test.ts`: scaffold at 1 floor only, one band for `reopenedFloors: [2]` in Floor_Band 2, beacon on and off, one sign
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [ ] 7. Build the Assembler (commit: `feat(building-kit): task 7 assembler`)
  - [ ] 7.1 Create `src/core/kit/blueprint.ts` with `buildBlueprint(descriptor, detail, reg = registry)` and `fillSlots` as in the design
    - Four draws per Slot whatever the outcome, weighted pick with the pick draw, `subRng` for each decoration, low detail keeps priority < 0.5
    - _Requirements: 1.1, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 4.4, 4.5, 7.1, 7.2_
  - [ ] 7.2 Create `src/core/kit/index.ts` that re-exports the public types, constants, `buildBlueprint`, `registry`, and the helpers in `boxes.ts`; do not export `arbitraries.ts`
    - _Requirements: 1.1_
  - [ ] 7.3 Write `src/core/kit/blueprint.test.ts`: an empty Slot stays empty, exactly four draws per Slot with a counting Rng, and an unknown archetype uses `shophouse`
    - _Requirements: 1.4, 4.4, 4.5_

- [ ] 8. Write the contract property tests (commit: `test(building-kit): task 8 contract properties`)
  - [ ] 8.1 Create `src/core/kit/arbitraries.ts` with the Descriptor and Slot arbitraries from the design
    - _Requirements: 8.1_
  - [ ] 8.2 Write properties K1–K7 in `src/core/kit/contract.test.ts`, run once per registered archetype module with `describe.each`
    - **K1** same input gives the same Blueprint. **K2** adding a floor keeps the floors below. **K3** title, district, beacon, and reopened floors do not change floors or roof. **K4** bounds for boxes and Slots. **K5** budgets at high detail. **K6** overlays carry the meaning and modules emit no Reserved_Material. **K7** low detail is a subset of high detail
    - **Validates: Requirements 1.2, 2.1, 2.3, 2.4, 3.5, 5.1–5.6, 6.1–6.5, 7.1, 7.2, 8.1, 8.2, 8.4**
  - [ ] 8.3 Write property K8 in `src/core/kit/contract.test.ts`, run once per registered decoration module and Slot_Kind it fits
    - **Validates: Requirements 4.6, 5.6, 8.3, 8.4**

- [ ] 9. Checkpoint: kit core
  - Run `npx vitest run` and `npx tsc --noEmit`. Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Build the box mesher (commit: `feat(building-kit): task 10 box mesher`)
  - [ ] 10.1 Create `src/render/boxMesh.ts` with `boxesToMeshes(boxes, materials)`: one mesh per Material_Id, positions, normals, and world-scale UVs
    - _Requirements: 9.1_
  - [ ] 10.2 Create a simple Material_Id to `StandardMaterial` table for the gallery, with palette colors for `wall` and `trim` and accent colors for `fabric` and `neon`
    - _Requirements: 9.1_

- [ ] 11. Build the gallery (commit: `feat(building-kit): task 11 gallery`)
  - [ ] 11.1 Create `src/render/gallery.ts` with archetype rows at 1, 4, and 12 floors (12 floors with `reopenedFloors: [5]` and a lit beacon), a decoration row per module and Slot_Kind, DOM labels, drag to rotate, wheel to zoom, and a High/Low toggle
    - _Requirements: 9.2, 9.3, 9.4_
  - [ ] 11.2 Route `?gallery` in `src/main.ts` to `createGallery(canvas)` instead of the city scene
    - _Requirements: 9.2, 9.4_

- [ ] 12. Checkpoint: owner review in the gallery
  - Run `npx vitest run` and `npx tsc --noEmit`, start `npm run dev`, and ask the owner to review `?gallery` on a laptop and a phone. Record any style change in `visual-style.md` before continuing.

- [ ] 13. Apartment archetype (commit: `feat(building-kit): task 13 apartment archetype`)
  - Create `src/core/kit/archetypes/apartment.ts`: balconies, AC spots, and laundry spots on upper floors; a lobby ground floor
  - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1–6.5_

- [ ] 14. Cafe archetype (commit: `feat(building-kit): task 14 cafe archetype`)
  - Create `src/core/kit/archetypes/cafe.ts`: a glass ground floor with a fabric awning spot and outdoor seating `ground` Slots; cozy upper floors with window boxes
  - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1–6.5_

- [ ] 15. Slim tower archetype (commit: `feat(building-kit): task 15 slim tower archetype`)
  - Create `src/core/kit/archetypes/slim-tower.ts`: a narrower block with setbacks that come from the floor index only, and a water tank or antenna spot on the roof
  - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1–6.5_

- [ ] 16. Garden house archetype (commit: `feat(building-kit): task 16 garden house archetype`)
  - Create `src/core/kit/archetypes/garden-house.ts`: climbing plants, window flower boxes, and a roof garden
  - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1–6.5_

- [ ] 17. Market stack archetype (commit: `feat(building-kit): task 17 market stack archetype`)
  - Create `src/core/kit/archetypes/market-stack.ts`: stalls with tents and lanterns on the ground floor, homes above
  - _Requirements: 3.1, 3.4, 3.5, 5.6, 6.1–6.5_

- [ ] 18. Facade decorations (commit: `feat(building-kit): task 18 facade decorations`)
  - Add `balcony-rail`, `shutter-pair`, `flower-box`, `laundry-line`, and `wall-lamp` in `src/core/kit/decor/`
  - _Requirements: 4.1, 4.6, 5.6_

- [ ] 19. Roof decorations (commit: `feat(building-kit): task 19 roof decorations`)
  - Add `water-tank`, `solar-panel`, `roof-garden`, `antenna`, and `string-lights` in `src/core/kit/decor/`
  - _Requirements: 4.1, 4.6, 5.6_

- [ ] 20. Ground decorations (commit: `feat(building-kit): task 20 ground decorations`)
  - Add `bench`, `bicycle`, `crates`, `street-plant`, and `steam-vent` in `src/core/kit/decor/`
  - _Requirements: 4.1, 4.6, 5.6_

- [ ] 21. Final checkpoint: full test suite, type check, and gallery review
  - Run `npx vitest run` and `npx tsc --noEmit`, then review every module in `?gallery`. Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 8.4_

## Notes

- The cut order in `docs/implementation-plan.md` allows dropping tasks 15, 16, and 17. The Descriptor still draws all six archetypes; missing ones fall back to `shophouse` (decision #27).
- Decorative boards never carry text. The `sign` overlay is the only text on a building, and it shows the thread title only (`product.md`).
- Tasks 13–20 do not depend on each other. Each one adds new files only, so they can be done in any order or in parallel.
- No new runtime dependency is needed.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "2.2", "3.1", "4.1"] },
    { "id": 2, "tasks": ["2.3", "3.2", "4.2", "5.1", "6.1"] },
    { "id": 3, "tasks": ["6.2", "7.1"] },
    { "id": 4, "tasks": ["7.2", "7.3", "8.1"] },
    { "id": 5, "tasks": ["8.2", "8.3"] },
    { "id": 6, "tasks": ["9"] },
    { "id": 7, "tasks": ["10.1", "10.2"] },
    { "id": 8, "tasks": ["11.1", "11.2"] },
    { "id": 9, "tasks": ["12"] },
    { "id": 10, "tasks": ["13", "14", "15", "16", "17", "18", "19", "20"] },
    { "id": 11, "tasks": ["21"] }
  ]
}
```
