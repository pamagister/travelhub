/**
 * Plausibility checks (§9): structured warnings only, never errors.
 *
 * Tolerances follow the Excel `Willkommen` checks, with clean inclusive
 * boundaries:
 * - planned counts (breakfast mains, snacks, dinners): no warning
 *   when |actual - tage| <= 0.5 (a half extra portion is fine);
 * - breakfast add-ons: no warning when |sum - tage| <= 1 (Excel:
 *   ABS(sum-tage) < 2, its "Super" tolerance);
 * - water: no warning for 1.2 to 2.0 litres/person/day inclusive
 *   (guarded by a small epsilon against float noise);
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

  if (Math.abs(counts.breakfastMain - tage) > 0.5 + EPSILON) {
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
  if (Math.abs(counts.snacks - tage) > 0.5 + EPSILON) {
    warnings.push({
      code: 'snack-mismatch',
      expected: tage,
      actual: counts.snacks,
    });
  }
  if (Math.abs(counts.dinners - tage) > 0.5 + EPSILON) {
    warnings.push({
      code: 'dinner-mismatch',
      expected: tage,
      actual: counts.dinners,
    });
  }
  if (
    counts.waterPerPersonDayLitres !== null &&
    (counts.waterPerPersonDayLitres < 1.2 - EPSILON ||
      counts.waterPerPersonDayLitres > 2.0 + EPSILON)
  ) {
    warnings.push({
      code: 'water-mismatch',
      expected: 1.6,
      actual: counts.waterPerPersonDayLitres,
    });
  }
  return warnings;
}
