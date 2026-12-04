# C2 production integration plan

Tracks which city2 component is still legacy and what the C2 replacement is.
Status is honest: `legacy`, `in progress`, `done`, `deferred`.

| order | component | legacy in city2 | C2 replacement | status |
| --- | --- | --- | --- | --- |
| 1 | ground/paving/street/curbs | `place/ground.ts` boxes through one generic `MaterialId → C2` lookup, so paving hits `trim`/`wood` and becomes a green/orange checker | kind→surface pass: street/lane/court/crossing dark stone setts, sidewalk/plaza/pocket/promenade/towpath light paving, kerb stone, drainage asphalt/metal; no trim/wood on paving; production/place/ground.ts meshes rendered through groundSurfaceFor | done |
| 2 | vegetation/props | `buildPlaceLife` with the place prop material set | C2 tree/lamp/table/chair assets at human scale with the C2 material family (buildPlaceLife removed) | done |
| 3 | sky/lighting | flat clear colour, C2 material/light tuning only | C2 gradient backdrop plus the C2 light rig, exposure and grading | in progress (lighting done, backdrop legacy) |
| 4 | canal/railway/background | place canal/railway boxes through the generic lookup | C2 surfaces for canal/river/railway; viaduct stays out of the hero view | deferred until 1–3 read correctly |
| 5 | anchors | place composition anchors plus C2 gameplay/topdown | gameplay/overview on the C2 composition | done |
