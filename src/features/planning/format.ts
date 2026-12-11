/**
 * German number formatting for planning UI text (D12).
 *
 * Amounts coming from the seed can carry many decimal places (batch
 * totals divided by the card's base persons), so display values are
 * rounded to at most two fraction digits with the de-DE locale.
 */

const FORMATTERS = new Map<number, Intl.NumberFormat>();

function formatter(maximumFractionDigits: number): Intl.NumberFormat {
  let cached = FORMATTERS.get(maximumFractionDigits);
  if (!cached) {
    cached = new Intl.NumberFormat('de-DE', { maximumFractionDigits });
    FORMATTERS.set(maximumFractionDigits, cached);
  }
  return cached;
}

/** Format a number German-style (comma decimal separator), max 2 fraction digits. */
export function formatNumber(value: number, maximumFractionDigits = 2): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return formatter(maximumFractionDigits).format(value);
}

/**
 * Sanitize a recipe/drink count for the steppers: NaN (e.g. from a
 * cleared number input) becomes 0, fractions are truncated, and the
 * result is clamped into the UI range 0..99.
 */
export function sanitizeCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(99, Math.max(0, Math.trunc(value)));
}
