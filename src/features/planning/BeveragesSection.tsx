/**
 * Beverages screen: the 24 `Getränke` lines (Phase 4, P4-W03; §7/§9).
 *
 * Lines are grouped by their seed beverage kind with German headings
 * and unit labels. The `absoluteUnits` kind (bags/boxes of snacks and
 * fingerfood plus kg-priced produce) is not a drink screen and is
 * rendered by `SnackBeveragesSection` instead; this component covers the
 * three drink kinds only. The effective value is the stored selection or,
 * when unset, the seed `defaultValue` — defaults are only displayed,
 * never written to RTDB on load; a leaf is written solely on a user
 * edit (single-leaf write via the plan repository).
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
/** Karotten/Äpfel/Bananen: entered in kg, stored as grams (#11). */
const KG_ITEM_IDS: ReadonlySet<string> = new Set([
  'karotten',
  'aepfel',
  'bananen',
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
  kind: BeverageKind;
  heading: string;
}

const KIND_SECTIONS: readonly KindSection[] = [
  { kind: 'basicPerPersonDay', heading: 'Grundversorgung pro Person und Tag' },
  { kind: 'basicPerDrinkerDay', heading: 'Grundversorgung pro Trinker und Tag' },
  { kind: 'absoluteLitres', heading: 'Getränke gesamt' },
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
  return (
    <section className="panel" aria-labelledby="beverages-heading">
      <details className="category-section" open>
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
          const groupItems = items.filter(
            (item) => item.beverage?.kind === section.kind,
          );
          if (groupItems.length === 0) {
            return null;
          }
          return (
            <div key={section.kind} className="beverage-group">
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
      <p className="hint">
        Angezeigt werden die gespeicherten Werte oder, falls noch nichts
        eingetragen ist, die Standardwerte aus dem Planungsblatt. Wein und
        Prosecco werden in Flaschen à 0,7 L gezählt, Karotten, Äpfel und
        Bananen in kg. Änderungen werden beim Tippen gespeichert.
      </p>
    </section>
  );
}
