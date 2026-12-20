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
 * cleared number input) becomes 0, fractions are allowed (e.g. 0.5
 * portions) and rounded to two decimals, and the result is clamped
 * into the UI range 0..99. The +/- buttons still step by 1.
 */
export function sanitizeCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value * 100) / 100;
  return Math.min(99, Math.max(0, rounded));
}


/** Round gram quantities for readable recipe ingredient lists. */
export function formatIngredientAmount(amount: number, unit: string): string {
  if (unit.toLowerCase() !== 'g') return formatNumber(amount);
  if (!(amount > 0)) return '0';
  if (amount >= 100) return formatNumber(Math.round(amount / 10) * 10, 0);
  return formatNumber(Math.max(1, Math.round(amount)), 0);
}

/** Split numbered preparation steps into separate list items. */
export function instructionSteps(instructions: string): string[] {
  const matches = [...instructions.matchAll(/(?:^|\s)(\d+)\.\s+/g)];
  if (matches.length === 0) return [instructions.trim()].filter(Boolean);
  return matches.map((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length
      ? (matches[index + 1].index ?? instructions.length)
      : instructions.length;
    return instructions.slice(start, end).trim();
  }).filter(Boolean);
}
