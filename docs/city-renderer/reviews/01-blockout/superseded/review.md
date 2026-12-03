# City Renderer: Blockout Review

**Owner decision:** Pending. This record is for review; passing the capture and test checks does not approve the blockout.

## Implementation verification

Tasks 1.1 and 1.2 were implemented at `1de09e7` and `0f98fe0`. Typecheck, the build, all 229 Vitest tests (including nine reserved-site checks), and all nine Thought Capture browser scenarios passed. The Kiro verification of `1.1-1.2` checked the implementation and capture evidence and recorded both tasks complete. Task 2 remains unchecked.

## Reproduce

At code revision `0f98fe0`, open `?blockout` for the zero-note place and `?blockout&comparison=1&overlay` for the four manual forms and site anchors. Use the review controls to inspect the overview, street, oblique, site, and seam views. For a repeatable capture:

```sh
node scripts/bench/city-blockout-shots.mjs --run=blockout-review
```

Use a fresh run name on subsequent runs. The recorded run used the release engine on WebGPU at 1366 × 768, DPR 1, with neutral midday/clear and warm dusk/clear. All 22 shots were captured. The complete raw run remains in the local benchmark output; the [review manifest](shots.manifest.json) records the poses and states of the selected repository shots.

## Evidence to review

- **Zero-note place:** [neutral overview](shots/neutral-zero-overview.png), [warm overview](shots/warm-zero-overview.png), and [reserved site at street scale](shots/neutral-zero-reserved.png). Check whether the landmark orients the visitor, the primary lane leads somewhere, and the site treatments feel like useful public space rather than repeated empty pads.
- **Route and context:** [warm zero-note street](shots/warm-zero-street.png) and [extension seam](shots/neutral-zero-seam.png). Check route continuity, frontage and depth, including where the street meets the edge of the composition.
- **Four manual forms:** [warm compare street](shots/warm-compare-street.png) at the matching street pose, and [neutral site and entrance overlay](shots/neutral-compare-overlay.png). The [comparison measurements](comparison.json) show that both versions of each family fit the same footprint envelope and meet the same relative entrance anchor. The café widens by about 31% and increases in height by about 10%; the apartment is about 54% taller at the same footprint. Review whether those changes read predominantly as horizontal and vertical respectively.

## Known limits

The manual forms test spatial feasibility only. They are not note buildings, an assembly contract proof, or final architecture. The street comparison is elevated to fit all four forms. The tower and crossing are legible, but repeating extension blocks, exposed perimeter and repeated site furniture still make the zero-note place read as a staged grid in wide views. The capture does not show a canal or elevated railway. These are review gaps, not changes to the approved spec or approval of the gate.
