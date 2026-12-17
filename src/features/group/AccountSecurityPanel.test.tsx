import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AccountSecurityPanel from './AccountSecurityPanel';

interface MockUser {
  uid: string;
  email: string | null;
  isAnonymous: boolean;
}

const mocks = vi.hoisted(() => ({
  secureCurrentAccount: vi.fn(),
  requestPasswordReset: vi.fn(),
  currentUser: null as MockUser | null,
}));
vi.mock('../../services/auth', () => ({
  secureCurrentAccount: mocks.secureCurrentAccount,
  requestPasswordReset: mocks.requestPasswordReset,
  getFirebaseAuth: () => ({ currentUser: mocks.currentUser }),
}));

const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';

beforeEach(() => {
  mocks.secureCurrentAccount.mockReset();
  mocks.requestPasswordReset.mockReset();
  mocks.requestPasswordReset.mockResolvedValue(undefined);
  mocks.currentUser = { uid: 'anon-uid', email: null, isAnonymous: true };
});
afterEach(() => cleanup());

describe('AccountSecurityPanel access copy', () => {
  it('explains no username without email and loss without securing in the anonymous state', () => {
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.getByText(/Ein frei gewählter Nutzername ohne E-Mail ist nicht möglich/)).toBeInTheDocument();
    expect(screen.getByText(/ohne Absicherung geht der Zugang sonst verloren/)).toBeInTheDocument();
    expect(screen.getByText(/Ein Gruppenadmin kann deinen Zugang über die Geräte-ID unten wieder einer bestehenden Mitgliedschaft zuordnen/)).toBeInTheDocument();
  });

  it('describes the multi-device flow in the secured state', () => {
    mocks.currentUser = { uid: 'secured-uid', email: 'account@example.de', isAnonymous: false };
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.getByText(/Melde dich auf einem anderen Gerät mit derselben E-Mail-Adresse und demselben Passwort an/)).toBeInTheDocument();
    expect(screen.getByText(/öffne danach den Einladungslink der gewünschten Gruppe erneut/)).toBeInTheDocument();
    expect(screen.getByText(/deine bestehende Mitgliedschaft wird dann wiedergefunden/)).toBeInTheDocument();
    expect(screen.getByText(/Die Gruppenliste des ersten Geräts wird nicht übertragen/)).toBeInTheDocument();
    expect(screen.getByText(/die Anmeldung ersetzt auf dem zweiten Gerät den bisherigen anonymen Zugang/)).toBeInTheDocument();
    expect(screen.getByText(/Dein Passwort kannst du bei Bedarf per E-Mail zurücksetzen/)).toBeInTheDocument();
  });
});

describe('AccountSecurityPanel password reset', () => {
  it('requests a reset for the typed email in the anonymous state', async () => {
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith('person@example.de');
  });

  it('requests a reset for the signed-in account email in the secured state', async () => {
    mocks.currentUser = { uid: 'secured-uid', email: 'account@example.de', isAnonymous: false };
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.queryByLabelText(/E-Mail-Adresse/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith('account@example.de');
  });

  it('shows no reset button in the secured state without an account email', () => {
    mocks.currentUser = { uid: 'secured-uid', email: null, isAnonymous: false };
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.queryByRole('button', { name: 'Passwort vergessen?' })).not.toBeInTheDocument();
  });

  it('disables the reset button while the request is pending', async () => {
    let resolveReset: () => void = () => undefined;
    mocks.requestPasswordReset.mockImplementation(
      () => new Promise<void>((resolve) => { resolveReset = resolve; }),
    );
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(screen.getByRole('button', { name: /Reset wird gesendet/ })).toBeDisabled();
    resolveReset();
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passwort vergessen?' })).not.toBeDisabled();
  });

  it('does not call the auth service for an unplausible email', async () => {
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Bitte gib eine gültige E-Mail-Adresse ein.')).toBeInTheDocument();
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('keeps the neutral confirmation when Firebase reports no such user', async () => {
    mocks.requestPasswordReset.mockRejectedValue(Object.assign(new Error('not found'), { code: 'auth/user-not-found' }));
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
  });

  it('shows a generic retry text on rate limiting', async () => {
    mocks.requestPasswordReset.mockRejectedValue(Object.assign(new Error('slow down'), { code: 'auth/too-many-requests' }));
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Zu viele Versuche. Bitte versuche es später erneut.')).toBeInTheDocument();
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });

  it('clears the reset confirmation when the email changes', async () => {
    render(<AccountSecurityPanel />);
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'other@example.de' } });
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });
});
