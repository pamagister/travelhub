/**
 * Personal survey screen (Phase 3, P3-W01).
 *
 * Members answer only their own entry: diet toggles, per-beverage
 * little/medium/much choices (weights 1/2/3 in the statistics; no
 * selection is the default at weight 0) and dish votes
 * (veto / neutral / super).
 * Every tap writes one leaf through the repository (autosave); the first
 * snapshot gates all controls so a stale default can never overwrite a
 * stored answer. Dish groups start collapsed; the statistics panel above
 * aggregates all responses anonymously.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type {
  BringItem,
  DishVote,
  DrinkPreference,
  SurveyDiet,
  SurveyDietaryFlag,
  SurveyResponses,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import { Button } from '../../components/Button';
import { DishVoteIcon, type DishVoteIconKind } from '../../components/DishVoteIcons';
import { DrinkQuantityIcon, type DrinkQuantityIconKind } from '../../components/DrinkQuantityIcons';
import type { PlanningCatalog } from '../planning/PlanningScreen';
import { DRINK_LABELS } from './surveyWeights';
import {
  getSurveyBeverageOptions,
  getSurveyDishOptions,
  type SurveyBeverageOption,
  type SurveyDishOption,
} from './surveyOptions';
import SurveyStatsPanel from './SurveyStatsPanel';
import { surveyOverviewStatus } from './overviewStatus';
import { filterSurveyResponses, computeSurveyStats } from './surveyStats';

export interface SurveyScreenProps {
  repositories: Pick<GroupRepositories, 'survey'> & {
    bringItems: Pick<GroupRepositories['bringItems'], 'subscribeBringItems'>;
  };
  catalog: PlanningCatalog;
  memberId: string;
  memberCount: number;
  /**
   * Member IDs that count as persons. Unclaimed guest aliases are not
   * real people and must not inflate or deflate the respondent counts
   * (a claimed guest is a real member again and stays listed).
   */
  eligibleMemberIds?: readonly string[];
  onWriteError: () => void;
  /** Mitbringen block, rendered as first item below the Übersicht card. */
  mitbringenSlot?: ReactNode;
}

type DishFilter = 'all' | 'favorites' | 'vetoes';

const BEVERAGE_GROUPS: readonly {
  group: SurveyBeverageOption['group'];
  label: string;
}[] = [
  { group: 'alkoholfrei', label: 'Alkoholfreie Getränke' },
  { group: 'bier', label: 'Bier' },
  { group: 'wein', label: 'Wein' },
  { group: 'drinks', label: 'Drinks' },
];

/** Optional extras in the Ernährung card; toggles, not mandatory answers. */
const DIETARY_FLAGS: readonly {
  key: SurveyDietaryFlag;
  label: string;
  emoji: string;
}[] = [
  { key: 'lactoseFree', label: 'Laktosefrei', emoji: '🥛' },
  { key: 'glutenFree', label: 'Glutenfrei', emoji: '🌾' },
  { key: 'nutAllergy', label: 'Nussallergie', emoji: '🥜' },
];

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
    icon: DishVoteIconKind;
    className: string;
  }[] = [
    { value: 'veto', label: 'Veto', icon: 'veto', className: 'is-veto' },
    { value: null, label: 'Neutral', icon: 'neutral', className: 'is-neutral' },
    { value: 'prefer', label: 'Super', icon: 'prefer', className: 'is-prefer' },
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
              <DishVoteIcon kind={option.icon} />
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
  eligibleMemberIds,
  onWriteError,
  mitbringenSlot,
}: SurveyScreenProps) {
  const [responses, setResponses] = useState<SurveyResponses>({});
  const [bringItems, setBringItems] = useState<Record<string, BringItem>>({});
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
  useEffect(
    () => repositories.bringItems.subscribeBringItems(setBringItems),
    [repositories],
  );

  const own = responses[memberId] ?? {};
  const ownBeverages = own.beverages ?? {};
  const ownDishVotes = own.dishVotes ?? {};

  const eligibleSet = useMemo(
    () => (eligibleMemberIds ? new Set(eligibleMemberIds) : null),
    [eligibleMemberIds],
  );
  // Guest aliases without a device mapping are not respondents; their
  // (possibly stale) votes are filtered out of every count and the
  // statistics instead of being counted as a third person.
  const visibleResponses = useMemo(
    () => (eligibleSet ? filterSurveyResponses(responses, eligibleSet) : responses),
    [eligibleSet, responses],
  );
  const eligibleCount = eligibleMemberIds?.length ?? memberCount;

  const answeredDrinkCount = beverageOptions.filter(
    (option) => ownBeverages[option.key] !== undefined,
  ).length;
  const dietLabel =
    own.diet === undefined
      ? 'offen'
      : own.diet === 'all'
        ? 'alles'
        : own.diet === 'vegetarian'
          ? 'vegetarisch'
          : 'vegan';
  const dishVoteCount = dishOptions.filter(
    (option) => ownDishVotes[option.id] !== undefined,
  ).length;
  const respondentCount = computeSurveyStats(
    visibleResponses,
    beverageOptions,
    dishOptions,
    eligibleCount,
  ).respondentCount;
  const activeBringItems = Object.values(bringItems).filter((item) => item.active);
  const packedBringItems = activeBringItems.filter((item) => {
    const assigned = Object.values(item.assignments).reduce(
      (sum, entry) => sum + entry.quantity,
      0,
    );
    return assigned >= item.requiredQuantity;
  }).length;

  const overviewStatus = surveyOverviewStatus({
    packedBringItems,
    activeBringItems: activeBringItems.length,
    respondentCount,
    eligibleCount,
    dietAnswered: own.diet !== undefined,
  });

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

  const setDietaryFlag = (
    flag: SurveyDietaryFlag,
    value: boolean,
  ): void =>
    runWrite(() => repositories.survey.setDietaryFlag(memberId, flag, value));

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
              className="vote-control"
              role="group"
              aria-label={`${option.label}: Getränkepräferenz`}
            >
              {(Object.keys(DRINK_LABELS) as DrinkPreference[]).map(
                (value) => {
                  const selected = ownBeverages[option.key] === value;
                  const icon: DrinkQuantityIconKind = value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`vote-button beverage-${value} ${
                        selected ? 'is-selected' : ''
                      }`}
                      aria-pressed={selected}
                      aria-label={`${option.label}: ${DRINK_LABELS[value]}`}
                      disabled={!loaded}
                      onClick={() =>
                        setBeverage(option, selected ? null : value)
                      }
                    >
                      <DrinkQuantityIcon kind={icon} />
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
      <details className="panel survey-overview global-disclosure-exempt" aria-labelledby="survey-overview-heading">
        <summary
          className="category-summary overview-summary"
          aria-label="Übersicht ein- oder ausklappen"
        >
          <div className="overview-summary-copy">
            <h2 id="survey-overview-heading">Übersicht</h2>
            <span className="overview-summary-line">
              {loaded ? overviewStatus : 'lädt …'}
            </span>
          </div>
          <DisclosureToggle />
        </summary>
        <p>
          Ernährung: {dietLabel} · Gerichte: {dishVoteCount}{' '}
          bewertet
        </p>
        <SurveyStatsPanel
          responses={visibleResponses}
          beverageOptions={beverageOptions}
          dishOptions={dishOptions}
          memberCount={eligibleCount}
          loaded={loaded}
          nested
        />
      </details>

      {mitbringenSlot}

      <details className="panel category-section">
        <summary className="category-summary">
          <h2>Ernährung</h2>
          <span className="survey-section-hint">
            {own.diet === undefined
              ? 'noch nicht gewählt'
              : own.diet === 'all'
                ? 'alles'
                : own.diet === 'vegetarian'
                  ? 'vegetarisch'
                  : 'vegan'}
          </span>
          <DisclosureToggle />
        </summary>
        <div className="survey-diet-grid">
          {([
            ['all', 'Alles'],
            ['vegetarian', 'Vegetarisch'],
            ['vegan', 'Vegan'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`diet-toggle diet-${value} ${own.diet === value ? 'is-selected' : ''}`}
              aria-pressed={own.diet === value}
              disabled={!loaded}
              onClick={() => setDiet(own.diet === value ? null : value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          className="survey-diet-extra"
          role="group"
          aria-label="Zusätzliche Angaben (optional)"
        >
          {DIETARY_FLAGS.map(({ key, label, emoji }) => {
            const selected = own.dietaryFlags?.[key] === true;
            return (
              <button
                key={key}
                type="button"
                className={`diet-toggle ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                disabled={!loaded}
                onClick={() => setDietaryFlag(key, !selected)}
              >
                {emoji} {label}
              </button>
            );
          })}
        </div>
        <p className="hint">
          Zusatzangaben sind optional. Erneut tippen setzt die Auswahl
          zurück.
        </p>
      </details>

      <details className="panel category-section">
        <summary className="category-summary">
          <h2>Getränke</h2>
          <span className="survey-section-hint">
            {answeredDrinkCount} von {beverageOptions.length} gewählt
          </span>
          <DisclosureToggle />
        </summary>
        <p className="hint">
          Auswahl = Menge: Keine Auswahl 0 · Wenig 1 · Mittel 2 · Viel 3
          (Summe in der Statistik).
        </p>
        {BEVERAGE_GROUPS.map(({ group, label }) =>
          renderBeverageGroup(group, label),
        )}
      </details>

      <details className="panel category-section">
        <summary className="category-summary">
          <h2>Gerichte</h2>
          <span className="survey-section-hint">
            {dishOptions.length} Gerichte · {totalFavorites} Favoriten,{' '}
            {totalVetoes} Veto
          </span>
          <DisclosureToggle />
        </summary>
        <p className="hint">
          Veto (−) · Neutral (○) · Super (+). Neutral ist der Default und
          wird nicht gespeichert.
        </p>
        <p className="hint survey-dishes-optional">
          Gerichte sind optional — ohne Wertung zählen sie als neutral
          ({dishVoteCount} von {dishOptions.length} bewertet).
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
          <Button variant="danger"
            type="button"
            className="survey-reset-button"
            disabled={!loaded || dishVoteCount === 0}
            onClick={() => setResetConfirming(true)}
          >
            Eigene Abstimmung zurücksetzen
          </Button>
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
            <Button variant="danger" type="button" onClick={confirmReset}>
              Zurücksetzen bestätigen
            </Button>{' '}
            <Button variant="secondary" type="button" onClick={() => setResetConfirming(false)}>
              Abbrechen
            </Button>
          </div>
        )}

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
            <div className="survey-dish-group">
              <div className="survey-dish-group-heading"><h4>Zwischenmahlzeit</h4>
                <span className="survey-section-hint">{snacks.favorites} Favoriten · {snacks.vetoes} Veto</span></div>
              <ul className="survey-dish-list">{dishOptions.filter((dish) => dish.group === 'snack').map(renderDishRow)}</ul>
            </div>
            <div className="survey-dish-group">
              <div className="survey-dish-group-heading"><h4>Abendessen</h4>
                <span className="survey-section-hint">{dinners.favorites} Favoriten · {dinners.vetoes} Veto</span></div>
              <ul className="survey-dish-list">{dishOptions.filter((dish) => dish.group === 'dinner').map(renderDishRow)}</ul>
            </div>
          </>
        )}
      </details>
    </div>
  );
}