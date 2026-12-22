/**
 * Snack purchase items (#11): the `absoluteUnits` beverage entries such as
 * chips, nuts, cookies, chocolate and peanuts. They are counted in bags/boxes
 * and are not drinks, so they get their own section next to Getränke and
 * Non-Food instead of a subgroup inside the beverage screen. Drink-category
 * `absoluteUnits` entries (e.g. tea bags) are rendered by `BeveragesSection`
 * in the "Getränke gesamt" group instead.
 *
 * Each row uses the same +/- stepper as the other beverage lines; the
 * effective value is the stored selection or, when unset, the seed default
 * (defaults are displayed/computed but never written on load).
 */

import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { BeverageDefinition, ShoppingItem } from '../../data/catalog';
import { CATEGORY_ICONS } from './categoryIcons';
import ValueStepper from './ValueStepper';
import { displayConfig } from './BeveragesSection';

export interface SnackBeveragesSectionProps {
  /** Shopping items carrying an absolute-units beverage definition. */
  items: readonly ShoppingItem[];
  /** Stored beverage selections (sparse: missing = seed default). */
  values: Record<string, number>;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}

export default function SnackBeveragesSection({
  items,
  values,
  onValueChange,
}: SnackBeveragesSectionProps) {
  const snackItems = items.filter(
    (item) =>
      item.beverage?.kind === 'absoluteUnits' && item.category !== 'Getränke',
  );
  if (snackItems.length === 0) {
    return null;
  }
  return (
    <section className="panel" aria-labelledby="snack-items-heading">
      <details className="category-section">
        <summary
          className="category-summary"
          aria-label="Snacks und Fingerfood ein- oder ausklappen"
        >
          <h2 id="snack-items-heading">
            <span aria-hidden="true">
              {CATEGORY_ICONS['Snacks und Fingerfood']} </span>
            Snacks und Fingerfood
          </h2>
          <DisclosureToggle />
        </summary>
        <p className="hint">
          Snack-Bedarf in Tüten/Packungen; die Werte starten bei 0 und lassen
          sich anpassen. Änderungen werden beim Tippen gespeichert.
        </p>
        {snackItems.map((item) => {
          const beverage = item.beverage as BeverageDefinition;
          const config = displayConfig(item, beverage);
          const effective = values[item.id] ?? beverage.defaultValue;
          const label = `${item.name} (${config.unitLabel})`;
          return (
            <div key={item.id} className="beverage-row">
              <span>{label}</span>
              <ValueStepper
                label={label}
                value={config.toDisplay(effective)}
                step={config.step}
                onChange={(display) => onValueChange(item.id, config.toStored(display))}
              />
            </div>
          );
        })}
      </details>
    </section>
  );
}