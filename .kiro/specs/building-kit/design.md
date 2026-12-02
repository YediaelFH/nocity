# Design Document

**Reassessment:** Keep this design for the box kit and gallery. The alternative production assembly and asset boundaries in the [reassessment record](../../../docs/research/fundamental-reassessment.md) are not yet this kit's replacement contract.

## Overview

The Building Kit sits between the City Model and the renderer:

```
Descriptor -> buildBlueprint(descriptor, detail) -> Blueprint (box lists) -> boxesToMeshes -> PlayCanvas meshes
```

Everything before `boxesToMeshes` is pure TypeScript in `src/core/kit/`. The renderer side (`src/render/boxMesh.ts`, `src/render/gallery.ts`) only turns boxes into meshes and shows them.

The kit is designed for many small modules written in parallel against one contract:

- An **archetype module** builds one building style: ground floor, upper floor, and roof. Each function returns a Part: boxes plus Slots where decorations may go.
- A **decoration module** fills one Slot with a few boxes.
- The **Assembler** (`buildBlueprint`) seeds every floor, calls the archetype, fills Slots with decorations, and adds the Overlays that carry thread meaning (scaffold, reopen bands, sign, beacon).
- The **contract tests** run the same properties against every registered module. Adding a module file is enough for it to be registered and tested.

### Design goals

- **Stable details.** Floor `i` depends only on the Frame, `decorSeed`, and `i` (Requirements 2.2, 2.3). Adding a floor never redecorates the floors below.
- **Meaning stays in one place.** Only the Assembler emits Reserved_Materials, so a scaffold, reopen band, sign, and beacon look the same on every style (Requirement 5, decision #12).
- **Cheap to draw.** Axis-aligned boxes merge into one mesh per material per building (Requirement 9.1), and budgets cap the box count (Requirement 6.5).
- **Cheap to write.** A module is one file with one default export, and it never touches shared files.

### References

- `city-model` spec: `Descriptor`, `ARCHETYPES`, `fnv1a32`, `mulberry32`.
- Steering: `tech.md` (pure core), `visual-style.md` (cozy style, archetypes, decorations), `product.md` (visual grammar).
- Decisions #12, #13, #27, #28, #29.

## Architecture

### Module layout

```
src/core/kit/
  types.ts          Box, MaterialId, Slot, Part, module interfaces, Blueprint
  constants.ts      TILE_SIZE, budgets, rates, RESERVED_MATERIALS
  seed.ts           floorSeed(), roofSeed(), subRng()
  frame.ts          frameOf(descriptor): Frame
  registry.ts       Module_Registry (discovers archetypes/ and decor/)
  blueprint.ts      buildBlueprint(descriptor, detail): Blueprint
  overlays.ts       scaffold, reopen bands, sign, beacon
  boxes.ts          small helpers for module authors (box(), slab(), within())
  index.ts          public surface of the kit
  archetypes/
    shophouse.ts    reference archetype (default export)
  decor/
    ac-unit.ts      reference decorations (default export each)
    plant-pot.ts
    awning.ts
  arbitraries.ts    fast-check generators (tests only)
  contract.test.ts  properties K1-K8 over every registered module
  *.test.ts         unit tests for seed, registry, overlays
src/render/
  boxMesh.ts        boxesToMeshes(blueprint, materials): Entity
  gallery.ts        the ?gallery page
```

`src/core/kit` imports only from `src/core` (`descriptor.ts`, `hash.ts`, `prng.ts`). Nothing in `src/core` imports from `src/render`.

### Data flow

```mermaid
flowchart LR
  D[Descriptor] --> F[frameOf]
  D --> S[floorSeed / roofSeed]
  R[(Module_Registry)] --> A
  F --> A[buildBlueprint]
  S --> A
  A -->|per floor| AM[Archetype_Module]
  AM -->|Part: boxes + slots| A
  A -->|per slot| DM[Decoration_Module]
  A --> O[overlays]
  A --> B[Blueprint]
  B --> M[boxesToMeshes]
```

## Components and Interfaces

### types.ts

```ts
import type { Archetype, RoofStyle } from '../descriptor';

export type MaterialId =
  // Module materials
  | 'wall' | 'trim' | 'roof' | 'window' | 'glass' | 'door' | 'shutter'
  | 'metal' | 'wood' | 'fabric' | 'plant' | 'soil' | 'stone' | 'neon' | 'lamp'
  // Reserved materials (Assembler only)
  | 'scaffold' | 'reopen' | 'sign' | 'beacon';

/** Axis-aligned box. (x, y, z) is the center; (w, h, d) is the full size along x, y, z. */
export interface Box {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  material: MaterialId;
}

export interface Vec3 { x: number; y: number; z: number }

export type SlotKind = 'facade' | 'balcony' | 'ledge' | 'roof' | 'ground';
export type Facing = 'north' | 'south' | 'east' | 'west' | 'up';

/** A place for one decoration. Decorations must stay inside [min, max]. */
export interface Slot {
  kind: SlotKind;
  facing: Facing;
  min: Vec3;
  max: Vec3;
}

/** Where the sign goes: a rectangle on the south facade of the ground floor. */
export interface SignAnchor { x: number; y: number; z: number; w: number; h: number }

export interface Part {
  boxes: Box[];
  slots: Slot[];
}
export interface GroundPart extends Part { sign: SignAnchor }
export interface RoofPart extends Part { beacon: Vec3 }

/** The building's main block, in world units. */
export interface Frame {
  width: number;        // footprintWidth * TILE_SIZE
  depth: number;        // footprintDepth * TILE_SIZE
  floorHeight: number;  // descriptor.floorHeight
  paletteIndex: number;
  accentIndex: number;
  roofStyle: RoofStyle;
}

export type Rng = () => number; // float in [0, 1)

export interface FloorContext { frame: Frame; floorIndex: number; rng: Rng }
export interface RoofContext { frame: Frame; roofBase: number; rng: Rng }

export interface ArchetypeModule {
  id: Archetype;
  groundFloor(ctx: FloorContext): GroundPart;   // floorIndex is 0
  upperFloor(ctx: FloorContext): Part;          // floorIndex >= 1
  roof(ctx: RoofContext): RoofPart;
}

export interface DecorationModule {
  id: string;
  fits: readonly SlotKind[];
  weight: number;                               // > 0
  archetypes?: readonly Archetype[];            // omitted: fits every archetype
  place(rng: Rng, slot: Slot): Box[];
}

export type DetailLevel = 'high' | 'low';

export interface Blueprint {
  threadId: string;
  archetype: Archetype;   // the module actually used (after fallback)
  floors: Box[][];        // floors[i] for i = 0 .. floors - 1
  roof: Box[];
  overlay: Box[];
}
```

Coordinates follow Kit_Space: origin at the tile center on the ground, +x east, +y up, +z south. The south facade (+z) is the front.

`upperFloor` receives no Floor count on purpose. It cannot know whether it is the top floor, so it cannot change when a floor is added (Requirement 3.5). Anything that belongs on the top goes in `roof`.

### constants.ts

```ts
export const TILE_SIZE = 4;
export const FLOOR_BOX_BUDGET = 48;
export const ROOF_BOX_BUDGET = 48;
export const OVERLAY_BOX_BUDGET = 32;
export const ROOF_MAX_HEIGHT = 3;
export const SLOT_FILL_RATE = 0.8;
export const LOW_DETAIL_KEEP = 0.5;
export const RESERVED_MATERIALS: readonly MaterialId[] = ['scaffold', 'reopen', 'sign', 'beacon'];
export const BEACON_BEAM_HEIGHT = 12;
```

The beam rises above Roof_Max_Height on purpose. It is an Overlay, so only Requirement 6.1 (inside the tile, above ground) applies to it.

### seed.ts

```ts
export function floorSeed(decorSeed: number, floorIndex: number): number; // fnv1a32(`${decorSeed}:floor:${floorIndex}`)
export function roofSeed(decorSeed: number): number;                      // fnv1a32(`${decorSeed}:roof`)
export function subRng(draw: number): Rng;                                // mulberry32(Math.floor(draw * 2 ** 32))
```

### frame.ts

`frameOf(descriptor)` multiplies the footprint by `TILE_SIZE` and copies `floorHeight`, `paletteIndex`, `accentIndex`, and `roofStyle`. The largest footprint (0.92 × 4 = 3.68) leaves 0.16 units on each side of the tile for facade decorations.

### registry.ts

The registry discovers modules with Vite's `import.meta.glob`, which also works in Vitest. `samples.test.ts` already uses it.

```ts
const archetypeFiles = import.meta.glob<{ default: ArchetypeModule }>(
  ['./archetypes/*.ts', '!./archetypes/*.test.ts'], { eager: true });
const decorFiles = import.meta.glob<{ default: DecorationModule }>(
  ['./decor/*.ts', '!./decor/*.test.ts'], { eager: true });

export function buildRegistry(
  archetypes: ArchetypeModule[], decorations: DecorationModule[],
): Registry;                       // sorts by id, throws on a duplicate id naming it (3.3, 4.3)
export const registry: Registry;   // buildRegistry over the discovered files
export function archetypeFor(registry: Registry, id: Archetype): ArchetypeModule; // fallback (1.4)
export function decorationsFor(registry: Registry, kind: SlotKind, archetype: Archetype): DecorationModule[];
```

`buildRegistry` is exported separately so that tests can check duplicate handling with hand-made lists. Sorting by id makes the order independent of file system order (3.2, 4.2).

`import.meta.glob` is a build-time feature, not a runtime side effect, so the kit stays pure. It means a new module needs no edit to any shared file.

Changing the set of decoration modules changes the weighted choice for existing Slots. Decorations are therefore stable for one build of the app, not across app versions. That fits the promise: the promise covers user actions such as adding and importing notes, not code updates.

### blueprint.ts: the Assembler

```ts
export function buildBlueprint(descriptor: Descriptor, detail: DetailLevel, reg = registry): Blueprint;
```

Algorithm:

```
frame  = frameOf(descriptor)
module = archetypeFor(reg, descriptor.archetype)

for i in 0 .. floors - 1:
  rng  = mulberry32(floorSeed(decorSeed, i))
  ctx  = { frame, floorIndex: i, rng }
  part = i == 0 ? module.groundFloor(ctx) : module.upperFloor(ctx)
  floors[i] = part.boxes ++ fillSlots(part.slots, rng, module.id, detail)

rng       = mulberry32(roofSeed(decorSeed))
roofPart  = module.roof({ frame, roofBase: floors * floorHeight, rng })
roof      = roofPart.boxes ++ fillSlots(roofPart.slots, rng, module.id, detail)

overlay   = overlays(descriptor, frame, groundPart.sign, roofPart.beacon)
```

`fillSlots` processes Slots in the order the archetype returned them. For each Slot it always draws four values, so later Slots get the same draws whatever happens before them (4.4):

```
fill     = rng()
pick     = rng()
priority = rng()
seedDraw = rng()
candidates = decorationsFor(reg, slot.kind, archetype)
if fill < SLOT_FILL_RATE and candidates is not empty:            // 4.5
  module = weightedPick(candidates, pick)
  if detail == 'high' or priority < LOW_DETAIL_KEEP:             // 7.1
    emit module.place(subRng(seedDraw), slot)
```

The decoration gets its own `subRng`, so a decoration that draws more or fewer values never shifts the next Slot. Low detail uses the same draws and only skips output, so low is a subset of high (7.2).

The ground floor is always built, including for a scaffold, so floor 0 is the same at 1 and 2 floors (2.3). The scaffold is an Overlay drawn around it.

### overlays.ts

All Reserved_Material boxes come from here (5.6):

- **Scaffold** (floors = 1, 5.1): four corner poles and two plank rings around the ground floor, using `scaffold`, kept inside the tile.
- **Reopen band** (5.2): for each index in `reopenedFloors`, one thin band (height 0.12) wrapping the Frame at the bottom of that Floor_Band, 0.04 larger than the Frame on each side, using `reopen`.
- **Sign** (5.5): one box at the ground floor's `SignAnchor`, 0.06 deep, using `sign`. Its geometry never depends on the title. The renderer draws the title as a texture (2.4).
- **Beacon** (5.3, 5.4, decision #28): when `beacon` is true, a lantern box (0.5 cube) at the roof's beacon anchor and a beam box (0.12 × `BEACON_BEAM_HEIGHT` × 0.12) above it, both using `beacon`. When false, nothing.

Floor and roof boxes never read `title`, `district`, `beacon`, or `reopenedFloors` (2.4). Those fields only reach `overlays()`.

### boxes.ts: helpers for module authors

```ts
export function box(x, y, z, w, h, d, material): Box;
export function slab(frame: Frame, y: number, h: number, inset: number, material): Box; // a full-footprint layer
export function within(slot: Slot, box: Box): boolean;
export function clampToSlot(slot: Slot, box: Box): Box;
```

### src/render/boxMesh.ts

`boxesToMeshes(boxes, materials)` groups boxes by Material_Id and builds one `Mesh` per group with positions, normals, and UVs (UVs in world units × texel density, so textures keep a consistent texel density). It returns one `Entity` per building with one render component per material (9.1). `materials` maps Material_Id to a `StandardMaterial`; `wall` and `trim` use the palette color, and `fabric` and `neon` use the accent color.

### src/render/gallery.ts

`main.ts` checks `new URLSearchParams(location.search).has('gallery')` and calls `createGallery(canvas)` instead of the city scene.

- **Archetype rows** (9.2): one row per registered archetype, with buildings at 1, 4, and 12 floors. The 12-floor building has `reopenedFloors: [5]` and `beacon: true`. Descriptors come from `generateDescriptor` with a fixed thread id per building (for example `gallery-shophouse-12`), with `archetype` overridden to the row's archetype.
- **Decoration row** (9.3): for each decoration module and each Slot_Kind it fits, one sample Slot on a plain block, labeled `<id> / <kind>`.
- Labels are DOM elements positioned over the canvas.
- Simple lighting, a neutral background, mouse drag to rotate, wheel to zoom, and a High/Low toggle.
- No IndexedDB or file access (9.4).

## Correctness Properties

Each property runs as one fast-check test with at least 100 cases (8.4). Properties K1–K7 run for every registered archetype module; the arbitrary forces `descriptor.archetype` to each module id in turn (8.1, 8.2). K8 runs for every decoration module (8.3).

### Property K1: Same input, same Blueprint

*For any* Descriptor and Detail_Level, calling `buildBlueprint` twice returns deep-equal Blueprints.

**Validates: Requirements 2.1**

### Property K2: Adding a floor keeps the floors below

*For any* Descriptor with `floors = n` (1 ≤ n ≤ 11), the Blueprint at `n + 1` has the same `floors[0..n-1]` as the Blueprint at `n`, at both Detail_Levels.

**Validates: Requirements 2.3, 3.5**

### Property K3: Text and state do not change floors or roof

*For any* Descriptor, changing `title`, `district`, `beacon`, or `reopenedFloors` leaves `floors` and `roof` unchanged.

**Validates: Requirements 2.4**

### Property K4: Bounds

*For any* Descriptor, every box is inside the tile and above ground, every floor box is inside its Floor_Band, every roof box is between Roof_Base and Roof_Base + `ROOF_MAX_HEIGHT`, and every Slot returned by the archetype is inside the same limits.

**Validates: Requirements 1.2, 6.1, 6.2, 6.3, 6.4**

### Property K5: Budgets

*For any* Descriptor at `high` detail, each floor has at most `FLOOR_BOX_BUDGET` boxes, the roof at most `ROOF_BOX_BUDGET`, and the overlay at most `OVERLAY_BOX_BUDGET`.

**Validates: Requirements 6.5**

### Property K6: Overlays carry the meaning

*For any* Descriptor: `scaffold` boxes appear if and only if `floors = 1`; a `reopen` box appears in Floor_Band `i` if and only if `i` is in `reopenedFloors`; `beacon` boxes appear if and only if `beacon` is true; exactly one `sign` box appears; and no Reserved_Material appears in `floors` or `roof`.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6**

### Property K7: Low detail is a subset of high detail

*For any* Descriptor, every box in each list of the `low` Blueprint is also in the same list of the `high` Blueprint.

**Validates: Requirements 7.1, 7.2**

### Property K8: Decorations stay in their Slot

*For any* decoration module, any Slot_Kind it fits, any Slot of that kind with a volume between 0.2 and 2 units per axis, and any seed, `place` returns boxes that are inside the Slot, have positive finite sizes, and use no Reserved_Material.

**Validates: Requirements 4.6, 5.6**

## Error Handling

- `buildRegistry` throws `Error('Duplicate archetype module id: <id>')` or `Error('Duplicate decoration module id: <id>')` (3.3, 4.3). The registry is built at module load, so a duplicate fails every test run and the app start immediately.
- A missing archetype module is not an error; `archetypeFor` returns the Fallback_Archetype (1.4).
- A Slot with no fitting decoration stays empty (4.5).
- Modules do not validate their own output. The contract tests do.

## Testing Strategy

Tests use Vitest and fast-check and run with `npx vitest run`. Tag each property test with `// Feature: building-kit, Property K<n>: <property text>`.

Generators in `src/core/kit/arbitraries.ts`:

- **Descriptor arbitrary**: a thread id string, `floors` in 1..12, `reopenedFloors` as a sorted subset of `1..floors-1`, `beacon` boolean, arbitrary title and district. It builds the Descriptor with `generateDescriptor` and then overrides `archetype` with the module id under test.
- **Slot arbitrary**: for a given Slot_Kind, a facing that matches the kind (`up` for `roof` and `ground`, a compass direction otherwise), a `min` corner inside the tile, and a size of 0.2 to 2 units per axis.

Unit tests:

- `seed.test.ts`: fixed values for `floorSeed` and `roofSeed`; different floor indices give different seeds.
- `registry.test.ts`: sorting by id, duplicate ids throw with the id in the message, `archetypeFor` falls back to `shophouse`, `decorationsFor` respects `fits` and `archetypes`.
- `overlays.test.ts`: a 1-floor Descriptor has a scaffold; `reopenedFloors: [2]` gives one band in Floor_Band 2; beacon on and off.
- `blueprint.test.ts`: a Slot with no fitting decoration stays empty; exactly four draws per Slot (check with a counting Rng).

## Adding a module

This checklist is the contract for every new module:

1. Create one file in `src/core/kit/archetypes/` or `src/core/kit/decor/` with a single default export.
2. Use only the `rng` you are given. Never use `Math.random()` or `Date.now()`, and never import from `src/render` or `src/ui`.
3. Use only module Material_Ids. Never emit `scaffold`, `reopen`, `sign`, or `beacon`.
4. Archetypes: keep every box and Slot inside the tile and inside the Floor_Band of its floor; put top-only details in `roof`; provide the sign anchor and the beacon anchor; stay within the budgets with decorations included.
5. Decorations: keep every box inside the Slot you are given.
6. Follow `visual-style.md`: blocky shapes, small details, at most two accent colors per building.
7. Run `npx vitest run` and `npx tsc --noEmit`, then check the module in `?gallery`.
