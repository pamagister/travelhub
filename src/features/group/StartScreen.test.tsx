import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CatalogRepository } from '../../data/catalog';
import type {
  BringItem,
  SurveyResponses,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import StartScreen from './StartScreen';

const catalog = CatalogRepository.loadBundled();

function createSurveyRepo(initial: SurveyResponses) {
  return {
    groupId: 'group-1',
    subscribeSurvey: (callback: (responses: SurveyResponses) => void) => {
      callback(initial);
      return () => {};
    },
    setDiet: vi.fn(),
    setBeveragePreference: vi.fn(),
    setDishVote: vi.fn(),
    setDietaryFlag: vi.fn(),
  };
}

function createBringItemsRepo(initial: Record<string, BringItem>) {
  return {
    groupId: 'group-1',
    subscribeBringItems: (callback: (items: Record<string, BringItem>) => void) => {
      callback(initial);
      return () => {};
    },
  };
}

const noopSubscribe = () => () => {};

function createRepositories(
  survey: SurveyResponses,
  bringItems: Record<string, BringItem>,
): GroupRepositories {
  return {
    plan: { subscribeSelections: noopSubscribe },
    survey: createSurveyRepo(survey),
    bringItems: createBringItemsRepo(bringItems),
    shoppingState: { subscribeShoppingState: noopSubscribe },
    shoppingOverrides: { subscribeShoppingOverrides: noopSubscribe },
    manualItems: { subscribeManualItems: noopSubscribe },
    expenses: {
      subscribeExpenses: noopSubscribe,
      subscribeSettlements: noopSubscribe,
    },
  } as unknown as GroupRepositories;
}

describe('StartScreen Abstimmung tile', () => {
  it('counts only eligible persons and shows the survey overview line', () => {
    const survey: SurveyResponses = {
      'member-1': { diet: 'all', beverages: { bier: 'much' } },
      'member-2': { diet: 'vegan', beverages: { bier: 'little' } },
      // Unclaimed guest alias: must not become a third respondent even
      // though it has answers.
      'guest-alias': { diet: 'vegetarian', beverages: { bier: 'much' } },
    };
    const bringItems: Record<string, BringItem> = {
      packed: {
        id: 'packed',
        name: 'Powerbank',
        requiredQuantity: 2,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 1,
        assignments: {
          'member-1': { memberId: 'member-1', quantity: 1 },
          'member-2': { memberId: 'member-2', quantity: 1 },
        },
      },
      open: {
        id: 'open',
        name: 'Geschirrtücher',
        requiredQuantity: 1,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 2,
        assignments: {},
      },
    };

    render(
      <StartScreen
        repositories={createRepositories(survey, bringItems)}
        catalog={catalog}
        params={{ personen: 4, tage: 1, antialkoholiker: 0 }}
        memberId="member-1"
        // All three records exist, but only two are real persons.
        memberCount={3}
        eligibleMemberIds={['member-1', 'member-2']}
        onOpenSection={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        '1/2 eingepackt · 2/2 Antworten · Ernährung ✓',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Als Nächstes')).not.toBeInTheDocument();
  });
});