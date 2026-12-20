/**
 * Anonymous, default-collapsed survey statistics (Phase 3, P3-W02).
 *
 * Renders counts only — no names, member IDs or per-person rows. The
 * panel is a plain `<details>` without `open`, so it starts collapsed
 * and stays covered by the group's global disclosure toggle.
 */

import type { SurveyResponses } from '../../data/models';
import { ChevronDisclosureToggle, DisclosureToggle } from '../../components/DisclosureToggle';
import type {
  SurveyBeverageOption,
  SurveyDishOption,
} from './surveyOptions';
import { computeSurveyStats } from './surveyStats';

export interface SurveyStatsPanelProps {
  responses: SurveyResponses;
  beverageOptions: readonly SurveyBeverageOption[];
  dishOptions: readonly SurveyDishOption[];
  memberCount: number;
  loaded: boolean;
  /** Nested round sub-expand inside the Übersicht card (no own panel). */
  nested?: boolean;
}

const BEVERAGE_GROUPS: readonly {
  group: SurveyBeverageOption['group'];
  label: string;
}[] = [
  { group: 'alkoholfrei', label: 'Alkoholfreie Getränke' },
  { group: 'bier', label: 'Bier' },
  { group: 'wein', label: 'Wein' },
  { group: 'drinks', label: 'Drinks' },
];

/** German average formatting, at most 2 decimals (1,5 not 1.50). */
function formatAverage(average: number): string {
  return average.toLocaleString('de-DE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function VoteList({
  title,
  entries,
  valueLabel,
  emptyLabel,
}: {
  title: string;
  entries: readonly { title: string; count: number }[];
  valueLabel: (count: number) => string;
  emptyLabel: string;
}) {
  const maxCount = Math.max(0, ...entries.map((entry) => entry.count));

  return (
    <div className="survey-stat-list">
      <h3>{title}</h3>
      {entries.length === 0 ? (
        <p className="hint">{emptyLabel}</p>
      ) : (
        <ul>
          {entries.map((entry) => (
            <li key={entry.title}>
              <span>{entry.title}</span>
              <div
                className="survey-stat-bar"
                role="img"
                aria-label={`${entry.title}: ${valueLabel(entry.count)}`}
              >
                <span
                  className="survey-stat-fill"
                  style={{ width: `${maxCount > 0 ? (entry.count / maxCount) * 100 : 0}%` }}
                />
              </div>
              <span>{valueLabel(entry.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SurveyStatsPanel({
  responses,
  beverageOptions,
  dishOptions,
  memberCount,
  loaded,
  nested = false,
}: SurveyStatsPanelProps) {
  const stats = computeSurveyStats(
    responses,
    beverageOptions,
    dishOptions,
    memberCount,
  );
  const maxBeverageWeight = Math.max(
    0,
    ...stats.beverages.map((option) => option.weight),
  );

  return (
    <details
      className={nested ? 'overview-subexpand global-disclosure-exempt' : 'panel survey-stats-panel'}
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
            <h2>📊 Statistik</h2>
            <span className="survey-stats-summary">
              {loaded ? `${stats.respondentCount} Antworten` : 'lädt …'}
            </span>
            <DisclosureToggle />
          </>
        )}
      </summary>

      <p className="hint">Anonym zusammengefasst – ohne Namen.</p>
      <p className="hint">
        Getränke werden gewichtet (keine Auswahl 0, Wenig 1, Mittel 2,
        Viel 3); die Zahl ist die Summe über alle Antworten. Ø =
        Durchschnitt pro Person, Basis ist die Gesamtzahl der Personen
        in der Gruppe (n wie bei „m/n Antworten“): Gewicht ÷{' '}
        {memberCount}.
      </p>

      {stats.respondentCount === 0 ? (
        <p>Noch keine Antworten.</p>
      ) : (
        <>
          <p>
            Ernährung: <strong>{stats.diet.all}</strong> alles,{' '}
            <strong>{stats.diet.vegetarian}</strong> vegetarisch,{' '}
            <strong>{stats.diet.vegan}</strong> vegan,{' '}
            <strong>{stats.diet.unanswered}</strong> ohne Angabe
          </p>
          <p>
            Laktosefrei: <strong>{stats.dietaryFlags.lactoseFree}</strong>,{' '}
            Glutenfrei: <strong>{stats.dietaryFlags.glutenFree}</strong>,{' '}
            Nussallergie: <strong>{stats.dietaryFlags.nutAllergy}</strong>
          </p>

          {BEVERAGE_GROUPS.map(({ group, label }) => {
            const rows = stats.beverages.filter((option) => option.group === group);
            if (rows.length === 0) return null;
            return (
              <div className="survey-stat-group" key={group}>
                <h3>{label}</h3>
                {rows.map((option) => {
                  return (
                    <div className="survey-stat-row" key={option.key}>
                      <span className="survey-stat-label">{option.label}</span>
                      <span className="survey-stat-average">
                        Ø {formatAverage(option.average)}
                      </span>
                      <div
                        className="survey-stat-bar"
                        role="img"
                        aria-label={`${option.label}: ${option.weight} Gewicht aus ${option.answered} Antworten (${option.little} wenig, ${option.medium} mittel, ${option.much} viel), Durchschnitt ${formatAverage(option.average)} pro Person bei ${memberCount} Personen`}
                      >
                        <span
                          className="survey-stat-fill"
                          style={{
                            width: `${maxBeverageWeight > 0 ? (option.weight / maxBeverageWeight) * 100 : 0}%`,
                          }}
                        />
                      </div>
                      <span className="survey-stat-value">{option.weight}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div className="survey-stat-lists">
            <VoteList
              title="Top-Favoriten"
              entries={stats.topFavourites.map((dish) => ({
                title: dish.title,
                count: dish.prefer,
              }))}
              valueLabel={(count) => `${count}×`}
              emptyLabel="Noch keine Favoriten."
            />
            <VoteList
              title="Meist-Vetos"
              entries={stats.mostVetoed.map((dish) => ({
                title: dish.title,
                count: dish.veto,
              }))}
              valueLabel={(count) => `${count}×`}
              emptyLabel="Noch keine Vetos."
            />
          </div>
        </>
      )}
    </details>
  );
}