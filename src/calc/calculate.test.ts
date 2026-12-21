import { describe, expect, it } from 'vitest';
import type { Food, Recipe, ShoppingItem } from '../data/catalog';
import { CatalogRepository } from '../data/catalog';
import { calculateTrip } from './calculate';
import type { CatalogForCalc, PlanInput } from './types';

/* Synthetic mini-catalog factories (deterministic small numbers). */

function makeFood(partial: Partial<Food> & { id: string }): Food {
  return {
    name: partial.id,
    basis: 'g',
    gramsPerBasis: 1,
    kcalPer100: 0,
    fatPer100: 0,
    carbsPer100: 0,
    proteinPer100: 0,
    fibrePer100: 0,
    ...partial,
  };
}

function makeItem(
  partial: Partial<ShoppingItem> & { id: string },
): ShoppingItem {
  return {
    name: partial.id,
    category: 'Category A',
    basis: 'g',
    packSize: 100,
    packLabel: 'Pack 100g',
    pricePerPack: 1,
    foodId: null,
    beverage: null,
    ...partial,
  };
}

function makeRecipe(partial: Partial<Recipe> & { id: string }): Recipe {
  return {
    kind: 'snack',
    title: partial.id,
    description: null,
    instructions: null,
    countOnly: false,
    ingredients: [],
    ...partial,
  };
}

function makeInput(partial: Partial<PlanInput> = {}): PlanInput {
  return {
    personen: 10,
    tage: 5,
    antialkoholiker: 0,
    breakfast: {},
    snacks: {},
    dinners: {},
    drinkRounds: {},
    beverages: {},
    ...partial,
  };
}

// kcalPer100 chosen so foodKjPerBasis (= kcal * 4.184 * gramsPerBasis) hits the round kJ values below.
const rice = makeFood({ id: 'rice', kcalPer100: 1400 / 4.184 });
const ginFood = makeFood({ id: 'gin', basis: 'ml', kcalPer100: 900 / 4.184 });
const eggFood = makeFood({
  id: 'egg',
  basis: 'Stück',
  gramsPerBasis: 50,
  kcalPer100: 100,
});

function riceCatalog(extra: Partial<CatalogForCalc> = {}): CatalogForCalc {
  return {
    foods: [rice],
    recipes: [
      makeRecipe({
        id: 'main1',
        kind: 'breakfast-main',
        ingredients: [
          { foodName: 'Rice', foodId: 'rice', amountPerPerson: 50, unit: 'g' },
        ],
      }),
    ],
    shopping: [
      makeItem({
        id: 'rice-item',
        foodId: 'rice',
        packSize: 500,
        packLabel: 'Pack 500g',
        pricePerPack: 2,
      }),
    ],
    ...extra,
  };
}

describe('aggregation', () => {
  it('sums recipe contributions as amountPerPerson * personen * count', () => {
    const result = calculateTrip(
      makeInput({ breakfast: { main1: 2 } }),
      riceCatalog(),
    );
    expect(result.lines).toHaveLength(1);
    const line = result.lines[0]!;
    expect(line.totalBasis).toBeCloseTo(1000); // 50 * 10 * 2
    expect(line.packs).toBe(2);
    expect(line.linePrice).toBeCloseTo(4); // 2 packs * 2 EUR
    expect(line.lineKj).toBeCloseTo(14000); // 1400 * 1000 / 100
    expect(result.totals.kjPerPersonDay).toBeCloseTo(14000 / 50);
  });

  it('sums fractional counts and treats scaleWithPersons false recipes as absolute', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'scaled',
          kind: 'snack',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 50, unit: 'g' },
          ],
        }),
        makeRecipe({
          id: 'plain',
          kind: 'snack',
          scaleWithPersons: false,
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 30, unit: 'g' },
          ],
        }),
      ],
    });
    const result = calculateTrip(
      makeInput({ snacks: { scaled: 1, plain: 2.5 } }),
      catalog,
    );
    expect(result.lines).toHaveLength(1);
    // scaled: 50 g/person × 10 persons × 1; plain: 30 g per recipe × 2.5.
    expect(result.lines[0]?.totalBasis).toBeCloseTo(575);
    expect(result.lines[0]?.sources).toEqual([
      { sourceId: 'scaled', kind: 'recipe', label: 'scaled', count: 1, amountBasis: 500 },
      { sourceId: 'plain', kind: 'recipe', label: 'plain', count: 2.5, amountBasis: 75 },
    ]);
  });

  it('sums several recipes feeding the same shopping item', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 50, unit: 'g' },
          ],
        }),
        makeRecipe({
          id: 'snack1',
          kind: 'snack',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 30, unit: 'g' },
          ],
        }),
      ],
    });
    const result = calculateTrip(
      makeInput({ breakfast: { main1: 1 }, snacks: { snack1: 1 } }),
      catalog,
    );
    expect(result.lines[0]?.totalBasis).toBeCloseTo(800); // (50 + 30) * 10
    expect(result.lines[0]?.sources).toEqual([
      { sourceId: 'main1', kind: 'recipe', label: 'main1', count: 1, amountBasis: 500 },
      { sourceId: 'snack1', kind: 'recipe', label: 'snack1', count: 1, amountBasis: 300 },
    ]);
  });

  it('shows unknown-quantity ingredients as a line with at least one pack', () => {
    const salt = makeFood({ id: 'salt' });
    const catalog: CatalogForCalc = {
      foods: [salt],
      recipes: [
        makeRecipe({
          id: 'snack1',
          ingredients: [
            { foodName: 'Salt', foodId: 'salt', amountPerPerson: null, unit: 'g' },
          ],
        }),
      ],
      shopping: [
        makeItem({
          id: 'salt-item',
          foodId: 'salt',
          packSize: 500,
          packLabel: 'Pack 500g',
          pricePerPack: 0.6,
        }),
      ],
    };
    const result = calculateTrip(makeInput({ snacks: { snack1: 1 } }), catalog);
    expect(result.lines).toHaveLength(1);
    const line = result.lines[0]!;
    expect(line.quantityUnknown).toBe(true);
    expect(line.totalBasis).toBe(0);
    expect(line.packs).toBe(1);
    expect(line.linePrice).toBeCloseTo(0.6);
    expect(line.lineKj).toBe(0);
    expect(line.weightKg).toBe(0);
    expect(line.sources).toEqual([
      {
        sourceId: 'snack1',
        kind: 'recipe',
        label: 'snack1',
        count: 1,
        amountBasis: 0,
        quantityUnknown: true,
      },
    ]);
    expect(result.totals.totalPrice).toBeCloseTo(0.6);

    // A Vorcrew quantity covering the need removes the pack again.
    const covered = calculateTrip(
      makeInput({ snacks: { snack1: 1 } }),
      catalog,
      { 'salt-item': { vorcrewQty: 500 } },
    );
    expect(covered.lines[0]?.packs).toBe(0);
    expect(covered.lines[0]?.linePrice).toBe(0);
  });

  it('does not add a pack for unknown quantities beside quantified ones', () => {
    const salt = makeFood({ id: 'salt' });
    const catalog: CatalogForCalc = {
      foods: [salt],
      recipes: [
        makeRecipe({
          id: 'snack1',
          ingredients: [
            { foodName: 'Salt', foodId: 'salt', amountPerPerson: 2, unit: 'g' },
          ],
        }),
        makeRecipe({
          id: 'snack2',
          ingredients: [
            { foodName: 'Salt', foodId: 'salt', amountPerPerson: null, unit: 'g' },
          ],
        }),
      ],
      shopping: [
        makeItem({
          id: 'salt-item',
          foodId: 'salt',
          packSize: 500,
          packLabel: 'Pack 500g',
          pricePerPack: 0.6,
        }),
      ],
    };
    const result = calculateTrip(
      makeInput({ snacks: { snack1: 1, snack2: 1 } }),
      catalog,
    );
    const line = result.lines[0]!;
    expect(line.totalBasis).toBeCloseTo(20); // quantified part only: 2 * 10
    expect(line.quantityUnknown).toBe(true);
    expect(line.packs).toBe(1); // ceil(20 / 500), unknown adds no extra pack
    expect(line.sources).toHaveLength(2);
  });

  it('uses drinkers (personen - antialkoholiker) for drinks', () => {
    const catalog: CatalogForCalc = {
      foods: [ginFood],
      recipes: [
        makeRecipe({
          id: 'gin-tonic',
          kind: 'drink',
          ingredients: [
            { foodName: 'Gin', foodId: 'gin', amountPerDrinker: 40, unit: 'ml' },
          ],
        }),
      ],
      shopping: [
        makeItem({ id: 'gin-item', basis: 'ml', packSize: 700, foodId: 'gin', pricePerPack: 10 }),
      ],
    };
    const result = calculateTrip(
      makeInput({ antialkoholiker: 3, drinkRounds: { 'gin-tonic': 2 } }),
      catalog,
    );
    // 40 ml * 7 drinkers * 2 rounds (not * 10 personen)
    expect(result.lines[0]?.totalBasis).toBeCloseTo(560);
    expect(result.checks.drinkers).toBe(7);
  });

  it('uses drinkers for alcoholic basic supply, personen for non-alcoholic', () => {
    const catalog: CatalogForCalc = {
      foods: [],
      recipes: [],
      shopping: [
        makeItem({
          id: 'water',
          basis: 'ml',
          packSize: 1500,
          beverage: { kind: 'basicPerPersonDay', defaultValue: 1.5, unitLabel: null, gramsPerUnit: null },
        }),
        makeItem({
          id: 'beer',
          basis: 'ml',
          packSize: 330,
          beverage: { kind: 'basicPerDrinkerDay', defaultValue: 0.5, unitLabel: null, gramsPerUnit: null },
        }),
      ],
    };
    const result = calculateTrip(
      makeInput({ antialkoholiker: 3, beverages: { water: 1.5, beer: 0.5 } }),
      catalog,
    );
    const byId = new Map(result.lines.map((line) => [line.itemId, line]));
    expect(byId.get('water')?.totalBasis).toBeCloseTo(75000); // 1.5 * 10 * 5 * 1000
    expect(byId.get('beer')?.totalBasis).toBeCloseTo(17500); // 0.5 * 7 * 5 * 1000
  });

  it('handles absolute litres and absolute units (incl. direct grams)', () => {
    const catalog: CatalogForCalc = {
      foods: [],
      recipes: [],
      shopping: [
        makeItem({
          id: 'juice',
          basis: 'ml',
          beverage: { kind: 'absoluteLitres', defaultValue: 2, unitLabel: 'Liter', gramsPerUnit: null },
        }),
        makeItem({
          id: 'chips',
          basis: 'g',
          beverage: { kind: 'absoluteUnits', defaultValue: 4, unitLabel: 'Tüten', gramsPerUnit: 200 },
        }),
        makeItem({
          id: 'carrots',
          basis: 'g',
          packSize: null,
          beverage: { kind: 'absoluteUnits', defaultValue: 1000, unitLabel: 'g', gramsPerUnit: 1 },
        }),
      ],
    };
    const result = calculateTrip(
      makeInput({
        personen: 0,
        tage: 0,
        beverages: { juice: 2, chips: 4, carrots: 1000 },
      }),
      catalog,
    );
    const byId = new Map(result.lines.map((line) => [line.itemId, line]));
    expect(byId.get('juice')?.totalBasis).toBeCloseTo(2000);
    expect(byId.get('chips')?.totalBasis).toBeCloseTo(800); // 4 * 200 g
    expect(byId.get('carrots')?.totalBasis).toBeCloseTo(1000); // direct grams
    // per-day values are guarded against division by zero
    expect(result.totals.kjPerPersonDay).toBe(0);
    expect(result.checks.waterPerPersonDayLitres).toBeNull();
  });

  it('treats a missing beverage entry as 0 (no invented defaults)', () => {
    const catalog: CatalogForCalc = {
      foods: [],
      recipes: [],
      shopping: [
        makeItem({
          id: 'water',
          basis: 'ml',
          beverage: { kind: 'basicPerPersonDay', defaultValue: 1.5, unitLabel: null, gramsPerUnit: null },
        }),
      ],
    };
    const result = calculateTrip(makeInput({ beverages: {} }), catalog);
    expect(result.lines).toHaveLength(0);
  });

  it('skips ingredients whose basis differs from the shopping item basis', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 50, unit: 'ml' },
          ],
        }),
      ],
    });
    const result = calculateTrip(makeInput({ breakfast: { main1: 1 } }), catalog);
    expect(result.lines).toHaveLength(0);
  });

  it('ignores unknown ids and sanitizes NaN/negative counts without throwing', () => {
    const result = calculateTrip(
      makeInput({
        breakfast: { main1: Number.NaN, unknown: 5 },
        snacks: { nope: -2 },
        beverages: { 'rice-item': -1 },
      }),
      riceCatalog(),
    );
    expect(result.lines).toHaveLength(0);
  });
});

describe('packs, Vorcrew and exclusion', () => {
  it('rounds packs up (ceil)', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 100.1, unit: 'g' },
          ],
        }),
      ],
    });
    const result = calculateTrip(makeInput({ breakfast: { main1: 1 } }), catalog);
    expect(result.lines[0]?.totalBasis).toBeCloseTo(1001);
    expect(result.lines[0]?.packs).toBe(3); // ceil(1001 / 500)
  });

  it('subtracts Vorcrew (basis units) BEFORE pack rounding (D9)', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 100.1, unit: 'g' },
          ],
        }),
      ],
    });
    // Total 1001 g, Vorcrew brings 2 g -> 999 g -> ceil(999/500) = 2 packs.
    // (Excel subtracts in packs after rounding; the clean D9 semantics
    // subtract the brought amount first.)
    const result = calculateTrip(
      makeInput({ breakfast: { main1: 1 } }),
      catalog,
      { 'rice-item': { vorcrewQty: 2 } },
    );
    expect(result.lines[0]?.packs).toBe(2);
    expect(result.lines[0]?.vorcrewQty).toBe(2);
    // display amount still reflects the total need
    expect(result.lines[0]?.displayAmount).toBeCloseTo(1.1);
  });

  it('shows packs = 0 (price 0) when Vorcrew covers the whole total', () => {
    const result = calculateTrip(
      makeInput({ breakfast: { main1: 2 } }),
      riceCatalog(),
      { 'rice-item': { vorcrewQty: 5000 } },
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.packs).toBe(0);
    expect(result.lines[0]?.linePrice).toBe(0);
  });

  it('hides excluded items and removes them from totals', () => {
    const result = calculateTrip(
      makeInput({ breakfast: { main1: 2 } }),
      riceCatalog(),
      { 'rice-item': { excluded: true } },
    );
    expect(result.lines).toHaveLength(0);
    expect(result.totals.totalPrice).toBe(0);
    expect(result.totals.totalKj).toBe(0);
    expect(result.totals.totalWeightKg).toBe(0);
    expect(result.totals.missingPriceItems).toEqual([]);
  });
});

describe('display amounts and loose goods', () => {
  it('ceils kg/L display to 0.1 above 999 g/ml, raw at or below', () => {
    const catalog = riceCatalog({
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 36.25, unit: 'g' },
          ],
        }),
      ],
    });
    // 36.25 * 10 * 2 = 725 g -> raw; use count to exceed 999 in second case below
    const small = calculateTrip(makeInput({ breakfast: { main1: 2 } }), catalog);
    expect(small.lines[0]?.displayAmount).toBeCloseTo(725);
    expect(small.lines[0]?.displayUnit).toBe('g');

    const big = calculateTrip(makeInput({ breakfast: { main1: 10 } }), catalog);
    // 3625 g -> 3.7 kg (ceiled to 0.1)
    expect(big.lines[0]?.displayAmount).toBeCloseTo(3.7);
    expect(big.lines[0]?.displayUnit).toBe('kg');
  });

  it('keeps Stück amounts raw even above 999', () => {
    const catalog: CatalogForCalc = {
      foods: [eggFood],
      recipes: [
        makeRecipe({
          id: 'snack1',
          kind: 'snack',
          ingredients: [
            { foodName: 'Egg', foodId: 'egg', amountPerPerson: 150, unit: 'Stück' },
          ],
        }),
      ],
      shopping: [
        makeItem({ id: 'eggs', basis: 'Stück', packSize: 1, foodId: 'egg', pricePerPack: 0.3 }),
      ],
    };
    const result = calculateTrip(makeInput({ snacks: { snack1: 1 } }), catalog);
    const line = result.lines[0]!;
    expect(line.totalBasis).toBeCloseTo(1500);
    expect(line.displayAmount).toBeCloseTo(1500);
    expect(line.displayUnit).toBe('Stück');
    expect(line.weightKg).toBeCloseTo(75); // 1500 * 50 g / 1000
  });

  it('packSize = null gives packs = null and prices the displayed amount', () => {
    const catalog = riceCatalog({
      shopping: [
        makeItem({
          id: 'rice-item',
          foodId: 'rice',
          packSize: null,
          packLabel: 'kg',
          pricePerPack: 2,
        }),
      ],
      recipes: [
        makeRecipe({
          id: 'main1',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'Rice', foodId: 'rice', amountPerPerson: 90, unit: 'g' },
          ],
        }),
      ],
    });
    const result = calculateTrip(makeInput({ breakfast: { main1: 1 } }), catalog);
    const line = result.lines[0]!;
    expect(line.packs).toBeNull();
    expect(line.packLabel).toBeNull();
    // 900 g at/below 999 -> 0.9 kg * 2 EUR/kg
    expect(line.linePrice).toBeCloseTo(1.8);
  });

  it('prices seed Tzatziki/H-Milch needs by whole packs (Phase 2)', () => {
    const bundled = CatalogRepository.loadBundled();
    const tzatzikiItem = bundled.shoppingItems.find(
      (item) => item.name === 'Tzatziki',
    )!;
    const milkItem = bundled.shoppingItems.find(
      (item) => item.name === 'H-Milch',
    )!;
    const catalog: CatalogForCalc = {
      foods: bundled.foods.filter(
        (food) => food.id === 'tzatziki' || food.id === 'h-milch',
      ),
      recipes: [
        makeRecipe({
          id: 'tzatziki-recipe',
          kind: 'snack',
          ingredients: [
            { foodName: 'Tzatziki', foodId: 'tzatziki', amountPerPerson: 50, unit: 'g' },
          ],
        }),
        makeRecipe({
          id: 'milk-recipe',
          kind: 'breakfast-main',
          ingredients: [
            { foodName: 'H-Milch', foodId: 'h-milch', amountPerPerson: 150, unit: 'ml' },
          ],
        }),
      ],
      shopping: [tzatzikiItem, milkItem],
    };
    // 10 persons: 500 g Tzatziki -> 2 x 250 g packs * 0.75 EUR;
    // 1500 ml H-Milch -> 2 x 1000 ml cartons * 1 EUR.
    const result = calculateTrip(
      makeInput({ snacks: { 'tzatziki-recipe': 1 }, breakfast: { 'milk-recipe': 1 } }),
      catalog,
    );
    const tzatziki = result.lines.find((line) => line.itemId === tzatzikiItem.id)!;
    expect(tzatziki.totalBasis).toBeCloseTo(500);
    expect(tzatziki.packs).toBe(2);
    expect(tzatziki.linePrice).toBeCloseTo(1.5);
    const milk = result.lines.find((line) => line.itemId === milkItem.id)!;
    expect(milk.totalBasis).toBeCloseTo(1500);
    expect(milk.packs).toBe(2);
    expect(milk.linePrice).toBeCloseTo(2);
  });
});

describe('energy, price and weight totals', () => {
  it('ex-drinks energy removes drink rounds but keeps beverage basics', () => {
    const catalog: CatalogForCalc = {
      foods: [ginFood],
      recipes: [
        makeRecipe({
          id: 'gin-tonic',
          kind: 'drink',
          ingredients: [
            { foodName: 'Gin', foodId: 'gin', amountPerDrinker: 40, unit: 'ml' },
          ],
        }),
      ],
      shopping: [
        makeItem({
          id: 'gin-item',
          basis: 'ml',
          packSize: 700,
          foodId: 'gin',
          pricePerPack: 10,
          beverage: { kind: 'absoluteLitres', defaultValue: 1, unitLabel: 'Liter', gramsPerUnit: null },
        }),
      ],
    };
    const result = calculateTrip(
      makeInput({ antialkoholiker: 3, drinkRounds: { 'gin-tonic': 2 }, beverages: { 'gin-item': 1 } }),
      catalog,
    );
    // drink part: 40 * 7 * 2 = 560 ml; basic part: 1 L = 1000 ml
    expect(result.lines[0]?.totalBasis).toBeCloseTo(1560);
    expect(result.lines[0]?.lineKj).toBeCloseTo((900 * 1560) / 100);
    expect(result.lines[0]?.lineKjExDrinks).toBeCloseTo((900 * 1000) / 100);
    expect(result.totals.totalKjExDrinks).toBeCloseTo(9000);
  });

  it('lists items without price and tolerates unknown weight', () => {
    const catalog: CatalogForCalc = {
      // note: no 'ghost' food in foods[] -> weight and energy unknown
      foods: [],
      recipes: [
        makeRecipe({
          id: 'snack1',
          kind: 'snack',
          ingredients: [
            { foodName: 'Ghost', foodId: 'ghost', amountPerPerson: 2, unit: 'Stück' },
          ],
        }),
      ],
      shopping: [
        makeItem({ id: 'ghost-item', basis: 'Stück', packSize: 1, foodId: 'ghost', pricePerPack: null }),
      ],
    };
    const result = calculateTrip(makeInput({ snacks: { snack1: 1 } }), catalog);
    expect(result.lines[0]?.linePrice).toBeNull();
    expect(result.lines[0]?.weightKg).toBeNull();
    expect(result.totals.missingPriceItems).toEqual(['ghost-item']);
    expect(result.totals.missingWeightItems).toEqual(['ghost-item']);
    expect(result.totals.totalWeightKg).toBe(0);
  });

  it('preserves catalog category order in lines', () => {
    const catalog: CatalogForCalc = {
      foods: [],
      recipes: [],
      shopping: [
        makeItem({ id: 'second-cat', category: 'Z', basis: 'ml', beverage: { kind: 'absoluteLitres', defaultValue: 1, unitLabel: 'Liter', gramsPerUnit: null } }),
        makeItem({ id: 'first-cat', category: 'A', basis: 'ml', beverage: { kind: 'absoluteLitres', defaultValue: 1, unitLabel: 'Liter', gramsPerUnit: null } }),
      ],
    };
    const result = calculateTrip(
      makeInput({ beverages: { 'second-cat': 1, 'first-cat': 1 } }),
      catalog,
    );
    expect(result.lines.map((line) => line.itemId)).toEqual([
      'second-cat',
      'first-cat',
    ]);
  });
});

describe('zero trips produce no lines', () => {
  it('zero counts with a normal trip size produce no lines', () => {
    const result = calculateTrip(makeInput(), riceCatalog());
    expect(result.lines).toEqual([]);
    expect(result.totals.totalKj).toBe(0);
    expect(result.totals.totalPrice).toBe(0);
  });

  it('personen = 0 / tage = 0 produce no recipe lines and no NaN totals', () => {
    const result = calculateTrip(
      makeInput({ personen: 0, tage: 0, breakfast: { main1: 5 } }),
      riceCatalog(),
    );
    expect(result.lines).toEqual([]);
    expect(result.totals.kjPerPersonDay).toBe(0);
    expect(result.totals.kjPerPersonDayExDrinks).toBe(0);
  });
});

/* Checks (§9): one stub recipe per kind, no ingredients needed. */

function checkCatalog(): CatalogForCalc {
  return {
    foods: [],
    recipes: [
      makeRecipe({ id: 'basic', kind: 'breakfast-basic' }),
      makeRecipe({ id: 'main', kind: 'breakfast-main' }),
      makeRecipe({ id: 'addon', kind: 'breakfast-addon' }),
      makeRecipe({ id: 'snackx', kind: 'snack' }),
      makeRecipe({ id: 'dinnerx', kind: 'dinner' }),
      makeRecipe({ id: 'restaurant', kind: 'dinner', countOnly: true }),
      makeRecipe({ id: 'drinkx', kind: 'drink' }),
    ],
    shopping: [
      makeItem({
        id: 'water',
        basis: 'ml',
        packSize: null,
        pricePerPack: null,
        beverage: { kind: 'basicPerPersonDay', defaultValue: 1.6, unitLabel: null, gramsPerUnit: null },
      }),
    ],
  };
}

function checkInput(partial: Partial<PlanInput> = {}): PlanInput {
  return makeInput({
    breakfast: { main: 5, addon: 5 },
    snacks: { snackx: 5 },
    dinners: { dinnerx: 5 },
    drinkRounds: { drinkx: 10 },
    beverages: { water: 1.6 },
    ...partial,
  });
}

describe('checks', () => {
  it('reports no warnings for a matching fixture-sized plan', () => {
    const result = calculateTrip(checkInput(), checkCatalog());
    expect(result.warnings).toEqual([]);
    expect(result.checks.waterPerPersonDayLitres).toBeCloseTo(1.6);
    expect(result.checks.drinksRoundsPerDay).toBeCloseTo(2);
  });

  it('breakfast main excludes the Basic card', () => {
    const ok = calculateTrip(
      checkInput({ breakfast: { basic: 99, main: 5, addon: 5 } }),
      checkCatalog(),
    );
    expect(ok.warnings.map((w) => w.code)).not.toContain('breakfast-main-mismatch');

    const bad = calculateTrip(
      checkInput({ breakfast: { basic: 99, main: 4, addon: 5 } }),
      checkCatalog(),
    );
    expect(bad.warnings).toContainEqual({
      code: 'breakfast-main-mismatch',
      expected: 5,
      actual: 4,
    });
  });

  it('add-on tolerance is +/-1 day (no warning at 4 or 6 for tage 5)', () => {
    for (const addon of [4, 6]) {
      const result = calculateTrip(
        checkInput({ breakfast: { main: 5, addon } }),
        checkCatalog(),
      );
      expect(result.warnings.map((w) => w.code)).not.toContain(
        'breakfast-addon-mismatch',
      );
    }
    const bad = calculateTrip(
      checkInput({ breakfast: { main: 5, addon: 3 } }),
      checkCatalog(),
    );
    expect(bad.warnings).toContainEqual({
      code: 'breakfast-addon-mismatch',
      expected: 5,
      actual: 3,
    });
  });

  it('snacks and dinners (incl. Restaurantbesuch) compare against tage', () => {
    const result = calculateTrip(
      checkInput({
        snacks: { snackx: 4 },
        dinners: { dinnerx: 4, restaurant: 1 },
      }),
      checkCatalog(),
    );
    expect(result.warnings).toContainEqual({
      code: 'snack-mismatch',
      expected: 5,
      actual: 4,
    });
    // 4 dinners + 1 restaurant visit = 5 -> no dinner warning
    expect(result.warnings.map((w) => w.code)).not.toContain('dinner-mismatch');
    expect(result.checks.dinners).toBe(5);
  });

  it('planned counts tolerate +/-0.5 (half portions)', () => {
    for (const breakfast of [{ main: 4.5 }, { main: 5.5 }]) {
      const result = calculateTrip(
        checkInput({ breakfast: { addon: 5, ...breakfast } }),
        checkCatalog(),
      );
      expect(result.warnings.map((w) => w.code)).not.toContain(
        'breakfast-main-mismatch',
      );
    }
    const halfMore = calculateTrip(
      checkInput({ snacks: { snackx: 5.5 }, dinners: { dinnerx: 4.5 } }),
      checkCatalog(),
    );
    expect(halfMore.warnings.map((w) => w.code)).not.toContain('snack-mismatch');
    expect(halfMore.warnings.map((w) => w.code)).not.toContain('dinner-mismatch');
  });

  it('water is fine from 1.2 to 2.0 L/person/day inclusive', () => {
    for (const water of [1.2, 1.6, 2.0]) {
      const result = calculateTrip(
        checkInput({ beverages: { water } }),
        checkCatalog(),
      );
      expect(result.warnings.map((w) => w.code)).not.toContain('water-mismatch');
    }
    for (const water of [1.19, 2.01]) {
      const result = calculateTrip(
        checkInput({ beverages: { water } }),
        checkCatalog(),
      );
      const warning = result.warnings.find((w) => w.code === 'water-mismatch');
      expect(warning?.expected).toBe(1.6);
      expect(warning?.actual).toBeCloseTo(water);
    }
  });

  it('does not impose a drinks rounds/day minimum or maximum', () => {
    const at = (rounds: number) =>
      calculateTrip(checkInput({ drinkRounds: { drinkx: rounds } }), checkCatalog());
    expect(at(5).warnings.map((w) => w.code)).not.toContain('drinks-too-few');
    expect(at(15).warnings.map((w) => w.code)).not.toContain('drinks-too-many');
    expect(at(4).warnings.map((warning) => warning.code)).not.toContain('drinks-too-few');
    expect(at(16).warnings.map((warning) => warning.code)).not.toContain('drinks-too-many');
  });
});

describe('non-food counts (#11)', () => {
  const catalog: CatalogForCalc = {
    foods: [],
    recipes: [],
    shopping: [
      makeItem({
        id: 'papier',
        name: 'Küchenpapier',
        category: 'Non-Food',
        basis: 'Rollen',
        packSize: 1,
        packLabel: 'Rolle',
        pricePerPack: 3,
      }),
    ],
  };

  it('aggregates counts into packs and price; missing bucket means hidden', () => {
    expect(calculateTrip(makeInput(), catalog).lines).toEqual([]);

    const result = calculateTrip(
      makeInput({ nonFood: { papier: 2 } }),
      catalog,
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({
      itemId: 'papier',
      category: 'Non-Food',
      totalBasis: 2,
      packs: 2,
      linePrice: 6,
    });
    expect(result.totals.totalPrice).toBe(6);
  });
});

describe('restaurant visits and source breakdowns', () => {
  const snackFood = makeFood({ id: 'snack-food', kcalPer100: 1000 / 4.184 });
  const cheeseFood = makeFood({ id: 'cheese-food', kcalPer100: 1000 / 4.184 });
  const appleFood = makeFood({ id: 'apple-food', kcalPer100: 1000 / 4.184 });
  const carrotFood = makeFood({ id: 'carrot-food', kcalPer100: 1000 / 4.184 });
  const breadFood = makeFood({ id: 'bread-food', kcalPer100: 1000 / 4.184 });
  const catalog: CatalogForCalc = {
    foods: [rice, snackFood, cheeseFood, appleFood, carrotFood, ginFood, breadFood],
    recipes: [
      makeRecipe({
        id: 'restaurantbesuch',
        kind: 'dinner',
        countOnly: true,
      }),
      makeRecipe({
        id: 'main1',
        kind: 'breakfast-main',
        ingredients: [
          { foodName: 'Rice', foodId: 'rice', amountPerPerson: 50, unit: 'g' },
          { foodName: 'Bread', foodId: 'bread-food', amountPerPerson: 10, unit: 'g' },
        ],
      }),
      makeRecipe({
        id: 'dinner1',
        kind: 'dinner',
        ingredients: [
          { foodName: 'Cheese', foodId: 'cheese-food', amountPerPerson: 20, unit: 'g' },
          { foodName: 'Apple', foodId: 'apple-food', amountPerPerson: 10, unit: 'g' },
          { foodName: 'Carrot', foodId: 'carrot-food', amountPerPerson: 5, unit: 'g' },
        ],
      }),
      makeRecipe({
        id: 'snack1',
        kind: 'snack',
        ingredients: [
          { foodName: 'Snack', foodId: 'snack-food', amountPerPerson: 100, unit: 'g' },
        ],
      }),
      makeRecipe({
        id: 'drink1',
        kind: 'drink',
        ingredients: [
          { foodName: 'Gin', foodId: 'gin', amountPerDrinker: 50, unit: 'ml' },
        ],
      }),
    ],
    shopping: [
      makeItem({ id: 'bread-item', foodId: 'bread-food', category: 'Backwaren', packSize: 100, pricePerPack: 4 }),
      makeItem({ id: 'rice-item', foodId: 'rice', category: 'Grundnahrungsmittel', packSize: 500, pricePerPack: 2 }),
      makeItem({ id: 'cheese-item', foodId: 'cheese-food', category: 'Molkereiprodukte', packSize: 100, pricePerPack: 4 }),
      makeItem({ id: 'apple-item', foodId: 'apple-food', category: 'Obst', packSize: 100, pricePerPack: 6 }),
      makeItem({ id: 'carrot-item', foodId: 'carrot-food', category: 'Gemüse', packSize: 100, pricePerPack: 7 }),
      makeItem({ id: 'snack-item', foodId: 'snack-food', category: 'Snacks', packSize: 100, pricePerPack: 3 }),
      makeItem({ id: 'gin', foodId: 'gin', category: 'Getränke', basis: 'ml', packSize: 500, pricePerPack: 20 }),
      makeItem({
        id: 'cola',
        category: 'Getränke',
        basis: 'ml',
        packSize: 500,
        pricePerPack: 5,
        beverage: { kind: 'absoluteLitres', defaultValue: 0, unitLabel: 'Liter', gramsPerUnit: null },
      }),
      makeItem({
        id: 'bier',
        category: 'Getränke',
        basis: 'ml',
        packSize: 500,
        pricePerPack: 10,
        beverage: { kind: 'absoluteLitres', defaultValue: 0, unitLabel: 'Liter', gramsPerUnit: null },
      }),
    ],
  };

  it('books 3000 kJ per person per restaurant visit into energy only', () => {
    const result = calculateTrip(
      makeInput({
        breakfast: { main1: 1 },
        dinners: { dinner1: 1, restaurantbesuch: 2 },
        snacks: { snack1: 1 },
        drinkRounds: { drink1: 1 },
        beverages: { cola: 2, bier: 1 },
      }),
      catalog,
    );
    const restaurantKj = 2 * 10 * 3000;
    expect(result.totals.restaurantKj).toBeCloseTo(restaurantKj);
    expect(result.totals.energyBreakdown.restaurant).toBeCloseTo(restaurantKj);
    // No shopping line, price or weight for the visit itself.
    expect(result.lines.map((line) => line.itemId)).not.toContain('restaurantbesuch');
    expect(result.lines).toHaveLength(9);
    expect(result.totals.totalKjExDrinks).toBeCloseTo(result.totals.totalKj - 4500);
    expect(result.totals.kjPerPersonDay).toBeCloseTo(result.totals.totalKj / 50);
    expect(result.checks.dinners).toBe(3);
  });

  it('breakdowns sum to the energy and price totals, drinks split by alcohol', () => {
    const result = calculateTrip(
      makeInput({
        breakfast: { main1: 1 },
        dinners: { dinner1: 1, restaurantbesuch: 2 },
        snacks: { snack1: 1 },
        drinkRounds: { drink1: 1 },
        beverages: { cola: 2, bier: 1 },
      }),
      catalog,
    );
    const energy = result.totals.energyBreakdown;
    expect(energy.backwaren).toBeCloseTo(1000);
    expect(energy.grundnahrungsmittel).toBeCloseTo(7000);
    expect(energy.obst).toBeCloseTo(1000);
    expect(energy.gemuese).toBeCloseTo(500);
    expect(energy.molkerei).toBeCloseTo(2000);
    expect(energy.fleisch).toBeCloseTo(0);
    expect(energy.uebrigeLebensmittel).toBeCloseTo(0);
    expect(energy.snacks).toBeCloseTo(10000);
    expect(energy.alkoholfrei).toBeCloseTo(0);
    expect(energy.alkoholisch).toBeCloseTo(4500);
    expect(
      energy.backwaren +
        energy.grundnahrungsmittel +
        energy.obst +
        energy.gemuese +
        energy.molkerei +
        energy.fleisch +
        energy.uebrigeLebensmittel +
        energy.snacks +
        energy.alkoholfrei +
        energy.alkoholisch +
        energy.restaurant,
    ).toBeCloseTo(result.totals.totalKj);

    const costs = result.totals.costBreakdown;
    expect(costs.backwaren).toBeCloseTo(4);
    expect(costs.grundnahrungsmittel).toBeCloseTo(2);
    expect(costs.obst).toBeCloseTo(6);
    expect(costs.gemuese).toBeCloseTo(7);
    expect(costs.molkerei).toBeCloseTo(8);
    expect(costs.fleisch).toBeCloseTo(0);
    expect(costs.uebrigeLebensmittel).toBeCloseTo(0);
    expect(costs.snacks).toBeCloseTo(30);
    expect(costs.alkoholfrei).toBeCloseTo(20); // cola
    expect(costs.alkoholisch).toBeCloseTo(40); // gin + bier
    expect(costs.nonFood).toBeCloseTo(0);
    expect(
      costs.backwaren +
        costs.grundnahrungsmittel +
        costs.obst +
        costs.gemuese +
        costs.molkerei +
        costs.fleisch +
        costs.uebrigeLebensmittel +
        costs.snacks +
        costs.alkoholfrei +
        costs.alkoholisch +
        costs.nonFood,
    ).toBeCloseTo(result.totals.totalPrice);
  });
});
