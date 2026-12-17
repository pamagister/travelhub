/**
 * Handover screen tests (Phase 1) with fake repositories in the
 * existing style — no network, no live DB.
 *
 * Pins the persistence contract: every handover quantity edit goes
 * through `shoppingOverrides.setVorcrewQty` (catalog and manual
 * rows), the trash bulk-clears quantities, the copy text contains
 * only non-zero rows, and the additive import sums onto current
 * stock.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ShoppingItem } from '../../data/catalog';
import type {
  ManualItem,
  ShoppingOverrides,
} from '../../data/models';
import type {
  ManualItemsRepository,
  ShoppingOverridesRepository,
} from '../../data/repositories';
import HandoverScreen, { type Props } from './HandoverScreen';
import { manualShoppingStateKey } from './shoppingKeys';

vi.setConfig({ testTimeout: 30000 });

interface FakeOverridesRepo extends ShoppingOverridesRepository {
  setVorcrewQty: (itemKey: string, qty: number) => Promise<void>;
  setExcluded: (itemKey: string, excluded: boolean) => Promise<void>;
  clearAllVorcrewQuantities?: () => Promise<void>;
}

function fakeOverridesRepository(initial: ShoppingOverrides = {}) {
  let overrides: ShoppingOverrides = { ...initial };
  const subscribers = new Set<(value: ShoppingOverrides) => void>();
  const repo: FakeOverridesRepo = {
    groupId: 'g-test',
    subscribeShoppingOverrides(callback) {
      subscribers.add(callback);
      callback(overrides);
      return () => subscribers.delete(callback);
    },
    async setVorcrewQty(itemKey, vorcrewQty) {
      overrides = {
        ...overrides,
        [itemKey]: { ...overrides[itemKey], vorcrewQty },
      };
      for (const callback of subscribers) callback(overrides);
    },
    async setExcluded(itemKey, excluded) {
      overrides = {
        ...overrides,
        [itemKey]: { ...overrides[itemKey], excluded },
      };
      for (const callback of subscribers) callback(overrides);
    },
    async setOverride(itemKey, patch) {
      overrides = {
        ...overrides,
        [itemKey]: { ...overrides[itemKey], ...patch },
      };
      for (const callback of subscribers) callback(overrides);
    },
  };
  return { repo, getOverrides: () => overrides };
}

function fakeManualItemsRepository(initial: Record<string, ManualItem> = {}) {
  let items = { ...initial };
  const subscribers = new Set<(value: Record<string, ManualItem>) => void>();
  const repo: ManualItemsRepository = {
    groupId: 'g-test',
    subscribeManualItems(callback) {
      subscribers.add(callback);
      callback(items);
      return () => subscribers.delete(callback);
    },
    async upsertManualItem(item) {
      items = { ...items, [item.id]: item };
      for (const callback of subscribers) callback(items);
    },
    async deleteManualItem(itemId) {
      const next = { ...items };
      delete next[itemId];
      items = next;
      for (const callback of subscribers) callback(items);
    },
  };
  return { repo, getItems: () => items };
}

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

const catalog: Props['catalog'] = {
  foods: [],
  recipes: [],
  shoppingItems: [
    shopItem({ id: 'stilles-wasser', name: 'Stilles Wasser', basis: 'ml', packSize: 1500, packLabel: 'Flasche 1500ml' }),
    shopItem({ id: 'pasta', name: 'Pasta', category: 'Grundnahrungsmittel', basis: 'g', packSize: 500, packLabel: 'Pack 500g' }),
  ],
};

const manualItem: ManualItem = {
  id: 'abc',
  name: 'Kaffee',
  amount: 200,
  unit: 'g',
  category: 'Sonstiges',
  createdBy: 'tester',
  createdAt: 1,
};

function renderScreen(overridesProps: Partial<Props> = {}) {
  const overrides = fakeOverridesRepository({
    'stilles-wasser': { vorcrewQty: 1500 },
  });
  const manual = fakeManualItemsRepository({ [manualItem.id]: manualItem });
  const onWriteError = vi.fn();
  const props: Props = {
    repositories: {
      shoppingOverrides: overrides.repo,
      manualItems: manual.repo,
    },
    catalog,
    groupName: 'Testgruppe',
    ...overridesProps,
    onWriteError,
  };
  const view = render(<HandoverScreen {...props} />);
  return { view, overrides, manual, onWriteError };
}

afterEach(cleanup);

describe('HandoverScreen category layout', () => {
  it('renders alphabetically sorted categories in separate panels', () => {
    renderScreen();
    const headings = screen.getAllByRole('heading', {
      name: /Getränke|Grundnahrungsmittel|Sonstiges/,
    });
    expect(headings.map((heading) => heading.textContent?.trim())).toEqual([
      '🥤 Getränke',
      '🌾 Grundnahrungsmittel',
      '🧺 Sonstiges',
    ]);
    const drinksPanel = headings[0].closest('section.panel');
    const foodPanel = headings[1].closest('section.panel');
    expect(drinksPanel).not.toBeNull();
    expect(foodPanel).not.toBeNull();
    expect(drinksPanel).not.toBe(foodPanel);
  });
});

describe('HandoverScreen persistence', () => {
  it('shows subscribed stock quantities for catalog and manual rows', () => {
    renderScreen();
    const waterInput = screen.getByLabelText('Stilles Wasser, übriger Bestand in ml');
    expect(waterInput).toHaveValue('1500');
    const manualInput = screen.getByLabelText('Kaffee, übriger Bestand in g');
    expect(manualInput).toHaveValue('0');
  });

  it('writes catalog quantity changes through setVorcrewQty immediately', async () => {
    const { overrides } = renderScreen();
    const input = screen.getByLabelText('Stilles Wasser, übriger Bestand in ml');
    fireEvent.change(input, { target: { value: '3000' } });
    await waitFor(() =>
      expect(overrides.getOverrides()['stilles-wasser']?.vorcrewQty).toBe(3000),
    );
  });

  it('writes manual-item quantity changes under the manual- override key', async () => {
    const { overrides } = renderScreen();
    const input = screen.getByLabelText('Kaffee, übriger Bestand in g');
    fireEvent.change(input, { target: { value: '250' } });
    await waitFor(() =>
      expect(overrides.getOverrides()['manual-abc']?.vorcrewQty).toBe(250),
    );
  });

  it('accepts German decimal input in the quantity field', async () => {
    const { overrides } = renderScreen();
    const input = screen.getByLabelText('Kaffee, übriger Bestand in g');
    fireEvent.change(input, { target: { value: '1,5' } });
    await waitFor(() =>
      expect(overrides.getOverrides()['manual-abc']?.vorcrewQty).toBe(1.5),
    );
  });

  it('disables the trash button while every quantity is 0', () => {
    renderScreen({
      repositories: {
        shoppingOverrides: fakeOverridesRepository().repo,
        manualItems: fakeManualItemsRepository().repo,
      },
    });
    expect(screen.getByRole('button', { name: 'Gesamten Bestand auf 0 setzen' })).toBeDisabled();
  });

  it('bulk-clears all quantities after confirmation and keeps excluded flags', async () => {
    const seededOverrides = fakeOverridesRepository({
      'stilles-wasser': { vorcrewQty: 1500, excluded: true },
      'manual-abc': { vorcrewQty: 250 },
    });
    renderScreen({
      repositories: {
        shoppingOverrides: seededOverrides.repo,
        manualItems: fakeManualItemsRepository({ [manualItem.id]: manualItem }).repo,
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gesamten Bestand auf 0 setzen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, alles auf 0 setzen' }));
    await waitFor(() => {
      const current = seededOverrides.getOverrides();
      expect(current['stilles-wasser']?.vorcrewQty ?? 0).toBe(0);
      expect(current['manual-abc']?.vorcrewQty ?? 0).toBe(0);
      expect(current['stilles-wasser']?.excluded).toBe(true);
    });
    expect(
      screen.getByText('Gesamter Bestand auf 0 gesetzt.', { exact: false }),
    ).toBeTruthy();
  });

  it('does not clear anything when the confirmation is cancelled', () => {
    const { overrides } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Gesamten Bestand auf 0 setzen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(overrides.getOverrides()['stilles-wasser']?.vorcrewQty).toBe(1500);
  });
});

describe('HandoverScreen steppers (Phase 2)', () => {
  it('steps Stilles Wasser by its 1500 ml pack and hides the unit-only hint', async () => {
    const { overrides } = renderScreen();
    // Seeded at one pack (1500 ml): readable hint, raw input untouched.
    expect(screen.getByText('(= 1,5 L)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stilles Wasser erhöhen' }));
    await waitFor(() =>
      expect(overrides.getOverrides()['stilles-wasser']?.vorcrewQty).toBe(3000),
    );
  });

  it('steps Pasta by its 500 g pack and disables verringern at 0', async () => {
    const { overrides } = renderScreen();
    expect(screen.getByRole('button', { name: 'Pasta verringern' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Pasta erhöhen' }));
    await waitFor(() =>
      expect(overrides.getOverrides()['pasta']?.vorcrewQty).toBe(500),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pasta verringern' }));
    await waitFor(() =>
      expect(overrides.getOverrides()['pasta']?.vorcrewQty).toBe(0),
    );
  });

  it('stores an exact typed amount (320) instead of snapping to packs', async () => {
    const { overrides } = renderScreen();
    const input = screen.getByLabelText('Pasta, übriger Bestand in g');
    fireEvent.change(input, { target: { value: '320' } });
    await waitFor(() =>
      expect(overrides.getOverrides()['pasta']?.vorcrewQty).toBe(320),
    );
  });

  it('steps loose manual items (Kaffee, g, no packSize) by the 100 fallback', async () => {
    const { overrides } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Kaffee erhöhen' }));
    await waitFor(() =>
      expect(overrides.getOverrides()['manual-abc']?.vorcrewQty).toBe(100),
    );
  });

  it('steps count units (Stück, no packSize) by 1', async () => {
    const { overrides } = renderScreen({
      catalog: {
        foods: [],
        recipes: [],
        shoppingItems: [
          ...catalog.shoppingItems,
          shopItem({ id: 'eier', name: 'Eier', category: 'Sonstiges', basis: 'Stück' }),
        ],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Eier erhöhen' }));
    await waitFor(() =>
      expect(overrides.getOverrides()['eier']?.vorcrewQty).toBe(1),
    );
  });
});

describe('HandoverScreen copy', () => {
  it('copies a human-readable text with only non-zero rows', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText },
    });
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Liste kopieren' }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const text = writeText.mock.calls[0]?.[0] as string;
    expect(text).toContain('Übergabe Testgruppe');
    expect(text).toContain('Stilles Wasser: 1 × 1.500 ml');
    expect(text).not.toContain('Kaffee');
    expect(text).not.toContain('Pasta');
  });
});

describe('HandoverScreen import (additive)', () => {
  it('adds imported quantities onto the current stock and creates manual items', async () => {
    const { overrides, manual } = renderScreen();
    const file = new File(
      [
        JSON.stringify({
          format: 'travelhub-handover',
          version: 1,
          createdAt: '2026-12-15T00:00:00.000Z',
          sourceGroup: 'Andere Gruppe',
          items: [
            { itemId: 'stilles-wasser', kind: 'catalog', name: 'Stilles Wasser', category: 'Getränke', quantity: 1500, unit: 'ml' },
            { itemId: 'pasta', kind: 'catalog', name: 'Pasta', category: 'Grundnahrungsmittel', quantity: 500, unit: 'g' },
            { itemId: 'old-id', kind: 'manual', name: 'Tee', category: 'Sonstiges', quantity: 100, unit: 'g' },
          ],
        }),
      ],
      'uebergabe.json',
      { type: 'application/json' },
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, { target: { files: [file] } });
    await waitFor(() => {
      expect(overrides.getOverrides()['stilles-wasser']?.vorcrewQty).toBe(3000);
      expect(overrides.getOverrides()['pasta']?.vorcrewQty).toBe(500);
    });
    const created = Object.values(manual.getItems()).find((item) => item.name === 'Tee');
    expect(created?.createdBy).toBe('handover-import');
    expect(created?.amount).toBe(100);
    // Imported stock lands on the new item's override (handover row
    // shows it; the shopping list deducts it from the amount).
    expect(created).toBeDefined();
    expect(
      overrides.getOverrides()[manualShoppingStateKey(created!.id)]?.vorcrewQty,
    ).toBe(100);
  });

  it('creates a manual item for unknown catalog IDs instead of rejecting the file', async () => {
    const { overrides, manual } = renderScreen();
    const file = new File(
      [
        JSON.stringify({
          format: 'travelhub-handover',
          version: 1,
          createdAt: '2026-12-15T00:00:00.000Z',
          items: [
            { itemId: 'gibts-nicht', kind: 'catalog', name: 'Gibts nicht', category: 'Sonstiges', quantity: 1, unit: 'Stück' },
          ],
        }),
      ],
      'uebergabe.json',
      { type: 'application/json' },
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [file] } });
    await waitFor(() => {
      const created = Object.values(manual.getItems()).find(
        (item) => item.name === 'Gibts nicht',
      );
      expect(created).toBeDefined();
      expect(
        overrides.getOverrides()[manualShoppingStateKey(created!.id)]
          ?.vorcrewQty,
      ).toBe(1);
    });
    expect(screen.queryByText(/gehören nicht zum aktuellen Katalog/)).toBeNull();
  });

  it('matches manual entries onto catalog items by name with unit conversion', async () => {
    const { overrides, manual } = renderScreen();
    const file = new File(
      [
        JSON.stringify({
          format: 'travelhub-handover',
          version: 1,
          createdAt: '2026-12-15T00:00:00.000Z',
          items: [
            { itemId: 'egal', kind: 'manual', name: 'Stilles Wasser', category: 'Getränke', quantity: 1.5, unit: 'L' },
          ],
        }),
      ],
      'uebergabe.json',
      { type: 'application/json' },
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [file] } });
    await waitFor(() =>
      expect(overrides.getOverrides()['stilles-wasser']?.vorcrewQty).toBe(3000),
    );
    expect(Object.values(manual.getItems())).toHaveLength(1);
  });

  it('matches unknown catalog IDs by name onto the curated catalog', async () => {
    const { overrides } = renderScreen();
    const file = new File(
      [
        JSON.stringify({
          format: 'travelhub-handover',
          version: 1,
          createdAt: '2026-12-15T00:00:00.000Z',
          items: [
            { itemId: 'pasta-alt', kind: 'catalog', name: 'Pasta', category: 'Grundnahrungsmittel', quantity: 320, unit: 'g' },
          ],
        }),
      ],
      'uebergabe.json',
      { type: 'application/json' },
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [file] } });
    await waitFor(() =>
      expect(overrides.getOverrides()['pasta']?.vorcrewQty).toBe(320),
    );
  });

  it('adds onto existing manual items with the same name instead of duplicating', async () => {
    const { overrides, manual } = renderScreen();
    const file = new File(
      [
        JSON.stringify({
          format: 'travelhub-handover',
          version: 1,
          createdAt: '2026-12-15T00:00:00.000Z',
          items: [
            { itemId: 'egal', kind: 'manual', name: 'Kaffee', category: 'Sonstiges', quantity: 100, unit: 'g' },
          ],
        }),
      ],
      'uebergabe.json',
      { type: 'application/json' },
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, { target: { files: [file] } });
    await waitFor(() =>
      expect(overrides.getOverrides()['manual-abc']?.vorcrewQty).toBe(100),
    );
    expect(Object.values(manual.getItems())).toHaveLength(1);
  });
});
