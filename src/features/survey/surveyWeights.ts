/**
 * Drink-preference weights for the survey statistics.
 *
 * `none` is an explicit answer and contributes 0, `medium` (displayed as
 * "Neutral") contributes 1 and `much` contributes 3. Missing answers are
 * not counted at all (see `computeSurveyStats`), so an unanswered beverage
 * neither adds weight nor is treated as "none".
 */

import type { DrinkPreference } from '../../data/models';

export const DRINK_WEIGHTS: Record<DrinkPreference, number> = {
  none: 0,
  medium: 1,
  much: 3,
};

/** Button/ARIA labels; the model value stays `medium` for "Neutral". */
export const DRINK_LABELS: Record<DrinkPreference, string> = {
  none: 'Nichts',
  medium: 'Neutral',
  much: 'Viel',
};