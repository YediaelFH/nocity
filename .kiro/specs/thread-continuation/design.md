# Design Document: Thread Continuation

## Overview

Use the existing Entry schema, Markdown transaction, note controller, thread reducer and production form builders. Preview-only wiring passes an explicit enablement option to the existing reader. Continue adds history, not a new note building or a state-changing Reopen action. The known possibility of failure after the Markdown commit is surfaced independently of save success.

## Boundaries

- `src/notes.ts` owns an append-only `saveContinuation(body, identity, store)` operation using the existing `NoteIdentity` shape (`thread` is the existing thread), plus `listContinuations(threadId, store)` for valid continuation records sorted by creation time and entry ID. It validates a parent inside the same transaction that queues the insert; no lot planning or prior-record patches.
- `src/ui/thoughtCapture.ts` owns the scoped reader controls, history, pending state and user feedback. `src/main.ts` enables them only on `?city2&live`. Publish committed events through the existing subscription after storage commits. A read that resolves after a different thread is opened must not overwrite that thread's reader.
- The live renderer reduces the merged history, compares an existing binding and stage, and replaces only that thread's scene mesh if the stage changes. Build before swapping; retain the old geometry and its pick bounds on failure. Keep the same world entrance and site protection and avoid using architecture as a substitute for written history. Assign `scene.ts` and `live.ts` to one writer at a time. The continuation increment may use the free lane before the outer composition and neighborhood views are wired, then hands both files back at a stable checkpoint. Room and context authoring do not import its new update API.

## Correctness Properties

### Property 1: Continuation only appends to its existing thread

*For any* valid persisted start and valid nonblank continuation with an unused entry ID, a successful continuation transaction SHALL add exactly one parseable Entry with the given existing thread and `continue` event and SHALL leave every prior stored key and raw value unchanged.

**Validates: Requirements 1.2, 1.4**

## Testing strategy

Run focused storage and projection tests, including fast-check with at least 100 runs for Property 1. Verify target identity and no writes on invalid input, parent missing, duplicate ID or rejected transaction. In an isolated release-browser profile, create a note through the UI, select its real building by canvas click, continue from the reader, observe the changed actual building mesh with preserved entrance, dismiss and reselect, then reload and verify the same body, follow-up and placement. No seeded follow-ups in this proof. Report a capped/unchanged form separately. Check primary-route parity. A UI that only changes the scene would fail after reload; a storage-only UI would lose the city feedback. The increment requires both.
