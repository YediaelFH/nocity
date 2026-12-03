# Design Document: Thought Capture

## Overview

Thought Capture lets a user write on the primary page, save one local Markdown note, open it immediately, and find it again after reload. The existing `city-model` Markdown format remains the source of truth. This feature adds no renderer changes, Markdown editor, full-text search, thread actions, or import/export.

## Architecture

The primary page mounts the note UI without waiting for the spike. The existing renderer starts independently; failure to load or initialize it cannot block the note UI. The `?gallery` and `?bench` paths retain their existing behavior.

| Module | Responsibility |
| --- | --- |
| `src/main.ts` and `index.html` | Provide the mount point and wire the note UI, application operations, storage, and browser clock and ID sources. Keep draft, persistence, and reader logic out of the entry point. |
| `src/ui/thoughtCapture.ts` and its stylesheet | Own the form, optional starters, pending and feedback states, the list, and the reader. Use ordinary DOM controls and an independently scrollable note area. |
| `src/notes.ts` | Coordinate capture and retrieval: validate a draft, build an Entry, serialize it, and read and order stored Entries. Depend on the existing `city-model` API and a small raw-storage contract, not on the DOM, IndexedDB, or PlayCanvas. |
| `src/storage/markdownStore.ts` | Implement the raw-storage contract with IndexedDB and the existing `idb-keyval` dependency. It does not interpret note text or depend on the UI, note operations, or renderer. |
| `src/core` | Provide the existing Entry types, parser, serializer, timestamp comparison, and normalization. No changes are planned. |

The storage boundary has only two operations: `add(id, markdown)` and `listRaw()`. The former adds one string and resolves only after transaction completion; the latter returns key/value pairs without assuming that an existing record is valid. The adapter and application operations conform to the same contract without importing each other. No generic repository framework, persistent index, migration layer, or new dependency is needed.

## Components and Interfaces

### Capture and save

- The form has a body textarea, an optional title, and non-blocking starter buttons. A starter can fill a blank draft or replace a starter that has not been edited; it does not replace user-written text. The form tracks whether it inserted a starter so that manually typed text is not rejected merely for matching starter copy.
- Note operations reject empty, whitespace-only, and inserted-starter-only bodies before requesting a write. With no non-blank title, use the trimmed first non-blank line across LF, CRLF, or CR line endings. Do not trim or truncate the body to create the title.
- Build a `start` Entry using a fresh identity for the entry and its new thread (the same new value may be used in both fields), the supplied ISO creation timestamp, the title, and `district: Loose thoughts`. Omit `kind` and `lot`. Serialize with `serializeEntry` and validate the generated Markdown with `parseEntry` before writing. Return the parsed, committed Entry to the UI.
- Disable repeated submission while one save is pending. Only after the write commits, add the returned Entry to the list and announce success with an **Open thought** control bound to its ID. It opens the saved Entry without reloading or waiting for another read. On failure, retain the draft and report the error without presenting the attempted save as a note.

### Browse and read

- Parse stored Markdown on initial load and after reload. Show valid `start` Entries newest first by creation instant, breaking equal instants by ascending Entry ID. If a save commits during the initial read, merge the read result by ID so that a stale response cannot remove the newly confirmed note.
- Show titles and creation times in selectable list rows. Wrap or truncate long titles only in the list presentation. The reader shows the full title and body, preserves line breaks, and wraps long uninterrupted text within its available width.
- Treat all title and body values as untrusted, including values parsed from IndexedDB. Insert them into the DOM as text (for example, using `textContent`), never as raw HTML or executable markup.

## Data Models

- **Draft:** Body, optional title, and the text of a starter that the form inserted, if any.
- **Stored record:** The Entry ID as key and the complete raw Markdown string as value, in a dedicated IndexedDB object store. Use an insert-only transaction (`add`, not `put`) so an occupied key cannot be overwritten.
- **Read result:** Valid Start_Entries and an unreadable-record count. Non-string values, parse failures, and key/Entry ID mismatches count as unreadable. A valid non-start Entry is left untouched and is not shown in the capture list. The list and reader use parsed data in memory only.

## Correctness Properties

### Property 1: Invalid drafts do not write

*For any* empty, whitespace-only, or unchanged inserted-starter-only draft, submission does not call the store's write operation.

**Validates: Requirements 1.3**

### Property 2: Fallback titles use the first non-blank line

*For any* valid draft without a non-blank title, the title is the trimmed first non-blank line of the body.

**Validates: Requirements 1.4**

### Property 3: Captured Markdown round-trips

*For any* valid capture, its written Markdown parses as one Start_Entry with the expected metadata and a body equal to the submitted body under `city-model` normalization.

**Validates: Requirements 1.5, 2.1, 3.2**

### Property 4: A successful save preserves existing thoughts

*For any* collection of saved notes, a successful capture adds exactly one new record and leaves every prior thought unchanged. A prior start entry that lacks a lot may gain exactly one `lot` line or value during the one-time backfill required by `city-renderer`; every other byte of that record, and every prior record that already has a lot, stays unchanged, even when the title or body matches a prior capture.

**Validates: Requirements 2.1, 2.2**

### Property 5: Note ordering is independent of storage enumeration

*For any* set of Start_Entries with distinct IDs, input permutations produce the same newest-first sequence of IDs, including when creation instants tie.

**Validates: Requirements 3.1**

## Error Handling

- **Invalid draft:** Explain that a thought is required; do not write anything.
- **Failed write or occupied ID:** Do not overwrite anything, clear the draft, or signal success. Allow a retry with a newly generated ID.
- **Failed store read:** Report that the list could not be loaded, not that it is empty. Keep capture independent of list loading, and retain any notes confirmed locally in the current session.
- **Unreadable record:** Leave its key and value untouched. Report an unreadable-record warning separately from a store-wide failure and show other readable notes. Do not expose raw text or parser details in the warning, and do not show the ordinary empty state if unreadable records are present. Reading never modifies or deletes stored data.

## Testing Strategy

- Run one Vitest `fast-check` test per property, with at least 100 cases each and the `Feature: thought-capture, Property N: <text>` tag. Reuse relevant `city-model` test generators and keep the existing parser and serializer regression suite green. Use an in-memory store for the note-operation properties; it does not replace the real IndexedDB check.
- Add focused examples for deferred commit, write rejection and retry, repeated submission while pending, and an initial read that resolves after a save. Cover valid and unreadable records in one read and confirm that the read never writes, removes, or repairs a record.
- Run the browser flow separately with the installed Playwright, a fresh Chromium profile, and real IndexedDB. On the primary page with 3D initialization unavailable, write without touching the starter or title controls, save, open in one action, reload, and find the same note. Verify raw stored Markdown, append-only behavior including an occupied key, and distinct captures with matching titles. Exercise an unreadable record alongside a valid one, a store-wide read failure, a long title on a narrow viewport, and literal HTML-like input in both title and body. Do not require browser installation for the default Vitest CI suite.

## Requirements Traceability

| AC | Design coverage | Verification |
| --- | --- | --- |
| 1.1 | Primary-page note mount independent of renderer startup | Browser flow with graphics unavailable |
| 1.2 | Optional, non-blocking starter controls | Browser flow without a starter; starter-only example |
| 1.3 | Draft validation before persistence | Property 1; visible validation example |
| 1.4 | First non-blank line as fallback | Property 2 |
| 1.5 | Body-only form; metadata supplied by note operations | Property 3; browser flow |
| 2.1 | One raw Markdown Start_Entry per committed capture | Properties 3–4; IndexedDB inspection |
| 2.2 | Insert-only storage and distinct IDs | Property 4; IndexedDB duplicate-title and occupied-key checks |
| 2.3 | Pending guard and acknowledgement after transaction completion | Deferred-commit and repeated-submit examples |
| 2.4 | Failed write leaves the draft available | Rejected-write and retry examples |
| 2.5 | Success feedback and one-action control using the committed ID | Browser flow before reload |
| 3.1 | List derived from stored Markdown, ordered by time and ID | Property 5; browser reload |
| 3.2 | Full saved content inserted as text | Property 3; browser multiline and literal-HTML check |
| 3.3 | Empty state only after a successful empty read | Fresh-profile browser check |
| 3.4 | A store-wide read failure reports that the list could not be loaded instead of showing the empty state | Store-wide read-failure check |
| 3.5 | Title constrained only in the list; full content wraps in reader | Narrow-viewport browser check |
| 3.6 | Unreadable records are left untouched and reported separately while all readable notes remain available | Mixed-record example and browser check with unchanged stored records |
