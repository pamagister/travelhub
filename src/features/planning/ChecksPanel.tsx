/**
 * Plausibility checks panel (Phase 4, P4-W05; §9).
 *
 * Renders the structured warnings from `calc/` (`calculateTrip`
 * result.warnings) with German texts showing expected vs. actual
 * numbers. Calc warning codes stay English in `calc/`; the mapping
 * to German lives here in the UI layer (D12). Warnings never block
 * anything. The panel is the planning section's "Übersicht" card:
 * collapsed second line carries the plausibility status, the card
 * is exempt from the global disclosure toggle, and children (the
 * statistics sub-expand) render at the end of the expanded card.
 */

import type { ReactNode } from 'react';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { CalcWarning, CalcWarningCode } from '../../calc/types';
import { formatNumber } from './format';

const WARNING_TEXTS: Record<
  CalcWarningCode,
  (warning: CalcWarning) => string
> = {
  'breakfast-main-mismatch': (warning) =>
    `Hauptfrühstücke: geplant ${formatNumber(warning.actual, 0)}, erwartet ${formatNumber(warning.expected, 0)} (das entspricht der Anzahl der Tage).`,
  'breakfast-addon-mismatch': (warning) =>
    `Frühstücks-Extras: geplant ${formatNumber(warning.actual, 0)}, erwartet ungefähr ${formatNumber(warning.expected, 0)} (Abweichung um höchstens 1 ist in Ordnung).`,
  'snack-mismatch': (warning) =>
    `Snacks: geplant ${formatNumber(warning.actual, 0)}, erwartet ${formatNumber(warning.expected, 0)}.`,
  'dinner-mismatch': (warning) =>
    `Abendessen: geplant ${formatNumber(warning.actual, 0)}, erwartet ${formatNumber(warning.expected, 0)}.`,
  'water-mismatch': (warning) =>
    `Wasser: geplant ${formatNumber(warning.actual)} L/Person/Tag, Ziel ungefähr ${formatNumber(warning.expected)} L/Person/Tag.`,
  'drinks-too-few': (warning) =>
    `Drinks: geplant ${formatNumber(warning.actual)} Runden/Tag, mindestens ${formatNumber(warning.expected, 0)} Runde/Tag erwartet.`,
  'drinks-too-many': (warning) =>
    `Drinks: geplant ${formatNumber(warning.actual)} Runden/Tag, höchstens ${formatNumber(warning.expected, 0)} Runden/Tag erwartet.`,
};

/** German text for one calc warning, with expected vs. actual numbers. */
export function warningText(warning: CalcWarning): string {
  return WARNING_TEXTS[warning.code](warning);
}

export interface ChecksPanelProps {
  warnings: readonly CalcWarning[];
  tage: number;
  personen: number;
  /** Rendered inside the expanded card (statistics sub-expand). */
  children?: ReactNode;
}

export default function ChecksPanel({
  warnings,
  tage,
  personen,
  children,
}: ChecksPanelProps) {
  const missingParams = tage <= 0 || personen <= 0;
  const summaryLine = missingParams
    ? '⚠️ Reisezeitraum fehlt'
    : warnings.length === 0
      ? '✓ Plausibel'
      : `⚠️ ${warnings.length} Hinweise offen`;

  return (
    <details className="panel checks-panel global-disclosure-exempt">
      <summary
        className="category-summary overview-summary"
        aria-label="Übersicht ein- oder ausklappen"
      >
        <div className="overview-summary-copy">
          <h2 id="checks-heading">Übersicht</h2>
          <span className="overview-summary-line">{summaryLine}</span>
        </div>
        <DisclosureToggle />
      </summary>
      {missingParams ? (
        <p>
          Reisezeitraum fehlt: Lege unter „Einstellungen“ Personen und
          Tage fest, dann prüft die Planung die Auswahl gegen die
          Reisetage.
        </p>
      ) : warnings.length === 0 ? (
        <>
          <p className="checks-ok">Alles plausibel.</p>
          <p>Die eingetragenen Mengen passen zu den Reisetagen.</p>
        </>
      ) : (
        <ul className="checks-list">
          {warnings.map((warning) => (
            <li key={warning.code}>{warningText(warning)}</li>
          ))}
        </ul>
      )}
      {children}
    </details>
  );
}
