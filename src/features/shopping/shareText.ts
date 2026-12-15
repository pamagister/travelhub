/**
 * Share-as-text builder (Phase 5, P5-W04; §9, D5/D12).
 *
 * Pure function: grouped, German plain text with only-to-buy lines
 * (unchecked, quantity > 0, not excluded — excluded lines never reach
 * the builder because `calc/` hides them, and packed lines with
 * 0 packs after a Vorcrew override are filtered here). No prices and
 * no kJ values by default (D12).
 *
 * Line formats:
 * - packed generated: `- {packs}× {packLabel} ({displayAmount} {unit})`
 * - loose generated:  `- {name}: {displayAmount} {unit}`
 * - unknown-quantity-only lines (totalBasis 0): without the amount part
 * - manual:           `- {name}: {amount} {unit}`
 *
 * `{unit}` is the calc display unit (`displayUnit`, e.g. `L`/`kg` for
 * totals above 999 g/ml, otherwise the basis unit such as `g`/`ml`),
 * so the amount and its unit always match.
 */

import type { ManualItem } from '../../data/models';
import type { ShoppingLine } from '../../calc/types';
import { formatNumber } from '../planning/format';
import { manualShoppingStateKey } from './shoppingKeys';

/** One category block of the share text, in catalog order. */
export interface ShareGroup {
  category: string;
  generated: readonly ShoppingLine[];
  manual: readonly ManualItem[];
}

/** True when a generated line still has to be bought. */
export function isToBuyGenerated(line: ShoppingLine): boolean {
  if (!(line.totalBasis > 0) && line.quantityUnknown !== true) {
    return false;
  }
  // Fully covered by a Vorcrew override: nothing left to buy.
  if (line.packs !== null && line.packs === 0) {
    return false;
  }
  return true;
}

/** Share line for one generated item (packed or loose). */
export function generatedShareLine(line: ShoppingLine): string {
  const amount = `${formatNumber(line.displayAmount)} ${line.displayUnit}`;
  if (line.packs !== null) {
    const label = line.packLabel ?? line.name;
    // Unknown-quantity-only lines have no amount to show, only the pack.
    return line.totalBasis > 0
      ? `- ${formatNumber(line.packs, 0)}× ${label} (${amount})`
      : `- ${formatNumber(line.packs, 0)}× ${label}`;
  }
  return line.totalBasis > 0 ? `- ${line.name}: ${amount}` : `- ${line.name}`;
}

/** Share line for one manual item (amount minus available stock). */
export function manualShareLine(item: ManualItem, stockQty = 0): string {
  const remaining = Math.max(0, item.amount - stockQty);
  return `- ${item.name}: ${formatNumber(remaining)} ${item.unit}`;
}

/**
 * Build the grouped share text, or `null` when there is nothing to
 * buy (callers show a German hint instead of sharing an empty list).
 */
export function buildShareText(
  groupName: string,
  groups: readonly ShareGroup[],
  isCompletedKey: (itemKey: string) => boolean,
  getManualStock?: (manualItemId: string) => number,
): string | null {
  const blocks: string[] = [];
  const header = groupName.trim()
    ? `Einkaufsliste ${groupName.trim()}`
    : 'Einkaufsliste';
  let anyLine = false;

  for (const group of groups) {
    const lines: string[] = [];
    for (const line of group.generated) {
      if (!isToBuyGenerated(line)) {
        continue;
      }
      if (isCompletedKey(line.itemId)) {
        continue;
      }
      lines.push(generatedShareLine(line));
    }
    for (const item of group.manual) {
      if (!(item.amount > 0)) {
        continue;
      }
      if (isCompletedKey(manualShoppingStateKey(item.id))) {
        continue;
      }
      const stockQty = getManualStock?.(item.id) ?? 0;
      if (item.amount - stockQty <= 0) {
        continue;
      }
      lines.push(manualShareLine(item, stockQty));
    }
    if (lines.length > 0) {
      anyLine = true;
      blocks.push(`${group.category}\n${lines.join('\n')}`);
    }
  }

  if (!anyLine) {
    return null;
  }
  return [header, ...blocks].join('\n\n');
}
