/**
 * Personal survey screen (Phase 3, P3-W01).
 *
 * Members answer only their own entry: diet toggles, per-beverage
 * nichts/mittel/viel choices and dish votes (veto / neutral / favourite).
 * Every tap writes one leaf through the repository (autosave); the first
 * snapshot gates all controls so a stale default can never overwrite a
 * stored answer. Dish groups start collapsed; the statistics panel above
 * aggregates all responses anonymously.
 */

import { useEffect, useMemo, useState } from 'react';

import type {
  DishVote,
  DrinkPreference,
  SurveyDiet,
  SurveyResponses,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { PlanningCatalog } from '../planning/PlanningScreen';
import {
  getSurveyBeverageOptions,
  getSurveyDishOptions,
  type SurveyBeverageOption,
  type SurveyDishOption,
} from './surveyOptions';
import SurveyStatsPanel from './SurveyStatsPanel';

export interface SurveyScreenProps {
  repositories: Pick<GroupRepositories, 'survey'>;
  catalog: PlanningCatalog;
  memberId: string;
  memberCount: number;
  onWriteError: () => void;
}

type DishFilter = 'all' | 'favorites' | 'vetoes';

const PREFERENCE_LABELS: Record<DrinkPreference, string> = {
  none: 'Nichts',
  medium: 'Mittel',
  much: 'Viel',
};

const BEVERAGE_GROUPS: readonly {
  group: SurveyBeverageOption['group'];
  label: string;
}[] = [
  { group: 'bier', label: 'Bier' },
  { group: 'wein', label: 'Wein' },
  { group: 'drinks', label: 'Drinks' },
];

function VoteIcon({ kind }: { kind: DishVote | 'neutral' }) {
  if (kind === 'veto') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    );
  }
  if (kind === 'prefer') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5 10 17.5 19 7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M5 12h14" />
    </svg>
  );
}

interface DishVoteRowProps {
  title: string;
  vote: DishVote | undefined;
  disabled: boolean;
  onVote: (vote: DishVote | null) => void;
}

function DishVoteRow({ title, vote, disabled, onVote }: DishVoteRowProps) {
  const options: {
    value: DishVote | null;
    label: string;
    icon: DishVote | 'neutral';
    className: string;
  }[] = [
    { value: 'veto', label: 'Veto', icon: 'veto', className: 'is-veto' },
    { value: null, label: 'neutral', icon: 'neutral', className: 'is-neutral' },
    { value: 'prefer', label: 'Favorit', icon: 'prefer', className: 'is-prefer' },
  ];
  return (
    <li className="survey-dish-row">
      <span className="survey-dish-title">{title}</span>
      <div
        className="vote-control"
        role="group"
        aria-label={`${title}: Abstimmung`}
      >
        {options.map((option) => {
          const selected =
            option.value === null
              ? vote === undefined
              : vote === option.value;
          return (
            <button
              key={option.label}
              type="button"
              className={`vote-button ${option.className} ${selected ? 'is-selected' : ''}`}
              aria-pressed={selected}
              aria-label={`${title}: ${option.label}`}
              disabled={disabled}
              onClick={() => onVote(selected ? null : option.value)}
            >
              <VoteIcon kind={option.icon} />
            </button>
          );
        })}
      </div>
    </li>
  );
}

export default function SurveyScreen({
  repositories,
  catalog,
  memberId,
  memberCount,
  onWriteError,
}: SurveyScreenProps) {
  const [responses, setResponses] = useState<SurveyResponses>({});
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DishFilter>('all');
  const [resetConfirming, setResetConfirming] = useState(false);

  const beverageOptions = useMemo(
    () => getSurveyBeverageOptions(catalog),
    [catalog],
  );
  const dishOptions = useMemo(
    () => getSurveyDishOptions(catalog),
    [catalog],
  );

  useEffect(
    () =>
      repositories.survey.subscribeSurvey((snapshot) => {
        setResponses(snapshot);
        setLoaded(true);
      }),
    [repositories],
  );

  const own = responses[memberId] ?? {};
  const ownBeverages = own.beverages ?? {};
  const ownDishVotes = own.dishVotes ?? {};

  const answeredDrinkCount = beverageOptions.filter(
    (option) => ownBeverages[option.key] !== undefined,
  ).length;
  const answeredMainCount =
    (own.diet !== undefined ? 1 : 0) + answeredDrinkCount;
  const mainTotal = 1 + beverageOptions.length;
  const dishVoteCount = dishOptions.filter(
    (option) => ownDishVotes[option.id] !== undefined,
  ).length;

  const query = search.trim().toLocaleLowerCase('de-DE');
  const visibleDishes = useMemo(() => {
    const filtered = dishOptions.filter((dish) => {
      if (filter === 'favorites' && ownDishVotes[dish.id] !== 'prefer') {
        return false;
      }
      if (filter === 'vetoes' && ownDishVotes[dish.id] !== 'veto') {
        return false;
      }
      if (query.length === 0) return true;
      return dish.title.toLocaleLowerCase('de-DE').includes(query);
    });
    return filtered;
  }, [dishOptions, filter, ownDishVotes, query]);

  const isFiltering = query.length > 0 || filter !== 'all';

  const groupCounts = (group: SurveyDishOption['group']) => {
    const items = dishOptions.filter((dish) => dish.group === group);
    return {
      favorites: items.filter((dish) => ownDishVotes[dish.id] === 'prefer').length,
      vetoes: items.filter((dish) => ownDishVotes[dish.id] === 'veto').length,
    };
  };
  const snacks = groupCounts('snack');
  const dinners = groupCounts('dinner');
  const totalFavorites = dishOptions.filter(
    (dish) => ownDishVotes[dish.id] === 'prefer',
  ).length;
  const totalVetoes = dishOptions.filter(
    (dish) => ownDishVotes[dish.id] === 'veto',
  ).length;

  const runWrite = (action: () => Promise<void>): void => {
    void action().catch(onWriteError);
  };

  const setDiet = (diet: SurveyDiet | null): void =>
    runWrite(() => repositories.survey.setDiet(memberId, diet));

  const setBeverage = (
    option: SurveyBeverageOption,
    value: DrinkPreference | null,
  ): void =>
    runWrite(() =>
      repositories.survey.setBeveragePreference(memberId, option.key, value),
    );

  const setDishVote = (recipeId: string, vote: DishVote | null): void =>
    runWrite(() => repositories.survey.setDishVote(memberId, recipeId, vote));

  const confirmReset = (): void => {
    setResetConfirming(false);
    const votes = dishOptions.filter(
      (dish) => ownDishVotes[dish.id] !== undefined,
    );
    if (votes.length === 0) return;
    runWrite(async () => {
      await Promise.all(
        votes.map((dish) =>
          repositories.survey.setDishVote(memberId, dish.id, null),
        ),
      );
    });
  };

  const renderBeverageGroup = (
    group: SurveyBeverageOption['group'],
    label: string,
  ) => (
    <div className="survey-beverage-group" key={group}>
      <h3>{label}</h3>
      {beverageOptions
        .filter((option) => option.group === group)
        .map((option) => (
          <div className="survey-beverage-row" key={option.key}>
            <span className="survey-beverage-title">{option.label}</span>
            <div
              className="segmented-control"
              role="group"
              aria-label={`${option.label}: Getränkepräferenz`}
            >
              {(Object.keys(PREFERENCE_LABELS) as DrinkPreference[]).map(
                (value) => {
                  const selected = ownBeverages[option.key] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`segmented-button segmented-${value} ${
                        selected ? 'is-selected' : ''
                      }`}
                      aria-pressed={selected}
                      aria-label={`${option.label}: ${PREFERENCE_LABELS[value]}`}
                      disabled={!loaded}
                      onClick={() =>
                        setBeverage(option, selected ? null : value)
                      }
                    >
                      {PREFERENCE_LABELS[value]}
                    </button>
                  );
                },
              )}
            </div>
          </div>
        ))}
    </div>
  );

  const renderDishRow = (dish: SurveyDishOption) => (
    <DishVoteRow
      key={dish.id}
      title={dish.title}
      vote={ownDishVotes[dish.id]}
      disabled={!loaded}
      onVote={(vote) => setDishVote(dish.id, vote)}
    />
  );

  return (
    <div className="survey-screen">
      <SurveyStatsPanel
        responses={responses}
        beverageOptions={beverageOptions}
        dishOptions={dishOptions}
        memberCount={memberCount}
        loaded={loaded}
      />

      <section className="panel" aria-labelledby="survey-own-heading">
        <h2 id="survey-own-heading">Deine Angaben</h2>
        <p className="hint">
          Du bearbeitest nur deine eigenen Angaben. Oben zählt die Statistik
          anonym alle zusammen.
        </p>
        <div
          className="survey-progress"
          role="progressbar"
          aria-label={`Ernährung und Getränke: ${answeredMainCount} von ${mainTotal} Angaben`}
          aria-valuemin={0}
          aria-valuemax={mainTotal}
          aria-valuenow={answeredMainCount}
        >
          <div className="survey-progress-track">
            <span
              className="survey-progress-fill"
              style={{
                width: `${mainTotal > 0 ? (answeredMainCount / mainTotal) * 100 : 0}%`,
              }}
            />
          </div>
          <span className="survey-progress-text">
            Ernährung &amp; Getränke: {answeredMainCount} von {mainTotal} Angaben
          </span>
        </div>
        <p className="hint survey-dishes-optional">
          Gerichte sind optional — ohne Wertung zählen sie als neutral
          ({dishVoteCount} von {dishOptions.length} bewertet).
        </p>

        <details className="category-section" open>
          <summary className="category-summary">
            <h2>Ernährung</h2>
            <span className="survey-section-hint">
              {own.diet === undefined
                ? 'noch nicht gewählt'
                : own.diet === 'vegetarian'
                  ? 'vegetarisch'
                  : 'vegan'}
            </span>
            <DisclosureToggle />
          </summary>
          <div className="survey-diet-grid">
            <button
              type="button"
              className={`diet-toggle ${own.diet === 'vegetarian' ? 'is-selected' : ''}`}
              aria-pressed={own.diet === 'vegetarian'}
              disabled={!loaded}
              onClick={() => setDiet(own.diet === 'vegetarian' ? null : 'vegetarian')}
            >
              Vegetarisch
            </button>
            <button
              type="button"
              className={`diet-toggle ${own.diet === 'vegan' ? 'is-selected' : ''}`}
              aria-pressed={own.diet === 'vegan'}
              disabled={!loaded}
              onClick={() => setDiet(own.diet === 'vegan' ? null : 'vegan')}
            >
              Vegan
            </button>
          </div>
          <p className="hint">Erneut tippen setzt die Auswahl zurück.</p>
        </details>

        <details className="category-section" open>
          <summary className="category-summary">
            <h2>Getränke</h2>
            <span className="survey-section-hint">
              {answeredDrinkCount} von {beverageOptions.length} beantwortet
            </span>
            <DisclosureToggle />
          </summary>
          {BEVERAGE_GROUPS.map(({ group, label }) =>
            renderBeverageGroup(group, label),
          )}
        </details>
      </section>

      <section className="panel" aria-labelledby="survey-dishes-heading">
        <h2 id="survey-dishes-heading">Gerichte</h2>
        <p className="hint">
          Zwischenmahlzeit und Abendessen. Neutral ist der Default und wird
          nicht gespeichert.
        </p>

        <div className="survey-dishes-toolbar">
          <div className="survey-search">
            <label htmlFor="survey-dish-search">Suchen</label>
            <input
              id="survey-dish-search"
              type="search"
              value={search}
              placeholder="Gericht suchen"
              disabled={!loaded}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div
            className="filter-chips"
            role="group"
            aria-label="Gerichte nach eigener Abstimmung filtern"
          >
            {(
              [
                ['all', 'Alle'],
                ['favorites', 'Nur Favoriten'],
                ['vetoes', 'Nur Vetos'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`filter-chip ${filter === value ? 'is-selected' : ''}`}
                aria-pressed={filter === value}
                disabled={!loaded}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="survey-reset-button"
            disabled={!loaded || dishVoteCount === 0}
            onClick={() => setResetConfirming(true)}
          >
            Eigene Abstimmung zurücksetzen
          </button>
        </div>

        {resetConfirming && (
          <div
            className="survey-reset-confirm"
            role="group"
            aria-labelledby="survey-reset-heading"
          >
            <h3 id="survey-reset-heading">Eigene Gerichte abstimmen?</h3>
            <p>
              Alle deine Favoriten und Vetos werden gelöscht (Rückgänger:
              neutral). Ernährung und Getränke bleiben unverändert.
            </p>
            <button type="button" onClick={confirmReset}>
              Zurücksetzen bestätigen
            </button>{' '}
            <button type="button" onClick={() => setResetConfirming(false)}>
              Abbrechen
            </button>
          </div>
        )}

        <details className="category-section">
          <summary className="category-summary">
            <h3>Gerichte abstimmen</h3>
            <span className="survey-section-hint">
              {dishOptions.length} Gerichte · {totalFavorites} Favoriten,{' '}
              {totalVetoes} Veto
            </span>
            <DisclosureToggle />
          </summary>
          {isFiltering ? (
            visibleDishes.length === 0 ? (
              <p className="hint">Keine Gerichte gefunden.</p>
            ) : (
              <ul className="survey-dish-list">
                {visibleDishes.map(renderDishRow)}
              </ul>
            )
          ) : (
            <>
              <details className="category-section survey-dish-group">
                <summary className="category-summary">
                  <h4>Zwischenmahlzeit</h4>
                  <span className="survey-section-hint">
                    {snacks.favorites} Favoriten · {snacks.vetoes} Veto
                  </span>
                  <DisclosureToggle />
                </summary>
                <ul className="survey-dish-list">
                  {dishOptions
                    .filter((dish) => dish.group === 'snack')
                    .map(renderDishRow)}
                </ul>
              </details>
              <details className="category-section survey-dish-group">
                <summary className="category-summary">
                  <h4>Abendessen</h4>
                  <span className="survey-section-hint">
                    {dinners.favorites} Favoriten · {dinners.vetoes} Veto
                  </span>
                  <DisclosureToggle />
                </summary>
                <ul className="survey-dish-list">
                  {dishOptions
                    .filter((dish) => dish.group === 'dinner')
                    .map(renderDishRow)}
                </ul>
              </details>
            </>
          )}
        </details>
      </section>
    </div>
  );
}