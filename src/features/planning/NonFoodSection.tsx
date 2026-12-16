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
import { DisclosureToggle } from '../../components/DisclosureToggle';
import ValueStepper from './ValueStepper';
import { CATEGORY_ICONS } from './categoryIcons';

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
  personen = 4,
  tage = 7,
): Record<string, number> {
  const effective: Record<string, number> = {};
  for (const item of items) {
    if (item.category === 'Non-Food') {
      effective[item.id] = stored[item.id] ?? (
        item.id === 'toilettenpapier'
          ? Math.ceil(Math.max(0, personen) * Math.max(0, tage) / 7)
          : 0
      );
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
      <details className="category-section" open>
        <summary
          className="category-summary"
          aria-label="Non-Food ein- oder ausklappen"
        >
          <h2 id="nonfood-heading">
            <span aria-hidden="true">{CATEGORY_ICONS['Non-Food']} </span>
            Non-Food
          </h2>
          <DisclosureToggle />
        </summary>
        <p className="hint">
          Die Mengen starten bei 0. Toilettenpapier wird mit einer Rolle je
          sieben Personentage vorgeschlagen; alle Werte lassen sich anpassen.
        </p>
        {items.map((item) => {
          const label = `${item.name} (${item.basis})`;
          return (
            <div key={item.id} className="beverage-row">
              <span>{label}</span>
              <ValueStepper
                label={label}
                value={values[item.id] ?? 0}
                step={1}
                onChange={(value) => onValueChange(item.id, value)}
              />
            </div>
          );
        })}
      </details>
    </section>
  );
}
