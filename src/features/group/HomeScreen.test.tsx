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
      screen.getByText(/Gesamtüberblick: alle Reisen und Gruppen/),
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

  it('imports a group JSON file, registers it locally and opens it (P6-W02)', async () => {
    const imported = { groupId: OTHER_ID, name: 'Importierte Gruppe' };
    const importGroup = vi.fn(async (_input: unknown) => imported);
    const onOpenGroup = vi.fn();
    render(
      <HomeScreen
        createGroup={vi.fn()}
        importGroup={importGroup}
        onOpenGroup={onOpenGroup}
      />,
    );

    const envelope = {
      format: 'travelhub-group',
      version: 1,
      exportedAt: '2026-12-11T00:00:00.000Z',
      group: {
        info: { name: 'Importierte Gruppe', schemaVersion: 1, createdAt: 1, updatedAt: 1 },
        params: { personen: 2, tage: 3, antialkoholiker: 0 },
      },
    };
    const file = new File([JSON.stringify(envelope)], 'gruppe.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('TravelHub-JSON-Datei'), {
      target: { files: [file] },
    });

    await waitFor(() => expect(importGroup).toHaveBeenCalled());
    expect(importGroup.mock.calls[0][0]).toEqual(envelope);
    await waitFor(() => expect(onOpenGroup).toHaveBeenCalledWith(OTHER_ID));
    expect(screen.getByLabelText('TravelHub-JSON-Datei')).toHaveAttribute(
      'accept',
      '.json,application/json',
    );
  });

  it('shows the German file error for an unreadable/invalid file (P6-W02)', async () => {
    const onOpenGroup = vi.fn();
    render(
      <HomeScreen
        createGroup={vi.fn()}
        importGroup={vi.fn(async () => ({ groupId: OTHER_ID, name: 'X' }))}
        onOpenGroup={onOpenGroup}
      />,
    );
    const file = new File(['not json'], 'kaputt.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('TravelHub-JSON-Datei'), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText(
        'Datei konnte nicht gelesen werden. Bitte eine gültige TravelHub-JSON-Datei wählen.',
      ),
    ).toBeInTheDocument();
    expect(onOpenGroup).not.toHaveBeenCalled();
  });

  it('shows the German file error when the import itself rejects', async () => {
    const importGroup = vi.fn(async () => {
      throw new Error('invalid envelope');
    });
    const onOpenGroup = vi.fn();
    render(
      <HomeScreen
        createGroup={vi.fn()}
        importGroup={importGroup}
        onOpenGroup={onOpenGroup}
      />,
    );
    const file = new File(['{"format":"nope"}'], 'fremd.json', {
      type: 'application/json',
    });
    fireEvent.change(screen.getByLabelText('TravelHub-JSON-Datei'), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText(/Datei konnte nicht gelesen werden/),
    ).toBeInTheDocument();
    expect(onOpenGroup).not.toHaveBeenCalled();
  });

  it('lists local groups in the Gesamtüberblick and removes them only after confirmation (#9)', () => {
    registerLocalGroup(OTHER_ID, { name: 'Alte Gruppe' });
    render(
      <HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} />,
    );
    expect(
      screen.getByRole('heading', {
        name: 'Gesamtüberblick – Meine Reisen und Gruppen',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alte Gruppe')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Gruppe Alte Gruppe von diesem Gerät entfernen',
      }),
    );
    // Confirmation first: the entry is still listed.
    expect(screen.getByText(/wirklich von diesem Gerät entfernen/)).toBeInTheDocument();
    expect(screen.getByText('Alte Gruppe')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ja, entfernen' }));
    expect(screen.queryByText('Alte Gruppe')).not.toBeInTheDocument();
  });
});
