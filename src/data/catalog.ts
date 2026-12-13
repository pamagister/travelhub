/**
 * Bundled catalog seed types + loader (Phase 1, P1-W04).
 *
 * The seed JSON under `seed/` was generated from the Excel planning
 * tool and is versioned with the app. `CatalogRepository` loads it
 * in-memory and runs schema sanity checks, throwing clear errors on
 * violation so a broken seed fails fast in tests/dev instead of
 * producing wrong shopping lists.
 *
 * Conventions preserved from Excel (do not redesign):
 * - Amounts stay in the food's basis units (g/ml/Stück/Dosen …).
 * - `kjPerBasis` is the stored kJ-per-basis value from `Lebensmittel`
 *   column I; line energy is `kjPerBasis * amount / 100` (§7).
 */

import foodsJson from './seed/foods.json';
import recipesJson from './seed/recipes.json';
import shoppingJson from './seed/shopping.json';
import metaJson from './seed/meta.json';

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
  /** Stored kJ per one basis unit (Lebensmittel column I). */
  kjPerBasis: number;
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
  /** Canonical per-person amount (ingredient block column C). Absent on drinks. */
  amountPerPerson?: number;
  /** Per-drinker amount (Drinks cards column B). Present only on drinks. */
  amountPerDrinker?: number;
  /** Unit as written in Excel (column E); null when Excel has none. */
  unit: string | null;
  /** Food basis if resolvable, otherwise null. */
  basis: string | null;
}

export interface Recipe {
  id: string;
  kind: RecipeKind;
  /** Full card title as in Excel, e.g. "Frühstück 1: Brötchen …". */
  title: string;
  description: string | null;
  instructions: string | null;
  /**
   * Persons the original card's batch amounts were written for
   * (per-person amounts are already normalized, this is provenance).
   * Null for drinks (amounts are per drinker) and restaurantbesuch.
   */
  basePersons: number | null;
  /** True only for the count-only restaurantbesuch pseudo-item. */
  countOnly: boolean;
  ingredients: RecipeIngredient[];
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

export interface CorrectionApplied {
  type: string;
  name?: string;
  from?: string;
  to?: string;
  occurrences?: number;
  contexts?: string[];
  rows?: number[];
  identical?: boolean;
}

export interface SeedCounts {
  foods: number;
  foodRowsInSheet: number;
  recipeCards: number;
  recipesIncludingPseudoItem: number;
  drinkCards: number;
  recipeIngredientRows: number;
  drinkIngredientRows: number;
  shoppingItems: number;
  beverageLines: number;
  referencedNamesDistinct: number;
  referencedNamesMapped: number;
  referencedNamesNutritionLess: number;
  referencedNamesUnmapped: number;
}

export interface SeedMeta {
  sourceFile: string;
  sourceSha256: string;
  importDate: string;
  schemaVersion: number;
  correctionsApplied: CorrectionApplied[];
  counts: SeedCounts;
}

export interface CatalogData {
  foods: Food[];
  recipes: Recipe[];
  shopping: ShoppingItem[];
  meta: SeedMeta;
}

/** Expected seed shape, frozen for v1. */
export const EXPECTED_COUNTS = {
  foods: 984,
  recipeCards: 34,
  recipesIncludingPseudoItem: 35,
  shoppingItems: 150,
  beverageLines: 24,
  recipeIngredientRows: 271,
  drinkIngredientRows: 25,
} as const;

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
  const { foods, recipes, shopping, meta } = data;

  if (foods.length !== EXPECTED_COUNTS.foods) {
    fail(`foods: expected ${EXPECTED_COUNTS.foods}, got ${foods.length}`);
  }
  const cards = recipes.filter((recipe) => !recipe.countOnly);
  const pseudoItems = recipes.filter((recipe) => recipe.countOnly);
  if (cards.length !== EXPECTED_COUNTS.recipeCards) {
    fail(
      `recipe cards: expected ${EXPECTED_COUNTS.recipeCards}, got ${cards.length}`,
    );
  }
  if (
    recipes.length !== EXPECTED_COUNTS.recipesIncludingPseudoItem ||
    pseudoItems.length !== 1 ||
    pseudoItems[0]?.id !== 'restaurantbesuch'
  ) {
    fail(
      `recipes: expected ${EXPECTED_COUNTS.recipesIncludingPseudoItem} entries ` +
        `including the restaurantbesuch pseudo-item, got ${recipes.length} ` +
        `(${pseudoItems.length} count-only)`,
    );
  }
  if (shopping.length !== EXPECTED_COUNTS.shoppingItems) {
    fail(
      `shopping items: expected ${EXPECTED_COUNTS.shoppingItems}, ` +
        `got ${shopping.length}`,
    );
  }
  const beverageItems = shopping.filter((item) => item.beverage !== null);
  if (beverageItems.length !== EXPECTED_COUNTS.beverageLines) {
    fail(
      `beverage lines: expected ${EXPECTED_COUNTS.beverageLines}, ` +
        `got ${beverageItems.length}`,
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
    if (!Number.isFinite(food.kjPerBasis) || food.kjPerBasis < 0) {
      fail(`food ${food.id}: kjPerBasis must be a finite number >= 0`);
    }
  }

  let recipeIngredientRows = 0;
  let drinkIngredientRows = 0;
  for (const recipe of recipes) {
    if (recipe.countOnly) {
      if (recipe.ingredients.length !== 0) {
        fail(`recipe ${recipe.id}: count-only item must have no ingredients`);
      }
      continue;
    }
    const isDrink = recipe.kind === 'drink';
    if (isDrink) {
      drinkIngredientRows += recipe.ingredients.length;
    } else {
      recipeIngredientRows += recipe.ingredients.length;
    }
    for (const ingredient of recipe.ingredients) {
      const amount = isDrink
        ? ingredient.amountPerDrinker
        : ingredient.amountPerPerson;
      const wrongAmount = isDrink
        ? ingredient.amountPerPerson
        : ingredient.amountPerDrinker;
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
        fail(
          `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
            `amount must be a finite number >= 0`,
        );
      }
      if (wrongAmount !== undefined) {
        fail(
          `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
            `drink/per-person amount field used inconsistently with kind`,
        );
      }
      if (ingredient.foodId === null) {
        if (ingredient.basis !== null) {
          fail(
            `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
              `basis must be null when foodId is null (nutrition-less)`,
          );
        }
      } else {
        if (!foodIds.has(ingredient.foodId)) {
          fail(
            `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
              `unknown foodId ${JSON.stringify(ingredient.foodId)}`,
          );
        }
        if (ingredient.basis === null) {
          fail(
            `recipe ${recipe.id} ingredient ${JSON.stringify(ingredient.foodName)}: ` +
              `basis is required when foodId is set`,
          );
        }
      }
    }
  }
  if (recipeIngredientRows !== EXPECTED_COUNTS.recipeIngredientRows) {
    fail(
      `recipe ingredient rows: expected ${EXPECTED_COUNTS.recipeIngredientRows}, ` +
        `got ${recipeIngredientRows}`,
    );
  }
  if (drinkIngredientRows !== EXPECTED_COUNTS.drinkIngredientRows) {
    fail(
      `drink ingredient rows: expected ${EXPECTED_COUNTS.drinkIngredientRows}, ` +
        `got ${drinkIngredientRows}`,
    );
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

  if (!/^[0-9a-f]{64}$/.test(meta.sourceSha256)) {
    fail('meta.sourceSha256 must be a 64-char lowercase hex SHA-256');
  }
  if (meta.counts.foods !== foods.length) {
    fail(
      `meta.counts.foods (${meta.counts.foods}) does not match foods.json ` +
        `(${foods.length})`,
    );
  }
  if (meta.counts.shoppingItems !== shopping.length) {
    fail(
      `meta.counts.shoppingItems (${meta.counts.shoppingItems}) does not match ` +
        `shopping.json (${shopping.length})`,
    );
  }
  if (meta.counts.beverageLines !== beverageItems.length) {
    fail(
      `meta.counts.beverageLines (${meta.counts.beverageLines}) does not match ` +
        `merged beverage lines (${beverageItems.length})`,
    );
  }
  if (meta.counts.recipeCards !== cards.length) {
    fail(
      `meta.counts.recipeCards (${meta.counts.recipeCards}) does not match ` +
        `recipes.json cards (${cards.length})`,
    );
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
  readonly meta: SeedMeta;

  private readonly foodsById: ReadonlyMap<string, Food>;
  private readonly foodsByName: ReadonlyMap<string, Food>;
  private readonly recipesById: ReadonlyMap<string, Recipe>;
  private readonly shoppingById: ReadonlyMap<string, ShoppingItem>;

  constructor(data: CatalogData) {
    validateCatalog(data);
    this.foods = data.foods;
    this.recipes = data.recipes;
    this.shoppingItems = data.shopping;
    this.meta = data.meta;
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
      meta: metaJson as unknown as SeedMeta,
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
