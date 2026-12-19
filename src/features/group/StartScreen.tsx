/**
 * Group start page: link tiles to every section, each with one
 * small status line derived live from the same repositories the
 * sections use. The first incomplete step of the workflow chain
 * (see `startStatus.ts`) is highlighted as next; tiles stay in fixed
 * menu order and remain clickable at all times. The Abstimmung tile
 * shows the same status line as the survey "Übersicht" card, counting
 * only eligible persons (unclaimed guest aliases are excluded).
 */

import { useEffect, useMemo, useState } from 'react';

import { calculateTrip } from '../../calc/calculate';
import { computeBalances, computeSimplifiedTransfers } from '../../calc/expenses';
import {
  EMPTY_SELECTIONS,
  type BringItem,
  type Expense,
  type ExpenseSettlement,
  type ManualItem,
  type PlanSelections,
  type ShoppingOverrides,
  type ShoppingState,
  type SurveyResponses,
  type TripParams,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import {
  effectiveBeverageValues,
  type PlanningCatalog,
} from '../planning/PlanningScreen';
import { effectiveNonFoodValues } from '../planning/NonFoodSection';
import { manualShoppingStateKey } from '../shopping/shoppingKeys';
import {
  getSurveyBeverageOptions,
  getSurveyDishOptions,
} from '../survey/surveyOptions';
import { computeSurveyStats, filterSurveyResponses } from '../survey/surveyStats';
import { computeStartTiles, nextStepSection } from './startStatus';

export interface StartScreenProps {
  repositories: Pick<
    GroupRepositories,
    | 'plan'
    | 'survey'
    | 'bringItems'
    | 'shoppingState'
    | 'shoppingOverrides'
    | 'manualItems'
    | 'expenses'
  >;
  catalog: PlanningCatalog;
  params: TripParams;
  memberId: string;
  memberCount: number;
  /**
   * Member IDs that count as persons. Unclaimed guest aliases are not
   * real people and must not inflate/deflate the "X/Y Antworten" counter.
   */
  eligibleMemberIds?: readonly string[];
  /** Section ids are the group menu ids; the caller switches section. */
  onOpenSection: (section: string) => void;
}

export default function StartScreen({
  repositories,
  catalog,
  params,
  memberId,
  memberCount,
  eligibleMemberIds,
  onOpenSection,
}: StartScreenProps) {
  const [selections, setSelections] = useState<PlanSelections>(EMPTY_SELECTIONS);
  const [responses, setResponses] = useState<SurveyResponses>({});
  const [bringItems, setBringItems] = useState<Record<string, BringItem>>({});
  const [shoppingState, setShoppingState] = useState<ShoppingState>({});
  const [overrides, setOverrides] = useState<ShoppingOverrides>({});
  const [manualItems, setManualItems] = useState<Record<string, ManualItem>>({});
  const [expenses, setExpenses] = useState<Record<string, Expense>>({});
  const [settlements, setSettlements] = useState<Record<string, ExpenseSettlement>>({});

  useEffect(() => repositories.plan.subscribeSelections(setSelections), [repositories]);
  useEffect(() => repositories.survey.subscribeSurvey(setResponses), [repositories]);
  useEffect(() => repositories.bringItems.subscribeBringItems(setBringItems), [repositories]);
  useEffect(() => repositories.shoppingState.subscribeShoppingState(setShoppingState), [repositories]);
  useEffect(() => repositories.shoppingOverrides.subscribeShoppingOverrides(setOverrides), [repositories]);
  useEffect(() => repositories.manualItems.subscribeManualItems(setManualItems), [repositories]);
  useEffect(() => repositories.expenses.subscribeExpenses(setExpenses), [repositories]);
  useEffect(() => repositories.expenses.subscribeSettlements(setSettlements), [repositories]);

  const eligibleSet = useMemo(
    () => (eligibleMemberIds ? new Set(eligibleMemberIds) : null),
    [eligibleMemberIds],
  );
  // Guest aliases without a device mapping are not respondents; their
  // (possibly stale) votes are filtered out of every count instead of
  // being counted as an extra person.
  const visibleResponses = useMemo(
    () => (eligibleSet ? filterSurveyResponses(responses, eligibleSet) : responses),
    [eligibleSet, responses],
  );
  const eligibleCount = eligibleMemberIds?.length ?? memberCount;

  const tiles = useMemo(() => {
    const beverageOptions = getSurveyBeverageOptions(catalog);
    const dishOptions = getSurveyDishOptions(catalog);
    const stats = computeSurveyStats(
      visibleResponses,
      beverageOptions,
      dishOptions,
      eligibleCount,
    );
    const own = visibleResponses[memberId] ?? {};
    const ownBeverages = own.beverages ?? {};
    const ownAnswered =
      (own.diet !== undefined ? 1 : 0) +
      beverageOptions.filter((option) => ownBeverages[option.key] !== undefined).length;

    const activeBringItems = Object.values(bringItems).filter((item) => item.active);
    const packedBringItems = activeBringItems.filter((item) => {
      const assigned = Object.values(item.assignments).reduce(
        (sum, entry) => sum + entry.quantity,
        0,
      );
      return assigned >= item.requiredQuantity;
    }).length;

    const catalogForCalc = {
      foods: catalog.foods,
      recipes: catalog.recipes,
      shopping: catalog.shoppingItems,
    };
    const calculation = calculateTrip(
      {
        personen: params.personen,
        tage: params.tage,
        antialkoholiker: params.antialkoholiker,
        breakfast: selections.breakfast,
        snacks: selections.snacks,
        dinners: selections.dinners,
        drinkRounds: selections.drinkRounds,
        beverages: effectiveBeverageValues(catalog.shoppingItems, selections.beverages),
        nonFood: effectiveNonFoodValues(
          catalog.shoppingItems,
          selections.nonFood ?? {},
          params.personen,
          params.tage,
        ),
      },
      catalogForCalc,
      overrides,
    );

    const manualList = Object.values(manualItems);
    const shoppingKeys = [
      ...calculation.lines.map((line) => line.itemId),
      ...manualList.map((item) => manualShoppingStateKey(item.id)),
    ];
    const shoppingOpen = shoppingKeys.filter(
      (key) => shoppingState[key]?.completed !== true,
    ).length;

    const handoverKeys = [
      ...catalog.shoppingItems.map((item) => item.id),
      ...manualList.map((item) => manualShoppingStateKey(item.id)),
    ];
    const handoverMarked = handoverKeys.filter(
      (key) => (overrides[key]?.vorcrewQty ?? 0) > 0,
    ).length;

    const expenseList = Object.values(expenses);
    const settlementList = Object.values(settlements);
    const openTransfers = computeSimplifiedTransfers(
      computeBalances(expenseList, settlementList),
    ).length;

    const recipesSelected = catalog.recipes.filter((recipe) => {
      const bucketName =
        recipe.kind === 'snack'
          ? 'snacks'
          : recipe.kind === 'dinner'
            ? 'dinners'
            : recipe.kind === 'drink'
              ? 'drinkRounds'
              : 'breakfast';
      const bucket = selections[bucketName] ?? {};
      const count = bucket[recipe.id] ?? 0;
      return Number.isFinite(count) && count > 0;
    }).length;

    return computeStartTiles({
      respondents: stats.respondentCount,
      memberCount: eligibleCount,
      ownAnswered,
      ownTotal: 1 + beverageOptions.length,
      packedBringItems,
      activeBringItems: activeBringItems.length,
      ownDietAnswered: own.diet !== undefined,
      warningCount: calculation.warnings.length,
      tage: params.tage,
      personen: params.personen,
      shoppingOpen,
      shoppingTotal: shoppingKeys.length,
      handoverMarked,
      handoverTotal: handoverKeys.length,
      bookingCount: expenseList.length,
      openTransfers,
      recipesSelected,
    });
  }, [catalog, params, selections, responses, visibleResponses, eligibleSet, eligibleCount, bringItems, overrides, manualItems, shoppingState, expenses, settlements, memberId, memberCount, eligibleMemberIds]);

  const next = nextStepSection(tiles);

  return (
    <div className="start-screen">
      {tiles.map((tile) => (
        <button
          key={tile.section}
          type="button"
          className={`start-tile panel${tile.section === next ? ' is-next' : ''}`}
          aria-label={`${tile.label}: ${tile.status}`}
          onClick={() => onOpenSection(tile.section)}
        >
          <span className="start-tile-text">
            <span className="start-tile-title-line">
              <span className="start-tile-label">{tile.label}</span>
            </span>
            <span className="start-tile-status">{tile.status}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
