/**
 * Pure status derivation for the group start page: one tile per
 * section with a single small status line, plus the workflow chain
 * (Abstimmung → Menüplanung → Einkaufsliste → Übergabe →
 * Gruppenkasse) whose first incomplete step is "next". Rezepte and
 * Einstellungen are informational only (never a step, never done).
 *
 * "Next" is personal where an action is personal: the Abstimmung
 * step stays open while the current member's own answers are
 * incomplete or Mitbringen entries are still uncovered (claimable
 * by anyone). All other steps are group-wide derived states.
 */

import { surveyOverviewStatus } from '../survey/overviewStatus';

export interface StartStatusInputs {
  /** Members with at least one survey answer. */
  respondents: number;
  memberCount: number;
  /** Own Ernährung+Getränke answers (diet counts 1). */
  ownAnswered: number;
  ownTotal: number;
  /** Active Mitbringen entries that are fully covered. */
  packedBringItems: number;
  /** All active Mitbringen entries. */
  activeBringItems: number;
  /** Own Ernährung answered (anything other than `undefined`). */
  ownDietAnswered: boolean;
  /** Plausibility warning count from the planning calculation. */
  warningCount: number;
  tage: number;
  personen: number;
  /** Visible shopping lines (generated + manual) not yet checked off. */
  shoppingOpen: number;
  shoppingTotal: number;
  /** Handover rows with quantity > 0. */
  handoverMarked: number;
  handoverTotal: number;
  bookingCount: number;
  /** Open simplified transfers needed to settle all balances. */
  openTransfers: number;
  /** Distinct selected recipes/drinks. */
  recipesSelected: number;
}

export interface StartTile {
  /** Group section id the tile links to. */
  section: string;
  label: string;
  status: string;
  /** Only meaningful for chain steps. */
  done: boolean;
  chain: boolean;
}

export function computeStartTiles(input: StartStatusInputs): StartTile[] {
  const bringOpenItems = Math.max(
    0,
    input.activeBringItems - input.packedBringItems,
  );
  const abstimmungStatus = surveyOverviewStatus({
    packedBringItems: input.packedBringItems,
    activeBringItems: input.activeBringItems,
    respondentCount: input.respondents,
    eligibleCount: input.memberCount,
    dietAnswered: input.ownDietAnswered,
  });
  const abstimmungDone =
    input.ownTotal > 0 &&
    input.ownAnswered >= input.ownTotal &&
    bringOpenItems === 0;

  const planungDone =
    input.warningCount === 0 && input.tage > 0 && input.personen > 0;
  const planungStatus =
    input.tage <= 0 || input.personen <= 0
      ? '⚠️ Reisezeitraum fehlt'
      : planungDone
        ? '✓ Plausibel'
        : `⚠️ ${input.warningCount} Hinweise offen`;

  const listeDone = input.shoppingTotal > 0 && input.shoppingOpen === 0;
  const listeDoneCount = Math.max(0, input.shoppingTotal - input.shoppingOpen);
  const listeStatus =
    input.shoppingTotal === 0
      ? 'Noch nichts geplant'
      : listeDone
        ? '✓ Alles abgehakt'
        : `${listeDoneCount}/${input.shoppingTotal} erledigt`;

  const uebergabeDone = input.handoverMarked > 0;
  const uebergabeStatus = `${uebergabeDone ? '✓ ' : ''}${
    input.handoverMarked
  } von ${input.handoverTotal} Posten vorgemerkt`;

  const kasseDone = input.bookingCount > 0 && input.openTransfers === 0;
  const kasseStatus =
    input.bookingCount === 0
      ? 'Noch keine Buchungen'
      : kasseDone
        ? '✓ Ausgeglichen'
        : `${input.openTransfers} Überweisungen offen`;

  return [
    {
      section: 'umfrage',
      label: 'Abstimmung',
      status: abstimmungDone ? `✓ ${abstimmungStatus}` : abstimmungStatus,
      done: abstimmungDone,
      chain: true,
    },
    {
      section: 'auswahl',
      label: 'Menüplanung',
      status: planungStatus,
      done: planungDone,
      chain: true,
    },
    {
      section: 'einkaufsliste',
      label: 'Einkaufsliste',
      status: listeStatus,
      done: listeDone,
      chain: true,
    },
    {
      section: 'uebergabe',
      label: 'Übergabe',
      status: uebergabeStatus,
      done: uebergabeDone,
      chain: true,
    },
    {
      section: 'kasse',
      label: 'Gruppenkasse',
      status: kasseStatus,
      done: kasseDone,
      chain: true,
    },
    {
      section: 'anleitungen',
      label: 'Rezepte',
      status:
        input.recipesSelected === 0
          ? 'Noch keine Gerichte ausgewählt'
          : `${input.recipesSelected} ausgewählt`,
      done: false,
      chain: false,
    },
    {
      section: 'einstellungen',
      label: 'Einstellungen',
      status: 'Zugang, Mitglieder & Gruppe',
      done: false,
      chain: false,
    },
  ];
}

/** First incomplete chain step, or null when the whole chain is done. */
export function nextStepSection(tiles: readonly StartTile[]): string | null {
  const next = tiles.find((tile) => tile.chain && !tile.done);
  return next?.section ?? null;
}
