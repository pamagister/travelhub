/**
 * Pure meal-plan -> shopping-list calculation (Phase 2, P2-W01-W03).
 *
 * Aggregation (§8), summed per shopping item in basis units:
 * - recipes: amountPerPerson * personen * count;
 * - drinks: amountPerDrinker * drinkers * rounds, where
 *   drinkers = max(personen - antialkoholiker, 0);
 * - beverages by seed kind: basicPerPersonDay (litres * personen *
 *   tage * 1000), basicPerDrinkerDay (litres * drinkers * tage *
 *   1000), absoluteLitres (litres * 1000), absoluteUnits (units *
 *   gramsPerUnit; the three direct-gram items carry gramsPerUnit 1).
 *
 * Recipe ingredients map to shopping items via their resolved food id
 * (the seed models exactly one shopping item per referenced food;
 * nutrition-less ingredients such as Muskat/Kreuzkuemmel have no
 * shopping item and contribute nothing, as in Excel). Contributions
 * whose ingredient basis differs from the shopping item basis are
 * skipped rather than mixing bases.
 *
 * Excel deviations are intentional: Non-Food hardcoding,
 * Pesto's stale price cell, Snack 5 Joghurt's missing G cell, loose
 * goods packs (= display amount in Excel, null here), the 1.1/1.05
 * weight factors, and the ex-drinks definition (drink rounds only,
 * not the whole Getränke category).
 */

import { foodKjPerBasis } from '../data/catalog';
import { buildWarnings } from './checks';
import type {
  CalculationResult,
  CatalogForCalc,
  CheckValues,
  PlanInput,
  ShoppingLine,
  ShoppingLineSource,
  ShoppingOverrides,
  TripTotals,
} from './types';

/** Float guard for ceil operations at exact pack/display boundaries. */
const CEIL_EPSILON = 1e-6;
/** Totals at or below this are float dust and count as zero. */
const ZERO_EPSILON = 1e-9;

/** Sanitized non-negative finite number; anything else becomes 0. */
function nonNegative(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function ceilWithEpsilon(ratio: number): number {
  return Math.max(0, Math.ceil(ratio - CEIL_EPSILON));
}

interface DisplayAmount {
  amount: number;
  unit: string;
}

/** §8 display amount: kg/L ceiled to 0.1 above 999 g/ml, raw otherwise. */
function displayFor(totalBasis: number, basis: string): DisplayAmount {
  if ((basis === 'g' || basis === 'ml') && totalBasis > 999) {
    return {
      amount: ceilWithEpsilon((totalBasis / 1000) * 10) / 10,
      unit: basis === 'g' ? 'kg' : 'L',
    };
  }
  return { amount: totalBasis, unit: basis };
}

/**
 * Loose-goods price (packSize null): the displayed buy amount priced
 * per kg/L, mirroring Excel (F = display amount, N = F * M with the
 * g/ml -> kg/L conversion). For non-g/ml bases the per-unit price is
 * applied to the remaining amount directly.
 */
function looseLinePrice(
  remainingBasis: number,
  basis: string,
  pricePerPack: number,
): number {
  const display = displayFor(remainingBasis, basis);
  if (display.unit === 'kg' || display.unit === 'L') {
    return display.amount * pricePerPack;
  }
  if (display.unit === 'g' || display.unit === 'ml') {
    return (display.amount / 1000) * pricePerPack;
  }
  return remainingBasis * pricePerPack;
}

interface BasisTotals {
  total: number;
  /** Subset of `total` contributed by drink rounds (for ex-drinks energy). */
  drinkTotal: number;
}

function countForBucket(
  input: PlanInput,
  kind: string,
): Record<string, number> {
  switch (kind) {
    case 'breakfast-basic':
    case 'breakfast-main':
    case 'breakfast-addon':
      return input.breakfast ?? {};
    case 'snack':
      return input.snacks ?? {};
    case 'dinner':
      return input.dinners ?? {};
    case 'drink':
      return input.drinkRounds ?? {};
    default:
      return {};
  }
}

/**
 * Calculate the derived shopping list, totals and checks for a trip.
 *
 * Pure: no React/Firebase/DOM access, inputs are never mutated, and
 * malformed numbers (NaN, negatives, unknown ids) are sanitized
 * instead of throwing.
 */
export function calculateTrip(
  input: PlanInput,
  catalog: CatalogForCalc,
  overrides: ShoppingOverrides = {},
): CalculationResult {
  const personen = nonNegative(input.personen);
  const tage = nonNegative(input.tage);
  const antialkoholiker = nonNegative(input.antialkoholiker);
  const drinkers = Math.max(personen - antialkoholiker, 0);

  const foodsById = new Map(catalog.foods.map((food) => [food.id, food]));
  const shoppingByFoodId = new Map<string, CatalogForCalc['shopping'][number]>();
  for (const item of catalog.shopping) {
    if (item.foodId !== null && !shoppingByFoodId.has(item.foodId)) {
      shoppingByFoodId.set(item.foodId, item);
    }
  }

  const totalsByItemId = new Map<string, BasisTotals>();
  const sourcesByItemId = new Map<string, Map<string, ShoppingLineSource>>();
  for (const item of catalog.shopping) {
    totalsByItemId.set(item.id, { total: 0, drinkTotal: 0 });
    sourcesByItemId.set(item.id, new Map());
  }
  const addContribution = (
    itemId: string,
    amount: number,
    isDrink: boolean,
    source?: Omit<ShoppingLineSource, 'amountBasis'>,
  ): void => {
    if (!(amount > 0)) {
      return;
    }
    const entry = totalsByItemId.get(itemId);
    if (!entry) {
      return;
    }
    entry.total += amount;
    if (isDrink) {
      entry.drinkTotal += amount;
    }
    if (source) {
      const bySource = sourcesByItemId.get(itemId);
      const key = `${source.kind}:${source.sourceId}`;
      const existing = bySource?.get(key);
      if (existing) {
        existing.amountBasis += amount;
      } else {
        bySource?.set(key, { ...source, amountBasis: amount });
      }
    }
  };

  // --- Recipe and drink contributions -------------------------------------
  let breakfastMain = 0;
  let breakfastAddon = 0;
  let snackCount = 0;
  let dinnerCount = 0;
  let drinkRoundsTotal = 0;

  for (const recipe of catalog.recipes) {
    const bucket = countForBucket(input, recipe.kind);
    const count = nonNegative(bucket[recipe.id]);
    if (recipe.kind === 'breakfast-main') {
      breakfastMain += count;
    } else if (recipe.kind === 'breakfast-addon') {
      breakfastAddon += count;
    } else if (recipe.kind === 'snack') {
      snackCount += count;
    } else if (recipe.kind === 'dinner') {
      dinnerCount += count;
    } else if (recipe.kind === 'drink') {
      drinkRoundsTotal += count;
    }
    if (count === 0 || recipe.countOnly) {
      continue;
    }
    const isDrink = recipe.kind === 'drink';
    for (const ingredient of recipe.ingredients) {
      if (ingredient.foodId === null) {
        continue;
      }
      const item = shoppingByFoodId.get(ingredient.foodId);
      if (!item) {
        continue;
      }
      const effectiveBasis =
        ingredient.unit ?? foodsById.get(ingredient.foodId)?.basis ?? null;
      if (effectiveBasis !== null && effectiveBasis !== item.basis) {
        continue;
      }
      const amount = isDrink
        ? nonNegative(ingredient.amountPerDrinker) * drinkers * count
        : nonNegative(ingredient.amountPerPerson) * personen * count;
      addContribution(item.id, amount, isDrink, {
        sourceId: recipe.id,
        kind: 'recipe',
        label: recipe.title,
        count,
      });
    }
  }

  // --- Beverage contributions (Getränke kinds 1-4) -------------------------
  const beverageValues = input.beverages ?? {};
  for (const item of catalog.shopping) {
    const beverage = item.beverage;
    if (beverage === null) {
      continue;
    }
    const value = nonNegative(beverageValues[item.id]);
    if (value === 0) {
      continue;
    }
    let amount: number;
    switch (beverage.kind) {
      case 'basicPerPersonDay':
        amount = value * personen * tage * 1000;
        break;
      case 'basicPerDrinkerDay':
        amount = value * drinkers * tage * 1000;
        break;
      case 'absoluteLitres':
        amount = value * 1000;
        break;
      case 'absoluteUnits':
        amount = value * (beverage.gramsPerUnit ?? 1);
        break;
    }
    addContribution(item.id, amount, false, {
      sourceId: item.id,
      kind: 'beverage',
      label: null,
      count: value,
    });
  }

  // --- Non-Food contributions (DRAFT bucket, #11) ---------------------------
  // Excel hardcodes a basis total of 1 per Non-Food item; here the user
  // picks a count per item (UI default 1) and one count unit is one
  // basis unit (packSize is 1 for all 16 seed items).
  const nonFoodValues = input.nonFood ?? {};
  for (const item of catalog.shopping) {
    if (item.category !== 'Non-Food') {
      continue;
    }
    const value = nonNegative(nonFoodValues[item.id]);
    addContribution(item.id, value, false, {
      sourceId: item.id,
      kind: 'nonFood',
      label: null,
      count: value,
    });
  }

  // --- Water check value ----------------------------------------------------
  // Basic-supply water lines are the basicPerPersonDay items in the seed
  // (Stilles/Sprudelwasser); use their planned line totals, as Excel's
  // SUM(I3:I4) does.
  let waterBasisTotal = 0;
  for (const item of catalog.shopping) {
    if (item.beverage?.kind === 'basicPerPersonDay') {
      waterBasisTotal += totalsByItemId.get(item.id)?.total ?? 0;
    }
  }
  const waterPerPersonDayLitres =
    personen > 0 && tage > 0
      ? waterBasisTotal / 1000 / personen / tage
      : null;

  // --- Visible lines ---------------------------------------------------------
  const lines: ShoppingLine[] = [];
  for (const item of catalog.shopping) {
    const agg = totalsByItemId.get(item.id) ?? { total: 0, drinkTotal: 0 };
    const totalBasis = agg.total;
    if (!(totalBasis > ZERO_EPSILON)) {
      continue;
    }
    const override = overrides[item.id];
    if (override?.excluded) {
      continue;
    }
    const vorcrewQty = nonNegative(override?.vorcrewQty);
    const remainingBasis = Math.max(totalBasis - vorcrewQty, 0);
    const display = displayFor(totalBasis, item.basis);
    const food = item.foodId !== null ? foodsById.get(item.foodId) : undefined;
    const kjPerBasis = food ? foodKjPerBasis(food) : 0;
    const lineKj = (kjPerBasis * totalBasis) / 100;
    const drinkKj = (kjPerBasis * agg.drinkTotal) / 100;

    let packs: number | null;
    let packLabel: string | null;
    let linePrice: number | null;
    if (item.packSize === null) {
      packs = null;
      packLabel = null;
      linePrice =
        item.pricePerPack === null
          ? null
          : looseLinePrice(remainingBasis, item.basis, item.pricePerPack);
    } else {
      packs =
        remainingBasis > 0
          ? ceilWithEpsilon(remainingBasis / item.packSize)
          : 0;
      packLabel = item.packLabel;
      linePrice =
        item.pricePerPack === null ? null : packs * item.pricePerPack;
    }

    let weightKg: number | null;
    if (item.basis === 'g' || item.basis === 'ml') {
      weightKg = totalBasis / 1000;
    } else if (food) {
      weightKg = (totalBasis * food.gramsPerBasis) / 1000;
    } else {
      weightKg = null;
    }

    lines.push({
      itemId: item.id,
      name: item.name,
      category: item.category,
      basis: item.basis,
      totalBasis,
      displayAmount: display.amount,
      displayUnit: display.unit,
      packs,
      packSize: item.packSize,
      packLabel,
      pricePerPack: item.pricePerPack,
      linePrice,
      kjPerBasis,
      lineKj,
      lineKjExDrinks: lineKj - drinkKj,
      weightKg,
      vorcrewQty,
      sources: [...(sourcesByItemId.get(item.id)?.values() ?? [])].filter(
        (source) => source.amountBasis > 0,
      ),
    });
  }

  // --- Totals over visible lines ----------------------------------------------
  let totalKj = 0;
  let totalKjExDrinks = 0;
  let totalPrice = 0;
  let totalWeightKg = 0;
  const missingPriceItems: string[] = [];
  const missingWeightItems: string[] = [];
  for (const line of lines) {
    totalKj += line.lineKj;
    totalKjExDrinks += line.lineKjExDrinks;
    if (line.linePrice === null) {
      missingPriceItems.push(line.itemId);
    } else {
      totalPrice += line.linePrice;
    }
    if (line.weightKg === null) {
      missingWeightItems.push(line.itemId);
    } else {
      totalWeightKg += line.weightKg;
    }
  }

  const perDayDivisor = personen * tage;
  const totals: TripTotals = {
    totalKj,
    totalKjExDrinks,
    kjPerPersonDay: perDayDivisor > 0 ? totalKj / perDayDivisor : 0,
    kjPerPersonDayExDrinks:
      perDayDivisor > 0 ? totalKjExDrinks / perDayDivisor : 0,
    totalPrice,
    totalWeightKg,
    missingPriceItems,
    missingWeightItems,
  };

  const drinksRoundsPerDay = tage > 0 ? drinkRoundsTotal / tage : null;
  const checks: CheckValues = {
    breakfastMain,
    breakfastAddon,
    snacks: snackCount,
    dinners: dinnerCount,
    waterPerPersonDayLitres,
    drinksRoundsPerDay,
    drinkers,
  };
  const warnings = buildWarnings({
    tage,
    breakfastMain,
    breakfastAddon,
    snacks: snackCount,
    dinners: dinnerCount,
    waterPerPersonDayLitres,
    drinksRoundsPerDay,
  });

  return { lines, totals, warnings, checks };
}
