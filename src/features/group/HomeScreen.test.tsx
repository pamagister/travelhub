import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HomeScreen from './HomeScreen';
import { registerLocalGroup } from '../../storage/groupRegistry';

const VALID_ID = 'C'.repeat(43);
const OTHER_ID = 'D'.repeat(43);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('HomeScreen', () => {
  it('renders heading, placeholder sentence and both forms', () => {
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} />,
    );
    expect(
      screen.getByRole('heading', { name: 'TravelHub' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Die Planungsfunktionen für eure Reise folgen in Kürze.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Gruppenname')).toBeInTheDocument();
    expect(screen.getByLabelText('Link oder Gruppen-ID')).toBeInTheDocument();
  });

  it('shows the German error notice for an invalid link route', () => {
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} invalidLink />,
    );
    expect(
      screen.getByText('Der Link ist ungültig. Bitte prüfe die Gruppen-ID.'),
    ).toBeInTheDocument();
  });

  it('creates a group through the injected callback and opens it', async () => {
    const createGroup = vi.fn(async () => VALID_ID);
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={createGroup} onOpenGroup={onOpenGroup} />);

    fireEvent.change(screen.getByLabelText('Gruppenname'), {
      target: { value: 'Ostsee-Törn' },
    });
    fireEvent.change(screen.getByLabelText('Personen'), {
      target: { value: '9' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe erstellen' }));

    await waitFor(() => expect(onOpenGroup).toHaveBeenCalledWith(VALID_ID));
    expect(createGroup).toHaveBeenCalledWith({
      name: 'Ostsee-Törn',
      personen: 9,
      tage: 7,
      antialkoholiker: 0,
    });
  });

  it('rejects invalid join input with a German error', () => {
    const onOpenGroup = vi.fn();
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={onOpenGroup} />,
    );
    fireEvent.change(screen.getByLabelText('Link oder Gruppen-ID'), {
      target: { value: '#/g/too-short' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Beitreten' }));
    expect(
      screen.getByText('Dieser Link oder diese Gruppen-ID ist ungültig.'),
    ).toBeInTheDocument();
    expect(onOpenGroup).not.toHaveBeenCalled();
  });

  it('joins via a full link and navigates to the group', () => {
    const onOpenGroup = vi.fn();
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={onOpenGroup} />,
    );
    fireEvent.change(screen.getByLabelText('Link oder Gruppen-ID'), {
      target: {
        value: `https://pamagister.github.io/travelhub/#/g/${VALID_ID}`,
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Beitreten' }));
    expect(onOpenGroup).toHaveBeenCalledWith(VALID_ID);
  });

  it('lists local groups and removes them from this device', () => {
    registerLocalGroup(OTHER_ID, { name: 'Alte Gruppe' });
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} />,
    );
    expect(screen.getByText('Alte Gruppe')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Gruppe Alte Gruppe von diesem Gerät entfernen',
      }),
    );
    expect(screen.queryByText('Alte Gruppe')).not.toBeInTheDocument();
  });
});
