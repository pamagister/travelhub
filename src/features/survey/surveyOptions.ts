/**
 * Pure survey option derivation from the bundled catalog (Phase 2,
 * P2-W01/W02). No seed changes: the non-alcoholic group and wine have
 * survey-only keys, beer lines come from the shopping catalog, drinks are the
 * `drink` recipes, and dishes are all `snack`/`dinner` recipes —
 * including the count-only `restaurantbesuch` pseudo-item, which is a
 * votable dinner row by maintainer decision.
 */

import {
  assertPathSegment,
} from '../../data/paths';
import type { Recipe, ShoppingItem } from '../../data/catalog';

export type SurveyBeverageGroup = 'alkoholfrei' | 'bier' | 'wein' | 'drinks';

export interface SurveyBeverageOption {
  key: string;
  label: string;
  group: SurveyBeverageGroup;
}

export type SurveyDishGroup = 'snack' | 'dinner';

export interface SurveyDishOption {
  id: string;
  title: string;
  group: SurveyDishGroup;
}

/** Structural catalog view; `CatalogRepository` satisfies it. */
export interface SurveyCatalog {
  readonly recipes: readonly Recipe[];
  readonly shoppingItems: readonly ShoppingItem[];
}

/** Beer shopping ids from the Einkaufsplanung beverage section. */
export const SURVEY_BEER_IDS = [
  'bier',
  'bier-alkoholfrei',
  'radler',
] as const;

/** Distinct display labels (the shopping seed can repeat "Bier"). */
const SURVEY_BEER_LABELS: Record<(typeof SURVEY_BEER_IDS)[number], string> = {
  bier: 'Bier',
  'bier-alkoholfrei': 'Bier Alkoholfrei',
  radler: 'Radler',
};

/**
 * Non-alcoholic options, topmost group. Survey-only keys (like wine):
 * there is no generic Saft/Softdrinks shopping item to resolve against,
 * and `kaffee`/`cola` coinciding with shopping ids is harmless.
 */
export const SURVEY_NON_ALCOHOLIC_OPTIONS: readonly SurveyBeverageOption[] = [
  { key: 'kaffee', label: 'Kaffee', group: 'alkoholfrei' },
  { key: 'saft', label: 'Saft', group: 'alkoholfrei' },
  { key: 'cola', label: 'Cola', group: 'alkoholfrei' },
  { key: 'softdrinks', label: 'Softdrinks', group: 'alkoholfrei' },
];

/** Survey-only wine keys; `prosecco` reuses the existing shopping id. */
export const SURVEY_WINE_OPTIONS: readonly SurveyBeverageOption[] = [
  { key: 'wein-rot', label: 'Rotwein', group: 'wein' },
  { key: 'wein-weiss', label: 'Weißwein', group: 'wein' },
  { key: 'prosecco', label: 'Prosecco', group: 'wein' },
];

function safeKey(key: string, label: string): string {
  return assertPathSegment(key, label);
}

function beerOptions(catalog: SurveyCatalog): SurveyBeverageOption[] {
  const missing = SURVEY_BEER_IDS.filter(
    (id) => !catalog.shoppingItems.some((item) => item.id === id),
  );
  if (missing.length > 0) {
    throw new Error(
      `Survey beer IDs missing from catalog: ${missing.join(', ')}`,
    );
  }
  return SURVEY_BEER_IDS.map((id) => {
    const item = catalog.shoppingItems.find((candidate) => candidate.id === id);
    // Safe by construction: the missing check above guarantees a hit.
    const shoppingItem = item as ShoppingItem;
    return {
      key: safeKey(shoppingItem.id, 'shopping item ID'),
      label: SURVEY_BEER_LABELS[id],
      group: 'bier',
    };
  });
}

/** All beverage options grouped alkoholfrei -> beer -> wine -> drinks, catalog order inside groups. */
export function getSurveyBeverageOptions(
  catalog: SurveyCatalog,
): SurveyBeverageOption[] {
  const alkoholfrei = SURVEY_NON_ALCOHOLIC_OPTIONS.map((option) => ({
    ...option,
    key: safeKey(option.key, 'non-alcoholic key'),
  }));
  const wine = SURVEY_WINE_OPTIONS.map((option) => ({
    ...option,
    key: safeKey(option.key, 'wine key'),
  }));
  const drinks = catalog.recipes
    .filter((recipe) => recipe.kind === 'drink')
    .map((recipe) => ({
      key: safeKey(recipe.id, 'recipe ID'),
      label: recipe.title,
      group: 'drinks' as const,
    }));
  return [...alkoholfrei, ...beerOptions(catalog), ...wine, ...drinks];
}

/** All votable dishes: snacks (Zwischenmahlzeit) then dinners (Abendessen). */
export function getSurveyDishOptions(
  catalog: SurveyCatalog,
): SurveyDishOption[] {
  const map = (recipe: Recipe, group: SurveyDishGroup): SurveyDishOption => ({
    id: safeKey(recipe.id, 'recipe ID'),
    title: recipe.title,
    group,
  });
  return [
    ...catalog.recipes
      .filter((recipe) => recipe.kind === 'snack')
      .map((recipe) => map(recipe, 'snack')),
    ...catalog.recipes
      .filter((recipe) => recipe.kind === 'dinner')
      .map((recipe) => map(recipe, 'dinner')),
  ];
}