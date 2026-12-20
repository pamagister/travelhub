import { describe, expect, it } from 'vitest';

import { CatalogRepository } from '../../data/catalog';
import {
  getSurveyBeverageOptions,
  getSurveyDishOptions,
  SURVEY_BEER_IDS,
  SURVEY_NON_ALCOHOLIC_OPTIONS,
  SURVEY_WINE_OPTIONS,
} from './surveyOptions';

const catalog = CatalogRepository.loadBundled();

describe('surveyOptions', () => {
  it('offers Kaffee/Saft/Cola/Softdrinks as the topmost non-alcoholic group', () => {
    const beverages = getSurveyBeverageOptions(catalog);
    expect(beverages.slice(0, 4)).toEqual([...SURVEY_NON_ALCOHOLIC_OPTIONS]);
    expect(
      beverages.filter((option) => option.group === 'alkoholfrei').map((o) => o.label),
    ).toEqual(['Kaffee', 'Saft', 'Cola', 'Softdrinks']);
  });

  it('resolves the three beer shopping ids with catalog labels', () => {
    const beverages = getSurveyBeverageOptions(catalog);
    expect(
      beverages.filter((option) => option.group === 'bier').map((option) => option.key),
    ).toEqual([...SURVEY_BEER_IDS]);
    expect(beverages.find((option) => option.key === 'bier')?.label).toBe('Bier');
    expect(
      beverages.find((option) => option.key === 'bier-alkoholfrei')?.label,
    ).toBe('Bier Alkoholfrei');
    expect(beverages.find((option) => option.key === 'radler')?.label).toBe('Radler');
  });

  it('offers Rotwein / Weißwein / Prosecco as wine options', () => {
    const beverages = getSurveyBeverageOptions(catalog);
    expect(
      beverages.filter((option) => option.group === 'wein').map((option) => option.key),
    ).toEqual(SURVEY_WINE_OPTIONS.map((option) => option.key));
    expect(beverages.find((option) => option.key === 'prosecco')?.label).toBe(
      'Prosecco',
    );
  });

  it('derives the six drink recipes from the catalog', () => {
    const beverages = getSurveyBeverageOptions(catalog);
    const drinks = beverages.filter((option) => option.group === 'drinks');
    expect(drinks).toHaveLength(6);
    expect(drinks.map((option) => option.key)).toEqual(
      catalog.recipes.filter((recipe) => recipe.kind === 'drink').map((recipe) => recipe.id),
    );
  });

  it('derives all snack and dinner recipes, including restaurantbesuch', () => {
    const dishes = getSurveyDishOptions(catalog);
    expect(dishes.filter((dish) => dish.group === 'snack')).toHaveLength(
      catalog.recipes.filter((recipe) => recipe.kind === 'snack').length,
    );
    expect(dishes.filter((dish) => dish.group === 'dinner')).toHaveLength(
      catalog.recipes.filter((recipe) => recipe.kind === 'dinner').length,
    );
    expect(dishes.some((dish) => dish.id === 'restaurantbesuch')).toBe(true);
    expect(dishes.find((dish) => dish.id === 'restaurantbesuch')?.title).toBe(
      catalog.recipes.find((recipe) => recipe.id === 'restaurantbesuch')?.title,
    );
  });

  it('fails loudly when a beer id disappears from the catalog', () => {
    const broken = {
      ...catalog,
      shoppingItems: catalog.shoppingItems.filter(
        (item) => item.id !== 'radler',
      ),
    };
    expect(() => getSurveyBeverageOptions(broken)).toThrow(/radler/);
  });
});