# Requirements Document

## Introduction

Thought Capture lets a user save a thought from Nocity's primary page and find and read it after reloading. Local Markdown remains the source of truth, and the note flow does not depend on the 3D renderer.

Search and rediscovery remain important to Nocity. This feature supports rediscovery through a chronological list; full-text search and recommendations are outside its scope.

Also out of scope: editing or deleting saved notes, a rich Markdown editor, continuation, explanation, reopening, import/export, city placement, architectural growth, visual assets, and rendering changes.

## Glossary

- **Thought_Capture**: The capture, save, browse, and read capability on the primary app page.
- **Start_Entry**: A `city-model` Markdown note with YAML front matter, `event: start`, and a Markdown body.
- **Saved_Thought**: A Start_Entry whose local write has completed.
- **Local_Store**: Nocity's IndexedDB storage for the current browser profile and app origin.

## Requirements

### Requirement 1: Capture a thought from the primary page

**User Story:** As a user, I want help starting when I need it and a direct path to writing when I do not, so that I can capture a thought with minimal friction.

#### Acceptance Criteria

1. WHEN the user opens the primary app page, THE Thought_Capture SHALL expose capture and access to saved thoughts through normal page controls, even if 3D initialization is unavailable or fails.
2. WHEN the capture form opens, THE Thought_Capture SHALL offer sentence starters and let the user write and save without selecting, dismissing, or otherwise interacting with them.
3. IF the submitted body is empty, contains only whitespace, or contains only an unchanged starter inserted by the form, THEN THE Thought_Capture SHALL explain that the user needs to add a thought and SHALL save nothing.
4. WHEN the user supplies no non-blank title, THE Thought_Capture SHALL use the trimmed first non-blank line of the body as the title.
5. THE Thought_Capture SHALL allow the user to save a valid body without entering a title or supplying any other attribute, including category, district, kind, or lot.

### Requirement 2: Save a thought as local Markdown

**User Story:** As a user, I want my thought saved locally as Markdown and clear confirmation that it was saved, so that I can trust that it is available to read.

#### Acceptance Criteria

1. WHEN the user saves a valid thought, THE Thought_Capture SHALL persist exactly one Start_Entry as raw Markdown in the Local_Store, with a new entry identifier, a new thread identifier, a timezone-qualified creation timestamp, a title, and the district `Loose thoughts`, without requiring an account or backend.
2. WHEN a separate valid capture is saved, THE Thought_Capture SHALL preserve all prior Saved_Thoughts, even if the new title or body matches an existing thought.
3. WHILE a save is pending, THE Thought_Capture SHALL not start another write for repeated activation of that save and SHALL not report success before the local write completes.
4. IF the local write fails, THEN THE Thought_Capture SHALL report the failure, retain the user's input for retry, and SHALL not present the attempted write as a Saved_Thought.
5. WHEN the local write completes successfully, THE Thought_Capture SHALL confirm that the thought was saved and provide a control that opens that specific thought in one action without reloading the page.

### Requirement 3: Find and read saved thoughts after reload

**User Story:** As a returning user, I want to find and open a saved thought, so that I can read what I wrote.

#### Acceptance Criteria

1. WHEN the primary page reloads in the same browser profile and app origin with its local data intact, THE Thought_Capture SHALL list every Saved_Thought from the stored Markdown by title and creation time, newest first, with each entry separately selectable.
2. WHEN the user opens a Saved_Thought, THE Thought_Capture SHALL show its saved title and complete body as readable text, preserving content subject only to `city-model` body normalization.
3. WHEN the Local_Store loads successfully and contains no Saved_Thoughts, THE Thought_Capture SHALL show an empty state without creating sample notes.
4. IF the Local_Store cannot be read, THEN THE Thought_Capture SHALL report that saved thoughts could not be loaded rather than present an empty collection as a successful result.
5. WHEN a title is too long to fit in a list row, THE Thought_Capture SHALL keep the row within the available width and SHALL show the full title and body when that thought is opened.
6. IF a stored record cannot be read or parsed, or the parsed Entry ID does not match the storage key, THEN THE Thought_Capture SHALL leave that record untouched, report it separately from a store-wide failure, and still show every other readable Saved_Thought.
