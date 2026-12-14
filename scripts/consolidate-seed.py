#!/usr/bin/env python3
"""Consolidate the seed catalog (foods/recipes/shopping) against the
Swiss Food Composition Database V7.1 (temp/swiss-nutrition-relevant.json,
produced by scripts/convert-swiss-nutrition.py).

Decisions (maintainer-confirmed 2026-12-14):
- `shopping.json` is the master/archive: all items, packs and prices stay;
  only the 5 new items below are added, names are not redesigned.
- `foods.json` is pruned to foods actually referenced by recipes/shopping
  (the remaining ~850 unreferenced entries were data ballast).
- Nutrition values within ±10 % of the Swiss entry stay unchanged.
  Larger deviations were weighed individually: master values kept for
  meat (form ambiguity), canned goods (dose incl. liquid/oil), avocado,
  balsamic vinegar, fruit juice, feta, raw ham, crème fraîche.
- Corrections below are either proven copy errors in the old seed
  (identical value tuples under different names / impossible macro sums)
  or standard table values that both Swiss V7.1 and common references
  confirm. Manual values (no Swiss entry) are marked as such.
- 5 new ingredients are added, each wired into existing recipes so the
  calculated shopping list actually contains them:
  Muskat (abend11, was foodId null), Sahne (replaces the Saure-Sahne
  proxy in abend10/abend11, whose instructions say "Sahne"),
  Eiswürfel (50 g/drinker in all 6 drinks, all mention ice),
  Tofu (80 g/person in abend8, previously protein-free with 0 g Halloumi),
  Mayonnaise (20 ml/person in snack6 Nudelsalat).

Writes seed JSONs in place (sorted keys, indent 2, as before) and a
validation report to temp/foods-validation.md.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED = ROOT / "src/data/seed"

# foodId -> (kcal, fat, carbs, protein, fibre per 100 g/ml, source note)
CORRECTIONS = {
    # Proven copy errors (old tuple identical to another food/nutrition-wise impossible)
    "ingwer": (33, 1.1, 3.4, 1.1, 2.7, "CH: Ingwer, roh (alt: 1:1 Äpfel-Werte)"),
    "salsa-sauce": (69, 2.1, 9.7, 1.8, 1.9, "CH: Tomatensauce (alt: 1:1 Crème-fraîche-Werte)"),
    "nuesse-cashews-pistazien": (618, 52.9, 9.4, 20.8, 10.1, "CH: Samen, Kerne, Nüsse Durchschnitt (alt: 1:1 Chips-Werte)"),
    "cola": (40, 0, 10, 0, 0, "CH: Colagetränk, gezuckert (alt: 3,3 g Protein/100 ml unmöglich)"),
    "bacon": (400, 34.3, 0.6, 22.1, 0, "CH: Rohessspeck (alt: 698 kcal bei 40 g Fett rechnerisch unmöglich)"),
    "zitronen": (24, 0.6, 2.9, 0.8, 2.0, "CH: Zitrone, roh (alt: 1:1 Orangen-Werte)"),
    "limetten": (40, 0.3, 7.5, 0.8, 2.2, "CH: Zitrusfrüchte (Durchschnitt), roh (kein Limettenspezialeintrag; alt: Orangen-Werte)"),
    "rucola": (22, 0.4, 0.1, 3.6, 1.7, "CH: Rucola, roh (alt: 1:1 Salat-Werte)"),
    "halloumi": (325, 26, 1, 19, 0, "kein CH-Eintrag; übliche Tabelle Halloumi (alt: 1:1 Feta)"),
    "tabasco-sauce": (35, 0, 7, 1, 0, "kein CH-Eintrag; übliche Tabelle Tabasco (alt: 1:1 Ketchup)"),
    "worcestersauce": (78, 0, 19, 1, 0, "kein CH-Eintrag; übliche Tabelle Worcestersauce (alt: 1:1 Ketchup)"),
    "aperol": (180, 0, 29, 0, 0, "plausibilisiert: 4*29 KH + 7*~9 g Alkohol (11 vol%); alt 242,8 nicht nachvollziehbar"),
    # Standard values, deviation >10 % and confirmed by CH + common references
    "eier": (140, 9.8, 0.3, 12.6, 0, "CH: Hühnerei, ganz, roh (alt 100 kcal für Ei zu niedrig)"),
    "gin": (234, 0, 0, 0, 0, "CH: Spirituosen 40 vol% (Vodka, Gin)"),
    "wodka": (234, 0, 0, 0, 0, "CH: Spirituosen 40 vol% (Vodka, Gin)"),
    "rum": (234, 0, 0, 0, 0, "CH: Branntwein aus Zuckerrohr (Rum)"),
    "karotten": (42, 0.4, 7.6, 0.6, 2.7, "CH: Karotte, roh"),
    "zwiebeln": (39, 0.6, 6.3, 1.1, 1.9, "CH: Zwiebel, roh"),
    "tomaten-konserve": (22, 0.1, 3.8, 1.1, 0.8, "CH: Tomate, geschält (Konserve)"),
    "sojasauce": (56, 0.6, 4.1, 8.1, 0.8, "CH: Sojasauce"),
    "pinienkerne": (688, 61.9, 13, 16.5, 6.3, "CH: Pinienkerne"),
    "pesto": (436, 42.5, 6.6, 5.6, 2.5, "CH: Pestosauce, grün (übliche Gläser ~430-480 kcal)"),
    "marmelade": (246, 0.5, 58.7, 0.5, 2.2, "CH: Konfitüre (übliche Marmelade ~250 kcal)"),
}

NEW_FOODS = {
    "muskat": {"name": "Muskatnuss", "basis": "g", "gramsPerBasis": 1,
               "values": (525, 36.4, 49.3, 5.8, 20.8), "source": "kein CH-Eintrag; übliche Tabelle Muskatnuss"},
    "sahne": {"name": "Sahne", "basis": "g", "gramsPerBasis": 1,
              "values": (335, 34.9, 3.1, 2.0, 0), "source": "CH: Vollrahm, UHT"},
    "eiswuerfel": {"name": "Eiswürfel", "basis": "g", "gramsPerBasis": 1,
                   "values": (0, 0, 0, 0, 0), "source": "Wasser, 0 kcal per definitionem"},
    "tofu": {"name": "Tofu", "basis": "g", "gramsPerBasis": 1,
             "values": (148, 8.5, 2.9, 14.7, 0.25), "source": "CH: Tofu, fest, nature (Durchschnitt)"},
    "mayonnaise": {"name": "Mayonnaise", "basis": "ml", "gramsPerBasis": 1,
                   "values": (693, 75.2, 2.6, 1.4, 0.3), "source": "CH: Mayonnaise"},
}
NEW_SHOPPING = [
    {"id": "muskat", "name": "Muskatnuss", "category": "Gewürze", "basis": "g",
     "packSize": 30, "packLabel": "Pack 30g", "pricePerPack": 2, "beverage": None},
    {"id": "sahne", "name": "Sahne", "category": "Molkereiprodukte", "basis": "g",
     "packSize": 200, "packLabel": "Pack 200g", "pricePerPack": 1.5, "beverage": None},
    {"id": "eiswuerfel", "name": "Eiswürfel", "category": "Getränke", "basis": "g",
     "packSize": 1000, "packLabel": "Beutel 1000g", "pricePerPack": 1, "beverage": None},
    {"id": "tofu", "name": "Tofu", "category": "Molkereiprodukte", "basis": "g",
     "packSize": 400, "packLabel": "Pack 400g", "pricePerPack": 3, "beverage": None},
    {"id": "mayonnaise", "name": "Mayonnaise", "category": "Öl und Saucen", "basis": "ml",
     "packSize": 250, "packLabel": "Flasche 250ml", "pricePerPack": 2.5, "beverage": None},
]

DRINK_IDS = ["gin-tonic", "cuba-libre", "aperol-spritz", "moscow-mule", "screwdriver",
             "bloody-mary-als-shot-mexikaner"]


def load(name):
    return json.loads((SEED / name).read_text(encoding="utf-8"))


def dump(name, data):
    (SEED / name).write_text(
        json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def recipe_kj(recipe, foods_by_id):
    total = 0.0
    for ing in recipe["ingredients"]:
        food = foods_by_id.get(ing.get("foodId") or "")
        if not food:
            continue
        amount = ing.get("amountPerDrinker", ing.get("amountPerPerson", 0)) or 0
        total += food["kcalPer100"] * 4.184 * food["gramsPerBasis"] * amount / 100
    return total


def main():
    foods, recipes, shopping = load("foods.json"), load("recipes.json"), load("shopping.json")
    by_id = {f["id"]: f for f in foods}
    kj_before = {r["id"]: recipe_kj(r, by_id) for r in recipes}

    # --- recipe rewiring + additions (idempotent) ---
    for recipe in recipes:
        for ing in recipe["ingredients"]:
            if recipe["id"] == "abend11" and ing["foodName"] == "Muskat":
                ing["foodId"] = "muskat"
            if recipe["id"] in ("abend10", "abend11") and ing.get("foodId") == "saure-sahne":
                ing["foodId"], ing["foodName"] = "sahne", "Sahne"
        ids = {i.get("foodId") for i in recipe["ingredients"]}
        if recipe["kind"] == "drink" and "eiswuerfel" not in ids:
            recipe["ingredients"].append(
                {"foodId": "eiswuerfel", "foodName": "Eiswürfel", "amountPerDrinker": 50, "unit": "g"})
        if recipe["id"] == "abend8" and "tofu" not in ids:
            recipe["ingredients"].append(
                {"foodId": "tofu", "foodName": "Tofu", "amountPerPerson": 80, "unit": "g"})
        if recipe["id"] == "snack6" and "mayonnaise" not in ids:
            recipe["ingredients"].append(
                {"foodId": "mayonnaise", "foodName": "Mayonnaise", "amountPerPerson": 20, "unit": "ml"})
        if recipe.get("instructions"):
            if recipe["id"] == "snack6":
                recipe["instructions"] = recipe["instructions"].replace(
                    "Dip aus Honig, Senf und Pesto anrühren",
                    "Dip aus Honig, Senf, Pesto und Mayonnaise anrühren")
            if recipe["id"] == "abend8":
                recipe["instructions"] = recipe["instructions"].replace(
                    "7. Quinoa dazu geben und weiter anbraten.",
                    "7. Tofu würfeln und mit anbraten, Quinoa dazu geben und weiter anbraten.")

    # --- apply corrections ---
    applied = []
    for fid, (kcal, fat, carbs, protein, fibre, note) in CORRECTIONS.items():
        food = by_id.get(fid)
        if not food:
            continue
        old = (food["kcalPer100"], food["fatPer100"], food["carbsPer100"],
               food["proteinPer100"], food["fibrePer100"])
        if old != (kcal, fat, carbs, protein, fibre):
            food.update(kcalPer100=kcal, fatPer100=fat, carbsPer100=carbs,
                        proteinPer100=protein, fibrePer100=fibre)
            applied.append((fid, food["name"], old, (kcal, fat, carbs, protein, fibre), note))

    # --- new foods ---
    for fid, spec in NEW_FOODS.items():
        if fid not in by_id:
            kcal, fat, carbs, protein, fibre = spec["values"]
            food = {"id": fid, "name": spec["name"], "basis": spec["basis"],
                    "gramsPerBasis": spec["gramsPerBasis"], "kcalPer100": kcal,
                    "fatPer100": fat, "carbsPer100": carbs, "proteinPer100": protein,
                    "fibrePer100": fibre}
            foods.append(food)
            by_id[fid] = food

    # --- prune foods to referenced ones; simplify Walnuß spelling ---
    referenced = set()
    for r in recipes:
        referenced |= {i["foodId"] for i in r["ingredients"] if i.get("foodId")}
    referenced |= {s["foodId"] for s in shopping if s.get("foodId")}
    referenced |= set(NEW_FOODS)
    pruned = [f for f in foods if f["id"] not in referenced]
    foods = [f for f in foods if f["id"] in referenced]
    for food in foods:
        if food["id"] == "walnuss":
            food["name"] = "Walnuss"
    for item in shopping:
        if item["id"] == "walnuss":
            item["name"] = "Walnuss"

    # --- new shopping items, inserted at the end of their category block ---
    existing_shop = {s["id"] for s in shopping}
    for new in NEW_SHOPPING:
        if new["id"] in existing_shop:
            continue
        item = {**new, "foodId": new["id"]}
        idx = max((i for i, s in enumerate(shopping) if s["category"] == new["category"]),
                  default=len(shopping) - 1)
        shopping.insert(idx + 1, item)

    by_id = {f["id"]: f for f in foods}
    kj_after = {r["id"]: recipe_kj(r, by_id) for r in recipes}

    dump("foods.json", foods)
    dump("recipes.json", recipes)
    dump("shopping.json", shopping)

    lines = [
        "# Seed validation / consolidation report",
        "",
        "Generated by scripts/consolidate-seed.py against the Swiss Food",
        "Composition Database V7.1 (reduced extract: temp/swiss-nutrition-relevant.json).",
        "",
        f"- foods.json: {len(foods)} foods kept (referenced by recipes/shopping), "
        f"{len(pruned)} unreferenced entries removed.",
        f"- shopping.json: {len(shopping)} items (master/archive kept; 5 new added).",
        f"- nutrition corrections applied: {len(applied)}.",
        "",
        "## Corrections (old -> new per 100 g/ml: kcal/Fett/KH/Protein/Ballaststoffe)",
        "",
    ]
    for fid, name, old, new, note in applied:
        dev = (new[0] - old[0]) / old[0] * 100 if old[0] else 0
        lines.append(f"- **{name}** (`{fid}`): {old} -> {new} ({dev:+.0f} % kcal). {note}.")
    lines += [
        "",
        "## Kept despite >±10 % deviation from the Swiss entry (master decision)",
        "",
        "- Meat: Hackfleisch 239, Hähnchen 214,6, Rindfleisch 180,6 (form ambiguity; no recipe uses them).",
        "- Canned goods (dose incl. liquid/oil): Mais 75,8, Kidney-Bohnen 62,7, Kichererbsen 110, Thunfisch 347,6.",
        "- Avocado 217,5, Balsamico-Essig 66, Fruchtsaft 62,9.",
        "- Feta 236,8, Rohschinken/Parmaschinken 290, Crème fraîche 390,9.",
        "- Gemüsebrühe 224,6 (powder, used in grams; Swiss liquid bouillon 6 kcal not applicable).",
        "- Tzatziki 101, Senf 86,4, Zimt 233 (small amounts; within usual label ranges).",
        "",
        "## New ingredients",
        "",
        "- Muskatnuss (Gewürze): abend11 ingredient was foodId null; usual table values, 1,25 g/person.",
        "- Sahne (Molkereiprodukte): CH Vollrahm UHT 335 kcal; replaces Saure-Sahne proxy in abend10/abend11.",
        "- Eiswürfel (Getränke): 0 kcal; 50 g/drinker added to all 6 drink recipes (all mention ice).",
        "- Tofu (Molkereiprodukte): CH fester Tofu 148 kcal; 80 g/person in abend8 (Quinoa-Pfanne).",
        "- Mayonnaise (Öl und Saucen): CH 693 kcal; 20 ml/person in snack6 (Nudelsalat).",
        "",
        "## Recipe energy change (kJ/portion, only |delta| > 20 kJ)",
        "",
    ]
    for rid, before in kj_before.items():
        delta = kj_after[rid] - before
        if abs(delta) > 20:
            lines.append(f"- `{rid}`: {before:.0f} -> {kj_after[rid]:.0f} kJ ({delta:+.0f})")
    report = ROOT / "temp/foods-validation.md"
    if not applied and not pruned:
        print("seed already consolidated; validation report left unchanged")
        return
    report.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"foods kept {len(foods)}, pruned {len(pruned)}, corrections {len(applied)}, "
          f"shopping {len(shopping)} -> {report}")


if __name__ == "__main__":
    main()
