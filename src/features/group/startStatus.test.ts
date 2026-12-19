import { describe, expect, it } from 'vitest';

import {
  computeStartTiles,
  nextStepSection,
  type StartStatusInputs,
} from './startStatus';

const base: StartStatusInputs = {
  respondents: 0,
  memberCount: 2,
  ownAnswered: 0,
  ownTotal: 13,
  packedBringItems: 0,
  activeBringItems: 0,
  ownDietAnswered: false,
  warningCount: 3,
  tage: 7,
  personen: 4,
  shoppingOpen: 0,
  shoppingTotal: 0,
  handoverMarked: 0,
  handoverTotal: 10,
  bookingCount: 0,
  openTransfers: 0,
  recipesSelected: 0,
};

describe('start status chain', () => {
  it('starts at Abstimmung and advances through the chain', () => {
    expect(nextStepSection(computeStartTiles(base))).toBe('umfrage');

    const afterSurvey = { ...base, ownAnswered: 13, respondents: 1 };
    expect(nextStepSection(computeStartTiles(afterSurvey))).toBe('auswahl');

    const afterPlanning = { ...afterSurvey, warningCount: 0 };
    expect(nextStepSection(computeStartTiles(afterPlanning))).toBe('einkaufsliste');

    const afterList = { ...afterPlanning, shoppingTotal: 5, shoppingOpen: 0 };
    expect(nextStepSection(computeStartTiles(afterList))).toBe('uebergabe');

    const afterHandover = { ...afterList, handoverMarked: 2 };
    expect(nextStepSection(computeStartTiles(afterHandover))).toBe('kasse');

    const afterKasse = { ...afterHandover, bookingCount: 3, openTransfers: 0 };
    expect(nextStepSection(computeStartTiles(afterKasse))).toBeNull();
  });

  it('keeps Abstimmung open while Mitbringen entries are uncovered', () => {
    const tiles = computeStartTiles({
      ...base,
      ownAnswered: 13,
      packedBringItems: 3,
      activeBringItems: 5,
    });
    expect(tiles[0].done).toBe(false);
    expect(tiles[0].status).toContain('3/5 eingepackt');
    expect(nextStepSection(tiles)).toBe('umfrage');
  });

  it('shows the exact survey overview line and counts only eligible persons', () => {
    const tiles = computeStartTiles({
      ...base,
      respondents: 2,
      memberCount: 3,
      packedBringItems: 7,
      activeBringItems: 8,
      ownDietAnswered: true,
    });
    expect(tiles[0]).toMatchObject({
      label: 'Abstimmung',
      status: '7/8 eingepackt · 2/3 Antworten · Ernährung ✓',
      done: false,
    });
  });

  it('does not treat vacuous states as done', () => {
    // No trip params yet: planning stays open despite 0 warnings.
    const noParams = computeStartTiles({ ...base, tage: 0, warningCount: 0 });
    expect(noParams[1].status).toBe('⚠️ Reisezeitraum fehlt');
    // Empty shopping list and empty cash book are not "done".
    expect(noParams[2].status).toBe('Noch nichts geplant');
    expect(noParams[4].status).toBe('Noch keine Buchungen');
  });

  it('shows the handover count without a warning marker when nothing is marked yet', () => {
    const tiles = computeStartTiles(base);
    expect(tiles[3]).toMatchObject({
      label: 'Übergabe',
      status: '0 von 10 Posten vorgemerkt',
      done: false,
    });
    expect(computeStartTiles({ ...base, handoverMarked: 2 })[3].status).toBe(
      '✓ 2 von 10 Posten vorgemerkt',
    );
  });

  it('keeps Rezepte and Einstellungen out of the chain', () => {
    const tiles = computeStartTiles({ ...base, recipesSelected: 4 });
    expect(tiles[5]).toMatchObject({ label: 'Rezepte', status: '4 ausgewählt', chain: false });
    expect(tiles[6]).toMatchObject({ label: 'Einstellungen', chain: false });
  });
});
