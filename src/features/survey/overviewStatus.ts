/**
 * The single status line shared by the survey "Übersicht" card and the
 * start-page Abstimmung tile, so both always render the exact same text
 * (packed Mitbringen items / answers / own Ernährung state).
 */

export interface SurveyOverviewStatusInput {
  /** Active Mitbringen entries that are fully assigned. */
  packedBringItems: number;
  /** All active Mitbringen entries. */
  activeBringItems: number;
  /** Members with at least one valid survey answer. */
  respondentCount: number;
  /** Members who count as persons (excludes unclaimed guest aliases). */
  eligibleCount: number;
  /** Own Ernährung answered (anything other than `undefined`). */
  dietAnswered: boolean;
}

export function surveyOverviewStatus({
  packedBringItems,
  activeBringItems,
  respondentCount,
  eligibleCount,
  dietAnswered,
}: SurveyOverviewStatusInput): string {
  return `${packedBringItems}/${activeBringItems} eingepackt · ${respondentCount}/${eligibleCount} Antworten · Ernährung ${dietAnswered ? '✓' : 'offen'}`;
}