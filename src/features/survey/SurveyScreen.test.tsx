import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { CatalogRepository } from '../../data/catalog';
import type { BringItem, SurveyResponses } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import {
  getSurveyDishOptions,
  getSurveyBeverageOptions,
  type SurveyDishOption,
} from './surveyOptions';
import SurveyScreen from './SurveyScreen';

const catalog = CatalogRepository.loadBundled();
afterEach(cleanup);

function openSurveyPanel(title: string): void {
  const heading = screen.getByText(title);
  const summary = heading.closest('summary');
  if (summary) fireEvent.click(summary);
}

function uniqueDinner(): SurveyDishOption {
  const dishes = getSurveyDishOptions(catalog);
  return dishes.find(
    (dish) =>
      dish.group === 'dinner' &&
      dishes.filter((option) => option.title === dish.title).length === 1,
  )!;
}
type SurveyRepo = Pick<GroupRepositories, 'survey'>['survey'];
type BringItemsRepo = Pick<GroupRepositories['bringItems'], 'subscribeBringItems'>;

function createSurveyRepo(initial: SurveyResponses = {}) {
  let state: SurveyResponses = initial;
  const listeners = new Set<(responses: SurveyResponses) => void>();
  const emit = () => {
    // New reference: React must re-render even though the fake mutated state.
    const snapshot = JSON.parse(JSON.stringify(state)) as SurveyResponses;
    listeners.forEach((listener) => listener(snapshot));
  };
  const ensure = (memberId: string) => {
    if (!state[memberId]) {
      state[memberId] = {};
    }
    return state[memberId];
  };

  const repo = {
    groupId: 'group-1',
    subscribeSurvey: (callback: (responses: SurveyResponses) => void) => {
      callback(state);
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    setDiet: vi.fn(async (memberId: string, diet: 'all' | 'vegetarian' | 'vegan' | null) => {
      const own = ensure(memberId);
      if (diet === null) delete own.diet;
      else own.diet = diet;
      emit();
    }),
    setBeveragePreference: vi.fn(
      async (
        memberId: string,
        key: string,
        preference: 'little' | 'medium' | 'much' | null,
      ) => {
        const own = ensure(memberId);
        own.beverages ??= {};
        if (preference === null) delete own.beverages[key];
        else own.beverages[key] = preference;
        emit();
      },
    ),
    setDishVote: vi.fn(
      async (
        memberId: string,
        recipeId: string,
        vote: 'prefer' | 'veto' | null,
      ) => {
        const own = ensure(memberId);
        own.dishVotes ??= {};
        if (vote === null) delete own.dishVotes[recipeId];
        else own.dishVotes[recipeId] = vote;
        emit();
      },
    ),
    setDietaryFlag: vi.fn(
      async (
        memberId: string,
        flag: 'nutAllergy' | 'lactoseFree' | 'glutenFree',
        value: boolean,
      ) => {
        const own = ensure(memberId);
        own.dietaryFlags ??= {};
        if (value) own.dietaryFlags[flag] = true;
        else delete own.dietaryFlags[flag];
        emit();
      },
    ),
  };

  return { repo: repo as unknown as SurveyRepo, calls: repo };
}

function createSilentSurveyRepo() {
  let callback: ((responses: SurveyResponses) => void) | null = null;
  const repo = {
    groupId: 'group-1',
    subscribeSurvey: (callback_: (responses: SurveyResponses) => void) => {
      callback = callback_;
      return () => {
        callback = null;
      };
    },
    setDiet: vi.fn(),
    setBeveragePreference: vi.fn(),
    setDishVote: vi.fn(),
    setDietaryFlag: vi.fn(),
  };
  return {
    repo: repo as unknown as SurveyRepo,
    emit: (responses: SurveyResponses) => callback?.(responses),
  };
}

function createBringItemsRepo(initial: Record<string, BringItem> = {}): BringItemsRepo {
  return {
    subscribeBringItems: (callback) => {
      callback(initial);
      return () => {};
    },
  };
}

describe('SurveyScreen', () => {
  it('shows personal progress separately and starts all answer panels collapsed', () => {
    const { repo } = createSurveyRepo();
    const { container } = render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    const ownPanel = screen.getByRole('heading', { name: 'Übersicht' }).closest('details');
    expect(ownPanel?.tagName).toBe('DETAILS');
    if (!ownPanel) throw new Error('Übersicht panel missing');
    expect(
      within(ownPanel).getByText(/0\/0 eingepackt · 0\/1 Antworten · Ernährung offen/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    const answerPanels = container.querySelectorAll(
      '.survey-screen > details.category-section',
    );
    expect(answerPanels).toHaveLength(3);
    answerPanels.forEach((panel) => expect(panel).not.toHaveAttribute('open'));
  });

  it('shows a compact count of packed bring-list items in the overview', () => {
    const { repo } = createSurveyRepo();
    const items: Record<string, BringItem> = {
      packed: {
        id: 'packed',
        name: 'Powerbank',
        requiredQuantity: 1,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 1,
        assignments: { 'member-1': { memberId: 'member-1', quantity: 1 } },
      },
      open: {
        id: 'open',
        name: 'Geschirrtücher',
        requiredQuantity: 3,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 2,
        assignments: { 'member-1': { memberId: 'member-1', quantity: 1 } },
      },
      hidden: {
        id: 'hidden',
        name: 'Ausgeblendet',
        requiredQuantity: 1,
        unit: 'Stück',
        active: false,
        createdBy: 'member-1',
        createdAt: 3,
        assignments: {},
      },
    };
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo(items) }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    expect(screen.getByText(/1\/2 eingepackt · 0\/1 Antworten/)).toBeInTheDocument();
  });

  it('counts only eligible members and labels drinks as gewählt', () => {
    const { repo } = createSurveyRepo({
      'member-1': { diet: 'all', beverages: { bier: 'much' } },
      'member-2': {},
      // Unclaimed guest alias: must not count as a third person,
      // even though it has answers (e.g. stale from an earlier claim).
      'guest-alias': { diet: 'vegan', beverages: { bier: 'much' } },
    });
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={3}
        eligibleMemberIds={['member-1', 'member-2']}
        onWriteError={() => {}}
      />,
    );

    // One of two persons answered — the guest is excluded, so the
    // counter does not jump to 2/3 because of the alias.
    expect(
      screen.getByText(/0\/0 eingepackt · 1\/2 Antworten · Ernährung ✓/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Ernährung: alles · Gerichte: 0 bewertet/),
    ).toBeInTheDocument();
    // Getränke werden nur in der Getränke-Kachel gezählt, nicht in
    // der Übersicht (kein "beantwortet"-Akkumulator für Pflichtfragen).
    expect(screen.getByText('1 von 16 gewählt')).toBeInTheDocument();
    expect(
      screen.queryByText(/Getränke: 1 von 16 gewählt/),
    ).not.toBeInTheDocument();
  });

  it('starts neutral per dish, writes a favourite and clears it on re-tap', async () => {
    const { repo, calls } = createSurveyRepo();
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={2}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Gerichte');
    const dish = uniqueDinner();
    const group = screen.getByRole('group', {
      name: `${dish.title}: Abstimmung`,
    });
    const neutral = within(group).getByRole('button', {
      name: `${dish.title}: Neutral`,
    });
    const favorit = within(group).getByRole('button', {
      name: `${dish.title}: Super`,
    });
    expect(neutral).toHaveAttribute('aria-pressed', 'true');
    expect(favorit).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(favorit);
    await waitFor(() =>
      expect(calls.setDishVote).toHaveBeenCalledWith(
        'member-1',
        dish.id,
        'prefer',
      ),
    );
    await waitFor(() =>
      expect(
        within(group).getByRole('button', { name: `${dish.title}: Super` }),
      ).toHaveAttribute('aria-pressed', 'true'),
    );

    fireEvent.click(favorit);
    await waitFor(() =>
      expect(calls.setDishVote).toHaveBeenLastCalledWith(
        'member-1',
        dish.id,
        null,
      ),
    );
    await waitFor(() =>
      expect(
        within(group).getByRole('button', { name: `${dish.title}: Neutral` }),
      ).toHaveAttribute('aria-pressed', 'true'),
    );
  });

  it('keeps diet toggles mutually exclusive and re-tap clears', async () => {
    const { repo, calls } = createSurveyRepo();
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Ernährung');
    expect(screen.getByRole('button', { name: 'Alles' })).not.toHaveClass(
      'is-selected',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Alles' }));
    await waitFor(() => expect(calls.setDiet).toHaveBeenCalledWith('member-1', 'all'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Alles' })).toHaveClass(
        'is-selected',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vegan' }));
    await waitFor(() =>
      expect(calls.setDiet).toHaveBeenCalledWith('member-1', 'vegan'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vegetarisch' }));
    await waitFor(() =>
      expect(calls.setDiet).toHaveBeenLastCalledWith(
        'member-1',
        'vegetarian',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Vegetarisch' }));
    await waitFor(() =>
      expect(calls.setDiet).toHaveBeenLastCalledWith('member-1', null),
    );
  });

  it('restores the saved diet choice as the active toggle', async () => {
    const { repo } = createSurveyRepo({ 'member-1': { diet: 'vegan' } });
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Ernährung');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Vegan' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(screen.getByRole('button', { name: 'Vegan' })).toHaveClass(
      'is-selected',
    );
    expect(
      screen.getByRole('button', { name: 'Vegetarisch' }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('toggles optional dietary flags and restores saved ones', async () => {
    const { repo, calls } = createSurveyRepo({
      'member-1': { diet: 'all', dietaryFlags: { nutAllergy: true, glutenFree: true } },
    });
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Ernährung');
    expect(screen.getByRole('button', { name: /Nussallergie/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByRole('button', { name: /Glutenfrei/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: /Laktosefrei/ }),
    ).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Laktosefrei/ }));
    await waitFor(() =>
      expect(calls.setDietaryFlag).toHaveBeenCalledWith(
        'member-1',
        'lactoseFree',
        true,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Nussallergie/ }));
    await waitFor(() =>
      expect(calls.setDietaryFlag).toHaveBeenLastCalledWith(
        'member-1',
        'nutAllergy',
        false,
      ),
    );
  });

  it('stores a wenig beverage preference and clears it on re-tap', async () => {
    const { repo, calls } = createSurveyRepo();
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Getränke');
    const beer = getSurveyBeverageOptions(catalog).find(
      (option) => option.group === 'bier',
    )!;
    const weinig = screen.getByRole('button', {
      name: `${beer.label}: Wenig`,
    });
    fireEvent.click(weinig);
    await waitFor(() =>
      expect(calls.setBeveragePreference).toHaveBeenCalledWith(
        'member-1',
        beer.key,
        'little',
      ),
    );
    await waitFor(() => expect(weinig).toHaveAttribute('aria-pressed', 'true'));

    // Re-tapping returns to the unselected default (weight 0).
    fireEvent.click(weinig);
    await waitFor(() =>
      expect(calls.setBeveragePreference).toHaveBeenLastCalledWith(
        'member-1',
        beer.key,
        null,
      ),
    );
    await waitFor(() =>
      expect(weinig).toHaveAttribute('aria-pressed', 'false'),
    );
  });

  it('starts beverages unselected and stores mittel/viel preferences', async () => {
    const { repo, calls } = createSurveyRepo();
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Getränke');
    const beer = getSurveyBeverageOptions(catalog).find(
      (option) => option.group === 'bier',
    )!;
    const group = screen.getByRole('group', {
      name: `${beer.label}: Getränkepräferenz`,
    });
    for (const label of ['Wenig', 'Mittel', 'Viel']) {
      expect(
        within(group).getByRole('button', { name: `${beer.label}: ${label}` }),
      ).toHaveAttribute('aria-pressed', 'false');
    }

    fireEvent.click(
      within(group).getByRole('button', { name: `${beer.label}: Mittel` }),
    );
    await waitFor(() =>
      expect(calls.setBeveragePreference).toHaveBeenCalledWith(
        'member-1',
        beer.key,
        'medium',
      ),
    );

    fireEvent.click(
      within(group).getByRole('button', { name: `${beer.label}: Viel` }),
    );
    await waitFor(() =>
      expect(calls.setBeveragePreference).toHaveBeenLastCalledWith(
        'member-1',
        beer.key,
        'much',
      ),
    );
  });

  it('keeps controls disabled until the first snapshot arrives', async () => {
    const silent = createSilentSurveyRepo();
    render(
      <SurveyScreen
        repositories={{ survey: silent.repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Ernährung');
    expect(screen.getByRole('button', { name: 'Alles' })).toBeDisabled();

    act(() => silent.emit({}));
    expect(screen.getByRole('button', { name: 'Alles' })).toBeEnabled();
  });

  it('surfaces write errors through onWriteError', async () => {
    const { repo } = createSurveyRepo();
    const failing = {
      ...repo,
      setBeveragePreference: vi.fn(async () => {
        throw new Error('denied');
      }),
    };
    const onWriteError = vi.fn();
    render(
      <SurveyScreen
        repositories={{
          survey: failing as unknown as SurveyRepo,
          bringItems: createBringItemsRepo(),
        }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={onWriteError}
      />,
    );

    openSurveyPanel('Getränke');
    const beer = getSurveyBeverageOptions(catalog).find(
      (option) => option.group === 'bier',
    )!;
    fireEvent.click(
      screen.getByRole('button', { name: `${beer.label}: Wenig` }),
    );
    await waitFor(() => expect(onWriteError).toHaveBeenCalled());
  });

  it('filters dishes and resets only own dish votes after confirmation', async () => {
    const dish = uniqueDinner();
    const { repo, calls } = createSurveyRepo({
      'member-1': { dishVotes: { [dish.id]: 'veto' } },
    });
    render(
      <SurveyScreen
        repositories={{ survey: repo, bringItems: createBringItemsRepo() }}
        catalog={catalog}
        memberId="member-1"
        memberCount={1}
        onWriteError={() => {}}
      />,
    );

    openSurveyPanel('Gerichte');
    expect(screen.getByRole('button', { name: 'Alle' })).toHaveClass(
      'is-selected',
    );
    expect(screen.getByRole('button', { name: 'Nur Vetos' })).not.toHaveClass(
      'is-selected',
    );
    const group = screen.getByRole('group', {
      name: `${dish.title}: Abstimmung`,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Nur Favoriten' }));
    expect(screen.getByText('Keine Gerichte gefunden.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Nur Vetos' }));
    expect(
      within(group).getByRole('button', { name: `${dish.title}: Veto` }),
    ).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(
      screen.getByRole('button', { name: 'Eigene Abstimmung zurücksetzen' }),
    );
    expect(
      screen.getByText(/Alle deine Favoriten und Vetos werden gelöscht/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Zurücksetzen bestätigen' }),
    );
    await waitFor(() =>
      expect(calls.setDishVote).toHaveBeenCalledWith(
        'member-1',
        dish.id,
        null,
      ),
    );
  });
});