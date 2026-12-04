# Implementation Plan

- [x] 1. Add append-only continuation storage
  - Implement `saveContinuation` and `listContinuations` in `src/notes.ts` with focused `src/notes.test.ts` coverage. Reuse the existing valid record read and transaction contract. Do not alter start Save or lot backfill.
  - **Property 1: Continuation only appends to its existing thread**
  - **Validates: Requirements 1.2, 1.4**
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
- [x] 2. Offer Continue in the existing preview reader
  - Use `src/ui/thoughtCapture.ts`, `src/ui/thoughtCapture.css` and `src/main.ts` to enable the control only on the live preview. Show chronological follow-ups, pending/error feedback, and retain a failed draft. Publish only committed entries. Keep default capture and reading unchanged.
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
- [x] 3. Apply committed growth to one production note building
  - Use `src/render/production/live.ts`, `src/render/production/scene.ts`, `src/render/production/live.test.ts` and `src/render/production/livePlacement.test.ts` while their shared write scope is free, then hand it to the visual integration. On a committed stage change, replace only the same bound note mesh using the existing assembler; preserve entrance, connectivity, picking and camera protection. Distinguish unchanged capped or unplaced history from a failed rebuild.
  - _Requirements: 2.1, 2.2, 2.3, 2.4_
- [-] 4. Capture the actual browser journey
  - Exercise real Save, canvas selection, Continue, changed building, dismiss and reselect, and reload without test-harness storage writes. Verify persisted original, persisted follow-up, unchanged building identity and a matched view of the increment. Keep raw evidence outside the repository.
  - _Requirements: 1.1, 1.2, 1.4, 2.1, 2.2_
