# Decision log

Each entry records a product or technical decision, the date (WIB), and the reason. Newer entries go at the bottom. When a decision reverses an earlier one, link back to it.

| # | Date | Decision | Reason |
| --- | --- | --- | --- |
| 1 | 2026-11-30 | Enter the **Frankenstein** category. | The owner wants to stitch two unrelated things into something useful. |
| 2 | 2026-11-30 | Build a responsive **web app** for laptop and mobile browsers. | One codebase for both targets; judges can open a link with no install. |
| 3 | 2026-11-30 | All assets are **code-generated at development time**. No Blender, no image generation. | Consistent style, small download, and fully reproducible from the repository. |
| 4 | 2026-11-30 | Use the **PlayCanvas engine** from npm, code only, not the PlayCanvas Editor. | Real 3D lighting (`CameraFrame` bloom, volumetric fog, grading). Editor projects live on PlayCanvas servers, which hides code from judges and Kiro. |
| 5 | 2026-11-30 | **Local-first** storage, no accounts or backend. | Judges can try it instantly; nothing to keep alive until January 30, 2027. Trade-off: no sync between devices. |
| 6 | 2026-11-30 | Dropped task management, a free-form editor, spaced repetition, YouTube or podcast integration, and AI-generated questions. | Each competes with mature apps or adds scope the solo build cannot finish before the deadline. |
| 7 | 2026-11-30 | **No blank page.** Users start from sentence starters and guided prompts. | The target user freezes when asked to write freely and fears doing it "wrong". |
| 8 | 2026-11-30 | Notes are stored as **plain Markdown files**, and the city is rebuilt from them. This is the Frankenstein stitch. | Markdown (static writing format) as the level format of a real-time game engine. The user owns their data as plain files. |
| 9 | 2026-11-30 | Visual direction: **pixel in materials and shapes, full-resolution lighting**. | Matches the "high fidelity, blocky, not censored-pixelated" target, uses built-in `CameraFrame` effects, and stays stable when the camera moves. |
| 10 | 2026-11-30 | Camera: **perspective with a narrow FOV**, placed far away, free orbit with pitch clamped to 20–60°. Replaces the earlier orthographic plan. | PlayCanvas volumetric fog requires a perspective camera. A narrow FOV keeps the near-isometric look. |
| 11 | 2026-11-30 | Product direction **A, "City of open questions"**: one building per thread (question, opinion, or idea), one floor per entry. | Covers capture in the moment, choosing what to think about next, and returning to an old question. Strongest Frankenstein demo: importing one follow-up file changes an existing building. Chosen over a timer-centred study companion (B) and a nightly ritual (C). |
| 12 | 2026-11-30 | **One visual element, one meaning.** The beacon lights only on an explicit "I can explain this now". Reopen adds a marked floor; buildings never shrink. | Reviews showed that mixing time, note count, and understanding in one visual language misleads users. An automatic "resolved" rule was dishonest. |
| 13 | 2026-11-30 | Building shape is seeded from the thread **`id`**, not the text. The neon sign shows the **short title only**. | Editing a word must not change the building the user recognizes. Private thoughts must not be displayed in public spaces. |
| 14 | 2026-11-30 | Removed the onboarding question "What brings you here?". | Sentence starters already guide the first action; the question added a decision without adding value. |
| 15 | 2026-11-30 | The focused-study timer is a **stretch goal** ("Work on this" screen), not a core card. | The value for the user is keeping their question visible while studying. Timer edge cases and scaffold animation are costly for a solo build. |
| 16 | 2026-11-30 | Core promise: **"Your city never moves."** It is enforced with property-based tests and a hook. | A moving or duplicated building breaks spatial navigation and the import demo. This is the main Kiro story for the write-up. |
| 17 | 2026-11-30 | Personal entrant details are kept in a local-only steering file excluded through `.git/info/exclude`, not `.gitignore`. | Keeps personal data out of the public repository while `.kiro/` stays tracked as the rules require. |
| 18 | 2026-12-01 | Start on the current major versions: Vite 8, TypeScript 7, Vitest 5, PlayCanvas 2.24. CI runs on Node.js 24 LTS. | Avoids upgrades in the middle of the hackathon. The headless check confirmed that the WebGL 2 fallback renders when WebGPU is unavailable. |
| 19 | 2026-12-01 | City model lot conflicts: the Thread whose start Entry has the earlier `created` keeps a contested tile (ties by smaller `thread` id); the other moves to the nearest free tile in spiral order. Threads are placed in that same order, and waiting threads get no Lot. Replaces the earlier "smaller id keeps the tile" rule in `city-model` Requirement 5. | The id rule let a newly imported note displace an existing building, which broke "Your city never moves" (Requirement 8.4). |
| 20 | 2026-12-01 | City model notes: `title` and `district` are required only on `start` Entries; when several Entries share an `id`, the one with the lexicographically smallest serialized text is kept. | Follow-up notes should not repeat thread metadata, and duplicate ids with different content need a deterministic, order-independent winner. |
| 21 | 2026-12-01 | City model constants are locked: Floor_Cap 12, clockwise square spiral starting east (+x east, +y south), 4×4 district areas claimed on a district-level spiral from the origin, FNV-1a 32-bit hash feeding mulberry32, and structural (not byte-for-byte) round-trip equality. | Concrete values make the requirements testable and remove ambiguity before design starts. |
| 22 | 2026-12-01 | City model lot resolver uses a single pass in Placement_Order instead of two passes (kept explicit lots first, then the rest). Refines #19. | The two-pass version let a later thread's explicit lot take a tile an earlier lot-less thread would have received (counterexample: `a` Work no lot at t0 gets (1,1); adding later `b` with lot [1,1] moved `a` to (2,1)), breaking "Your city never moves" (#16). |
| 23 | 2026-12-01 | City model experiment: temporarily restored the old rule (a later thread with a smaller id takes a contested tile) and confirmed the property tests catch it, then reverted. See [Evidence for #23](#evidence-for-23). | Shows that P4 enforces "Your city never moves" (#16) and that the earliest-start rule (#19, #22) is needed: with the old rule, a later import with a smaller id evicted an existing building. P7 failed too (seed -490438418). |

### Evidence for #23

Shrunk P4 counterexample (fast-check, shrunk 31 times). Two threads in Work: a later import with a smaller id would have evicted an existing building.

```text
seed: 767617625
path: 1:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:0:1:1:1:1:1:1:1:1:1
before: thread "0"    start 2026-11-30T12:00:00Z,      no lot   -> [1,1]
added:  thread "!tag" start 2026-11-30T12:01+00:00,    lot [1,1]
after:  thread "0" moved to [2,1] because "!tag" < "0" (expected [1,1])
```
