---
name: storyboard-code-style
description: Guide frontend maintainability reviews and behavior-preserving refactors in storyboard-system. Use for React component extraction, duplicated JSX cleanup, page decomposition, and polling or editing-state refactors in storyboard-app.
---

# Storyboard Frontend Maintainability

Apply to `storyboard-app/`. Follow `AGENTS.md` for architecture, OpenSpec requirements,
and verification. Formatting and lint rules remain in project tooling.

## Choose useful boundaries

- Split by responsibility, state ownership, and coherent UI regions. Line counts and
  repeated markup are investigation signals, not extraction quotas.
- Reuse UI when its business meaning and expected changes are shared. Similar markup
  with different workflows can stay separate.
- Prefer feature-local components, hooks, and typed configuration. Promote to shared
  modules when there is actual cross-feature reuse.
- Use configuration arrays for uniform options or rows; keep distinct interactions
  explicit rather than encoding them in a complex configuration language.
- Keep abstractions shallow. Avoid universal components with many flags or props
  coupling unrelated workflows.
- Keep page-level selection and workflow orchestration visible. Extract cohesive
  regions or lifecycle logic without merely moving an oversized file elsewhere.

## Preserve workflow behavior

Before extraction, identify affected API calls, state owners, and user actions.
Preserve request contracts, authentication, generation parameters, and retry behavior.
Retain loading, generation, success, failure, preview, and disabled states, as well as
unsaved drafts, dialog confirmations, selection, and navigation.

Pass explicit state and callbacks to presentation components. Keep server task state,
editing drafts, and transient UI state distinct. Avoid two independently writable
copies of the same state. Preserve thumbnail usage, lazy loading, stable media
dimensions, and local updates.

When extracting asynchronous logic:

- Stop polling on terminal status, unmount, or target change.
- Prevent stale responses from updating the newly selected project, scene, or shot.
- Avoid overlapping polls and duplicate generation submissions.
- Keep task errors visible where users can inspect and retry them.
- Preserve task persistence and recovery; component state must not become the sole
  record of a long-running task.

If fixing an existing behavior bug, identify that change explicitly and verify its
observable result separately from the structural refactor.

## Apply and verify

1. Read the affected feature and current capability specification. For substantial
   cleanup, consult `docs/development/codebase-maintainability-refactor.md` and follow
   the repository OpenSpec workflow as applicable.
2. Identify the smallest useful boundary and preserve existing local changes.
3. Extract incrementally with explicit types and component contracts.
4. Run `npm run typecheck`, `npm run lint`, and `npm run build` in `storyboard-app/`.
   For state or lifecycle changes, run relevant tests or add a focused regression test
   for observable behavior such as target changes, draft preservation, or poll cleanup.
5. Report the boundary improved, intentional behavior changes, and actual validation
   results or limitations.
