/**
 * Shopping-list statistics panel (Phase 5, P5-W05; §9, D8).
 *
 * Renders the `calc/` totals (`TripTotals`) with German formatting:
 * total price in EUR (de-DE, 2 decimals, plus a note when visible
 * items have no price), total weight in kg, and energy per person
 * per day (total and without drinks) versus the 8,400 kJ target.
 * When personen/tage are 0 the per-person-per-day values show `—`
 * (`calc/` already guards the division).
 */

import type { TripTotals } from '../../calc/types';
import { formatNumber } from '../planning/format';

export interface StatsPanelProps {
  totals: TripTotals;
  personen: number;
  tage: number;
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
}: StatsPanelProps) {
  const hasPerPersonDay = personen > 0 && tage > 0;
  const missingPriceCount = totals.missingPriceItems.length;

  return (
    <section className="panel stats-panel" aria-labelledby="stats-heading">
      <h2 id="stats-heading">Statistik</h2>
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
    </section>
  );
}
