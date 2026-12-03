---
inclusion: always
---

# Workspace workflow

## Chat and repository language

- Speak to the user in plain, concise Indonesian unless they request another language for the conversation. Give the answer or recommendation first, explain only what affects the decision, and define unfamiliar technical terms briefly when they matter.
- Write all repository artifacts in English, including steering, specs, plans, documentation, filenames, code identifiers, comments, tests, configuration descriptions, project UI copy, and text embedded in assets. This requirement applies to new and updated artifacts even when the conversation is in Indonesian. Explain any English artifact in Indonesian in chat when helpful.

## Working with Kiro

- Treat the repository's Kiro artifacts as the source of truth. Start from the context in steering, specs, indexed files, and any attached references. Use Plan mode for open-ended exploration or decisions with several trade-offs.
- Proactively use the full range of relevant Kiro capabilities wherever they improve the decision. Verify assumptions with repository search, official documentation, and configured MCP tools. Apply relevant project skills for domain guidance. Use the terminal, preview, or debugger for a small feasibility check when it would resolve uncertainty.
- Use independent research and repeatable checks when available and useful. Use Kiro CLI, Web, or Crew when they add a capability the current session needs.
- Compare a few viable options when there is a real choice. For Kiroween, weigh category fit, value to a specific audience, feasibility before the deadline, and how clearly the core flow can be demonstrated. Name the main trade-off and recommend a next step.
- Turn the chosen direction into a Quick Spec or Feature Spec once it is ready to plan. Capture requirements, acceptance criteria, and implementation tasks in English. In chat, summarize the decision and the next action in Indonesian.

## Current execution

- Work one approved spec and one batch at a time. Requirements come first, then design and tasks; implementation follows the spec's task order and dependencies.
- Prove each batch with typecheck, the full test suite, the build, and the spec's visual or performance evidence. Run one Kiro CLI verification for the batch, then create one delivery commit containing code, tests, `tasks.md`, and `tasks.meta.json`.
- Hooks under `.kiro/hooks/` are IDE conveniences. A hook run is useful feedback but is not batch evidence, and a hook that edits specs must not run unattended during a batch.

[Kiro IDE](https://kiro.dev/docs/ide/) · [Kiro capabilities](https://kiro.dev/docs/how-kiro-works/) · [Kiro Specs](https://kiro.dev/docs/specs/)
