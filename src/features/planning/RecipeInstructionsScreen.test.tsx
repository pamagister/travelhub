import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogRepository } from '../../data/catalog';
import {
  EMPTY_SELECTIONS,
  type PlanSelections,
} from '../../data/models';
import type { PlanRepository } from '../../data/repositories';
import RecipeInstructionsScreen from './RecipeInstructionsScreen';

const catalog = CatalogRepository.loadBundled();

function fakePlan(initial: PlanSelections) {
  const listeners = new Set<(s: PlanSelections) => void>();
  const repository: PlanRepository = {
    groupId: 'P'.repeat(43),
    subscribeSelections: (cb) => {
      listeners.add(cb);
      cb(initial);
      return () => {
        listeners.delete(cb);
      };
    },
    subscribePlan: () => () => {},
    setSelection: vi.fn(async () => {}),
    setBreakfastCount: vi.fn(async () => {}),
    setSnackCount: vi.fn(async () => {}),
    setDinnerCount: vi.fn(async () => {}),
    setDrinkRounds: vi.fn(async () => {}),
    setBeverageValue: vi.fn(async () => {}),
  };
  return repository;
}

afterEach(() => cleanup());

describe('RecipeInstructionsScreen (#9)', () => {
  it('shows only preselected recipes with ingredients and instructions', () => {
    render(
      <RecipeInstructionsScreen
        repositories={{
          plan: fakePlan({
            ...EMPTY_SELECTIONS,
            breakfast: { frueh1: 2 },
            dinners: { restaurantbesuch: 1 },
            drinkRounds: { 'gin-tonic': 3 },
          }),
        }}
        catalog={catalog}
      />,
    );

    expect(
      screen.queryByRole('heading', { name: /Rezept-Anleitungen/ }),
    ).not.toBeInTheDocument();
    // Selected: basic breakfast, restaurant pseudo-item, gin tonic.
    expect(screen.getByText(/Kaffee \(ggf\./)).toBeInTheDocument();
    expect(screen.getByText(/2× geplant/)).toBeInTheDocument();
    expect(screen.getAllByText(/Restaurantbesuch/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Gin Tonic|Gin Ton/)).toBeInTheDocument();
    expect(screen.getByText(/Zutaten für 4 Personen/).closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText(/Zutaten für 4 Personen/)).toBeInTheDocument();
    expect(screen.getByText(/Zutaten für 4 Trinker/)).toBeInTheDocument();
    // Not selected: other catalog recipes must not appear.
    expect(screen.queryByText(/Müsli mit Früchten/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Cuba Libre/)).not.toBeInTheDocument();
  });

  it('orders hint, emoji nutrition, ingredients, then preparation', () => {
    render(
      <RecipeInstructionsScreen
        repositories={{
          plan: fakePlan({ ...EMPTY_SELECTIONS, dinners: { abend11: 1 } }),
        }}
        catalog={catalog}
      />,
    );
    const hint = screen.getByText('Nudelauflauf mit Schinken-Sahne-Sauce');
    const nutrition = screen.getByText('🔥 4.537 kJ 🥚 42 g 🧈 59 g 🌾 94 g');
    const ingredients = screen.getByText(/Zutaten für 4 Personen/);
    const preparation = screen.getByRole('heading', { name: 'Zubereitung' });
    const firstStep = screen.getByText(/Ofen auf 210 Grad/);
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(hint.compareDocumentPosition(nutrition) & follows).toBeTruthy();
    expect(nutrition.compareDocumentPosition(ingredients) & follows).toBeTruthy();
    expect(ingredients.compareDocumentPosition(preparation) & follows).toBeTruthy();
    expect(preparation.compareDocumentPosition(firstStep) & follows).toBeTruthy();
    expect(screen.queryByText(/Energie pro Person/)).not.toBeInTheDocument();
  });

  it('shows unknown-quantity ingredients with their name only', () => {
    render(
      <RecipeInstructionsScreen
        repositories={{
          plan: fakePlan({ ...EMPTY_SELECTIONS, snacks: { snack4: 1 } }),
        }}
        catalog={catalog}
      />,
    );
    // Bruschetta carries Salz/Pfeffer/Basilikum with amount null.
    expect(screen.getByText('Salz')).toBeInTheDocument();
    expect(screen.getByText('Pfeffer')).toBeInTheDocument();
    expect(screen.getByText('Basilikum')).toBeInTheDocument();
    expect(screen.queryByText(/Salz:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pfeffer:/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Salz: 0');
    expect(document.body.textContent).not.toContain('nach Geschmack');
  });

  it('exempts individual recipes from the global disclosure toggle', () => {
    render(
      <RecipeInstructionsScreen
        repositories={{
          plan: fakePlan({ ...EMPTY_SELECTIONS, dinners: { abend11: 1 } }),
        }}
        catalog={catalog}
      />,
    );
    // The global toggle should open the main category tile only, not every recipe.
    expect(screen.getByRole('heading', { name: /Abendessen/ }).closest('details'))
      .not.toHaveClass('global-disclosure-exempt');
    expect(screen.getByText('Nudelauflauf mit Schinken-Sahne-Sauce').closest('details'))
      .toHaveClass('recipe-detail', 'global-disclosure-exempt');
  });

  it('shows the empty hint when nothing is selected', () => {
    render(
      <RecipeInstructionsScreen
        repositories={{ plan: fakePlan(EMPTY_SELECTIONS) }}
        catalog={catalog}
      />,
    );
    expect(
      screen.getByText('Noch keine Gerichte ausgewählt.'),
    ).toBeInTheDocument();
  });
});
