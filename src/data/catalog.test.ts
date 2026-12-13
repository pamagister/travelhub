import { describe, expect, it } from 'vitest';
import { CatalogRepository, type CatalogData } from './catalog';

/** Deep-cloned bundled seed data, for tampering (negative) tests. */
function rawBundledData(): CatalogData {
  const repo = CatalogRepository.loadBundled();
  return JSON.parse(
    JSON.stringify({
      foods: repo.foods,
      recipes: repo.recipes,
      shopping: repo.shoppingItems,
      meta: repo.meta,
    }),
  ) as CatalogData;
}

describe('CatalogRepository with the bundled seed', () => {
  it('passes sanity checks and exposes the expected counts', () => {
    const repo = CatalogRepository.loadBundled();

    expect(repo.foods).toHaveLength(984);
    expect(repo.recipes).toHaveLength(36);
    expect(repo.recipes.filter((recipe) => !recipe.countOnly)).toHaveLength(35);
    expect(repo.recipes.filter((recipe) => recipe.countOnly)).toHaveLength(1);
    expect(repo.getRecipeById('restaurantbesuch')?.countOnly).toBe(true);
    expect(repo.shoppingItems).toHaveLength(150);
    expect(
      repo.shoppingItems.filter((item) => item.beverage !== null),
    ).toHaveLength(24);

    const recipeRows = repo.recipes
      .filter((recipe) => !recipe.countOnly && recipe.kind !== 'drink')
      .reduce((sum, recipe) => sum + recipe.ingredients.length, 0);
    const drinkRows = repo.recipes
      .filter((recipe) => recipe.kind === 'drink')
      .reduce((sum, recipe) => sum + recipe.ingredients.length, 0);
    expect(recipeRows).toBe(282);
    expect(drinkRows).toBe(25);
  });

  it('resolves lookups and carries merged beverage definitions', () => {
    const repo = CatalogRepository.loadBundled();

    expect(repo.getFoodByName('Bier alkoholfrei')?.basis).toBe('ml');
    expect(repo.getFoodById('bier-alkoholfrei')?.name).toBe('Bier alkoholfrei');

    const beerAlcoholFree = repo.shoppingItems.find(
      (item) => item.name === 'Bier Alkoholfrei',
    );
    expect(beerAlcoholFree?.foodId).toBe('bier-alkoholfrei');
    expect(beerAlcoholFree?.beverage?.kind).toBe('basicPerDrinkerDay');

    const chips = repo.shoppingItems.find(
      (item) => item.name === 'Chips, Flips, Tacos etc.',
    );
    expect(chips?.beverage?.kind).toBe('absoluteUnits');
    expect(chips?.beverage?.gramsPerUnit).toBe(200);
  });

  it('throws a clear error when a count is wrong', () => {
    const data = rawBundledData();
    data.foods = data.foods.slice(1);
    expect(() => new CatalogRepository(data)).toThrowError(
      /Catalog seed sanity check failed: foods: expected 984, got 983/,
    );
  });

  it('throws a clear error on duplicate ids', () => {
    const data = rawBundledData();
    data.shopping[1] = { ...data.shopping[1]!, id: data.shopping[0]!.id };
    expect(() => new CatalogRepository(data)).toThrowError(/duplicate entry/);
  });

  it('keeps per-person amounts from batch cards (Pfannkuchen, base 4)', () => {
    const repo = CatalogRepository.loadBundled();
    const pfannkuchen = repo.getRecipeById('frueh6');
    expect(pfannkuchen?.basePersons).toBe(4);
    const eggs = pfannkuchen?.ingredients.find(
      (ingredient) => ingredient.foodName === 'Eier',
    );
    // Batch total in Excel column B is 5 eggs for 4 persons -> 1.25/person.
    expect(eggs?.amountPerPerson).toBe(1.25);
  });
});
