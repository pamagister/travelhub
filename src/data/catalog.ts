/**
 * Bundled catalog seed types + loader (Phase 1, P1-W04).
 *
 * The seed JSON under `seed/` (`foods.json`, `recipes.json`,
 * `shopping.json`) is versioned with the app. `CatalogRepository`
 * loads it in-memory and runs schema sanity checks, throwing clear
 * errors on violation so a broken seed fails fast in tests/dev
 * instead of producing wrong shopping lists. Absolute counts are
 * derived from the arrays — the seed carries no meta/counts file.
 *
 * Conventions (do not redesign):
 * - Amounts stay in the food's basis units (g/ml/Stück/Dosen …).
 * - kJ per basis unit is derived via `foodKjPerBasis`; line energy is
 *   `kjPerBasis * amount / 100` (§7). It is not stored in the seed.
 */

import foodsJson from './seed/foods.json';
import recipesJson from './seed/recipes.json';
import shoppingJson from './seed/shopping.json';

/** Basis values used by entries on the `Lebensmittel` sheet. */
export type FoodBasis = 'g' | 'ml' | 'Stück' | 'Dosen';

export interface Food {
  id: string;
  name: string;
  basis: FoodBasis;
  /** Grams per one basis unit (1 for g/ml foods, e.g. 50 for eggs). */
  gramsPerBasis: number;
  kcalPer100: number;
  fatPer100: number;
  carbsPer100: number;
  proteinPer100: number;
  fibrePer100: number;
}

/**
 * kJ per one basis unit, derived from the stored per-100 values:
 * `kcalPer100 * 4.184 * gramsPerBasis` (Excel Lebensmittel column I).
 */
export function foodKjPerBasis(food: Food): number {
  return food.kcalPer100 * 4.184 * food.gramsPerBasis;
}

/**
 * Recipe groups: the breakfast Basic card is neither a main breakfast nor
 * an add-on for the §9 checks (Excel sums only the two mains), so it gets
 * its own kind. `restaurantbesuch` is a count-only dinner pseudo-item.
 */
export type RecipeKind =
  | 'breakfast-basic'
  | 'breakfast-main'
  | 'breakfast-addon'
  | 'snack'
  | 'dinner'
  | 'drink';

export interface RecipeIngredient {
  /** Food name as written in Excel (recipe ingredients: column F). */
  foodName: string;
  /** Resolved food id, or null for explicitly nutrition-less names. */
  foodId: string | null;
  /**
   * Canonical per-person amount (ingredient block column C). Absent on
   * drinks. `null` = quantity unknown/unquantified (e.g. seasoning to
   * taste): the ingredient contributes no numeric amount anywhere.
   * A numeric amount is a budgeted estimate and must be > 0; zero is
   * not a valid seed value (see AGENTS.md "Recipe ingredient quantities").
   */
  amountPerPerson?: number | null;
  /** Per-drinker amount (Drinks cards column B). Present only on drinks; `null` as above. */
  amountPerDrinker?: number | null;
  /** Unit as written in Excel (column E); null when Excel has none. */
  unit: string | null;
}

export interface Recipe {
  id: string;
  kind: RecipeKind;
  /** Optional display category, e.g. `gebaech` for baked goods within snacks. */
  category?: string | null;
  /**
   * When false the ingredient amounts are the absolute recipe quantity
   * (for the recipe's own yield) and are not multiplied by the trip's
   * person count. Missing/`true` keeps the historical per-person behavior.
   */
  scaleWithPersons?: boolean;
  /** Dish name as shown in the UI, e.g. "Brötchen …" (no meal prefix; the grouping headings provide the category). */
  title: string;
  description: string | null;
  instructions: string | null;
  /** True only for the count-only restaurantbesuch pseudo-item. */
  countOnly: boolean;
  ingredients: RecipeIngredient[];
}

/** Id of the count-only restaurant-visit pseudo-item (a dinner without shopping). */
export const RESTAURANT_VISIT_ID = 'restaurantbesuch';

/**
 * Energy booked for one restaurant visit, per person (kJ). A restaurant
 * evening (starter, main, dessert, drinks) is deliberately booked generously
 * so the per-person-per-day energy balance (target 8,400 kJ) also balances
 * on restaurant days. It creates no shopping line, price or weight.
 */
export const RESTAURANT_KJ_PER_PERSON = 3000;

/**
 * Shopping items in the `Getränke` category that contain alcohol, for the
 * alcoholic/non-alcoholic split in the cost breakdown. `bier-alkoholfrei`
 * and `ginger-beer-ale` are deliberately not alcoholic.
 */
export const ALCOHOLIC_SHOPPING_ITEM_IDS: ReadonlySet<string> = new Set([
  'bier',
  'radler',
  'wein',
  'prosecco',
  'gin',
  'rum',
  'wodka',
  'aperol',
]);

/** True when the shopping item is an alcoholic drink (see above). */
export function isAlcoholicShoppingItem(itemId: string): boolean {
  return ALCOHOLIC_SHOPPING_ITEM_IDS.has(itemId);
}

/**
 * The four `Getränke` input kinds (§7):
 * - basicPerPersonDay: litres per person per day × personen × tage
 * - basicPerDrinkerDay: litres per drinking person per day × drinkers × tage
 * - absoluteLitres: absolute litres for the whole trip
 * - absoluteUnits: absolute units (bags/packs/…) × gramsPerUnit → grams
 */
export type BeverageKind =
  | 'basicPerPersonDay'
  | 'basicPerDrinkerDay'
  | 'absoluteLitres'
  | 'absoluteUnits';

export interface BeverageDefinition {
  kind: BeverageKind;
  /** Saved Excel input value in the kind's input unit (litres or units/grams). */
  defaultValue: number;
  /** Input unit label for absolute kinds ('Liter', 'Tüten', 'g', …). */
  unitLabel: string | null;
  /** Grams per input unit; non-null only for `absoluteUnits`. */
  gramsPerUnit: number | null;
}

export interface ShoppingItem {
  id: string;
  name: string;
  /** One of the 11 Einkaufsliste categories (German, as in Excel). */
  category: string;
  /**
   * Basis unit of amounts for this item. From `Lebensmittel` for foods;
   * from Einkaufsliste column J for Non-Food items (e.g. 'Rollen', 'Pkg').
   */
  basis: string;
  /** Purchasable pack size in basis units; null = loose/by display unit. */
  packSize: number | null;
  /** Pack label such as "Flasche 1500ml" / "Pack 200g" (column G). */
  packLabel: string | null;
  /** Price per purchasable pack in EUR (column M); null where Excel has none. */
  pricePerPack: number | null;
  /** Resolved food id for nutrition lookup, or null if nutrition-less. */
  foodId: string | null;
  /** Merged `Getränke` input definition, or null for non-beverage items. */
  beverage: BeverageDefinition | null;
}

export interface CatalogData {
  foods: Food[];
  recipes: Recipe[];
  shopping: ShoppingItem[];
}

const FOOD_BASES: ReadonlySet<string> = new Set(['g', 'ml', 'Stück', 'Dosen']);
const BEVERAGE_KINDS: ReadonlySet<string> = new Set([
  'basicPerPersonDay',
  'basicPerDrinkerDay',
  'absoluteLitres',
  'absoluteUnits',
]);

function fail(message: string): never {
  throw new Error(`Catalog seed sanity check failed: ${message}`);
}

function checkUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      fail(`${label} contains duplicate entry ${JSON.stringify(value)}`);
    }
    seen.add(value);
  }
}

function validateCatalog(data: CatalogData): void {
  const { foods, recipes, shopping } = data;

  // Exactly one count-only pseudo-item, and it must be restaurantbesuch.
  const pseudoItems = recipes.filter((recipe) => recipe.countOnly);
  if (pseudoItems.length !== 1 || pseudoItems[0]?.id !== RESTAURANT_VISIT_ID) {
    fail(
      `recipes: expected exactly one count-only pseudo-item ` +
        `(restaurantbesuch), got ${pseudoItems.length} ` +
        `(${pseudoItems.map((recipe) => recipe.id).join(', ') || 'none'})`,
    );
  }

  checkUnique(foods.map((food) => food.id), 'foods.id');
  checkUnique(foods.map((food) => food.name), 'foods.name');
  checkUnique(recipes.map((recipe) => recipe.id), 'recipes.id');
  checkUnique(shopping.map((item) => item.id), 'shopping.id');
  checkUnique(shopping.map((item) => item.name), 'shopping.name');

  const foodIds = new Set(foods.map((food) => food.id));
  for (const food of foods) {
    if (!FOOD_BASES.has(food.basis)) {
      fail(`food ${food.id}: unexpected basis ${JSON.stringify(food.basis)}`);
    }
    if (!(food.gramsPerBasis > 0)) {
      fail(`food ${food.id}: gramsPerBasis must be > 0`);
    }
    if (!Number.isFinite(food.kcalPer100) || food.kcalPer100 < 0) {
      fail(`food ${food.id}: kcalPer100 must be a finite number >= 0`);
    }
  }

  for (const recipe of recipes) {
    if (recipe.countOnly) {
      if (recipe.ingredients.length !== 0) {
        fail(`recipe ${recipe.id}: count-only item must have no ingredients`);
      }
      continue;
    }
    const isDrink = recipe.kind === 'drink';
    for (const ingredient of recipe.ingredients) {
      const amount = isDrink
        ? ingredient.amountPerDrinker
        : ingredient.amountPerPerson;
      const wrongAmount = isDrink
        ? ingredient.amountPerPerson
        : ingredient.amountPerDrinker;
      if (
        amount !== null &&
        (typeof amount !== 'number' || !Number.isFinite(amount) || !(amount > 0))
      ) {
        fail(
          `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
            `amount must be null (unknown quantity) or a finite number > 0`,
        );
      }
      if (wrongAmount !== undefined) {
        fail(
          `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
            `drink/per-person amount field used inconsistently with kind`,
        );
      }
      if (ingredient.foodId !== null && !foodIds.has(ingredient.foodId)) {
        fail(
          `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
            `unknown foodId ${JSON.stringify(ingredient.foodId)}`,
        );
      }
    }
  }
  for (const item of shopping) {
    if (!item.basis) {
      fail(`shopping item ${item.id}: basis must be a non-empty string`);
    }
    if (item.category === null || item.category === '') {
      fail(`shopping item ${item.id}: category is required`);
    }
    if (item.packSize !== null && !(item.packSize > 0)) {
      fail(`shopping item ${item.id}: packSize must be > 0 or null`);
    }
    if (
      item.pricePerPack !== null &&
      (!Number.isFinite(item.pricePerPack) || item.pricePerPack < 0)
    ) {
      fail(`shopping item ${item.id}: pricePerPack must be >= 0 or null`);
    }
    if (item.foodId !== null && !foodIds.has(item.foodId)) {
      fail(
        `shopping item ${item.id}: unknown foodId ${JSON.stringify(item.foodId)}`,
      );
    }
    if (item.beverage !== null) {
      const beverage = item.beverage;
      if (!BEVERAGE_KINDS.has(beverage.kind)) {
        fail(
          `shopping item ${item.id}: unknown beverage kind ` +
            `${JSON.stringify(beverage.kind)}`,
        );
      }
      if (!Number.isFinite(beverage.defaultValue) || beverage.defaultValue < 0) {
        fail(`shopping item ${item.id}: beverage defaultValue must be >= 0`);
      }
      if (beverage.kind === 'absoluteUnits') {
        if (beverage.gramsPerUnit === null || !(beverage.gramsPerUnit > 0)) {
          fail(
            `shopping item ${item.id}: absoluteUnits requires gramsPerUnit > 0`,
          );
        }
      } else if (beverage.gramsPerUnit !== null) {
        fail(
          `shopping item ${item.id}: gramsPerUnit is only allowed for ` +
            `absoluteUnits beverages`,
        );
      }
    }
  }

}

/**
 * In-memory catalog over the bundled seed (§5: seed is read through a
 * CatalogRepository; UI/calc never touch JSON files directly).
 */
export class CatalogRepository {
  readonly foods: readonly Food[];
  readonly recipes: readonly Recipe[];
  readonly shoppingItems: readonly ShoppingItem[];

  private readonly foodsById: ReadonlyMap<string, Food>;
  private readonly foodsByName: ReadonlyMap<string, Food>;
  private readonly recipesById: ReadonlyMap<string, Recipe>;
  private readonly shoppingById: ReadonlyMap<string, ShoppingItem>;

  constructor(data: CatalogData) {
    validateCatalog(data);
    this.foods = data.foods;
    this.recipes = data.recipes;
    this.shoppingItems = data.shopping;
    this.foodsById = new Map(data.foods.map((food) => [food.id, food]));
    this.foodsByName = new Map(data.foods.map((food) => [food.name, food]));
    this.recipesById = new Map(data.recipes.map((recipe) => [recipe.id, recipe]));
    this.shoppingById = new Map(
      data.shopping.map((item) => [item.id, item]),
    );
  }

  /** Load the bundled seed JSON shipped with the app. */
  static loadBundled(): CatalogRepository {
    return new CatalogRepository({
      foods: foodsJson as unknown as Food[],
      recipes: recipesJson as unknown as Recipe[],
      shopping: shoppingJson as unknown as ShoppingItem[],
    });
  }

  getFoodById(id: string): Food | undefined {
    return this.foodsById.get(id);
  }

  getFoodByName(name: string): Food | undefined {
    return this.foodsByName.get(name);
  }

  getRecipeById(id: string): Recipe | undefined {
    return this.recipesById.get(id);
  }

  getShoppingItemById(id: string): ShoppingItem | undefined {
    return this.shoppingById.get(id);
  }
}
