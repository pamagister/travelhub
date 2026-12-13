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
    }),
  ) as CatalogData;
}

describe('CatalogRepository with the bundled seed', () => {
  it('passes sanity checks; counts are derived, not frozen', () => {
    const repo = CatalogRepository.loadBundled();

    // Exactly one count-only pseudo-item, and it is restaurantbesuch.
    const pseudoItems = repo.recipes.filter((recipe) => recipe.countOnly);
    expect(pseudoItems).toHaveLength(1);
    expect(pseudoItems[0]?.id).toBe('restaurantbesuch');
    expect(pseudoItems[0]?.ingredients).toHaveLength(0);

    // Every non-pseudo recipe carries ingredients; every ingredient and
    // shopping item either resolves to a food or is explicitly
    // nutrition-less (foodId null).
    for (const recipe of repo.recipes) {
      if (recipe.countOnly) continue;
      expect(recipe.ingredients.length).toBeGreaterThan(0);
      for (const ingredient of recipe.ingredients) {
        if (ingredient.foodId !== null) {
          expect(repo.getFoodById(ingredient.foodId)).toBeDefined();
        } else {
          expect(ingredient.basis).toBeNull();
        }
      }
    }
    for (const item of repo.shoppingItems) {
      if (item.foodId !== null) {
        expect(repo.getFoodById(item.foodId)).toBeDefined();
      }
    }

    // Ingredient rows partition by drink vs per-person exactly once.
    const totalRows = repo.recipes.reduce(
      (sum, recipe) => sum + recipe.ingredients.length,
      0,
    );
    const recipeRows = repo.recipes
      .filter((recipe) => !recipe.countOnly && recipe.kind !== 'drink')
      .reduce((sum, recipe) => sum + recipe.ingredients.length, 0);
    const drinkRows = repo.recipes
      .filter((recipe) => recipe.kind === 'drink')
      .reduce((sum, recipe) => sum + recipe.ingredients.length, 0);
    expect(recipeRows + drinkRows).toBe(totalRows);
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

  it('throws a clear error on an unresolved food reference', () => {
    const data = rawBundledData();
    const ingredient = data.recipes[0]!.ingredients[0]!;
    ingredient.foodId = 'no-such-food';
    expect(() => new CatalogRepository(data)).toThrowError(
      /Catalog seed sanity check failed: .*unknown foodId "no-such-food"/,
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
