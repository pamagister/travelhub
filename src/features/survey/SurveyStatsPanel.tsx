/**
 * Anonymous, default-collapsed survey statistics (Phase 3, P3-W02).
 *
 * Renders counts only — no names, member IDs or per-person rows. The
 * panel is a plain `<details>` without `open`, so it starts collapsed
 * and stays covered by the group's global disclosure toggle.
 */

import type { SurveyResponses } from '../../data/models';
import { DisclosureToggle } from '../../components/DisclosureToggle';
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
}: SurveyStatsPanelProps) {
  const stats = computeSurveyStats(
    responses,
    beverageOptions,
    dishOptions,
    memberCount,
  );

  return (
    <details className="panel survey-stats-panel">
      <summary
        className="category-summary"
        aria-label="Statistik ein- oder ausklappen"
      >
        <h2>📊 Statistik</h2>
        <span className="survey-stats-summary">
          {loaded ? `${stats.respondentCount} Antworten` : 'lädt …'}
        </span>
        <DisclosureToggle />
      </summary>

      <p className="hint">Anonym zusammengefasst – ohne Namen.</p>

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
                  const total = option.answered;
                  return (
                    <div className="survey-stat-row" key={option.key}>
                      <span className="survey-stat-label">{option.label}</span>
                      <div
                        className="survey-stat-bar"
                        role="img"
                        aria-label={`${option.label}: ${option.none} nichts, ${option.medium} mittel, ${option.much} viel`}
                      >
                        {total > 0 && option.none > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-none"
                            style={{ width: `${(option.none / total) * 100}%` }}
                          />
                        )}
                        {total > 0 && option.medium > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-medium"
                            style={{ width: `${(option.medium / total) * 100}%` }}
                          />
                        )}
                        {total > 0 && option.much > 0 && (
                          <span
                            className="survey-stat-segment survey-stat-much"
                            style={{ width: `${(option.much / total) * 100}%` }}
                          />
                        )}
                      </div>
                      <span className="survey-stat-value">{option.answered}</span>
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