/**
 * Messenger-ready handover text builder.
 *
 * Pure function modelled on `shareText.ts`: grouped by category,
 * German plain text, only items with quantity > 0. Quantities that
 * are exact pack multiples are shown as a pack count
 * (`- Stilles Wasser: 3 × 1500 ml`), everything else as a plain
 * amount (`- Pasta: 320 g`).
 */

import { formatNumber } from '../planning/format';

export interface HandoverShareRow {
  name: string;
  category: string;
  quantity: number;
  unit: string;
  packSize?: number;
}

export function handoverShareLine(row: HandoverShareRow): string {
  const packSize = row.packSize;
  if (
    packSize !== undefined &&
    packSize > 0 &&
    row.quantity >= packSize &&
    Number.isInteger(row.quantity / packSize)
  ) {
    const packs = row.quantity / packSize;
    return `- ${row.name}: ${formatNumber(packs, 0)} × ${formatNumber(packSize)} ${row.unit}`;
  }
  return `- ${row.name}: ${formatNumber(row.quantity)} ${row.unit}`;
}

/** Build the grouped handover text, or `null` when everything is 0. */
export function buildHandoverShareText(
  groupName: string,
  rows: readonly HandoverShareRow[],
): string | null {
  const blocks: string[] = [];
  const header = groupName.trim()
    ? `Übergabe ${groupName.trim()}`
    : 'Übergabe';
  const byCategory = new Map<string, string[]>();
  for (const row of rows) {
    if (!(row.quantity > 0)) continue;
    const lines = byCategory.get(row.category) ?? [];
    lines.push(handoverShareLine(row));
    byCategory.set(row.category, lines);
  }
  for (const [category, lines] of byCategory) {
    blocks.push(`${category}\n${lines.join('\n')}`);
  }
  if (blocks.length === 0) return null;
  return [header, ...blocks].join('\n\n');
}
