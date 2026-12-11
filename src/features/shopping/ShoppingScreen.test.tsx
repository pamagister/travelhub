/**
 * Shopping screen tests (Phase 5, P5-W01–P5-W05) with fake
 * repositories in the existing style — no network, no live DB.
 *
 * The fixture test reuses the P2 golden inputs
 * (`src/calc/fixtures/excel-expected.json`) through the real catalog
 * and asserts headline pack lines + stats; the interaction tests use
 * a small synthetic catalog (Bergkäse 2× Pack 200g, loose milk,
 * price-less Salami) so checkoff, overrides, manual CRUD, sharing
 * and stats can be pinned exactly.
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
import { CatalogRepository } from '../../data/catalog';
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
import fixtureJson from '../../calc/fixtures/excel-expected.json';
import ShoppingScreen, {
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
    kjPerBasis: 0,
    fatPerBasis: null,
    carbsPerBasis: null,
    proteinPerBasis: null,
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
    food({ id: 'food-kaese', name: 'Bergkäse', kjPerBasis: 1000 }),
    food({ id: 'food-milch', name: 'Milch', basis: 'ml', kjPerBasis: 250 }),
    food({ id: 'food-salami', name: 'Salami', kjPerBasis: 500 }),
  ],
  recipes: [
    {
      id: 'r-synth',
      kind: 'breakfast-main',
      title: 'Synthetisch',
      description: null,
      instructions: null,
      basePersons: null,
      countOnly: false,
      ingredients: [
        { foodName: 'Bergkäse', foodId: 'food-kaese', amountPerPerson: 100, unit: 'g', basis: 'g' },
        { foodName: 'Milch', foodId: 'food-milch', amountPerPerson: 250, unit: 'ml', basis: 'ml' },
        { foodName: 'Salami', foodId: 'food-salami', amountPerPerson: 25, unit: 'g', basis: 'g' },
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
      displayName={options.displayName === undefined ? 'Paul' : options.displayName}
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

describe('fixture-like state (P2 golden inputs, real catalog)', () => {
  it('renders categories and headline pack counts matching calc', () => {
    const inputs = fixtureJson.inputs as unknown as {
      personen: number; tage: number; antialkoholiker: number;
      breakfast: Record<string, number>;
      snacks: Record<string, number>;
      dinners: Record<string, number>;
      drinkRounds: Record<string, number>;
      beverages: Record<string, number>;
      nonFood?: Record<string, number>;
    };
    const fake = fakeRepos({
      selections: {
        breakfast: inputs.breakfast,
        snacks: inputs.snacks,
        dinners: inputs.dinners,
        drinkRounds: inputs.drinkRounds,
        beverages: inputs.beverages,
        nonFood: inputs.nonFood ?? {},
      },
    });
    renderShopping({
      fake,
      catalog: CatalogRepository.loadBundled(),
      params: {
        personen: inputs.personen,
        tage: inputs.tage,
        antialkoholiker: inputs.antialkoholiker,
      },
      groupName: 'Ostsee-Törn',
    });

    expect(screen.getByRole('heading', { name: 'Einkaufsliste' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Getränke' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Molkereiprodukte' })).toBeInTheDocument();
    // Golden headline packs: 64× 1.5 l bottles of still water, 98× beer.
    expect(screen.getByText('64× Flasche 1500ml')).toBeInTheDocument();
    expect(screen.getByText('98× Flasche 330ml')).toBeInTheDocument();
    expect(screen.getByText('94,8 L')).toBeInTheDocument();
    // Clean-calc Joghurt deviation: 4.5 kg (Excel shows 4.3 kg), still 5 packs.
    expect(screen.getByText('5× Pack 1000g')).toBeInTheDocument();
    expect(screen.getByText('4,5 kg')).toBeInTheDocument();

    // Stats from the same calc result (golden totals, clean deviations;
    // +41 € Non-Food defaults now included via the UI's effective values, #11).
    expect(screen.getByText(/737,5[01] €/)).toBeInTheDocument();
    expect(screen.getByText(/290,62 kg/)).toBeInTheDocument();
    expect(screen.getByText(/10\.871 kJ/)).toBeInTheDocument();
    expect(screen.getByText(/9\.987 kJ/)).toBeInTheDocument();
    expect(screen.getByText(/zzgl\. Positionen ohne Preis \(2\)/)).toBeInTheDocument();
  });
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
        completedByName: 'Paul',
        completedAt: expect.any(Number),
      }),
    );
    await waitFor(() =>
      expect(screen.getByText('Erledigt von Paul')).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Bergkäse erledigt')).toBeChecked();

    fireEvent.click(screen.getByLabelText('Bergkäse erledigt'));
    expect(fake.setShoppingState).toHaveBeenCalledWith('kaese-synth', null);
    await waitFor(() =>
      expect(screen.queryByText('Erledigt von Paul')).not.toBeInTheDocument(),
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

    expect(screen.getByText('Erledigt von Anna')).toBeInTheDocument();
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

describe('overrides (P5-W03, D9)', () => {
  it('options start collapsed behind a symbol toggle on the same line (#10)', () => {
    renderShopping();
    const toggle = screen.getByRole('button', { name: 'Optionen für Bergkäse anzeigen' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('▶');
    expect(screen.queryByLabelText('Bergkäse Vorcrew (g)')).not.toBeInTheDocument();
    expect(screen.queryByText('Optionen')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Optionen für Bergkäse ausblenden' }))
      .toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Bergkäse Vorcrew (g)')).toBeInTheDocument();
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
      expect(screen.queryByText('Bergkäse')).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Ausgeschlossene anzeigen \(1\)/ }));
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
      expect.objectContaining({ completed: true, completedByName: 'Paul' }),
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
    fireEvent.click(within(editedRow).getByRole('button', { name: 'Löschen' }));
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

  it('copies only unchecked >0 lines, grouped, without € or kJ', async () => {
    const writeText = mockClipboard();
    renderShopping({ fake: seededFake(), groupName: 'Ostsee-Törn' });

    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0] as string;
    expect(text).toContain('Einkaufsliste Ostsee-Törn');
    expect(text).toContain('Molkereiprodukte');
    expect(text).toContain('- Frische Milch: 1 L');
    expect(text).toContain('- Oliven: 2 Stück');
    expect(text).toContain('- 1× Pack 100g (100 g)');
    expect(text).not.toContain('2× Pack 200g');
    expect(text).not.toContain('€');
    expect(text).not.toContain('kJ');
    expect(screen.getByText(/Zwischenablage kopiert/)).toBeInTheDocument();
  });

  it('uses navigator.share when available', async () => {
    const share = mockShare();
    renderShopping({ fake: seededFake() });

    fireEvent.click(screen.getByRole('button', { name: 'Liste teilen' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0]).toMatchObject({
      text: expect.stringContaining('- Frische Milch: 1 L'),
    });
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

describe('stats panel (P5-W05)', () => {
  it('shows price, weight and kJ vs. target incl. missing-price note', () => {
    renderShopping();
    // 2×200g Käse à 2 € + 1 kg loose milk à 1 €/kg; Salami has no price.
    expect(screen.getByText(/5,00 €/)).toBeInTheDocument();
    expect(screen.getByText(/zzgl\. Positionen ohne Preis \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/1,5 kg/)).toBeInTheDocument();
    // (4000 + 2500 + 500) kJ / (2×2) = 1.750 kJ/person/day, ex-drinks equal.
    const statsText = screen
      .getByRole('heading', { name: 'Statistik' })
      .closest('section')!.textContent ?? '';
    expect(statsText).toContain('1.750 kJ');
    expect(statsText).toContain('8.400 kJ');
    expect(statsText).toContain('unter dem Ziel');
  });

  it('shows — for per-person-day energy when personen/tage are 0', () => {
    renderShopping({ params: { personen: 0, tage: 0, antialkoholiker: 0 } });
    expect(screen.getByText('Energie pro Person und Tag: —')).toBeInTheDocument();
    expect(
      screen.getByText('Energie pro Person und Tag ohne Drinks: —'),
    ).toBeInTheDocument();
  });
});
