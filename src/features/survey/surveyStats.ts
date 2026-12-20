/**
 * Pure anonymous survey statistics (Phase 2, P2-W03/W04).
 *
 * Aggregates counts and drink weights only — never names or member IDs.
 * Unknown/stale beverage keys and dish IDs (removed catalog entries) are
 * ignored. Missing dish votes are neutral and therefore not counted as
 * `prefer` or `veto`; a missing beverage preference is the default and
 * contributes weight 0 without counting as answered. Beverage weights
 * are 1/2/3 for little/medium/much and accumulated per option
 * (`weight`), while `answered` counts explicit answers.
 */

import type {
  DishVote,
  DrinkPreference,
  SurveyResponses,
} from '../../data/models';
import type {
  SurveyBeverageOption,
  SurveyDishOption,
} from './surveyOptions';
import { DRINK_WEIGHTS } from './surveyWeights';

export interface SurveyDietCounts {
  all: number;
  vegetarian: number;
  vegan: number;
  /** Members without a diet answer (including aliases without a device). */
  unanswered: number;
}

export interface SurveyBeverageCounts {
  key: string;
  label: string;
  group: SurveyBeverageOption['group'];
  little: number;
  medium: number;
  much: number;
  answered: number;
  /** Sum of drink weights (1/2/3) across all answers for this option. */
  weight: number;
  /**
   * Average weight per person in the whole group:
   * `weight / memberCount` (n as in "m/n Antworten"), not per answered.
   * 0 when there are no persons.
   */
  average: number;
}

/** Counts of the optional Ernährung dietary flags (true values only). */
export interface SurveyDietaryFlagCounts {
  lactoseFree: number;
  glutenFree: number;
  nutAllergy: number;
}

export interface SurveyDishCounts {
  id: string;
  title: string;
  group: SurveyDishOption['group'];
  prefer: number;
  veto: number;
}

export interface SurveyStats {
  /** Members with at least one valid answer. */
  respondentCount: number;
  memberCount: number;
  diet: SurveyDietCounts;
  dietaryFlags: SurveyDietaryFlagCounts;
  beverages: SurveyBeverageCounts[];
  dishes: SurveyDishCounts[];
  topFavourites: SurveyDishCounts[];
  mostVetoed: SurveyDishCounts[];
}

const DRINK_PREFERENCES: ReadonlySet<string> = new Set([
  'little',
  'medium',
  'much',
]);
const DISH_VOTES: ReadonlySet<string> = new Set(['prefer', 'veto']);

function isDrinkPreference(
  value: DrinkPreference | string,
): value is DrinkPreference {
  return DRINK_PREFERENCES.has(value);
}

function isDishVote(value: DishVote | string): value is DishVote {
  return DISH_VOTES.has(value);
}

interface BeverageTally {
  little: number;
  medium: number;
  much: number;
  weight: number;
}

interface DishTally {
  prefer: number;
  veto: number;
}

/**
 * Keep only the responses of eligible persons. Unclaimed guest
 * aliases are not real people: they must not inflate the respondent
 * count (and stale votes from an earlier claim must not leak into the
 * statistics). A claimed guest is a normal member and stays listed by
 * the caller's eligible-ID set.
 */
export function filterSurveyResponses(
  responses: SurveyResponses,
  eligibleMemberIds: ReadonlySet<string>,
): SurveyResponses {
  const result: SurveyResponses = {};
  for (const [memberId, response] of Object.entries(responses)) {
    if (eligibleMemberIds.has(memberId)) {
      result[memberId] = response;
    }
  }
  return result;
}

export function computeSurveyStats(
  responses: SurveyResponses,
  beverageOptions: readonly SurveyBeverageOption[],
  dishOptions: readonly SurveyDishOption[],
  memberCount: number,
): SurveyStats {
  const beverageTallies = new Map<string, BeverageTally>(
    beverageOptions.map((option) => [
      option.key,
      { little: 0, medium: 0, much: 0, weight: 0 },
    ]),
  );
  const dishTallies = new Map<string, DishTally>(
    dishOptions.map((option) => [option.id, { prefer: 0, veto: 0 }]),
  );

  let respondentCount = 0;
  const diet = { all: 0, vegetarian: 0, vegan: 0 };
  const dietaryFlags: SurveyDietaryFlagCounts = {
    lactoseFree: 0,
    glutenFree: 0,
    nutAllergy: 0,
  };

  for (const response of Object.values(responses)) {
    let answered = false;
    if (response.diet === 'all') {
      diet.all += 1;
      answered = true;
    } else if (response.diet === 'vegetarian') {
      diet.vegetarian += 1;
      answered = true;
    } else if (response.diet === 'vegan') {
      diet.vegan += 1;
      answered = true;
    }

    const flags = response.dietaryFlags ?? {};
    if (flags.lactoseFree === true) dietaryFlags.lactoseFree += 1;
    if (flags.glutenFree === true) dietaryFlags.glutenFree += 1;
    if (flags.nutAllergy === true) dietaryFlags.nutAllergy += 1;
    if (
      flags.lactoseFree === true ||
      flags.glutenFree === true ||
      flags.nutAllergy === true
    ) {
      answered = true;
    }

    const beverages = response.beverages ?? {};
    for (const [key, value] of Object.entries(beverages)) {
      if (!beverageTallies.has(key) || !isDrinkPreference(value)) {
        continue;
      }
      const tally = beverageTallies.get(key)!;
      if (value === 'little') tally.little += 1;
      else if (value === 'medium') tally.medium += 1;
      else tally.much += 1;
      tally.weight += DRINK_WEIGHTS[value];
      answered = true;
    }

    const dishVotes = response.dishVotes ?? {};
    for (const [id, value] of Object.entries(dishVotes)) {
      if (!dishTallies.has(id) || !isDishVote(value)) {
        continue;
      }
      const tally = dishTallies.get(id)!;
      if (value === 'prefer') tally.prefer += 1;
      else tally.veto += 1;
      answered = true;
    }

    if (answered) respondentCount += 1;
  }

  const beverages: SurveyBeverageCounts[] = beverageOptions.map((option) => {
    const tally = beverageTallies.get(option.key)!;
    return {
      key: option.key,
      label: option.label,
      group: option.group,
      little: tally.little,
      medium: tally.medium,
      much: tally.much,
      answered: tally.little + tally.medium + tally.much,
      weight: tally.weight,
      average: memberCount > 0 ? tally.weight / memberCount : 0,
    };
  });

  const dishes: SurveyDishCounts[] = dishOptions.map((option) => {
    const tally = dishTallies.get(option.id)!;
    return {
      id: option.id,
      title: option.title,
      group: option.group,
      prefer: tally.prefer,
      veto: tally.veto,
    };
  });

  // Stable ties: JS sort is stable and dishes follow catalog/group order.
  const topFavourites = dishes
    .filter((dish) => dish.prefer > 0)
    .slice()
    .sort((a, b) => b.prefer - a.prefer);
  const mostVetoed = dishes
    .filter((dish) => dish.veto > 0)
    .slice()
    .sort((a, b) => b.veto - a.veto);

  return {
    respondentCount,
    memberCount,
    diet: {
      ...diet,
      unanswered: Math.max(0, memberCount - diet.all - diet.vegetarian - diet.vegan),
    },
    dietaryFlags,
    beverages,
    dishes,
    topFavourites,
    mostVetoed,
  };
}