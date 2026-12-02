---
inclusion: always
---

# Product: Nocity

## Current direction

The [reassessment decisions](../../docs/decisions.md#playable-city-reassessment) take precedence over the legacy scaffold, one-entry/one-floor and marked-floor rules below. Those rules describe the spike; they are not active product requirements.

- Nocity is a personal thinking place that feels complete and comfortable at zero notes. Ambient space and note buildings share one world, and comfort never depends on writing.
- A selectable note building still means one thread. Café and apartment are the initial families. They start as recognizable, complete places and have different ways to grow. Growth can show that a thought has developed; size and decoration do not rank ideas or count entries exactly.
- History, reopen events, and current understanding remain readable independently of architecture. Any explained marker means only an explicit understanding action; a title sign never exposes the body of a note.
- Preserve location, facing, identity, and landmarks during ordinary growth. The known conflicting historical import case is a boundary of the legacy implementation, not permission to silently move the user's city.

## One-liner

**Notes that build a city.** Each thought becomes a building in a cozy neon city that moves through morning, midday, dusk, and night. Returning to it adds floors. Explaining it lights a rooftop beacon. Notes are plain Markdown files, and the game engine rebuilds the city from them.

## Problem

People get thoughts worth keeping: a question at work, a disagreement with an article, a half-formed idea. They lose them, or they write them into notes they never reopen. A blank page makes them freeze, and nothing invites them back to continue a thought.

## Target user

People who think a lot but freeze when asked to write freely: students, working professionals, and curious generalists. Reference persona (fictional): Raka, 23, a student with a part-time job who procrastinates, saves content he never revisits, and loses good questions from work within hours.

## Core loop

1. **Capture (under 30 seconds).** Tap a sentence starter ("I don't get why…", "I disagree with…", "What if…", "I noticed…"), write one sentence, save. A scaffold building appears.
2. **Deepen (optional).** "Is this a question, an opinion, or an idea?" leads to one prompt:
   - Question: "What's your best guess right now?"
   - Opinion: "What would change your mind?"
   - Idea: "What's the smallest way to test it?"
3. **Return.** The home screen shows one "Pick up where you left off" card with a "Why this?" line and two alternatives. Tapping any building also offers its actions.
4. **Act on a building.**
   - **Continue this question** adds a floor.
   - **I can explain this now** requires a short written explanation and lights the beacon.
   - **Reopen** asks "What made you doubt it?", adds a visibly marked floor, and turns the beacon off.

## Visual grammar (one element, one meaning)

| Element | Meaning |
| --- | --- |
| Building | One thread (a question, opinion, or idea) |
| Floor | One entry written for that thread |
| Marked floor | A reopen entry (doubt is growth, never a loss) |
| Rooftop beacon | The user explicitly marked the thread as explained |
| District | A user-chosen topic area |
| Neon sign | The thread's short title only, never the private body text |
| Window lights | Ambient decoration only; they carry no information |
| Archetype and decorations | Ambient variety only; they carry no information |
| Time of day and weather | Ambient only; they never reflect the user's activity or progress |

Buildings never shrink. Shape, archetype, and decorations are seeded from the thread `id`, not the text, so editing text never changes appearance. Adding a floor never changes the decorations of the floors below it.

The rooftop beacon is drawn as a lantern with a vertical beam of light so that it stays readable in a warm palette and in daylight. This shape is provisional; the owner decides after the visual spike.

## Core promise

**"Your city never moves."** Importing the same files in any order, any number of times, produces the same city. Adding or importing a note never moves an existing building. A follow-up that arrives before its parent waits and attaches when the parent arrives.

## Frankenstein stitch

Markdown, a static plain-text writing format, is used as the level format of a real-time game engine. The city has no save file of its own; it is a deterministic view over plain files the user owns.

## Out of scope for the hackathon

Accounts and sync, AI-generated questions or answers, a free-form editor, task management, spaced repetition, decay into ruins, and an onboarding questionnaire.

Stretch only: a "Work on this" focus screen with the thread question pinned and an optional 25-minute timer.
