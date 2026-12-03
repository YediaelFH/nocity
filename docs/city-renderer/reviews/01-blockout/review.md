# City Renderer: Blockout Review

**Owner decision:** Approved for the blockout gate by delegated checkpoint review under the 2026-12-03/04 owner authorization window, from the recorded evidence and an independent scope/invariant review. The owner may revoke. A build, screenshot set, or geometry test alone does not substitute for this review.

## Implementation verification

The Task 1.3 code is committed at `e1ed26b` (full SHA `e1ed26bf62719f4e2c581714bcb211b67eb0c0ec`). There were no tracked code changes under `src/render/**` or `scripts/bench/city-blockout-shots.mjs` after that commit. Typecheck, the production build, and the Vitest suite pass. The clean capture is **42/42 ok**, 0 missing/failed, from the release engine on WebGPU at 1366 × 768, DPR 1, in neutral midday/clear and warm dusk/clear.

The clean run is `blockout-approved-20261204-0216`. This record covers the approved composition; the four manual masses remain review-only and are not an assembly-contract proof or production growth.

## Reproduce

At `e1ed26b`, open `?blockout` for the zero-note place and `?blockout&comparison=1&overlay` for the four manual forms and site anchors. Use the review controls to inspect the overview, street, lane, reserved site, seam, site, canal, railway, and west/north/south perimeter views. For a repeatable capture:

```sh
node scripts/bench/city-blockout-shots.mjs --run=blockout-approved-<time>
```

Use a fresh run name on subsequent runs. The clean run is `blockout-approved-20261204-0216`; the complete 42-shot raw run remains under ignored `bench-results/`, and the [review manifest](shots.manifest.json) records the 17 selected repository shots. The raw comparison is reproduced in [comparison.json](comparison.json).

## Evidence reviewed

- **Composition and expansion:** [neutral overview](shots/neutral-zero-overview.png) and [warm overview](shots/warm-zero-overview.png). The viaduct is slim and set back, the dense city continues behind it, and the canal stays visible in the foreground/middle ground. The [west](shots/neutral-zero-perimeter-west.png), [north](shots/neutral-zero-perimeter-north.png), and [south](shots/neutral-zero-perimeter-south.png) perimeter views show continuous frontage and roofs instead of an apron.
- **Route, lane, and frontage:** [neutral street](shots/neutral-zero-street.png), [warm street](shots/warm-zero-street.png), and [neutral lane](shots/neutral-zero-lane.png). The continuous but varied lane frontage, the landmark/focal point, and the public rooms along the route read as one place.
- **Canal:** [neutral canal overview](shots/neutral-zero-canal-overview.png), [neutral canal close](shots/neutral-zero-canal-close.png), and [warm canal close](shots/warm-zero-canal-close.png). Continuous water between narrow footbridges; the primary lane has a stepped arch with a visible soffit, and the towpath/railing and planting run continuously along both banks. The canal lies outside every reservable envelope, frontage, sidewalk approach and sidewalk strip.
- **Elevated railway:** [neutral railway overview](shots/neutral-zero-railway-overview.png) and [warm railway close](shots/warm-zero-railway-close.png). Piers, deck, rails, sleepers, catenary posts, and a static train silhouette behind the north frontage; the city behind remains visible. Ambient only, with no simulation or ridership.
- **Public rooms and empty sites:** [empty reserved site](shots/neutral-zero-reserved.png) and [seam](shots/neutral-zero-seam.png). The fountain plaza, market terrace, pocket park, and canal-side promenade share paving and planting across their empty sites instead of repeating per-site pads. Every replaceable detail box is clamped inside its own site footprint (0.06 margin); the seam keeps route, sidewalk, and frontage aligned across the canal bridge.
- **Four manual forms:** [warm compare street](shots/warm-compare-street.png) at the north frontage and [neutral site/entrance overlay](shots/neutral-compare-overlay.png). The [comparison measurements](comparison.json) are unchanged: `sameEnvelope`, `entranceAligned` and `bothFitEnvelope` are all true for both pairs (café height ×1.099, apartment height ×1.537), with the same four site keys and lots.

## Decision rationale

The approved evidence fixes the three material failures that blocked the first two attempts: the perimeter no longer ends at a staged edge, the canal reads as continuous water with real bridges instead of rectangular basins, and the elevated railway is present as layered ambient context rather than a wall. Public space is grouped into a few rooms, the empty sites belong to those rooms, and the four manual forms keep their envelopes and entrance anchors. The remaining limits are blockout fidelity, not composition failures.

## Superseded evidence

- [`superseded/`](superseded/) — the original rejected review set (attempt 1: isolated pads, a staged perimeter, and no canal or elevated railway), with its review, manifest, comparison and shots.
- [`superseded/revision-1/`](superseded/revision-1/) — the first Task 1.3 revision (attempt 2), with its manifest, comparison and shots.
- [`superseded/revision-2/`](superseded/revision-2/) — the pre-invariant repair set (attempt 3), archived with its manifest, comparison and shots.

## Known limits

The composition is still a blockout: ambient architecture is simplified box massing, and the public rooms use the shared blockout materials rather than final assets. The viaduct runs in the north street, so its parapet partly hides the lower train body in low side views; the train roof, windows, and the city behind remain visible in the overview and railway views. The warm (dusk/clear) pass uses a review-only directional fill to stay readable; this is evidence lighting, not final art direction, and the water still reads darker at dusk than at midday. The invariant repair moved the viaduct 0.8 units toward the frontage and thinned the greater-city rows by 0.5 units; the clean shots show no new clipping or gap and the accepted composition is unchanged. The manual forms test spatial feasibility only; they are not note buildings, an assembly-contract proof, or production growth. Seventeen of the 42 captured shots are archived here; the full raw run stays under ignored `bench-results/`.
