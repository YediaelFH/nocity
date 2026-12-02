# Design Document

**Reassessment:** The original design below documents the current core and its spike outputs. The [reassessment record](../../../docs/research/fundamental-reassessment.md) distinguishes the verified boundaries of that design from proposed product behavior.

## Overview

The City Model is the pure logic core of Nocity. It transforms plain Markdown notes into a deterministic description of a cozy neon city, with no rendering, storage, or UI concerns. It lives entirely in `src/core` and obeys the project rule that this layer is pure TypeScript: no DOM, no PlayCanvas, no IndexedDB, no `Date.now()`, and no `Math.random()`. All randomness comes from a seeded pseudo-random number generator (mulberry32) fed a 32-bit FNV-1a hash of a stable thread identifier.

The feature delivers five pure functions and their supporting helpers:

1. `parseEntry(text)` reads one Markdown note into an `Entry` or a `ParseError`.
2. `serializeEntry(entry)` writes an `Entry` back to Markdown note text.
3. `reduceThreads(entries)` groups entries into `Thread` values and computes floor count, beacon state, reopened-floor indices, and waiting status.
4. `resolveLots(threads)` assigns each thread a stable tile `Lot`, keeping existing positions and resolving conflicts deterministically.
5. `generateDescriptor(input)` produces a renderer-friendly `Descriptor` whose shape fields, including the `archetype` and `decorSeed` used by the building kit, depend only on the thread identifier.

The design is scoped for a solo beginner to finish in about one working day. It favors small, single-responsibility modules, plain data records over classes, and a handful of focused property tests over broad test suites.

### Design goals and the core promise

The core promise is **"Your city never moves."** Importing the same notes in any order, any number of times, produces the same city, and adding a note never moves an existing building. Three design decisions carry this promise:

- **Determinism by construction.** Ordering uses explicit, total comparators (Created_Time then `id`, or thread id). There is no reliance on input order, object key order, or `Map` insertion order for any output.
- **Seeded shape.** A building's shape is a pure function of the thread id hash, so editing body text never changes appearance (Requirement 6.4, decision #13).
- **Stable placement.** The lot resolver keeps an existing lot whenever its tile is free and breaks every conflict by earliest start time (decision #19), so a newly imported note cannot displace an existing building.

### Key references used in this design

- Steering: `tech.md` (pure-core rules, `yaml`, Vitest + fast-check), `structure.md` (one-way data flow, tests next to code), `product.md` (visual grammar: building = thread, floor = entry, marked floor = reopen, beacon = explained).
- `docs/decisions.md` entries #11-#21, which lock the constants and the conflict rule used below, and #27, which adds the archetype and decoration seed.
- `docs/implementation-plan.md` Task 3, which names the five functions, the sample set, and properties P1-P7.

## Architecture

### Module layout in `src/core`

Data flows one way, matching `structure.md`: Markdown strings -> parser -> reducer -> lot resolver -> descriptor generator. No module imports from `src/render` or `src/ui`.

```
src/core/
  entry.ts        Entry, Kind, EventKind, Lot types; createdTime() and structural equality helpers
  parse.ts        parseEntry(): Markdown -> ParseResult
  serialize.ts    serializeEntry(): Entry -> Markdown
  reduce.ts       reduceThreads(): Entry[] -> Thread[]
  spiral.ts       square spiral, area spiral, and area-coordinate spiral generators
  hash.ts         fnv1a32(): string -> 32-bit unsigned hash
  prng.ts         mulberry32(): seed -> () => number in [0, 1)
  lots.ts         resolveLots(): Thread[] -> LotAssignment[]
  descriptor.ts   generateDescriptor(): ThreadShapeInput -> Descriptor
  index.ts        re-exports the public surface
  math.ts         clamp() (already present)
```

Each file has a sibling `*.test.ts`. The dependency order among modules is acyclic:

```mermaid
flowchart TD
  entry[entry.ts] --> parse[parse.ts]
  entry --> serialize[serialize.ts]
  entry --> reduce[reduce.ts]
  serialize --> reduce
  entry --> lots[lots.ts]
  spiral[spiral.ts] --> lots
  reduce --> lots
  hash[hash.ts] --> descriptor[descriptor.ts]
  prng[prng.ts] --> descriptor
  parse --> index[index.ts]
  serialize --> index
  reduce --> index
  lots --> index
  descriptor --> index
```

`reduce.ts` imports `serialize.ts` only to compute the duplicate-id tie-break (Requirement 4.12), which compares serialized text.

### Determinism rules (applied everywhere)

- **Created_Time** is computed as `Date.parse(entry.created)`, a deterministic conversion of a fixed string to epoch milliseconds. It does not read the clock, so it is allowed in the pure core. The raw `created` string is kept on the `Entry` for exact serialization.
- **Comparators are total.** When two Created_Time values are equal, the next key (`id` or `thread`) breaks the tie, so no comparison ever returns "equal" for two distinct items.
- **No ambient ordering.** Output arrays are always produced by an explicit sort; the code never depends on the order entries arrive in.

## Components and Interfaces

### entry.ts

```ts
export type EventKind = 'start' | 'continue' | 'explained' | 'reopen';
export type Kind = 'question' | 'opinion' | 'idea';
export type Lot = readonly [number, number];

export interface Entry {
  id: string;
  thread: string;
  event: EventKind;
  created: string;        // raw ISO 8601 with explicit offset, preserved verbatim
  body: string;
  title?: string;         // required on start; optional otherwise
  district?: string;      // required on start; optional otherwise
  kind?: Kind;            // start only
  lot?: Lot;              // start only
}

/** Epoch milliseconds for ordering. Deterministic; does not read the clock. */
export function createdTime(entry: Entry): number;

/** Body normalization for Structural_Equality: CRLF/CR -> LF, trim trailing body whitespace. */
export function normalizeBody(body: string): string;

/** Structural_Equality from the Glossary: equal fields, bodies equal after normalization. */
export function entriesEqual(a: Entry, b: Entry): boolean;
```

### parse.ts

```ts
export type ParseErrorCode =
  | 'missing-front-matter'
  | 'missing-fields'
  | 'invalid-event'
  | 'invalid-created'
  | 'invalid-lot';

export interface ParseError {
  code: ParseErrorCode;
  message: string;        // human-readable, names the offending value or fields
  fields?: string[];      // populated for 'missing-fields'
}

export type ParseResult =
  | { ok: true; entry: Entry }
  | { ok: false; error: ParseError };

export function parseEntry(text: string): ParseResult;
```

`parseEntry` splits the leading YAML front matter block (delimited by `---` lines) from the body, parses the block with the `yaml` package, validates fields, and returns either an `Entry` or a `ParseError`. It never throws for malformed input; a thrown YAML error is caught and converted to a `ParseError`.

### serialize.ts

```ts
export function serializeEntry(entry: Entry): string;
```

`serializeEntry` writes a `---`-delimited YAML front matter block followed by a blank line and the entry body. Front matter fields are written in a fixed order (`id`, `thread`, `event`, `kind`, `title`, `district`, `lot`, `created`) so output is deterministic. `kind` and `lot` are written only for `start` entries and only when present; `title` and `district` are written when present. The body is emitted after `normalizeBody` so a round trip is stable.

### reduce.ts

```ts
export interface Thread {
  thread: string;
  entries: Entry[];          // ordered by (Created_Time, id)
  startEntry?: Entry;        // first start entry in order, if any
  floors: number;            // min(entries.length, 12)
  beacon: boolean;
  reopenedFloors: number[];  // ordered indices of reopen entries
  waiting: boolean;          // has entries but no startEntry
  title?: string;            // from startEntry
  district?: string;         // from startEntry
}

export function reduceThreads(entries: Entry[]): Thread[];
```

`reduceThreads` is returned sorted by `thread` id ascending so callers get a stable array.

### lots.ts

```ts
export interface LotAssignment {
  thread: string;
  lot: Lot;
}

/** Returns one assignment per thread that has a start entry, in Placement_Order. */
export function resolveLots(threads: Thread[]): LotAssignment[];
```

The array shape (rather than a `Map`) keeps iteration order explicit and testable. A caller writing a chosen lot back into a start entry looks up the assignment by `thread` (Requirement 5.9).

### spiral.ts

```ts
export const DISTRICT_AREA_SIZE = 4;

/** Infinite square spiral around (cx, cy): center, then ring 1, ring 2, ...  (+x east, +y south). */
export function* spiral(cx: number, cy: number): Generator<Lot>;

/** The 16 tiles of district area (a, b) in Area_Spiral_Order (spiral around its center-most tile). */
export function areaSpiralTiles(a: number, b: number): Lot[];

/** Infinite spiral over district-area coordinates around area (0, 0). */
export function* areaCoordSpiral(): Generator<readonly [number, number]>;
```

### hash.ts and prng.ts

```ts
// hash.ts
export function fnv1a32(text: string): number;   // 32-bit unsigned FNV-1a over UTF-8 bytes

// prng.ts
export function mulberry32(seed: number): () => number;   // each call returns a float in [0, 1)
```

### descriptor.ts

```ts
export type RoofStyle = 'flat' | 'pitched' | 'stepped' | 'antenna';

export type Archetype =
  | 'shophouse' | 'apartment' | 'cafe' | 'slim-tower' | 'garden-house' | 'market-stack';

export const ARCHETYPES: readonly Archetype[]; // fixed table of six, in this order

export interface ThreadShapeInput {
  thread: string;
  floors: number;
  reopenedFloors: number[];
  beacon: boolean;
  title: string;
  district: string;
}

export interface Descriptor {
  threadId: string;

  // Shape fields: seeded only from the thread id hash. Stable across body edits.
  footprintWidth: number;    // sub-tile units, 0.60..0.92
  footprintDepth: number;    // sub-tile units, 0.60..0.92
  floorHeight: number;       // world units per floor, 0.9..1.3
  paletteIndex: number;      // 0..PALETTE_COUNT-1, base structure color
  accentIndex: number;       // 0..ACCENT_COUNT-1, neon accent
  roofStyle: RoofStyle;
  archetype: Archetype;      // base building style, ambient only
  decorSeed: number;         // unsigned 32-bit integer for the building kit

  // Content fields: from thread state. Change as entries are added.
  floors: number;            // 1..12
  isScaffold: boolean;       // floors === 1
  reopenedFloors: number[];  // violet marked floors
  beacon: boolean;           // rooftop beacon lit

  // Label fields.
  title: string;             // neon sign label (short title only)
  district: string;
}

export function generateDescriptor(input: ThreadShapeInput): Descriptor;
```

`generateDescriptor` seeds a mulberry32 PRNG with `fnv1a32(input.thread)` and draws the shape fields in a fixed sequence. It copies the content and label fields straight from the input. Because shape draws depend only on the thread id, two inputs that differ only in body-derived content (or in `title`) produce identical shape fields.

## Data Models

### Entry file format

```markdown
---
id: 2026-11-30-k3f9
thread: 2026-11-30-k3f9
event: start            # start | continue | explained | reopen
kind: question          # question | opinion | idea (start only, optional)
title: Orders up, revenue down
district: Work
lot: [3, -2]            # start only, optional; tile coordinates [x, y]
created: 2026-11-30T19:42:00+07:00
---
I don't get why orders went up but revenue went down.

## What's your best guess right now?
Maybe the discount campaign.
```

Required fields on every entry: `id`, `thread`, `event`, `created`. A `start` entry additionally requires `title` and `district`. `kind` and `lot` are optional and meaningful only on `start`.

### Thread state derivation

| Field | Rule | Requirement |
| --- | --- | --- |
| `entries` | Sorted by `(createdTime, id)` ascending | 4.2 |
| `startEntry` | First entry whose `event` is `start`, in that order | 4.9 |
| `floors` | `min(entries.length, 12)` | 4.3 |
| `beacon` | Last `explained`/`reopen` in order sets it true/false; false if neither | 4.4-4.6 |
| `reopenedFloors` | Ordered positions of `reopen` entries within `entries` | 4.7 |
| `waiting` | `entries.length > 0 && startEntry === undefined` | 4.10, 4.11 |
| `title`, `district` | From `startEntry` when present | 4.8 |

### Grid and district model

- A **Lot** is an integer tile `[x, y]`, `+x` east and `+y` south.
- A **District_Area** is a 4x4 block. Area `(a, b)` covers `4a..4a+3` by `4b..4b+3`. Its center-most tile is `(4a+1, 4b+1)`.
- Districts claim areas in `areaCoordSpiral()` order starting at area `(0, 0)` (the origin). Per decision #19 and the owner's approval, the claim order follows Placement_Order with no district-name tie-break: the first thread (in Placement_Order) that needs space for an unseen district triggers the claim of the next unclaimed area.

## Algorithms

### Created_Time comparison

`createdTime(entry) = Date.parse(entry.created)`. Requirement 1.7 guarantees the string has an explicit offset, so two identical instants written in different offsets compare equal by millisecond. Ordering always applies the `id` tie-break after Created_Time so the comparator is total.

### Parsing (`parseEntry`)

1. If the text does not start with a `---` line that is later closed by another `---` line, return `missing-front-matter` (1.9).
2. Parse the block between the delimiters with `yaml.parse`, catching exceptions and converting them to a `missing-front-matter`/`invalid-*` error as appropriate.
3. Collect missing required fields (`id`, `thread`, `event`, `created`, plus `title` and `district` when `event` is `start`). If any are missing, return `missing-fields` naming each (1.5).
4. If `event` is not one of the four allowed values, return `invalid-event` naming the value (1.6).
5. If `Date.parse(created)` is `NaN` or the string lacks an offset (checked by a regex for `Z` or `±HH:MM`), return `invalid-created` naming the value (1.7).
6. If `lot` is present and is not a two-element array of integers, return `invalid-lot` naming the value (1.8).
7. The body is everything after the closing `---`, with one leading blank line removed and `normalizeBody` applied. `## Heading` sections are preserved verbatim within the body string (1.4).

### Serializing (`serializeEntry`)

Emit `---`, then the present fields in the fixed order listed above using `yaml.stringify` on a plain object (or hand-written lines for `lot` to force the `[x, y]` flow form), then `---`, a blank line, and the normalized body. The field order and the `start`-only gating make the output a deterministic function of the entry.

### Reducing (`reduceThreads`)

1. **Deduplicate by id** (4.12). Group entries by `id`. For each group with more than one entry, keep the entry whose `serializeEntry` output is smallest by UTF-16 code unit order (JavaScript `<` on strings). This is order-independent because it depends only on the set of serialized strings.
2. **Group by thread** (4.1). Partition the deduplicated entries by `thread`.
3. For each group, sort by `(createdTime, id)`, then compute `startEntry`, `floors`, `beacon`, `reopenedFloors`, `waiting`, `title`, `district` per the table above.
4. Return threads sorted by `thread` ascending.

### Lot resolution (`resolveLots`)

Process only threads that have a `startEntry`, in **Placement_Order** = `startEntry` Created_Time ascending, ties by `thread` id ascending (5.1, 5.2 excludes waiting threads because they have no start entry).

The resolver keeps two structures: `occupied: Map<string, string>` from tile key `"x,y"` to the owning thread id, and `claimedAreas: Map<string, AreaCoord[]>` from district name to the areas it has claimed in claim order.

**Single pass in Placement_Order** (decision #22, refining #19). For each thread, in Placement_Order:

1. **Ensure the district has an area (5.3).** If the thread's district has no claimed area, claim the first unclaimed area in `areaCoordSpiral()` order. This first claim does not require the area to contain a free tile. The step runs for every processed thread, including a thread that keeps its explicit lot, because Requirement 5.3 applies whenever the resolver processes a thread of a district with no claimed area (and 5.1 processes every thread with a start entry). The claimed area does not need to contain the thread's explicit lot.
2. **Choose a tile.**
   - The thread has a `lot` and the tile is free: keep it (5.4).
   - The thread has a `lot` and the tile is taken: the holder is necessarily an earlier thread in Placement_Order, so the earliest start Created_Time (ties by smallest `thread` id) wins, as 5.5 and decision #19 require. Move this thread to the first free tile in `spiral(x, y)` around its original tile (5.5).
   - The thread has no `lot`: take the first free tile in `areaSpiralTiles` of the earliest-claimed area of its district that still has a free tile (5.6). If every claimed area of the district is full, claim the next unclaimed area in `areaCoordSpiral()` order that contains a free tile and take its first free tile (5.7).
3. **Occupy the chosen tile.**

"Free" always means free with respect to the threads already processed, which matches the Glossary's Free_Tile. Each decision (tile, area claim) depends only on threads earlier in Placement_Order, and a thread whose start entry is strictly later than every existing entry is processed last. So adding it leaves every earlier result unchanged (Property 4; 5.4, 5.5, 5.8), and the fixed order plus "first free in a fixed spiral" makes the result independent of input order (5.10, 5.11).

Behavior to note: an explicit lot of a later thread that names the tile an earlier lot-less thread already received is displaced, even though no other thread names that tile explicitly. The earlier thread keeps its tile. (The earlier two-pass design placed all free explicit lots first, which let a later explicit lot push an earlier lot-less thread to a different tile and broke Property 4.)

Return a `LotAssignment` for every processed thread, in Placement_Order (5.9).

### Spiral generation

`spiral(cx, cy)` yields the center, then for each ring `r = 1, 2, ...` yields the `8r` tiles using the walk defined in the Glossary: start at `(cx+r, cy-r+1)`, south to `(cx+r, cy+r)`, west to `(cx-r, cy+r)`, north to `(cx-r, cy-r)`, east to `(cx+r, cy-r)`. `areaSpiralTiles(a, b)` runs `spiral(4a+1, 4b+1)` and keeps the first tiles that fall inside the area until all 16 are collected. `areaCoordSpiral()` runs `spiral(0, 0)` over area coordinates.

### Descriptor generation

```
rng = mulberry32(fnv1a32(thread))
footprintWidth = 0.60 + rng() * 0.32
footprintDepth = 0.60 + rng() * 0.32
floorHeight    = 0.90 + rng() * 0.40
paletteIndex   = floor(rng() * PALETTE_COUNT)
accentIndex    = floor(rng() * ACCENT_COUNT)
roofStyle      = ROOF_STYLES[floor(rng() * ROOF_STYLES.length)]
archetype      = ARCHETYPES[floor(rng() * ARCHETYPES.length)]
decorSeed      = floor(rng() * 2^32)          // unsigned 32-bit integer
```

Content and label fields are copied from the input. The draw order is fixed, so the shape is a pure function of the thread id.

`archetype` and `decorSeed` are drawn last (Requirement 6.10). Appending draws to a mulberry32 sequence leaves the earlier draws unchanged, so every existing thread keeps its footprint, floor height, palette, accent, and roof style.

The `ARCHETYPES` table stays at six entries in a fixed order even if the building kit ships fewer archetype modules. The renderer maps an archetype without a module to a fallback archetype. Changing the table size or order would change the archetype of existing threads, so the table is locked like the other constants.

`decorSeed` is the only input the building kit needs for decorations. The kit derives each floor's decorations from `decorSeed` and the floor index, so adding a floor never changes the decorations of the floors below it. That rule belongs to the `building-kit` spec; the City_Model only supplies the seed.

## Correctness Properties

A property is a characteristic or behavior that should hold true across all valid executions of a system: a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.

### Property 1: Serializer round trip

*For any* valid `Entry`, serializing it and parsing the result returns an `Entry` that satisfies Structural_Equality with the original.

**Validates: Requirements 3.1, 3.2, 1.1, 2.1, 2.2, 2.3, 2.4**

### Property 2: Order independence

*For any* set of entries, reducing then resolving lots produces the same threads and the same lot for each thread regardless of the input order.

**Validates: Requirements 4.1, 4.2, 5.11, 5.10**

### Property 3: Duplicate ids are idempotent

*For any* set of entries, injecting additional entries that reuse existing `id` values (with equal or different content) produces the same reduced threads as the set that keeps only the lexicographically smallest serialized entry per `id`, regardless of input order.

**Validates: Requirements 4.12**

### Property 4: Adding a later entry moves no other building

*For any* resolved city, adding one new entry whose Created_Time is later than every existing entry changes only its own thread and leaves every other thread's lot unchanged.

**Validates: Requirements 5.4, 5.5, 5.8, 5.10**

### Property 5: Body text does not change shape

*For any* thread, changing only entry body text (and therefore the body-derived content, not the thread id) leaves the Descriptor shape fields (`footprintWidth`, `footprintDepth`, `floorHeight`, `paletteIndex`, `accentIndex`, `roofStyle`, `archetype`, `decorSeed`) unchanged.

**Validates: Requirements 6.2, 6.3, 6.4, 6.8, 6.9**

### Property 6: Orphan follow-ups wait then attach

*For any* thread whose start entry is absent, the thread stays a Waiting_Thread with no lot until its start entry is added, after which the thread is no longer waiting and receives a lot.

**Validates: Requirements 4.10, 4.11, 5.2**

### Property 7: Lot conflicts resolve deterministically

*For any* set of threads with conflicting tile claims, the thread whose start entry has the earliest Created_Time (ties broken by the smallest `thread` id) keeps the tile, and the resolved lots are identical regardless of input order.

**Validates: Requirements 5.5, 5.11**

## Error Handling

- **Parsing never throws.** `parseEntry` returns a `ParseError` for every malformed input class in Requirement 1 (missing front matter, missing fields, invalid event, invalid created, invalid lot). YAML parse exceptions are caught and converted.
- **Error messages name the offender.** `missing-fields` lists every missing field; `invalid-event`, `invalid-created`, and `invalid-lot` quote the offending value so a caller can surface it.
- **Reducer tolerates bad shapes gracefully.** A thread with only follow-ups becomes a `Waiting_Thread` rather than an error (4.10). Duplicate ids are resolved by the deterministic tie-break (4.12) instead of failing.
- **Lot resolver skips threads without a start entry** (5.2); it never assigns a lot to a waiting thread and never returns an assignment for one.
- **Callers own I/O errors.** File reads, IndexedDB access, and zip handling live in other specs; the core only consumes and returns in-memory values.

## Testing Strategy

Tests use Vitest and fast-check, live next to the code as `*.test.ts`, and run with `npx vitest run` (never watch mode in agent sessions). No new runtime dependencies are added; fast-check is already a dev dependency.

### Property reflection (redundancy removed)

The prework identified several redundant checks, reduced to the seven properties above. Requirement 3.2 is subsumed by the serializer round trip (Property 1) once the generator produces values from `Entry` arbitraries. Requirements 4.1 and 4.10 are exercised by the order-independence (Property 2) and waiting (Property 6) properties rather than as separate tests. Requirements 6.2/6.3 (equal inputs give equal descriptors) are covered by the body-invariance property (Property 5), which varies body content and asserts shape equality. The seven properties match the seven listed in `docs/implementation-plan.md` Task 3.

### Property-based tests

Property-based testing applies here because the core is pure functions over a large structured input space (notes, entry sets, threads). Each of the seven properties above is implemented as a **single** fast-check property configured with `{ numRuns: 100 }` or more (Requirement 8.8). Each test carries a tag comment in the form:

`// Feature: city-model, Property N: <property text>`

Generator strategy:

- **Valid `Entry` arbitrary** (Properties 1, 5): generates an `id`/`thread`, a random `event`, a `created` string built from a random epoch plus a random offset, an optional `title`/`district`/`kind`/`lot` gated on `event === 'start'`, and a body drawn from a pool that includes `## Heading` sections, CRLF line endings, and trailing whitespace to exercise `normalizeBody`.
- **Entry-set arbitrary with shared threads** (Properties 2, 3, 6): generates a small set of thread ids, then for each entry picks a thread id from that set so threads realistically share entries. Property 3 derives duplicate-id entries by cloning an entry's `id` with mutated content. Property 2 shuffles the set with `fc.shuffledSubarray`/a permutation arbitrary and compares results.
- **Monotonic `created`** (Property 4): generates a base set, resolves it, then generates one extra entry whose Created_Time is `max(existing) + delta` for a positive `delta`, and compares lots before and after.
- **Conflicting-lot arbitrary** (Property 7): generates several threads that all carry the same explicit `lot`, with distinct start times, then resolves across shuffled orders.

### Example and edge-case unit tests

Property tests cover the universal behavior; a small number of example tests pin concrete branches without duplicating that coverage:

- Parse a known-good `start` note and assert the five core fields plus `kind` and `lot` (1.1, 1.2).
- Parse notes that trigger each error branch and assert the `code` and that the message names the offender (1.5, 1.6, 1.7, 1.8, 1.9).
- Reduce a thread whose last event is `explained` then `reopen` and assert the beacon flips (4.4-4.6).
- Assert `spiral(0, 0)` yields the Glossary's ring-1 sequence exactly, and that `areaSpiralTiles(0, 0)` returns all 16 tiles of area `(0, 0)` (supports 5.6, 5.7).
- Parse every `samples/*.md` file and assert no parse error (7.5).
- For a fixed list of thread ids, assert that the first six shape fields equal a reference computed with the original six-draw sequence, that `archetype` is one of `ARCHETYPES`, and that `decorSeed` is an integer in `[0, 2^32)` (6.8, 6.9, 6.10).

### Deliberately breaking the lot resolver

The implementation plan calls for a recorded shrunk counterexample for the Kiro write-up. Procedure:

1. Temporarily change the conflict rule in `lots.ts` from "the earlier thread in Placement_Order keeps the tile" to the old "smaller `thread` id keeps the tile" (the rule decision #19 replaced). In the single pass this means: when a thread with an explicit `lot` finds the tile occupied and its `thread` id is smaller than the holder's, it takes the tile even though it is later in Placement_Order, and the evicted earlier holder is re-placed (first free tile in `spiral(x, y)` around the tile it lost).
2. Run `npx vitest run src/core/lots.test.ts`. Property 4 (adding a later entry moves no other building) fails because a newly imported later entry with a small `thread` id can now evict an existing building.
3. fast-check shrinks the failure to a minimal counterexample: two threads, one existing with a large `thread` id and an early start, one added later with a small `thread` id claiming the same tile. Copy the printed counterexample and seed into `docs/decisions.md` as evidence that the property catches the regression.
4. Revert the change and confirm the suite is green again.

This exercise is documentation only; the shipped resolver uses the earliest-start rule.

## Sample fixtures plan (`samples/`)

About ten English notes across three districts, exercising every event type and one orphan. All notes parse without error (7.5). Thread ids double as file-name stems.

| File | thread | event | district | Notes |
| --- | --- | --- | --- | --- |
| `work-orders-start.md` | work-orders | start (question) | Work | Thread A floor 1 |
| `work-orders-continue.md` | work-orders | continue | Work | Thread A floor 2 |
| `work-orders-explained.md` | work-orders | explained | Work | lights beacon |
| `work-standup-start.md` | work-standup | start (opinion) | Work | second Work thread |
| `learn-rust-start.md` | learn-rust | start (idea) | Learning | Thread in District 2 |
| `learn-rust-continue.md` | learn-rust | continue | Learning | floor 2 |
| `learn-rust-reopen.md` | learn-rust | reopen | Learning | marked floor, beacon off |
| `life-moving-start.md` | life-moving | start (question) | Life | District 3 |
| `life-budget-start.md` | life-budget | start (opinion) | Life | explicit `lot` to exercise 5.4 |
| `orphan-reply-continue.md` | mystery-thread | continue | (none) | orphan: no start entry -> Waiting_Thread |

This set spans three districts (Work, Learning, Life), includes at least one `continue`, one `explained`, and one `reopen` (7.3), and one follow-up whose start is absent (7.4). The `life-budget-start.md` note carries an explicit `lot` so the kept-lot path (5.4) has fixture coverage in addition to the property test.

## Constants

Locked by decision #21 and used across the modules:

- `FLOOR_CAP = 12`
- `DISTRICT_AREA_SIZE = 4`
- FNV-1a 32-bit offset basis `0x811c9dc5`, prime `0x01000193`
- mulberry32 as the only PRNG, seeded by `fnv1a32(thread)`
- `PALETTE_COUNT`, `ACCENT_COUNT`, and `ROOF_STYLES` are small fixed tables in `descriptor.ts`; their exact sizes are a renderer concern and may be tuned without affecting determinism.
- `ARCHETYPES` holds six values in the order `shophouse`, `apartment`, `cafe`, `slim-tower`, `garden-house`, `market-stack` (decision #27). Its size and order are locked.
