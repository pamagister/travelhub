import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomeScreen from './HomeScreen';
import type { GroupInfo, Unsubscribe } from '../../data/models';
import { registerLocalGroup } from '../../storage/groupRegistry';

const { requestPasswordResetMock } = vi.hoisted(() => ({
  requestPasswordResetMock: vi.fn(),
}));
vi.mock('../../services/auth', () => ({
  requestPasswordReset: requestPasswordResetMock,
}));

const VALID_ID = 'C'.repeat(43);
const OTHER_ID = 'D'.repeat(43);
const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';

beforeEach(() => {
  localStorage.clear();
  requestPasswordResetMock.mockReset();
  requestPasswordResetMock.mockResolvedValue(undefined);
});
afterEach(() => cleanup());

describe('HomeScreen', () => {
  it('renders the landing page and keeps group creation behind a single action', () => {
    render(<HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} />);
    expect(screen.getAllByText('TravelHub').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Meine Gruppen auf diesem Gerät' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Neue Gruppe erstellen/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Gruppenname')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entfernen/ })).not.toBeInTheDocument();
  });

  it('shows a copyable device ID in account recovery before joining a group', () => {
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => 'firebase-uid-123')}
        deviceId="firebase-uid-123"
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    expect(screen.getByText('firebase-uid-123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Geräte-ID kopieren' })).toBeInTheDocument();
    expect(screen.getByText(/Nach der Anmeldung öffnest du die gewünschte Gruppe über ihren Einladungslink erneut/)).toBeInTheDocument();
    expect(screen.getByText(/Die Gruppenliste dieses Geräts bleibt dabei unverändert/)).toBeInTheDocument();
  });

  it('requests a password reset for the typed email and shows the neutral confirmation', async () => {
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: '  person@example.de  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(requestPasswordResetMock).toHaveBeenCalledWith('person@example.de');
  });

  it('disables the reset button while the request is pending', async () => {
    let resolveReset: () => void = () => undefined;
    requestPasswordResetMock.mockImplementation(
      () => new Promise<void>((resolve) => { resolveReset = resolve; }),
    );
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(screen.getByRole('button', { name: /Reset wird gesendet/ })).toBeDisabled();
    resolveReset();
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passwort vergessen?' })).not.toBeDisabled();
  });

  it('does not call the auth service for an unplausible email', async () => {
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Bitte gib eine gültige E-Mail-Adresse ein.')).toBeInTheDocument();
    expect(requestPasswordResetMock).not.toHaveBeenCalled();
  });

  it('keeps the neutral confirmation when Firebase reports no such user', async () => {
    requestPasswordResetMock.mockRejectedValue(Object.assign(new Error('not found'), { code: 'auth/user-not-found' }));
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
  });

  it('shows a generic retry text on rate limiting without confirming the address', async () => {
    requestPasswordResetMock.mockRejectedValue(Object.assign(new Error('slow down'), { code: 'auth/too-many-requests' }));
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Zu viele Versuche. Bitte versuche es später erneut.')).toBeInTheDocument();
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });

  it('clears the reset confirmation when the email changes', async () => {
    render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={vi.fn()}
        restoreAccount={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByText('Abgesicherten Zugang wiederherstellen'));
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), { target: { value: 'other@example.de' } });
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the German error notice for an invalid link route', () => {
    render(<HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} invalidLink />);
    expect(screen.getByText('Der Link ist ungültig. Bitte prüfe die Gruppen-ID.')).toBeInTheDocument();
  });

  it('creates a group from the follow-up dialog and opens it', async () => {
    const createGroup = vi.fn(async () => VALID_ID);
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={createGroup} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getByRole('button', { name: /Neue Gruppe erstellen/ }));
    fireEvent.change(screen.getByLabelText('Gruppenname'), { target: { value: 'Ostsee-Törn' } });
    fireEvent.change(screen.getByLabelText('Personen'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe erstellen' }));
    await waitFor(() => expect(onOpenGroup).toHaveBeenCalledWith(VALID_ID));
    expect(createGroup).toHaveBeenCalledWith({ name: 'Ostsee-Törn', personen: 9, tage: 7, antialkoholiker: 0 });
  });

  it('sends an optional trimmed group description when creating a group', async () => {
    const createGroup = vi.fn(async () => VALID_ID);
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={createGroup} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getByRole('button', { name: /Neue Gruppe erstellen/ }));
    fireEvent.change(screen.getByLabelText('Gruppenname'), { target: { value: 'Ostsee-Törn' } });
    fireEvent.change(screen.getByLabelText('Personen'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Gruppenbeschreibung (optional)'), { target: { value: '  Zwei Tage an der Ostsee  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe erstellen' }));
    await waitFor(() => expect(onOpenGroup).toHaveBeenCalledWith(VALID_ID));
    expect(createGroup).toHaveBeenCalledWith({
      name: 'Ostsee-Törn',
      description: 'Zwei Tage an der Ostsee',
      personen: 9,
      tage: 7,
      antialkoholiker: 0,
    });
  });

  it('joins via a full link from the expandable join area', () => {
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={vi.fn()} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getByText('Gruppe beitreten'));
    fireEvent.change(screen.getByLabelText('Einladungslink oder Gruppen-ID'), {
      target: { value: `https://pamagister.github.io/travelhub/#/g/${VALID_ID}` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Beitreten' }));
    expect(onOpenGroup).toHaveBeenCalledWith(VALID_ID);
  });

  it('imports a group JSON file from the expandable import area', async () => {
    const imported = { groupId: OTHER_ID, name: 'Importierte Gruppe' };
    const importGroup = vi.fn(async () => imported);
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={vi.fn()} importGroup={importGroup} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getByText('Gruppe importieren'));
    const envelope = {
      format: 'travelhub-group', version: 1, exportedAt: '2026-12-11T00:00:00.000Z',
      group: { info: { name: 'Importierte Gruppe', schemaVersion: 1, createdAt: 1, updatedAt: 1 }, params: { personen: 2, tage: 3, antialkoholiker: 0 } },
    };
    const file = new File([JSON.stringify(envelope)], 'gruppe.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('TravelHub-JSON-Datei'), { target: { files: [file] } });
    await waitFor(() => expect(importGroup).toHaveBeenCalled());
    await waitFor(() => expect(onOpenGroup).toHaveBeenCalledWith(OTHER_ID));
  });

  it('shows a useful error for invalid import data', async () => {
    const onOpenGroup = vi.fn();
    render(<HomeScreen createGroup={vi.fn()} importGroup={vi.fn(async () => ({ groupId: OTHER_ID, name: 'X' }))} onOpenGroup={onOpenGroup} />);
    fireEvent.click(screen.getByText('Gruppe importieren'));
    const file = new File(['not json'], 'kaputt.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('TravelHub-JSON-Datei'), { target: { files: [file] } });
    expect(await screen.findByText(/Datei konnte nicht gelesen werden/)).toBeInTheDocument();
    expect(onOpenGroup).not.toHaveBeenCalled();
  });

  it('shows each local group as one button without a removal action', () => {
    registerLocalGroup(OTHER_ID, { name: 'Alte Gruppe' });
    render(<HomeScreen createGroup={vi.fn()} onOpenGroup={vi.fn()} />);
    const groupButton = screen.getByRole('button', { name: 'Alte Gruppe' });
    expect(groupButton).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entfernen/ })).not.toBeInTheDocument();
    expect(within(groupButton).getByText('Alte Gruppe')).toBeInTheDocument();
  });

  it('moves archived groups to the tile below joining and keeps them openable', async () => {
    registerLocalGroup(OTHER_ID, { name: 'Alte Gruppe' });
    const onOpenGroup = vi.fn();
    const subscribeGroupInfo = vi.fn((
      _groupId: string,
      callback: (info: GroupInfo | null) => void,
    ): Unsubscribe => {
      callback({
        name: 'Alte Gruppe',
        archived: true,
        schemaVersion: 1,
        createdAt: 1,
        updatedAt: 2,
      });
      return () => {};
    });
    const { container } = render(
      <HomeScreen
        createGroup={vi.fn()}
        onOpenGroup={onOpenGroup}
        deviceId="authenticated-user"
        subscribeGroupInfo={subscribeGroupInfo}
      />,
    );

    await waitFor(() => expect(container.querySelector('.group-card')).toBeNull());
    const archivedTile = screen.getByText('Archivierte Gruppen');
    const archivedDetails = archivedTile.closest('details');
    expect(archivedDetails).toBeInTheDocument();
    fireEvent.click(archivedTile);
    fireEvent.click(within(archivedDetails as HTMLElement).getByRole('button', { name: 'Alte Gruppe' }));
    expect(onOpenGroup).toHaveBeenCalledWith(OTHER_ID);
  });
});
