# Survey Tool Plan — TravelHub

**Objective:** Add a separate survey page ("Umfrage") directly below
"Wer bringt was?" in the group navigation where every member records
their **personal** preferences and votes:

- **Diet:** vegetarian / vegan (opt-in toggles).
- **Beverage preferences** per item — `nichts` / `mittel` / `viel`:
  beer variants from the shopping planning (Bier, Bier Alkoholfrei,
  Radler), wine as three survey options **Rotwein / Weißwein /
  Prosecco**, and the drinks from
  the meal planning (the `drink` recipes: Gin Tonic, Cuba Libre,
  Aperol Spritz, Moscow Mule, Screwdriver, Bloody Mary …).
- **Dish votes** for the dishes of **Zwischenmahlzeit** (`snack`
  recipes) and **Abendessen** (`dinner` recipes) only — three states:
  veto (red ✗), neutral (gray, the default), favourite (green ✓).
- At the very top a **compact statistics panel, collapsed by default**,
  showing **anonymous aggregates only** (counts, no names).

**Status:** implemented; local suite/build/typecheck green; CI green for `dd28302` (run 50151266630, incl. deploy); manual Phase 4 pass remaining.

**Scope & non-goals**

- In scope: new `survey` namespace in RTDB + rules, a
  `SurveyRepository` (the only Firebase access path, per AGENTS.md),
  a new `SurveyScreen` under `src/features/survey/`, one new group
  section in `GroupScreen.tsx`, pure option-derivation and statistics
  helpers with tests, CSS in `src/index.css`, local-first delayable
  writes, export/import round-trip, member-deletion cleanup.
- Out of scope: feeding survey results back into the calculation or
  the shopping planning (no auto-adjustment of beverage litres, no
  extra `ChecksPanel` warnings for vetoed planned dishes — decided
  2026-12-17: postponed as a follow-up, see Decisions below); splitting
  the shopping item `wein`
  into rot/weiß in the catalog; seed data changes; new dependencies.
- Personal data only: a member can **edit only their own** entry.
  Other members' raw entries are never rendered as a per-person list —
  the statistics panel aggregates anonymously (see the honesty note
  under Architecture).

---

## Architecture & decisions

| Area | Decision |
|---|---|
| **Navigation** | New `GroupSection` id `'umfrage'` in `GroupScreen.tsx` (section type + `GROUP_SECTIONS` array), inserted **directly after `mitbringen`** ("Wer bringt was?"): `{ id: 'umfrage', label: 'Umfrage', icon: 'poll' }`. One new `poll` case in the existing `NavIcon` path map (24×24 inline SVG line icon, `strokeWidth 1.7`, `currentColor`, matching the other nav icons; decorative, text label retained). Rendered gated on `identityReady` like every other section, passing `repositories`, `catalog`, `memberId`, member count and `onWriteError` — same prop shape as `BringListScreen`. |
| **Type model** (`src/data/models.ts`) | `SurveyDiet = 'vegetarian' \| 'vegan'` (missing = unanswered), `DrinkPreference = 'none' \| 'medium' \| 'much'`, `DishVote = 'prefer' \| 'veto'` (missing = neutral), and `SurveyResponse { diet?: SurveyDiet; beverages?: Record<string, DrinkPreference>; dishVotes?: Record<string, DishVote> }`; `SurveyResponses = Record<string, SurveyResponse>` keyed by memberId. No timestamps are displayed anywhere (a per-member `updatedAt` must not leak into the anonymous panel). |
| **RTDB shape** (`src/data/paths.ts`) | One new per-member namespace following the `bringItems` pattern: `groups/{groupId}/survey/{memberId}` with sparse sub-maps — `…/diet` (string), `…/beverages/{key}` (string), `…/dishVotes/{recipeId}` (string). Neutral dish vote and cleared diet/preference are stored as **missing leaves** (sparse maps, like `selections/`), never as placeholder values. New builders: `surveyPath`, `surveyMemberPath` (via the existing `assertPathSegment`). |
| **Write rules** (`database.rules.json`) | New `survey` node next to `bringItems` (after the group-level `$other`, same placement as `bringItems`/`expenses`): `$memberId` writable only by that member themselves (self-write via `uidMembers` lookup, mirroring the `members/$memberId` rule) — stricter than the broad member-write of `selections/` because this is personal data. `.validate` pins the three enums (`diet`, preference and vote values), `$other: false` on every level. Group-level member-only `.read` already covers reads. |
| **Repository** (`src/data/repositories.ts` + `rtdb.ts`) | New `SurveyRepository` added to `GroupRepositories` and built in `repositoriesForGroup`: `subscribeSurvey(callback)`, `setDiet(memberId, diet \| null)`, `setBeveragePreference(memberId, key, preference \| null)`, `setDishVote(memberId, recipeId, vote \| null)`. **Per-leaf writes only** (single `set`/`remove` at the leaf path; `null` removes the leaf → neutral/unanswered again), enums sanitized write-side (invalid → `RangeError`, like the other adapters). Raw values go through new pure parsers (`parseSurvey` / `parseSurveyResponse` in `parsers.ts`) that drop unknown enum values and unsafe keys instead of throwing. |
| **Offline / local-first** (`src/data/localFirst.ts`) | Add `'survey'` to `DELAYABLE_ROOTS` (next to `selections`/`shoppingState`/`shoppingOverrides`): rapid button taps coalesce per path in the fixed 10 s window and replay idempotently; the UI resolves locally immediately. All survey writes are leaf `set`/`remove`, so they qualify (no `update()` ops — those are always immediate). |
| **Export/import** (`src/data/exportImport.ts`) | Add `survey` to the `sanitizeGroupSubtree` allow-list of namespaces (round-trip through `parseSurvey`, `filterSafeKeys`). Note: `bringItems` is currently **missing** there — survey must not repeat that gap. |
| **Member deletion** (`rtdb.ts` `deleteMember`) | Extend the existing single atomic multi-location update with `survey/{memberId}: null` (same pattern as the bring-list assignment cleanup) and update the interface comment plus the confirmation copy in `GroupScreen.tsx` ("… und Umfrageantworten … werden gelöscht"). |
| **Survey options** (`src/features/survey/surveyOptions.ts`, pure) | Derived from the bundled catalog at runtime — **no seed changes**: **Beer** = explicit `SURVEY_BEER_IDS = ['bier', 'bier-alkoholfrei', 'radler']` resolved against `catalog.shoppingItems` (the beer lines of the Einkaufsplanung beverage section); a catalog test asserts all three ids exist so a seed rename fails loudly instead of silently dropping a row. **Wine** = three survey options: survey-only keys `wein-rot` / `wein-weiss` (labels "Rotwein"/"Weißwein" — deliberately **not** a catalog split of the single `wein` shopping item) plus `prosecco` (label "Prosecco"; the key matches the existing shopping item id) (maintainer decisions 2026-12-17). **Drinks** = `catalog.recipes.filter(kind === 'drink')` (currently 6). **Dishes** = `kind === 'snack'` (16, group label "Zwischenmahlzeit") and `kind === 'dinner'` (23 **including** the count-only `restaurantbesuch` pseudo-item, "Abendessen"; current catalog after the #52 seed import — tests derive counts dynamically) — maintainer decision 2026-12-17: `restaurantbesuch` is votable like every other dinner row, so **no** `countOnly` filter is applied anywhere. Every id passes `assertPathSegment` before use as a key. |
| **Statistics** (`src/features/survey/surveyStats.ts`, pure + `SurveyStatsPanel.tsx`) | Client-side aggregation over all responses: respondent count (members with any entry), diet counts (vegan/vegetarisch), per-beverage-option counts (nichts/mittel/viel + answered), per-dish prefer/veto counts with top-favourite and most-vetoed lists (ties keep catalog order). Unknown/stale keys (removed catalog entries) are ignored. **Anonymous means:** counts only — no names, no per-person rows, no "who has not answered" list, counts only without a percentage breakdown (small groups can still be deduced; accepted for this friends-group DRAFT, see risks). |
| **Honesty note on anonymity** | Aggregation happens in the browser: every group member's client receives all raw `survey/` entries (RTDB has no server-side aggregation). "Anonym" is therefore a **UI guarantee** (the panel never shows who voted what), not a cryptographic one. The panel hint copy must not overclaim: "Anonym zusammengefasst – ohne Namen." |
| **Statistics panel UI** | `<details className="panel survey-stats-panel">` **without `open`** (default collapsed/compact, like `StatsPanel`/`ChecksPanel`), `DisclosureToggle` square affordance in the summary, heading "📊 Statistik". Summary line stays one short row ("Statistik · 7 Antworten" once loaded). Not `global-disclosure-exempt` — the global "Alles auf- / zuklappen" toggle in `GroupScreen` keeps working over it. Expanded: diet counts, one compact row per beverage/drink option with a mini stacked bar (none/medium/much segment colors) + counts, and two short dish lists (top favourited, most vetoed; entries with 0 are hidden). Empty state: "Noch keine Antworten." |
| **Preference control (drinks)** | One shared segmented control per row: three equal-width buttons `Nichts` / `Mittel` / `Viel` with unambiguous colors — `Nichts` slate-gray outline, `Mittel` amber (warning token), `Viel` green (success token). Selected = filled tint + strong border + bold label; unselected = white, thin gray outline, muted text. **Color is never the only signal:** the selected button also gets bold text and the group is a real set of toggle buttons (`aria-pressed`), each labelled e.g. "Bier: viel". Re-tapping the active option clears the answer back to *unanswered* (all three unselected) — unanswered is deliberately distinct from an explicit `nichts`. |
| **Dish vote control** | Three slim outline buttons per dish, fixed order **✗ (veto, red) · – (neutral, gray) · ✓ (favourite, green)**, each ≥44×44 px touch target with an inline SVG icon (24×24 viewBox, `stroke="currentColor"`, round caps — same treatment as `TrashIcon`/`NavIcon`), `aria-hidden` icon plus German `aria-label`s ("<Gericht>: Veto", "<Gericht>: neutral", "<Gericht>: Favorit"). **Default = neutral middle selected** (gray filled tint); ✓/✗ are white with a thin colored outline, and become filled tint + strong border when active. Re-tapping the active ✓/✗ (or tapping neutral) writes `null` → back to neutral. No confirmation dialog: the state is trivially reversible. |
| **Diet control** | Two large toggle buttons `Vegetarisch` and `Vegan` (green outline treatment, mutually exclusive via the single `diet` enum; re-tap clears). Neither selected = no answer. Not a three-way segmented control — "keine Angabe" is the absence of both. |
| **Layout** | Same panel rhythm as the rest of the app (`width: min(100%, 28rem)`, tokens from `src/index.css`): stats panel first (top), then "Deine Angaben" intro/progress, "Ernährung", "Getränke" (subsections Bier / Wein / Drinks), "Gerichte" (subsections Zwischenmahlzeit / Abendessen). Section panels use the `DisclosureToggle` category pattern: Ernährung + Getränke default open (the short main task), dish groups default **closed** (AGENTS.md convention) with a count hint in the summary ("16 Gerichte · 2 Favoriten, 1 Veto") fed by the member's own votes. |
| **Tests** | Pure tests for `surveyOptions` (against the bundled catalog: beer ids present, wine keys path-safe, drink/snack/dinner derivation, `restaurantbesuch` included as a votable dinner) and `surveyStats` (counts, stale keys ignored, top lists, unanswered ≠ `nichts`); parser tests (invalid enum/unsafe key dropped); repository tests in the `repositories.test.ts` style (per-leaf writes only, `null` removes, member-delete cleanup, export/import round-trip); screen tests like `BringListScreen`'s neighbours (toggle semantics, re-tap clears, neutral default, write errors surface via `onWriteError`); `GroupScreen.test.tsx` fake repository gains a `survey` noop stub and a nav test clicking "Umfrage". |

---

## Usability improvements (built into the plan, not add-ons)

1. **Autosave on tap, no save button** — every tap writes its single
   leaf immediately (planning-screen pattern); the subscription is the
   single source of truth and the local-first layer coalesces bursts.
   A failed write surfaces through the existing `onWriteError` banner
   in `GroupScreen`, and the button state reverts from the snapshot.
2. **No wrong-default flicker** — all controls stay disabled until the
   first survey snapshot has landed (`loaded` flag, like
   `BringListScreen`), so an early tap can never overwrite a stored
   answer with a stale default.
3. **Own-progress indicator** — under the "Deine Angaben" heading a
   thin bar + text: "Ernährung & Getränke: 9 von 13 Angaben"
   (1 diet + 12 beverage/drink options: 3 beer + 3 wine incl. Prosecco
   + 6 drinks). Dish votes are explicitly
   optional ("Gerichte sind optional — ohne Wertung zählen sie als
   neutral") and shown as their own mini-count.
4. **Search + filter for the long dish lists** (39 dishes) — a search
   field in the "Gerichte" panel filters titles case-insensitively
   (`toLocaleLowerCase('de-DE')`); while filtering, results render as
   one flat list instead of the collapsed groups. Filter chips
   `Alle` / `Nur Favoriten` / `Nur Vetos` (own votes only) sit next to
   it. Empty-filter state: "Keine Gerichte gefunden."
5. **Toggle-off everywhere** — re-tapping the active diet, beverage
   level or dish ✓/✗ clears it (hint text under the controls:
   "Erneut tippen setzt die Auswahl zurück"). No dead-end states.
6. **Accessibility** — real `<button type="button">` elements with
   `aria-pressed`, item-specific German labels, visible focus ring
   (`var(--color-focus)`), ≥44 px targets on touch, the selected state
   always triple-coded (fill + bold/icon + border weight), and icons
   `aria-hidden` so screen readers hear the label, not the glyph.
7. **Reset own votes** — a small "Eigene Abstimmung zurücksetzen"
   action in the Gerichte panel with an inline two-step confirmation
   (AGENTS.md: deletions only after explicit confirmation), clearing
   only the member's own `dishVotes` leaf-by-leaf.
8. **Orientation aids** — the stats summary shows the respondent count
   even while collapsed; dish group summaries show own-vote counts;
   a one-line hint clarifies "Du bearbeitest nur deine eigenen
   Angaben. Oben zählt die Statistik anonym alle zusammen."
9. **Mobile-first rows** — segmented beverage controls stretch to the
   full row width in equal thirds; dish vote buttons keep a fixed
   right-aligned cluster and wrap below the title on narrow screens
   (`.panel` width is capped at 28 rem anyway).

---

## Phases & work packages

### Phase 1: Data layer (models, paths, parsers, repository, rules)
- [x] **P1-W01** `models.ts`: `SurveyDiet` / `DrinkPreference` / `DishVote` / `SurveyResponse` / `SurveyResponses`.
- [x] **P1-W02** `paths.ts`: `surveyPath` + `surveyMemberPath` builders.
- [x] **P1-W03** `parsers.ts`: `parseSurveyResponse` / `parseSurveyResponses` (drop invalid enum values and unsafe keys; missing node → `{}`), + `parsers.test.ts` cases.
- [x] **P1-W04** `repositories.ts`: `SurveyRepository` interface (`subscribeSurvey`, `setDiet`, `setBeveragePreference`, `setDishVote`); add `survey` to `GroupRepositories`.
- [x] **P1-W05** `rtdb.ts`: `RtdbSurveyRepository` (per-leaf `set`/`remove`, enum sanitizers), wire into `repositoriesForGroup`; extend `deleteMember`'s atomic update with `survey/{memberId}: null`.
- [x] **P1-W06** `database.rules.json`: `survey` node with self-write restriction and enum validation (before/with `bringItems`), `$other: false` per level.
- [x] **P1-W07** `localFirst.ts`: add `'survey'` to `DELAYABLE_ROOTS`; `exportImport.ts`: add `survey` to the sanitized namespaces (+ round-trip test in `exportImport.test.ts`).
- [x] **P1-W08** `repositories.test.ts`: per-leaf write shape, `null` removes leaf, invalid enum rejects, member-delete removes the survey entry; add `survey` stub to the `GroupScreen.test.tsx` fake repositories.

**Acceptance criteria:** survey data round-trips through the fake DB, the rules file validates (JSON parse + existing rule tests green), export/import preserves answers, a deleted member leaves no survey entry. Full suite green.

**Phase gate:** CI green on push before Phase 2.

### Phase 2: Pure option derivation & statistics
- [x] **P2-W01** `src/features/survey/surveyOptions.ts`: `SURVEY_BEER_IDS`, `SURVEY_WINE_OPTIONS` (`wein-rot`/`wein-weiss` survey-only + `prosecco`), `getSurveyBeverageOptions(catalog)` grouped beer/wine/drink, `getSurveyDishOptions(catalog)` grouped snack/dinner **including** `restaurantbesuch` as a regular votable row (no `countOnly` filter).
- [x] **P2-W02** `surveyOptions.test.ts`: against the bundled catalog — beer ids resolve, wine keys are path-safe, 6 drinks, 16 snacks, 23 dinners including `restaurantbesuch`.
- [x] **P2-W03** `src/features/survey/surveyStats.ts`: `computeSurveyStats(responses, beverageOptions, dishOptions, memberCount)` → respondent count, diet counts, per-option counts (answered = explicit value only), per-dish prefer/veto counts + top lists.
- [x] **P2-W04** `surveyStats.test.ts`: unanswered ≠ `nichts`, stale/unknown keys ignored, empty input → all-zero stats, tie order = catalog order.

**Acceptance criteria:** both helpers are pure and fully unit-tested; no UI yet, no catalog/seed changes.

**Phase gate:** CI green on push before Phase 3.

### Phase 3: Survey screen, statistics panel & navigation
- [x] **P3-W01** `src/features/survey/SurveyScreen.tsx`: subscribes via `repositories.survey`, `loaded` gate, own-progress header, sections Ernährung (diet toggles), Getränke (Bier/Wein/Drinks segmented `Nichts/Mittel/Viel`), Gerichte (search + chips + Zwischenmahlzeit/Abendessen rows with ✗/–/✓ controls, groups default closed with own-vote count hints), reset-own-votes with inline confirmation. Writes go through the repository with `onWriteError` passthrough; re-tap clears (`null`).
- [x] **P3-W02** `src/features/survey/SurveyStatsPanel.tsx`: compact `<details>` panel (no `open`) at the top — anonymous diet/beverage/dish aggregates only; "Noch keine Antworten." empty state.
- [x] **P3-W03** `GroupScreen.tsx`: `'umfrage'` section type + nav entry after `mitbringen`, `poll` `NavIcon` paths, gated render of `SurveyScreen` (pass `members` count for the stats denominator, `memberId`, `catalog`); update member-delete confirmation copy.
- [x] **P3-W04** `src/index.css`: survey tokens/classes (segmented control states, vote buttons, stats mini-bars, focus-visible rings) reusing existing tokens (`--color-success`, `--color-warning`, `--color-danger`, `--color-focus`); no new palette.
- [x] **P3-W05** `SurveyScreen.test.tsx`: neutral default per dish, tap ✓/✗ → repository call, re-tap → `null` (neutral/unanswered), diet mutual exclusivity, beverage `nichts` is stored explicitly, controls disabled before first snapshot, error path calls `onWriteError`; stats panel shows aggregates and no member names/ids.
- [x] **P3-W06** `README.md`: feature bullet for the survey page (next to the bring-list bullet).

**Acceptance criteria:** a member can answer everything with taps only, reloads keep the state, the page is reachable as "Umfrage" below "Wer bringt was?", the stats panel is collapsed on open and reveals no per-person data. Tests + build green.

**Phase gate:** CI green on push before Phase 4.

### Phase 4: Verification & polish
- [ ] **P4-W01** Manual pass (desktop + mobile widths): long dish list scrolling with search/filter, 44 px targets, focus visibility, global disclosure toggle interplay with the closed stats/dish panels.
- [ ] **P4-W02** Offline sanity: answer while offline → local-first coalescing replays on reconnect without duplicating or losing taps (covered by `localFirst` tests + one manual check).
- [x] **P4-W03** Full suite + build (pre-commit hook gates each commit; CI remains the server gate), visual spot-check of colors/labels against the tokens.

**Acceptance criteria:** all acceptance criteria above hold end-to-end; no console errors; CI green.

---

## Dependencies, risks & decisions

- **Anonymity is UI-level only** (see honesty note): the client-side
  aggregate cannot hide raw answers from other group members'
  devices, and in very small groups even counts can be deduced
  ("only one vegan among us"). Accepted for a friends-group DRAFT;
  if that is unacceptable, server-side aggregation (Cloud Functions)
  would be a separate project.
- **Explicit beer ids are brittle**: `SURVEY_BEER_IDS` hard-codes seed
  ids on purpose (deterministic, test-guarded) — a seed rename breaks
  the catalog test, which is the desired loud failure.
- **Wine rot/weiß is survey-only**: the shopping catalog keeps the
  single `wein` item (bottle-based input in `BeveragesSection` via
  `BOTTLE_ITEM_IDS`, price/pack/energy in calc). Aligning the survey
  with a future catalog split would be its own change. `prosecco`
  reuses the existing shopping item id as its survey key, so a future
  catalog alignment for Prosecco is free; Rotwein/Weißwein intentionally
  have no catalog counterpart.
- **Rules placement**: the `survey` node must sit correctly beside the
  group-level `$other` wildcard (follow the `bringItems` placement
  exactly) and the self-write rule must use the `uidMembers` lookup
  idiom — a too-broad `.write` would let members edit each other's
  answers, a too-strict one would block the local-first replay.
- **`GroupRepositories` is a required field**: every test fake that
  casts a partial object (`as unknown as GroupRepositories`, e.g.
  `GroupScreen.test.tsx` `stubRepos`) needs the `survey` stub in the
  same commit, or TypeScript/tests break in unrelated files.
- **Stats denominator**: member count passed from `GroupScreen`
  includes alias members (guests without a device), who cannot answer
  for themselves — "x von y" may therefore never reach 100 %. Alias
  self-service (admin sets an alias's preferences) is out of scope.

**Decisions (maintainer, 2026-12-17 — all blocking questions settled,
the plan can run as written)**

1. **Wine rot/weiß: survey-only keys** `wein-rot` / `wein-weiss`.
   The `wein` shopping item and the calc stay untouched.
2. **Prosecco: included as the third wine option** (key `prosecco`,
   label "Prosecco", same nichts/mittel/viel scale). The wine group
   therefore has 3 rows; beverage options total 12 (3 beer + 3 wine
   + 6 drinks), own-progress denominator 13 incl. diet.
3. **Nav label: "Umfrage"** (section id `umfrage`, icon `poll`).
4. **`restaurantbesuch`: included in dish voting** like every other
   dinner — no `countOnly` exclusion in `getSurveyDishOptions` or
   anywhere else. (Deviates from the original recommendation.)
5. **Diet: two opt-in toggles** (Vegetarisch/Vegan, mutually
   exclusive, re-tap clears); missing = unanswered, no stored `none`.
6. **Feedback into the Einkaufsplanung: postponed.** No `ChecksPanel`
   veto warnings and no beverage hints in this plan; revisit as a
   follow-up once the survey itself has proven useful.

---

## Progress / Handoff

- **Mode:** feature implementation (Phases 1–3 complete; CI green; Phase 4 manual verification remaining)
- **Plan:** `docs/plans/plan-survey.md`
- **Completed:** all six maintainer decisions incorporated; Phases 1–3 implemented (data layer, pure helpers/stats, screen/stats panel/nav/CSS/tests/README); full local suite 371 tests + build + typecheck green; CI run 50151266630 green (test/build/deploy)
- **Active:** Phase 4 manual pass (desktop/mobile, offline check, visual spot-check)
- **Next:** manual Phase 4 pass
- **Relevant files:**
  - `src/features/group/GroupScreen.tsx` (`GroupSection` L99, `GROUP_SECTIONS` L101–109, `NavIcon` L111–121, gated renders L655–701, member-delete copy L829)
  - `src/features/group/BringListScreen.tsx` (screen/prop pattern to mirror)
  - `src/data/models.ts` (`BringItem` L143–147 pattern), `src/data/paths.ts` (`bringItemsPath` L103–108), `src/data/parsers.ts`, `src/data/repositories.ts` (`BringItemsRepository` L174–181, `GroupRepositories` L273–282), `src/data/rtdb.ts` (`RtdbBringItemsRepository` L985–1032, `deleteMember` L883–938, `repositoriesForGroup` L1338–1352)
  - `src/data/catalog.ts` (`RecipeKind` L50–56, `RESTAURANT_VISIT_ID` L90, beverage definitions L128–164); seed facts: beer lines `bier`/`bier-alkoholfrei`/`radler` (`basicPerDrinkerDay`), single `wein` item, 6 `drink` recipes, 16 `snack`, 23 `dinner` incl. `restaurantbesuch`
  - `src/data/localFirst.ts` (`DELAYABLE_ROOTS` L116–120), `src/data/exportImport.ts` (`sanitizeGroupSubtree` L267–398; `bringItems` currently missing from the allow-list)
  - `database.rules.json` (`bringItems` L207–248 model, group `$other` L185)
  - `src/features/shopping/StatsPanel.tsx` / `src/features/planning/ChecksPanel.tsx` (default-closed details pattern), `src/components/DisclosureToggle.tsx`, `src/index.css` (tokens L2–30, `.trash-button` L191–219 style reference)
  - `src/features/planning/PlanningScreen.tsx` (grouping/labels: Zwischenmahlzeit L229–243, Abendessen L245–259, Drinks L279–294)
- **Decisions:** all six recorded under "Decisions" above (survey-only wine keys; Prosecco as third wine option; label "Umfrage"; `restaurantbesuch` votable; diet as two opt-in toggles; planning feedback postponed)
- **Blockers:** none
- **Last verified:** 2026-12-17 — `npm run typecheck`, `npm run build`, pre-commit full suite (371 tests) green; seed counts checked against current catalog (16 snacks / 23 dinners incl. `restaurantbesuch`, 6 drinks)
- **Context status:** clean (plan only, no implementation)
