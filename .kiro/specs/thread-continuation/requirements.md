# Requirements Document

## Introduction

Thread Continuation lets a user return to a saved thought and add a follow-up in the live production preview. The follow-up is local Markdown on the existing thread and can advance its existing architectural form. The primary page, editing or deleting saved text, explanation, state-changing Reopen, and new growth models are not part of this increment.

## Glossary

- **Continuation**: A `city-model` Entry with `event: continue` and its own ID, attached to the same thread as a stored Start_Entry.
- **Live_Preview**: The opt-in `?city2&live` route with normal note controls.
- **Growth_Cap**: The existing family-specific limit on architectural change, independent of how much history can be written.

## Requirements

### Requirement 1: Add and read a follow-up

**User Story:** As a returning writer, I want to continue a saved thought, so that I can see what changed without rewriting what I previously wrote.

#### Acceptance Criteria

1. WHEN a user opens a saved thought on the Live_Preview, THE reader SHALL offer a Continue action and SHALL preserve the original title and body while showing that thread's saved continuations in chronological order.
2. WHEN a nonblank continuation is submitted for a thread with a valid stored Start_Entry, THE Live_Preview SHALL commit exactly one new valid Continuation as local Markdown, keep all previous raw records unchanged, then show the saved body under the same thread.
3. IF the body is blank, the parent is missing, or the store rejects the save, THEN THE Live_Preview SHALL report the failure and preserve the draft for retry without showing an uncommitted continuation as saved. WHILE a submit is pending, THE form SHALL prevent duplicate submissions.
4. WHEN the Live_Preview reloads with local data intact, THE reader SHALL show the same saved history for the same thread. THE primary page and comparison routes SHALL retain their existing controls and behavior.

### Requirement 2: Show the same building developing

**User Story:** As a writer, I want my building to develop when I continue the thought, so that the relationship between the notebook and the city is tangible.

#### Acceptance Criteria

1. WHEN a Continuation commits for a placed café or apartment below its Growth_Cap, THE Live_Preview SHALL update only that building through the existing assembly without a reload, changing neither thread/site identity nor facing, entrance, neighbors or functional route connectivity.
2. WHEN the user reloads after that commit, THE Live_Preview SHALL reconstruct the same form and selection SHALL still open the same thread.
3. WHEN a thread is unplaced or its form cannot develop further, THE Live_Preview SHALL still save and show its continuation without fabricating a building, another growth stage or a knowledge-state marker.
4. IF a committed continuation's geometry cannot be rebuilt, THEN THE Live_Preview SHALL keep the previous usable building and saved history, and SHALL NOT report that the new form rendered successfully.
