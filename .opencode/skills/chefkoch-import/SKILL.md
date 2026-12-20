---
name: Chefkoch Import
description: Import a Chefkoch recipe URL into the TravelHub seed catalog (src/data/seed/recipes.json + foods.json) in dev mode only — with intelligent ingredient matching to existing foods, unit consolidation to each food's basis, and count updates. Use whenever the user pastes a chefkoch.de recipe link or asks to add/import a recipe.
---

# Chefkoch Import (dev mode)

Imports a recipe from chefkoch.de into the bundled seed catalog. This is a
**dev-only** workflow: no in-app import UI, no runtime fetching. The script
does the parsing/matching/conversion; you review the report, fix the alias
file when needed, then apply and verify.

## Files

- Script: `scripts/import-chefkoch.py` (stdlib only, run with `python3`)
- Matching memory: `scripts/chefkoch-aliases.json` — aliases, synonyms,
  piece weights, TL/container conversions, basis consolidations. This file
  grows with every import; improving it improves all future imports.
- Targets: `src/data/seed/{foods,recipes,shopping}.json` only. Counts are
  derived from the arrays (`catalog.ts` validates structure/references,
  not absolute numbers), so `--apply` patches no code files.

## Procedure

1. Run a dry-run first (no files are written):

   ```sh
   python3 .opencode/skills/chefkoch-import/scripts/import-chefkoch.py "<chefkoch-url>" --kind snack
   ```

   `--kind` is one of `breakfast-basic|breakfast-main|breakfast-addon|snack|dinner|drink`.
   Omit it and the script guesses (salad/snack keywords → `snack`, default `dinner`).
   The recipe id is derived from the kind (`snack11`, `abend13`, `frueh7`, …);
   override with `--id` and `--title`, description with `--description`.
   `--category` adds an optional display category (e.g. `gebaech` for baked
   goods within snacks). `--absolute` stores the ingredient amounts as the
   absolute recipe quantity for the target yield and sets
   `scaleWithPersons: false` (the app then does not multiply by the trip's
   person count); without it amounts are per person and the recipe scales
   normally. `--persons` accepts decimals (e.g. `0.5`) and is the target
   yield in `--absolute` mode; the script also parses decimal JSON-LD
   yields such as `0.5 Portionen`.
   Generated titles are the plain recipe name — no meal prefix like
   `Abendessen 12:` (the UI grouping headings provide the category). The
   parsed name often includes a source author suffix ("… von <name>");
   `clean_title` does not strip it, so always pass an explicit clean
   `--title` and check that no author/source text leaks into the data.

2. Review the matching report carefully. For every ingredient it shows:
   Chefkoch text → matched `foodId` (tier + score), the unit conversion, and
   the final per-person amount. Watch for:

   - **Generic over specific**: colour/brand variants should land on the
     generic, shopping-backed food (`Oliven, schwarze` → `oliven`,
     `Paprikaschote(n), rote/grüne` → `paprika`, `Schafskäse` → `feta`).
     A food without a shopping item contributes **nothing** to the shopping
     list (calc skips it silently), so shopping-backed always wins.
   - **Unit conversions**: TL→g, Glas/Dose→g, Stück→g via piece weights,
     `(ca. X g)` notes. Amounts must end up in the food's **basis** unit;
     an ingredient whose basis differs from its shopping item's basis is
     skipped by calc.
   - **Duplicates merged**: two lines hitting the same generic food
     (red + green paprika) are summed into one ingredient.
   - **No-amount lines** (`Salz und Pfeffer`, `1 Prise …`, `etwas …`):
     imported with amount `null` in the food's basis — unknown quantity,
     no invented defaults and never `0` (the catalog validator rejects
     zero amounts; see `AGENTS.md` "Recipe ingredient quantities").
     `null` is correct for spices/herbs seasoned to taste. For fresh
     ingredients, vegetables and liquids without an amount, replace the
     `null` with a realistic estimate by hand before/after
     applying. For a normal per-person recipe this is a per-person amount; for an `--absolute` recipe (`scaleWithPersons: false`) it is a realistic total for the recipe's own yield, not per trip person. The script cannot estimate those.
     Maintainer exception: `Currypulver` without an amount is budgeted
     by the script at 3 g per person.
   - `UNMATCHED` lines with near candidates: add an entry to
     `chefkoch-aliases.json` (`aliases` map: normalized Chefkoch name →
     `foodId`) and re-run. Never hand-edit `foods.json` to make a match fit.
   - Truly new ingredients: re-run with `--create-foods` to add a stub food
     (nutrition zeros — replace them with plausible per-100g values and add a
     shopping item with pack/price before finishing; flag anything still
     unknown in your report). A shopping item is **not** auto-created; without
     one the ingredient is invisible to calc, so propose/add one deliberately.
     `--create-foods --apply` used to refuse to write because `unmatched`
     stayed set; that is fixed (created stubs no longer block, conversion
     failures still do).

3. Apply once the report looks right:

   ```sh
   python3 .opencode/skills/chefkoch-import/scripts/import-chefkoch.py "<chefkoch-url>" --kind snack --apply
   ```

   `--apply` additionally applies any pending `basisConsolidations` from the
   alias file (e.g. `paprika` g→Stück à 150 g: converts the food, all
   existing recipe ingredients, and the shopping item incl. price) and
   appends the recipe. Consolidations are idempotent — re-running does not
   convert twice. The applied consolidation is recorded in the alias file
   itself; the import report is printed, not persisted.

4. Verify (required by repo instructions):

   ```sh
   npm test
   npm run build
   ```

5. Report: new recipe id/title/kind, foods created (if any), consolidations
   applied, count changes, and any stub foods needing nutrition data.

## Matching tiers (summary)

1. Alias map (`chefkoch-aliases.json`) — learned decisions always win.
2. Exact normalized name/id (umlaut-folded, `(n)` markers removed,
   head noun before the comma; descriptors like colours are hints only).
3. Singular/plural variants and the synonym map (`Salatgurke` → `gurken`,
   `Paprikaschote` → `paprika`).
4. Token containment + string similarity, with a shopping-backed/generic
   preference bonus.

## Rules

- Dev mode only: never add import fetching to the app/UI.
- Keep changes surgical: the script writes only the three seed JSON files.
  Review the diff before testing.
- Normal recipes store amounts **per person** (`amountPerPerson`); the
  script divides by the recipe yield parsed from Chefkoch (`Für 4
  Portionen`). With `--absolute`, the amounts are the absolute recipe
  quantity for the target yield and the recipe sets `scaleWithPersons:
  false`, so the app does not multiply by the trip's person count.
- Amounts without a quantity are `null` (unknown), never `0` — see
  `AGENTS.md` "Recipe ingredient quantities", including the hand-estimate
  rule for fresh ingredients and the Currypulver exception (3 g/person).

## Learnings from this batch (2026-12-17)

- `Dose`/`Dosen` ingredients now prefer a shopping-backed `Dosen`-basis food
  (e.g. canned tomatoes -> `tomaten-konserve`), not the fresh `g` food.
- Parenthetical notes with nested parentheses are parsed with a balanced
  matcher, so `(Stücke (400 g))` no longer pollutes the ingredient name.
- `pieceGrams` is per food, not per unit. `Zehe/Zehen` now use
  `cloveGrams` (Knoblauch 5 g), `Kopf/Köpfe/Bund` use `headGrams`; a bulb
  weight must not be used for a clove.
- Embedded units such as "Knoblauchzehe" are not recognized as `Zehe` by the
  parser; check the report and hand-correct clove amounts to the clove weight
  (~5 g) when they appear.
- `Kreuzkümmel` (cumin) is not `Kümmel` (caraway); they are separate foods.
- `Schmelzkäse` (cream melting cheese) is a distinct product; do not map
  it to `frischkaese`. Add a separate food/shopping item when the recipe
  calls for it.
- `Currypulver` must be 3 g/person in every recipe because
  `catalog.test.ts` asserts that for all curry entries.
- Stub foods created by `--create-foods` have zero nutrition; replace them
  with plausible per-100g values and add a shopping item (pack/price) before
  finishing. The script now supports `--create-foods --apply` without
  refusing the write.
- Editorial source blocks (e.g. "Anmerkung von …") must be stripped from
  instructions; they must not appear in the seed data.
- If JSON-LD `recipeYield` is "1" but the instructions state a serving range
  (e.g. 2–3), use `--persons` with the realistic count and note it.
- Unit/container words like "Becher" need explicit weights in the config
  (e.g. Saure Sahne/Creme Fraiche 200 g per cup); a bare "öl" must map to a
  shopping-backed oil, not a canned tuna.

## Learnings from this batch (2026-12-20)

- New `gebaech` category (baked goods within snacks) is imported with
  `--absolute --category gebaech`; the recipe stores absolute totals and
  `scaleWithPersons: false`, so the app shows "Zutaten (Rezeptmenge)" and
  does not scale with the trip's person count. The Gebäck section is
  rendered after "Snacks und Fingerfood".
- Decimal yields now parse (`0.5`); `--persons` is a float and `--absolute`
  scales the parsed total to the target yield before storing it.
- `backpulver` packet = 5 g (matches the seed shopping pack), `vanillezucker`
  packet = 8 g; `weizenmehl` -> `mehl`, `zimtpulver` -> `zimt`, and
  "etwas Fett für die Form" -> `butter` are learned aliases.
