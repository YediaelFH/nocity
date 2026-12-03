# City Renderer: Contract Feasibility Review

**Decision:** **B — minimal assembly boundary with café and apartment assemblers.** B was selected by delegated checkpoint review under the 2026-12-03/04 owner authorization window, and its working café proof was accepted at Task 6. The owner may revoke. This closes contract feasibility, not final asset quality; final forms and materials remain Task 7.

## Probe setup

- Review-only fixture built through `Descriptor → buildBlueprint` at the approved café site `[0,0]` (`0:0:0:0`, north, yaw 180, entry `(2, 1)`).
- A review-only café module is registered explicitly; a control build with the global registry falls back to `shophouse`, and the probe build reports `blueprintArchetype: 'cafe'`. No fallback and no separately staged mesh.
- Fixed: thread `cafe-contract-probe`, title, district, seed, beacon `false`, reopened `[]`, site, facing and entrance. Only `floors` changes, 1 → 2. Shape fields are identical; `archetype` is overridden only to prevent fallback.
- Clean run `probe-authorized-20261204-031040`, commit `998b2b49d14ec4c414c3af360fb4f958ab270393`, 32/32 shots, release/WebGPU, 1366 × 768, DPR 1, neutral and warm. Sixteen representative shots are archived here; [manifest](manifest.json) and [probe measurements](probe.json) are reproducible.

## Measured result

| Measure | Initial (floors 1) | Changed (floors 2) | Delta |
| --- | --- | --- | --- |
| World bounds x | 0.526…3.474 | 0.342…3.474 | width +0.184 |
| World bounds y | 0.12…1.622 | 0.12…2.694 | height +1.072 |
| World bounds z | 1.0…3.979 | 1.0…4.009 | depth +0.030 |
| Roof base / top | 1.072 / 1.502 | 2.144 / 2.574 | +1.072 |
| Door world / face | (2, 0.527, 1.025), z 1.0 | identical | unchanged |
| Sign anchor | (0, 1.008, 1.497) | identical | unchanged |
| Ground floor | 6 boxes | same 6 boxes | box-for-box identical |
| Overlay | scaffold 12 + sign 1 | sign only | scaffold lost |

## Negative results

1. **Fake floor count.** `floors` is the only changed input, and it also owns `isScaffold` (`true → false`). The changed form silently drops the scaffold overlay, a thread-state cue. A ground-level lateral wing would require the upper-floor path to ignore `floorIndex`, overloading the count.
2. **Unintended café height.** Height and roof top rise by exactly one floor (1.072); `roofBase` moves 1.072 → 2.144. The floor loop produces a second storey, not a horizontal café wing. The initial probe mass maxY is 0.483× the approved manual café mass.
3. **Decoration does not conceal the mismatch.** With decoration removed, the height delta is still 1.072; the 25 decoration boxes never restore a ground-level footprint.
4. **Fit.** The identity-seeded depth (2.932) exceeds the 2.7 site depth. Initial rear overhang 0.279 stays inside the 0.3 setback; changed rear overhang 0.309 is 9 mm past the setback, and the west edge is 0.008 past the footprint. `fitsEnvelope` is false for both; the changed form crosses the tile edge (`z max 4.009 > 4`).
5. **Special cases spread across seven surfaces.** A truthful A would need an architectural intent field on `Descriptor`/`generateDescriptor`, `ArchetypeModule`/`FloorContext`, `buildBlueprint`/`roofBase`, a deliberate registry entry, renderer-side entrance/access/bounds anchors (the `Blueprint` exposes none), a projection without note semantics, and a property test able to build intent-only pairs. That is a shared-contract change disguised as a family exception.

## A/B evaluation

**A — reuse legacy path:** rejected. The anchors are stable, but the input is untruthful (floor count doubles as architectural intent and scaffold state), the geometry is vertical rather than a horizontal café wing, decoration does not mask the mismatch, and the exception spreads across seven surfaces. It fails every A criterion except stable anchors.

**B — minimal boundary + two assemblers:** selected. Shared inputs are identity, site/anchors, deterministic seed, and an explicit `intent: 'initial' | 'developed'`; shared outputs are structural parts, conservative bounds, and stable entry/approach/sign anchors. Café and apartment assemblers own their spatial rules. Labels, selection, and authoritative thread state stay outside both. No floor-count semantics and no note-state cue in architecture.

## B proof accepted (Task 6)

The working proof is committed in `9a729df` (boundary/assembler/proof) and `2fac585` (Property 5 test), with the clean capture run `proof-authorized-20261204-035848` at `2fac585`, 24/24 shots, release/WebGPU, 1366 × 768, DPR 1, neutral and warm. Evidence is under [proof/](proof/) (24 shots, manifest, proof.json, summary, capture log).

- Width 2.45 → 3.22 (+31.4%); wall width 2.35 → 3.08 (+31.1%); height 3.24 → 3.56 (+9.9%) with one roof step; ground footprint +2.498 m². The developed form reads as a ground-level café wing, not a second storey.
- Entry `(2, 1.28, 1.0)`, approach `(2, 0.12, -0.6)`, sign `(2, 2.42, 1.04)` and the frontage plane are unchanged. The door box is identical; the plinth core keeps its top and front edge and extends under the full developed wall footprint, including the rear strip.
- The frontage glazing no longer intersects the door volume; `frontageClearOfDoor` and `foundationSupportsWalls` are explicit invariants with tests.
- Property 5 (`assembly.property.test.ts`, 100 runs, tagged) proves repeatability, stable anchors, structural change, and that title, district, entry count, reopened entries, and beacon never change geometry.
- The proof is review-only at `?blockout&proof=1`; no note/thread/user-control wiring.

**Gate:** Task 6 accepted. The manual blockout masses remain spatial evidence only; the final initial forms, materials, and ambient architecture are Task 7.

## Boundary sketch (decision evidence, not implemented)

```text
AssemblyInput
  threadId, family, site: SitePlacement, seed, intent: initial | developed
AssemblyOutput
  family, intent, parts[], bounds, anchors { entry, approach, sign }
```

Affected surfaces: new pure assembler modules/types; `assembleProofData` for the Task 5.2 property; the scene/building builder consumes `AssemblyOutput` for knowledge buildings; no change to `resolveLots`, `reduceThreads`, note storage, or the lot mapping. The legacy kit/descriptor remains reference, not the production growth path.

## Gate status

Task 6 is accepted on the evidence above. Task 7 now owns the complete café and apartment initial forms, their materials, and the final ambient architecture; this record does not accept final art. The manual blockout masses remain spatial evidence only.
