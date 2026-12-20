/**
 * Shopping-list statistics panel (Phase 5, P5-W05; §9, D8).
 *
 * Renders the `calc/` totals (`TripTotals`) with German formatting:
 * total price in EUR (de-DE, 2 decimals, plus a note when visible
 * items have no price), total weight in kg, and energy per person
 * per day (total and without drinks) versus the 8,400 kJ target.
 * When personen/tage are 0 the per-person-per-day values show `—`
 * (`calc/` already guards the division).
 *
 * Two compact horizontal stacked bars show where the energy and the
 * cost come from: Backwaren, Grundnahrungsmittel, Obst, Gemüse, Molkereiprodukte,
 * Fleisch & Wurst, all other solid food except Snacks, Snacks (purple),
 * non-alcoholic/alcoholic drinks (energy and costs) and Restaurantbesuche
 * (energy) / Non-Food (costs) when present so the segments always sum to
 * the displayed total. Energy is shown per person per day (whole kJ).
 * The panel is rendered as a nested sub-expand inside the planning
 * screen's Übersicht card.
 */

import { ChevronDisclosureToggle, DisclosureToggle } from '../../components/DisclosureToggle';
import type { TripTotals } from '../../calc/types';
import { formatNumber } from '../planning/format';

export interface StatsPanelProps {
  totals: TripTotals;
  personen: number;
  tage: number;
  /** Nested round sub-expand inside the Übersicht card (no own panel). */
  nested?: boolean;
}

/** Energy target in kJ per person per day (§9/D8). */
export const KJ_TARGET_PER_PERSON_DAY = 8400;

const EUR_FORMATTER = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
});

function formatKj(value: number): string {
  return `${formatNumber(Math.round(value), 0)} kJ`;
}

interface BreakdownSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** Compact horizontal stacked bar plus its legend rows (value + share). */
function BreakdownBar({
  heading,
  segments,
  formatValue,
}: {
  heading: string;
  segments: readonly BreakdownSegment[];
  formatValue(value: number): string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const visible = segments.filter((segment) => segment.value > 0);
  if (!(total > 0) || visible.length === 0) {
    return null;
  }
  const pct = (value: number) =>
    `${formatNumber(Math.round((value / total) * 100), 0)} %`;
  return (
    <div className="stats-breakdown">
      <h3 className="stats-breakdown-heading">{heading}</h3>
      <div
        className="stats-bar"
        role="img"
        aria-label={`${heading}: ${visible
          .map((segment) => `${segment.label} ${formatValue(segment.value)} (${pct(segment.value)})`)
          .join(', ')}`}
      >
        {visible.map((segment) => (
          <span
            key={segment.key}
            className="stats-bar-segment"
            style={{
              width: `${(segment.value / total) * 100}%`,
              backgroundColor: segment.color,
            }}
            title={`${segment.label}: ${formatValue(segment.value)} (${pct(segment.value)})`}
          />
        ))}
      </div>
      <ul className="stats-breakdown-list">
        {visible.map((segment) => (
          <li key={segment.key}>
            <span
              className="stats-dot"
              style={{ backgroundColor: segment.color }}
              aria-hidden="true"
            />
            <span>{segment.label}</span>
            <span className="stats-breakdown-value">
              {`${formatValue(segment.value)} (${pct(segment.value)})`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Simple German target status for one per-person-day energy value. */
function targetStatus(kjPerPersonDay: number): string {
  const rounded = Math.round(kjPerPersonDay);
  if (rounded === KJ_TARGET_PER_PERSON_DAY) {
    return 'Ziel erreicht';
  }
  return rounded > KJ_TARGET_PER_PERSON_DAY
    ? 'über dem Ziel'
    : 'unter dem Ziel';
}

export default function StatsPanel({
  totals,
  personen,
  tage,
  nested = false,
}: StatsPanelProps) {
  const hasPerPersonDay = personen > 0 && tage > 0;
  const missingPriceCount = totals.missingPriceItems.length;
  const energy = totals.energyBreakdown;
  const costs = totals.costBreakdown;
  // Energy by source is shown per person per day (whole kJ); without a
  // divisor the energy bar is omitted (uniform scaling keeps shares).
  const perDayDivisor = personen * tage;
  const perDay = (value: number) => (perDayDivisor > 0 ? value / perDayDivisor : 0);
  const energySegments: BreakdownSegment[] = [
    { key: 'backwaren', label: 'Backwaren', value: perDay(energy.backwaren), color: '#1e4fd8' },
    { key: 'grund', label: 'Grundnahrungsmittel', value: perDay(energy.grundnahrungsmittel), color: '#4a7de8' },
    { key: 'obst', label: 'Obst', value: perDay(energy.obst), color: '#65a30d' },
    { key: 'gemuese', label: 'Gemüse', value: perDay(energy.gemuese), color: '#059669' },
    { key: 'molkerei', label: 'Molkereiprodukte', value: perDay(energy.molkerei), color: '#facc15' },
    { key: 'fleisch', label: 'Fleisch & Wurst', value: perDay(energy.fleisch), color: '#f97316' },
    { key: 'uebrige', label: 'Übrige feste Lebensmittel', value: perDay(energy.uebrigeLebensmittel), color: '#7c8da6' },
    { key: 'snacks', label: 'Snacks', value: perDay(energy.snacks), color: '#8b5cf6' },
    { key: 'alkoholfrei', label: 'Alkoholfreie Getränke', value: perDay(energy.alkoholfrei), color: '#38bdf8' },
    { key: 'alkoholisch', label: 'Alkoholische Getränke', value: perDay(energy.alkoholisch), color: '#e11d48' },
    { key: 'restaurant', label: 'Restaurantbesuche', value: perDay(energy.restaurant), color: '#64748b' },
  ];
  const costSegments: BreakdownSegment[] = [
    { key: 'backwaren', label: 'Backwaren', value: costs.backwaren, color: '#1e4fd8' },
    { key: 'grund', label: 'Grundnahrungsmittel', value: costs.grundnahrungsmittel, color: '#4a7de8' },
    { key: 'obst', label: 'Obst', value: costs.obst, color: '#65a30d' },
    { key: 'gemuese', label: 'Gemüse', value: costs.gemuese, color: '#059669' },
    { key: 'molkerei', label: 'Molkereiprodukte', value: costs.molkerei, color: '#facc15' },
    { key: 'fleisch', label: 'Fleisch & Wurst', value: costs.fleisch, color: '#f97316' },
    { key: 'uebrige', label: 'Übrige feste Lebensmittel', value: costs.uebrigeLebensmittel, color: '#7c8da6' },
    { key: 'snacks', label: 'Snacks', value: costs.snacks, color: '#8b5cf6' },
    { key: 'alkoholfrei', label: 'Alkoholfreie Getränke', value: costs.alkoholfrei, color: '#38bdf8' },
    { key: 'alkoholisch', label: 'Alkoholische Getränke', value: costs.alkoholisch, color: '#e11d48' },
    { key: 'nonfood', label: 'Non-Food', value: costs.nonFood, color: '#9ca3af' },
  ];

  return (
    <details
      className={nested ? 'overview-subexpand global-disclosure-exempt' : 'panel stats-panel'}
    >
      <summary
        className={nested ? 'overview-subexpand-summary' : 'category-summary'}
        aria-label="Statistik ein- oder ausklappen"
      >
        {nested ? (
          <>
            <h3>Statistik</h3>
            <ChevronDisclosureToggle />
          </>
        ) : (
          <>
            <h2 id="stats-heading">📊 Statistik</h2>
            <DisclosureToggle />
          </>
        )}
      </summary>
      <p>
        Gesamtpreis:{' '}
        <strong>{EUR_FORMATTER.format(totals.totalPrice)}</strong>
      </p>
      {missingPriceCount > 0 && (
        <p className="hint">
          zzgl. Positionen ohne Preis ({missingPriceCount})
        </p>
      )}
      <p>
        Gesamtgewicht:{' '}
        <strong>{`${formatNumber(totals.totalWeightKg)} kg`}</strong>
      </p>
      {hasPerPersonDay ? (
        <>
          <p>
            Energie pro Person und Tag:{' '}
            <strong>{formatKj(totals.kjPerPersonDay)}</strong> (Ziel:{' '}
            {formatKj(KJ_TARGET_PER_PERSON_DAY)} –{' '}
            {targetStatus(totals.kjPerPersonDay)})
          </p>
          <p>
            Energie pro Person und Tag ohne Drinks:{' '}
            <strong>{formatKj(totals.kjPerPersonDayExDrinks)}</strong>{' '}
            (Ziel: {formatKj(KJ_TARGET_PER_PERSON_DAY)} –{' '}
            {targetStatus(totals.kjPerPersonDayExDrinks)})
          </p>
        </>
      ) : (
        <>
          <p>Energie pro Person und Tag: —</p>
          <p>Energie pro Person und Tag ohne Drinks: —</p>
        </>
      )}
      <BreakdownBar
        heading="Energie nach Quelle (kJ pro Person und Tag)"
        segments={energySegments}
        formatValue={formatKj}
      />
      <BreakdownBar
        heading="Kosten nach Quelle"
        segments={costSegments}
        formatValue={(value) => EUR_FORMATTER.format(value)}
      />
    </details>
  );
}
