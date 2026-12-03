# City Renderer Task 5.1/5.2 — authorized clean proof capture

**Run:** `proof-authorized-20261204-035848`
**Commit:** `2fac585` (`2fac58558016ee47793d150182bb2853b4dc8be1`) — `city-renderer: task 5.2 - property 5 proof invariance`
**Clean tree:** `git diff 2fac585 -- src/render/assembly src/render/cityBlockout.ts scripts/bench/city-blockout-shots.mjs` is empty.
The only working-tree modifications are the orchestrator's pre-existing `.kiro/**` and `docs/decisions.md` changes; none are under the proof paths.

## Capture

- Command: `node scripts/bench/city-blockout-shots.mjs --proof --run=proof-authorized-20261204-035848`
- Result: **24/24 ok — 0 missing, 0 failed, 0 missing-file, 0 missing-pose**
- Build `release`, backend `webgpu`, viewport 1366 × 768, DPR 1, tier `high`, settle 1500 ms
- Lights: neutral (midday, clear) and warm (dusk, clear)
- Git SHA recorded by the capture harness in `manifest.json` and `proof.json`: `2fac585`
  (the harness records the short SHA; the full SHA is the one above)

## Poses (matched initial/developed × neutral/warm, 24 shots)

`probeStreet`, `proofClose`, `probeOblique`, `probeEntrance`, `probeRoof`,
`proofRear` (rear/lane-side pose added in the review repairs; target (2, 0.9, 2.8),
yaw 335, pitch 32, distance 12).

## Self-inspection

- **Rear (`proofRear`, neutral and warm):** the plinth runs continuously under the
  developed main bay and annex; the rear strip is supported and visible as the stone
  base band. The annex roof step is visible.
- **Developed street (`probeStreet`):** the mass reads as a wider ground-floor café
  with a lower east annex; the door and both glazing volumes are separated by masonry.
- **Developed close (`proofClose`):** clear wall pier between the door and each pane;
  no glazing volume intersects the door volume. Horizontal wing, not a storey.

## Measured result (site `0:0:0:0`)

| Measure | Initial | Developed | Delta |
| --- | --- | --- | --- |
| Bounds x | 0.775…3.225 | 0.39…3.61 | width 2.45 → 3.22 (+0.77, +31.4%) |
| Bounds z | 1.0…3.04 | 1.0…3.29 | depth 2.04 → 2.29 (+0.25) |
| Bounds y | 0.12…3.36 | 0.12…3.68 | height 3.24 → 3.56 (+0.32, +9.9%) |
| Wall width | 2.35 | 3.08 | +0.73 (+31.1%) |
| Roof part top | 3.17 | 3.52 | +0.35, roof step, no storey |
| Ground footprint | 2.39 × 2.04 (4.876 m²) | 3.22 × 2.29 (7.374 m²) | +2.498 m² |
| Boxes | 10 | 19 | +9 |
| Entry anchor | (2, 1.28, 1.0) | identical | unchanged |
| Approach anchor | (2, 0.12, −0.6) | identical | unchanged |
| Sign anchor | (2, 2.42, 1.04), 1.02 × 0.26 | identical | unchanged |

State snapshot held constant: `{ threadId: 'cafe-assembly-proof', title: 'Assembly proof cafe',
district: 'Work', entryCount: 1, reopened: [], beacon: false }`.

All invariants true: sameThreadId, sameFamily, sameSiteKey, sameFacing,
sameEntryAnchor, sameApproachAnchor, sameSignAnchor, keepsFoundationCore,
sameEntranceBoxes, entranceOnEntryLine, signOnFrontage, frontageFixed,
frontageClearOfDoor, foundationSupportsWalls, bothFitEnvelope, horizontalGrowth,
notSecondStorey, stateUnchanged. `repeatable: true`.

## Comparison to previous run `proof-repair-20261204-0403`

- That run was captured on the repaired working tree at old HEAD `a2c7800`; this
  run is the committed revision `2fac585`.
- **Content identical:** `initial.boxes`, `developed.boxes`, `comparison`,
  `invariants` and `state` are exactly equal to the previous run. Only `run`,
  `gitSha` and `generatedAt` differ.
- **Images:** byte hashes differ (renderer sampling/AA noise, no geometry change).
  Normalized cross-correlation against the previous run is 0.9994–0.9995, and an
  amplified difference image shows only thin edge noise, no displaced or doubled
  geometry. No material visual change.

## Staged files

- `proof.json` — run id, `gitSha`, measurements, invariants, both assembled forms
- `manifest.json` — 24 shot entries, all `ok`, build/backend/viewport, `gitSha`
- `shots/` — all 24 PNGs (full set kept; initial/developed × neutral/warm × 6 poses
  are all unique and needed for the review)
- `capture.log` — capture transcript (24/24 ok)
- `summary.md` — this record

No `docs/**` files were edited. No code or test changes were made for this capture.
