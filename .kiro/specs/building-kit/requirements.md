# Requirements Document

**Reassessment:** This contract continues to govern the existing box kit and gallery. It is not a gate for new production assets. Keep the kit and completed work as the baseline; confirm the new contract only when the [architectural growth capability](../../../docs/implementation-plan.md#two-architectural-growth-models) enters spec review.

## Introduction

The Building Kit turns one building Descriptor from the City Model into a list of axis-aligned boxes. The renderer merges those boxes into meshes. The kit lives in `src/core/kit/` and follows the `src/core` rules: pure TypeScript, no DOM, no PlayCanvas, no IndexedDB, no `Date.now()`, and no `Math.random()`.

The kit is a contract for many small modules. Archetype modules build the floors and roof of one building style. Decoration modules fill slots that archetypes expose, such as a facade spot for an AC unit or a roof spot for a water tank. Every module is checked by the same property tests, so new modules can be added in parallel and verified automatically.

The kit extends the core promise **"Your city never moves"** down to the details: adding a floor never changes the floors below it, and editing note text never changes any box (decisions #13, #27).

Out of scope: textures, lighting, time of day, weather, animation, and the city scene. Those belong to the visual spike, `city-renderer`, and `environment`.

## Glossary

- **Building_Kit**: The modules in `src/core/kit/` that turn a Descriptor into a Blueprint.
- **Descriptor**: The City Model record for one building, including `archetype` and `decorSeed` (city-model Requirement 6).
- **Assembler**: The `buildBlueprint` function. Builds a Blueprint from a Descriptor and a Detail_Level.
- **Kit_Space**: The coordinate system of one building. The origin is the center of the building's lot tile at ground level. +x is east, +y is up, and +z is south. One tile edge is Tile_Size world units.
- **Tile_Size**: 4 world units.
- **Frame**: The building's main block in Kit_Space: width = `footprintWidth × Tile_Size`, depth = `footprintDepth × Tile_Size`, and Floor_Height = `floorHeight` world units.
- **Floor_Band**: The vertical range of Floor `i`: from `i × Floor_Height` to `(i + 1) × Floor_Height`.
- **Roof_Base**: The height `floors × Floor_Height`, at the top of the highest Floor.
- **Box**: An axis-aligned box given by its center `(x, y, z)`, its size `(w, h, d)`, and one Material_Id.
- **Material_Id**: A named surface role, such as `wall`, `window`, or `plant`. The renderer maps each Material_Id to a material.
- **Reserved_Material**: One of `scaffold`, `reopen`, `sign`, and `beacon`. Only the Assembler emits Reserved_Materials.
- **Slot**: A place where a decoration may go. A Slot has a Slot_Kind, a facing direction, and a bounding volume in Kit_Space.
- **Slot_Kind**: One of `facade`, `balcony`, `ledge`, `roof`, and `ground`.
- **Part**: The boxes and Slots returned by an archetype function for one Floor or for the roof.
- **Archetype_Module**: A module that builds the ground floor, upper floors, and roof of one Archetype.
- **Decoration_Module**: A module that places boxes inside one Slot.
- **Module_Registry**: The list of all Archetype_Modules and Decoration_Modules found in `src/core/kit/archetypes/` and `src/core/kit/decor/`.
- **Fallback_Archetype**: `shophouse`. Used when a Descriptor's Archetype has no Archetype_Module.
- **Seeded_PRNG**: A mulberry32 pseudo-random number generator, as in the City Model. It is the only source of randomness in the Building_Kit.
- **Floor_Seed**: The 32-bit seed for Floor `i`: the FNV-1a hash of the text `"<decorSeed>:floor:<i>"`.
- **Roof_Seed**: The 32-bit seed for the roof: the FNV-1a hash of the text `"<decorSeed>:roof"`.
- **Blueprint**: The Assembler output. It holds one box list per Floor, one box list for the roof, and one box list for overlays.
- **Overlay**: Boxes that show thread state: the scaffold, reopen bands, the sign, and the beacon.
- **Detail_Level**: `high` or `low`. The low level drops part of the decorations for phones.
- **Floor_Box_Budget**: 48 boxes per Floor, including decorations.
- **Roof_Box_Budget**: 48 boxes for the roof, including decorations.
- **Overlay_Box_Budget**: 32 boxes.
- **Roof_Max_Height**: 3 world units above Roof_Base.
- **Gallery**: A page at `?gallery` that renders every registered module for visual review.

## Requirements

### Requirement 1: Build a Blueprint of boxes

**User Story:** As a developer, I want each Descriptor turned into plain boxes, so that the renderer can draw any building without knowing its style.

#### Acceptance Criteria

1. WHEN a Descriptor and a Detail_Level are provided, THE Assembler SHALL return a Blueprint with one box list per Floor, in Floor order, one roof box list, and one Overlay box list.
2. THE Assembler SHALL return every Box with finite center coordinates, sizes greater than zero, and a Material_Id from the defined set.
3. THE Assembler SHALL take the Archetype_Module for the Descriptor's Archetype from the Module_Registry.
4. IF the Descriptor's Archetype has no Archetype_Module, THEN THE Assembler SHALL use the Fallback_Archetype.

### Requirement 2: Keep Blueprints deterministic and stable

**User Story:** As a user, I want my buildings to keep every detail when I add notes, so that I can recognize my city.

#### Acceptance Criteria

1. WHEN the same Descriptor and Detail_Level are provided more than once, THE Assembler SHALL return deep-equal Blueprints.
2. THE Assembler SHALL derive all random values for Floor `i` from a Seeded_PRNG seeded with the Floor_Seed of `i`, and all random values for the roof from a Seeded_PRNG seeded with the Roof_Seed.
3. WHEN a Descriptor's Floor count grows from `n` to `n + 1`, THE Assembler SHALL return unchanged box lists for Floors `0` to `n - 1`.
4. THE Assembler SHALL return Floor and roof box lists that do not depend on the Descriptor's title, District, Beacon, or reopened-floor indices.

### Requirement 3: Accept archetype modules

**User Story:** As a developer, I want to add a building style by adding one file, so that styles can be built in parallel.

#### Acceptance Criteria

1. THE Building_Kit SHALL define an Archetype_Module as an Archetype id plus three functions that return Parts: one for the ground floor, one for an upper Floor, and one for the roof.
2. THE Module_Registry SHALL include every Archetype_Module exported as the default export of a file in `src/core/kit/archetypes/`, ordered by Archetype id.
3. IF two Archetype_Modules share an Archetype id, THEN THE Module_Registry SHALL report an error that names the id.
4. THE ground-floor Part SHALL include a sign anchor on the south facade, and the roof Part SHALL include a beacon anchor at its highest point.
5. THE Archetype_Module SHALL return a Part for an upper Floor that depends only on the Frame, the Floor index, and the Floor's Seeded_PRNG.

### Requirement 4: Accept decoration modules

**User Story:** As a developer, I want to add a decoration by adding one file, so that buildings get abundant detail without changing archetypes.

#### Acceptance Criteria

1. THE Building_Kit SHALL define a Decoration_Module as an id, the Slot_Kinds it fits, a weight greater than zero, an optional list of Archetypes it is limited to, and a function that places boxes in one Slot.
2. THE Module_Registry SHALL include every Decoration_Module exported as the default export of a file in `src/core/kit/decor/`, ordered by id.
3. IF two Decoration_Modules share an id, THEN THE Module_Registry SHALL report an error that names the id.
4. WHEN the Assembler processes a Slot, THE Assembler SHALL draw exactly four values from the Floor's or roof's Seeded_PRNG, whatever the outcome: a fill draw, a pick draw, a priority draw, and a seed draw for the Decoration_Module.
5. WHEN the fill draw is below the slot fill rate of 0.8 and at least one Decoration_Module fits the Slot, THE Assembler SHALL choose one fitting Decoration_Module by weight using the pick draw.
6. THE Decoration_Module SHALL return only boxes inside the bounding volume of the Slot it was given.

### Requirement 5: Show thread state with overlays

**User Story:** As a user, I want scaffolds, reopened floors, signs, and beacons to look the same on every style, so that their meaning stays clear (decision #12).

#### Acceptance Criteria

1. WHEN the Floor count is 1, THE Assembler SHALL add scaffold boxes with the `scaffold` Material_Id around the ground floor.
2. WHEN the Descriptor lists a reopened-floor index, THE Assembler SHALL add a band with the `reopen` Material_Id around that Floor, and SHALL add no `reopen` band to any other Floor.
3. WHILE the Descriptor Beacon is true, THE Assembler SHALL add a lantern and a vertical beam with the `beacon` Material_Id at the roof's beacon anchor.
4. WHILE the Descriptor Beacon is false, THE Assembler SHALL emit no box with the `beacon` Material_Id.
5. THE Assembler SHALL add exactly one box with the `sign` Material_Id at the ground floor's sign anchor.
6. THE Archetype_Modules and Decoration_Modules SHALL emit no box with a Reserved_Material.

### Requirement 6: Stay inside bounds and budgets

**User Story:** As a user on a phone, I want the city to stay smooth and tidy, so that buildings never overlap their neighbors.

#### Acceptance Criteria

1. THE Assembler SHALL return Floor, roof, and Overlay boxes whose horizontal extent stays within the lot tile, so that `|x| + w/2 ≤ Tile_Size/2` and `|z| + d/2 ≤ Tile_Size/2`, and whose bottom is at or above ground level.
2. THE Assembler SHALL return each Floor's boxes within that Floor's Floor_Band.
3. THE Assembler SHALL return roof boxes between Roof_Base and Roof_Base plus Roof_Max_Height.
4. THE Archetype_Module SHALL return Slots whose bounding volumes stay within the lot tile and within the Floor_Band of their Floor, or within the roof range for roof Slots.
5. WHERE the Detail_Level is `high`, THE Assembler SHALL return at most Floor_Box_Budget boxes per Floor, at most Roof_Box_Budget roof boxes, and at most Overlay_Box_Budget Overlay boxes.

### Requirement 7: Reduce detail for phones

**User Story:** As a user on a phone, I want fewer decorations instead of a slow city.

#### Acceptance Criteria

1. WHERE the Detail_Level is `low`, THE Assembler SHALL keep a decoration only when its priority draw is below 0.5.
2. WHERE the Detail_Level is `low`, THE Assembler SHALL return box lists that contain only boxes also present in the same list at the `high` Detail_Level.

### Requirement 8: Check every module with property-based tests

**User Story:** As a developer, I want every module checked automatically, so that a new module cannot break the city.

#### Acceptance Criteria

1. THE Building_Kit SHALL run the contract property tests against every Archetype_Module and every Decoration_Module in the Module_Registry, without a test file per module.
2. THE contract property tests SHALL verify Requirements 2.1, 2.3, 2.4, 5.2, 5.3, 5.4, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, and 7.2 for every Archetype_Module.
3. THE contract property tests SHALL verify Requirements 4.6 and 5.6 for every Decoration_Module on generated Slots of each Slot_Kind it fits.
4. WHEN every property-based test is run with the project test command, THE Building_Kit SHALL pass each test with at least 100 generated cases per property.

### Requirement 9: Render boxes and review modules in a gallery

**User Story:** As the owner, I want to see every module on one page, so that I can judge style and quality quickly.

#### Acceptance Criteria

1. THE renderer SHALL merge a Blueprint's boxes into at most one mesh per Material_Id per building.
2. WHEN the app is opened with the `gallery` query parameter, THE Gallery SHALL show every registered Archetype_Module at 1, 4, and 12 Floors, with a reopened Floor and a lit Beacon on the 12-Floor building, each labeled with its Archetype id.
3. WHEN the app is opened with the `gallery` query parameter, THE Gallery SHALL show every registered Decoration_Module placed in a sample Slot of each Slot_Kind it fits, each labeled with its id.
4. THE Gallery SHALL use fixed Descriptors and SHALL NOT read or write user data.

### Requirement 10: Provide reference modules

**User Story:** As a developer, I want working examples of each module type, so that new modules follow one pattern.

#### Acceptance Criteria

1. THE Building_Kit SHALL include an Archetype_Module for `shophouse`.
2. THE Building_Kit SHALL include Decoration_Modules for an AC unit, a plant pot, and an awning.
