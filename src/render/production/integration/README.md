# Production integration seams

`src/render/production/contract.ts` is the single shared vocabulary for the
production (C2 hybrid) scene. It is owned by the production integration
workstream. Consumers import from it and never edit it.

## Architecture seam

`src/render/production/buildings/**`:

- import all types (`BuildingSpec`, `BuiltBuilding`, `BuiltMesh`, `GrowthState`,
  `GrowthHooks`, `PALETTE_TINTS`, `ACCENT_TINTS`, …) from `../contract`;
- export `buildBuilding(spec: BuildingSpec): BuiltBuilding`;
- may additionally export `buildLandmark(...)`;
- must not declare a local competing `BuildingSpec`/`BuiltBuilding`/growth type.

`BuiltBuilding` may return arbitrary `boxes` and/or `meshes` (at least one
non-empty). Boxes remain the right representation for simple axis-aligned parts.
`meshes` use `MaterialKey` from the contract and are rendered with the shared C2
material family; they are the required path for chamfers, sloped roofs, cloth
curvature and cylinders. The scene never assumes boxes-only. Validate custom
geometry with `builtMeshProblems(mesh)`.

### Growth contract

`buildBuilding(spec)` must honour `spec.grow` and `spec.entrance`:

- extend frontage on the `grow` side (`'east'` default, or `'west'`);
- keep the entrance at its world anchor — do not re-center it;
- the architecture growth proof must assert (a) the pinned edge coordinate is
  unchanged, (b) `entrance` is unchanged, (c) `facing`/base alignment is
  unchanged.

This is a contract-level guarantee: the builder must not re-center the building.

## Composition seam

`src/render/production/place/**`:

- import all types (`PlacePlan`, `BuildingSpec`, `StreetSpec`,
  `PublicSpaceSpec`, `SiteSpec`, `AnchorMap`, `CameraAnchor`, …) from
  `../contract`;
- export `buildPlacePlan(): PlacePlan` (the integration loader also accepts
  `buildProductionPlan` or `buildPlan`);
- must not declare a local competing place-spec type.

## Integration note

The integration layer resolves these modules with `import.meta.glob` so the
application compiles and runs before they land. Missing modules fall back to the
proven `place` composition, then to the C2 micro-slice.
