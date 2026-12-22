/**
 * Beverages screen: the `Getränke` lines (Phase 4, P4-W03; §7/§9).
 *
 * Lines are grouped by their seed beverage kind with German headings
 * and unit labels. `absoluteUnits` entries in the Getränke category
 * (e.g. tea bags) are drinks and belong in the "Getränke gesamt" group
 * at the bottom; non-drink `absoluteUnits` entries (snacks, kg-priced
 * produce) are rendered by `SnackBeveragesSection` instead. This
 * component covers the Getränke category only. The effective value is
 * the stored selection or, when unset, the seed `defaultValue` —
 * defaults are only displayed, never written to RTDB on load; a leaf is
 * written solely on a user edit (single-leaf write via the plan
 * repository).
 *
 * Every line uses the +/- `ValueStepper` (#11), shaped like the recipe
 * steppers: basic-supply lines step in 0.1 L, `absoluteLitres` in
 * 0.5 L. Display units differ from stored units where the maintainer
 * asked for them: Wein/Prosecco are entered in bottles (0.7 L each,
 * stored value stays litres for calc compatibility) and
 * Karotten/Äpfel/Bananen in kg (stored value stays grams).
 */

import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { BeverageDefinition, BeverageKind, ShoppingItem } from '../../data/catalog';
import ValueStepper from './ValueStepper';
import { CATEGORY_ICONS } from './categoryIcons';

export interface BeveragesSectionProps {
  /** Shopping items carrying a beverage definition, in seed order. */
  items: readonly ShoppingItem[];
  /** Stored beverage selections (sparse: missing = seed default). */
  values: Record<string, number>;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}

interface DisplayConfig {
  unitLabel: string;
  step: number;
  toDisplay(stored: number): number;
  toStored(display: number): number;
}

const identity = (value: number): number => value;

/** Wein/Prosecco: entered per 0.7 L bottle, stored as litres (#11). */
const BOTTLE_ITEM_IDS: ReadonlySet<string> = new Set(['wein', 'prosecco']);
const BOTTLE_LITRES = 0.7;
/** Karotten/Äpfel/Bananen/Orangen/Weintrauben: entered in kg, stored as grams (#11, #87). */
const KG_ITEM_IDS: ReadonlySet<string> = new Set([
  'karotten',
  'aepfel',
  'bananen',
  'orangen',
  'weintrauben',
]);

export function displayConfig(item: ShoppingItem, beverage: BeverageDefinition): DisplayConfig {
  if (BOTTLE_ITEM_IDS.has(item.id)) {
    return {
      unitLabel: 'Flaschen à 0,7 L',
      step: 1,
      toDisplay: (litres) => litres / BOTTLE_LITRES,
      toStored: (bottles) => Number((bottles * BOTTLE_LITRES).toFixed(3)),
    };
  }
  if (KG_ITEM_IDS.has(item.id)) {
    return {
      unitLabel: 'kg',
      step: 0.5,
      toDisplay: (grams) => grams / 1000,
      toStored: (kg) => Number((kg * 1000).toFixed(3)),
    };
  }
  switch (beverage.kind) {
    case 'basicPerPersonDay':
      return { unitLabel: 'L/Person/Tag', step: 0.1, toDisplay: identity, toStored: identity };
    case 'basicPerDrinkerDay':
      return { unitLabel: 'L/Trinker/Tag', step: 0.1, toDisplay: identity, toStored: identity };
    case 'absoluteLitres':
      return { unitLabel: 'L gesamt', step: 0.5, toDisplay: identity, toStored: identity };
    case 'absoluteUnits':
      return {
        unitLabel: beverage.unitLabel ?? 'Einheiten',
        step: 1,
        toDisplay: identity,
        toStored: identity,
      };
  }
}

interface KindSection {
  kinds: readonly BeverageKind[];
  heading: string;
}

const KIND_SECTIONS: readonly KindSection[] = [
  { kinds: ['basicPerPersonDay'], heading: 'Grundversorgung pro Person und Tag' },
  { kinds: ['basicPerDrinkerDay'], heading: 'Grundversorgung pro Trinker und Tag' },
  // Absolute quantities in litres (drinks) and in pieces (tea bags)
  // share the "Getränke gesamt" group, which stays at the bottom.
  { kinds: ['absoluteLitres', 'absoluteUnits'], heading: 'Getränke gesamt' },
];

function BeverageRow({
  item,
  value,
  onValueChange,
}: {
  item: ShoppingItem;
  /** Stored value (litres/grams/units, per seed kind). */
  value: number;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}) {
  const beverage = item.beverage;
  if (!beverage) {
    return null;
  }
  const config = displayConfig(item, beverage);
  const label = `${item.name} (${config.unitLabel})`;

  return (
    <div className="beverage-row">
      <span>{label}</span>
      <ValueStepper
        label={label}
        value={config.toDisplay(value)}
        step={config.step}
        onChange={(display) => onValueChange(item.id, config.toStored(display))}
      />
    </div>
  );
}

export default function BeveragesSection({
  items,
  values,
  onValueChange,
}: BeveragesSectionProps) {
  // Only Getränke-category beverage items belong here; snack/produce
  // absoluteUnits entries are rendered by SnackBeveragesSection.
  const drinkItems = items.filter((item) => item.category === 'Getränke');
  return (
    <section className="panel" aria-labelledby="beverages-heading">
      <details className="category-section">
        <summary
          className="category-summary"
          aria-label="Getränke ein- oder ausklappen"
        >
          <h2 id="beverages-heading">
            <span aria-hidden="true">{CATEGORY_ICONS.Getränke} </span>
            Getränke
          </h2>
          <DisclosureToggle />
        </summary>
        {KIND_SECTIONS.map((section) => {
          const groupItems = drinkItems.filter(
            (item) => item.beverage !== null && section.kinds.includes(item.beverage.kind),
          );
          if (groupItems.length === 0) {
            return null;
          }
          return (
            <div key={section.heading} className="beverage-group">
              <h3>{section.heading}</h3>
              {groupItems.map((item) => {
                const beverage = item.beverage as BeverageDefinition;
                const effective = values[item.id] ?? beverage.defaultValue;
                return (
                  <BeverageRow
                    key={item.id}
                    item={item}
                    value={effective}
                    onValueChange={onValueChange}
                  />
                );
              })}
            </div>
          );
        })}
      </details>
    </section>
  );
}
