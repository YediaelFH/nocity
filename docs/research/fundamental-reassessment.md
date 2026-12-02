# Nocity fundamental reassessment

This document preserves the reasoning and evidence behind the December 3, 2026 direction. The North Star image was supplied locally and is not included in the repository. It describes an artistic ambition, not an approved floor plan, asset list, or single camera composition.

**Approved decisions** are in [decisions #44–#45 and #48](../decisions.md#playable-city-reassessment). **Delivery order and the integrated proof** are in the [hackathon roadmap](../implementation-plan.md#hackathon-roadmap). This is research, not a Feature Spec.

## Verified findings

The browser evidence is from the existing spike at `21b0978`, captured with Playwright CLI in Chromium on WebGPU at 1366 × 768. Dev captures diagnose appearance and camera behavior; they are not new release performance measurements.

![Existing Nocity: low-angle comparisons, front, side, rear, roof, and a close orbit obstructed by a neighbor](shots/reassessment/contact-sheet.jpg)

Contact sheet, left to right: top row — 15-building low-angle view, the same 50-building view, 15 buildings without fog, façade front; bottom row — side, rear, roof, close-orbit obstruction. The low-angle comparisons used `?bench&city=15` or `city=50`, `seed=2026`, `time=dusk`, `weather=rain`, `quality=high`, and `view=low-angle`; the third adds `off=fog`.

| Finding | Evidence and consequence | Where it matters |
| --- | --- | --- |
| **Empty sightline** | At the same low angle, 50 buildings did not fill the end of the lane compared with 15. Turning fog off made the scene boundary clearer. The reference image instead suggests a sequence from foreground to street to distant context. Note count and effects are not substitutes for composition. | [Decision #44](../decisions.md#playable-city-reassessment) · [opening-place milestone](../implementation-plan.md#cohesive-opening-place) |
| **Façade quality and orbit** | A four-storey shophouse had differentiated sides, but the shopfront was a thin visual surface in front of a solid wall. A permitted close camera pose entered a neighboring building's bounds and mostly obscured the frame. Different side functions, openings with depth, and camera clearance matter more than duplicating front decoration. | [Opening place and architectural growth](../implementation-plan.md#cohesive-opening-place) · [visual approval](../implementation-plan.md#integrated-playtest) |
| **Reopen after the floor cap** | A read-only probe added `reopen` as entry 13. History kept the event and the beacon switched off; no reopen band was visible because there was no thirteenth floor. The existing core suite passed 113/113. | [Decision #45](../decisions.md#playable-city-reassessment) · [thread history milestone](../implementation-plan.md#functional-pkm) |
| **Historical import can move a building** | An older start claiming the same explicit `(0,0)` lot displaced an already placed thread to `(1,0)`, in either input enumeration order. This is deterministic for a fixed set, but not stable across all changes to the set. Legacy ordering rules remain recorded in [decisions #19 and #22](../decisions.md). | [Finding #47](../decisions.md#playable-city-reassessment) · [portability milestone](../implementation-plan.md#functional-pkm) |
| **Rendering and asset evidence are bounded** | The [legacy release benchmark](bench-after-task-3.md) showed that batching cut draw calls from 2,385 to 601 in the 50-building midday overview; several rainy close views still had p95 near 33 ms. PlayCanvas 2.24.3 supports [runtime GLB assets](https://api.playcanvas.com/engine/classes/ContainerResource.html#instantiaterenderentity); no new asset pipeline was tried. Blender was not found on `PATH` during the audit. | [Decision #46](../decisions.md#playable-city-reassessment) · [release checks](../implementation-plan.md#release-and-submission) |

## Alternatives and trade-offs

- **Composition:** Public-space features alone are easy to distinguish from notes but may not provide enough depth at street level. Urban support structures can add depth, but must not masquerade as selectable notes. A few composed places can stretch the art budget; a single hero angle cannot stand in for an orbit.
- **Asset production:** Code-authored profiles and modules give a small team reproducible proportions and fast iteration. Whole authored buildings give direct art control but are costly to vary, grow, and keep coherent across heights. An offline tool such as Blender may help with curves, UVs, or baking; licensed textures and props may help with high-effort details. Neither is a proven dependency for this release. See the [Blender glTF exporter limitations](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html).
- **Interiors:** Flat or parallax representations may suffice for distant windows. A geometrically shallow room can support the café's prominent openings without the cost of a fully modeled or navigable building. Readable foreground geometry and believable light matter more than decorative density.
- **Growth and land:** Building-specific changes within a reserved envelope trade some freedom for stable routes and positions. Taking adjacent free lots may improve variety but complicates deterministic replay and conflict handling. Keeping all development solely in the thread panel would protect readability at the cost of losing visible growth.

## Proposed decisions — not approved

These are options carried forward from the draft `playable-city`, not product rules. Confirm them only in the first relevant feature's requirements review.

| Proposal | Where to review |
| --- | --- |
| Assign café or apartment with a frozen mapping from the thread ID; do not infer meaning from text or reroll when the catalog grows. | [Two growth models](../implementation-plan.md#two-architectural-growth-models) |
| Let the first ordinary continuation trigger one physical change per family: café seating within its site; apartment adds a storey. Explain and reopen remain independent. | [Two growth models](../implementation-plan.md#two-architectural-growth-models) |
| Offer two clearly labeled, ordinary Markdown threads as an optional example in an empty workspace. The judge continues each through the same controls as a personal thread. | [Integrated playtest](../implementation-plan.md#integrated-playtest) |
| Identify swappable parts by stable role, bounds, and connection points so compatible visual changes do not alter knowledge or growth rules. | [Two growth models](../implementation-plan.md#two-architectural-growth-models) |
| Preview imports and reject a candidate that would move or remove an already placed thread. Do not redesign the legacy resolver just to ship the slice. | [Functional PKM and portability](../implementation-plan.md#functional-pkm) |

## Untested hypotheses

- **Minimum art quality:** one visually complete opening place and a shallow café interior can communicate the North Star at lower detail in both neutral and warm light. Verify actual shots and motion with the owner before broad asset production. See the [visual gate](../implementation-plan.md#integrated-playtest).
- **Asset reuse and cost:** two distinct building families can share parts and materials without looking interchangeable or exceeding the reference laptop budget. Verify the second real family and the [release route](../implementation-plan.md#release-and-submission), not just one asset export or single view.
- **Playtest discoverability:** a first-time judge can find capture and both examples without narration or a developer route. Test that in a fresh browser rather than assuming the flow is apparent.

## Deferred problems

General conflict reconciliation for incompatible imported lots, retrofitting the legacy reopen band, growth into neighboring lots, branching growth, more families, navigable interiors, and full North Star fidelity are not hackathon prerequisites. The old [render-pipeline](../../.kiro/specs/render-pipeline/tasks.md) remains paused; its research, tests, task history, and benchmarks stay intact.
