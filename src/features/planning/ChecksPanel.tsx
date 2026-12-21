/**
 * Plausibility checks panel (Phase 4, P4-W05; §9).
 *
 * Renders the structured warnings from `calc/` (`calculateTrip`
 * result.warnings) with compact German texts ("Hauptfrühstücke: 6/7").
 * Calc warning codes stay English in `calc/`; the mapping to German
 * lives here in the UI layer (D12). Warnings never block anything.
 * The panel is the planning section's "Übersicht" card: collapsed
 * second line carries the plausibility status, the card is exempt
 * from the global disclosure toggle, and children (the statistics
 * sub-expand) render at the end of the expanded card.
 *
 * Expanded layout: first (orange) every check that still needs a
 * correction, then (green) everything that already matches, with the
 * chosen value (e.g. water in litres/person/day).
 */

import type { ReactNode } from 'react';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { CalcWarning, CalcWarningCode, CheckValues } from '../../calc/types';
import { formatNumber } from './format';

const WARNING_LABELS: Record<CalcWarningCode, string> = {
  'breakfast-main-mismatch': 'Hauptfrühstücke',
  'breakfast-addon-mismatch': 'Frühstücks-Extras',
  'snack-mismatch': 'Zwischenmahlzeit und Gebäck',
  'dinner-mismatch': 'Abendessen',
  'water-mismatch': 'Wasser',
  'drinks-too-few': 'Drinks',
  'drinks-too-many': 'Drinks',
};

/** Compact German text for one calc warning, e.g. "Hauptfrühstücke: 6/7". */
export function warningText(warning: CalcWarning): string {
  const label = WARNING_LABELS[warning.code];
  const unit =
    warning.code === 'water-mismatch'
      ? ' L/Person/Tag'
      : warning.code === 'drinks-too-few' || warning.code === 'drinks-too-many'
        ? ' Runden/Tag'
        : '';
  return `${label}: ${formatNumber(warning.actual)}/${formatNumber(warning.expected)}${unit}`;
}

/** Green "already matches" entries derived from the check values. */
function okEntries(
  checks: CheckValues | undefined,
  tage: number,
  warnings: readonly CalcWarning[],
): string[] {
  if (!checks) {
    return [];
  }
  const warned = new Set(warnings.map((warning) => warning.code));
  const entries: string[] = [];
  const count = (
    code: CalcWarningCode,
    label: string,
    actual: number,
  ): void => {
    if (!warned.has(code)) {
      entries.push(`${label}: ${formatNumber(actual)}/${formatNumber(tage)}`);
    }
  };
  count('breakfast-main-mismatch', 'Hauptfrühstücke', checks.breakfastMain);
  count('breakfast-addon-mismatch', 'Frühstücks-Extras', checks.breakfastAddon);
  count('snack-mismatch', 'Zwischenmahlzeit und Gebäck', checks.snacks);
  count('dinner-mismatch', 'Abendessen', checks.dinners);
  if (
    !warned.has('water-mismatch') &&
    checks.waterPerPersonDayLitres !== null
  ) {
    entries.push(
      `Wasser: ${formatNumber(checks.waterPerPersonDayLitres)} L/Person/Tag`,
    );
  }
  return entries;
}

export interface ChecksPanelProps {
  warnings: readonly CalcWarning[];
  /** Raw check values, used for the green "already matches" entries. */
  checks?: CheckValues;
  tage: number;
  personen: number;
  /** Actual energy per person and day (Ist-Stand), appended to the summary line. */
  kjPerPersonDay?: number;
  /** Rendered inside the expanded card (statistics sub-expand). */
  children?: ReactNode;
}

export default function ChecksPanel({
  warnings,
  checks,
  tage,
  personen,
  kjPerPersonDay,
  children,
}: ChecksPanelProps) {
  const missingParams = tage <= 0 || personen <= 0;
  const summaryLine = missingParams
    ? '⚠️ Reisezeitraum fehlt'
    : warnings.length === 0
      ? '✓ Plausibel'
      : `⚠️ ${warnings.length} Hinweise offen`;
  const energyLine =
    !missingParams &&
    kjPerPersonDay !== undefined &&
    Number.isFinite(kjPerPersonDay)
      ? ` · ${formatNumber(Math.round(kjPerPersonDay), 0)} kJ`
      : '';
  const ok = okEntries(checks, tage, warnings);

  return (
    <details className="panel checks-panel global-disclosure-exempt">
      <summary
        className="category-summary overview-summary"
        aria-label="Übersicht ein- oder ausklappen"
      >
        <div className="overview-summary-copy">
          <h2 id="checks-heading">Übersicht</h2>
          <span className="overview-summary-line">
            {summaryLine}
            {energyLine}
          </span>
        </div>
        <DisclosureToggle />
      </summary>
      {missingParams ? (
        <p>
          Reisezeitraum fehlt: Lege unter „Einstellungen“ Personen und
          Tage fest, dann prüft die Planung die Auswahl gegen die
          Reisetage.
        </p>
      ) : warnings.length > 0 || ok.length > 0 ? (
        <>
          {warnings.length > 0 && (
            <ul className="checks-list">
              {warnings.map((warning) => (
                <li key={warning.code}>{warningText(warning)}</li>
              ))}
            </ul>
          )}
          {ok.length > 0 && (
            <ul className="checks-ok-list">
              {ok.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="checks-ok">Alles plausibel.</p>
          <p>Die eingetragenen Mengen passen zu den Reisetagen.</p>
        </>
      )}
      {children}
    </details>
  );
}
