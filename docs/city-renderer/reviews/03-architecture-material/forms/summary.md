# City Renderer Task 7.1 — authorized forms capture

- Task: city-renderer Task 7.1 clean forms capture (visual revision).
- Revision: `a1b26d80d69463d5e2801f578c36b87046f0238a` (full SHA), base commit.
- Run id: `forms-authorized-20261204-052208`
- Build: release; backend WebGPU; viewport 1366 × 768, DPR 1.
- Result: **24/24 shots ok**, 0 missing, 0 failed. Neutral (midday/clear) and warm (dusk/clear).
- Page: `?blockout&forms=1`, review-only. Primary page, notes, storage and selection were not involved.

No tracked changes exist under `src/render/assembly/**`, `src/render/cityBlockout.ts`, or
`scripts/bench/city-blockout-shots.mjs` after the revision commit. This capture is
occupied-state forms evidence only; matched zero-note overview/street captures and
the formal two-state matrix are deferred to Task 12.1 and are not claimed here.

## Forms evidence

| family | site | width | depth | height | fit |
| --- | --- | --- | --- | --- | --- |
| café | `0:0:0:0` [0,0] | 2.45 | 2.04 | 3.24 | true |
| apartment | `0:0:2:0` [2,0] | 2.95 | 2.49 | 8.20 | true |

- Café anchors: entry `(2, 1.28, 1)`, approach `(2, 0.12, -0.6)`, sign `(2, 2.42, 1.04)`.
- Apartment anchors: entry `(10, 1.305, 1)`, approach `(10, 0.12, -0.6)`, sign `(10, 2.68, 1.04)`.
- Café interior depth planes behind the façade: 0.24, 0.36, 0.50, 0.62, 0.78,
  0.90, 0.95, 1.05, 1.55, 1.86 m.
- Exact structural data is in `shots/forms.json`; the captured camera states are in
  `shots/manifest.json`.

## Pose ids (actual)

- `forms-overview` uses `formsOverview` (high north angle, pitch 52, distance 40).
- `forms-street` uses `formsStreet` (clear bay under the viaduct, pitch 24, distance 9.5).
- `cafe-front` uses `probeEntrance`.
- `cafe-near` uses `cafeDepth` — the oblique close-up from the revision, **not** a proof pose.
- `apartment-front` uses `apartmentFront` (straight-on under-deck front, pitch 20, distance 8.5).

## Inspected shots (neutral and warm)

- `neutral-cafe-front.png`, `warm-cafe-front.png`
- `neutral-cafe-near.png`, `warm-cafe-near.png`
- `neutral-apartment-front.png`, `warm-apartment-front.png`
- `neutral-forms-overview.png`, `warm-forms-overview.png`
- `neutral-forms-street.png`, `warm-forms-street.png`

Entrances remain legible: the café shows the framed glazed door, lit interior,
counter/shelves and sign; the apartment shows the door, lit transom/sidelights,
wall lamps, steps and sign with no pier in front. Forms are unchanged from the
revision run: `shots/forms.json` is structurally identical (bounds, anchors,
parts and box counts). Raw PNGs differ only by sub-1% RMSE from presentation
nondeterminism (TAA and time-varying sign/window phase), with no material visual
change.

## Known limits (Task 7.2)

The elevated railway still occupies the north street. The under-deck street view
is tight: both entrances and signs read, but the apartment's left side and the
café's right side sit near the frame edges. Moving the viaduct behind the north
frontage, or opening a wider clear bay, would allow a cleaner wider street
composition. The overview keeps the viaduct low in frame, and the apartment front
is clear of piers.
