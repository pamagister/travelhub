#!/usr/bin/env python3
"""One-time Excel -> JSON seed import for TravelHub (Phase 1, P1-W02/P1-W03).

Reads the Excel meal-planning tool via zipfile + XML only (no openpyxl) and
writes deterministic JSON seed files:

    src/data/seed/foods.json          all Lebensmittel foods (deduplicated)
    src/data/seed/recipes.json        34 recipe cards + restaurantbesuch
    src/data/seed/shopping.json       150 Einkaufsliste master items with the
                                      24 Getraenke lines merged in
    src/data/seed/meta.json           source file, SHA-256, import date, counts
    src/data/seed/import-report.json  review report (counts, corrections,
                                      deviations, unmapped referenced names)

Usage:
    python3 scripts/import_excel.py [<xlsx> [<outdir>]] [--corrections FILE]

Defaults (relative to the repo root, i.e. the parent of this script's
directory): temp/Einkaufsliste Essenplanung.xlsx -> src/data/seed.

Contract highlights (docs/foundation_plan.md section 7):
- The Expedition sheet and its ex_* ranges are discarded completely (D7).
- Recipe ingredient amounts are per person, taken from the sheet's
  per-person column C of the ingredient block (NOT column B, which holds
  batch totals for basePersons on some cards). If C is missing, B/basePersons
  is used and the derivation is recorded in the report.
- Drink amounts are per drinker (column B of the Drinks cards).
- Name problems are never fixed by fuzzy matching. Resolution order is:
  exact food name -> explicit alias in scripts/corrections.json ->
  explicitly nutrition-less name in corrections.json -> unmapped (reported,
  import exits non-zero).
- Reruns are byte-identical for the same input file: ordering is stable,
  keys are sorted, and the import date comes from the xlsx file mtime.
"""

import argparse
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"m": MAIN_NS, "r": REL_NS}
REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = REPO_ROOT / "temp" / "Einkaufsliste Essenplanung.xlsx"
DEFAULT_OUTDIR = REPO_ROOT / "src" / "data" / "seed"
DEFAULT_CORRECTIONS = Path(__file__).resolve().parent / "corrections.json"


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def clean_number(value):
    """Normalize an Excel number for stable JSON output.

    Rounds to 10 decimal places (Excel cached values carry ~10 significant
    digits) and emits ints for integral values.
    """
    number = round(float(value), 10)
    return int(number) if float(number).is_integer() else number


def _transliterate(text):
    replacements = {
        "ä": "ae", "ö": "oe", "ü": "ue", "Ä": "ae", "Ö": "oe", "Ü": "ue",
        "ß": "ss",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    decomposed = unicodedata.normalize("NFKD", text)
    return decomposed.encode("ascii", "ignore").decode("ascii")


def slugify(name):
    slug = re.sub(r"[^a-z0-9]+", "-", _transliterate(name).lower()).strip("-")
    return slug or "item"


class SlugAssigner:
    """Assigns unique slugs in encounter order; collisions get -2, -3, ..."""

    def __init__(self):
        self._used = set()
        self.collisions = []

    def assign(self, base_name):
        base = slugify(base_name)
        slug = base
        suffix = 2
        while slug in self._used:
            slug = f"{base}-{suffix}"
            suffix += 1
        if slug != base:
            self.collisions.append({"name": base_name, "slug": slug})
        self._used.add(slug)
        return slug


def cell_ref(row, col):
    letters = ""
    while col > 0:
        col, rem = divmod(col - 1, 26)
        letters = chr(65 + rem) + letters
    return f"{letters}{row}"


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def as_clean_name(value):
    """Return the stripped string name, or None if not a non-empty string."""
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return None


# ---------------------------------------------------------------------------
# XLSX reader (stdlib zipfile + XML, cached values only)
# ---------------------------------------------------------------------------

class Workbook:
    def __init__(self, path):
        self.path = Path(path)
        archive = zipfile.ZipFile(self.path)
        self._archive = archive
        self._shared_strings = self._read_shared_strings(archive)
        self.sheet_targets = self._read_sheet_targets(archive)
        self.defined_names = self._read_defined_names(archive)
        self._sheets = {}

    @staticmethod
    def _read_shared_strings(archive):
        root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        strings = []
        for si in root.findall("m:si", NS):
            strings.append("".join(t.text or "" for t in si.iter(f"{{{MAIN_NS}}}t")))
        return strings

    @staticmethod
    def _read_sheet_targets(archive):
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        rels = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        rel_targets = {rel.get("Id"): rel.get("Target") for rel in rels}
        targets = {}
        for sheet in workbook.find("m:sheets", NS):
            rid = sheet.get(f"{{{REL_NS}}}id")
            target = rel_targets[rid]
            targets[sheet.get("name")] = (
                target if target.startswith("xl/") else f"xl/{target}"
            )
        return targets

    @staticmethod
    def _read_defined_names(archive):
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        defined = {}
        container = workbook.find("m:definedNames", NS)
        if container is not None:
            for item in container.findall("m:definedName", NS):
                defined[item.get("name")] = item.text
        return defined

    def sheet(self, name):
        """Return {cellRef: (cachedValue, formulaOrNone)} for a worksheet."""
        if name not in self._sheets:
            root = ET.fromstring(self._archive.read(self.sheet_targets[name]))
            cells = {}
            for cell in root.iter(f"{{{MAIN_NS}}}c"):
                ref = cell.get("r")
                cell_type = cell.get("t")
                value_el = cell.find("m:v", NS)
                inline_el = cell.find("m:is", NS)
                formula_el = cell.find("m:f", NS)
                value = None
                if cell_type == "s" and value_el is not None:
                    value = self._shared_strings[int(value_el.text)]
                elif cell_type == "inlineStr" and inline_el is not None:
                    value = "".join(
                        t.text or "" for t in inline_el.iter(f"{{{MAIN_NS}}}t")
                    )
                elif value_el is not None:
                    try:
                        value = float(value_el.text)
                    except (TypeError, ValueError):
                        value = value_el.text
                formula = formula_el.text if formula_el is not None else None
                cells[ref] = (value, formula)
            self._sheets[name] = cells
        return self._sheets[name]

    def get(self, sheet_name, ref):
        return self.sheet(sheet_name).get(ref, (None, None))[0]

    def max_row(self, sheet_name):
        rows = []
        for ref in self.sheet(sheet_name):
            match = re.match(r"[A-Z]+(\d+)$", ref)
            if match:
                rows.append(int(match.group(1)))
        return max(rows, default=0)


_REF_PATTERN = re.compile(
    r"^(?:'((?:[^']|'')+)'|([^!]+))!"
    r"\$?([A-Z]+)\$?(\d+)"
    r"(?::\$?([A-Z]+)\$?(\d+))?$"
)


def parse_ref(ref_text):
    """Parse 'Sheet'!$F$15:$G$19 -> (sheet, firstRow, lastRow) or None."""
    if not ref_text:
        return None
    match = _REF_PATTERN.match(ref_text.strip())
    if not match:
        return None
    sheet = (match.group(1) or match.group(2)).replace("''", "'")
    return sheet, int(match.group(4)), int(match.group(6) or match.group(4))


def col_number(letters):
    number = 0
    for char in letters:
        number = number * 26 + (ord(char) - 64)
    return number


# ---------------------------------------------------------------------------
# Importer
# ---------------------------------------------------------------------------

class Importer:
    def __init__(self, workbook, corrections):
        self.wb = workbook
        self.corrections = corrections
        self.deviations = []
        self.derived_amounts = []
        self.unit_basis_mismatches = []
        self.alias_applications = {}  # fromName -> {"to":..., "occurrences":n}
        self.nutrition_less_seen = {}  # name -> set(contexts)
        self.referenced = {}  # name -> set(contexts)
        self.duplicate_food_rows_removed = []

    # -- name resolution ----------------------------------------------------

    def note_reference(self, name, context):
        self.referenced.setdefault(name, set()).add(context)

    def resolve_food(self, name, context):
        """Return (foodOrNone, status) following the explicit resolution order."""
        self.note_reference(name, context)
        food = self.foods_by_name.get(name)
        if food is not None:
            return food, "exact"
        alias = self.corrections.get("foodNameAliases", {}).get(name)
        if alias is not None:
            canonical = self.foods_by_name.get(alias["canonicalFoodName"])
            if canonical is not None:
                entry = self.alias_applications.setdefault(
                    name, {"to": alias["canonicalFoodName"], "occurrences": 0}
                )
                entry["occurrences"] += 1
                return canonical, "alias"
            self.deviations.append(
                f"Alias for {name!r} points to missing food "
                f"{alias['canonicalFoodName']!r}."
            )
            return None, "alias-broken"
        if name in self.corrections.get("nutritionLessNames", {}):
            self.nutrition_less_seen.setdefault(name, set()).add(context)
            return None, "nutrition-less"
        return None, "unmapped"

    # -- foods ---------------------------------------------------------------

    def import_foods(self):
        sheet = "Lebensmittel"
        foods = []
        by_name = {}
        first_row_of = {}
        slugger = SlugAssigner()
        for row in range(2, self.wb.max_row(sheet) + 1):
            raw_name = self.wb.get(sheet, f"A{row}")
            name = as_clean_name(raw_name)
            if name is None:
                continue
            if raw_name != name:
                self.deviations.append(
                    f"Lebensmittel row {row}: name {raw_name!r} had surrounding "
                    f"whitespace; trimmed to {name!r}."
                )

            def num(col):
                value = self.wb.get(sheet, f"{col}{row}")
                return clean_number(value) if is_number(value) else None

            record = {
                "name": name,
                "basis": as_clean_name(self.wb.get(sheet, f"B{row}")),
                "gramsPerBasis": num("C"),
                "kcalPer100": num("D"),
                "fatPer100": num("E"),
                "carbsPer100": num("F"),
                "proteinPer100": num("G"),
                "fibrePer100": num("H"),
                "kjPerBasis": num("I"),
                "fatPerBasis": num("J"),
                "carbsPerBasis": num("K"),
                "proteinPerBasis": num("L"),
            }
            if name in by_name:
                identical = all(
                    record[key] == by_name[name][key]
                    for key in record
                    if key != "name"
                )
                self.duplicate_food_rows_removed.append(
                    {
                        "name": name,
                        "rows": [first_row_of[name], row],
                        "identical": identical,
                    }
                )
                if not identical:
                    self.deviations.append(
                        f"Lebensmittel duplicate {name!r} at rows "
                        f"{first_row_of[name]} and {row} has differing values; "
                        "kept the first occurrence."
                    )
                continue
            if record["basis"] is None or any(
                record[key] is None
                for key in (
                    "gramsPerBasis", "kcalPer100", "fatPer100", "carbsPer100",
                    "proteinPer100", "fibrePer100", "kjPerBasis",
                )
            ):
                self.deviations.append(
                    f"Lebensmittel row {row} ({name!r}) has missing "
                    "basis/nutrition values; imported with nulls."
                )
            record_with_id = {"id": slugger.assign(name), **record}
            # Field order in the dict does not matter (JSON keys are sorted),
            # but keep 'id' accessible for lookups.
            by_name[name] = record_with_id
            first_row_of[name] = row
            foods.append(record_with_id)
        self.foods = foods
        self.foods_by_name = by_name
        self.food_slug_collisions = slugger.collisions
        return foods

    # -- recipe cards (*_zutaten ranges on Fruehstueck/Snacks/Abendessen) ----

    def _card_header(self, sheet, ingredient_start):
        """Find the 'p.P.' header row above the ingredient block."""
        for row in range(ingredient_start - 1, max(0, ingredient_start - 12), -1):
            if self.wb.get(sheet, f"C{row}") == "p.P.":
                base = self.wb.get(sheet, f"B{row}")
                return row, clean_number(base) if is_number(base) else None
        return None, None

    def _card_title_and_texts(self, sheet, header_row):
        """Title is the nearest non-empty A cell above the header; the B texts
        between title and header become description (first) and instructions
        (the rest, joined)."""
        title = None
        title_row = None
        for row in range(header_row - 1, max(0, header_row - 12), -1):
            candidate = as_clean_name(self.wb.get(sheet, f"A{row}"))
            if candidate:
                title, title_row = candidate, row
                break
        texts = []
        if title_row is not None:
            for row in range(title_row + 1, header_row):
                text = self.wb.get(sheet, f"B{row}")
                if isinstance(text, str) and text.strip():
                    texts.append(text.strip())
        description = texts[0] if texts else None
        instructions = "\n\n".join(texts[1:]) if len(texts) > 1 else None
        return title, description, instructions

    def import_card_recipes(self):
        recipes = []
        discarded_expedition = []
        row_counts = {}
        pattern = re.compile(r"^(früh|snack|abend)(\d+)_zutaten$")
        ranges = []
        for defined_name, ref_text in self.wb.defined_names.items():
            if not defined_name.endswith("_zutaten"):
                continue
            parsed = parse_ref(ref_text)
            if parsed is None:
                self.deviations.append(
                    f"Defined name {defined_name!r} has unparsable ref "
                    f"{ref_text!r}; skipped."
                )
                continue
            sheet, first_row, last_row = parsed
            if defined_name.startswith("ex_") or sheet == "Expedition":
                discarded_expedition.append(defined_name)
                continue
            match = pattern.match(defined_name)
            if not match:
                self.deviations.append(
                    f"Defined name {defined_name!r} on sheet {sheet!r} is not "
                    "a recognised recipe range; skipped."
                )
                continue
            ranges.append(
                (match.group(1), int(match.group(2)), defined_name, sheet,
                 first_row, last_row)
            )
        group_order = {"früh": 0, "snack": 1, "abend": 2}
        ranges.sort(key=lambda item: (group_order[item[0]], item[1]))
        self.discarded_expedition_ranges = sorted(discarded_expedition)

        for prefix, index, defined_name, sheet, first_row, last_row in ranges:
            header_row, base_persons = self._card_header(sheet, first_row)
            if header_row is None:
                self.deviations.append(
                    f"{defined_name}: no 'p.P.' header row found above row "
                    f"{first_row} on {sheet}; basePersons is null."
                )
            title, description, instructions = self._card_title_and_texts(
                sheet, header_row or first_row
            )
            if prefix == "früh":
                kind = (
                    "breakfast-basic" if index == 1
                    else "breakfast-main" if index in (2, 3)
                    else "breakfast-addon"
                )
            elif prefix == "snack":
                kind = "snack"
            else:
                kind = "dinner"
            recipe_id = slugify(f"{prefix}{index}")
            ingredients = []
            for row in range(first_row, last_row + 1):
                food_name = as_clean_name(self.wb.get(sheet, f"F{row}"))
                if food_name is None:
                    continue
                context = f"recipe:{recipe_id}"
                food, status = self.resolve_food(food_name, context)
                batch_amount = self.wb.get(sheet, f"B{row}")
                per_person = self.wb.get(sheet, f"C{row}")
                if is_number(per_person):
                    amount = clean_number(per_person)
                elif is_number(batch_amount) and is_number(base_persons) and base_persons:
                    amount = clean_number(batch_amount / base_persons)
                    self.derived_amounts.append(
                        {"recipe": recipe_id, "food": food_name,
                         "from": "batch/basePersons"}
                    )
                else:
                    amount = None
                    self.deviations.append(
                        f"{defined_name} row {row} ({food_name!r}) has neither "
                        "per-person (C) nor batch (B) amount."
                    )
                unit = as_clean_name(self.wb.get(sheet, f"E{row}"))
                if food is not None and unit is not None and food["basis"] != unit:
                    self.unit_basis_mismatches.append(
                        {"recipe": recipe_id, "food": food_name,
                         "unit": unit, "foodBasis": food["basis"]}
                    )
                ingredient = {
                    "foodName": food_name,
                    "foodId": food["id"] if food else None,
                    "amountPerPerson": amount,
                    "unit": unit,
                    "basis": food["basis"] if food else None,
                }
                ingredients.append(ingredient)
            recipes.append(
                {
                    "id": recipe_id,
                    "kind": kind,
                    "title": title,
                    "description": description,
                    "instructions": instructions,
                    "basePersons": base_persons,
                    "countOnly": False,
                    "ingredients": ingredients,
                }
            )
            row_counts[recipe_id] = len(ingredients)
        self.card_row_counts = row_counts
        return recipes

    # -- restaurantbesuch pseudo-item ----------------------------------------

    def import_restaurantbesuch(self):
        sheet = "Abendessen"
        title = None
        for row in range(1, 25):
            if as_clean_name(self.wb.get(sheet, f"C{row}")) == "Restaurantbesuch":
                title = "Restaurantbesuch"
                break
        if title is None:
            self.deviations.append(
                "Abendessen selection list has no 'Restaurantbesuch' row; "
                "pseudo-recipe emitted with the plan's canonical title anyway."
            )
            title = "Restaurantbesuch"
        return {
            "id": "restaurantbesuch",
            "kind": "dinner",
            "title": title,
            "description": None,
            "instructions": None,
            "basePersons": None,
            "countOnly": True,
            "ingredients": [],
        }

    # -- drinks ---------------------------------------------------------------

    def import_drinks(self):
        sheet = "Drinks"
        # Selection titles in C3..C8 (plan section 7: 6 drink cards).
        titles = []
        row = 3
        while True:
            title = as_clean_name(self.wb.get(sheet, f"C{row}"))
            count = self.wb.get(sheet, f"B{row}")
            if title is None:
                break
            titles.append(title)
            row += 1
            if count is not None and not is_number(count) and row > 8:
                break
        title_rows = {}
        for check_row in range(1, self.wb.max_row(sheet) + 1):
            value = as_clean_name(self.wb.get(sheet, f"A{check_row}"))
            if value in titles and value not in title_rows:
                title_rows[value] = check_row
        aggregation_row = None
        for check_row in range(1, self.wb.max_row(sheet) + 1):
            if as_clean_name(self.wb.get(sheet, f"A{check_row}")) == "Drinks-Berechnung":
                aggregation_row = check_row
                break
        ordered_titles = sorted(title_rows.items(), key=lambda kv: kv[1])
        recipes = []
        self.drink_rows_skipped_without_amount = []
        for position, (title, title_row) in enumerate(ordered_titles):
            next_title_row = (
                ordered_titles[position + 1][1]
                if position + 1 < len(ordered_titles)
                else (aggregation_row or self.wb.max_row(sheet) + 1)
            )
            # Description: first non-empty B text below the title (the drinks
            # cards store description + instructions in a single B cell).
            description = None
            header_row = None
            for scan_row in range(title_row + 1, next_title_row):
                if description is None:
                    text = self.wb.get(sheet, f"B{scan_row}")
                    if isinstance(text, str) and text.strip():
                        description = text.strip()
                if self.wb.get(sheet, f"B{scan_row}") == "pro Pers.":
                    header_row = scan_row
                    break
            recipe_id = slugify(title)
            ingredients = []
            start = (header_row + 1) if header_row else title_row + 1
            for scan_row in range(start, next_title_row):
                food_name = as_clean_name(self.wb.get(sheet, f"F{scan_row}"))
                if food_name is None:
                    continue
                amount = self.wb.get(sheet, f"B{scan_row}")
                if not is_number(amount):
                    # e.g. 'Eis' rows without an amount: not ingredient rows.
                    self.drink_rows_skipped_without_amount.append(
                        {"drink": recipe_id, "food": food_name, "row": scan_row}
                    )
                    continue
                food, _status = self.resolve_food(food_name, f"drink:{recipe_id}")
                unit = as_clean_name(self.wb.get(sheet, f"E{scan_row}"))
                if food is not None and unit is not None and food["basis"] != unit:
                    self.unit_basis_mismatches.append(
                        {"recipe": recipe_id, "food": food_name,
                         "unit": unit, "foodBasis": food["basis"]}
                    )
                ingredients.append(
                    {
                        "foodName": food_name,
                        "foodId": food["id"] if food else None,
                        "amountPerDrinker": clean_number(amount),
                        "unit": unit,
                        "basis": food["basis"] if food else None,
                    }
                )
            recipes.append(
                {
                    "id": recipe_id,
                    "kind": "drink",
                    "title": title,
                    "description": description,
                    "instructions": None,
                    "basePersons": None,
                    "countOnly": False,
                    "ingredients": ingredients,
                }
            )
        return recipes

    # -- beverages (Getraenke sheet, 4 input kinds) ---------------------------

    BEVERAGE_SECTIONS = (
        ("Getränke-Grundversorgung", "basicPerPersonDay"),
        ("Alkoholika-Grundversorgung", "basicPerDrinkerDay"),
        ("Getränke allgemein", "absoluteLitres"),
        ("Kleine Snacks", "absoluteUnits"),
    )

    def import_beverages(self):
        sheet = "Getränke"
        beverages = {}  # name -> definition (+ sheet row for the report)
        current_kind = None
        for row in range(1, self.wb.max_row(sheet) + 1):
            section_title = as_clean_name(self.wb.get(sheet, f"A{row}"))
            if section_title:
                for prefix, kind in self.BEVERAGE_SECTIONS:
                    if section_title.startswith(prefix):
                        current_kind = kind
                        break
            name = as_clean_name(self.wb.get(sheet, f"F{row}"))
            if name is None or current_kind is None:
                continue
            input_value = self.wb.get(sheet, f"B{row}")
            total_ml_or_g = self.wb.get(sheet, f"D{row}")
            unit_label = None
            grams_per_unit = None
            if current_kind in ("absoluteLitres", "absoluteUnits"):
                raw_label = as_clean_name(self.wb.get(sheet, f"C{row}"))
                if raw_label == "=":
                    # Excel marks direct gram inputs with '=' in column C
                    # (B and D are both grams). Stored as 'g'.
                    unit_label = "g"
                    self.deviations.append(
                        f"Getränke row {row} ({name!r}): unit label '=' "
                        "interpreted as 'g' (direct gram input)."
                    )
                else:
                    unit_label = raw_label
            if current_kind == "absoluteUnits":
                if is_number(input_value) and input_value > 0 and is_number(total_ml_or_g):
                    grams_per_unit = clean_number(total_ml_or_g / input_value)
                else:
                    self.deviations.append(
                        f"Getränke row {row} ({name!r}): cannot derive "
                        "gramsPerUnit from input/total columns."
                    )
            self.note_reference(name, "beverage")
            if name in beverages:
                self.deviations.append(
                    f"Getränke row {row}: duplicate beverage line {name!r} "
                    "ignored (first occurrence kept)."
                )
                continue
            beverages[name] = {
                "kind": current_kind,
                "defaultValue": clean_number(input_value) if is_number(input_value) else None,
                "unitLabel": unit_label,
                "gramsPerUnit": grams_per_unit,
                "_row": row,
            }
        self.beverages_by_name = beverages
        return beverages

    # -- shopping master (Einkaufsliste) --------------------------------------

    def import_shopping(self):
        sheet = "Einkaufsliste"
        items = []
        slugger = SlugAssigner()
        category = None
        for row in range(2, self.wb.max_row(sheet) + 1):
            name = as_clean_name(self.wb.get(sheet, f"B{row}"))
            if name is None:
                header = as_clean_name(self.wb.get(sheet, f"A{row}"))
                if header:
                    category = header
                continue
            context = "shopping"
            food, status = self.resolve_food(name, context)
            basis = as_clean_name(self.wb.get(sheet, f"J{row}"))
            if basis is None and food is not None:
                basis = food["basis"]
            if basis is None:
                fallback = self.corrections.get("nutritionLessNames", {}).get(name, {})
                basis = fallback.get("basis")
            if basis is None:
                self.deviations.append(
                    f"Einkaufsliste row {row} ({name!r}) has no basis in "
                    "column J, no food, and no corrections basis."
                )
            nutrition_less_basis = self.corrections.get("nutritionLessNames", {}).get(name, {}).get("basis")
            if (
                nutrition_less_basis is not None
                and basis is not None
                and nutrition_less_basis != basis
            ):
                self.deviations.append(
                    f"Einkaufsliste row {row} ({name!r}): corrections basis "
                    f"{nutrition_less_basis!r} differs from sheet basis "
                    f"{basis!r}; sheet value kept."
                )
            pack_label_raw = self.wb.get(sheet, f"G{row}")
            pack_label = as_clean_name(pack_label_raw)
            if pack_label is None and pack_label_raw is not None:
                self.deviations.append(
                    f"Einkaufsliste row {row} ({name!r}): pack label column G "
                    f"holds {pack_label_raw!r} instead of text; stored as null."
                )
            kaufen_als = self.wb.get(sheet, f"H{row}")
            if is_number(kaufen_als):
                # 'kaufen als' is kg/L for g/ml items, piece count otherwise.
                pack_size = clean_number(kaufen_als * 1000) if basis in ("g", "ml") else clean_number(kaufen_als)
            else:
                pack_size = None
            price = self.wb.get(sheet, f"M{row}")
            price_per_pack = clean_number(price) if is_number(price) else None

            beverage = self.beverages_by_name.get(name)
            beverage_field = None
            if beverage is not None:
                beverage_field = {
                    "kind": beverage["kind"],
                    "defaultValue": beverage["defaultValue"],
                    "unitLabel": beverage["unitLabel"],
                    "gramsPerUnit": beverage["gramsPerUnit"],
                }
            items.append(
                {
                    "id": slugger.assign(name),
                    "name": name,
                    "category": category,
                    "basis": basis,
                    "packSize": pack_size,
                    "packLabel": pack_label,
                    "pricePerPack": price_per_pack,
                    "foodId": food["id"] if food else None,
                    "beverage": beverage_field,
                    "_row": row,
                    "_foodStatus": status,
                }
            )
        # Beverage lines without a shopping item would break the merged item
        # space; report them instead of silently dropping them.
        shopping_names = {item["name"] for item in items}
        for name, beverage in self.beverages_by_name.items():
            if name not in shopping_names:
                self.deviations.append(
                    f"Beverage line {name!r} (Getränke row {beverage['_row']}) "
                    "has no Einkaufsliste shopping item; not merged."
                )
        self.shopping_slug_collisions = slugger.collisions
        return items

    # -- assemble -------------------------------------------------------------

    def run(self):
        self.import_foods()
        card_recipes = self.import_card_recipes()
        restaurant = self.import_restaurantbesuch()
        drinks = self.import_drinks()
        self.import_beverages()
        shopping_raw = self.import_shopping()

        recipes = card_recipes + [restaurant] + drinks
        shopping = [
            {key: value for key, value in item.items() if not key.startswith("_")}
            for item in shopping_raw
        ]

        # Corrections bookkeeping: entries never encountered are deviations.
        used_aliases = set(self.alias_applications)
        for from_name in self.corrections.get("foodNameAliases", {}):
            if from_name not in used_aliases:
                self.deviations.append(
                    f"Corrections alias {from_name!r} was never needed."
                )
        for name in self.corrections.get("nutritionLessNames", {}):
            if name not in self.nutrition_less_seen:
                self.deviations.append(
                    f"Corrections nutrition-less entry {name!r} was never encountered."
                )
        for name in self.corrections.get("duplicateFoodRows", {}):
            if not any(d["name"] == name for d in self.duplicate_food_rows_removed):
                self.deviations.append(
                    f"Corrections duplicate-food entry {name!r} was not encountered."
                )

        # Referenced-name resolution summary (acceptance: 0 unmapped).
        unmapped = []
        mapped = []
        nutrition_less = []
        for name in sorted(self.referenced):
            if name in self.foods_by_name or name in self.alias_applications:
                mapped.append(name)
            elif name in self.corrections.get("nutritionLessNames", {}):
                nutrition_less.append(name)
            else:
                unmapped.append(name)

        corrections_applied = []
        for from_name in sorted(self.alias_applications):
            entry = self.alias_applications[from_name]
            corrections_applied.append(
                {
                    "type": "foodNameAlias",
                    "from": from_name,
                    "to": entry["to"],
                    "occurrences": entry["occurrences"],
                }
            )
        for name in sorted(self.nutrition_less_seen):
            corrections_applied.append(
                {
                    "type": "nutritionLess",
                    "name": name,
                    "contexts": sorted(self.nutrition_less_seen[name]),
                }
            )
        for dup in self.duplicate_food_rows_removed:
            corrections_applied.append(
                {
                    "type": "duplicateFoodRowRemoved",
                    "name": dup["name"],
                    "rows": dup["rows"],
                    "identical": dup["identical"],
                }
            )

        counts = {
            "foods": len(self.foods),
            "foodRowsInSheet": len(self.foods) + len(self.duplicate_food_rows_removed),
            "recipeCards": sum(1 for r in recipes if not r["countOnly"]),
            "recipesIncludingPseudoItem": len(recipes),
            "drinkCards": len(drinks),
            "recipeIngredientRows": sum(
                len(r["ingredients"]) for r in card_recipes
            ),
            "drinkIngredientRows": sum(len(r["ingredients"]) for r in drinks),
            "shoppingItems": len(shopping),
            "beverageLines": sum(1 for i in shopping if i["beverage"] is not None),
            "referencedNamesDistinct": len(self.referenced),
            "referencedNamesMapped": len(mapped),
            "referencedNamesNutritionLess": len(nutrition_less),
            "referencedNamesUnmapped": len(unmapped),
        }

        checksum = hashlib.sha256(self.wb.path.read_bytes()).hexdigest()
        import_date = datetime.fromtimestamp(
            self.wb.path.stat().st_mtime, tz=timezone.utc
        ).date().isoformat()
        meta = {
            "sourceFile": self.wb.path.name,
            "sourceSha256": checksum,
            "importDate": import_date,
            "schemaVersion": 1,
            "correctionsApplied": corrections_applied,
            "counts": counts,
        }

        report = {
            "sourceFile": self.wb.path.name,
            "sourceSha256": checksum,
            "importDate": import_date,
            "counts": counts,
            "referencedNames": {
                "distinct": len(self.referenced),
                "mapped": mapped,
                "nutritionLess": nutrition_less,
                "unmapped": unmapped,
            },
            "correctionsApplied": corrections_applied,
            "deviations": self.deviations,
            "discardedExpeditionRanges": self.discarded_expedition_ranges,
            "duplicateFoodRowsRemoved": self.duplicate_food_rows_removed,
            "foodSlugCollisions": self.food_slug_collisions,
            "shoppingSlugCollisions": self.shopping_slug_collisions,
            "amountsDerivedFromBatch": self.derived_amounts,
            "unitBasisMismatches": self.unit_basis_mismatches,
            "recipes": [
                {
                    "id": r["id"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "basePersons": r["basePersons"],
                    "ingredientRows": len(r["ingredients"]),
                }
                for r in recipes
            ],
            "drinkRowsSkippedWithoutAmount": self.drink_rows_skipped_without_amount,
            "beverages": [
                {
                    "name": name,
                    "kind": data["kind"],
                    "row": data["_row"],
                    "defaultValue": data["defaultValue"],
                    "unitLabel": data["unitLabel"],
                    "gramsPerUnit": data["gramsPerUnit"],
                }
                for name, data in sorted(
                    self.beverages_by_name.items(), key=lambda kv: kv[1]["_row"]
                )
            ],
            "shoppingWithoutPackSize": [
                i["name"] for i in shopping if i["packSize"] is None
            ],
            "shoppingWithoutPricePerPack": [
                i["name"] for i in shopping if i["pricePerPack"] is None
            ],
        }
        return {
            "foods": self.foods,
            "recipes": recipes,
            "shopping": shopping,
            "meta": meta,
            "report": report,
            "unmapped": unmapped,
        }


def write_json(path, payload):
    text = json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True)
    path.write_text(text + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Import the Excel meal-planning catalog into JSON seed files."
    )
    parser.add_argument(
        "xlsx", nargs="?", default=str(DEFAULT_XLSX),
        help=f"Source .xlsx (default: {DEFAULT_XLSX})",
    )
    parser.add_argument(
        "outdir", nargs="?", default=str(DEFAULT_OUTDIR),
        help=f"Output directory for seed JSON (default: {DEFAULT_OUTDIR})",
    )
    parser.add_argument(
        "--corrections", default=str(DEFAULT_CORRECTIONS),
        help=f"Corrections JSON file (default: {DEFAULT_CORRECTIONS})",
    )
    args = parser.parse_args(argv)

    xlsx_path = Path(args.xlsx)
    outdir = Path(args.outdir)
    corrections_path = Path(args.corrections)
    if not xlsx_path.is_file():
        print(f"error: source workbook not found: {xlsx_path}", file=sys.stderr)
        return 2
    corrections = json.loads(corrections_path.read_text(encoding="utf-8"))

    workbook = Workbook(xlsx_path)
    result = Importer(workbook, corrections).run()

    outdir.mkdir(parents=True, exist_ok=True)
    write_json(outdir / "foods.json", result["foods"])
    write_json(outdir / "recipes.json", result["recipes"])
    write_json(outdir / "shopping.json", result["shopping"])
    write_json(outdir / "meta.json", result["meta"])
    write_json(outdir / "import-report.json", result["report"])

    counts = result["report"]["counts"]
    print(f"source: {xlsx_path}")
    print(f"foods: {counts['foods']} (sheet rows: {counts['foodRowsInSheet']})")
    print(
        f"recipes: {counts['recipeCards']} cards + restaurantbesuch "
        f"({counts['recipesIncludingPseudoItem']} entries)"
    )
    print(
        f"ingredient rows: recipes={counts['recipeIngredientRows']}, "
        f"drinks={counts['drinkIngredientRows']}"
    )
    print(
        f"shopping items: {counts['shoppingItems']}, "
        f"beverage lines merged: {counts['beverageLines']}"
    )
    print(
        f"referenced names: {counts['referencedNamesDistinct']} distinct, "
        f"mapped={counts['referencedNamesMapped']}, "
        f"nutrition-less={counts['referencedNamesNutritionLess']}, "
        f"unmapped={counts['referencedNamesUnmapped']}"
    )
    print(f"deviations: {len(result['report']['deviations'])}")
    for item in result["report"]["deviations"]:
        print(f"  - {item}")
    print(f"seed written to: {outdir}")
    if result["unmapped"]:
        print(
            "error: unmapped referenced names remain: "
            + ", ".join(result["unmapped"]),
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
