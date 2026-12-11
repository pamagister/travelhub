/**
 * Plausibility checks (§9): structured warnings only, never errors.
 *
 * Tolerances follow the Excel `Willkommen` checks, with clean inclusive
 * boundaries:
 * - breakfast add-ons: no warning when |sum - tage| <= 1 (Excel:
 *   ABS(sum-tage) < 2, its "Super" tolerance);
 * - water: no warning when |actual - 1.6| <= 0.3 litres/person/day
 *   (Excel uses a strict < 0.3; the endpoint is treated as inside the
 *   tolerance here, guarded by a small epsilon against float noise);
 * - drinks: no warning for 1-3 rounds/day inclusive (Excel: <1 and >3
 *   are flagged).
 */

import type { CalcWarning } from './types';

export interface CheckCounts {
  tage: number;
  breakfastMain: number;
  breakfastAddon: number;
  snacks: number;
  dinners: number;
  waterPerPersonDayLitres: number | null;
  drinksRoundsPerDay: number | null;
}

const EPSILON = 1e-9;

export function buildWarnings(counts: CheckCounts): CalcWarning[] {
  const warnings: CalcWarning[] = [];
  const { tage } = counts;

  if (counts.breakfastMain !== tage) {
    warnings.push({
      code: 'breakfast-main-mismatch',
      expected: tage,
      actual: counts.breakfastMain,
    });
  }
  if (Math.abs(counts.breakfastAddon - tage) > 1 + EPSILON) {
    warnings.push({
      code: 'breakfast-addon-mismatch',
      expected: tage,
      actual: counts.breakfastAddon,
    });
  }
  if (counts.snacks !== tage) {
    warnings.push({
      code: 'snack-mismatch',
      expected: tage,
      actual: counts.snacks,
    });
  }
  if (counts.dinners !== tage) {
    warnings.push({
      code: 'dinner-mismatch',
      expected: tage,
      actual: counts.dinners,
    });
  }
  if (
    counts.waterPerPersonDayLitres !== null &&
    Math.abs(counts.waterPerPersonDayLitres - 1.6) > 0.3 + EPSILON
  ) {
    warnings.push({
      code: 'water-mismatch',
      expected: 1.6,
      actual: counts.waterPerPersonDayLitres,
    });
  }
  if (counts.drinksRoundsPerDay !== null) {
    if (counts.drinksRoundsPerDay < 1 - EPSILON) {
      warnings.push({
        code: 'drinks-too-few',
        expected: 1,
        actual: counts.drinksRoundsPerDay,
      });
    } else if (counts.drinksRoundsPerDay > 3 + EPSILON) {
      warnings.push({
        code: 'drinks-too-many',
        expected: 3,
        actual: counts.drinksRoundsPerDay,
      });
    }
  }
  return warnings;
}
