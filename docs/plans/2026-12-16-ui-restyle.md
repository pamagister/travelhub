# UI Restyle Plan — TravelHub

**Objective:** Cohesive visual refresh of all screens:
- New primary color `#2e4295` (deep blue) as the single brand palette; hover `#5b6db7`, active `#192773`.
- Mobile menu button shows only the active page title in white on deep blue (no "Menü", no gray second label); opened state lightens only to `#5b6db7`. Desktop sidebar loses its "MENÜ" label; active item is deep blue with white text/icon.
- All trash buttons: uniform red, square, 38×38 px, like "Wer bringt was?" (`.bring-item-delete`).
- Two disclosure patterns: **category headers** use a square button-like box with a subtle outline and plus/minus symbol (whole header row clickable); **individual items** (shopping lines, recipe titles) are clickable text like a link — black, discreet, with a triangle (▶/▼) in front. No separate toggle button on shopping lines.
- Shopping category sections (Getränke, Fleisch- und Wurstwaren, …) individually collapsible; every category defaults **expanded**, except statistics panels (default collapsed) and recipe details on the Recipe Instructions screen (and recipe rows in planning — both stay collapsed).
- Shopping lines become compact two-line items: line 1 = triangle trigger with name and pack info, line 2 = the concrete amount (or the stock calculation when Vorcrew stock exists). Vorcrew input, "Nicht kaufen" and sources only appear when expanded.
- Public app icons (`icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`): the "T" glyph is replaced by the white paper-plane outline from `HomeScreen.tsx` on `#2e4295`; filenames/sizes unchanged.
- The pre-existing uncommitted `src/index.css` token changes are adopted after a cleanup pass (undefined variables, invalid alpha values, desktop-visible mobile toggle, blanket muted headings, one duplicate active-nav rule).

**Scope & non-goals**
- In scope: `src/index.css`, `index.html` theme-color, `vite.config.ts` manifest theme_color, `public/icon.svg` + `scripts/generate-icons.py` + regenerated PNGs, `src/components/DisclosureToggle.tsx` and `TrashIcon` consumers, `GroupScreen.tsx` (sidebar/mobile menu, member trash), `ShoppingScreen.tsx` (categories, line layout, manual trash), `PlanningScreen.tsx` + sections (`BeveragesSection`, `NonFoodSection`, `RecipeRow`, `ChecksPanel`), `RecipeInstructionsScreen.tsx`, `BringListScreen.tsx`, `HandoverScreen.tsx`, `ExpensesScreen.tsx`, `StatsPanel.tsx`, `HomeScreen.tsx` utility cards, component test updates for changed labels/classes/text.
- Out of scope: logic changes, Firebase/repositories, calculation engine, routing, authentication, offline sync, seed data, CI pipeline. Manual shopping items keep their current layout except the trash icon (R2-Q4). Manifest `background_color` stays white (R2-Q2).

---

## Architecture & decisions

| Area | Decision |
|---|---|
| **Primary color** | `#2e4295` replaces `#2760b9`, `#2060e3`, `#214289`, `#4a78bc`, `#3670bb`, `#1c4b9a`. Tokens: `--color-primary: #2e4295`, `--color-primary-hover: #5b6db7`, `--color-primary-active: #192773`, `--color-focus: #abbfd8`. Legacy blues are swept from CSS, `index.html` theme-color and the PWA manifest. Chart segment colors in `StatsPanel` stay (data distinction, not brand). |
| **CSS variables** | Keep the WIP token block, fixed: define `--color-danger: #b91c1c` (existing `--color-error` is unused; either use it or drop it — prefer one name, `--color-danger`) and `--color-warning: #b45309`; replace `var(--color-primary)20` alpha suffixes with `color-mix(in srgb, var(--color-primary) 20%, transparent)`; restore base `.mobile-menu-toggle { display: none; }` (full styling only in the ≤760px media query); restore dark `--color-text` on headings (`.section-heading h2`, `.create-modal h2`, `.group-header h1`, `.utility-card summary strong`), muted only for secondary text; collapse the duplicate `.group-nav button[aria-current="page"]` rules into the P3 style. The second `:root` block stays (it overrides font/color/background defaults). |
| **Trash button** | One shared class `.trash-button` (38×38 px, square, `border-radius: 8px`, `border: 1px solid var(--color-danger)`, `background: var(--color-danger-bg)`, `color: var(--color-danger)`, `:hover` uses `--color-danger-bg-hover`, `:disabled` opacity). Applied to member delete, bring-list delete, handover reset-all, manual shopping-item delete, and the Expenses "Löschen" row buttons (icon-only, aria-label retained). Confirmation dialogs ("Ja, löschen", "Abbrechen", "Unwiderruflich löschen") stay text buttons. Existing `!important` rules on `.member-delete-button`/`.bring-item-delete` are removed. |
| **Category disclosure** | Native `<details open>` + `<summary>`; the whole header row is clickable. The summary contains a decorative square box (32×32, subtle border, `border-radius: 8px`) with plus/minus SVG — a visual span, not a nested button. `DisclosureToggle.tsx` becomes this purely visual square component (CSS class, no inline styles, plus/minus by `expanded` prop, `aria-hidden`). |
| **Item disclosure** | Shopping lines: a real `<button>` styled as black text (name · packs) with a ▶/▼ triangle span in front; `aria-expanded` + existing label pattern; drives the existing `expandedItemIds` state (no `<details>`, so the checkbox stays a sibling and never toggles expansion). Recipe titles keep native `<details>/<summary>` with the browser triangle marker; the stepper stays outside the summary. |
| **Category sections & defaults** | Collapsible with square pattern where group headings exist: shopping categories, handover categories, planning subgroups (breakfast Basic/Hauptfrühstücke/Extras, beverage kind groups), expenses evaluation groups (Nach Kategorie/Tag/Person) — all **default open**. Panel-level section cards (Frühstück, Snacks, Abendessen, Getränke, Non-Food, Drinks) stay always-visible; Non-Food has no subgroups and stays flat. Recipe Instructions kind groups stay plain always-visible headings; only recipes collapse (default **closed**, both screens). |
| **Statistics panels** | `ChecksPanel` (top of planning) and `StatsPanel` (bottom of planning) become square-pattern disclosures, **default closed**, positions unchanged. The shopping one-line summary (kJ/€/kg) stays always visible. |
| **Other disclosures** | Same square visual for: HomeScreen utility cards, BringList "Ausgeblendete Einträge", member details, Expenses "Ausgleich manuell verbuchen", shopping "Ausgeschlossen (n)" (converted from text toggle button to disclosure header, default closed). Defaults unchanged (closed). |
| **Shopping line layout** | Generated lines: line 1 `[checkbox] ▶ Name · 28× Flasche 1500ml` (packs only when `packs !== null`, including `0×`); line 2 always the concrete amount — without stock the display amount (`42,2 L`), with `vorcrewQty > 0` the calculation on `totalBasis` (`42,13 L − 1,5 L Bestand = 40,63 L`). `quantityUnknown` with `totalBasis = 0` shows no amount line. "Erledigt von …" stays a hint below. Expanded body: Vorcrew input, "Nicht kaufen", "Benötigt für:" sources — unchanged content. Manual lines keep their layout except the trash icon. |
| **Menu button (mobile)** | Deep-blue bar (`--color-primary`, white text/icon), only the active page label (no "Menü", no gray second label), hamburger/X icon retained; opened state `--color-primary-hover` (`#5b6db7`). |
| **Sidebar (desktop)** | No "MENÜ" label. Active item: background `--color-primary`, text/icon white. Hover: subtle light tint with primary text. |
| **Icons** | `icon.svg`: rounded rect `rx=96` fill `#2e4295`, plane path `m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13` stroked white, `stroke-width=1.7`, round caps/joins, scaled into the 0.14-inset box (mirrors the PNG geometry). `generate-icons.py`: stdlib distance-to-segment rendering of the same 5 segments (outline only, interior stays blue), stroke width scaled from 1.7/24 of the glyph box; `BLUE` → `(0x2A, 0x2A, 0x7A)`; maskable inset 0.30 kept; encoder/targets untouched. Single-sample first; escalate to deterministic 4×4 supersampling only if the 192px result looks unacceptable. Filenames, sizes, manifest entries (`index.html:5-6`, `vite.config.ts:42-66`) unchanged; `theme_color` → `#2e4295` in `index.html:8` and `vite.config.ts:38`; manifest `background_color` stays `#ffffff`. |
| **State persistence** | Disclosure states are per-mount only (defaults apply on every screen visit). No localStorage/server persistence. |
| **Tests** | Update assertions where labels/classes/text change (`▶` text, `.line-options-toggle`, `.utility-chevron`, "Menü" text, Löschen buttons). No logic test changes. |

---

## Phases & work packages

### Phase 1: Design tokens, CSS cleanup & trash buttons
- [x] **P1-W01** Define CSS custom properties in `src/index.css` (`:root` block at top) for the new palette.
- [x] **P1-W02** Fix the WIP token block: add `--color-danger`/`--color-warning`, replace invalid `var(--color-primary)NN` alpha suffixes with `color-mix`, restore base `.mobile-menu-toggle { display: none; }`, restore `--color-text` on the four headings, sweep remaining legacy blues (`#1c4b9a` hover, `#2760b9`/`#3670bb`/`#4a78bc` in nav rules).
- [x] **P1-W03** Add `.trash-button` (38×38, square, red). Migrate member-delete (GroupScreen), bring-item-delete, handover-trash; remove `!important`. Add `:disabled` styling.
- [x] **P1-W04** Shopping manual-item "Löschen" and Expenses "Löschen" row buttons become icon-only `.trash-button` + `TrashIcon` (aria-labels kept); confirmation dialog text buttons unchanged.
- [x] **P1-W05** Update affected tests; full suite + build green (pre-commit hook gates each commit).

**Acceptance criteria:** No undefined CSS variables, no invalid values, mobile toggle hidden on desktop, no legacy brand blues in CSS. All trash buttons visually identical. Tests green.

**Phase gate:** CI green on push before Phase 2.

### Phase 2: Disclosure pattern & category sections
- [x] **P2-W01** Rewrite `DisclosureToggle.tsx` as a purely visual square plus/minus component (CSS class `.disclosure-toggle`, no inline styles, `aria-hidden`).
- [x] **P2-W02** `ShoppingScreen.tsx`: each `.shopping-category` becomes `<details class="category-section" open>` with summary (emoji icon + title + square); "Ausgeschlossen" section becomes a closed-by-default disclosure header.
- [x] **P2-W03** `HandoverScreen.tsx`: each `.handover-category` becomes `<details open>` with square summary.
- [x] **P2-W04** `PlanningScreen.tsx` subgroups (Basic/Hauptfrühstücke/Extras) and `BeveragesSection.tsx` kind groups become `<details open>` with square summaries. Recipe rows keep native details (closed by default).
- [x] **P2-W05** `ChecksPanel.tsx` + `StatsPanel.tsx`: square-pattern disclosures, default closed, positions unchanged.
- [x] **P2-W06** `ExpensesScreen.tsx`: evaluation groups (Nach Kategorie/Tag/Person) become `<details open>` disclosures; "Ausgleich manuell verbuchen" gains the square visual.
- [x] **P2-W07** Square visual on remaining details: HomeScreen utility cards (replace `.utility-chevron` "+"), BringList inactive entries, GroupScreen member details.

**Acceptance criteria:** Every listed category/section has the square plus/minus affordance, whole header clickable, keyboard operable. Defaults: categories open; checks/stats panels, recipe details, utility/member/manual-settlement/inactive/Ausgeschlossen closed. Tests updated and green.

**Phase gate:** CI green on push before Phase 3.

### Phase 3: Navigation / menu restyle
- [x] **P3-W01** `GroupScreen.tsx` mobile toggle: remove "Menü" span and the gray current-page span; render only the active section label. Deep-blue bar, white text/icon; opened state `#5b6db7`.
- [x] **P3-W02** CSS: mobile toggle bar styling (base rule stays `display:none`, media query shows the bar); remove `.mobile-menu-current` styles.
- [x] **P3-W03** Desktop sidebar: remove "MENÜ" label; active item `--color-primary` background with white text/icon (single consolidated `[aria-current="page"]` rule); hover subtle light tint with primary text.

**Acceptance criteria:** Mobile button reads only e.g. "Einkaufsliste" in white on `#2e4295` (opened: `#5b6db7`); desktop active item deep blue/white; no visible "Menü"/"MENÜ" strings. Tests green.

**Phase gate:** CI green on push before Phase 4.

### Phase 4: Shopping list line redesign
- [x] **P4-W01** `renderGeneratedLine`: line 1 = checkbox + text-button trigger (triangle ▶/▼ + name + pack info); line 2 = display amount, or stock calculation (`totalBasis`-based) when `vorcrewQty > 0`; no amount line for `quantityUnknown` with `totalBasis = 0`. Remove the separate round toggle button and `.line-options-toggle` styles; add link-style trigger CSS.
- [x] **P4-W02** Manual lines: keep layout; "Löschen" already icon-only from P1-W04 — verify alignment only.

**Acceptance criteria:** Generated lines show at most two lines before expansion; Vorcrew/"Nicht kaufen"/sources only when expanded; checkbox interactions never toggle expansion; screen-reader labels preserved. Tests green.

**Phase gate:** CI green on push before Phase 5.

### Phase 5: Plane app icons & final polish
- [x] **P5-W01** Rewrite `public/icon.svg` (plane outline, `stroke-width=1.7`, `#2e4295`, `rx=96`).
- [x] **P5-W02** Extend `scripts/generate-icons.py` (distance-to-segment plane, `BLUE=(0x2A,0x2A,0x7A)`, stroke scaled from 1.7/24, pixel-center sampling); regenerate the three PNGs; verify byte-identical rerun (`sha256sum`); inspect 192px for stair-stepping and escalate to 4×4 supersampling only if needed.
- [x] **P5-W03** `theme_color` → `#2e4295` in `index.html` and `vite.config.ts` manifest (background stays white).
- [x] **P5-W04** Final sweep: no legacy blues left in CSS/HTML/config; full test suite + build; visual spot-check all screens (desktop + mobile widths).

**Acceptance criteria:** All four icon files show the plane glyph on deep blue; script reruns byte-identical; theme colors updated. Tests/build green; CI green.

---

## Dependencies, risks & open questions

- **CSS variable cascade**: two `:root` blocks (L2–29, L633–639); the second overrides font/color/background defaults. Keep both, audit every rule for hard-coded colors (P1-W02, P5-W04).
- **Duplicate active-nav rules**: early tokenized rule (L233–237) vs. late literal rule (L714) — consolidated in P3-W03.
- **Nested interactive content**: square in category summaries must be a decorative span, never a `<button>` inside `<summary>`; shopping-line trigger is a button *outside* any summary (checkbox sibling).
- **Test brittleness**: tests assert on `▶` text, `.line-options-toggle`, `.utility-chevron`, "Menü" text and "Löschen" button names — update in the owning work package.
- **Icon anti-aliasing**: binary sampling may stair-step the diagonal plane strokes at 192px; supersampling fallback is deterministic stdlib (P5-W02).
- **Pre-commit hook** runs the full suite per commit (`.githooks/pre-commit`, enabled per clone via `git config core.hooksPath .githooks`) — rely on it instead of a separate pre-commit test run; CI remains the server-side gate.

---

## Progress / Handoff

- **Mode:** autopilot
- **Plan:** `docs/plans/2026-12-16-ui-restyle.md`
- **Phase issues:** P1 #42, P2 #44, P3 #40, P4 #43, P5 #41 (all created 2026-12-16)
- **Completed:** P1 (6fe969b), P2 (c50880c), P3 (4ce872f), P4 (a5228ce), P5 (a4242f8) — all pushed, CI green per phase (runs 49872431056, 49873296699, 49874201428, 49875099871); issues #42/#44/#40/#43/#41 closed completed
- **Active:** none — plan complete
- **Next:** —
- **Relevant files:**
  - `src/index.css` (843 lines; token block L1–29, second `:root` L633–639, `.mobile-menu-toggle` L708, legacy blues L659/L714/L796)
  - `src/components/DisclosureToggle.tsx` (untracked WIP, to be rewritten in P2-W01)
  - `src/components/TrashIcon.tsx`
  - `src/features/group/GroupScreen.tsx` (mobile toggle L512–524, sidebar label L525, member trash L681)
  - `src/features/group/BringListScreen.tsx` (trash L99–105, inactive details L117)
  - `src/features/group/HomeScreen.tsx` (utility details L198–211, plane icon shapes)
  - `src/features/shopping/ShoppingScreen.tsx` (line render L553–647, categories L788–804, excluded L807–827)
  - `src/features/shopping/HandoverScreen.tsx` (trash L364–373, categories L384–409)
  - `src/features/shopping/StatsPanel.tsx`, `src/features/planning/ChecksPanel.tsx`
  - `src/features/planning/PlanningScreen.tsx` (subgroups L205–241), `BeveragesSection.tsx` (L132–156), `NonFoodSection.tsx`, `RecipeRow.tsx` (L84–121), `RecipeInstructionsScreen.tsx`
  - `src/features/expenses/ExpensesScreen.tsx` (settlement details L797–860, Löschen L896–906/L970–989, evaluation L1004–1037)
  - `public/icon.svg`, `public/icon-*.png`, `scripts/generate-icons.py`, `index.html`, `vite.config.ts`
- **Decisions:** Grilling rounds 1–2 (Q1–Q11, R2-Q1–Q9) all accepted as recommended, Q9 amended: amount always in line 2. See Architecture table.
- **Blockers:** None.
- **Last verified:** 2026-12-16, P5 commit a4242f8 pushed, CI run 49875099871 green (test+build+deploy); every commit gated by the pre-commit hook (303 tests); icons regenerated byte-identical (sha256 checked twice), 192px/maskable visually inspected, `npm run build` green
- **Context status:** clean (plan complete)
