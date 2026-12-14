#!/usr/bin/env python3
"""Reduce the Swiss Food Composition Database workbook to the nutrition
fields TravelHub actually uses.

Source: temp/Schweizer_Nahrwertdatenbank.xlsx (Schweizer Nährwertdatenbank
V7.1, sheets `Generische Lebensmittel` and `Markenprodukte`, 144 columns
each). Output (per 100 g edible portion): id, name, synonyms, category,
density, kcal, fat, saturated fat, carbs (available), sugar, fibre,
protein, salt, alcohol. Everything else (vitamins, minerals beyond salt,
fatty-acid subtypes, provenance columns) is dropped as irrelevant here.

Values are per 100 g (`pro 100g essbarer Anteil`). `k.A.` (not available)
becomes null; `<1` becomes 0.5. Both outputs carry identical data:
temp/swiss-nutrition-relevant.json and .csv.

Usage: python3 scripts/convert-swiss-nutrition.py [input.xlsx] [out.json] [out.csv]
"""

import csv
import json
import sys
from pathlib import Path

import openpyxl

# Header prefix in the workbook -> output field name.
COLUMNS = {
    "ID": "swissId",
    "Name": "name",
    "Synonyme": "synonyms",
    "Kategorie": "category",
    "Dichte": "densityGPerMl",
    "Energie, Kilokalorien (kcal)": "kcalPer100",
    "Fett, total (g)": "fatPer100",
    "Fettsäuren, gesättigt (g)": "saturatedFatPer100",
    "Kohlenhydrate, verfügbar (g)": "carbsPer100",
    "Zucker (g)": "sugarPer100",
    "Nahrungsfasern (g)": "fibrePer100",
    "Protein (g)": "proteinPer100",
    "Salz (NaCl) (g)": "saltPer100",
    "Alkohol (g)": "alcoholPer100",
}
HEADER_ROW = 3  # 1-based row carrying the column names in both sheets
SHEETS = ["Generische Lebensmittel", "Markenprodukte"]


def to_number(value):
    """Workbook cell -> float | None (`k.A.`/empty -> None, `<1` -> 0.5)."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if text in ("", "k.A."):
        return None
    if text.startswith("<"):
        try:
            return float(text[1:]) / 2
        except ValueError:
            return None
    try:
        return float(text.replace(",", "."))
    except ValueError:
        return None


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "temp/Schweizer_Nahrwertdatenbank.xlsx"
    out_json = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "temp/swiss-nutrition-relevant.json"
    out_csv = Path(sys.argv[3]) if len(sys.argv) > 3 else root / "temp/swiss-nutrition-relevant.csv"

    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    records = []
    for sheet in SHEETS:
        ws = wb[sheet]
        headers = [cell.value for cell in next(ws.iter_rows(min_row=HEADER_ROW, max_row=HEADER_ROW))]
        col_index = {}
        for idx, header in enumerate(headers):
            if header in COLUMNS:
                col_index[COLUMNS[header]] = idx
        missing = [f for f in COLUMNS.values() if f not in col_index]
        if missing:
            raise SystemExit(f"{sheet}: missing columns {missing}")
        for row in ws.iter_rows(min_row=HEADER_ROW + 1, values_only=True):
            name = row[col_index["name"]]
            if not name:
                continue
            record = {"sourceSheet": sheet}
            for field, idx in col_index.items():
                value = row[idx]
                if field in ("name", "synonyms", "category"):
                    record[field] = str(value).strip() if value else None
                elif field == "swissId":
                    record[field] = int(value) if isinstance(value, (int, float)) else value
                else:
                    record[field] = to_number(value)
            records.append(record)

    fields = ["sourceSheet"] + list(COLUMNS.values())
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(records, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    with out_csv.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        writer.writerows(records)
    print(f"{src.name}: {len(records)} foods -> {out_json} + {out_csv}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
