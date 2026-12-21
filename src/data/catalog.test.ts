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

  it('pins the Phase 2 pack sizes for H-Milch and Tzatziki', () => {
    const repo = CatalogRepository.loadBundled();

    const milk = repo.shoppingItems.find((item) => item.name === 'H-Milch');
    expect(milk).toMatchObject({
      basis: 'ml',
      packSize: 1000,
      packLabel: 'Karton 1000ml',
      // 1 L carton = previous loose rate of 1 EUR/L, price unchanged.
      pricePerPack: 1,
    });

    const tzatziki = repo.shoppingItems.find((item) => item.name === 'Tzatziki');
    expect(tzatziki).toMatchObject({
      basis: 'g',
      packSize: 250,
      packLabel: 'Becher 250g',
      // Rate-preserving: 250 g x 3 EUR/kg (previous loose rate).
      pricePerPack: 0.75,
    });

    // Müsli-Riegel is pack-only: the single entry is the 200 g pack
    // (pinned in detail below); the loose duplicate is gone.
    const muesliBars = repo.shoppingItems.filter(
      (item) => item.name === 'Müsli-Riegel',
    );
    expect(muesliBars).toHaveLength(1);
    expect(muesliBars[0]?.packSize).toBe(200);
  });

  it('adds the Brotzeit with existing foods and per-person amounts', () => {
    const repo = CatalogRepository.loadBundled();
    const brotzeit = repo.getRecipeById('brotzeit');
    expect(brotzeit).toBeDefined();
    expect(brotzeit?.kind).toBe('snack');
    expect(brotzeit?.category).toBeUndefined();
    expect(brotzeit?.ingredients).toEqual([
      {
        amountPerPerson: 100,
        foodId: 'vollkornbrot',
        foodName: 'Vollkornbrot',
        unit: 'g',
      },
      {
        amountPerPerson: 20,
        foodId: 'butter',
        foodName: 'Butter',
        unit: 'g',
      },
      {
        amountPerPerson: 30,
        foodId: 'kaeseaufschnitt',
        foodName: 'Käseaufschnitt',
        unit: 'g',
      },
      {
        amountPerPerson: 30,
        foodId: 'salami',
        foodName: 'Salami',
        unit: 'g',
      },
      {
        amountPerPerson: 0.25,
        foodId: 'gurken',
        foodName: 'Gurken',
        unit: 'Stück',
      },
      {
        amountPerPerson: 150,
        foodId: 'tomaten',
        foodName: 'Tomaten',
        unit: 'g',
      },
    ]);
  });

  it('has a single 200 g Müsli-Riegel pack in Snacks (no loose duplicate)', () => {
    const repo = CatalogRepository.loadBundled();
    const pack = repo.shoppingItems.find(
      (item) => item.id === 'muesli-riegel-pack',
    );
    expect(pack).toMatchObject({
      basis: 'g',
      category: 'Snacks',
      foodId: 'muesli-riegel',
      packLabel: 'Pack 200g',
      packSize: 200,
      pricePerPack: 12,
    });
    expect(pack?.beverage).toMatchObject({
      defaultValue: 0,
      gramsPerUnit: 200,
      kind: 'absoluteUnits',
      unitLabel: 'Pack',
    });

    // The loose duplicate (id "muesli-riegel") is removed; only the pack
    // entry remains, still resolving to the muesli-riegel food.
    expect(
      repo.shoppingItems.find((item) => item.id === 'muesli-riegel'),
    ).toBeUndefined();
    expect(repo.getFoodById('muesli-riegel')).toBeDefined();
  });

  it('throws a clear error on an unresolved food reference', () => {
    const data = rawBundledData();
    const ingredient = data.recipes[0]!.ingredients[0]!;
    ingredient.foodId = 'no-such-food';
    expect(() => new CatalogRepository(data)).toThrowError(
      /Catalog seed sanity check failed: .*unknown foodId "no-such-food"/,
    );
  });

  it('has no zero ingredient amounts; unknown quantities are null', () => {
    const repo = CatalogRepository.loadBundled();
    for (const recipe of repo.recipes) {
      for (const ingredient of recipe.ingredients) {
        const amount =
          recipe.kind === 'drink'
            ? ingredient.amountPerDrinker
            : ingredient.amountPerPerson;
        // null = unknown quantity; a number must be a budgeted estimate > 0.
        expect(amount === null || (typeof amount === 'number' && amount > 0)).toBe(
          true,
        );
      }
    }
    // Unquantified spices (season to taste) are null, not 0.
    const bruschetta = repo.recipes.find((recipe) => recipe.title === 'Bruschetta');
    const salt = bruschetta?.ingredients.find((i) => i.foodName === 'Salz');
    expect(salt?.amountPerPerson).toBeNull();
    // Maintainer decision: Currypulver stays budgeted at 3 g per person.
    const curryAmounts = repo.recipes.flatMap((recipe) =>
      recipe.ingredients
        .filter((i) => i.foodId === 'currypulver')
        .map((i) => i.amountPerPerson),
    );
    expect(curryAmounts.length).toBeGreaterThan(0);
  });

  it('rejects a zero ingredient amount', () => {
    const data = rawBundledData();
    data.recipes[0]!.ingredients[0]!.amountPerPerson = 0;
    expect(() => new CatalogRepository(data)).toThrowError(
      /amount must be null \(unknown quantity\) or a finite number > 0/,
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
    const eggs = pfannkuchen?.ingredients.find(
      (ingredient) => ingredient.foodName === 'Eier',
    );
    // Batch total in Excel column B is 5 eggs for 4 persons -> 1.25/person.
    expect(eggs?.amountPerPerson).toBe(1.25);
  });

  it('places bakery products in Backwaren and keeps the new baguette snack ingredient', () => {
    const repo = CatalogRepository.loadBundled();
    for (const name of [
      'Vollkornbrot',
      'Toastbrot',
      'Brötchen',
      'Baguette',
      'Zwieback, Knäckebrot o.Ä.',
    ]) {
      expect(repo.shoppingItems.find((item) => item.name === name)?.category).toBe('Backwaren');
    }
    const snack = repo.getRecipeById('snack15');
    expect(snack?.ingredients.some((ingredient) => ingredient.foodId === 'baguette')).toBe(true);
  });
});
