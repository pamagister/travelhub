/**
 * Pure share-text builder tests (P5-W04): exact German line formats,
 * only-to-buy filtering (completed, zero, fully vorcrew-covered),
 * grouping/header, and the manual shopping-state key scheme.
 */

import { describe, expect, it } from 'vitest';

import { calculateTrip } from '../../calc/calculate';
import type { ShoppingLine } from '../../calc/types';
import { CatalogRepository } from '../../data/catalog';
import type { ManualItem } from '../../data/models';
import {
  buildShareText,
  generatedShareLine,
  manualShareLine,
  type ShareGroup,
} from './shareText';
import { manualShoppingStateKey } from './shoppingKeys';

function line(partial: Partial<ShoppingLine>): ShoppingLine {
  return {
    itemId: 'item-1',
    name: 'Bergkäse',
    category: 'Molkereiprodukte',
    basis: 'g',
    totalBasis: 400,
    displayAmount: 400,
    displayUnit: 'g',
    packs: 2,
    packSize: 200,
    packLabel: 'Pack 200g',
    pricePerPack: 2,
    linePrice: 4,
    kjPerBasis: 1000,
    lineKj: 4000,
    lineKjExDrinks: 4000,
    weightKg: 0.4,
    vorcrewQty: 0,
    sources: [],
    quantityUnknown: false,
    ...partial,
  };
}

function manual(partial: Partial<ManualItem>): ManualItem {
  return {
    id: 'm-1',
    name: 'Oliven',
    amount: 2,
    unit: 'Stück',
    category: 'Molkereiprodukte',
    createdBy: 'member-1',
    createdAt: 1,
    ...partial,
  };
}

function groupsFromLines(lines: readonly ShoppingLine[]): ShareGroup[] {
  const byCategory = new Map<string, ShoppingLine[]>();
  for (const line of lines) {
    const group = byCategory.get(line.category) ?? [];
    group.push(line);
    byCategory.set(line.category, group);
  }
  return [...byCategory].map(([category, generated]) => ({
    category,
    generated,
    manual: [],
  }));
}

describe('generatedShareLine / manualShareLine', () => {
  it('formats packed, loose and manual lines without prices or kJ', () => {
    expect(generatedShareLine(line({}))).toBe('- Bergkäse: 2× Pack 200g (400 g)');
    expect(
      generatedShareLine(
        line({
          itemId: 'milch',
          name: 'Frische Milch',
          basis: 'ml',
          totalBasis: 1000,
          displayAmount: 1,
          displayUnit: 'L',
          packs: null,
          packSize: null,
          packLabel: null,
        }),
      ),
    ).toBe('- Frische Milch: 1 L');
    expect(manualShareLine(manual({}))).toBe('- Oliven: 2 Stück');
  });

  it('subtracts Vorcrew from packed and loose share amounts', () => {
    expect(
      generatedShareLine(
        line({
          itemId: 'kaese',
          totalBasis: 400,
          vorcrewQty: 201,
          displayAmount: 400,
          displayUnit: 'g',
          packs: 1,
          packSize: 200,
          packLabel: 'Pack 200g',
        }),
      ),
    ).toBe('- Bergkäse: 1× Pack 200g (199 g)');

    expect(
      generatedShareLine(
        line({
          itemId: 'milk',
          name: 'Frische Milch',
          basis: 'ml',
          totalBasis: 1500,
          vorcrewQty: 500,
          displayAmount: 1500,
          displayUnit: 'ml',
          packs: null,
          packSize: null,
          packLabel: null,
        }),
      ),
    ).toBe('- Frische Milch: 1 L');
  });

  it('formats unknown-quantity-only lines without an amount', () => {
    expect(
      generatedShareLine(
        line({
          itemId: 'salz',
          name: 'Salz',
          totalBasis: 0,
          displayAmount: 0,
          packs: 1,
          packSize: 500,
          packLabel: 'Pack 500g',
          quantityUnknown: true,
        }),
      ),
    ).toBe('- Salz: 1× Pack 500g');
    expect(
      generatedShareLine(
        line({
          itemId: 'salz',
          name: 'Salz',
          totalBasis: 0,
          displayAmount: 0,
          packs: null,
          packSize: null,
          packLabel: null,
          quantityUnknown: true,
        }),
      ),
    ).toBe('- Salz');

    // Unknown-only lines are to-buy lines and appear in the share text.
    const text = buildShareText(
      'Gruppe',
      [
        {
          category: 'Öl und Saucen',
          generated: [
            line({
              itemId: 'salz',
              name: 'Salz',
              totalBasis: 0,
              displayAmount: 0,
              packs: 1,
              packSize: 500,
              packLabel: 'Pack 500g',
              quantityUnknown: true,
            }),
          ],
          manual: [],
        },
      ],
      () => false,
    );
    expect(text).toContain('- Salz: 1× Pack 500g');
    expect(text).not.toContain('0 g');
  });
});

it('includes the ingredient name for packed items in a real seed list', () => {
  const catalog = CatalogRepository.loadBundled();
  const result = calculateTrip(
    {
      personen: 2,
      tage: 1,
      antialkoholiker: 0,
      breakfast: {},
      snacks: { snack4: 1 },
      dinners: {},
      drinkRounds: {},
      beverages: {},
      nonFood: {},
    },
    {
      foods: catalog.foods,
      recipes: catalog.recipes,
      shopping: catalog.shoppingItems,
    },
  );

  const text = buildShareText(
    'Kykladen',
    groupsFromLines(result.lines),
    () => false,
  );

  expect(text).toContain('- Baguette: 1× Pack 200g (150 g)');
});

describe('buildShareText', () => {
  it('groups only-to-buy lines under a group-name header', () => {
    const text = buildShareText(
      'Ostsee-Törn',
      [
        {
          category: 'Molkereiprodukte',
          generated: [
            line({}),
            line({ itemId: 'done', name: 'Fertig', packLabel: 'Pack 100g' }),
            // Fully covered by Vorcrew: 0 packs, nothing to buy.
            line({ itemId: 'vorcrew', name: 'Gedeckt', packs: 0 }),
          ],
          manual: [manual({}), manual({ id: 'm-2', name: 'Nullmenge', amount: 0 })],
        },
        {
          category: 'Getränke',
          generated: [
            line({
              itemId: 'wasser',
              name: 'Wasser',
              category: 'Getränke',
              totalBasis: 94800,
              packs: 64,
              packLabel: 'Flasche 1500ml',
              displayAmount: 94.8,
              displayUnit: 'L',
              basis: 'ml',
            }),
          ],
          manual: [],
        },
      ],
      (key) => key === 'done',
    );

    expect(text).toBe(
      [
        'Einkaufsliste Ostsee-Törn',
        '',
        'Ansicht: Nur offene Einträge',
        '',
        'Molkereiprodukte',
        '- Bergkäse: 2× Pack 200g (400 g)',
        '- Oliven: 2 Stück',
        '',
        'Getränke',
        '- Wasser: 64× Flasche 1500ml (94,8 L)',
      ].join('\n'),
    );
    expect(text).not.toContain('€');
    expect(text).not.toContain('kJ');
  });

  it('includes completed lines only in the completed or all filter', () => {
    const groups = [
      {
        category: 'Getränke',
        generated: [line({ itemId: 'done' }), line({ itemId: 'open' })],
        manual: [],
      },
    ];
    const isCompleted = (key: string) => key === 'done';
    const doneText = buildShareText(
      'Gruppe',
      groups,
      isCompleted,
      undefined,
      'erledigt',
    );
    const allText = buildShareText(
      'Gruppe',
      groups,
      isCompleted,
      undefined,
      'alle',
    );

    expect(doneText).toContain('Ansicht: Nur erledigte Einträge');
    expect(doneText).toContain('- Bergkäse: 2× Pack 200g (400 g)');
    expect(doneText).not.toContain('open');
    expect(allText).toContain('Ansicht: Alle Einträge');
    expect(allText?.match(/- Bergkäse: 2× Pack 200g \(400 g\)/g)).toHaveLength(2);
  });

  it('returns null when nothing is left to buy', () => {
    expect(
      buildShareText(
        'Gruppe',
        [{ category: 'Molkereiprodukte', generated: [line({})], manual: [] }],
        () => true,
      ),
    ).toBeNull();
    expect(buildShareText('', [], () => false)).toBeNull();
  });
});

describe('manualShoppingStateKey', () => {
  it('prefixes manual ids so they cannot collide with catalog ids', () => {
    expect(manualShoppingStateKey('abc-123')).toBe('manual-abc-123');
    expect(manualShoppingStateKey('manual-abc')).toBe('manual-abc');
    // Single RTDB-path-safe segment.
    expect(manualShoppingStateKey('abc-123')).not.toMatch(/[/.$#[\]]/);
  });
});
