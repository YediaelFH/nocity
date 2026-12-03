# Contract probe — authorized clean capture (Task 3.1)

- **Run:** `probe-authorized-20261204-031040`
- **Commit:** `998b2b49d14ec4c414c3af360fb4f958ab270393` (`git rev-parse HEAD`)
- **Build:** PlayCanvas release, WebGPU, 1366 × 768, DPR 1, settle 1500 ms,
  neutral midday/clear and warm dusk/clear.
- **Result:** 32/32 shots ok, 0 missing, 0 failed, 0 missing file, 0 missing pose.
- **Tree check:** no tracked changes under `src/render/**` or
  `scripts/bench/city-blockout-shots.mjs` after `998b2b4`.
- **Raw output:** ignored
  `bench-results/city-renderer/probe-authorized-20261204-031040/02-contract-feasibility/shots/`.

The capture passed the normal blockout path unchanged. The staged
`manifest.json` and `probe.json` record the full commit SHA in `gitSha`; the raw
capture recorded the short form (`998b2b4`) because the runner calls
`git rev-parse --short HEAD`. The short value is kept as `gitShaShort`.

## Selected shots (16)

Neutral, initial/changed, decorated — street, oblique, entrance, roof:

- `neutral-probe-initial-decorated-probeStreet.png`
- `neutral-probe-changed-decorated-probeStreet.png`
- `neutral-probe-initial-decorated-probeOblique.png`
- `neutral-probe-changed-decorated-probeOblique.png`
- `neutral-probe-initial-decorated-probeEntrance.png`
- `neutral-probe-changed-decorated-probeEntrance.png`
- `neutral-probe-initial-decorated-probeRoof.png`
- `neutral-probe-changed-decorated-probeRoof.png`

Warm, initial/changed, decorated — street, oblique:

- `warm-probe-initial-decorated-probeStreet.png`
- `warm-probe-changed-decorated-probeStreet.png`
- `warm-probe-initial-decorated-probeOblique.png`
- `warm-probe-changed-decorated-probeOblique.png`

Neutral, initial/changed, bare (decoration off) — street, oblique:

- `neutral-probe-initial-bare-probeStreet.png`
- `neutral-probe-changed-bare-probeStreet.png`
- `neutral-probe-initial-bare-probeOblique.png`
- `neutral-probe-changed-bare-probeOblique.png`

## Visual check

The initial/changed decorated street and oblique shots still read as a café with
one storey added on top: the ground floor, awning, door and sign are unchanged,
and the added mass is set back and laterally offset above the ground floor. It
does not read as a ground-level lateral café wing. Entrance and sign anchors are
unchanged.

## Comparison with `probe-contract-20261204-0255`

All recorded probe measurements are identical between the two runs
(`invariants`, `fit`, thread state, bounds, roof, entrance/sign anchors,
overlay and negative results). Only the run id, capture metadata and the full
commit SHA differ; this run is on the committed revision `998b2b4`.
