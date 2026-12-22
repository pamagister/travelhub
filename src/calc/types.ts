/**
 * Pure calculation types for the meal-plan -> shopping-list engine
 *
 * This module depends only on the bundled seed types from
 * `src/data/catalog.ts` (type-only import). No React, Firebase or DOM
 * APIs are used anywhere in `calc/`.
 */

import type { BeverageKind, Food, Recipe, ShoppingItem } from '../data/catalog';

/**
 * Trip planning inputs (synced `params/` + `selections/`, §8).
 *
 * All selection records are sparse maps: a missing key means a count /
 * value of 0. Beverage values are in each seed item's input unit
 * (litres per person/day, litres per drinker/day, absolute litres, or
 * absolute units); a missing beverage entry means 0, i.e. callers that
 * want the Excel saved state seed them from
 * `BeverageDefinition.defaultValue`.
 *
 * Recipe ids must match their bucket: breakfast kinds are read from
 * `breakfast`, snacks from `snacks`, dinners (including the
 * `restaurantbesuch` pseudo-item) from `dinners`, drinks from
 * `drinkRounds`. Unknown ids are ignored (calc never throws).
 */
export interface PlanInput {
  personen: number;
  tage: number;
  antialkoholiker: number;
  breakfast: Record<string, number>;
  snacks: Record<string, number>;
  dinners: Record<string, number>;
  drinkRounds: Record<string, number>;
  beverages: Record<string, number>;
  /**
   * Non-Food counts per catalog item id (DRAFT bucket, #11): one count
   * unit is one basis unit of the item (Rolle/Pkg/Stück …). Optional
   * for backwards-compatible direct calc calls; missing means 0 (the
   * UI seeds the Excel default of 1 per item, like beverages).
   */
  nonFood?: Record<string, number>;
}

/**
 * Per-item overrides for generated items (D9, synced
 * `shoppingOverrides/{itemKey}`).
 *
 * - `vorcrewQty`: amount already brought by the crew, in the item's
 *   basis units. It is subtracted from the total BEFORE pack rounding.
 * - `excluded`: hide the item entirely for this trip (and from totals).
 */
export interface ShoppingOverride {
  vorcrewQty?: number;
  excluded?: boolean;
}

export type ShoppingOverrides = Record<string, ShoppingOverride>;

/**
 * Structural catalog view required by the calculator. This matches the
 * fields exposed by `CatalogRepository` (`shopping` is the seed's
 * shopping list in catalog/category order).
 */
export interface CatalogForCalc {
  foods: readonly Food[];
  recipes: readonly Recipe[];
  shopping: readonly ShoppingItem[];
}

/**
 * One contribution to a shopping line, for the "needed for" detail in
 * the expanded shopping-list row. `amountBasis` is in the line's basis
 * units; `count` is the planned recipe count (×) respectively the
 * beverage/non-food input value.
 */
export interface ShoppingLineSource {
  sourceId: string;
  kind: 'recipe' | 'beverage' | 'nonFood';
  /**
   * Seed beverage kind for `beverage` sources (#87): decides the
   * "Benötigt für" label. `absoluteUnits` outside Getränke (snacks,
   * kg-priced produce) → Snacks und Fingerfood; everything else,
   * including absoluteUnits drinks such as Teebeutel in Getränke,
   * → Getränke-Grundversorgung. Absent for recipe/non-food.
   */
  beverageKind?: BeverageKind;
  /** Recipe title for recipe sources; null for beverage/non-food. */
  label: string | null;
  count: number;
  amountBasis: number;
  /**
   * True when this source needs the ingredient with unknown quantity
   * (seed amount `null`, e.g. seasoning to taste). Such a source may
   * have `amountBasis` 0 and contributes nothing to the numeric total.
   * Absent/false for quantified contributions.
   */
  quantityUnknown?: boolean;
}

/**
 * One visible shopping-list line (quantified total > 0, or unknown-quantity
 * presence — see `quantityUnknown` — and not excluded).
 */
export interface ShoppingLine {
  itemId: string;
  name: string;
  category: string;
  /** Basis unit of `totalBasis` (seed shopping item basis). */
  basis: string;
  /** Summed amount in basis units, before any Vorcrew subtraction. */
  totalBasis: number;
  /**
   * Display amount (§8): kg/L ceiled up to 0.1 when a g/ml total exceeds
   * 999, otherwise the raw basis amount (raw Stück/Dosen included).
   */
  displayAmount: number;
  displayUnit: string;
  /**
   * Packs to buy: ceil((totalBasis - vorcrewQty) / packSize).
   * Null when the item has no pack size (loose goods): only the display
   * amount describes the quantity to buy.
   */
  packs: number | null;
  packSize: number | null;
  packLabel: string | null;
  pricePerPack: number | null;
  /**
   * Packed items: packs * pricePerPack. Loose goods (packSize null):
   * displayed buy amount (after Vorcrew) priced per kg/L, mirroring the
   * Excel loose-goods pricing. Null when pricePerPack is null.
   */
  linePrice: number | null;
  /** kJ per basis unit from the seed food, or 0 when nutrition-less. */
  kjPerBasis: number;
  /** Line energy per the Excel convention: kjPerBasis * totalBasis / 100. */
  lineKj: number;
  /** Line energy excluding drink-round contributions. */
  lineKjExDrinks: number;
  /** Estimated weight in kg, or null when it cannot be determined. */
  weightKg: number | null;
  /** Vorcrew amount applied to this line, in basis units (default 0). */
  vorcrewQty: number;
  /** Per-recipe/beverage/non-food contributions summing to `totalBasis`. */
  sources: ShoppingLineSource[];
  /**
   * True when at least one planned recipe needs this ingredient with
   * unknown quantity (seed amount `null`). The numeric `totalBasis`
   * then covers only the quantified contributions (it is a lower
   * bound): unknown parts add no grams/ml/Stück, kJ or weight, but
   * guarantee at least one pack for packed items (see `packs` in
   * `calculate.ts`). An unknown-only packed line has `totalBasis` 0
   * and `packs` 1 (unless fully covered by a Vorcrew quantity).
   */
  quantityUnknown: boolean;
}

/**
 * Energy composition of a trip, by shopping-list category group (kJ).
 * The segments sum to `TripTotals.totalKj`; `restaurant` is the booked
 * restaurant-visit energy (no shopping line), included so the bars add up.
 *
 * `molkerei` and `fleisch` are the two subcategories of the former
 * `uebrigeLebensmittel` bucket; `uebrigeLebensmittel` keeps the remaining
 * solid-food categories (Konserven, Öl und Saucen, Gewürze, Sonstiges).
 * Drinks are split into alcoholic and non-alcoholic so both show energy.
 */
export interface EnergyBreakdown {
  /** Lines in the `Backwaren` category. */
  backwaren: number;
  /** Lines in the `Grundnahrungsmittel` category. */
  grundnahrungsmittel: number;
  /** Lines in the `Obst` category. */
  obst: number;
  /** Lines in the `Gemüse` category. */
  gemuese: number;
  /** Lines in the `Molkereiprodukte` category. */
  molkerei: number;
  /** Lines in the `Fleisch- und Wurstwaren` category. */
  fleisch: number;
  /** All other solid-food lines except the categories above, Snacks,
   * Getränke and Non-Food (Konserven, Öl und Saucen, Gewürze, …). */
  uebrigeLebensmittel: number;
  /** Lines in the `Snacks` category. */
  snacks: number;
  /** `Getränke` lines that are not alcoholic (water, juices, soft drinks, 0.0 beer…). */
  alkoholfrei: number;
  /** `Getränke` lines that are alcoholic (beer, wine, prosecco, spirits, aperol…). */
  alkoholisch: number;
  /** Booked restaurant-visit energy (3000 kJ per person per visit). */
  restaurant: number;
}

/**
 * Cost composition of a trip (EUR), mirroring `EnergyBreakdown` with the
 * same Molkereiprodukte/Fleisch & Wurst split and drinks divided into
 * alcoholic/non-alcoholic. The segments sum to `TripTotals.totalPrice`
 * (lines without a price contribute 0 and are listed in
 * `missingPriceItems`). `Non-Food` is kept separate so the food segments
 * stay honest.
 */
export interface CostBreakdown {
  /** Lines in the `Backwaren` category. */
  backwaren: number;
  grundnahrungsmittel: number;
  /** Lines in the `Obst` category. */
  obst: number;
  /** Lines in the `Gemüse` category. */
  gemuese: number;
  /** Lines in the `Molkereiprodukte` category. */
  molkerei: number;
  /** Lines in the `Fleisch- und Wurstwaren` category. */
  fleisch: number;
  /** All other solid-food lines except the categories above, Snacks and
   * Getränke (Konserven, Öl und Saucen, Gewürze, …). */
  uebrigeLebensmittel: number;
  snacks: number;
  /** `Getränke` lines that are not alcoholic (water, juices, soft drinks, 0.0 beer…). */
  alkoholfrei: number;
  /** `Getränke` lines that are alcoholic (beer, wine, prosecco, spirits, aperol…). */
  alkoholisch: number;
  /** Lines in the `Non-Food` category. */
  nonFood: number;
}

export interface TripTotals {
  totalKj: number;
  /** Total energy with drink-round contributions removed (§7 task definition). */
  totalKjExDrinks: number;
  kjPerPersonDay: number;
  kjPerPersonDayExDrinks: number;
  /** Booked restaurant-visit energy in kJ (already included in totalKj*). */
  restaurantKj: number;
  /** Energy composition; segments sum to `totalKj`. */
  energyBreakdown: EnergyBreakdown;
  /** Cost composition; segments sum to `totalPrice`. */
  costBreakdown: CostBreakdown;
  /** Sum of visible line prices (null prices contribute 0). */
  totalPrice: number;
  /**
   * Clean weight recomputation: g/ml at /1000, Stück/Dosen via the
   * food's gramsPerBasis; unknown weights contribute 0 and are listed.
   */
  totalWeightKg: number;
  /** Visible item ids whose pricePerPack is null, in catalog order. */
  missingPriceItems: string[];
  /** Visible item ids whose weight could not be determined, in catalog order. */
  missingWeightItems: string[];
}

export type CalcWarningCode =
  | 'breakfast-main-mismatch'
  | 'breakfast-addon-mismatch'
  | 'snack-mismatch'
  | 'dinner-mismatch'
  | 'water-mismatch'
  | 'drinks-too-few'
  | 'drinks-too-many';

/**
 * Structured plausibility warning (§9). Carries only English codes and
 * numbers; German UI text is rendered in Phase 4.
 */
export interface CalcWarning {
  code: CalcWarningCode;
  expected: number;
  actual: number;
}

/** Raw check values behind the warnings (for the Phase 4 checks panel). */
export interface CheckValues {
  breakfastMain: number;
  breakfastAddon: number;
  snacks: number;
  dinners: number;
  /** Litres per person per day, or null when personen/tage are 0. */
  waterPerPersonDayLitres: number | null;
  /** Drink rounds per day, or null when tage is 0. */
  drinksRoundsPerDay: number | null;
  drinkers: number;
}

export interface CalculationResult {
  /** Visible lines in catalog category order (seed shopping order). */
  lines: ShoppingLine[];
  totals: TripTotals;
  warnings: CalcWarning[];
  checks: CheckValues;
}
