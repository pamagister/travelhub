/**
 * Handover stepper increments (Phase 2, P2-W01).
 *
 * Pure helpers modelled on `handoverShareText.ts`: the step is the
 * purchasable pack size when one is known, otherwise a sensible
 * fallback by unit — 100 for mass/volume basis units (`g`/`ml`,
 * where stepping by 1 would be tedious), 1 for count units
 * (`Stück`, `Dosen`, `Rollen`, any free manual unit). Amounts of
 * 1000 or more in `g`/`ml` also render readably (`1,5 L`, `2 kg`)
 * as a hint next to the row; the raw input always keeps the exact
 * basis value so leftovers like 320 g stay typeable.
 */

import { formatNumber } from '../planning/format';

/** Step for the handover +/− buttons: pack size wins, else unit fallback. */
export function handoverStep(
  packSize: number | null | undefined,
  unit: string,
): number {
  if (packSize !== null && packSize !== undefined && packSize > 0) {
    return packSize;
  }
  return unit === 'g' || unit === 'ml' ? 100 : 1;
}

/** Readable amount: `>= 1000` in g/ml becomes kg/L, else plain value + unit. */
export function formatHandoverAmount(value: number, unit: string): string {
  if (value >= 1000 && unit === 'g') {
    return `${formatNumber(value / 1000)} kg`;
  }
  if (value >= 1000 && unit === 'ml') {
    return `${formatNumber(value / 1000)} L`;
  }
  return `${formatNumber(value)} ${unit}`;
}
