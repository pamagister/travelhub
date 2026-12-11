# TravelHub – Project Foundation & Implementation Plan

Status: v1 implementation complete and released 2026-12-11 via
workflow-autopilot (GitHub issues #1–#6, one per phase; plan is the
handoff record). Live PWA: https://pamagister.github.io/travelhub
Decisions D1–D12 (§3) are settled; no work
package is currently blocked by an open decision. Live Firebase rules are
versioned, schema-validated, deployed and probe-verified (§6, P3-W03 done
2026-12-11). Handoff state: §13.

## 1. Objective and Desired Outcome

TravelHub is an open-source, cross-platform Progressive Web App (PWA) for
organizing groups, trips and shared activities.

The application helps groups collaboratively manage:

- Meal-based provisioning: choose recipes and basic supplies for a trip and
  generate the resulting shopping list automatically.
- Shopping lists (generated from the plan, plus manual additions), checkable
  in real time while shopping.
- Food and beverage preferences.
- Shared and personal packing lists.
- Shared expenses and settlements.

The initial focus is the meal-plan → shopping-list flow of the proven Excel
tool `temp/Einkaufsliste Essenplanung.xlsx` (9 worksheets), used for travel
groups and sailing crews: trip parameters (persons, days, non-drinkers) plus
selections across breakfast, snacks, dinners, drinks and basic beverage
supply produce one aggregated, pack-rounded shopping list.

**Desired v1 outcome:** a crew member creates a trip, enters persons/days/
non-drinkers, selects how often each breakfast/snack/dinner is served, how
many drink rounds are planned and the basic beverage supply — and the app
derives the same pack-rounded shopping list the Excel file produces today,
shareable by link, checkable while shopping, and shareable as plain text.

## 2. Core Principles

- Open source (MIT license).
- Mobile-first, responsive design.
- Platform-independent PWA.
- No mandatory registration or login.
- Groups are created and accessed through invitation links.
- Real-time synchronization between group members.
- Minimal external dependencies.
- No self-hosted infrastructure.
- No mandatory subscription or paid services.
- User data belongs to the respective group.
- Data export and import must always be possible.
- Architecture must allow replacing the synchronization backend.
- The bundled food/recipe catalog is versioned data in the repository,
  imported from the Excel tool (see §7) — not user data in Firebase.

## 3. Decision Record (Grilling Rounds 1–2 — Settled)

| # | Decision | Consequence |
|---|----------|-------------|
| D1 | **Staged Excel core for v1**: foundation (group, sync, PWA) plus imported Excel catalog; recipes/drinks selectable; shopping list generated. Recipe/food editor comes later. | V1 is not the generic-only list of the old foundation (§7/§10 there), and not full Excel parity. |
| D2 | **Excel count model, no calendar in v1**: selections are counts per recipe (e.g. 4× breakfast 1 + 3× breakfast 2 over 7 days); plausibility checks compare sums against `tage`. | No day×meal calendar in v1 (explicit non-goal, §9). |
| D3 | **Planning parameters separate from app members**: `personen`, `tage`, `antialkoholiker` are scalar trip parameters. App members are per-device identities (optional display name) used for "who checked this off". | Planned crew ≠ people using the app. Appetite factor per person is not in v1. |
| D4 | **Catalog is a fixed seed in v1**: users only choose counts/values. Editing recipes or foods, and adjusting recipe quantities per trip, are deferred. | Seed ships with the app; no editable global catalog in Firebase. |
| D5 | **Primary outputs**: the generated list is worked through in the app (check off while shopping) and can be shared as plain text. PDF/print and Excel/CSV export are deferred. | No print stylesheet / export generator in v1. |
| D6 | **Security: bearer-link only (Q1=A)**. Root denied; access only under `groups/{groupId}` for well-formed 256-bit IDs in the URL fragment; structural validation in `database.rules.json`. Anonymous Auth rejected for v1. | Leaked link = full group control (documented limitation, §6). No read-only share link in v1. Interim rules already live since 2026-12-11 (verified, §6); P3-W03 versions + validates them. |
| D7 | **Drinks in v1 (Q2=A); Expedition discarded completely**. The `Expedition` sheet, its 3 preset recipes and `ex_*` ranges are not imported, not seeded, no UI, no data-model fields. | Catalog v1: 34 recipe cards (6 breakfast + 10 snacks + 12 dinners + 6 drinks) + Restaurantbesuch pseudo-item. |
| D8 | **Statistics included in v1 (Q3=A)**: total price, weight estimate, kJ/person/day (total and ex-drinks vs. 8,400 target), plus the §9 day/water/drinks checks. | `calc/` computes them; P2 golden tests pin them; stats panel is P5-W05 unblocked. |
| D9 | **Generated-item overrides (Q4=A)**: per-group per-item Vorcrew quantity (subtracted before pack rounding) and exclude flag, on top of manual extra items. | New synced namespace `shoppingOverrides/{itemKey}` (§8); P2-W02/P5-W03 unblocked. |
| D10 | **Offline & lifecycle (Q5=A)**: online-first sync with SDK caching of last state (checkoff works offline, queues on reconnect); local group registry/switcher per device; delete-group with confirmation. | No full offline plan editing in v1; P3-W04/P6-W01 unblocked. |
| D11 | **Full food seed (Q6=A)**: all 984 `Lebensmittel` foods ship in the bundled seed. | `foods.json` complete; referenced-only subset (152 names) is a derived view, not the seed. |
| D12 | **Languages & platform (Q7=A, refined)**: UI German; user documentation (README) German; plan, code identifiers, comments and docstrings English. GitHub Pages hosting; no analytics; share text without prices/energy by default. | `README.md` rewritten in German (§9/P6-W05); future code follows the language split. |

## 4. Technology Stack

### Frontend

- React + TypeScript + Vite.
- Modern CSS. Tailwind only if it stays a thin utility layer; not a
  prerequisite — decide at scaffolding and keep consistent.
- Language split (D12): UI texts German; code identifiers, comments and
  docstrings English. This plan is English; the README/user docs are German.

### Data Layer

- Firebase Realtime Database (existing project `travelhub-webapp`,
  `europe-west1`) via the Firebase JS SDK — accessed only through the
  repository layer (§5), never directly from UI components.
- Local caching of the app shell and last synced group state per D10
  (online-first; checkoff queues offline — see §9/P6-W01).
- No Firebase Analytics: the config snippet in `temp/firebase-config.md`
  contains a `measurementId`; do not enable `getAnalytics()`. It is not
  needed and conflicts with the data-minimization principle.
- Firebase MCP server is available and authenticated on the maintainer
  machine (verified 2026-12-11); active project `travelhub-webapp` is set
  in the MCP environment. The agent can therefore inspect project/apps
  and deploy (MCP `firebase_deploy`) once `firebase.json` exists (P3-W01).
  Known limitation: `firebase_get_security_rules` returned `Invalid URL`
  while the repo has no `firebase.json` yet — live rules were verified by
  REST probes instead (§6). No Firebase CLI is installed locally; MCP is
  the deployment path for the maintainer instance. Self-hosters follow
  the README (own login/CLI or console, P6-W05).

### Catalog Seed (build-time data)

- One-time import from `temp/Einkaufsliste Essenplanung.xlsx` by a Python
  script (`scripts/import_excel.py`, stdlib `zipfile`/`xml` only — no
  `openpyxl` required) writing versioned JSON under `src/data/seed/`
  plus an import report (unmatched names, per-item totals) for review.
- Name corrections for known mismatches are an explicit mapping file
  (§7), never silent fuzzy matching.

### Deployment

- GitHub Pages via GitHub Actions (repository `pamagister/travelhub`).
- Firebase web config is not a secret, but ship `.env.example` and
  document that self-hosters create their own Firebase project and
  deploy `database.rules.json` from this repo. The maintainer's own
  project config may be committed as the default for the public instance.

### Testing

- Vitest + React Testing Library for unit/component tests.
- Golden tests for the calculation engine against the Excel fixture
  (P2-W04, §11).
- Playwright only if it earns its keep after the MVP works.

## 5. Architecture

Keep the layering of the previous foundation:

- `components/`: reusable UI components.
- `features/`: independent modules (`group`, `planning`, `beverages`,
  `shopping`, `sharing`).
- `services/`: external integrations (Firebase app init).
- `data/`: models, repositories, seed loading.
- `sync/`: Firebase listeners, connection status.
- `storage/`: local persistence (member identity, group registry, caches).
- `calc/` (new): pure functions — plan + seed → aggregated shopping list,
  pack rounding, totals, checks. No Firebase, no React. Fully unit-tested.
- `hooks/`, `utils/`: shared helpers.
- `scripts/`: one-time Excel→JSON import (Python stdlib only).

Repository abstraction: UI talks to repositories (`GroupRepository`,
`PlanRepository`, `ShoppingStateRepository`); the Firebase implementation
is one adapter. The catalog seed is read from bundled JSON through a
`CatalogRepository` (in-memory after load).

## 6. Security (Revised — Read First)

**Live state (verified 2026-12-11):** the maintainer replaced the former
open rules `".read": true, ".write": true` in the Firebase console
(rules tab: https://console.firebase.google.com/project/travelhub-webapp/database/travelhub-webapp-default-rtdb/rules)
with interim bearer-link rules (root denied, access only under
`groups/$groupId`). Verified by unauthenticated REST probes against
`travelhub-webapp-default-rtdb.europe-west1.firebasedatabase.app`:
`GET /` → 401, `GET /groups` → 401 (no listing/enumeration),
`GET /groups/<nonexistent-id>` → 200 `null` (per-group read allowed).
Note: `temp/firebase-config.md` still shows the old open rules — it is
stale; this section is authoritative.

**P3-W03 completed 2026-12-11:** `database.rules.json` (repo) adds the
schema `.validate` rules below on top of the interim bearer access,
was syntax-validated and deployed via MCP `firebase_deploy` (database
only, job 1796987700883 success). Live verification: 19/19 unauthenticated
REST probes passed (root/listing 401; valid atomic group create, leaf
writes for members/selections/manualItems/shoppingState/shoppingOverrides
200; rejects for out-of-range personen, schemaVersion≠1, unknown fields,
primitive containers, negative counts, short group IDs 401; delete →
`null`). Two-client SDK test passed (client A observed client B's leaf
write in real time; concurrent different-leaf writes did not clobber).
MCP `firebase_get_security_rules` still returns `Invalid URL` even with
`firebase.json` present — REST probes remain the live==repo check until
that tool works. Real trip data is now permitted (still: treat links as
credentials, §6 limitation below).

Settled frame (link model): no accounts; a group is addressed by a
cryptographically random ID (≥128 bits, target 256 bits, base64url) carried
in the URL fragment (`/#/g/<groupId>`), so it is not sent to servers or
logs by the router. Anyone holding the link can read and edit the group.

Settled (D6): bearer-link rules only for v1; Firebase Anonymous Auth with
per-member records is rejected for v1 (revisit only if revocation becomes a
requirement). The replacement rules must:

- Deny everything at the root; no group listing or enumeration.
- Allow access only under `groups/$groupId` for well-formed group IDs.
- Validate structure: schema version present, numeric trip parameters in
  sane ranges, selection counts ≥ 0, member display names length-capped,
  shopping state limited to known fields/types. Reject writes outside the
  schema instead of storing arbitrary JSON.
- Be committed as `database.rules.json`, deployable via Firebase CLI or
  the Firebase MCP deploy tool (§4), and tested (emulator, throwaway test
  group, or REST probes as on 2026-12-11) before production use.
  (2026-12-11: deployed + probe-verified; MCP rules-read tool still
  returns `Invalid URL`, REST probes are the live==repo evidence.)

Known limitation to document in the README: with bearer links, a leaked
link equals full control of that group (including deletion). There is no
read-only share link under pure bearer-link rules; that needs auth.

## 7. Excel Catalog — Facts and Import Contract

Factual inventory of `temp/Einkaufsliste Essenplanung.xlsx` (cached values
and defined names inspected 2026-12-11):

- Worksheets (9): `Willkommen`, `Einkaufsliste`, `Getränke`, `Drinks`,
  `Frühstück`, `Snacks`, `Abendessen`, `Expedition`, `Lebensmittel`.
  (`Expedition` exists in the file but is discarded completely per D7.)
- `Lebensmittel`: 984 named foods. Fields: name, `Basis`
  (g 929 rows / ml 35 / Stück 13 / Dosen 8, the rest header/empty),
  grams-per-basis, kcal/100, fat, carbs, protein, fibre, and derived
  per-basis values (kJ/basis, fat/basis, carbs/basis, protein/basis).
- Recipe cards with named ingredient ranges (`*_zutaten`, F:G):
  Frühstück 6 (Basic Kaffee, Frühstück 1–2, Add-ons Ei/Bacon, Obstsalat,
  Pfannkuchen-Spezial), Snacks 10, Abendessen 12 — 28 ranges,
  271 ingredient rows, 99 distinct ingredient names.
  (The 3 Expedition ranges are not imported, D7.)
  Canonical stored amount is **per person**, taken from the sheet's
  per-person column (column C of the ingredient block): some cards store
  batch totals for 9 or 4 people in column B, so per-person must be
  derived, never read from B blindly.
- `Abendessen` row 14 "Restaurantbesuch" is a count-only pseudo-recipe
  (no ingredients) that counts toward the dinner-days check.
- `Drinks`: 6 recipes (Gin Tonic, Cuba Libre, Aperol Spritz, Moscow Mule,
  Screwdriver, Bloody Mary), 25 ingredient rows, amounts **per drinker**
  (column B), selection = complete crew rounds. The sheet's aggregation
  matrix (rows 125+) is derived data — import from the recipe cards, do
  not port the matrix.
- `Getränke`: 24 beverage/snack lines in four input kinds:
  1. Basic supply, non-alcoholic: litres per person per day × `personen` × `tage`.
  2. Basic supply, alcoholic: litres per *drinking* person per day × (`personen` − `antialkoholiker`) × `tage`.
  3. General beverages: absolute litres for the whole trip.
  4. Small snacks/fruit staples: absolute units (bags/packs/bars) with a
     grams-per-unit conversion per item (e.g. chips 4 bags → 800 g).
- `Einkaufsliste`: 150 master items in 11 categories (Getränke,
  Grundnahrungsmittel, Snacks, Konserven, Molkereiprodukte,
  Fleisch- und Wurstwaren, Gemüse, Obst, Öl und Saucen, Gewürze,
  Non-Food). Each item has: basis (from `Lebensmittel`), pack size
  ("kaufen als": kg/L for g/ml items, piece count otherwise),
  price per purchasable pack, and a "Vorcrew" quantity already brought
  by the crew, subtracted before pack rounding.
- Referenced names overall without Expedition (recipes + drinks +
  shopping master + beverages): 152 distinct.
- **Known mismatches the import must handle explicitly:**
  - Recipe ingredients missing in `Lebensmittel`: `Muskat`
    (Abendessen 11, no unit), `Kreuzkümmel` (Abendessen 4, no unit).
    These are exactly the "empty unit" warnings the Excel workflow
    describes. (A third case, `CousCous`, existed only on the discarded
    Expedition sheet and is out of scope per D7.)
  - Shopping-master items missing in `Lebensmittel` (17): `Bier Alkoholfrei`
    plus 16 Non-Food items (`Kaffeefilter`, `Küchenpapier`,
    `Toilettenpapier`, `Alufolie`, `Frischhaltefolie`, `Backpapier`,
    `Müllsäcke klein/groß`, `Flüssigseife`, `Spülmittel`,
    `Geschirrschwamm`, `Topfschrubber`, `Geschirrtücker` [sic],
    `Tupperdosen`, `Feuerzeug, lang`, `Streichhölzer`).
    → Shopping items carry basis/pack/price in the seed themselves;
    nutrition lookup is optional for them (energy 0 where unknown).
- Nutrition math convention (preserve, do not redesign): per-basis kJ as
  stored in `Lebensmittel` column I; line energy = kJ-per-basis × amount
  / 100 as in the sheet. The golden test (P2-W04) pins this down.
- Stats quirks to recompute cleanly rather than port bug-for-bug: the
  fruit/veg cost cell wraps a text concatenation in `ROUNDUP`, and the
  weight formulas use overlapping ranges with factors 1.05/1.1. Golden
  totals (fixture): ≈741 € total, ≈295 kg total weight,
  10,862 kJ/person/day, 8,159 kJ ex-drinks vs. 8,400 kJ target.

**Import outcome (P1, 2026-12-11; seed frozen, details in
`src/data/seed/import-report.json` and `scripts/corrections.json`):**
984 distinct foods from 985 sheet rows (duplicate `Pflaumenmus` rows
619/620 identical, first kept); `Bier Alkoholfrei` is *not* missing — it
exists as `Bier alkoholfrei` (Excel VLOOKUP is case-insensitive), handled
via explicit alias so its energy is preserved; exactly 18 referenced
names nutrition-less (2 recipes + 16 Non-Food), 0 unmapped. 24 shopping
items have no pack size in Excel (loose goods → `packSize: null`) and 6
have no price (`pricePerPack: null`) — P2 must handle both. Two drink
`Eis` rows without amount are skipped (reported).

Fixture for validation (the saved Excel state): personen 9, tage 7,
antialkoholiker 2; Frühstück counts 12/4/3 + add-ons 3/3/1; Snacks
0,1,1,1,1,0,0,1,1,0; Abendessen 1,0,1,1,0,0,1,0,0,0,0,0 + Restaurantbesuch 1;
Drinks rounds 4/4/4/0/0/0; beverage inputs as saved in `Getränke`.

## 8. Data Model

### Synced group (`groups/{groupId}/` in RTDB)

Written per-record (never whole-document overwrites), last-write-wins per
field in v1:

- `info/`: `name`, `schemaVersion`, `createdAt`, `updatedAt`.
- `params/`: `personen`, `tage`, `antialkoholiker` (D3 sliders/inputs).
- `members/{memberId}`: `displayName` (optional), `joinedAt`.
- `selections/`:
  - `breakfast/{recipeId}`: count (main breakfasts and add-ons share the
    catalog list; the UI groups them, the checks distinguish them).
  - `snacks/{recipeId}`: count (0/1 per recipe in Excel; allow ≥0).
  - `dinners/{recipeId}`: count, including `restaurantbesuch`.
  - `drinkRounds/{recipeId}`: rounds (1 = one complete round for all drinkers).
  - `beverages/{itemId}`: per-person-per-day litres (basic supply),
    absolute litres, or absolute units — kind is defined by the seed item.
  (No expedition namespace — discarded per D7.)
- `manualItems/{itemId}`: `name`, `amount`, `unit`, `category`,
  `packSize?`, `note?`, `createdBy`, `createdAt` (special wishes beyond
  the generated list; see D9 (§3) for generated-item overrides).
- `shoppingState/{itemKey}`: `completed`, `completedBy` (memberId),
  `completedByName`, `completedAt`. `itemKey` = catalog item ID for
  generated items, manual item ID for manual items.
- `shoppingOverrides/{itemKey}` (D9, generated items only):
  `vorcrewQty` (already brought, subtracted before pack rounding),
  `excluded` (boolean — item intentionally not bought for this trip).
- Reserved, unused in v1: `preferences/`, `packing/`, `expenses/`.

### Bundled catalog seed (static JSON, versioned with the app)

- `foods.json`: all 984 foods (D11) with basis, grams-per-basis,
  kcal/100, macros, kJ-per-basis.
- `recipes.json`: 34 recipe cards (D7: no Expedition) + `restaurantbesuch`
  (id, category/kind, title, description, instructions, basePersons of the
  original card, ingredients[] with food name/id, amountPerPerson in food
  basis units, unit as written in Excel). Drinks carry amountPerDrinker
  instead and kind `drink`.
- `shopping.json`: the 150 master items (id, name, category, basis,
  packSize, packLabel pattern e.g. "Flasche 1500ml"/"Pack 200g",
  pricePerPack) plus the 24 beverage-definition lines merged into the
  same item space so generation is one aggregation.
- `meta.json`: seed source file, import date, Excel fixture checksum,
  mapping/corrections applied.

### Derived shopping list (client-side, `calc/`)

For each catalog item: total amount in basis units =
Σ recipe contributions (amountPerPerson × `personen` × count;
drinks: amountPerDrinker × drinkers × rounds) + beverage contributions
(by kind, §7) → display amount (kg/L rounded up to 0.1 above 999 g/ml,
otherwise raw Stück/Dosen) → packs to buy =
`ceil(total / packSize)` − Vorcrew (D9) → line price =
packs × pricePerPack; totals for price/weight/energy per D8.
Items with total 0 or `excluded` overrides are hidden. Manual items are
appended in their category. Checkboxes come from `shoppingState`.

## 9. Scope (v1)

### Group & members

- Create group (name + trip params), get shareable link; join via link.
- Optional display-name prompt on first join; stored per device
  (`localStorage`) and as a `members/` record; used for "completed by".
- Edit group name and trip params (all link holders, equal rights in v1).
- Copy/share link. Member list view (D10 (§3) for multi-group handling).

### Planning inputs

- Trip params: personen, tage, antialkoholiker.
- Breakfast: counts for 6 cards (Basic, 2 mains, 3 add-ons grouped in UI).
- Snacks: counts for 10 cards. Dinners: counts for 12 cards +
  Restaurantbesuch. Drinks: rounds for 6 drinks (D7 (§3)).
- Beverages: editable values for the 24 `Getränke` lines (kinds 1–4, §7).
- Recipe detail view: description/instructions, ingredients per person,
  per-person energy — read-only in v1 (D4).
- Checks (from `Willkommen`): main breakfasts = tage; add-ons ≈ tage
  (Excel tolerance ±1 in add-on sum is "Super", else warning);
  snacks = tage; dinners = tage; water ≈ 1.6 L/person/day (±0.3);
  drinks ≈ 1–3 rounds/day. Warnings, never hard errors.

### Generated shopping list

- Grouped by the 11 categories, pack-rounded quantities with pack
  labels ("64× Flasche 1,5 l"), only items > 0.
- Check off with member attribution; filter open/completed.
- Manual extra items: add/edit/delete (name, amount, unit, category) —
  for special wishes the catalog does not cover.
- Per-item overrides for generated items (D9): Vorcrew quantity already
  brought (subtracted before pack rounding) and exclude-this-trip flag.
- Share as plain text: grouped, only-to-buy lines (packs + amount),
  checked items excluded, no prices/energy by default (D12).
- Stats display (D8): estimated total price, weight, kJ/person/day
  (total and ex-drinks vs. 8,400 target) — computed by `calc/` from
  seed prices/nutrition.

### Sync & robustness

- Real-time updates via RTDB listeners on the group path; optimistic UI.
- Connection/sync status indicator; graceful handling of drops.
- Group JSON export/import (backup/restore; doubles as the §2 export
  guarantee). Proposed file: whole `groups/{groupId}` subtree.
- App shell works offline after first load. Per D10: online-first sync —
  last synced group state stays readable offline, checkoffs queue and
  sync on reconnect; local group switcher for multiple groups (P3-W04).

### Explicit non-goals for v1 (deferred, not forgotten)

- Calendar meal plan (day × meal) — counts only (D2).
- Recipe/food editor, per-trip recipe quantity tweaks, appetite factors,
  member-as-crew modeling (D3/D4).
- PDF/print export, Excel/CSV export (D5).
- Expedition mode — discarded completely (D7), not deferred: no import,
  no seed data, no UI.
- Packing lists, shared expenses, preferences/allergies, URL recipe import.
- Read-only share link (deferred; would require revisiting D6).
- English UI / i18n (v1 UI is German per D12).

## 10. Phases and Work Packages

Status markers: `[ ]` pending · `[-]` in progress · `[x]` completed ·
`[~]` deferred or blocked. (After grilling round 2 no `[~]` packages
remain — Q1–Q7 are settled as D6–D12 in §3.)
Verification commands do not exist yet (greenfield repo); P1-W01 defines
them in `package.json`. Expected shape: `npm test`, `npm run build`,
`python3 scripts/import_excel.py <xlsx> <outdir>`.

### Phase 1: Foundation and Catalog Seed

**Objective:** Project skeleton and the imported Excel catalog as reviewed,
versioned data — before any UI depends on it.

- [x] P1-W01: Scaffold Vite + React + TS app, PWA manifest/service worker
  shell, test/build scripts, CI skeleton, `.env.example` (no analytics).
- [x] P1-W02: `scripts/import_excel.py` (stdlib zip/XML): parse sheets,
  defined `*_zutaten` ranges, Drinks cards, `Getränke` kinds 1–4,
  `Einkaufsliste` master (basis, pack size/label, price per pack) and
  `Lebensmittel`; emit `src/data/seed/{foods,recipes,shopping,meta}.json`
  plus an import report. Per-person amounts from the per-person column (§7).
- [x] P1-W03: Explicit corrections file for the known mismatches
  (`Muskat`, `Kreuzkümmel`, `Bier Alkoholfrei`, 16 Non-Food items) and
  review of the import report: every referenced name either mapped or
  listed as intentionally nutrition-less. (No Expedition import, D7.)
- [x] P1-W04: Seed TypeScript types + `CatalogRepository` loader with
  schema sanity checks (counts: 150 shopping items, 34 recipes + pseudo,
  24 beverage lines).

**Acceptance criteria**

- Import reruns deterministically; report shows 0 unmapped referenced names.
- Seed JSON is committed; `meta.json` records source checksum and corrections.

**Phase gate:** Seed reviewed and frozen for v1. No calc/UI work before this.

### Phase 2: Calculation Engine

**Objective:** Pure `calc/` logic reproducing the Excel arithmetic.

- [x] P2-W01: Aggregation — recipe contributions (per-person × personen ×
  count), drink contributions (per-drinker × drinkers × rounds), beverage
  kinds 1–4 (§7), summed per shopping item in basis units.
- [x] P2-W02: Display amounts (kg/L 0.1-ceiling >999, raw Stück/Dosen),
  pack labels, packs-to-buy rounding incl. Vorcrew subtraction (D9;
  override value from `shoppingOverrides/`, default 0).
- [x] P2-W03: Checks (breakfast/snack/dinner sums vs. tage, water/drinks
  targets, §9) and totals (price, weight, kJ/person/day, ex-drinks)
  for the stats panel (D8, displayed in P5-W05).
- [x] P2-W04: Vitest golden tests on the §7 fixture: per-item basis totals
  for all 150 items and pack counts match cached Excel values; headline
  totals ≈741 €, 684,319 kJ, 10,862 kJ/person/day. Document any deviation
  (known stats quirks, §7) in the test/fixture notes instead of forcing it.

**Acceptance criteria**

- Golden tests pass; deviations from Excel are enumerated and justified.
- `calc/` has no React/Firebase imports (pure functions only).

**Phase gate:** Golden fixture green before any list UI is built on it.

### Phase 3: Sync Foundation and Security

**Objective:** Group lifecycle over Firebase; interim live rules (§6)
versioned in the repo and extended with schema validation.

- [x] P3-W01: Initialize the Firebase project directory via MCP
  (`firebase_init`, database only → `firebase.json`, `.firebaserc`,
  `database.rules.json` seeded with the verified interim rules, §6);
  app init from env config; repository interfaces (`Group`, `Plan`,
  `ShoppingState`, `ShoppingOverrides`, `ManualItems`) + RTDB adapters;
  per-record writes only (§8). No `getAnalytics()`.
- [x] P3-W02: Group create/join via fragment routing (`/#/g/<groupId>`,
  256-bit random ID), member identity (per-device ID + optional display
  name in `localStorage` and `members/`), group name/params editing.
- [x] P3-W03: Extend the committed `database.rules.json` (interim rules
  from §6/D6, bearer-link, no Anonymous Auth) with the schema `.validate`
  rules from §6; test (emulator or throwaway group + REST probes);
  deploy via MCP `firebase_deploy` (database only); verify live == repo
  file via MCP `firebase_get_security_rules` (works once `firebase.json`
  exists, P3-W01) or REST probes.
- [x] P3-W04: Local group registry/switcher and delete-group flow (D10).

**Acceptance criteria**

- Two clients on a *test* group see each other's writes in real time;
  concurrent edits to different records do not clobber each other.
- Root read/write is denied (already true for the interim rules, §6);
  malformed writes are rejected (after P3-W03 validation is deployed).
- Committed `database.rules.json` matches the live rules.
- **No real trip data in the live database before P3-W03 is deployed**
  (test groups only until then).

**Phase gate:** Rules deployed and verified before Phase 4 touches real data.

### Phase 4: Planning UI

**Objective:** Enter trip params, selections and beverage values; see checks.

- [x] P4-W01: Trip settings (name, personen, tage, antialkoholiker) bound
  to `params/`; member list and display-name editing.
- [x] P4-W02: Recipe catalogs with count steppers — breakfast (Basic,
  mains, add-ons grouped), snacks, dinners incl. Restaurantbesuch;
  read-only recipe detail (description, instructions, ingredients/person).
- [x] P4-W03: Beverages screen for the 24 `Getränke` lines, inputs shaped
  by seed kind (per-person-day litres / absolute litres / absolute units).
- [x] P4-W04: Drinks screen: rounds per drink (1 = full crew round, D7).
  No expedition UI (discarded, D7).
- [x] P4-W05: Checks panel (warnings per §9, never blocking).

**Acceptance criteria**

- The §7 fixture trip can be entered entirely through the UI.
- Changing personen/tage/antialkoholiker or any count updates checks live.

**Phase gate:** Fixture trip entered via UI matches P2 golden expectations
through the synced data path, not just in-memory state.

### Phase 5: Shopping List and Sharing

**Objective:** The generated, checkable list — the primary output (D5).

- [x] P5-W01: Generated list from `calc/` + `shoppingState/`: 11 categories,
  pack labels/counts, only items > 0, checkoff with member attribution,
  open/completed filter.
- [x] P5-W02: Manual extra items CRUD (name, amount, unit, category),
  stored under `manualItems/`, merged into the same grouped view.
- [x] P5-W03: Generated-item overrides (D9): per-item Vorcrew quantity
  (subtracted before pack rounding) and per-group exclude flag,
  stored under `shoppingOverrides/`.
- [x] P5-W04: Share-as-text: grouped only-to-buy text (checked items
  excluded, no prices/energy by default per D12), copy-to-clipboard +
  `navigator.share` where available.
- [x] P5-W05: Stats panel (D8): total price, weight, kJ/person/day vs.
  8,400 target.

**Acceptance criteria**

- Fixture trip renders the Excel shopping list (packs and amounts) in-app.
- Checking an item on device A appears on device B with A's display name.
- Shared text contains no zero-quantity or already-checked items.

**Phase gate:** End-to-end fixture check from UI input to shared text.

### Phase 6: Robustness and Release

**Objective:** Offline behavior, export/import, public deployment, docs.

- [x] P6-W01: Sync status indicator and offline behavior per D10:
  online-first + SDK caching of last state; checkoff queued offline,
  full offline planning not required in v1.
- [x] P6-W02: Group JSON export/import with round-trip test (export →
  delete test group → import → equal subtree).
- [x] P6-W03: PWA verification: installable, shell loads offline, seed and
  last group state usable after reload without network (per P6-W01 scope).
- [x] P6-W04: GitHub Actions build + GitHub Pages deploy (correct Vite
  `base` for `/travelhub/`), production config via env with documented
  defaults; verify the deployed app against the test group.
- [x] P6-W05: README: setup, own-Firebase-project steps, rules deployment,
  bearer-link limitation (§6), seed regeneration instructions.
- [x] P6-W06: Final verification pass: test suite, 2-device real-time check,
  rules deployed check, fixture golden check on the deployed build.

**Acceptance criteria:** §11 fully met on the deployed GitHub Pages build.

**Phase gate:** Release. Anything in §9 non-goals stays out.

## 11. Acceptance Criteria and Verification (v1 overall)

- Two devices join via the same link and see each other's selections,
  manual items and checkoffs in real time; concurrent edits to different
  records do not clobber each other.
- The fixture trip (9/7/2 with saved selections) generates the same
  shopping list as the Excel file, pack-rounded, in the app (P2-W04/P5).
- A user can check items off with their display name; the list can be
  copied/shared as plain text with only-to-buy items.
- The app installs as a PWA; the shell loads offline.
- `database.rules.json` is deployed, matches the live rules, denies root
  enumeration and malformed writes (interim rules already deny root
  enumeration since 2026-12-11, §6).
- Group JSON export/import round-trips (P6-W02).
- Automated tests pass (calc golden tests included); deployment works via
  GitHub Actions → GitHub Pages; no paid infrastructure required.
- Verification commands are defined in P1-W01 (expected `npm test`,
  `npm run build`, import script invocation); the implementing agent
  discovers/extends them — none exist in the repo yet.

## 12. Dependencies, Risks and Settled Decisions

### Dependencies

- Seed (P1) → calc (P2) → planning UI (P4) and shopping list (P5).
- Validated rules (P3-W03, bearer-link per D6) deployed + probe-verified
  2026-12-11 (§6) → real trip data permitted.
- Firebase MCP (authenticated, active project set, §4) → P3-W01 init done,
  P3-W03 deploy done. MCP rules-read still fails with `Invalid URL`
  (even with `firebase.json`) — REST probes are the fallback/live check.
- Within the settled decisions: D9 → P2-W02 (Vorcrew) and P5-W03;
  D8 → P2-W03/P5-W05 (stats); D10 → P3-W04 and P6-W01; D7 → P4-W04
  (drinks screen; no expedition work anywhere).

### Risks

- **Rules drift:** mitigated — validated rules are committed
  (`database.rules.json`), deployed and probe-verified (§6). Residual
  risk: console edits would drift again; repo file is source of truth,
  re-probe after any console change. Link holders can still write any
  *schema-valid* data under their group (accepted bearer-link model, D6).
- **Excel quirks:** per-person columns differ per sheet (batch totals for
  9 or 4 people vs. direct per-person), stats cells with text-in-ROUNDUP
  and overlapping weight ranges. Mitigation: golden tests with documented
  deviations (P2-W04), never silent 1:1 porting of buggy cells.
- **Silent ingredient loss:** unmatched names drop out of sums (the Excel
  "empty unit" failure mode). Mitigation: P1-W03 explicit corrections +
  import report gate; UI recipe view shows per-person energy so gaps are visible.
- **Unit/basis mixing:** Stück/Dosen foods carry grams-per-basis; amounts
  must stay in basis units through aggregation. Mitigation: seed carries
  basis + g-per-basis per food; calc never mixes bases.
- **Offline/persistence limits:** RTDB web persistence has multi-tab and
  quota caveats. Mitigation: D10 keeps v1 online-first; verify in P6-W03.
- **Link leakage:** bearer links in chats/screenshots compromise the group
  (accepted limitation, D6). Mitigation: treat links as credentials,
  document prominently (§6, README); Anonymous Auth only if a later
  requirement demands revocation.
- **Seed drift:** later Excel edits would desync the committed seed.
  Mitigation: `meta.json` checksum + regeneration instructions (P6-W05).

### Settled round-2 decisions

All frontier questions Q1–Q7 were answered "A" (with Q2/Q7 refinements) on
2026-12-11 and are recorded as D6–D12 in §3, which is authoritative:
D6 bearer-link security · D7 drinks in, Expedition discarded completely ·
D8 statistics in · D9 Vorcrew + exclude overrides · D10 online-first +
group switcher/delete · D11 full 984-food seed · D12 German UI/README,
English plan/code/docstrings, GitHub Pages, no analytics.

No unresolved product decisions remain. Remaining choices are
implementation-internal (e.g. Tailwind at P1-W01) and must not change
scope or semantics; if they would, they reopen this section.

## 13. Progress / Handoff

- **Mode:** implementation (autopilot; one fresh session per phase, this
  plan is the handoff contract between sessions). Hosting is PWA-only via
  GitHub Pages at `https://pamagister.github.io/travelhub` — no separate
  website/custom domain (user decision 2026-12-11; supersedes any custom
  domain idea). No Google login for app users (D6).
- **Plan:** `docs/foundation_plan.md` (tracked since implementation start;
  `temp/` is gitignored and holds only local source material).
- **Completed:** Excel inventory (9 sheets, 984 foods, 28 imported recipe
  ranges + 6 drinks, 150 master items, 2 unmatched recipe ingredients);
  grilling rounds 1–2, decisions D1–D12; mission-planning revision;
  README rewritten in German (D12); interim Firebase rules set by the
  maintainer in the console and verified by REST probes (root/list 401,
  per-group read OK); Firebase MCP checked — authenticated, active
  project `travelhub-webapp` set, web app listed ACTIVE (rules-read via
  MCP currently `Invalid URL` until `firebase.json` exists) — 2026-12-11.
- **Active:** none — v1 released (P6-W06 done 2026-12-11).
- **Next:** post-v1 per §9 non-goals if desired (real IndexedDB offline
  persistence, calendar plan, recipe editor, PDF/Excel export). Live:
  https://pamagister.github.io/travelhub (Pages was already enabled with
  build_type=workflow; deploy run 48775761800 success).
  Known limitation (P6-W01): installed modular Firebase SDK (12.x) has
  no IndexedDB persistence API, so last-synced group state is readable
  offline only within the session (writes queue via SDK; shell+seed are
  SW-cached). Full offline-reload persistence is a post-v1 upgrade path.
  Calc
  golden deviations (all justified in
  `src/calc/fixtures/excel-expected.json` + `golden.test.ts`): Non-Food×16
  hardcoded totals hidden, Joghurt +200 g (Excel `Snacks!G101` missing
  `=D101`), stale Pesto price ignored, loose-goods pricing via display
  amount, clean weight (no 1.1 factor) 290.6 kg vs Excel-displayed 295 kg,
  ex-drinks subtracts drink rounds only. UI sessions must seed beverage
  defaults from `BeverageDefinition.defaultValue` (calc treats missing=0).
- **Relevant files:** `temp/Einkaufsliste Essenplanung.xlsx`,
  `temp/firebase-config.md` (stale: still shows old open rules — §6),
  `docs/foundation_plan.md`, `README.md` (German), `LICENSE` (MIT).
- **Decisions:** D1 staged Excel core · D2 count model · D3 params ≠
  members · D4 fixed seed · D5 checkoff + share text · D6 bearer-link
  rules · D7 drinks in / Expedition discarded · D8 stats in ·
  D9 Vorcrew + exclude · D10 online-first + switcher/delete ·
  D11 full 984-food seed · D12 DE UI/README, EN plan/code/docstrings.
- **Blockers:** none for v1. Follow-ups: #7 (freeze on group creation —
  fixed via pinned europe-west1 `databaseURL`, missing previously) and
  #8 (App Check code-ready/inert without `VITE_RECAPTCHA_SITE_KEY`;
  operator console steps for reCAPTCHA key, App Check enforcement and
  API-key referrer restriction remain manual, see README).
- **Last verified:** 2026-12-11 — P6-W06: CI run 48775761512 success,
  Pages deploy run 48775761800 success; live `GET /travelhub/` 200
  (lang=de, registerSW, /travelhub/assets), manifest correct (standalone,
  PNG 192/512+maskable), sw.js 200, live bundle contains Firebase config
  (europe-west1) + group routing; throwaway-group REST write/read/delete
  against live RTDB 200/null (cleaned up). `npm test` 170/170 locally.
  Earlier: Phase 3 two-client realtime + 19/19 rule probes.
  Phase 3 rules deployed + 19/19 REST probes + two-client SDK test;
  Phase 2 golden calc; Phase 1 deterministic seed import.
- **Context status:** v1 released; handoff complete.
