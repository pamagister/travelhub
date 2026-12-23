/**
 * Shopping screen tests (Phase 5, P5-W01–P5-W05) with fake
 * repositories in the existing style — no network, no live DB.
 *
 * The interaction tests use a small synthetic catalog (Bergkäse
 * 2× Pack 200g, loose milk, price-less Salami) so checkoff,
 * overrides, manual CRUD, sharing and stats can be pinned exactly.
 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Food, ShoppingItem } from '../../data/catalog';
import {
  EMPTY_SELECTIONS,
  type ManualItem,
  type ManualItemInput,
  type PlanSelections,
  type ShoppingOverrides,
  type ShoppingState,
  type ShoppingStateEntry,
  type TripParams,
} from '../../data/models';
import ShoppingScreen, {
  shoppingTitleSummary,
  type ShoppingScreenProps,
} from './ShoppingScreen';
import { manualShoppingStateKey } from './shoppingKeys';

vi.setConfig({ testTimeout: 30000 });

const PARAMS: TripParams = { personen: 2, tage: 2, antialkoholiker: 0 };

function food(partial: Partial<Food>): Food {
  return {
    id: 'food-x',
    name: 'X',
    basis: 'g',
    gramsPerBasis: 1,
    kcalPer100: 0,
    fatPer100: 0,
    carbsPer100: 0,
    proteinPer100: 0,
    fibrePer100: 0,
    ...partial,
  };
}

function shopItem(partial: Partial<ShoppingItem>): ShoppingItem {
  return {
    id: 'x',
    name: 'X',
    category: 'Sonstiges',
    basis: 'g',
    packSize: null,
    packLabel: null,
    pricePerPack: null,
    foodId: null,
    beverage: null,
    ...partial,
  };
}

/** Synthetic catalog: Käse 400 g (2×200 g), Milch 1000 ml loose, Salami 100 g without price. */
const syntheticCatalog: ShoppingScreenProps['catalog'] = {
  foods: [
    // kcalPer100 chosen so foodKjPerBasis hits 1000 / 250 / 500 kJ respectively.
    food({ id: 'food-kaese', name: 'Bergkäse', kcalPer100: 1000 / 4.184 }),
    food({ id: 'food-milch', name: 'Milch', basis: 'ml', kcalPer100: 250 / 4.184 }),
    food({ id: 'food-salami', name: 'Salami', kcalPer100: 500 / 4.184 }),
  ],
  recipes: [
    {
      id: 'r-synth',
      kind: 'breakfast-main',
      title: 'Synthetisch',
      description: null,
      instructions: null,
      countOnly: false,
      ingredients: [
        { foodName: 'Bergkäse', foodId: 'food-kaese', amountPerPerson: 100, unit: 'g' },
        { foodName: 'Milch', foodId: 'food-milch', amountPerPerson: 250, unit: 'ml' },
        { foodName: 'Salami', foodId: 'food-salami', amountPerPerson: 25, unit: 'g' },
      ],
    },
  ],
  shoppingItems: [
    shopItem({
      id: 'kaese-synth', name: 'Bergkäse', category: 'Molkereiprodukte',
      basis: 'g', packSize: 200, packLabel: 'Pack 200g', pricePerPack: 2,
      foodId: 'food-kaese',
    }),
    shopItem({
      id: 'milch-synth', name: 'Frische Milch', category: 'Molkereiprodukte',
      basis: 'ml', packSize: null, packLabel: null, pricePerPack: 1,
      foodId: 'food-milch',
    }),
    shopItem({
      id: 'salami-synth', name: 'Salami', category: 'Fleisch- und Wurstwaren',
      basis: 'g', packSize: 100, packLabel: 'Pack 100g', pricePerPack: null,
      foodId: 'food-salami',
    }),
  ],
};

const SYNTH_SELECTIONS: PlanSelections = {
  ...EMPTY_SELECTIONS,
  breakfast: { 'r-synth': 2 },
};

interface FakeRepos {
  repositories: ShoppingScreenProps['repositories'];
  setShoppingState: ReturnType<typeof vi.fn>;
  setVorcrewQty: ReturnType<typeof vi.fn>;
  setExcluded: ReturnType<typeof vi.fn>;
  upsertManualItem: ReturnType<typeof vi.fn>;
  deleteManualItem: ReturnType<typeof vi.fn>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function fakeRepos(options: {
  selections?: PlanSelections;
  shoppingState?: ShoppingState;
  overrides?: ShoppingOverrides;
  manualItems?: Record<string, ManualItem>;
} = {}): FakeRepos {
  let selections = clone(options.selections ?? EMPTY_SELECTIONS);
  let state = clone(options.shoppingState ?? {});
  let overrides = clone(options.overrides ?? {});
  let manual = clone(options.manualItems ?? {});

  const selectionListeners = new Set<(s: PlanSelections) => void>();
  const stateListeners = new Set<(s: ShoppingState) => void>();
  const overrideListeners = new Set<(o: ShoppingOverrides) => void>();
  const manualListeners = new Set<(m: Record<string, ManualItem>) => void>();
  const notify = () => {
    selectionListeners.forEach((cb) => cb(clone(selections)));
    stateListeners.forEach((cb) => cb(clone(state)));
    overrideListeners.forEach((cb) => cb(clone(overrides)));
    manualListeners.forEach((cb) => cb(clone(manual)));
  };

  const setShoppingState = vi.fn(
    async (key: string, entry: ShoppingStateEntry | null) => {
      if (entry === null) {
        delete state[key];
      } else {
        state[key] = { ...entry };
      }
      notify();
    },
  );
  const setVorcrewQty = vi.fn(async (key: string, qty: number) => {
    overrides[key] = { ...overrides[key], vorcrewQty: qty };
    notify();
  });
  const setExcluded = vi.fn(async (key: string, excluded: boolean) => {
    overrides[key] = { ...overrides[key], excluded };
    notify();
  });
  const upsertManualItem = vi.fn(async (item: ManualItemInput) => {
    manual[item.id] = { ...item };
    notify();
  });
  const deleteManualItem = vi.fn(async (id: string) => {
    delete manual[id];
    notify();
  });

  const repositories: ShoppingScreenProps['repositories'] = {
    plan: {
      groupId: 'G'.repeat(43),
      subscribeSelections: (cb) => {
        selectionListeners.add(cb);
        cb(clone(selections));
        return () => { selectionListeners.delete(cb); };
      },
      subscribePlan: () => () => {},
      setSelection: vi.fn(async () => {}),
      setBreakfastCount: vi.fn(async () => {}),
      setSnackCount: vi.fn(async () => {}),
      setDinnerCount: vi.fn(async () => {}),
      setDrinkRounds: vi.fn(async () => {}),
      setBeverageValue: vi.fn(async () => {}),
    },
    shoppingState: {
      groupId: 'G'.repeat(43),
      subscribeShoppingState: (cb) => {
        stateListeners.add(cb);
        cb(clone(state));
        return () => { stateListeners.delete(cb); };
      },
      setShoppingState,
      setCompleted: vi.fn(
        async (
          key: string,
          completed: boolean,
          attribution?: { memberId?: string; displayName?: string; at?: number },
        ) => {
          await setShoppingState(
            key,
            completed
              ? {
                  completed: true,
                  completedBy: attribution?.memberId,
                  completedByName: attribution?.displayName,
                  completedAt: attribution?.at ?? Date.now(),
                }
              : null,
          );
        },
      ),
    },
    shoppingOverrides: {
      groupId: 'G'.repeat(43),
      subscribeShoppingOverrides: (cb) => {
        overrideListeners.add(cb);
        cb(clone(overrides));
        return () => { overrideListeners.delete(cb); };
      },
      setVorcrewQty,
      setExcluded,
      setOverride: vi.fn(async () => {}),
    },
    manualItems: {
      groupId: 'G'.repeat(43),
      subscribeManualItems: (cb) => {
        manualListeners.add(cb);
        cb(clone(manual));
        return () => { manualListeners.delete(cb); };
      },
      upsertManualItem,
      deleteManualItem,
    },
  };

  return {
    repositories,
    setShoppingState,
    setVorcrewQty,
    setExcluded,
    upsertManualItem,
    deleteManualItem,
  };
}

function renderShopping(options: {
  fake?: FakeRepos;
  catalog?: ShoppingScreenProps['catalog'];
  params?: TripParams;
  displayName?: string | null;
  groupName?: string;
  memberId?: string;
} = {}) {
  const fake = options.fake ?? fakeRepos({ selections: SYNTH_SELECTIONS });
  render(
    <ShoppingScreen
      repositories={fake.repositories}
      catalog={options.catalog ?? syntheticCatalog}
      params={options.params ?? PARAMS}
      groupName={options.groupName ?? 'Testgruppe'}
      memberId={options.memberId ?? 'member-1'}
      displayName={options.displayName === undefined ? 'Martina' : options.displayName}
    />,
  );
  return fake;
}

function mockClipboard() {
  const writeText = vi.fn(async (..._args: unknown[]) => {});
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

function mockShare() {
  const share = vi.fn(async (..._args: unknown[]) => {});
  Object.defineProperty(window.navigator, 'share', {
    value: share,
    configurable: true,
  });
  return share;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window.navigator as { clipboard?: unknown }).clipboard;
  delete (window.navigator as { share?: unknown }).share;
});

describe('checkoff with attribution and filters (P5-W01)', () => {
  it('writes attribution on check, removes the record on uncheck', async () => {
    const fake = renderShopping();
    const checkbox = screen.getByLabelText('Bergkäse erledigt');
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    expect(fake.setShoppingState).toHaveBeenCalledWith(
      'kaese-synth',
      expect.objectContaining({
        completed: true,
        completedBy: 'member-1',
        completedByName: 'Martina',
        completedAt: expect.any(Number),
      }),
    );
    await waitFor(() =>
      expect(screen.getByText('🛒 Martina')).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Bergkäse erledigt')).toBeChecked();

    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    expect(fake.setShoppingState).toHaveBeenCalledWith('kaese-synth', null);
    await waitFor(() =>
      expect(screen.queryByText('🛒 Martina')).not.toBeInTheDocument(),
    );
  });

  it('falls back to "Teammitglied" without a display name', () => {
    const fake = renderShopping({ displayName: null });
    fireEvent.click(screen.getByLabelText('Salami erledigt'));
    expect(fake.setShoppingState).toHaveBeenCalledWith(
      'salami-synth',
      expect.objectContaining({ completedByName: 'Teammitglied' }),
    );
  });

  it('filters Alle / Offen / Erledigt', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      shoppingState: {
        'milch-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 42,
        },
      },
    });
    renderShopping({ fake });

    expect(screen.getByText('🛒 Anna')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Offen' }));
    expect(screen.queryByText('Frische Milch')).not.toBeInTheDocument();
    expect(screen.getByText('Bergkäse')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Erledigt' }));
    expect(screen.getByText('Frische Milch')).toBeInTheDocument();
    expect(screen.queryByText('Bergkäse')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alle' }));
    expect(screen.getByText('Bergkäse')).toBeInTheDocument();
    expect(screen.getByText('Frische Milch')).toBeInTheDocument();
  });
});

describe('shopping list layout (UI pass)', () => {
  it('puts each category in its own panel container', () => {
    renderShopping();
    const milkPanel = screen
      .getByRole('heading', { name: 'Molkereiprodukte' })
      .closest('section.panel');
    const salamiPanel = screen
      .getByRole('heading', { name: 'Fleisch- und Wurstwaren' })
      .closest('section.panel');
    expect(milkPanel).not.toBeNull();
    expect(salamiPanel).not.toBeNull();
    expect(milkPanel).not.toBe(salamiPanel);
  });

  it('shows the completed-by emoji on the amount row', () => {
    renderShopping();
    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    const amountRow = screen
      .getByText('400 g')
      .closest('.shopping-line-amount');
    expect(amountRow).not.toBeNull();
    expect(
      within(amountRow as HTMLElement).getByText('🛒 Martina'),
    ).toBeInTheDocument();
  });

  it('keeps the stock calculation and completed-by on one row', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      overrides: { 'kaese-synth': { vorcrewQty: 201 } },
    });
    renderShopping({ fake });
    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    const amountRow = screen
      .getByText(/0,4 kg − 0,2 kg Bestand = 0,2 kg/)
      .closest('.shopping-line-amount');
    expect(amountRow).not.toBeNull();
    expect(
      within(amountRow as HTMLElement).getByText('🛒 Martina'),
    ).toBeInTheDocument();
  });
});

describe('category progress', () => {
  function categoryPanel(category: string): HTMLElement {
    const panel = screen
      .getByRole('heading', { name: category })
      .closest('section.panel') as HTMLElement | null;
    if (!panel) {
      throw new Error(`Missing panel for ${category}`);
    }
    return panel;
  }

  it('shows 0/total for each category before the first purchase', () => {
    renderShopping();
    expect(
      within(categoryPanel('Molkereiprodukte')).getByText('0/2'),
    ).toBeInTheDocument();
    expect(
      within(categoryPanel('Fleisch- und Wurstwaren')).getByText('0/1'),
    ).toBeInTheDocument();
  });

  it('updates the partial count when an item is checked', async () => {
    renderShopping();
    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    await waitFor(() =>
      expect(
        within(categoryPanel('Molkereiprodukte')).getByText('1/2'),
      ).toBeInTheDocument(),
    );
    expect(
      within(categoryPanel('Fleisch- und Wurstwaren')).getByText('0/1'),
    ).toBeInTheDocument();
  });

  it('shows only a checkmark when all items in a category are bought', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      shoppingState: {
        'kaese-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
        'milch-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
      },
    });
    renderShopping({ fake });
    const milkPanel = categoryPanel('Molkereiprodukte');
    expect(within(milkPanel).getByText('✓')).toBeInTheDocument();
    expect(within(milkPanel).queryByText('2/2')).not.toBeInTheDocument();
    expect(milkPanel.querySelector('summary')).toHaveAttribute(
      'aria-label',
      'Molkereiprodukte: alle in dieser Kategorie gekauft. Ein- oder ausklappen',
    );
    expect(
      within(categoryPanel('Fleisch- und Wurstwaren')).getByText('0/1'),
    ).toBeInTheDocument();
  });

  it('includes manual items and manual items with amount 0 in the denominator', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      shoppingState: {
        'kaese-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
        'milch-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
      },
      manualItems: {
        'm-zero': {
          id: 'm-zero',
          name: 'Extra Käse',
          amount: 0,
          unit: 'g',
          category: 'Molkereiprodukte',
          createdBy: 'member-1',
          createdAt: 3,
        },
      },
    });
    renderShopping({ fake });
    expect(
      within(categoryPanel('Molkereiprodukte')).getByText('2/3'),
    ).toBeInTheDocument();
  });

  it('recalculates when a manual item is added and deleted', async () => {
    renderShopping();
    const milkPanel = categoryPanel('Molkereiprodukte');
    expect(within(milkPanel).getByText('0/2')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Extra Käse' },
    });
    fireEvent.change(screen.getByLabelText('Menge'), {
      target: { value: '200' },
    });
    fireEvent.change(screen.getByLabelText('Einheit'), {
      target: { value: 'g' },
    });
    fireEvent.change(screen.getByLabelText('Kategorie'), {
      target: { value: 'Molkereiprodukte' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Wunsch hinzufügen' }));

    await waitFor(() =>
      expect(within(milkPanel).getByText('0/3')).toBeInTheDocument(),
    );

    const row = screen.getByText('Extra Käse').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: /löschen/i }));
    fireEvent.click(within(row).getByRole('button', { name: 'Ja, löschen' }));
    await waitFor(() =>
      expect(within(milkPanel).getByText('0/2')).toBeInTheDocument(),
    );
  });

  it('does not count excluded items in the category', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      overrides: { 'kaese-synth': { excluded: true } },
      shoppingState: {
        'kaese-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
      },
    });
    renderShopping({ fake });
    expect(
      within(categoryPanel('Molkereiprodukte')).getByText('0/1'),
    ).toBeInTheDocument();
    expect(screen.getByText('Ausgeschlossen (1)')).toBeInTheDocument();
  });

  it('keeps the category count independent of the list filter', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      shoppingState: {
        'milch-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
      },
    });
    renderShopping({ fake });
    const milkPanel = categoryPanel('Molkereiprodukte');
    expect(within(milkPanel).getByText('1/2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Offen' }));
    expect(within(milkPanel).getByText('1/2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Erledigt' }));
    expect(within(milkPanel).getByText('1/2')).toBeInTheDocument();
  });
});

describe('overrides (P5-W03, D9)', () => {
  it('options start collapsed behind the round expand button (#10)', () => {
    renderShopping();
    const toggle = screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.querySelector('svg path')).toHaveAttribute(
      'd',
      'M9 5l10 7-10 7z',
    );
    expect(screen.queryByLabelText('Bergkäse Vorcrew (g)')).not.toBeInTheDocument();
    expect(screen.queryByText('Optionen')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const collapseToggle = screen.getByRole('button', { name: 'Optionen für Bergkäse ausblenden' });
    expect(collapseToggle).toHaveAttribute('aria-expanded', 'true');
    expect(collapseToggle.querySelector('svg path')).toHaveAttribute(
      'd',
      'M6 9h12l-6 10z',
    );
    expect(screen.getByLabelText('Bergkäse Vorcrew (g)')).toBeInTheDocument();

    fireEvent.click(collapseToggle);
    expect(screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Bergkäse Vorcrew (g)')).not.toBeInTheDocument();
  });

  it('clicking the item text toggles completion, not expansion', async () => {
    const fake = renderShopping();

    // Name text acts as the checkbox label, not as the options toggle.
    fireEvent.click(screen.getByText('Bergkäse'));
    expect(fake.setShoppingState).toHaveBeenCalledWith(
      'kaese-synth',
      expect.objectContaining({ completed: true }),
    );
    expect(screen.getByLabelText('Bergkäse erledigt')).toBeChecked();
    expect(
      screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' }),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Bergkäse Vorcrew (g)')).not.toBeInTheDocument();

    // Amount text toggles completion too.
    fireEvent.click(screen.getByText('400 g'));
    expect(fake.setShoppingState).toHaveBeenCalledWith('kaese-synth', null);
    await waitFor(() =>
      expect(screen.getByLabelText('Bergkäse erledigt')).not.toBeChecked(),
    );

    // The completed-by label is display only.
    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    expect(screen.getByLabelText('Bergkäse erledigt')).toBeChecked();
    fake.setShoppingState.mockClear();
    fireEvent.click(screen.getByText('🛒 Martina'));
    expect(fake.setShoppingState).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Bergkäse erledigt')).toBeChecked();
  });

  it('expanded options show which recipe needs how much of the item', () => {
    renderShopping();
    // Sources stay hidden while collapsed.
    expect(screen.queryByText('Benötigt für:')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' }));
    expect(screen.getByText('Benötigt für:')).toBeInTheDocument();
    // Synthetic recipe ×2: 100 g per person × 2 personen × 2 = 400 g.
    expect(screen.getByText('Synthetisch ×2')).toBeInTheDocument();
    expect(screen.getByText('400 g', { selector: '.line-source-amount' })).toBeInTheDocument();
  });

  it('labels drink and snack beverage sources by category', () => {
    const beverageCatalog: ShoppingScreenProps['catalog'] = {
      foods: [],
      recipes: [],
      shoppingItems: [
        shopItem({
          id: 'teebeutel-synth',
          name: 'Teebeutel',
          category: 'Getränke',
          basis: 'Stück',
          packSize: 25,
          packLabel: 'Pack a 25 Stück',
          pricePerPack: 2,
          foodId: null,
          beverage: {
            kind: 'absoluteUnits',
            defaultValue: 0,
            gramsPerUnit: 2,
            unitLabel: 'Stück',
          },
        }),
        shopItem({
          id: 'chips-synth',
          name: 'Chips',
          category: 'Snacks und Fingerfood',
          basis: 'Tüten',
          packSize: 1,
          packLabel: null,
          pricePerPack: 1,
          foodId: null,
          beverage: {
            kind: 'absoluteUnits',
            defaultValue: 0,
            gramsPerUnit: 200,
            unitLabel: 'Tüten',
          },
        }),
      ],
    };
    const selections = {
      ...EMPTY_SELECTIONS,
      beverages: { 'teebeutel-synth': 1, 'chips-synth': 1 },
    };
    renderShopping({ catalog: beverageCatalog, fake: fakeRepos({ selections }) });

    const teebeutelButton = screen.getByRole('button', { name: 'Optionen für Teebeutel anzeigen' });
    const teebeutelRow = teebeutelButton.closest('li');
    expect(teebeutelRow).not.toBeNull();
    fireEvent.click(teebeutelButton);
    expect(within(teebeutelRow as HTMLElement).getByText('Getränke-Grundversorgung')).toBeInTheDocument();

    const chipsButton = screen.getByRole('button', { name: 'Optionen für Chips anzeigen' });
    const chipsRow = chipsButton.closest('li');
    expect(chipsRow).not.toBeNull();
    fireEvent.click(chipsButton);
    expect(within(chipsRow as HTMLElement).getByText('Snacks und Fingerfood')).toBeInTheDocument();
  });

  it('Vorcrew reduces the pack count and clearing writes 0', async () => {
    const fake = renderShopping();
    expect(screen.getByText('2× Pack 200g')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' }));

    fireEvent.change(screen.getByLabelText('Bergkäse Vorcrew (g)'), {
      target: { value: '201' },
    });
    expect(fake.setVorcrewQty).toHaveBeenCalledWith('kaese-synth', 201);
    await waitFor(() =>
      expect(screen.getByText('1× Pack 200g')).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText('Bergkäse Vorcrew (g)'), {
      target: { value: '' },
    });
    expect(fake.setVorcrewQty).toHaveBeenCalledWith('kaese-synth', 0);
  });

  it('Nicht kaufen hides the line and can be turned off again', async () => {
    const fake = renderShopping();
    fireEvent.click(screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' }));
    fireEvent.click(screen.getByLabelText('Bergkäse nicht kaufen'));
    expect(fake.setExcluded).toHaveBeenCalledWith('kaese-synth', true);
    await waitFor(() =>
      expect(screen.getByText('Ausgeschlossen (1)')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Ausgeschlossen (1)').closest('summary')!);
    expect(screen.getByText('Bergkäse')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Bergkäse nicht kaufen'));
    expect(fake.setExcluded).toHaveBeenCalledWith('kaese-synth', false);
    await waitFor(() =>
      expect(screen.getByText('2× Pack 200g')).toBeInTheDocument(),
    );
  });
});

describe('manual extra items (P5-W02)', () => {
  it('creates, checks off without key collision, edits and deletes', async () => {
    const fake = renderShopping();

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Extra Käse' },
    });
    fireEvent.change(screen.getByLabelText('Menge'), {
      target: { value: '200' },
    });
    fireEvent.change(screen.getByLabelText('Einheit'), {
      target: { value: 'g' },
    });
    fireEvent.change(screen.getByLabelText('Kategorie'), {
      target: { value: 'Molkereiprodukte' },
    });
    fireEvent.change(screen.getByLabelText(/Packgröße/), {
      target: { value: '100' },
    });
    fireEvent.change(screen.getByLabelText(/Notiz/), {
      target: { value: 'für Pasta' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Wunsch hinzufügen' }));

    expect(fake.upsertManualItem).toHaveBeenCalledTimes(1);
    const created = fake.upsertManualItem.mock.calls[0][0] as ManualItemInput;
    expect(created).toMatchObject({
      name: 'Extra Käse',
      amount: 200,
      unit: 'g',
      category: 'Molkereiprodukte',
      packSize: 100,
      note: 'für Pasta',
      createdBy: 'member-1',
      createdAt: expect.any(Number),
    });
    expect(created.id).toBeTruthy();

    await waitFor(() =>
      expect(screen.getByText('Extra Käse')).toBeInTheDocument(),
    );
    const row = screen.getByText('Extra Käse').closest('li')!;
    expect(within(row).getByText('Packgröße: 100 g')).toBeInTheDocument();

    // Checkoff key is prefixed and cannot collide with a catalog ID.
    fireEvent.click(screen.getByLabelText('Extra Käse erledigt'));
    expect(fake.setShoppingState).toHaveBeenCalledWith(
      manualShoppingStateKey(created.id),
      expect.objectContaining({ completed: true, completedByName: 'Martina' }),
    );
    expect(manualShoppingStateKey(created.id)).not.toBe(created.id);
    expect(manualShoppingStateKey(created.id)).toMatch(/^manual-/);

    // Edit prefills the form and preserves id/createdBy/createdAt.
    fireEvent.click(within(row).getByRole('button', { name: 'Bearbeiten' }));
    const nameInput = screen.getByLabelText('Name');
    expect(nameInput).toHaveValue('Extra Käse');
    fireEvent.change(nameInput, { target: { value: 'Extra Gouda' } });
    fireEvent.click(screen.getByRole('button', { name: 'Änderung speichern' }));
    expect(fake.upsertManualItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: created.id,
        name: 'Extra Gouda',
        createdBy: 'member-1',
        createdAt: created.createdAt,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText('Extra Gouda')).toBeInTheDocument(),
    );

    // Delete requires the inline confirmation.
    const editedRow = screen.getByText('Extra Gouda').closest('li')!;
    fireEvent.click(within(editedRow).getByRole('button', { name: /löschen/i }));
    expect(fake.deleteManualItem).not.toHaveBeenCalled();
    fireEvent.click(within(editedRow).getByRole('button', { name: 'Ja, löschen' }));
    expect(fake.deleteManualItem).toHaveBeenCalledWith(created.id);
    await waitFor(() =>
      expect(screen.queryByText('Extra Gouda')).not.toBeInTheDocument(),
    );
  });

  it('renders a pre-seeded manual item in its category (Sonstiges included)', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      manualItems: {
        'm-seed': {
          id: 'm-seed',
          name: 'Oliven',
          amount: 2,
          unit: 'Stück',
          category: 'Sonstiges',
          createdBy: 'member-9',
          createdAt: 7,
        },
      },
    });
    renderShopping({ fake });
    expect(screen.getByRole('heading', { name: 'Sonstiges' })).toBeInTheDocument();
    expect(screen.getByText('Oliven')).toBeInTheDocument();
    expect(screen.getByText('2 Stück')).toBeInTheDocument();
  });

  it('deducts manual-item handover stock from the purchase amount', () => {
    const fake = fakeRepos({
      selections: SYNTH_SELECTIONS,
      overrides: {
        [manualShoppingStateKey('m-seed')]: { vorcrewQty: 50 },
      },
      manualItems: {
        'm-seed': {
          id: 'm-seed',
          name: 'Oliven',
          amount: 200,
          unit: 'g',
          category: 'Sonstiges',
          createdBy: 'member-9',
          createdAt: 7,
        },
      },
    });
    renderShopping({ fake });
    expect(screen.getByText('150 g')).toBeInTheDocument();
    expect(
      screen.getByText('200 g − 50 Bestand = 150 g'),
    ).toBeInTheDocument();
  });
});

describe('share-as-text (P5-W04)', () => {
  const seededFake = () =>
    fakeRepos({
      selections: SYNTH_SELECTIONS,
      shoppingState: {
        // Bergkäse already bought: must not appear in the share text.
        'kaese-synth': {
          completed: true,
          completedBy: 'member-2',
          completedByName: 'Anna',
          completedAt: 1,
        },
      },
      manualItems: {
        'm-1': {
          id: 'm-1',
          name: 'Oliven',
          amount: 2,
          unit: 'Stück',
          category: 'Molkereiprodukte',
          createdBy: 'member-1',
          createdAt: 1,
        },
      },
    });

  it('copies the open filter, grouped, without € or kJ', async () => {
    const writeText = mockClipboard();
    renderShopping({ fake: seededFake(), groupName: 'Ostsee-Törn' });

    fireEvent.click(screen.getByRole('button', { name: 'Offen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0] as string;
    expect(text).toContain('Einkaufsliste Ostsee-Törn');
    expect(text).toContain('Ansicht: Nur offene Einträge');
    expect(text).toContain('Molkereiprodukte');
    expect(text).toContain('- Frische Milch: 1 L');
    expect(text).toContain('- Oliven: 2 Stück');
    expect(text).toContain('- Salami: 1× Pack 100g (100 g)');
    expect(text).not.toContain('Bergkäse');
    expect(text).not.toContain('€');
    expect(text).not.toContain('kJ');
    expect(screen.getByText(/Zwischenablage kopiert/)).toBeInTheDocument();
  });

  it('uses navigator.share when available', async () => {
    const share = mockShare();
    renderShopping({ fake: seededFake() });

    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const text = (share.mock.calls[0][0] as ShareData).text ?? '';
    expect(text).toContain('Ansicht: Alle Einträge');
    expect(text).toContain('- Frische Milch: 1 L');
    expect(text).toContain('- Bergkäse: 2× Pack 200g (400 g)');
  });

  it('shares only completed items when the completed filter is selected', async () => {
    const writeText = mockClipboard();
    renderShopping({ fake: seededFake() });

    fireEvent.click(screen.getByRole('button', { name: 'Erledigt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0] as string;
    expect(text).toContain('Ansicht: Nur erledigte Einträge');
    expect(text).toContain('- Bergkäse: 2× Pack 200g (400 g)');
    expect(text).not.toContain('- Frische Milch: 1 L');
  });

  it('shows a German hint and shares nothing for an empty list', () => {
    const writeText = mockClipboard();
    const share = mockShare();
    renderShopping({
      fake: fakeRepos({ selections: EMPTY_SELECTIONS }),
    });

    expect(
      screen.getByText('Die Liste ist leer – es gibt nichts zu teilen.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    expect(share).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('compact title summary (#35)', () => {
  it('shows only the compact summary in the Übersicht card, no Statistik panel', () => {
    renderShopping();
    expect(screen.getByRole('heading', { name: 'Übersicht' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Statistik' })).not.toBeInTheDocument();
    // 2×200g Käse à 2 € + 1 kg loose milk à 1 €/kg = 5 €; 1,5 kg -> 2 kg.
    // (4000 + 2500 + 500) kJ / (2×2) = 1.750 kJ/person/day, no Getränke here.
    expect(screen.getByText(/1\.750 kJ\s+·\s+5 €\s+·\s+2 kg/)).toBeInTheDocument();
  });

  it('shows — for kJ when personen/tage are 0', () => {
    renderShopping({ params: { personen: 0, tage: 0, antialkoholiker: 0 } });
    // With 0 persons every recipe amount is 0, so price/weight are 0 too.
    expect(screen.getByText(/— kJ\s+·\s+0 €\s+·\s+0 kg/)).toBeInTheDocument();
  });

  it('excludes the Getränke segment from the per-person-day kJ value', () => {
    const summary = shoppingTitleSummary(
      {
        totalKj: 10000,
        totalKjExDrinks: 9999,
        kjPerPersonDay: 0,
        kjPerPersonDayExDrinks: 0,
        restaurantKj: 0,
        energyBreakdown: {
          backwaren: 0,
          grundnahrungsmittel: 0,
          obst: 0,
          gemuese: 0,
          molkerei: 0,
          fleisch: 0,
          uebrigeLebensmittel: 0,
          snacks: 0,
          alkoholfrei: 1200,
          alkoholisch: 800,
          restaurant: 0,
        },
        costBreakdown: {
          backwaren: 0,
          grundnahrungsmittel: 0,
          obst: 0,
          gemuese: 0,
          molkerei: 0,
          fleisch: 0,
          uebrigeLebensmittel: 0,
          snacks: 0,
          alkoholfrei: 0,
          alkoholisch: 0,
          nonFood: 0,
        },
        totalPrice: 322.4,
        totalWeightKg: 89.6,
        missingPriceItems: [],
        missingWeightItems: [],
      },
      2,
      2,
    );
    // (10000 - (1200 + 800)) / 4 = 2000 kJ/person/day without Getränke.
    expect(summary).toBe('2.000 kJ  ·  322 €  ·  90 kg');
  });
});
