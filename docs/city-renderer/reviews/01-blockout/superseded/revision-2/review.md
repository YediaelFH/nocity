# City Renderer: Blockout Review

**Owner decision:** Changes requested on attempt 2 (delegated checkpoint review, 2026-12-04). The blockout is not approved. A targeted repair cycle is in progress.

## Implementation verification

Task 1.3 revised the composition on top of `3e33be9`. Typecheck, the production build, and all 279 Vitest tests (including 13 reserved-site checks) pass. The capture script completed 42/42 shots from the release engine on WebGPU at 1366 × 768, DPR 1, in neutral midday/clear and warm dusk/clear. The first rejected set remains under [`superseded/`](superseded/), with its own manifest and comparison.

This record covers the second attempt. Attempt 1 was rejected because the perimeter read as a stage, site furniture repeated, and the approved canal and elevated railway were absent.

## Reproduce

At the Task 1.3 working tree, open `?blockout` for the zero-note place and `?blockout&comparison=1&overlay` for the four manual forms and site anchors. Use the review controls to inspect the overview, street, lane, reserved site, seam, site, canal, railway, and west/north/south perimeter views. For a repeatable capture:

```sh
node scripts/bench/city-blockout-shots.mjs --run=blockout-revision-<time>
```

The recorded run is `blockout-revision-20261204-0115`; the complete 42-shot raw run remains under ignored `bench-results/`, and the [review manifest](shots.manifest.json) records the 17 selected repository shots.

## Evidence reviewed

- [Neutral overview](shots/neutral-zero-overview.png) and [warm overview](shots/warm-zero-overview.png)
- [Neutral street](shots/neutral-zero-street.png), [warm street](shots/warm-zero-street.png), and [lane](shots/neutral-zero-lane.png)
- [Canal close](shots/neutral-zero-canal-close.png), [canal overview](shots/neutral-zero-canal-overview.png), and [warm canal close](shots/warm-zero-canal-close.png)
- [Railway overview](shots/neutral-zero-railway-overview.png) and [warm railway close](shots/warm-zero-railway-close.png)
- [West](shots/neutral-zero-perimeter-west.png), [north](shots/neutral-zero-perimeter-north.png), and [south](shots/neutral-zero-perimeter-south.png) perimeters
- [Reserved site](shots/neutral-zero-reserved.png) and [seam](shots/neutral-zero-seam.png)
- [Compare street](shots/warm-compare-street.png) and [site/entrance overlay](shots/neutral-compare-overlay.png); [comparison measurements](comparison.json)

## Changes requested

1. **North perimeter still reads as a stage (1.6, 1.8).** In [neutral-zero-perimeter-north.png](shots/neutral-zero-perimeter-north.png), a large gray apron with sparse isolated boxes sits behind the viaduct; the city does not continue. Replace it with dense, varied greater-city massing immediately behind the railway, including a back street or service lane, and keep the empty asphalt plane out of frame.
2. **Canal reads as disconnected basins (1.7, 1.8).** In [neutral-zero-canal-close.png](shots/neutral-zero-canal-close.png), wide pale slabs cross the water at every street and lane, so the canal looks like rectangular pools; the main lane crossing is a broad empty deck and no arch/soffit is visible. Narrow every crossing to a real bridge, keep water continuously visible between bridges, and make the towpath and railing continuous along both banks.
3. **Viaduct dominates and hides the city (1.2, 1.6).** In [neutral-zero-overview.png](shots/neutral-zero-overview.png) and [neutral-zero-street.png](shots/neutral-zero-street.png), the deck forms a hard band across the top, crops the train, hides the greater city, and outweighs the landmark. Reduce deck width and pier bulk, set the viaduct farther back, and frame the train and city as layered background.
4. **West and south backdrops are crude (1.8, 2.1).** Giant blank walls and gray asphalt planes remain in [neutral-zero-perimeter-west.png](shots/neutral-zero-perimeter-west.png) and [neutral-zero-perimeter-south.png](shots/neutral-zero-perimeter-south.png). Use varied low and mid massing with roofs and frontage; simplified blockout massing is acceptable, but it must read as a city edge.
5. **Warm review evidence is too dark (6.1).** [warm-zero-overview.png](shots/warm-zero-overview.png) loses depth and materials. Raise the review-only warm exposure or fill so the warm pass is readable; this is evidence quality, not a change to final art direction.

## Preserved

The 16 reserved sites, footprints, facings, entries, sidewalks, routes, the four manual comparison masses, and the comparison measurements are unchanged. Public rooms and the density gains inside the composed fragment are preserved.

## Known limits

The revised composition is still a blockout: ambient architecture is simplified box massing, and public rooms use shared blockout materials. The manual forms test spatial feasibility only; they are not note buildings, an assembly-contract proof, or production growth. Seventeen of the 42 captured shots are archived here; the full raw run stays under ignored `bench-results/`. Performance of the enlarged blockout is not measured here; the performance gate is Task 12.
