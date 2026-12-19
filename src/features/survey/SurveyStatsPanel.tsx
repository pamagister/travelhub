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
import { DRINK_WEIGHTS } from './surveyWeights';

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
  { group: 'bier', label: 'Bier' },
  { group: 'wein', label: 'Wein' },
  { group: 'drinks', label: 'Drinks' },
];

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
        Viel 3); die Zahl ist die Summe über alle Antworten.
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

          {BEVERAGE_GROUPS.map(({ group, label }) => {
            const rows = stats.beverages.filter((option) => option.group === group);
            if (rows.length === 0) return null;
            return (
              <div className="survey-stat-group" key={group}>
                <h3>{label}</h3>
                {rows.map((option) => {
                  const littleWeight = option.little * DRINK_WEIGHTS.little;
                  const mediumWeight = option.medium * DRINK_WEIGHTS.medium;
                  const muchWeight = option.much * DRINK_WEIGHTS.much;
                  return (
                    <div className="survey-stat-row" key={option.key}>
                      <span className="survey-stat-label">{option.label}</span>
                      <div
                        className="survey-stat-bar"
                        role="img"
                        aria-label={`${option.label}: ${option.weight} Gewicht aus ${option.answered} Antworten (${option.little} wenig, ${option.medium} mittel, ${option.much} viel)`}
                      >
                        {option.weight > 0 && littleWeight > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-little"
                            style={{ width: `${(littleWeight / option.weight) * 100}%` }}
                          />
                        )}
                        {option.weight > 0 && mediumWeight > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-medium"
                            style={{ width: `${(mediumWeight / option.weight) * 100}%` }}
                          />
                        )}
                        {option.weight > 0 && muchWeight > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-much"
                            style={{ width: `${(muchWeight / option.weight) * 100}%` }}
                          />
                        )}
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