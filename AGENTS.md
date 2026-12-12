# TravelHub — Agent Instructions

## Status: DRAFT / Work in Progress

**This project is a DRAFT and work in progress until further notice**
(explicitly stated by the maintainer on 2026-12-11).

- The database schema (RTDB tree under `groups/{groupId}/`, see
  `docs/foundation_plan.md` §8) may change at any time.
- Schema changes may be **breaking and without migration**. Existing
  groups/projects created with an older schema may simply be discarded;
  do not write migration code for old test data unless the maintainer
  explicitly asks for it.
- The same applies to seed/catalog shape changes and to stored selection
  semantics: prefer the clean design over backwards compatibility with
  throwaway groups.
- This DRAFT status stays in effect **until the maintainer explicitly
  revokes it** (in a later instruction / commit removing this banner).
  Only then do stability/migration guarantees apply.

## Durable instructions

- Plan, code identifiers, comments and documentation: English.
  UI text and user docs (README): German (decision D12 in
  `docs/foundation_plan.md`, which remains the authoritative plan).
- Keep changes surgical and minimal; talk to Firebase only through the
  repositories in `src/data/` (no `firebase/*` imports in UI components).
- Deleting something (group, manual item, local group entry) only after
  an explicit user confirmation in the UI.
- Verify with `npm test` and `npm run build` before committing/pushing.
  Local tests are mandatory: the pre-commit hook (`.githooks/pre-commit`)
  runs `npm test` and blocks the commit on failure. Enable it once per
  clone with `git config core.hooksPath .githooks` (hooks are per-clone;
  the CI workflow remains the server-side gate).
- CI is a single workflow (`.github/workflows/ci.yml`): the `test` job
  gates `build`, which gates the GitHub Pages `deploy` job (`needs`
  chain), and a per-ref `concurrency` group prevents parallel runs for
  the same ref. Do not split it back into parallel workflows; deploy
  stays limited to pushes to `main` via the job-level `if`.


## UI and icon conventions

- Keep the interface responsive, restrained and touch-friendly; use the shared design tokens and components in `src/index.css`.
- Navigation icons are lightweight inline SVG line icons (Lucide-inspired), authored in the UI components for TravelHub. They are free to use, require no external assets or runtime dependency, and should remain visually consistent (24×24 viewBox, rounded strokes, `currentColor`).
- When adding navigation items, use the same icon treatment and preserve accessible labels; icons are decorative and must not replace text labels.
- The home screen lists local groups as single, full-card buttons. Group removal belongs inside that group's settings and must retain explicit confirmation.
