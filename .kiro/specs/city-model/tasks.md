# Implementation Plan: City Model

**Delivery:** Keep these task records intact. Future product work is scoped in the [implementation roadmap](../../../docs/implementation-plan.md#hackathon-roadmap), not appended here as cross-feature tasks.

## Overview

This plan builds the pure `src/core` city model in the one-way data-flow order from the design: entry types, hash and PRNG, spiral, parser and serializer, thread reducer, lot resolver, descriptor generator, then the public surface and sample fixtures. Each step lands with its tests so a regression shows up in the step that caused it.

Conventions for every task:

- Code is TypeScript in strict mode and stays pure: no DOM, no PlayCanvas, no IndexedDB, no `Date.now()`, no `Math.random()`.
- Tests sit next to the code as `*.test.ts` and run with `npx vitest run` (never watch mode).
- Property tests use fast-check with `{ numRuns: 100 }` or more and start with the tag comment `// Feature: city-model, Property N: <property text>`. Each property is one test.
- Property tests P1 to P7 are required. Only minor example tests are marked optional with `*`.
- Each numbered top-level task is one commit. The message names the spec and the task, for example `feat(city-model): task 4 parse and serialize entries`. Checkpoints only commit if they needed fixes.

## Tasks

- [x] 1. Define entry types and helpers (commit: `feat(city-model): task 1 entry types and helpers`)
  - [x] 1.1 Create `src/core/entry.ts`
    - Export `EventKind`, `Kind`, `Lot`, and the `Entry` interface exactly as in the design (`created` stays the raw string; `title`, `district`, `kind`, `lot` optional)
    - Export `FLOOR_CAP = 12`
    - Implement `createdTime(entry)` as `Date.parse(entry.created)`
    - Implement `normalizeBody(body)`: replace `\r\n` and `\r` with `\n`, then trim trailing whitespace
    - Implement `entriesEqual(a, b)` for Structural_Equality: equal front matter fields (compare `lot` element by element, treat missing and `undefined` alike) and equal normalized bodies
    - _Requirements: 1.1, 1.2, 3.1, 4.2, 4.3_
  - [x] 1.2 Write unit tests for entry helpers in `src/core/entry.test.ts`
    - `normalizeBody` turns CRLF and CR into LF and drops trailing spaces and newlines
    - `entriesEqual` ignores line-ending and trailing-whitespace differences and detects a changed field
    - `createdTime` gives equal values for the same instant written with `Z` and with `+07:00`
    - _Requirements: 3.1, 4.2_

- [x] 2. Implement the thread hash and seeded PRNG (commit: `feat(city-model): task 2 hash and prng`)
  - [x] 2.1 Create `src/core/hash.ts` with `fnv1a32(text)`
    - Encode the text as UTF-8 with `TextEncoder`, start from offset basis `0x811c9dc5`, XOR each byte, multiply by prime `0x01000193` using `Math.imul`, and return the result as an unsigned 32-bit number (`>>> 0`)
    - _Requirements: 6.2_
  - [x] 2.2 Create `src/core/prng.ts` with `mulberry32(seed)`
    - Return a closure that yields floats in `[0, 1)` and holds its own state; no global state
    - _Requirements: 6.2_
  - [x] 2.3 Write unit tests in `src/core/hash.test.ts` and `src/core/prng.test.ts`
    - Known FNV-1a vectors: `fnv1a32('') === 0x811c9dc5` and `fnv1a32('a') === 0xe40c292c`
    - Two generators with the same seed produce the same first 10 values, and every value lies in `[0, 1)`
    - _Requirements: 6.2_

- [x] 3. Implement spiral generators (commit: `feat(city-model): task 3 spiral order`)
  - [x] 3.1 Create `src/core/spiral.ts`
    - Export `DISTRICT_AREA_SIZE = 4`
    - Implement the `spiral(cx, cy)` generator: center first, then ring `r` starting at `(cx + r, cy - r + 1)` walking south, west, north, east as defined in the Glossary
    - Implement `areaSpiralTiles(a, b)`: walk `spiral(4a + 1, 4b + 1)` and keep tiles inside the area until all 16 are collected
    - Implement the `areaCoordSpiral()` generator as `spiral(0, 0)` over area coordinates
    - _Requirements: 5.3, 5.5, 5.6, 5.7_
  - [x] 3.2 Write unit tests in `src/core/spiral.test.ts`
    - The first 9 values of `spiral(0, 0)` are `(0,0)`, then exactly `(1,0), (1,1), (0,1), (-1,1), (-1,0), (-1,-1), (0,-1), (1,-1)`
    - Ring 2 of `spiral(0, 0)` has 16 distinct tiles, all at Chebyshev distance 2
    - `areaSpiralTiles(0, 0)` starts at `(1, 1)` and returns all 16 tiles of area `(0, 0)` with no duplicates; `areaSpiralTiles(-1, 2)` stays inside its area
    - _Requirements: 5.3, 5.6, 5.7_

- [x] 4. Parse and serialize entries (commit: `feat(city-model): task 4 parse and serialize entries`)
  - [x] 4.1 Create `src/core/parse.ts` with `parseEntry(text)`
    - Export `ParseErrorCode`, `ParseError`, and `ParseResult` as in the design; the function never throws
    - Return `missing-front-matter` when the text does not open with a `---` line closed by a later `---` line
    - Parse the block with `yaml.parse` inside `try`/`catch`; a YAML exception or a non-object result becomes a `missing-front-matter` error that includes the YAML message
    - Return `missing-fields` listing every missing required field (`id`, `thread`, `event`, `created`, plus `title` and `district` when `event` is `start`) in `fields` and in `message`
    - Return `invalid-event`, `invalid-created` (not parseable or no `Z`/`±HH:MM` offset), or `invalid-lot` (not a two-integer array), each quoting the offending value
    - Read `kind` and `lot` only on `start` entries; read `title` and `district` on any entry when present
    - Body: text after the closing `---`, with one leading blank line removed, then `normalizeBody`; `## Heading` sections stay in the body
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_
  - [x] 4.2 Create `src/core/serialize.ts` with `serializeEntry(entry)`
    - Write `---`, then fields in the fixed order `id`, `thread`, `event`, `kind`, `title`, `district`, `lot`, `created`, then `---`, a blank line, and `normalizeBody(entry.body)`
    - Write `kind` and `lot` only when `event` is `start` and the value is present; write `title` and `district` when present
    - Use `yaml.stringify` for scalar values so strings that look like numbers, booleans, or contain `:` or `#` are quoted; write `lot` in flow form `[x, y]`
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [x] 4.3 Write property test P1 in `src/core/serialize.test.ts`
    - **Property 1: Serializer round trip.** For any valid Entry, `parseEntry(serializeEntry(entry))` succeeds and the result satisfies `entriesEqual` with the original
    - Create `src/core/arbitraries.ts` (test-only helpers, imported only by `*.test.ts`) with a valid `Entry` arbitrary: random `event`; `created` built from a random epoch and a random offset (`Z` or `±HH:MM`); `title`, `district`, `kind`, `lot` gated on `event === 'start'`; titles and ids that include numeric-looking strings, `yes`, `:`, `#`, and quotes; bodies that include `## Heading` sections, CRLF line endings, `---` lines, and trailing whitespace
    - Also assert that parse, serialize, and parse again gives a structurally equal Entry
    - **Validates: Requirements 3.1, 3.2, 1.1, 2.1, 2.2, 2.3, 2.4, 8.1, 8.8**
  - [x] 4.4 Write parser example tests in `src/core/parse.test.ts`
    - A known-good `start` note (the design's example) parses with all fields, `kind`, `lot`, and the `## What's your best guess right now?` section in the body
    - A `continue` note without `title` and `district` parses; a `continue` note with `kind` and `lot` parses without those fields
    - One test per error code: missing front matter, missing fields (assert every missing name is listed), invalid event, `created` without offset, `lot` as `[1.5, 2]` or `[1]`; each asserts the `code` and that the message contains the offending value
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

- [x] 5. Checkpoint: parse and serialize
  - Run `npx vitest run` and `npx tsc --noEmit`. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Reduce entries into threads (commit: `feat(city-model): task 6 thread reducer`)
  - [x] 6.1 Create `src/core/reduce.ts` with `reduceThreads(entries)`
    - Export the `Thread` interface from the design
    - Deduplicate by `id`: for each `id`, keep the entry whose `serializeEntry` output is smallest by JavaScript `<` string comparison
    - Group by `thread`; sort each group by `(createdTime, id)` with an explicit comparator
    - Compute `startEntry` (first `start` in order), `floors = min(entries.length, FLOOR_CAP)`, `beacon` (last `explained` sets true, last `reopen` sets false, false if neither), `reopenedFloors` (indices of `reopen` entries), `waiting`, `title`, and `district` from `startEntry`
    - Return threads sorted by `thread` ascending
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12_
  - [x] 6.2 Write property test P3 in `src/core/reduce.test.ts`
    - **Property 3: Duplicate ids are idempotent.** For any set of entries, injecting extra entries that reuse existing `id` values (cloned unchanged or with mutated body, event, or `created`) and shuffling gives the same `reduceThreads` result as reducing the set that keeps only the smallest serialized entry per `id`
    - Add an entry-set arbitrary to `src/core/arbitraries.ts` that draws entries from a small pool of thread ids so threads share entries, with unique entry ids
    - **Validates: Requirements 4.12, 8.3, 8.8**
  - [x] 6.3 Write property test P6 in `src/core/reduce.test.ts`
    - **Property 6: Orphan follow-ups wait then attach.** For any thread whose follow-ups are present but whose start entry is absent, `reduceThreads` marks the thread `waiting` with no `startEntry`; after the start entry is added, the thread is not waiting and has `title` and `district` from the start entry
    - Task 7.2 extends this same test with the lot assertions once `resolveLots` exists
    - **Validates: Requirements 4.10, 4.11, 8.6, 8.8**
  - [x] 6.4 Write reducer example tests in `src/core/reduce.test.ts`
    - Beacon: `start, explained` gives true; `start, explained, reopen` gives false; `start, continue` gives false; `reopenedFloors` equals `[2]` for the second case
    - Floor cap: 15 entries give `floors === 12`
    - Two `start` entries: the earlier one by `(createdTime, id)` is the `startEntry`
    - Entries with equal `created` are ordered by `id`
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

- [x] 7. Resolve lots deterministically (commit: `feat(city-model): task 7 lot resolver`)
  - [x] 7.1 Create `src/core/lots.ts` with `resolveLots(threads)`
    - Export `LotAssignment`; skip threads without `startEntry`
    - Sort the rest into Placement_Order: `createdTime(startEntry)` ascending, then `thread` ascending
    - Single pass in Placement_Order (decision #22). For every thread, first claim the district's first area from `areaCoordSpiral()` if it has none, including threads that keep an explicit lot
    - A thread with a `lot` keeps it when the tile is free; when the tile is taken, move it to the first free tile of `spiral(x, y)` around its original tile. Keep a comment stating that the holder is an earlier thread in Placement_Order, so the earliest start wins (decision #19)
    - A thread without a lot gets the first free tile in `areaSpiralTiles` of its earliest-claimed area that has one, or claims the next unclaimed area with a free tile; then occupy the chosen tile
    - Track tiles in `Map<string, string>` keyed `"x,y"` and claimed areas per district in claim order; return assignments in Placement_Order
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11_
  - [x] 7.2 Extend property test P6 in `src/core/reduce.test.ts`
    - **Property 6: Orphan follow-ups wait then attach.** Add to the same test: while waiting, `resolveLots` returns no assignment for the thread; after the start entry is added, `resolveLots` returns exactly one assignment for it
    - **Validates: Requirements 5.2, 4.10, 4.11, 8.6, 8.8**
  - [x] 7.3 Write property test P2 in `src/core/lots.test.ts`
    - **Property 2: Order independence.** For any set of entries and any permutation of it, `reduceThreads` gives deep-equal threads and `resolveLots` gives deep-equal assignments
    - Generate some start entries with explicit `lot` values, including repeated tiles, so conflicts and kept lots are exercised; use `fc.shuffledSubarray` with full length or a permutation arbitrary
    - **Validates: Requirements 4.1, 4.2, 5.10, 5.11, 8.2, 8.8**
  - [x] 7.4 Write property test P4 in `src/core/lots.test.ts`
    - **Property 4: Adding a later entry moves no other building.** For any entry set and one new entry whose Created_Time is later than every existing entry, every thread other than the new entry's thread is deep-equal before and after in `reduceThreads`, and every thread that had a lot before keeps the same lot
    - The new entry is drawn from: a follow-up to an existing thread, a start for a waiting thread, a new start with no lot, and a new start whose explicit `lot` copies an existing thread's lot. The last case is what catches the regression in task 12
    - **Validates: Requirements 5.4, 5.5, 5.8, 5.10, 8.4, 8.8**
  - [x] 7.5 Write property test P7 in `src/core/lots.test.ts`
    - **Property 7: Lot conflicts resolve deterministically.** For any set of threads that all claim the same tile with distinct or tied start times, the thread with the earliest start Created_Time (ties by smallest `thread` id) keeps the tile, every other thread gets a different free tile, and the assignments are identical across shuffled input orders
    - **Validates: Requirements 5.5, 5.11, 8.7, 8.8**
  - [x] 7.6 Write lot resolver example tests in `src/core/lots.test.ts`
    - The first district's first thread lands on `(1, 1)`, the center-most tile of area `(0, 0)`
    - A second district claims area `(1, 0)`, the first ring-1 area in spiral order
    - 17 threads in one district fill all 16 tiles of its first area, and the 17th claims the next unclaimed area
    - A thread with a free explicit `lot` keeps it
    - _Requirements: 5.3, 5.4, 5.6, 5.7_

- [x] 8. Checkpoint: reducer and lot resolver
  - Run `npx vitest run` and `npx tsc --noEmit`. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Generate building descriptors (commit: `feat(city-model): task 9 descriptor generator`)
  - [x] 9.1 Create `src/core/descriptor.ts` with `generateDescriptor(input)`
    - Export `RoofStyle`, `ThreadShapeInput`, `Descriptor`, `PALETTE_COUNT`, `ACCENT_COUNT`, and `ROOF_STYLES`
    - Seed `mulberry32(fnv1a32(input.thread))` and draw shape fields in the fixed design order: `footprintWidth`, `footprintDepth`, `floorHeight`, `paletteIndex`, `accentIndex`, `roofStyle`
    - Copy `floors`, `reopenedFloors` (as a new array), `beacon`, `title`, and `district` from the input; set `isScaffold = floors === 1`
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.6, 6.7_
  - [x] 9.2 Write property test P5 in `src/core/descriptor.test.ts`
    - **Property 5: Body text does not change shape.** For any entry set and any rewrite of entry bodies only, reducing both versions and calling `generateDescriptor` per thread gives identical shape fields; calling `generateDescriptor` twice on equal inputs gives deep-equal descriptors
    - **Validates: Requirements 6.2, 6.3, 6.4, 8.5, 8.8**
  - [x] 9.3 Write descriptor example tests in `src/core/descriptor.test.ts`
    - `floors: 1` gives `isScaffold: true`; `floors: 3` gives `isScaffold: false`
    - The descriptor `title` equals the input title, and shape fields fall in their documented ranges
    - _Requirements: 6.5, 6.6, 6.7_

- [x] 10. Wire the public surface and sample fixtures (commit: `feat(city-model): task 10 public surface and samples`)
  - [x] 10.1 Create `src/core/index.ts`
    - Re-export the public types and functions from `entry.ts`, `parse.ts`, `serialize.ts`, `reduce.ts`, `lots.ts`, and `descriptor.ts`; do not export `arbitraries.ts`
    - _Requirements: 1.1, 2.1, 4.1, 5.9, 6.1_
  - [x] 10.2 Create the ten English sample notes in `samples/`
    - Files and contents follow the design's sample fixtures table: `work-orders-start.md`, `work-orders-continue.md`, `work-orders-explained.md`, `work-standup-start.md`, `learn-rust-start.md`, `learn-rust-continue.md`, `learn-rust-reopen.md`, `life-moving-start.md`, `life-budget-start.md` (with an explicit `lot`), and `orphan-reply-continue.md` (thread `mystery-thread`, no start)
    - Each body is one or two short sentences in plain English; start notes use a sentence starter and, where fitting, one guided-prompt `##` section
    - _Requirements: 7.1, 7.2, 7.3, 7.4_
  - [x] 10.3 Write the sample city test in `src/core/samples.test.ts`
    - Load every `samples/*.md` file as raw text with `import.meta.glob('/samples/*.md', { query: '?raw', import: 'default', eager: true })`
    - Assert every file parses with no error, the start entries span exactly three districts, the events include `continue`, `explained`, and `reopen`, `mystery-thread` is waiting, `work-orders` has its beacon lit, `learn-rust` has its beacon off with one reopened floor, and `life-budget` keeps its explicit lot
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 5.4_

- [x] 11. Final checkpoint: full test suite and type check
  - Run `npx vitest run` and `npx tsc --noEmit`. Confirm P1 to P7 all pass with at least 100 runs each. Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 8.8_

- [x] 12. Demonstrate that the properties catch a lot resolver regression (commit: `docs(city-model): task 12 record shrunk counterexample`)
  - [x] 12.1 Temporarily break the conflict rule and capture the counterexample
    - In `src/core/lots.ts`, change the single pass so that a later thread with a smaller `thread` id that claims an occupied tile takes it, and the earlier holder is re-placed at the first free tile of `spiral(x, y)` around that tile (the rule decision #19 replaced)
    - Run `npx vitest run src/core/lots.test.ts` and confirm that P4 (and P7) fail
    - Copy the shrunk counterexample, the seed, and the path that fast-check prints for P4
    - _Requirements: 8.4, 8.7_
  - [x] 12.2 Restore the rule and record the evidence
    - Revert `src/core/lots.ts` to the earliest-start rule and check with `git diff src/core/lots.ts` that no change remains
    - Run `npx vitest run` and confirm the suite is green
    - Add decision #23 to `docs/decisions.md` with the date, a one-line summary of the experiment, and the shrunk counterexample with seed and path in a short code block, noting that it shows two threads where a later import with a smaller id would have evicted an existing building
    - Commit only `docs/decisions.md`
    - _Requirements: 5.5, 8.4, 8.7_

- [x] 13. Add the archetype and decoration seed to descriptors (commit: `feat(city-model): task 13 archetype and decoration seed`)
  - [x] 13.1 Extend `src/core/descriptor.ts`
    - Export the `Archetype` type and the `ARCHETYPES` table: `shophouse`, `apartment`, `cafe`, `slim-tower`, `garden-house`, `market-stack`, in that order
    - After the existing six draws, draw `archetype = ARCHETYPES[floor(rng() * 6)]` and then `decorSeed = floor(rng() * 2^32)`; do not reorder the earlier draws
    - Add `archetype` and `decorSeed` to `Descriptor`, and re-export the new type and table from `src/core/index.ts`
    - _Requirements: 6.8, 6.9, 6.10_
  - [x] 13.2 Extend property test P5 in `src/core/descriptor.test.ts`
    - Add `archetype` and `decorSeed` to the shape fields compared by P5, and update the P5 tag comment to list them
    - Assert that `archetype` is one of `ARCHETYPES` and that `decorSeed` is an integer in `[0, 2^32)`
    - **Validates: Requirements 6.8, 6.9, 8.5, 8.8**
  - [x] 13.3 Write a draw-order regression test in `src/core/descriptor.test.ts`
    - For a fixed list of thread ids (including every thread in `samples/`), recompute the original six draws with `mulberry32(fnv1a32(id))` inside the test and assert that the first six shape fields of `generateDescriptor` equal them
    - _Requirements: 6.10_
  - [x] 13.4 Checkpoint: run `npx vitest run` and `npx tsc --noEmit`; ensure all tests pass, ask the user if questions arise

## Notes

- Tasks marked with `*` are minor example tests and can be skipped if time runs short. Property tests P1 to P7 are never optional (implementation plan: "Never cut: the Task 3 properties").
- `src/core/arbitraries.ts` holds shared fast-check generators. It imports `fast-check`, so only test files may import it, and `index.ts` does not re-export it.
- No new runtime dependency is needed: `yaml` is already a dependency and `fast-check` is a dev dependency.
- Tasks that edit the same test file are placed in separate waves of the dependency graph below.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.2", "3.1"] },
    { "id": 2, "tasks": ["2.3", "3.2", "4.1"] },
    { "id": 3, "tasks": ["4.2", "4.4"] },
    { "id": 4, "tasks": ["4.3"] },
    { "id": 5, "tasks": ["5"] },
    { "id": 6, "tasks": ["6.1"] },
    { "id": 7, "tasks": ["6.2"] },
    { "id": 8, "tasks": ["6.3"] },
    { "id": 9, "tasks": ["6.4", "7.1"] },
    { "id": 10, "tasks": ["7.2", "7.3"] },
    { "id": 11, "tasks": ["7.4"] },
    { "id": 12, "tasks": ["7.5"] },
    { "id": 13, "tasks": ["7.6"] },
    { "id": 14, "tasks": ["8"] },
    { "id": 15, "tasks": ["9.1"] },
    { "id": 16, "tasks": ["9.2"] },
    { "id": 17, "tasks": ["9.3", "10.1", "10.2"] },
    { "id": 18, "tasks": ["10.3"] },
    { "id": 19, "tasks": ["11"] },
    { "id": 20, "tasks": ["12.1"] },
    { "id": 21, "tasks": ["12.2"] },
    { "id": 22, "tasks": ["13.1"] },
    { "id": 23, "tasks": ["13.2"] },
    { "id": 24, "tasks": ["13.3"] },
    { "id": 25, "tasks": ["13.4"] }
  ]
}
```
