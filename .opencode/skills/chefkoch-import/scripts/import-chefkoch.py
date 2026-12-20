#!/usr/bin/env python3
"""Import a Chefkoch recipe into the TravelHub seed catalog (dev mode only).

Fetches a chefkoch.de recipe page, parses its JSON-LD Recipe block, matches
every ingredient to a food in ``src/data/seed/foods.json`` (aliases learned
in ``chefkoch-aliases.json`` always win; generic, shopping-backed foods are
preferred over colour/brand-specific ones), converts all amounts to the
food's basis unit per person, merges duplicates, and appends the recipe to
``src/data/seed/recipes.json``. Pending ``basisConsolidations`` from the
alias file are applied first (food + existing recipes + shopping item).

Dry-run by default: prints a matching report and changes nothing.
Pass ``--apply`` to write. ``--create-foods`` additionally creates stub
foods (nutrition zeros) for ingredients that match nothing.

Stdlib only. Run from anywhere inside the repo.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
import unicodedata
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ALIAS_FILE = HERE / "chefkoch-aliases.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"

# --------------------------------------------------------------------------
# small helpers


def find_repo_root() -> Path:
    for base in [Path.cwd(), *Path.cwd().parents, *HERE.parents]:
        if (base / "src/data/seed/foods.json").is_file():
            return base
    raise SystemExit("repo root not found (no src/data/seed/foods.json above cwd)")


def fold(text: str) -> str:
    """Lowercase, strip accents/umlauts, drop punctuation except spaces."""
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ß", "ss")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", text)).strip()


def singular(word: str) -> str:
    for suffix in ("innen", "ungen", "heiten", "en", "n", "s", "e"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            return word[: -len(suffix)]
    return word


def tokens(text: str) -> list[str]:
    return [t for t in fold(text).split() if t]


def round8(value: float) -> float:
    return round(value, 8)


def slugify(name: str) -> str:
    return "-".join(tokens(name)) or "unknown"


# --------------------------------------------------------------------------
# Chefkoch parsing


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 (dev tool)
        return resp.read().decode("utf-8", "ignore")


def parse_recipe_block(html: str) -> dict:
    blocks = re.findall(
        r'<script type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S
    )
    for block in blocks:
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        candidates = data.get("@graph", [data]) if isinstance(data, dict) else data
        for node in candidates:
            if isinstance(node, dict) and node.get("@type") == "Recipe":
                return node
    raise SystemExit("no JSON-LD Recipe block found (page structure changed?)")


FRACTIONS = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125}
UNIT_RE = (
    r"(?:kg|g|mg|ml|l|TL|EL|Stück|Stk|Glas|Gläser|Dose|Dosen|Pack|Paket|"
    r"Bund|Kopf|Köpfe|Prise|Scheibe/n|Scheiben|Scheibe|Zehe|Zehen)"
)
def parse_amount(text: str) -> tuple[float | None, str]:
    """Return (amount, rest) for a leading amount incl. fractions/ranges."""
    m = re.match(r"^\s*([\d.,/]+|[½¼¾⅓⅔⅛]+)(?:\s*[-–]\s*([\d.,/]+))?\s*(.*)$", text, re.S)
    if not m:
        return None, text.strip()

    def num(s: str) -> float:
        if s in FRACTIONS:
            return FRACTIONS[s]
        if "/" in s:
            a, b = s.split("/", 1)
            return float(a.replace(",", ".")) / float(b.replace(",", "."))
        return float(s.replace(",", "."))

    value = num(m.group(1))
    if m.group(2):
        value = (value + num(m.group(2))) / 2  # range: use midpoint, flagged in report
    return value, m.group(3).strip()


def parse_ingredient(line: str) -> dict:
    amount, rest = parse_amount(line)
    unit = None
    if amount is not None:
        m = re.match(rf"^({UNIT_RE})\b\s*(.*)$", rest, re.S)
        if m:
            unit, rest = m.group(1), m.group(2).strip()
    # "Ei(er)"/"Tomate(n)": drop the plural marker before note extraction,
    # otherwise "(er)" is mistaken for a note and pollutes the name.
    rest = re.sub(r"\((?:n|er|e|en)\)", "", rest)
    note = None
    start = rest.find("(")
    if start != -1:
        depth = 0
        end = None
        for i in range(start, len(rest)):
            if rest[i] == "(":
                depth += 1
            elif rest[i] == ")":
                depth -= 1
                if depth == 0:
                    end = i + 1
                    break
        if end is not None:
            note = rest[start + 1 : end - 1]
            rest = (rest[:start] + rest[end:]).strip()
            rest = re.sub(r"\s+", " ", rest).strip(" ,")
    head, _, descriptor = rest.partition(",")
    clean = re.sub(r"\((n|e|en)\)", "", head).strip()  # Zwiebel(n) -> Zwiebel
    return {
        "raw": line,
        "amount": amount,
        "unit": unit,
        "note": note,
        "name": clean,
        "descriptor": descriptor.strip(),
    }


# --------------------------------------------------------------------------
# matching


class Matcher:
    def __init__(self, foods: list[dict], shopping: list[dict], cfg: dict):
        self.foods = foods
        self.cfg = cfg
        self.by_id = {f["id"]: f for f in foods}
        self.shopping_food_ids = {s["foodId"] for s in shopping if s.get("foodId")}
        self.aliases = {fold(k): v["foodId"] for k, v in cfg.get("aliases", {}).items()}
        self.synonyms = {fold(k): fold(v) for k, v in cfg.get("synonyms", {}).items()}
        self._index()

    def _index(self) -> None:
        self.exact: dict[str, dict] = {}

        def register(key: str, food: dict) -> None:
            current = self.exact.get(key)
            # On collisions (e.g. singular "tomat") prefer the shopping-backed
            # food: calc silently skips ingredients without a shopping item.
            if current is None or (
                current["id"] not in self.shopping_food_ids
                and food["id"] in self.shopping_food_ids
            ):
                self.exact[key] = food

        for food in self.foods:
            for key in {fold(food["name"]), fold(food["id"].replace("-", " "))}:
                register(key, food)
            for tok in tokens(food["name"]):
                register(singular(tok), food)

    def _generic_bonus(self, food: dict, head_tokens: list[str]) -> int:
        bonus = 0
        if food["id"] in self.shopping_food_ids:
            bonus += 15  # calc only aggregates via shopping-backed foods
        food_tokens = {singular(t) for t in tokens(food["name"])}
        head_singular = {singular(t) for t in head_tokens}
        if food_tokens and food_tokens <= head_singular:
            bonus += 5  # generic (subset) beats colour/brand-specific
        return bonus

    def match(self, ing: dict) -> tuple[dict | None, str, float, list[str]]:
        name, descriptor = ing["name"], ing["descriptor"]
        full_folded = fold(re.sub(r"\((n|e|en)\)", "", f"{name} {descriptor}".strip(", ")))
        head_folded = fold(re.sub(r"\((n|e|en)\)", "", name))
        head_tokens = tokens(name)

        # Tier 1: learned aliases (full line, then head noun).
        for key in (full_folded, head_folded):
            if key in self.aliases and self.aliases[key] in self.by_id:
                return self.by_id[self.aliases[key]], "alias", 100, []

        # Synonym rewrite of the head noun, then exact/singular lookup.
        syn = self.synonyms.get(head_folded)
        search_key = syn if syn else head_folded
        by_food: dict[str, tuple[int, dict, str]] = {}

        def score(food: dict, base: int, tier: str) -> None:
            value = base + self._generic_bonus(food, head_tokens)
            current = by_food.get(food["id"])
            if current is None or value > current[0]:
                by_food[food["id"]] = (value, food, tier)

        # scoring helpers below fill by_food via score()

        if search_key in self.exact:
            score(self.exact[search_key], 90, "exact")
        head_singular = " ".join(singular(t) for t in head_tokens)
        if head_singular in self.exact:
            score(self.exact[head_singular], 85, "singular")
        if syn and syn in self.exact:
            score(self.exact[syn], 85, "synonym")

        # Tier 4: token containment + similarity over all foods.
        for food in self.foods:
            ftoks = set(tokens(food["name"]))
            if ftoks and ftoks <= set(head_tokens):
                score(food, 70, "contains")
                continue
            ratio = difflib.SequenceMatcher(None, head_folded, fold(food["name"])).ratio()
            if ratio >= 0.75:
                score(food, int(ratio * 60), "fuzzy")

        scored = sorted(by_food.values(), key=lambda c: c[0], reverse=True)
        if not scored:
            return None, "unmatched", 0, []
        best_score, best, best_tier = scored[0]
        # A winner without a shopping item is invisible to calc's shopping
        # aggregation. Prefer a shopping-backed generic within striking
        # distance (e.g. tomate-rot-frisch over tomaten, oliven schwarz
        # gesäuert over oliven) — the "+generic" suffix flags the switch.
        if best["id"] not in self.shopping_food_ids:
            pool = [
                c for c in scored
                if c[1]["id"] in self.shopping_food_ids and c[0] >= best_score - 25
            ]
            if pool:
                chosen_score, chosen, chosen_tier = pool[0]
                return chosen, chosen_tier + "+generic", chosen_score, [best["id"]]
        # A canned unit implies a Dosen-basis food when the name shares a token.
        if ing["unit"] in ("Dose", "Dosen"):
            head_tokens_s = {singular(t) for t in head_tokens}
            dose_matches = [
                f for f in self.foods
                if f["basis"] == "Dosen"
                and f["id"] in self.shopping_food_ids
                and ({singular(t) for t in tokens(f["name"])} & head_tokens_s)
            ]
            if dose_matches:
                chosen = dose_matches[0]
                return chosen, "dose-food", 100, [best["id"]]

        runners = [c[1]["id"] for c in scored[1:4]]
        return best, best_tier, best_score, runners


# --------------------------------------------------------------------------
# unit conversion to the food's basis (per total recipe, before /persons)


def convert(ing: dict, food: dict, cfg: dict) -> tuple[float | None, str]:
    """Convert to the food's basis; None = unknown quantity (stored as null)."""
    amount, unit = ing["amount"], ing["unit"]
    basis = food["basis"]
    if amount is None:
        return None, "no amount given -> unknown quantity (null)"
    factors = {"kg": ("g", 1000.0), "g": ("g", 1.0), "mg": ("g", 0.001),
               "l": ("ml", 1000.0), "ml": ("ml", 1.0)}
    if unit in factors:
        from_basis, fac = factors[unit]
        grams = amount * fac
        if basis == from_basis:
            return grams, f"{amount} {unit}"
        if basis == "Stück":  # g/ml -> pieces via the food's gramsPerBasis
            return grams / food["gramsPerBasis"], f"{amount} {unit} -> pieces"
        if from_basis == "ml" and basis == "g":  # liquids ~1 g/ml
            return grams, f"{amount} {unit} (~1 g/ml)"
        if from_basis == "g" and basis == "ml":  # liquids ~1 g/ml
            return grams, f"{amount} {unit} (~1 g/ml)"
        raise ValueError(f"cannot convert {unit} to basis {basis} for {food['id']}")

    if unit in ("TL", "EL"):
        # Dry foods: cfg tlGrams is g per TL (EL = 3 TL). Liquids (ml basis): 5/15 ml.
        dry = basis == "g"
        per_tl = cfg.get("tlGrams", {}).get(food["id"], cfg.get("defaultTlGrams", 1.0))
        value = amount * (per_tl if unit == "TL" else per_tl * 3) if dry else amount * (5 if unit == "TL" else 15)
        if basis in ("g", "ml"):
            return value, f"{amount} {unit} -> {value:g} {basis}" + ("" if dry else " (5/15 ml per TL/EL)")
        raise ValueError(f"cannot convert {unit} to basis {basis} for {food['id']}")

    piece_unit = unit is None or unit in ("Stück", "Stk", "Kopf", "Köpfe", "Zehe", "Zehen", "Scheibe", "Scheibe/n", "Scheiben", "Bund", "Bund(e)")
    if piece_unit:
        if basis == "Stück":
            return amount, f"{amount} Stück"
        piece = cfg.get("pieceGrams", {}).get(food["id"])
        if unit in ("Zehe", "Zehen"):
            piece = cfg.get("cloveGrams", {}).get(food["id"], piece)
        elif unit in ("Kopf", "Köpfe", "Bund", "Bund(e)"):
            piece = cfg.get("headGrams", {}).get(food["id"], piece)
        if piece:
            return amount * piece, f"{amount} {unit} x {piece:g} g"
        raise ValueError(f"no piece weight known for {food['id']} (add pieceGrams)")

    if unit and unit.lower().startswith(("glas", "dose")):
        # A "(ca. X g)" note in the Chefkoch line wins.
        note_g = re.search(r"ca\.?\s*([\d.,]+)\s*g", ing.get("note") or "")
        if note_g:
            grams = float(note_g.group(1).replace(",", "."))
            return grams, f"1 {unit} = ca. {grams:g} g (recipe note)"
        per = cfg.get("containerGrams", {}).get(food["id"], {})
        grams = per.get(unit.lower().rstrip("n") if unit.lower().startswith("dose") else unit.lower())
        if grams:
            return amount * grams, f"{amount} {unit} x {grams:g} g"
        if basis == "Dosen":  # counting cans of a Dosen-basis food
            return amount, f"{amount} {unit} (Dosen)"
        raise ValueError(f"no container weight known for {food['id']} (add containerGrams)")

    if unit == "Prise":
        return None, "Prise -> unknown quantity (null)"
    raise ValueError(f"unknown unit {unit!r} for {food['id']}")


# --------------------------------------------------------------------------
# basis consolidation (food + recipes + shopping), idempotent


def apply_consolidations(foods, recipes, shopping, cfg, report) -> bool:
    changed = False
    for cons in cfg.get("basisConsolidations", []):
        food = next((f for f in foods if f["id"] == cons["foodId"]), None)
        if food is None or food["basis"] == cons["basis"]:
            continue
        old_basis, grams = food["basis"], float(cons["gramsPerBasis"])
        assert old_basis == "g" and cons["basis"] == "Stück", "only g -> Stück supported"
        food["basis"] = "Stück"
        food["gramsPerBasis"] = cons["gramsPerBasis"]
        occurrences = 0
        for recipe in recipes:
            for ing in recipe["ingredients"]:
                if ing.get("foodId") == food["id"] and ing.get("unit") == "g":
                    amount = ing.get("amountPerPerson", ing.get("amountPerDrinker"))
                    if amount is not None:
                        new = round8(amount / grams)
                        if "amountPerPerson" in ing:
                            ing["amountPerPerson"] = new
                        else:
                            ing["amountPerDrinker"] = new
                    ing["unit"] = "Stück"
                    occurrences += 1
        for item in shopping:
            if item.get("foodId") == food["id"] and item["basis"] == "g":
                item["basis"] = "Stück"
                item["packLabel"] = f"Stück a {cons['gramsPerBasis']:g}g"
                if item.get("pricePerPack") is not None and item.get("packSize") is None:
                    item["pricePerPack"] = round(item["pricePerPack"] * grams / 1000, 2)
        report.append(
            f"CONSOLIDATE {food['id']}: g -> Stück ({cons['gramsPerBasis']:g} g/piece), "
            f"{occurrences} recipe ingredients converted, shopping item updated"
        )
        changed = True
    return changed


# --------------------------------------------------------------------------


def clean_title(name: str) -> str:
    for suffix in (" - schnell & einfach", " - einfach & lecker", " - einfach", " schnell & einfach"):
        if name.endswith(suffix):
            name = name[: -len(suffix)]
    return name.strip(" -")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("url", help="Chefkoch recipe URL")
    ap.add_argument("--kind", choices=["breakfast-basic", "breakfast-main", "breakfast-addon", "snack", "dinner", "drink"])
    ap.add_argument("--id", help="recipe id (default: next numbered id for the kind)")
    ap.add_argument("--title", help="recipe title (default: recipe name, no meal prefix)")
    ap.add_argument("--description", help="recipe description (default: first sentence of Chefkoch abstract)")
    ap.add_argument("--persons", type=float, help="persons override for normalization/absolute scaling (default: parsed yield)")
    ap.add_argument("--file", help="parse a local HTML file instead of fetching the URL")
    ap.add_argument("--apply", action="store_true", help="write changes (default: dry-run report only)")
    ap.add_argument("--create-foods", action="store_true", help="create stub foods for unmatched ingredients")
    ap.add_argument("--category", help="optional recipe category (e.g. 'gebaech')")
    ap.add_argument("--absolute", action="store_true", help="store absolute recipe amounts for the target yield instead of per-person amounts (sets scaleWithPersons false)")
    args = ap.parse_args(argv)

    root = find_repo_root()
    seed = root / "src/data/seed"
    cfg = json.loads(ALIAS_FILE.read_text(encoding="utf-8"))
    foods = json.loads((seed / "foods.json").read_text(encoding="utf-8"))
    recipes = json.loads((seed / "recipes.json").read_text(encoding="utf-8"))
    shopping = json.loads((seed / "shopping.json").read_text(encoding="utf-8"))

    html = Path(args.file).read_text(encoding="utf-8", errors="ignore") if args.file else fetch(args.url)
    node = parse_recipe_block(html)
    name = clean_title(node.get("name", "Untitled recipe"))
    yield_raw = str((node.get("recipeYield") or ["1"])[0])
    m = re.search(r"\d+(?:\.\d+)?", yield_raw)
    parsed_yield = float(m.group()) if m else 1.0
    if parsed_yield <= 0:
        parsed_yield = 1.0
    target_persons = args.persons if args.persons is not None else parsed_yield
    persons = target_persons
    kind = args.kind or ("snack" if re.search(r"salat|snack", name, re.I) else "dinner")
    if kind == "drink" and args.persons is None:
        persons = None  # drinks are per-drinker; amount field switches below

    report: list[str] = []
    consolidated = apply_consolidations(foods, recipes, shopping, cfg, report)

    matcher = Matcher(foods, shopping, cfg)
    merged: dict[str, dict] = {}
    order: list[str] = []
    new_foods: list[dict] = []
    unmatched = False

    for line in node.get("recipeIngredient", []):
        ing = parse_ingredient(line)
        # "Salz und Pfeffer" style lines: split when both halves match foods.
        subs = [ing]
        if ing["amount"] is None and " und " in ing["name"]:
            parts = [parse_ingredient(p.strip()) for p in ing["name"].split(" und ")]
            if all(matcher.match(p)[0] for p in parts):
                subs = parts
        for sub in subs:
            food, tier, score, runners = matcher.match(sub)
            label = sub["raw"] if sub is not ing else line
            if food is None:
                if not args.create_foods:
                    unmatched = True
                    report.append(f"UNMATCHED  {label!r}  candidates={runners}")
                    continue
                basis_guess = "Stück" if sub["unit"] in (None, "Stück") else ("ml" if sub["unit"] == "ml" else "g")
                food = {
                    "basis": basis_guess, "carbsPer100": 0, "fatPer100": 0, "fibrePer100": 0,
                    "gramsPerBasis": cfg.get("pieceGrams", {}).get(slugify(sub["name"]), 1) if basis_guess == "Stück" else 1,
                    "id": slugify(sub["name"]), "kcalPer100": 0,
                    "name": sub["name"][:1].upper() + sub["name"][1:], "proteinPer100": 0,
                }
                foods.append(food)
                new_foods.append(food)
                unmatched = False
                report.append(f"CREATE     {label!r} -> new food {food['id']} (nutrition zeros, needs review)")
                tier, score = "created", 0
            else:
                report.append(f"MATCH      {label!r} -> {food['id']} ({tier}, {score})")
            try:
                total, how = convert(sub, food, cfg)
            except ValueError as exc:
                unmatched = True
                report.append(f"CONVERT-FAIL {label!r}: {exc}")
                continue
            # Maintainer decision (AGENTS.md): Currypulver stays budgeted
            # at 3 g per person even when the source gives no amount.
            if total is None and food["id"] == "currypulver":
                per_value = 3.0
                how += "; currypulver budgeted at 3 g/person"
            elif total is None:
                per_value = None  # unknown quantity -> null in the seed
            elif kind == "drink":
                per_value = round8(total)
            elif args.absolute:
                per_value = round8(total * (target_persons / parsed_yield))
            else:
                per_value = round8(total / (persons or 1))
            key = food["id"]
            entry = {
                "foodName": food["name"], "foodId": food["id"],
                "unit": food["basis"],
                "_how": how, "_per": per_value, "_total": total,
            }
            if key in merged:
                existing = merged[key]["_per"]
                if existing is None:
                    merged[key]["_per"] = per_value
                elif per_value is not None:
                    merged[key]["_per"] = round8(existing + per_value)
                merged[key]["_how"] += f" + {how} (merged)"
            else:
                merged[key] = entry
                order.append(key)

    ingredients = []
    for key in order:
        e = merged[key]
        amount_key = "amountPerDrinker" if kind == "drink" else "amountPerPerson"
        ingredients.append({
            "amountPerPerson" if kind != "drink" else "amountPerDrinker": e["_per"],
            "foodId": e["foodId"], "foodName": e["foodName"], "unit": e["unit"],
        })
        amount_text = (
            "unknown quantity (null)"
            if e["_per"] is None
            else f"{e['_per']:g} {e['unit']}"
        )
        report.append(f"  FINAL {e['foodName']}: {amount_text} per person [{e['_how']}]")

    id_prefix = {"snack": "snack", "dinner": "abend",
                 "breakfast-basic": "frueh", "breakfast-main": "frueh",
                 "breakfast-addon": "frueh"}.get(kind, "drink")
    if kind == "drink" and not args.id:
        raise SystemExit("drink imports need an explicit --id (no numbering scheme)")
    existing_nums = [int(re.match(rf"{id_prefix}(\d+)$", r["id"]).group(1))
                     for r in recipes if re.match(rf"{id_prefix}\d+$", r["id"])]
    number = (max(existing_nums) + 1) if existing_nums else 1
    recipe_id = args.id or f"{id_prefix}{number}"
    if any(r["id"] == recipe_id for r in recipes):
        raise SystemExit(f"recipe id {recipe_id} already exists")
    # Seed convention: titles carry no meal prefix ("Abendessen 12: …");
    # the UI grouping headings already provide the category.
    title = args.title or name
    abstract = (node.get("abstract") or node.get("description") or "").strip()
    description = args.description or (re.split(r"(?<=[.!?])\s+", abstract)[0][:200] if abstract else None)
    instructions = None
    steps = []
    for section in node.get("recipeInstructions", []):
        for step in section.get("itemListElement", []):
            if step.get("text"):
                steps.append(step["text"].strip())
    if steps:
        instructions = "\n".join(f"{i}. {s}" for i, s in enumerate(steps, 1))

    recipe = {
        "countOnly": False, "description": description or None,
        "id": recipe_id, "ingredients": ingredients,
        "instructions": instructions, "kind": kind, "title": title,
    }
    if args.category:
        recipe["category"] = args.category
    if args.absolute:
        recipe["scaleWithPersons"] = False
    recipes.append(recipe)

    # Counts are derived from the arrays; printed for the report only.
    cards = [r for r in recipes if not r["countOnly"]]
    new_counts = {
        "foods": len(foods),
        "recipeCards": len(cards),
        "recipesIncludingPseudoItem": len(recipes),
        "recipeIngredientRows": sum(len(r["ingredients"]) for r in cards if r["kind"] != "drink"),
        "drinkIngredientRows": sum(len(r["ingredients"]) for r in cards if r["kind"] == "drink"),
        "shoppingItems": len(shopping),
        "beverageLines": sum(1 for s in shopping if s.get("beverage") is not None),
    }

    print(f"Recipe: {title}  (id={recipe_id}, kind={kind}, persons={persons}{', absolute' if args.absolute else ''}{', category=' + args.category if args.category else ''})")
    print(f"Source: {args.url}")
    print("\n".join(report))
    print(f"\nCounts after import: {new_counts}")
    if unmatched and not args.create_foods:
        print("\nUNMATCHED ingredients remain — add aliases to chefkoch-aliases.json and re-run.")
    if new_foods:
        print(f"Stub foods created (nutrition zeros, review needed): {[f['id'] for f in new_foods]}")

    if not args.apply:
        print("\nDry-run only — pass --apply to write.")
        return 1 if unmatched else 0
    if unmatched:
        print("\nRefusing to apply with unmatched/unconvertible ingredients.")
        return 1

    def dump(path: Path, data) -> None:
        path.write_text(json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")

    dump(seed / "foods.json", foods)
    dump(seed / "recipes.json", recipes)
    dump(seed / "shopping.json", shopping)
    if consolidated:
        print("Basis consolidation applied (see alias file basisConsolidations).")
    print("\nApplied. Now run: npm test && npm run build")
    return 0


if __name__ == "__main__":
    sys.exit(main())
