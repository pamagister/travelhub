# TravelHub — Agent Instructions

## Status: DRAFT / Work in Progress

**This project is a DRAFT and work in progress until further notice**
(explicitly stated by the maintainer on 2026-12-11).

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

- Keep changes surgical and minimal; talk to Firebase only through the
  repositories in `src/data/` (no `firebase/*` imports in UI components).
- Deleting something (group, manual item, local group entry) only after
  an explicit user confirmation in the UI.
- A pre-commit hook already exists (`.githooks/pre-commit`) and runs
  the full test suite before every commit, blocking the commit on
  failure. Do **not** run the tests separately before committing —
  relying on the pre-commit hook is sufficient. Enable it once per
  clone with `git config core.hooksPath .githooks` (hooks are per-clone;
  the CI workflow remains the server-side gate).
- CI is a single workflow (`.github/workflows/ci.yml`): the `test` job
  gates `build`, which gates the GitHub Pages `deploy` job (`needs`
  chain), and a per-ref `concurrency` group prevents parallel runs for
  the same ref. Do not split it back into parallel workflows; deploy
  stays limited to pushes to `main` via the job-level `if`.


## Recipe ingredient quantities

- An ingredient amount is either a budgeted estimate (`> 0`) or
  `null` = quantity unknown/unquantified (e.g. seasoning to taste).
  `0` is forbidden in the seed; the catalog validator rejects it.
- Unknown-quantity ingredients are shown in recipe views with their
  name only — no amount, no unit and no explanatory suffix text.
- On the shopping list, an unknown quantity adds nothing to the gram
  total, kJ, weight or price amount, but the item still appears
  (`quantityUnknown`): packed items guarantee at least one pack
  (unless covered by a Vorcrew quantity), and `totalBasis` then
  covers only the quantified contributions (a lower bound).
- Maintainer decision: Currypulver stays budgeted at 3 g per person
  instead of unknown-quantity.
- Recipe imports: "to taste / a pinch / etwas" without a quantity map
  to `null` for spices/herbs; fresh ingredients, vegetables and
  liquids without a quantity get a realistic per-person estimate by
  hand — never `0` and never a blanket flat amount.

## UI and icon conventions

- Keep the interface responsive, restrained and touch-friendly; use the shared design tokens and components in `src/index.css`.
- Treat the `:root` palette in `src/index.css` as the single source of truth: reuse semantic color tokens, and add a token there rather than repeating a color literal for an existing role.
- Navigation icons are lightweight inline SVG line icons (Lucide-inspired), authored in the UI components for TravelHub. They are free to use, require no external assets or runtime dependency, and should remain visually consistent (24×24 viewBox, rounded strokes, `currentColor`).
- When adding navigation items, use the same icon treatment and preserve accessible labels; icons are decorative and must not replace text labels.
- The home screen lists local groups as single, full-card buttons. Group removal belongs inside that group's settings and must retain explicit confirmation.

- Disclosure cards use the shared `DisclosureToggle` affordance. Main overview cards may be explicitly excluded from the global disclosure toggle with `global-disclosure-exempt`; the global action collapses first whenever any included disclosure is open. On Rezepte, the nested recipe details are likewise exempt, so the global action expands/collapses only the main category tiles, never the individual recipes.
- Default category cards are collapsed. Keep nested recipe details collapsed as well, and use concise category labels such as “Zwischenmahlzeit” for planned snack meals (the shopping category “Snacks und Fingerfood” remains distinct).

- The group menu is a continuous full-width toolbar; the global expand/collapse control is icon-only at the right edge and shares the mobile menu row on small screens. It is the shared `GlobalDisclosureToggle` from `src/components/DisclosureToggle.tsx` — never hand-build it in a screen. Its stroke icon matches `HelpIcon` (24×24 viewBox, `strokeWidth` 1.8, 26px in the toolbar); keep the two visually in sync when touching either.
- Shopping and handover category panels use the same German alphabetical ordering for categories and item names. Keep catalog and manual items interleaved by name within each category.
- Settings cards start collapsed. Use the square plus/minus disclosure for cards and the round chevron affordance for nested disclosures such as member details and manual settlement.
- By default, content tiles/cards stay compact: show only a concise title row (with a fitting emoji where that is the established pattern) while collapsed; put explanatory text and actions inside the expanded content. Use the shared `DisclosureToggle` for expandable cards. Deviations must be intentional and limited to established exceptions such as Start's always-clickable navigation tiles and the flat, two-line workflow `Übersicht` cards.
- Sub-expand areas always use the round `ChevronDisclosureToggle` (`src/components/DisclosureToggle.tsx`) — never the square plus/minus, which is reserved for top-level cards. This applies to every nested disclosure inside a card (e.g. member details, manual settlement, the Gruppenkasse evaluation sub-sections “Nach Kategorie/Tag/Person”, planning statistics).

- Shared buttons live flat in `src/components/`: `Button` (variants `primary` — including the large `hero` size — `secondary` and `danger`), `IconButton` (square/ghost icon-only, accessible name via its `label` prop) and `TrashButton` (delete preset with `TrashIcon`), with shared glyphs such as `ShareIcon` alongside. Reuse them instead of hand-building `<button>`s or copying feature-local button classes/CSS; a new button look needs a new variant there, not a screen-local copy. Prefer the explicit variant at the call site over relying on ancestor styles (`.panel button`); every button `className` must resolve to a CSS rule or a central component. Feature-specific one-off buttons (group nav, group card, connection pill, mobile menu, shopping-line expand) and the phase-3 toggle/stepper controls may stay local until they are consolidated.

- Group menu order: Start (default landing page), Abstimmung, Menüplanung,
  Einkaufsliste, Übergabe, Gruppenkasse, Rezepte, Einstellungen. The start page
  shows only link tiles (section name + one small status line, fixed order,
  never reordered, always clickable). The first incomplete step of the chain
  Abstimmung (incl. Mitbringen) → Menüplanung → Einkaufsliste → Übergabe →
  Gruppenkasse is highlighted as “Als Nächstes” (personal remainder where an
  action is personal, e.g. own survey answers or open Mitbringen entries;
  vacuous states — 0 warnings without trip params, empty list, no bookings —
  are never “done”). Rezepte and Einstellungen stay outside the chain.
- Workflow sections (Abstimmung, Menüplanung, Einkaufsliste, Übergabe,
  Gruppenkasse) start with a flat “Übersicht” card: no emoji in the title,
  always collapsed, exempt from the global expand/collapse
  (`global-disclosure-exempt`), compact status in a small second line with the
  toggle on the heading row (never pushed onto its own line). Statistics live
  inside it as a nested round-chevron sub-expand (also exempt). Use the shared
  `OverviewPanel` from `src/components/OverviewPanel.tsx` to keep these cards
  structurally consistent. Start, Rezepte and Einstellungen have no overview
  card. Planning status uses ✓/⚠️.
- The lightbulb help button in the menu toolbar (left of the global
  expand/collapse control) toggles a full-width, in-flow help panel below the
  toolbar with per-section help; it closes on section change. Area-level
  explanations belong in the help texts (`src/features/group/sectionHelp.tsx`);
  field-level hints stay next to their control. The global expand/collapse
  button is hidden on Start (no disclosures there).
- A second slim button tile exists only where global list actions belong:
  Einkaufsliste (filters left, share far right) and Übergabe (short
  Export/Import left, share + trash equal-sized right). Forms are not button
  tiles — e.g. the Gruppenkasse booking form stays its own always-visible tile.
- Mitbringen is the first, expandable (default collapsed) panel inside
  Abstimmung; its items are always flat rows (own-quantity stepper left,
  trash right, one line) and never expandable. The former “Deine Angaben”
  card and progress bar are gone — own completeness shows as a fraction in
  the Übersicht summary line.
