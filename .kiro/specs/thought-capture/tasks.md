# Implementation Plan: Thought Capture

## Overview

This plan delivers reusable note operations and local Markdown storage, then
connects them to the primary-page capture, save, browse, and read flow.

Conventions for every task:

- Use strict TypeScript. Reuse the existing `city-model` parser and serializer without changing them.
- Run unit tests with `npx vitest run` (never watch mode). Run browser verification separately from the default Vitest suite.
- Write one fast-check test per property with `{ numRuns: 100 }` or more and the tag `// Feature: thought-capture, Property N: <property text>`.
- Commit labels describe planned checkpoints, not completed commits. Final delivery uses the repository's verified-batch convention.
- Do not add runtime dependencies or change the renderer, legacy specs, or project configuration.

## Tasks

- [x] 1. Build reusable note operations (commit: `thought-capture: task 1 - reusable note operations`)
  - [x] 1.1 Create `src/notes.ts`
    - Reject invalid drafts before writing and derive the fallback title from the trimmed first non-blank line without changing the body.
    - Build one Start_Entry with the supplied identity and creation time, title, and `Loose thoughts` district. Omit kind and lot. Serialize and parse with the existing `city-model` API, and return the saved Entry only after the write completes.
    - Read valid Start_Entries from raw Markdown and order them newest first, breaking ties by Entry ID. Report unreadable records without modifying them or hiding valid notes.
    - _Requirements: 1.3, 1.4, 1.5, 2.1, 2.2, 3.1, 3.2, 3.6_
  - [x] 1.2 Write property and example tests in `src/notes.test.ts`
    - Exercise `src/notes.ts` with an in-memory store and reuse relevant `city-model` test generators.
    - **Property 1: Invalid drafts do not write**
    - **Validates: Requirements 1.3**
    - **Property 2: Fallback titles use the first non-blank line**
    - **Validates: Requirements 1.4**
    - **Property 3: Captured Markdown round-trips**
    - **Validates: Requirements 1.5, 2.1, 3.2**
    - **Property 4: A successful save preserves existing notes**
    - **Validates: Requirements 2.1, 2.2**
    - **Property 5: Note ordering is independent of storage enumeration**
    - **Validates: Requirements 3.1**
    - Check that a mixed read returns the valid notes and an unreadable-record count without changing any stored value.
    - _Requirements: 3.6_

- [x] 2. Persist raw Markdown in IndexedDB (commit: `thought-capture: task 2 - local Markdown storage`)
  - [x] 2.1 Create `src/storage/markdownStore.ts`
    - Implement `add` and `listRaw` with the existing `idb-keyval` dependency. Store one raw Markdown string per Entry ID without interpreting note content.
    - Reject an occupied key without overwriting it. Resolve a write only after the transaction completes and propagate read and write failures.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 3.1, 3.4_
  - [x] 2.2 Write adapter tests in `src/storage/markdownStore.test.ts`
    - Check the transaction boundary in `src/storage/markdownStore.ts`: a successful add request does not resolve the write before commit, and a rejected write or failed read surfaces as an error.
    - _Requirements: 2.2, 2.3, 2.4, 3.4_

- [x] 3. Deliver and verify the primary-page flow (commit: `thought-capture: task 3 - primary-page note flow`)
  - [x] 3.1 Build the capture form, note list, and reader in `src/ui/thoughtCapture.ts` and `src/ui/thoughtCapture.css`
    - Mount the note UI through `index.html` and `src/main.ts`. Wire `src/notes.ts` and `src/storage/markdownStore.ts` without waiting for graphics initialization or changing the gallery and benchmark routes.
    - Keep starters and title optional. Explain invalid input, prevent repeat submissions while pending, retain the draft on failure, and offer **Open thought** for the committed note after success.
    - Keep loading, empty, unreadable-record, and read-failure states distinct. Merge the initial read without dropping notes saved during loading.
    - Show each title and creation time in a selectable row. Constrain long titles in the list and show the full title and body as text in the reader, never as raw HTML.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [x] 3.2 Write the browser check in `scripts/verify-thought-capture.mjs`
    - With graphics unavailable and a fresh browser profile, save a body-only thought, open it from the success feedback, reload, and find and read it again on the primary page.
    - Check pending and failed saves, retry, and a save that completes during the initial read. Verify raw Markdown and preservation of prior records and occupied keys in real IndexedDB. Confirm that captures with matching titles remain separately selectable in chronological order.
    - Check the empty state and store-wide read failure separately. With an unreadable record alongside a valid note, verify that the warning is distinct, the valid note remains readable, and the unreadable record is unchanged.
    - Confirm that a long title fits the list at a narrow viewport and that HTML-like text in the title and body remains literal.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

## Notes

- Properties P1–P5 and the browser check are required.
- Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build` before batch verification.
