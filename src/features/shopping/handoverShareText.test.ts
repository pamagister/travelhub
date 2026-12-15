/**
 * Handover share-text builder tests (Phase 1, P1-W05).
 */

import { describe, expect, it } from 'vitest';

import {
  buildHandoverShareText,
  handoverShareLine,
  type HandoverShareRow,
} from './handoverShareText';

const row = (partial: Partial<HandoverShareRow>): HandoverShareRow => ({
  name: 'X',
  category: 'Sonstiges',
  quantity: 0,
  unit: 'g',
  ...partial,
});

describe('handoverShareLine', () => {
  it('renders pack multiples as pack counts', () => {
    expect(
      handoverShareLine(row({ name: 'Stilles Wasser', quantity: 4500, unit: 'ml', packSize: 1500 })),
    ).toBe('- Stilles Wasser: 3 × 1.500 ml');
  });

  it('renders exact amounts for non-pack quantities', () => {
    expect(
      handoverShareLine(row({ name: 'Pasta', quantity: 320, unit: 'g', packSize: 500 })),
    ).toBe('- Pasta: 320 g');
  });

  it('renders one full pack as 1 × pack size', () => {
    expect(
      handoverShareLine(row({ name: 'Pasta', quantity: 500, unit: 'g', packSize: 500 })),
    ).toBe('- Pasta: 1 × 500 g');
  });

  it('renders rows without pack size as plain amounts', () => {
    expect(
      handoverShareLine(row({ name: 'Kaffee', quantity: 250, unit: 'g' })),
    ).toBe('- Kaffee: 250 g');
  });
});

describe('buildHandoverShareText', () => {
  it('returns null when every quantity is 0', () => {
    expect(
      buildHandoverShareText('Gruppe', [row({ quantity: 0 }), row({ quantity: 0 })]),
    ).toBeNull();
  });

  it('groups non-zero rows by category under a group header', () => {
    const text = buildHandoverShareText('  Seeigel  ', [
      row({ name: 'Stilles Wasser', category: 'Getränke', quantity: 1500, unit: 'ml', packSize: 1500 }),
      row({ name: 'Pasta', category: 'Grundnahrungsmittel', quantity: 320, unit: 'g' }),
      row({ name: 'Papier', category: 'Sonstiges', quantity: 0, unit: 'Rollen' }),
    ]);
    expect(text).toBe(
      ['Übergabe Seeigel', 'Getränke\n- Stilles Wasser: 1 × 1.500 ml', 'Grundnahrungsmittel\n- Pasta: 320 g'].join('\n\n'),
    );
  });

  it('uses a bare header when the group name is blank', () => {
    const text = buildHandoverShareText('   ', [
      row({ name: 'Papier', category: 'Sonstiges', quantity: 2, unit: 'Rollen' }),
    ]);
    expect(text).toBe('Übergabe\n\nSonstiges\n- Papier: 2 Rollen');
  });
});
