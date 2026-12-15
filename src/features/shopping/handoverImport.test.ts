/**
 * Handover import matching (Phase 1, P1-W04): known ID wins, then
 * exact-after-normalization name match onto the curated catalog
 * (with kg/L conversion), then existing manual items, then a new
 * manual item — nothing is dropped or guessed.
 */

import { describe, expect, it } from 'vitest';

import type { ShoppingItem } from '../../data/catalog';
import type { ManualItem } from '../../data/models';
import {
  convertQuantity,
  matchHandoverEntry,
  normalizeItemName,
  type HandoverEntryLike,
} from './handoverImport';

function shopItem(partial: Partial<ShoppingItem>): ShoppingItem {
  return {
    id: 'x',
    name: 'X',
    category: 'Getränke',
    basis: 'ml',
    packSize: null,
    packLabel: null,
    pricePerPack: null,
    foodId: null,
    beverage: null,
    ...partial,
  };
}

function manual(partial: Partial<ManualItem>): ManualItem {
  return {
    id: 'm1',
    name: 'M',
    amount: 1,
    unit: 'g',
    category: 'Sonstiges',
    createdBy: 'test',
    createdAt: 1,
    ...partial,
  };
}

function entry(partial: Partial<HandoverEntryLike>): HandoverEntryLike {
  return {
    itemId: 'unknown-id',
    kind: 'manual',
    name: 'X',
    category: 'Sonstiges',
    quantity: 1,
    unit: 'g',
    ...partial,
  };
}

const catalogItems = [
  shopItem({ id: 'pasta', name: 'Pasta', basis: 'g' }),
  shopItem({ id: 'wasser', name: 'Stilles Wasser', basis: 'ml' }),
  shopItem({ id: 'eier', name: 'Eier', basis: 'Stück' }),
];

describe('convertQuantity', () => {
  it('passes same units through (case-insensitive, trimmed)', () => {
    expect(convertQuantity(5, 'G', 'g')).toBe(5);
    expect(convertQuantity(5, ' ml ', 'ml')).toBe(5);
  });

  it('converts kg<->g and L<->ml in both directions', () => {
    expect(convertQuantity(0.5, 'kg', 'g')).toBe(500);
    expect(convertQuantity(500, 'g', 'kg')).toBe(0.5);
    expect(convertQuantity(1.5, 'L', 'ml')).toBe(1500);
    expect(convertQuantity(1500, 'ml', 'L')).toBe(1.5);
  });

  it('returns null for incompatible units', () => {
    expect(convertQuantity(2, 'Stück', 'g')).toBeNull();
    expect(convertQuantity(2, 'g', 'Stück')).toBeNull();
    expect(convertQuantity(2, 'kg', 'ml')).toBeNull();
  });
});

describe('normalizeItemName', () => {
  it('trims, lowercases and collapses whitespace (umlauts untouched)', () => {
    expect(normalizeItemName('  Stilles   Wasser ')).toBe('stilles wasser');
    expect(normalizeItemName('MÜSLI')).toBe('müsli');
  });
});

describe('matchHandoverEntry', () => {
  it('matches a known catalog ID as-is, without name matching', () => {
    expect(
      matchHandoverEntry(
        entry({ itemId: 'pasta', kind: 'catalog', name: 'Umbenannt', quantity: 250, unit: 'g' }),
        catalogItems,
        [],
      ),
    ).toEqual({ type: 'catalog', itemId: 'pasta', quantity: 250, matchedByName: false });
  });

  it('matches an unknown ID by normalized catalog name, converting units', () => {
    expect(
      matchHandoverEntry(
        entry({ kind: 'catalog', name: '  pasta ', quantity: 0.5, unit: 'kg' }),
        catalogItems,
        [],
      ),
    ).toEqual({ type: 'catalog', itemId: 'pasta', quantity: 500, matchedByName: true });
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'Stilles   Wasser', quantity: 1.5, unit: 'L' }),
        catalogItems,
        [],
      ),
    ).toEqual({ type: 'catalog', itemId: 'wasser', quantity: 1500, matchedByName: true });
  });

  it('does not name-match when the unit is incompatible', () => {
    const result = matchHandoverEntry(
      entry({ kind: 'catalog', name: 'Pasta', quantity: 2, unit: 'Stück' }),
      catalogItems,
      [],
    );
    expect(result.type).toBe('new-manual');
  });

  it('prefers a catalog name match over an existing manual item (manual kind)', () => {
    const existing = [manual({ id: 'm9', name: 'Pasta', unit: 'g' })];
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'Pasta', quantity: 100, unit: 'g' }),
        catalogItems,
        existing,
      ),
    ).toEqual({ type: 'catalog', itemId: 'pasta', quantity: 100, matchedByName: true });
  });

  it('matches an existing manual item by name, converting compatible units', () => {
    const existing = [manual({ id: 'm9', name: 'Kaffee', unit: 'g' })];
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: ' kaffee ', quantity: 0.25, unit: 'kg' }),
        catalogItems,
        existing,
      ),
    ).toEqual({ type: 'existing-manual', manualId: 'm9', quantity: 250 });
  });

  it('falls through to new-manual when the existing manual unit is incompatible', () => {
    const existing = [manual({ id: 'm9', name: 'Kaffee', unit: 'g' })];
    const result = matchHandoverEntry(
      entry({ kind: 'manual', name: 'Kaffee', quantity: 3, unit: 'Stück' }),
      catalogItems,
      existing,
    );
    expect(result.type).toBe('new-manual');
  });

  it('does not match existing manual items for catalog-kind entries', () => {
    const existing = [manual({ id: 'm9', name: 'Gibts nicht', unit: 'Stück' })];
    const result = matchHandoverEntry(
      entry({ kind: 'catalog', name: 'Gibts nicht', quantity: 1, unit: 'Stück' }),
      catalogItems,
      existing,
    );
    expect(result.type).toBe('new-manual');
  });

  it('never guesses on near-miss names', () => {
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'Pasta Vollkorn', quantity: 100, unit: 'g' }),
        catalogItems,
        [],
      ).type,
    ).toBe('new-manual');
    // Umlaut spelling variants are not folded.
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'Muesli', quantity: 100, unit: 'g' }),
        [shopItem({ id: 'muesli', name: 'Müsli', basis: 'g' })],
        [],
      ).type,
    ).toBe('new-manual');
  });

  it('duplicate normalized names: first catalog / first manual item wins', () => {
    const dupCatalog = [
      shopItem({ id: 'a', name: 'Pasta', basis: 'g' }),
      shopItem({ id: 'b', name: 'pasta', basis: 'g' }),
    ];
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'PASTA', quantity: 10, unit: 'g' }),
        dupCatalog,
        [],
      ),
    ).toMatchObject({ itemId: 'a' });
    const dupManual = [
      manual({ id: 'first', name: 'Kaffee', unit: 'g' }),
      manual({ id: 'second', name: 'kaffee', unit: 'g' }),
    ];
    expect(
      matchHandoverEntry(
        entry({ kind: 'manual', name: 'Kaffee', quantity: 10, unit: 'g' }),
        [],
        dupManual,
      ),
    ).toMatchObject({ manualId: 'first' });
  });

  it('returns the entry unchanged as new-manual when nothing matches', () => {
    const e = entry({ kind: 'catalog', name: 'Gibts nicht', quantity: 1, unit: 'Stück' });
    expect(matchHandoverEntry(e, catalogItems, [])).toEqual({
      type: 'new-manual',
      entry: e,
    });
  });
});
