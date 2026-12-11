/**
 * Non-Food selection (#11): the 16 catalog items of category
 * `Non-Food` (Excel `Einkaufsliste` rows 178–193, hardcoded to 1
 * there). Each line is a count stepper in the item's basis unit
 * (Rolle/Pkg/Stück/Flasche/Spender); the effective count is the
 * stored `selections.nonFood` value or, when unset, the Excel
 * default of 1 — defaults are displayed/computed but never written
 * on load. Calc aggregates the counts into the shopping list.
 */

import type { ShoppingItem } from '../../data/catalog';
import ValueStepper from './ValueStepper';

export interface NonFoodSectionProps {
  /** Shopping items of category `Non-Food`, in seed order. */
  items: readonly ShoppingItem[];
  /** Stored non-food counts (sparse: missing = default 1). */
  values: Record<string, number>;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}

/** Effective non-food counts for calc: stored value ?? Excel default 1. */
export function effectiveNonFoodValues(
  items: readonly ShoppingItem[],
  stored: Record<string, number>,
): Record<string, number> {
  const effective: Record<string, number> = {};
  for (const item of items) {
    if (item.category === 'Non-Food') {
      effective[item.id] = stored[item.id] ?? 1;
    }
  }
  return effective;
}

export default function NonFoodSection({
  items,
  values,
  onValueChange,
}: NonFoodSectionProps) {
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="panel" aria-labelledby="nonfood-heading">
      <h2 id="nonfood-heading">Non-Food</h2>
      <p className="hint">
        Standardmäßig ist von jedem Artikel 1 Stück vorgesehen (wie in
        der Excel-Liste). Stelle hier die benötigte Menge ein; 0 lässt
        den Artikel von der Einkaufsliste verschwinden.
      </p>
      {items.map((item) => {
        const label = `${item.name} (${item.basis})`;
        return (
          <div key={item.id} className="beverage-row">
            <span>{label}</span>
            <ValueStepper
              label={label}
              value={values[item.id] ?? 1}
              step={1}
              onChange={(value) => onValueChange(item.id, value)}
            />
          </div>
        );
      })}
    </section>
  );
}
