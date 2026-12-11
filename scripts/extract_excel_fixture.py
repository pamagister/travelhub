#!/usr/bin/env python3
"""Extract the golden Excel fixture for the calc engine (Phase 2, P2-W04).

Reads the saved state of the Excel planning tool via zipfile + XML only
(no openpyxl), reusing the parsing approach of scripts/import_excel.py,
and writes a deterministic JSON fixture consumed by the Vitest golden
tests (src/calc/golden.test.ts):

    src/calc/fixtures/excel-expected.json

Contents:
- fixture inputs actually saved in the workbook: personen/tage/
  antialkoholiker (Willkommen), the Frühstück/Snacks/Abendessen counts,
  the Drinks rounds and the Getränke beverage input values;
- per-shopping-item expected basis totals and pack counts ("kaufen als"
  results) from the Einkaufsliste sheet's cached values, plus display
  amounts, line prices and line energy for context;
- headline expected values (total price, total kJ, kJ/person/day,
  ex-drinks kJ/person/day, total weight), each recorded with the Excel
  cell and formula it came from;
- the representative/resolved sheet formulas and the shared-formula
  masters of the Einkaufsliste/Getränke/Drinks sheets, so every
  deviation of the clean calc logic from Excel can be justified from
  the fixture alone (see "notes").

Shared formulas: the workbook stores most repeated formulas as shared
formulas (a master cell plus empty follower cells). This reader
resolves followers by translating the master's relative references,
the same way Excel/LibreOffice display them.

Usage:
    python3 scripts/extract_excel_fixture.py [<xlsx> [<out-json>]]

Defaults (repo-relative): temp/Einkaufsliste Essenplanung.xlsx ->
src/calc/fixtures/excel-expected.json. Reruns are byte-identical for
the same input file (sorted keys, stable ordering, no timestamps;
the source SHA-256 is recorded instead).

Seed ids (recipes/shopping) are resolved through the committed seed
JSON under src/data/seed/ so the fixture keys match the calc inputs.
"""

import argparse
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"m": MAIN_NS, "r": REL_NS}
REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = REPO_ROOT / "temp" / "Einkaufsliste Essenplanung.xlsx"
DEFAULT_OUT = REPO_ROOT / "src" / "calc" / "fixtures" / "excel-expected.json"
SEED_DIR = REPO_ROOT / "src" / "data" / "seed"


# ---------------------------------------------------------------------------
# Small helpers (same conventions as scripts/import_excel.py)
# ---------------------------------------------------------------------------

def clean_number(value):
    """Normalize an Excel number for stable JSON output (10 decimal places)."""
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


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def as_clean_name(value):
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return None


def col_number(letters):
    number = 0
    for char in letters:
        number = number * 26 + (ord(char) - 64)
    return number


def col_letters(number):
    letters = ""
    while number > 0:
        number, rem = divmod(number - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


def split_ref(ref):
    match = re.match(r"^(\$?)([A-Z]+)(\$?)(\d+)$", ref)
    if not match:
        raise ValueError(f"not a cell reference: {ref!r}")
    return (
        match.group(1) == "$",
        col_number(match.group(2)),
        match.group(3) == "$",
        int(match.group(4)),
    )


# ---------------------------------------------------------------------------
# Shared-formula translation
# ---------------------------------------------------------------------------

_CELL_REF_RE = re.compile(r"(?<![\w.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w])")


def _translate_segment(segment, d_row, d_col):
    def replace(match):
        col_abs = match.group(1) == "$"
        row_abs = match.group(3) == "$"
        col = col_number(match.group(2))
        row = int(match.group(4))
        if not col_abs:
            col += d_col
        if not row_abs:
            row += d_row
        if col < 1 or row < 1:
            return match.group(0)
        return (
            f"{'$' if col_abs else ''}{col_letters(col)}"
            f"{'$' if row_abs else ''}{row}"
        )

    return _CELL_REF_RE.sub(replace, segment)


def translate_formula(formula, master_ref, follower_ref):
    """Shift relative references of a shared-formula master to a follower.

    String literals (double-quoted, with "" as escaped quote) are left
    untouched. Defined names (lowercase, or containing non-ASCII letters)
    cannot match the cell-reference pattern because of the lookbehind.
    """
    _, master_col, _, master_row = split_ref(master_ref)
    _, follower_col, _, follower_row = split_ref(follower_ref)
    d_row = follower_row - master_row
    d_col = follower_col - master_col
    if d_row == 0 and d_col == 0:
        return formula
    out = []
    segment_start = 0
    index = 0
    in_string = False
    while index < len(formula):
        char = formula[index]
        if in_string:
            if char == '"':
                if index + 1 < len(formula) and formula[index + 1] == '"':
                    index += 2
                    continue
                out.append(formula[segment_start:index + 1])
                segment_start = index + 1
                in_string = False
            index += 1
        else:
            if char == '"':
                out.append(
                    _translate_segment(formula[segment_start:index], d_row, d_col)
                )
                segment_start = index
                in_string = True
            index += 1
    tail = formula[segment_start:]
    out.append(tail if in_string else _translate_segment(tail, d_row, d_col))
    return "".join(out)


# ---------------------------------------------------------------------------
# XLSX reader (stdlib zipfile + XML, cached values + resolved formulas)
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
        self.shared_masters = {}  # sheet -> [{si, masterCell, range, formula}]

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
        """Return {cellRef: (cachedValue, resolvedFormulaOrNone)} for a sheet."""
        if name not in self._sheets:
            root = ET.fromstring(self._archive.read(self.sheet_targets[name]))
            masters = {}  # si -> (masterRef, formula, range)
            raw = []  # (ref, value, formulaInfo)
            for cell in root.iter(f"{{{MAIN_NS}}}c"):
                ref = cell.get("r")
                cell_type = cell.get("t")
                value_el = cell.find("m:v", NS)
                inline_el = cell.find("m:is", NS)
                formula_el = cell.find("m:f", NS)
                value = None
                if cell_type == "s" and value_el is not None and value_el.text is not None:
                    value = self._shared_strings[int(value_el.text)]
                elif cell_type == "inlineStr" and inline_el is not None:
                    value = "".join(
                        t.text or "" for t in inline_el.iter(f"{{{MAIN_NS}}}t")
                    )
                elif value_el is not None and value_el.text is not None:
                    try:
                        value = float(value_el.text)
                    except ValueError:
                        value = value_el.text
                formula_info = None
                if formula_el is not None:
                    formula_info = (
                        formula_el.get("t"),
                        formula_el.get("si"),
                        formula_el.get("ref"),
                        formula_el.text,
                    )
                    if (
                        formula_info[0] == "shared"
                        and formula_info[3] is not None
                        and formula_info[2] is not None
                    ):
                        masters[formula_info[1]] = (
                            ref,
                            formula_info[3],
                            formula_info[2],
                        )
                raw.append((ref, value, formula_info))
            cells = {}
            for ref, value, formula_info in raw:
                formula = None
                if formula_info is not None:
                    f_type, si, _f_ref, f_text = formula_info
                    if f_type == "shared" and f_text is None:
                        master = masters.get(si)
                        if master is not None:
                            formula = translate_formula(f_text or master[1], master[0], ref)
                    else:
                        formula = f_text
                cells[ref] = (value, formula)
            self._sheets[name] = cells
            self.shared_masters[name] = [
                {
                    "si": int(si),
                    "masterCell": master_ref,
                    "range": ref_range,
                    "formula": formula,
                }
                for si, (master_ref, formula, ref_range) in sorted(
                    masters.items(), key=lambda item: int(item[0])
                )
            ]
        return self._sheets[name]

    def get(self, sheet_name, ref):
        return self.sheet(sheet_name).get(ref, (None, None))[0]

    def get_formula(self, sheet_name, ref):
        return self.sheet(sheet_name).get(ref, (None, None))[1]

    def max_row(self, sheet_name):
        rows = []
        for ref in self.sheet(sheet_name):
            match = re.match(r"[A-Z]+(\d+)$", ref)
            if match:
                rows.append(int(match.group(1)))
        return max(rows, default=0)


def parse_defined_ref(ref_text):
    """Parse Willkommen!$B$3 -> ('Willkommen', 'B3'), or None."""
    if not ref_text:
        return None
    match = re.match(
        r"^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)$", ref_text.strip()
    )
    if not match:
        return None
    sheet = (match.group(1) or match.group(2)).replace("''", "'")
    return sheet, f"{match.group(3)}{match.group(4)}"


def num_or_zero(value):
    return clean_number(value) if is_number(value) else 0


# ---------------------------------------------------------------------------
# Fixture extraction
# ---------------------------------------------------------------------------

# Representative cells whose resolved formulas and cached values are
# recorded under "headline"/"formulas" (see docs/foundation_plan.md s7).
HEADLINE_CELLS = [
    ("Einkaufsliste", "L1"),
    ("Einkaufsliste", "N1"),
    ("Willkommen", "C17"),
    ("Willkommen", "C20"),
    ("Willkommen", "C23"),
    ("Willkommen", "C26"),
    ("Willkommen", "C29"),
    ("Willkommen", "C32"),
    ("Willkommen", "C35"),
    ("Willkommen", "C38"),
    ("Willkommen", "C41"),
    ("Willkommen", "C47"),
    ("Willkommen", "C50"),
    ("Willkommen", "C53"),
    ("Willkommen", "C56"),
    ("Willkommen", "C61"),
    ("Willkommen", "C64"),
]

FORMULA_CELLS = [
    ("Einkaufsliste", "C3"),
    ("Einkaufsliste", "D3"),
    ("Einkaufsliste", "F3"),
    ("Einkaufsliste", "G3"),
    ("Einkaufsliste", "I3"),
    ("Einkaufsliste", "I4"),
    ("Einkaufsliste", "J3"),
    ("Einkaufsliste", "K3"),
    ("Einkaufsliste", "L3"),
    ("Einkaufsliste", "N3"),
    ("Einkaufsliste", "N70"),
    ("Einkaufsliste", "O3"),
    ("Einkaufsliste", "P3"),
    ("Einkaufsliste", "Q3"),
    ("Einkaufsliste", "AS3"),
    ("Getränke", "D5"),
    ("Getränke", "D17"),
    ("Getränke", "D28"),
    ("Getränke", "D48"),
    ("Getränke", "D54"),
    ("Drinks", "C128"),
    ("Drinks", "D141"),
    ("Lebensmittel", "I2"),
]

BEVERAGE_SECTIONS = (
    "Getränke-Grundversorgung",
    "Alkoholika-Grundversorgung",
    "Getränke allgemein",
    "Kleine Snacks",
)

NOTES = [
    "Shared formulas: most repeated Einkaufsliste formulas are stored as "
    "shared formulas (master + followers). Masters: C3:C176 display amount, "
    "D3:D176 display unit, F3:F176 packs, L3:L197 line energy (K*I/100), "
    "I4:I176 total basis SUM(O:AR), N3:N68 and N70:N176 line price. The "
    "reader resolves followers by translating relative references; the "
    "masters are recorded under sharedFormulaMasters.",
    "Einkaufsliste I3 (Stilles Wasser) is SUM(O3:AZ3) and therefore also "
    "sums the Expedition columns AS:AU, while I4:I176 use SUM(O:AR). The "
    "saved Expedition counts are all 0, so this has no numeric effect on "
    "the fixture; the clean calc has no Expedition at all (D7).",
    "Einkaufsliste N69 (Pesto) has no formula: the price shared groups "
    "N3:N68 and N70:N176 leave row 69 out, and the cell holds a stale "
    "hardcoded 3.0 although packs (F69) are 0. Excel's total price "
    "therefore includes 3 EUR for an item that is not bought. Clean line "
    "price is 0 (item hidden).",
    "Non-Food rows 178-193 (Einkaufsliste): column I holds a hardcoded 1 "
    "per item (no SUM(O:AM) formula as in header row 177, whose range "
    "also ends at AM instead of AR); C/F/N are shared followers driven by "
    "that 1. No recipe or beverage feeds these items, so the clean calc "
    "(plan section 8: totals are recipe + beverage contributions, total-0 "
    "items hidden) reports 0/hidden for all 16 Non-Food items. Excel "
    "total price includes their 41 EUR; clean total price does not.",
    "Joghurt: the Snack 5 ingredient row (Snacks!F101) has no G value "
    "(the =D101 copy is missing), so the Einkaufsliste VLOOKUP on "
    "snack5_zutaten (F:G) finds no amount and contributes 0 for Joghurt. "
    "The clean calc uses the recipe card amount (22.22222222 g/person), "
    "giving +200 g Joghurt and +550.6144 kJ vs Excel.",
    "Loose goods (packSize null, H empty): Excel packs F = display "
    "amount C and pack label G = display unit D; line price uses the "
    "display amount (kg/L ceiled to 0.1 above 999 g/ml, otherwise "
    "g/ml / 1000) times column M. The clean calc sets packs = null for "
    "these items (pairs with the display amount) and prices the "
    "displayed buy amount the same way, so line prices match Excel.",
    "Willkommen C35 total weight: ROUNDUP(1.1*SUM(Einkaufsliste!I3:I176)"
    "/1000,0) - a 1.1 factor on a range that also counts every "
    "Stück/Dosen as 1 (gram). Overlapping sub-weights: C38 uses "
    "1.05*SUM(I3:I27), C41 uses 1.05*SUM(I3:I4). The clean calc sums "
    "g/ml at /1000 and Stück/Dosen via gramsPerBasis, without factors.",
    "Willkommen C29 (Obst und Gemüse cost): ROUNDUP(SUM(M110:M141)&"
    "\" €\",0) sums the unit-price column M (not line prices N) and "
    "wraps a text concatenation in ROUNDUP. Not replicated by the clean "
    "calc (no such subtotal); recorded here as provenance only.",
    "Willkommen C32 (Non-Food cost): ROUNDUP(SUM(M177:M197)&\" €\",0) "
    "also sums unit prices; it coincides with the Non-Food line-price "
    "sum only because every Non-Food pack count is hardcoded to 1.",
    "Willkommen C20 ex-drinks: C17 - SUM(Einkaufsliste!L3:L27) "
    "subtracts the whole Getränke category energy (basic beer/water/"
    "juices included), not just cocktail rounds. The clean calc "
    "subtracts only drink-round contributions (Getränke basics still "
    "count), so its ex-drinks value is higher than Excel's 8159.",
    "Willkommen C26 (Getränke außer Wasser): SUM(N5:N27) - starts at "
    "row 5, excluding the water rows 3-4. Recorded as provenance only.",
    "Energy convention (Lebensmittel I = C*D*4.184, e.g. I2): column K "
    "of Einkaufsliste is kjPerBasis, line energy L = K*I/100. The clean "
    "calc replicates exactly this arithmetic from the seed foods.",
    "Drinks aggregation (Drinks rows 127-159) is a hand-built matrix "
    "with many *0 placeholder cells; the clean calc instead aggregates "
    "from the drink cards (amountPerDrinker x drinkers x rounds). For "
    "the saved fixture rounds (Gin Tonic/Cuba Libre/Aperol Spritz) the "
    "matrix and the cards agree on every ingredient.",
    "Willkommen C61 water check uses SUM(I3:I4) (both water line totals, "
    "including the 560 ml Sprudelwasser from Aperol Spritz rounds); the "
    "clean calc sums the totals of the basicPerPersonDay items "
    "(Stilles/Sprudelwasser) identified via the seed, which gives the "
    "same amounts here.",
]


class FixtureExtractor:
    def __init__(self, workbook, shopping_seed, recipe_seed):
        self.wb = workbook
        self.shopping_by_name = {item["name"]: item for item in shopping_seed}
        self.recipe_ids = {recipe["id"] for recipe in recipe_seed}
        self.drink_ids = {
            recipe["id"] for recipe in recipe_seed if recipe["kind"] == "drink"
        }

    def defined_value(self, defined_name):
        ref = parse_defined_ref(self.wb.defined_names.get(defined_name))
        if ref is None:
            raise ValueError(f"defined name {defined_name!r} missing/unparsable")
        sheet, cell = ref
        return self.wb.get(sheet, cell), f"{sheet}!{cell}"

    def count_group(self, defined_names):
        counts = {}
        cells = {}
        for defined_name, recipe_id in defined_names:
            value, cell = self.defined_value(defined_name)
            if recipe_id not in self.recipe_ids:
                raise ValueError(f"recipe id {recipe_id!r} not in seed")
            if not is_number(value):
                raise ValueError(f"{cell} ({defined_name}) is not numeric: {value!r}")
            counts[recipe_id] = clean_number(value)
            cells[recipe_id] = cell
        return counts, cells

    def extract_inputs(self):
        personen, personen_cell = self.defined_value("personen")
        tage, tage_cell = self.defined_value("tage")
        anti, anti_cell = self.defined_value("antialkohol")
        for label, value in (
            ("personen", personen), ("tage", tage), ("antialkoholiker", anti)
        ):
            if not is_number(value):
                raise ValueError(f"{label} is not numeric: {value!r}")

        breakfast, breakfast_cells = self.count_group(
            [(f"früh{i}", slugify(f"früh{i}")) for i in range(1, 7)]
        )
        snacks, snack_cells = self.count_group(
            [(f"snack{i}", f"snack{i}") for i in range(1, 11)]
        )
        dinners, dinner_cells = self.count_group(
            [(f"abend{i}", f"abend{i}") for i in range(1, 13)]
        )
        # Restaurantbesuch pseudo-item: selection row on Abendessen.
        restaurant_row = None
        for row in range(1, 25):
            if as_clean_name(self.wb.get("Abendessen", f"C{row}")) == "Restaurantbesuch":
                restaurant_row = row
                break
        if restaurant_row is None:
            raise ValueError("Restaurantbesuch selection row not found")
        dinners["restaurantbesuch"] = clean_number(
            self.wb.get("Abendessen", f"B{restaurant_row}")
        )
        dinner_cells["restaurantbesuch"] = f"Abendessen!B{restaurant_row}"

        drink_rounds = {}
        drink_cells = {}
        for row in range(3, 9):
            title = as_clean_name(self.wb.get("Drinks", f"C{row}"))
            value = self.wb.get("Drinks", f"B{row}")
            recipe_id = slugify(title or "")
            if recipe_id not in self.drink_ids:
                raise ValueError(f"drink title {title!r} -> {recipe_id!r} not a seed drink")
            if not is_number(value):
                raise ValueError(f"Drinks!B{row} is not numeric: {value!r}")
            drink_rounds[recipe_id] = clean_number(value)
            drink_cells[recipe_id] = f"Drinks!B{row}"

        beverages, beverage_cells = self.extract_beverages()

        inputs = {
            "personen": clean_number(personen),
            "tage": clean_number(tage),
            "antialkoholiker": clean_number(anti),
            "breakfast": breakfast,
            "snacks": snacks,
            "dinners": dinners,
            "drinkRounds": drink_rounds,
            "beverages": beverages,
        }
        input_cells = {
            "personen": personen_cell,
            "tage": tage_cell,
            "antialkoholiker": anti_cell,
            "breakfast": breakfast_cells,
            "snacks": snack_cells,
            "dinners": dinner_cells,
            "drinkRounds": drink_cells,
            "beverages": beverage_cells,
        }
        return inputs, input_cells

    def extract_beverages(self):
        sheet = "Getränke"
        beverages = {}
        cells = {}
        in_section = False
        for row in range(1, self.wb.max_row(sheet) + 1):
            section = as_clean_name(self.wb.get(sheet, f"A{row}"))
            if section and any(section.startswith(p) for p in BEVERAGE_SECTIONS):
                in_section = True
            name = as_clean_name(self.wb.get(sheet, f"F{row}"))
            if name is None or not in_section:
                continue
            item = self.shopping_by_name.get(name)
            if item is None or item.get("beverage") is None:
                raise ValueError(f"Getränke row {row} ({name!r}) has no seed beverage item")
            value = self.wb.get(sheet, f"B{row}")
            if not is_number(value):
                raise ValueError(f"Getränke!B{row} ({name!r}) is not numeric: {value!r}")
            if item["id"] in beverages:
                raise ValueError(f"duplicate beverage line {name!r}")
            beverages[item["id"]] = clean_number(value)
            cells[item["id"]] = f"Getränke!B{row}"
        return beverages, cells

    def extract_items(self):
        sheet = "Einkaufsliste"
        cells = self.wb.sheet(sheet)
        items = []
        category = None
        for row in range(2, self.wb.max_row(sheet) + 1):
            header = as_clean_name(self.wb.get(sheet, f"A{row}"))
            name = as_clean_name(cells.get(f"B{row}", (None, None))[0])
            if name is None:
                if header:
                    category = header
                continue
            item = self.shopping_by_name.get(name)
            if item is None:
                raise ValueError(f"Einkaufsliste row {row} ({name!r}) not in seed shopping")

            def val(col):
                return cells.get(f"{col}{row}", (None, None))[0]

            def num(col):
                value = val(col)
                return clean_number(value) if is_number(value) else None

            items.append(
                {
                    "id": item["id"],
                    "name": name,
                    "category": category,
                    "row": row,
                    "basis": val("J") if isinstance(val("J"), str) else item["basis"],
                    "excel": {
                        "totalBasis": num("I") if num("I") is not None else 0,
                        "displayAmount": num("C"),
                        "displayUnit": val("D") if isinstance(val("D"), str) else None,
                        "packs": num("F"),
                        "packLabel": val("G") if isinstance(val("G"), str) else None,
                        "kaufenAls": num("H"),
                        "vorcrew": num("E") if num("E") is not None else 0,
                        "pricePerPack": num("M"),
                        "linePrice": num("N"),
                        "kjPerBasis": num("K"),
                        "lineKj": num("L"),
                    },
                    "contributions": {
                        "beverages": num_or_zero(val("O")),
                        "drinks": num_or_zero(val("P")),
                    },
                }
            )
        return items

    def cell_entry(self, sheet, ref):
        value, formula = self.wb.sheet(sheet).get(ref, (None, None))
        entry = {
            "cell": f"{sheet}!{ref}",
            "formula": formula,
            "cachedValue": clean_number(value) if is_number(value) else value,
        }
        if isinstance(value, str):
            match = re.match(r"^\s*(-?\d+(?:[.,]\d+)?)", value)
            entry["value"] = (
                clean_number(float(match.group(1).replace(",", "."))) if match else None
            )
        elif is_number(value):
            entry["value"] = clean_number(value)
        else:
            entry["value"] = None
        return entry

    def column_sum(self, sheet, column, first_row, last_row):
        total = 0.0
        for row in range(first_row, last_row + 1):
            value = self.wb.get(sheet, f"{column}{row}")
            if is_number(value):
                total += float(value)
        return clean_number(total)

    def extract_headline(self, inputs):
        headline = {}
        keys = {
            "Einkaufsliste!L1": "totalKj",
            "Einkaufsliste!N1": "totalPrice",
            "Willkommen!C17": "kjPerPersonDay",
            "Willkommen!C20": "kjPerPersonDayExDrinksExcel",
            "Willkommen!C23": "totalPriceRoundedText",
            "Willkommen!C26": "priceBeveragesExWater",
            "Willkommen!C29": "priceFruitVegetablesExcelQuirk",
            "Willkommen!C32": "priceNonFoodExcelQuirk",
            "Willkommen!C35": "totalWeightKgExcel",
            "Willkommen!C38": "weightBeveragesKgExcel",
            "Willkommen!C41": "weightWaterKgExcel",
        }
        for sheet, ref in HEADLINE_CELLS:
            key = keys.get(f"{sheet}!{ref}")
            if key:
                headline[key] = self.cell_entry(sheet, ref)
        # Derived evidence (not cells): unrounded weight behind C35 and
        # the ex-drinks total behind C20, from cached Einkaufsliste sums.
        sum_i_3_176 = float(self.column_sum("Einkaufsliste", "I", 3, 176))
        headline["totalWeightKgExcel"]["unroundedKgDerived"] = clean_number(
            1.1 * sum_i_3_176 / 1000
        )
        headline["weightBeveragesKgExcel"]["unroundedKgDerived"] = clean_number(
            1.05 * float(self.column_sum("Einkaufsliste", "I", 3, 27)) / 1000
        )
        headline["weightWaterKgExcel"]["unroundedKgDerived"] = clean_number(
            1.05 * float(self.column_sum("Einkaufsliste", "I", 3, 4)) / 1000
        )
        c20_value = headline["kjPerPersonDayExDrinksExcel"]["cachedValue"]
        if is_number(c20_value):
            headline["kjPerPersonDayExDrinksExcel"]["totalKjDerived"] = clean_number(
                float(c20_value) * inputs["personen"] * inputs["tage"]
            )
        checks = {}
        for sheet, ref in HEADLINE_CELLS:
            if sheet != "Willkommen":
                continue
            label = f"{sheet}!{ref}"
            if label in (
                "Willkommen!C47", "Willkommen!C50", "Willkommen!C53",
                "Willkommen!C56", "Willkommen!C61", "Willkommen!C64",
            ):
                checks[label] = self.cell_entry(sheet, ref)
        headline["checks"] = checks
        return headline

    def extract_formulas(self):
        formulas = {}
        for sheet, ref in FORMULA_CELLS:
            formula = self.wb.get_formula(sheet, ref)
            if formula:
                formulas[f"{sheet}!{ref}"] = formula
        masters = {}
        for sheet in ("Einkaufsliste", "Getränke", "Drinks"):
            self.wb.sheet(sheet)  # populate shared_masters
            masters[sheet] = self.wb.shared_masters.get(sheet, [])
        return {"cells": formulas, "sharedFormulaMasters": masters}

    def run(self):
        inputs, input_cells = self.extract_inputs()
        items = self.extract_items()
        if len(items) != 150:
            raise ValueError(f"expected 150 shopping items, got {len(items)}")
        if len(inputs["beverages"]) != 24:
            raise ValueError(
                f"expected 24 beverage inputs, got {len(inputs['beverages'])}"
            )
        checksum = hashlib.sha256(self.wb.path.read_bytes()).hexdigest()
        return {
            "version": 1,
            "source": {
                "file": "temp/Einkaufsliste Essenplanung.xlsx",
                "sha256": checksum,
                "sheets": list(self.wb.sheet_targets.keys()),
            },
            "inputs": inputs,
            "inputCells": input_cells,
            "items": items,
            "headline": self.extract_headline(inputs),
            "formulas": self.extract_formulas(),
            "notes": NOTES,
        }


def write_json(path, payload):
    text = json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True)
    path.write_text(text + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Extract the golden Excel fixture for src/calc golden tests."
    )
    parser.add_argument(
        "xlsx", nargs="?", default=str(DEFAULT_XLSX),
        help=f"Source .xlsx (default: {DEFAULT_XLSX})",
    )
    parser.add_argument(
        "out", nargs="?", default=str(DEFAULT_OUT),
        help=f"Output JSON (default: {DEFAULT_OUT})",
    )
    args = parser.parse_args(argv)

    xlsx_path = Path(args.xlsx)
    out_path = Path(args.out)
    if not xlsx_path.is_file():
        print(f"error: source workbook not found: {xlsx_path}", file=sys.stderr)
        return 2
    shopping_seed = json.loads((SEED_DIR / "shopping.json").read_text(encoding="utf-8"))
    recipe_seed = json.loads((SEED_DIR / "recipes.json").read_text(encoding="utf-8"))

    workbook = Workbook(xlsx_path)
    fixture = FixtureExtractor(workbook, shopping_seed, recipe_seed).run()

    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_json(out_path, fixture)
    inputs = fixture["inputs"]
    print(f"source: {xlsx_path}")
    print(
        f"inputs: personen={inputs['personen']} tage={inputs['tage']} "
        f"antialkoholiker={inputs['antialkoholiker']}"
    )
    print(f"items: {len(fixture['items'])}, beverages: {len(inputs['beverages'])}")
    print(
        f"headline: totalPrice={fixture['headline']['totalPrice']['cachedValue']} "
        f"totalKj={fixture['headline']['totalKj']['cachedValue']} "
        f"kjPerPersonDay={fixture['headline']['kjPerPersonDay']['cachedValue']} "
        f"weight={fixture['headline']['totalWeightKgExcel']['cachedValue']}"
    )
    print(f"fixture written to: {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
