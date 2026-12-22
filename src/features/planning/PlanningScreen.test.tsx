import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogRepository } from '../../data/catalog';
import { EMPTY_SELECTIONS, type PlanSelections, type TripParams } from '../../data/models';
import type { PlanRepository } from '../../data/repositories';
import PlanningScreen from './PlanningScreen';

const PARAMS: TripParams = { personen: 9, tage: 7, antialkoholiker: 2 };
const catalog = CatalogRepository.loadBundled();

function clone(s: PlanSelections): PlanSelections {
  return { breakfast: { ...s.breakfast }, snacks: { ...s.snacks }, dinners: { ...s.dinners }, drinkRounds: { ...s.drinkRounds }, beverages: { ...s.beverages }, nonFood: { ...(s.nonFood ?? {}) } };
}

function fakePlan(initial: PlanSelections = EMPTY_SELECTIONS) {
  let state = clone(initial);
  const listeners = new Set<(s: PlanSelections) => void>();
  const notify = () => listeners.forEach((l) => l(clone(state)));
  const setSelection = vi.fn(async (bucket: keyof PlanSelections, id: string, value: number) => { state[bucket][id] = value; notify(); });
  const setBeverageValue = vi.fn(async (id: string, value: number) => { state.beverages[id] = value; notify(); });
  const repository: PlanRepository = {
    groupId: 'P'.repeat(43),
    subscribeSelections: (cb) => { listeners.add(cb); cb(clone(state)); return () => { listeners.delete(cb); }; },
    subscribePlan: () => () => {},
    setSelection,
    setBreakfastCount: vi.fn(async () => {}),
    setSnackCount: vi.fn(async () => {}),
    setDinnerCount: vi.fn(async () => {}),
    setDrinkRounds: vi.fn(async () => {}),
    setBeverageValue,
  };
  return { repository, setSelection, setBeverageValue };
}

function renderPlanning(initial: PlanSelections = EMPTY_SELECTIONS, params: TripParams = PARAMS) {
  const plan = fakePlan(initial);
  render(<PlanningScreen repositories={{ plan: plan.repository }} catalog={catalog} params={params} />);
  return plan;
}

// The full-catalog stepper tests need well over the 5s default on
// slow hosts (measured ~27s isolated, more under parallel load).
vi.setConfig({ testTimeout: 120000 });

function recipeRow(titlePart: string): HTMLElement {
  const matches = screen.getAllByText(new RegExp(titlePart));
  const title = matches.find((el) => el.classList.contains('recipe-title')) ?? matches[0];
  const row = title.closest('li');
  if (!row) throw new Error(`No row for ${titlePart}`);
  return row;
}

afterEach(() => cleanup());

describe('steppers', () => {
  it('writes single leaves for breakfast main/basic/add-on, snack and dinner', () => {
    const plan = renderPlanning({ breakfast: { frueh2: 4, frueh4: 3 }, snacks: { snack2: 1 }, dinners: { abend1: 1 }, drinkRounds: {}, beverages: {}, nonFood: {} });
    const main = screen.getByLabelText('Brötchen mit Marmelade und Aufschnitt Anzahl');
    expect(main).toHaveValue(4);
    fireEvent.change(main, { target: { value: '12' } });
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh2', 12);
    expect(screen.getByLabelText('Rühr- oder Spiegelei mit Bacon Anzahl')).toHaveValue(3);
    fireEvent.click(screen.getByRole('button', { name: 'Rühr- oder Spiegelei mit Bacon erhöhen' }));
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh4', 4);
    fireEvent.change(screen.getByLabelText(/Kaffee \(ggf\..*Anzahl/), { target: { value: '2' } });
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh1', 2);
    fireEvent.change(screen.getByLabelText(/Tomate-Mozzarella.*Anzahl/), { target: { value: '0' } });
    expect(plan.setSelection).toHaveBeenCalledWith('snacks', 'snack2', 0);
    fireEvent.click(screen.getByRole('button', { name: /Spaghetti mit Tomatensauce.*verringern/ }));
    expect(plan.setSelection).toHaveBeenCalledWith('dinners', 'abend1', 0);
  });

  it('clamps to 0..99 and sanitizes empty input to 0', () => {
    const plan = renderPlanning();
    const input = screen.getByLabelText('Müsli mit Früchten Anzahl');
    fireEvent.change(input, { target: { value: '150' } });
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh3', 99);
    fireEvent.change(input, { target: { value: '' } });
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh3', 0);
  });

  it('accepts fractional counts manually while the buttons step by 1', () => {
    const plan = renderPlanning();
    const input = screen.getByLabelText('Müsli mit Früchten Anzahl');
    fireEvent.change(input, { target: { value: '0.5' } });
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh3', 0.5);
    expect(input).toHaveValue(0.5);
    fireEvent.click(screen.getByRole('button', { name: 'Müsli mit Früchten erhöhen' }));
    expect(plan.setSelection).toHaveBeenCalledWith('breakfast', 'frueh3', 1.5);
  });

  it('writes drink rounds and restaurantbesuch', () => {
    const plan = renderPlanning();
    fireEvent.change(screen.getByLabelText('Gin Tonic Anzahl'), { target: { value: '4' } });
    expect(plan.setSelection).toHaveBeenCalledWith('drinkRounds', 'gin-tonic', 4);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurantbesuch erhöhen' }));
    expect(plan.setSelection).toHaveBeenCalledWith('dinners', 'restaurantbesuch', 1);
    expect(screen.getByLabelText('Restaurantbesuch Anzahl')).toHaveValue(1);
  });
});

describe('recipe detail', () => {
  it('shows group-scaled ingredients and emoji nutrition per person (Kaffee)', () => {
    renderPlanning();
    const row = recipeRow('Kaffee');
    expect(within(row).getByText('Kaffee: 81 g')).toBeInTheDocument();
    expect(within(row).getByText('H-Milch: 135 ml')).toBeInTheDocument();
    expect(within(row).getByText('Zutaten für 9 Personen')).toBeInTheDocument();
    expect(within(row).getByText('🔥 41 kJ 🥚 1 g 🧈 0 g 🌾 1 g')).toBeInTheDocument();
    expect(within(row).queryByText(/Energie pro Person/)).not.toBeInTheDocument();
  });

  it('shows emoji nutrition without boilerplate when nutrition is missing (Nudelauflauf)', () => {
    renderPlanning();
    const row = recipeRow('Nudelauflauf mit Schinken-Sahne-Sauce');
    expect(within(row).getByText('Muskat: 11 g')).toBeInTheDocument();
    expect(within(row).getByText('🔥 4.537 kJ 🥚 42 g 🧈 59 g 🌾 94 g')).toBeInTheDocument();
    expect(within(row).queryByText(/ungefähre Angabe/)).not.toBeInTheDocument();
    expect(within(row).queryByText(/Energie pro Person/)).not.toBeInTheDocument();
  });

  it('shows drink ingredients and emoji nutrition per drinker', () => {
    renderPlanning();
    const row = recipeRow('Gin Tonic');
    expect(within(row).getByText('Zutaten für 7 Trinker')).toBeInTheDocument();
    expect(within(row).getByText('Gin: 280 ml')).toBeInTheDocument();
    expect(within(row).getByText('🔥 543 kJ 🥚 0 g 🧈 0 g 🌾 10 g')).toBeInTheDocument();
    expect(within(row).queryByText(/Energie pro Trinker/)).not.toBeInTheDocument();
  });

  it('orders detail as hint, nutrition, ingredients, then preparation', () => {
    renderPlanning();
    const row = recipeRow('Nudelauflauf mit Schinken-Sahne-Sauce');
    const hint = within(row).getByText('Nudelauflauf mit Schinken-Sahne-Sauce');
    const nutrition = within(row).getByText(/🔥 4\.537 kJ/);
    const ingredients = within(row).getByText(/Zutaten für/);
    const preparation = within(row).getByRole('heading', { name: 'Zubereitung' });
    const firstStep = within(row).getByText(/Ofen auf 210 Grad/);
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(hint.compareDocumentPosition(nutrition) & follows).toBeTruthy();
    expect(nutrition.compareDocumentPosition(ingredients) & follows).toBeTruthy();
    expect(ingredients.compareDocumentPosition(preparation) & follows).toBeTruthy();
    expect(preparation.compareDocumentPosition(firstStep) & follows).toBeTruthy();
  });

  it('restaurantbesuch has no ingredient list', () => {
    renderPlanning();
    const row = recipeRow('Restaurantbesuch');
    expect(within(row).queryByText(/Zutaten pro Person/)).not.toBeInTheDocument();
    expect(within(row).queryByText(/Energie pro Person/)).not.toBeInTheDocument();
    expect(within(row).queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows gebäck recipes as unscaled recipe quantities', () => {
    renderPlanning();
    const heading = screen.getByRole('heading', { name: 'Gebäck' });
    const section = heading.closest('section');
    expect(section).not.toBeNull();
    const row = within(section as HTMLElement).getByText('Quarkbällchen').closest('li');
    if (!row) throw new Error('No Quarkbällchen row');
    expect(within(row).getByText('Zutaten (Rezeptmenge)')).toBeInTheDocument();
    expect(within(row).getByText('Mehl: 500 g')).toBeInTheDocument();
    expect(within(row).getByText('Vanillezucker: 8 g')).toBeInTheDocument();
    expect(within(row).getByText('Sonnenblumenöl: 100 ml')).toBeInTheDocument();
    expect(within(row).getByText('🔥 2.074 kJ 🥚 15 g 🧈 17 g 🌾 70 g')).toBeInTheDocument();
    expect(within(row).getByLabelText(/pro Portion/)).toBeInTheDocument();
    expect(within(row).queryByText(/Zutaten für 9 Personen/)).not.toBeInTheDocument();
  });

  it('shows the chocolate cake with 250 g flour and per-person nutrition', () => {
    renderPlanning();
    const section = screen.getByRole('heading', { name: 'Gebäck' }).closest('section');
    if (!section) throw new Error('Gebäck section missing');
    const row = within(section as HTMLElement).getByText('Saftiger Schokokuchen').closest('li');
    if (!row) throw new Error('No Saftiger Schokokuchen row');
    expect(within(row).getByText('Zutaten (Rezeptmenge)')).toBeInTheDocument();
    expect(within(row).getByText('Mehl: 250 g')).toBeInTheDocument();
    expect(within(row).getByText('Butter: 200 g')).toBeInTheDocument();
    expect(within(row).getByText('Puderzucker')).toBeInTheDocument();
    expect(within(row).getByText('🔥 2.254 kJ 🥚 9 g 🧈 31 g 🌾 61 g')).toBeInTheDocument();
    expect(within(row).getByLabelText(/pro Portion/)).toBeInTheDocument();
  });

  it('lists Restaurantbesuch first in Abendessen, expandable with kJ hint', () => {
    renderPlanning();
    const section = screen.getByRole('heading', { name: 'Abendessen' }).closest('section');
    if (!section) throw new Error('dinners section missing');
    const titles = [...section.querySelectorAll('.recipe-title')].map((el) => el.textContent);
    expect(titles[0]).toBe('Restaurantbesuch');

    const row = recipeRow('Restaurantbesuch');
    const details = row.querySelector('details.recipe-detail');
    expect(details).not.toBeNull();
    expect(details?.querySelector('summary.recipe-title')?.textContent).toBe('Restaurantbesuch');
    expect(within(row).getByText(/3\.000 kJ pro Person/)).toBeInTheDocument();
    expect(within(row).getByText(/kein Einkauf/)).toBeInTheDocument();
  });
});

describe('beverages', () => {
  it('shows defaults with kind labels, groups and steps; no write on mount', () => {
    const plan = renderPlanning();
    expect(screen.getByRole('heading', { name: 'Grundversorgung pro Person und Tag' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Grundversorgung pro Trinker und Tag' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Getränke gesamt' })).toBeInTheDocument();
    const water = screen.getByRole('spinbutton', { name: 'Stilles Wasser (L/Person/Tag)' });
    expect(water).toHaveValue(1.5);
    expect(water).toHaveAttribute('step', '0.1');
    expect(screen.getByRole('spinbutton', { name: 'Bier (L/Trinker/Tag)' })).toHaveValue(0);
    const juice = screen.getByRole('spinbutton', { name: 'Orangensaft (L gesamt)' });
    expect(juice).toHaveValue(0);
    expect(juice).toHaveAttribute('step', '0.5');
    const chips = screen.getByRole('spinbutton', { name: 'Chips, Flips, Tacos etc. (Tüten)' });
    expect(chips).toHaveValue(0);
    expect(chips).toHaveAttribute('step', '1');
    const karotten = screen.getByRole('spinbutton', { name: 'Karotten (kg)' });
    expect(karotten).toHaveValue(0);
    expect(karotten).toHaveAttribute('step', '0.5');
    const wein = screen.getByRole('spinbutton', { name: 'Wein (Flaschen à 0,7 L)' });
    expect(wein).toHaveValue(0);
    expect(wein).toHaveAttribute('step', '1');
    expect(plan.setBeverageValue).not.toHaveBeenCalled();
    expect(plan.setSelection).not.toHaveBeenCalled();
  });

  it('lists Teebeutel under Getränke, not Snacks und Fingerfood, in the bottom group', () => {
    renderPlanning();

    const snacksSection = screen
      .getByRole('heading', { name: 'Snacks und Fingerfood' })
      .closest('section');
    if (!snacksSection) throw new Error('snacks section missing');
    expect(within(snacksSection).queryByText(/Teebeutel/)).not.toBeInTheDocument();

    const teebeutel = screen.getByRole('spinbutton', { name: 'Teebeutel (Stück)' });
    const beveragesSection = screen
      .getByRole('heading', { name: 'Getränke' })
      .closest('section');
    if (!beveragesSection) throw new Error('beverages section missing');
    expect(beveragesSection).toContainElement(teebeutel);

    const totalHeading = screen.getByRole('heading', { name: 'Getränke gesamt' });
    const totalGroup = totalHeading.closest('.beverage-group');
    expect(totalGroup).not.toBeNull();
    expect(totalGroup).toContainElement(teebeutel);

    // "Getränke gesamt" is the last subgroup and nothing follows it.
    const groups = beveragesSection.querySelectorAll('.beverage-group');
    expect(groups[groups.length - 1]).toBe(totalGroup);
    let sibling: Element | null = totalHeading.nextElementSibling;
    while (sibling && sibling.tagName !== 'H3') {
      sibling = sibling.nextElementSibling;
    }
    expect(sibling).toBeNull();
  });

  it('writes the beverage leaf on edit', () => {
    const plan = renderPlanning();
    const water = screen.getByRole('spinbutton', { name: 'Stilles Wasser (L/Person/Tag)' });
    fireEvent.change(water, { target: { value: '2' } });
    expect(plan.setBeverageValue).toHaveBeenCalledWith('stilles-wasser', 2);
    expect(water).toHaveValue(2);
  });

  it('steps beverages by 0.1 L, bottles and kg with stored-unit conversion (#11)', () => {
    const plan = renderPlanning();
    fireEvent.click(screen.getByRole('button', { name: 'Stilles Wasser (L/Person/Tag) erhöhen' }));
    expect(plan.setBeverageValue).toHaveBeenCalledWith('stilles-wasser', 1.6);

    fireEvent.click(screen.getByRole('button', { name: 'Wein (Flaschen à 0,7 L) erhöhen' }));
    expect(plan.setBeverageValue).toHaveBeenCalledWith('wein', 0.7);

    fireEvent.click(screen.getByRole('button', { name: 'Karotten (kg) erhöhen' }));
    expect(plan.setBeverageValue).toHaveBeenCalledWith('karotten', 500);
  });

  it('shows zero Non-Food defaults and person-day based toilet paper', () => {
    const plan = renderPlanning();
    expect(screen.getByRole('heading', { name: 'Non-Food' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Küchenpapier (Rollen)' })).toHaveValue(0);
    expect(screen.getByRole('spinbutton', { name: 'Toilettenpapier (Rollen)' })).toHaveValue(9);
    fireEvent.click(screen.getByRole('button', { name: 'Küchenpapier (Rollen) erhöhen' }));
    expect(plan.setSelection).toHaveBeenCalledWith('nonFood', 'kuechenpapier', 1);
  });
});

describe('statistics at the bottom', () => {
  it('renders Statistik inside the Übersicht card, before the Drinks section', () => {
    renderPlanning({ breakfast: { frueh3: 1 }, snacks: {}, dinners: {}, drinkRounds: {}, beverages: {}, nonFood: {} });
    const statsHeading = screen.getByRole('heading', { name: 'Statistik' });
    const drinksHeading = screen.getByRole('heading', { name: 'Drinks' });
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(statsHeading.compareDocumentPosition(drinksHeading) & follows).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Energie nach Quelle (kJ pro Person und Tag)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kosten nach Quelle' })).toBeInTheDocument();
    // Müsli mit Früchten brings Obst into the breakdown.
    expect(screen.getAllByText('Obst').length).toBeGreaterThan(0);
  });
});

describe('checks panel', () => {
  // 7 main breakfasts for 7 days: frueh2 (3) + frueh3 (3) + frueh6 Pfannkuchen (1, now a main); frueh4/frueh5 are add-ons.
  const fixtureLike: PlanSelections = {
    breakfast: { frueh2: 3, frueh3: 3, frueh4: 3, frueh5: 3, frueh6: 1 },
    snacks: { snack2: 1, snack3: 1, snack4: 1, snack5: 1, snack8: 1, snack9: 1 },
    dinners: { abend1: 1, abend3: 1, abend4: 1, abend7: 1, restaurantbesuch: 1 },
    drinkRounds: { 'gin-tonic': 4, 'cuba-libre': 4, 'aperol-spritz': 4 },
    beverages: {},
    nonFood: {},
  };

  it('shows German snack/dinner/water warnings for the fixture-like state', () => {
    renderPlanning(fixtureLike);
    expect(
      screen.getByRole('heading', { name: 'Übersicht' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/⚠️ 2 Hinweise offen/)).toBeInTheDocument();
    expect(
      screen.getByText(/Hinweise offen · [\d.,]+ kJ/),
    ).toBeInTheDocument();
    expect(screen.getByText('Zwischenmahlzeit und Gebäck: 6/7')).toBeInTheDocument();
    expect(screen.getByText('Abendessen: 5/7')).toBeInTheDocument();
    expect(screen.queryByText(/Alles plausibel/)).not.toBeInTheDocument();
    // Matching checks show green below the orange warnings.
    expect(screen.getByText('Hauptfrühstücke: 7/7')).toBeInTheDocument();
    expect(screen.queryByText(/Hauptfrühstücke: geplant/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Drinks: geplant/)).not.toBeInTheDocument();
  });

  it('shows matching checks in green when sums match', () => {
    renderPlanning({
      ...fixtureLike,
      snacks: { ...fixtureLike.snacks, snack1: 1 },
      dinners: { ...fixtureLike.dinners, abend2: 1, abend5: 1 },
      beverages: { 'stilles-wasser': 1.1, sprudelwasser: 0.5 },
    });
    expect(
      screen.getByRole('heading', { name: 'Übersicht' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/✓ Plausibel/)).toBeInTheDocument();
    expect(screen.getByText(/Plausibel · [\d.,]+ kJ/)).toBeInTheDocument();
    expect(screen.getByText('Zwischenmahlzeit und Gebäck: 7/7')).toBeInTheDocument();
    expect(screen.getByText(/Wasser: [\d,]+ L\/Person\/Tag/)).toBeInTheDocument();
    expect(screen.queryByText(/Snacks: geplant/)).not.toBeInTheDocument();
  });

  it('puts the disclosure on main categories and keeps subgroups plain', () => {
    renderPlanning();
    const breakfast = screen.getByText('Frühstück').closest('section');
    if (!breakfast) throw new Error('breakfast section missing');
    expect(breakfast.querySelector('details')).not.toHaveAttribute('open');
    expect(breakfast.querySelectorAll('.disclosure-toggle')).toHaveLength(1);
    expect(within(breakfast).getByText('Basic')).toBeInTheDocument();
    expect(within(breakfast).getByText('Hauptfrühstücke')).toBeInTheDocument();
    expect(within(breakfast).getByText('Extras')).toBeInTheDocument();

    const snacks = screen.getByText('Zwischenmahlzeit').closest('section');
    expect(snacks?.querySelector('details')).not.toHaveAttribute('open');
    expect(snacks?.querySelectorAll('.disclosure-toggle')).toHaveLength(1);
    const snackTitles = [
      ...(snacks?.querySelectorAll('.recipe-title') ?? []) as NodeListOf<HTMLElement>
    ].map((el) => el.textContent);
    expect(snackTitles).toContain('Brotzeit');
    // Gebäck is only listed in its own section, not in Zwischenmahlzeit.
    expect(snackTitles).not.toContain('Quarkbällchen');

    const snackItems = screen
      .getByRole('heading', { name: 'Snacks und Fingerfood' })
      .closest('section');
    expect(snackItems?.querySelector('details')).not.toHaveAttribute('open');
    const beverages = screen.getByRole('heading', { name: 'Getränke' }).closest('section');
    expect(beverages?.querySelector('details')).not.toHaveAttribute('open');
    const drinks = screen.getByRole('heading', { name: 'Drinks' }).closest('section');
    expect(drinks?.querySelector('details')).not.toHaveAttribute('open');
    const nonFood = screen.getByRole('heading', { name: 'Non-Food' }).closest('section');
    expect(nonFood?.querySelector('details')).not.toHaveAttribute('open');

    const categoryHeadings = Array.from(
      document.querySelectorAll('.planning > section h2'),
    ).map((heading) => heading.textContent?.trim());
    const expectedHeadings = [
      '🥣 Frühstück',
      '🥪 Zwischenmahlzeit',
      '🍽️ Abendessen',
      '🥐 Gebäck',
      '🍿 Snacks und Fingerfood',
      '🥤 Getränke',
      '🍹 Drinks',
      '🧻 Non-Food',
    ];
    expect(categoryHeadings).toEqual(expectedHeadings);
    expect(screen.queryByText(/Snacks und Kleinkram/)).not.toBeInTheDocument();
  });
});
