# Requirements Document

**Reassessment:** The Markdown schema, thread reduction, and deterministic resolver remain the core baseline. Floor/scaffold visualization below describes the legacy spike, not a requirement for new product features. The [reassessment record](../../../docs/research/fundamental-reassessment.md) records the reopen and import findings; confirm new behavior in its owning spec.

## Introduction

The City Model is the pure logic core of Nocity. It turns plain Markdown notes into a deterministic description of a city, with no rendering, storage, or UI concerns. It lives in `src/core` and follows the project rule that this layer is pure TypeScript: no DOM, no PlayCanvas, no IndexedDB, no `Date.now()`, and no `Math.random()`. All randomness comes from a seeded pseudo-random number generator fed a hash of a stable identifier.

This feature delivers five pure functions and their supporting data flow:

1. `parseEntry` reads one Markdown note (YAML front matter plus body) into an Entry value and reports malformed input instead of failing silently.
2. `serializeEntry` writes an Entry value back to the Markdown note format.
3. `reduceThreads` groups entries into Threads and computes floor count, beacon state, reopened-floor indices, and waiting status.
4. `resolveLots` assigns each Thread a stable tile position, keeping existing positions and resolving conflicts deterministically.
5. `generateDescriptor` produces the shape description of one building from stable thread properties, including its Archetype and Decoration_Seed, seeded only from the thread identifier so that body text never changes a building's appearance.

The core promise is **"Your city never moves"**: importing the same notes in any order, any number of times, produces the same city, and adding a note never moves an existing building. These requirements encode that promise as testable behavior.

Out of scope: 3D rendering, IndexedDB storage, import/export, capture UI, building-panel UI, and recommendations. Those live in other specs.

## Glossary

- **City_Model**: The collection of pure functions in `src/core` that transform Markdown notes into Thread and Descriptor values.
- **Entry**: One note. It has YAML front matter (metadata) and a Markdown body. Each Entry records one event in the life of a Thread.
- **Entry_Parser**: The `parseEntry` function. Reads Markdown text into an Entry value or a parse error.
- **Entry_Serializer**: The `serializeEntry` function. Writes an Entry value into Markdown text.
- **Thread**: One line of thinking (a question, opinion, or idea). A Thread is reconstructed from all Entries that share the same `thread` identifier.
- **Thread_Reducer**: The `reduceThreads` function. Groups Entries by `thread` and computes derived Thread state.
- **Event**: The `event` field of an Entry. One of `start`, `continue`, `explained`, or `reopen`.
- **Kind**: The `kind` field of a start Entry. One of `question`, `opinion`, or `idea`.
- **Start_Entry**: The Entry of a Thread whose Event is `start`. The Thread's title and District come from the Start_Entry.
- **Created_Time**: The instant in time represented by an Entry's `created` value after applying its time-zone offset. Every comparison of `created` values in this document compares Created_Time.
- **Structural_Equality**: Two Entries are structurally equal when every front matter field has an equal value and the bodies are equal after both bodies are normalized. Body normalization replaces every `\r\n` and `\r` line ending with `\n` and removes trailing whitespace at the end of the body. Byte-for-byte equality of the Markdown text is not required.
- **Lot**: A tile coordinate `[x, y]` (integers) giving a Thread its fixed position in the city grid. The coordinate convention is +x east and +y south.
- **Lot_Resolver**: The `resolveLots` function. Assigns a Lot to every Thread that has a Start_Entry and resolves conflicts deterministically.
- **Placement_Order**: The order in which the Lot_Resolver processes Threads: by the Created_Time of the Start_Entry ascending, with ties broken by the `thread` identifier in ascending lexicographic order.
- **Spiral_Order**: A fixed sequence of integer coordinates around a center coordinate `(cx, cy)`. The sequence starts with the center (ring 0). Each ring `r ≥ 1` then contains `8r` coordinates, visited clockwise: start at `(cx + r, cy - r + 1)`, walk south along `x = cx + r` to `(cx + r, cy + r)`, walk west along `y = cy + r` to `(cx - r, cy + r)`, walk north along `x = cx - r` to `(cx - r, cy - r)`, and walk east along `y = cy - r` to `(cx + r, cy - r)`. Ring 1 around `(0, 0)` is therefore `(1,0), (1,1), (0,1), (-1,1), (-1,0), (-1,-1), (0,-1), (1,-1)`.
- **District**: A user-chosen topic area that groups Threads. A District holds one or more District_Areas.
- **District_Area**: A 4×4 block of tiles. The District_Area with area coordinate `(a, b)` covers the tiles with `4a ≤ x ≤ 4a + 3` and `4b ≤ y ≤ 4b + 3`. District_Areas are claimed in Spiral_Order of area coordinates around area `(0, 0)`, which sits at the city origin.
- **Area_Spiral_Order**: The order in which tiles inside one District_Area are filled: Spiral_Order centered on the area's center-most tile `(4a + 1, 4b + 1)`, keeping only the coordinates inside the District_Area. The sequence contains all 16 tiles of the area.
- **Free_Tile**: A tile that no Thread earlier in Placement_Order holds as its resolved Lot.
- **Unclaimed_District_Area**: A District_Area that no District has claimed.
- **Descriptor**: A plain data record describing one building's shape and labels, used later by the renderer.
- **Descriptor_Generator**: The `generateDescriptor` function. Produces a Descriptor from stable Thread properties.
- **Archetype**: The base building style of a Descriptor. One of `shophouse`, `apartment`, `cafe`, `slim-tower`, `garden-house`, or `market-stack`. An Archetype is ambient variety only and carries no information about the Thread.
- **Decoration_Seed**: An unsigned 32-bit integer in a Descriptor. The building kit uses it to place decorations on each Floor and on the roof.
- **Thread_Hash**: The FNV-1a 32-bit hash computed over the UTF-8 bytes of a Thread's `thread` identifier.
- **Seeded_PRNG**: A mulberry32 pseudo-random number generator seeded with the Thread_Hash. It is the only source of randomness in the City_Model.
- **Floor**: One Entry rendered as one storey of a building.
- **Floor_Cap**: The maximum number of Floors a Thread reports for rendering. Floor_Cap equals 12.
- **Beacon**: A boolean rooftop state. True after an `explained` Event, false after a `reopen` Event.
- **Waiting_Thread**: A Thread that has Entries but no Start_Entry, because a follow-up arrived before its parent.

## Requirements

### Requirement 1: Parse a Markdown note into an Entry

**User Story:** As a developer, I want to parse a Markdown note into a structured Entry, so that the rest of the City_Model can work with typed values instead of raw text.

#### Acceptance Criteria

1. WHEN a note with valid YAML front matter and a body is provided, THE Entry_Parser SHALL return an Entry containing the fields `id`, `thread`, `event`, `created`, and `body`.
2. WHERE the Entry `event` is `start`, THE Entry_Parser SHALL read the required `title` and `district` fields, the optional `kind` field, and the optional `lot` field as a two-integer coordinate `[x, y]`.
3. WHERE the Entry `event` is `continue`, `explained`, or `reopen`, THE Entry_Parser SHALL read the `title` and `district` fields when they are present.
4. WHEN the body contains one or more `## Heading` sections, THE Entry_Parser SHALL preserve each section heading and its text in the parsed body.
5. IF the front matter is missing any required field, THEN THE Entry_Parser SHALL return a parse error that names each missing field, where the required fields are `id`, `thread`, `event`, and `created` on every Entry, plus `title` and `district` on an Entry whose `event` is `start`.
6. IF the `event` field holds a value other than `start`, `continue`, `explained`, or `reopen`, THEN THE Entry_Parser SHALL return a parse error that names the invalid Event value.
7. IF the `created` field is not an ISO 8601 date-time with an explicit time-zone offset, THEN THE Entry_Parser SHALL return a parse error that names the invalid `created` value.
8. IF the `lot` field is present but is not a pair of integers, THEN THE Entry_Parser SHALL return a parse error that names the invalid `lot` value.
9. IF the note text does not contain a YAML front matter block, THEN THE Entry_Parser SHALL return a parse error stating that front matter is missing.

### Requirement 2: Serialize an Entry into a Markdown note

**User Story:** As a developer, I want to serialize an Entry back into Markdown, so that the application can write notes to files and persist chosen Lots.

#### Acceptance Criteria

1. WHEN an Entry is provided, THE Entry_Serializer SHALL produce Markdown text with a YAML front matter block followed by the Entry body.
2. THE Entry_Serializer SHALL write the fields `id`, `thread`, `event`, and `created` into the front matter for every Entry.
3. WHERE the Entry `event` is `start`, THE Entry_Serializer SHALL write the `title` and `district` fields, SHALL write the `lot` field when a Lot is present, and SHALL write the `kind` field when a Kind is present.
4. WHERE the Entry `event` is `continue`, `explained`, or `reopen`, THE Entry_Serializer SHALL write the `title` and `district` fields when they are present and SHALL omit the `kind` and `lot` fields.

### Requirement 3: Preserve Entry content across a parse and serialize round-trip

**User Story:** As a developer, I want parsing and serializing to be inverse operations, so that reading and rewriting a note never corrupts its content.

#### Acceptance Criteria

1. WHEN an Entry is serialized and the resulting Markdown is parsed again, THE City_Model SHALL return an Entry that satisfies Structural_Equality with the original Entry.
2. WHEN a valid note is parsed, serialized, and parsed again, THE City_Model SHALL return an Entry that satisfies Structural_Equality with the Entry from the first parse.

### Requirement 4: Reduce Entries into Threads

**User Story:** As a developer, I want to group Entries into Threads with derived state, so that each building reflects the full history of one line of thinking.

#### Acceptance Criteria

1. WHEN a set of Entries is provided, THE Thread_Reducer SHALL group Entries by their `thread` field into one Thread per distinct `thread` value.
2. WHEN building a Thread, THE Thread_Reducer SHALL order that Thread's Entries by Created_Time ascending and break ties by `id` in ascending lexicographic order.
3. WHEN a Thread is built, THE Thread_Reducer SHALL set the Thread Floor count to the number of Entries in the Thread, limited to at most the Floor_Cap of 12.
4. WHEN a Thread's most recent Event by order is `explained`, THE Thread_Reducer SHALL set the Thread Beacon to true.
5. WHEN a Thread's most recent Event by order is `reopen`, THE Thread_Reducer SHALL set the Thread Beacon to false.
6. WHEN a Thread contains no `explained` or `reopen` Event, THE Thread_Reducer SHALL set the Thread Beacon to false.
7. WHEN a Thread is built, THE Thread_Reducer SHALL record the ordered positions of all `reopen` Entries as the Thread's reopened-floor indices.
8. WHEN a Thread has a Start_Entry, THE Thread_Reducer SHALL set the Thread title and District to the `title` and `district` values of the Start_Entry.
9. IF a Thread has more than one Entry with `event` equal to `start`, THEN THE Thread_Reducer SHALL use the first of those Entries in the Thread's Entry order as the Start_Entry.
10. IF a Thread has Entries but none with `event` equal to `start`, THEN THE Thread_Reducer SHALL mark that Thread as a Waiting_Thread.
11. WHEN a Waiting_Thread later receives its Start_Entry, THE Thread_Reducer SHALL mark that Thread as no longer waiting.
12. IF two or more Entries share the same `id`, THEN THE Thread_Reducer SHALL keep exactly one of those Entries: the Entry whose Entry_Serializer output is lexicographically smallest by UTF-16 code unit order.

### Requirement 5: Resolve Thread Lots deterministically

**User Story:** As a developer, I want every Thread placed on a stable tile, so that buildings keep their positions and the city never rearranges itself.

#### Acceptance Criteria

1. THE Lot_Resolver SHALL process every Thread that has a Start_Entry exactly once, in Placement_Order.
2. WHILE a Thread is a Waiting_Thread, THE Lot_Resolver SHALL exclude that Thread from tile claims and from Lot assignment.
3. WHEN the Lot_Resolver processes a Thread whose District has no claimed District_Area, THE Lot_Resolver SHALL claim for that District the first Unclaimed_District_Area in Spiral_Order around area `(0, 0)`.
4. WHEN a Thread has a Lot and that tile is a Free_Tile, THE Lot_Resolver SHALL keep that Thread's existing Lot.
5. IF two or more Threads claim the same tile, THEN THE Lot_Resolver SHALL keep the tile for the Thread whose Start_Entry has the earliest Created_Time, with ties broken by the lexicographically smallest `thread` identifier, and SHALL move each other Thread to the first Free_Tile in Spiral_Order around the claimed tile.
6. WHEN a Thread has no Lot and one of its District's claimed District_Areas contains a Free_Tile, THE Lot_Resolver SHALL assign the first Free_Tile in Area_Spiral_Order of the earliest-claimed District_Area of that District that contains a Free_Tile.
7. WHEN a Thread has no Lot and no claimed District_Area of its District contains a Free_Tile, THE Lot_Resolver SHALL claim for that District the next Unclaimed_District_Area in Spiral_Order that contains a Free_Tile and assign the first Free_Tile in Area_Spiral_Order of that District_Area.
8. WHEN several Threads have no Lot, THE Lot_Resolver SHALL assign their Lots in Placement_Order, by Start_Entry Created_Time ascending with ties broken by `thread` identifier ascending.
9. THE Lot_Resolver SHALL return the resolved Lot for every Thread that has a Start_Entry so that a caller can write a newly chosen Lot back into the Start_Entry.
10. WHEN the same set of Threads is resolved more than once, THE Lot_Resolver SHALL assign each Thread the same Lot every time.
11. WHEN the same set of Threads is provided in any input order, THE Lot_Resolver SHALL assign each Thread the same Lot and each District the same District_Areas regardless of order.

### Requirement 6: Generate a building Descriptor from stable Thread properties

**User Story:** As a developer, I want each building's shape derived only from stable properties, so that editing note text never changes a building the user recognizes.

#### Acceptance Criteria

1. WHEN a Thread's identifier, Floor count, reopened-floor indices, Beacon, title, and District are provided, THE Descriptor_Generator SHALL return a Descriptor describing the building's shape and labels.
2. THE Descriptor_Generator SHALL derive every random shape value from a Seeded_PRNG seeded with the Thread_Hash of the Thread identifier.
3. WHEN two Threads share the same identifier, Floor count, reopened indices, Beacon, title, and District, THE Descriptor_Generator SHALL return equal Descriptors.
4. WHEN only an Entry's body text differs, THE Descriptor_Generator SHALL return a Descriptor whose shape fields are unchanged.
5. THE Descriptor_Generator SHALL include the Thread title in the Descriptor for use as a sign label.
6. WHEN the Floor count is exactly 1, THE Descriptor_Generator SHALL report the building as a scaffold-only shape.
7. WHEN the Floor count is 2 or more, THE Descriptor_Generator SHALL report the building as stacked Floors.
8. THE Descriptor_Generator SHALL derive the Descriptor Archetype from the Seeded_PRNG as one of the six Archetype values.
9. THE Descriptor_Generator SHALL derive the Descriptor Decoration_Seed from the Seeded_PRNG as an unsigned 32-bit integer.
10. THE Descriptor_Generator SHALL draw the Archetype and the Decoration_Seed after every other shape value, so that the other shape values of every Thread stay equal to the values produced before the Archetype and Decoration_Seed were added.

### Requirement 7: Provide sample city fixtures

**User Story:** As a developer, I want a set of English sample notes, so that tests and a "Load sample city" action can exercise the City_Model with realistic data.

#### Acceptance Criteria

1. THE City_Model SHALL include about ten sample notes stored as Markdown files under `samples/`.
2. THE sample notes SHALL span three distinct Districts.
3. THE sample notes SHALL include at least one `continue` Event, at least one `explained` Event, and at least one `reopen` Event.
4. THE sample notes SHALL include at least one case where a follow-up Entry's Start_Entry is absent, producing a Waiting_Thread.
5. WHEN every sample note is parsed, THE City_Model SHALL return an Entry for each note with no parse error.

### Requirement 8: Verify determinism with property-based tests

**User Story:** As a developer, I want the core promise encoded as property-based tests, so that I can prove the city is deterministic and catch regressions automatically.

#### Acceptance Criteria

1. THE City_Model SHALL verify that for any valid Entry, serializing then parsing returns an Entry that satisfies Structural_Equality with the original (round-trip), validating Requirement 3.
2. THE City_Model SHALL verify that for any set of Entries, reducing then resolving Lots produces the same Threads and Lots regardless of input order, validating Requirements 4.1, 5.11.
3. THE City_Model SHALL verify that for any set of Entries, adding Entries that reuse existing `id` values, with equal or different content, produces the same reduced Threads as the set that keeps only the Entry with the lexicographically smallest serialized text per `id`, regardless of input order, validating Requirement 4.12.
4. THE City_Model SHALL verify that for any resolved city, adding one new Entry whose Created_Time is later than every existing Entry changes only its own Thread and moves no other Thread's Lot, validating Requirements 5.4, 5.5, 5.8, 5.10.
5. THE City_Model SHALL verify that for any Thread, changing only Entry body text leaves the Descriptor shape fields, including the Archetype and the Decoration_Seed, unchanged, validating Requirements 6.4, 6.8, 6.9.
6. THE City_Model SHALL verify that for any Thread whose Start_Entry is absent, the Thread stays a Waiting_Thread with no Lot until its Start_Entry is added, after which the Thread is no longer waiting, validating Requirements 4.10, 4.11, 5.2.
7. THE City_Model SHALL verify that for any set of Threads with conflicting tile claims, the Thread whose Start_Entry has the earliest Created_Time (ties broken by smallest `thread` identifier) keeps the tile and the resolved Lots are the same regardless of input order, validating Requirements 5.5, 5.11.
8. WHEN every property-based test is run with the project test command, THE City_Model SHALL pass each test with at least 100 generated cases per property.
