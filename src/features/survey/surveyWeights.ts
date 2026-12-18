/**
 * Drink-preference weights for the survey statistics.
 *
 * No selection (missing answer) is the default and contributes 0.
 * `little` (quarter-filled circle) contributes 1, `medium` (half-filled)
 * contributes 2 and `much` (filled) contributes 3. Missing answers are
 * not counted as answered in `computeSurveyStats`.
 */

import type { DrinkPreference } from '../../data/models';

export const DRINK_WEIGHTS: Record<DrinkPreference, number> = {
  little: 1,
  medium: 2,
  much: 3,
};

/** Button/ARIA labels for the three selectable drink amounts. */
export const DRINK_LABELS: Record<DrinkPreference, string> = {
  little: 'Wenig',
  medium: 'Mittel',
  much: 'Viel',
};
