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
- Targets: `src/data/seed/{foods,recipes,shopping,meta}.json`, plus the
  frozen counts in `src/data/catalog.ts` (`EXPECTED_COUNTS`) and
  `src/data/catalog.test.ts`, which the script patches on `--apply`.

## Procedure

1. Run a dry-run first (no files are written):

   ```sh
   python3 .opencode/skills/chefkoch-import/scripts/import-chefkoch.py "<chefkoch-url>" --kind snack
   ```

   `--kind` is one of `breakfast-basic|breakfast-main|breakfast-addon|snack|dinner|drink`.
   Omit it and the script guesses (salad/snack keywords → `snack`, default `dinner`).
   The recipe id is derived from the kind (`snack11`, `abend13`, `frueh7`, …);
   override with `--id`, the title prefix with `--title`, description with `--description`.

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
   - **No-amount lines** (`Salz und Pfeffer`): imported with amount `0`
     in the food's basis — no invented defaults.
   - `UNMATCHED` lines with near candidates: add an entry to
     `chefkoch-aliases.json` (`aliases` map: normalized Chefkoch name →
     `foodId`) and re-run. Never hand-edit `foods.json` to make a match fit.
   - Truly new ingredients: re-run with `--create-foods` to add a stub food
     (nutrition zeros — flag it in your report; proper nutrition values are
     a separate data task). A shopping item is **not** auto-created; without
     one the ingredient is invisible to calc, so propose/add one deliberately.

3. Apply once the report looks right:

   ```sh
   python3 .opencode/skills/chefkoch-import/scripts/import-chefkoch.py "<chefkoch-url>" --kind snack --apply
   ```

   `--apply` additionally applies any pending `basisConsolidations` from the
   alias file (e.g. `paprika` g→Stück à 150 g: converts the food, all
   existing recipe ingredients, and the shopping item incl. price), appends
   the recipe, updates `meta.json` counts + corrections log, and patches the
   frozen counts in `catalog.ts`/`catalog.test.ts`. Consolidations are
   idempotent — re-running does not convert twice.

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
- Keep changes surgical: the script writes only the seed JSON files and the
  two count sites. Review the diff before testing.
- Every amount is stored **per person** (`amountPerPerson`); the script
  divides by the recipe yield parsed from Chefkoch (`Für 4 Portionen`).
