/**
 * Beverages screen: the 24 `Getränke` lines (Phase 4, P4-W03; §7/§9).
 *
 * Lines are grouped by their seed beverage kind with German headings
 * and unit labels. The effective value is the stored selection or,
 * when unset, the seed `defaultValue` — defaults are only displayed,
 * never written to RTDB on load; a leaf is written solely on a user
 * edit (single-leaf write via the plan repository).
 */

import type { BeverageDefinition, BeverageKind, ShoppingItem } from '../../data/catalog';
import { formatNumber } from './format';

export interface BeveragesSectionProps {
  /** Shopping items carrying a beverage definition, in seed order. */
  items: readonly ShoppingItem[];
  /** Stored beverage selections (sparse: missing = seed default). */
  values: Record<string, number>;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}

interface KindSection {
  kind: BeverageKind;
  heading: string;
  unitLabel(beverage: BeverageDefinition): string;
  step: number;
}

const KIND_SECTIONS: readonly KindSection[] = [
  {
    kind: 'basicPerPersonDay',
    heading: 'Grundversorgung pro Person und Tag',
    unitLabel: () => 'L/Person/Tag',
    step: 0.1,
  },
  {
    kind: 'basicPerDrinkerDay',
    heading: 'Grundversorgung pro Trinker und Tag',
    unitLabel: () => 'L/Trinker/Tag',
    step: 0.1,
  },
  {
    kind: 'absoluteLitres',
    heading: 'Getränke gesamt',
    unitLabel: () => 'L gesamt',
    step: 0.5,
  },
  {
    kind: 'absoluteUnits',
    heading: 'Snacks und Kleinkram gesamt',
    unitLabel: (beverage) => beverage.unitLabel ?? 'Einheiten',
    step: 1,
  },
];

function BeverageRow({
  item,
  value,
  step,
  unitLabel,
  onValueChange,
}: {
  item: ShoppingItem;
  value: number;
  step: number;
  unitLabel: string;
  onValueChange(itemId: string, value: number): void | Promise<void>;
}) {
  const beverage = item.beverage;
  if (!beverage) {
    return null;
  }
  const inputId = `beverage-${item.id}`;
  const label = `${item.name} (${unitLabel})`;

  const handleChange = (raw: string): void => {
    // Ignore empty/invalid intermediate input while typing; valid
    // non-negative values are written as the single beverage leaf.
    if (raw.trim() === '') {
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    void onValueChange(item.id, parsed);
  };

  const handleBlur = (raw: string): void => {
    // On leaving the field, an empty/invalid entry settles at 0.
    if (raw.trim() === '') {
      void onValueChange(item.id, 0);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      void onValueChange(item.id, 0);
    }
  };

  return (
    <div className="beverage-row">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        aria-label={label}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={value}
        onChange={(event) => handleChange(event.currentTarget.value)}
        onBlur={(event) => handleBlur(event.currentTarget.value)}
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
      <h2 id="beverages-heading">Getränke</h2>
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
                  step={section.step}
                  unitLabel={section.unitLabel(beverage)}
                  onValueChange={onValueChange}
                />
              );
            })}
          </div>
        );
      })}
      <p className="hint">
        Angezeigt werden die gespeicherten Werte oder, falls noch nichts
        eingetragen ist, die Standardwerte aus dem Planungsblatt (
        {`${formatNumber(items.length, 0)} Zeilen`}). Änderungen werden
        beim Eingeben gespeichert.
      </p>
    </section>
  );
}
