/**
 * Handover import matching (Phase 1, P1-W04 revision).
 *
 * Imported entries are matched onto the curated seed catalog as far
 * as possible instead of inventing new items:
 *
 * 1. `kind: 'catalog'` + known stable ID  -> that catalog item,
 *    quantity applied as-is (exports always write the basis unit).
 * 2. Unknown ID or `kind: 'manual'`      -> catalog item with the
 *    same normalized name, when the file unit is the item's basis or
 *    a trivial mass/volume conversion (kg<->g, L<->ml).
 * 3. `kind: 'manual'` without a catalog name match -> an existing
 *    manual item of this group with the same normalized name
 *    (quantity converted when units are compatible).
 * 4. Anything else -> a new manual item (nothing is dropped).
 *
 * Name matching is deliberately exact-after-normalization (trim,
 * lowercase, collapse whitespace) — a wrong match onto the curated
 * catalog would silently falsify stock, a duplicate manual item is
 * merely inconvenient.
 */

import type { ShoppingItem } from '../../data/catalog';
import type { ManualItem } from '../../data/models';

/** Shape of one entry in a `travelhub-handover` file (subset). */
export interface HandoverEntryLike {
  itemId: string;
  kind: 'catalog' | 'manual';
  name: string;
  category: string;
  quantity: number;
  unit: string;
  packSize?: number;
  note?: string;
}

/** Result of matching one imported entry. */
export type HandoverMatch =
  | {
      type: 'catalog';
      itemId: string;
      quantity: number;
      matchedByName: boolean;
    }
  | { type: 'existing-manual'; manualId: string; quantity: number }
  | { type: 'new-manual'; entry: HandoverEntryLike };

/** Normalize a product name for exact-but-forgiving comparison. */
export function normalizeItemName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Convert `quantity` from `fromUnit` to `toUnit`; `null` when the
 * units are not (trivially) compatible. Same unit (case-insensitive)
 * passes through unchanged.
 */
export function convertQuantity(
  quantity: number,
  fromUnit: string,
  toUnit: string,
): number | null {
  const from = fromUnit.trim().toLowerCase();
  const to = toUnit.trim().toLowerCase();
  if (from === to) {
    return quantity;
  }
  if ((from === 'kg' && to === 'g') || (from === 'l' && to === 'ml')) {
    return quantity * 1000;
  }
  if ((from === 'g' && to === 'kg') || (from === 'ml' && to === 'l')) {
    return quantity / 1000;
  }
  return null;
}

/**
 * Match one imported entry against the curated catalog and the
 * group's existing manual items (see module doc for the order).
 * First catalog item with a matching normalized name wins; manual
 * items are scanned in insertion order.
 */
export function matchHandoverEntry(
  entry: HandoverEntryLike,
  catalogItems: readonly ShoppingItem[],
  existingManualItems: readonly ManualItem[],
): HandoverMatch {
  const byId = new Map(catalogItems.map((item) => [item.id, item]));
  const catalogByName = new Map<string, ShoppingItem>();
  for (const item of catalogItems) {
    const key = normalizeItemName(item.name);
    if (!catalogByName.has(key)) {
      catalogByName.set(key, item);
    }
  }
  const manualByName = new Map<string, ManualItem>();
  for (const item of existingManualItems) {
    const key = normalizeItemName(item.name);
    if (!manualByName.has(key)) {
      manualByName.set(key, item);
    }
  }

  if (entry.kind === 'catalog') {
    const byIdItem = byId.get(entry.itemId);
    if (byIdItem) {
      return {
        type: 'catalog',
        itemId: byIdItem.id,
        quantity: entry.quantity,
        matchedByName: false,
      };
    }
  }

  // Name match onto the curated catalog (both kinds when the ID is
  // unknown; manual entries always go through here).
  const named = catalogByName.get(normalizeItemName(entry.name));
  if (named) {
    const converted = convertQuantity(entry.quantity, entry.unit, named.basis);
    if (converted !== null) {
      return {
        type: 'catalog',
        itemId: named.id,
        quantity: converted,
        matchedByName: true,
      };
    }
  }

  if (entry.kind === 'manual') {
    const existingManual = manualByName.get(normalizeItemName(entry.name));
    if (existingManual) {
      const converted = convertQuantity(
        entry.quantity,
        entry.unit,
        existingManual.unit,
      );
      if (converted !== null) {
        return {
          type: 'existing-manual',
          manualId: existingManual.id,
          quantity: converted,
        };
      }
    }
  }

  return { type: 'new-manual', entry };
}
