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
  removeEmailSecurity: vi.fn(),
  currentUser: null as MockUser | null,
}));
vi.mock('../../services/auth', () => ({
  secureCurrentAccount: mocks.secureCurrentAccount,
  requestPasswordReset: mocks.requestPasswordReset,
  removeEmailSecurity: mocks.removeEmailSecurity,
  getFirebaseAuth: () => ({ currentUser: mocks.currentUser }),
}));

const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';

const renderPanel = () =>
  render(
    <AccountSecurityPanel
      displayName=""
      onDisplayNameChange={vi.fn()}
      onSaveDisplayName={vi.fn(async () => undefined)}
      showNamePrompt={false}
    />,
  );

beforeEach(() => {
  mocks.secureCurrentAccount.mockReset();
  mocks.requestPasswordReset.mockReset();
  mocks.removeEmailSecurity.mockReset();
  mocks.removeEmailSecurity.mockResolvedValue({ uid: 'anon-uid', email: null, isAnonymous: true });
  mocks.requestPasswordReset.mockResolvedValue(undefined);
  mocks.currentUser = { uid: 'anon-uid', email: null, isAnonymous: true };
});
afterEach(() => cleanup());

describe('AccountSecurityPanel access copy', () => {
  it('shows the securing form without the long explanation (moved to section help)', () => {
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.getByLabelText(/E-Mail-Adresse/)).toBeInTheDocument();
    expect(screen.queryByText(/Ein frei gewählter Nutzername ohne E-Mail ist nicht möglich/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ohne Absicherung geht der Zugang sonst verloren/)).not.toBeInTheDocument();
  });

  it('shows the secured state without the multi-device explanation (moved to section help)', () => {
    mocks.currentUser = { uid: 'secured-uid', email: 'account@example.de', isAnonymous: false };
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.getByText(/Dein Zugang ist abgesichert\./)).toBeInTheDocument();
    expect(screen.queryByText(/Melde dich auf einem anderen Gerät mit derselben E-Mail-Adresse/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passwort vergessen?' })).toBeInTheDocument();
  });
});

describe('AccountSecurityPanel password confirmation', () => {
  it('requires a matching password confirmation', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'geheim123' } });
    fireEvent.change(screen.getByLabelText('Passwort wiederholen'), { target: { value: 'anderes123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zugang absichern' }));
    expect(await screen.findByText('Die Passwörter stimmen nicht überein.')).toBeInTheDocument();
    expect(mocks.secureCurrentAccount).not.toHaveBeenCalled();
  });

  it('secures the account when both passwords match', async () => {
    mocks.secureCurrentAccount.mockResolvedValue(undefined);
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'geheim123' } });
    fireEvent.change(screen.getByLabelText('Passwort wiederholen'), { target: { value: 'geheim123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zugang absichern' }));
    expect(await screen.findByText('Zugang abgesichert. Deine Gruppenidentität bleibt unverändert.')).toBeInTheDocument();
    expect(mocks.secureCurrentAccount).toHaveBeenCalledWith('person@example.de', 'geheim123');
  });
});

describe('AccountSecurityPanel password reset', () => {
  it('requests a reset for the typed email in the anonymous state', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith('person@example.de');
  });

  it('requests a reset for the signed-in account email in the secured state', async () => {
    mocks.currentUser = { uid: 'secured-uid', email: 'account@example.de', isAnonymous: false };
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.queryByLabelText(/E-Mail-Adresse/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith('account@example.de');
  });

  it('shows no reset button in the secured state without an account email', () => {
    mocks.currentUser = { uid: 'secured-uid', email: null, isAnonymous: false };
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    expect(screen.queryByRole('button', { name: 'Passwort vergessen?' })).not.toBeInTheDocument();
  });

  it('disables the reset button while the request is pending', async () => {
    let resolveReset: () => void = () => undefined;
    mocks.requestPasswordReset.mockImplementation(
      () => new Promise<void>((resolve) => { resolveReset = resolve; }),
    );
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(screen.getByRole('button', { name: /Reset wird gesendet/ })).toBeDisabled();
    resolveReset();
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passwort vergessen?' })).not.toBeDisabled();
  });

  it('does not call the auth service for an unplausible email', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Bitte gib eine gültige E-Mail-Adresse ein.')).toBeInTheDocument();
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('keeps the neutral confirmation when Firebase reports no such user', async () => {
    mocks.requestPasswordReset.mockRejectedValue(Object.assign(new Error('not found'), { code: 'auth/user-not-found' }));
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
  });

  it('shows a generic retry text on rate limiting', async () => {
    mocks.requestPasswordReset.mockRejectedValue(Object.assign(new Error('slow down'), { code: 'auth/too-many-requests' }));
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText('Zu viele Versuche. Bitte versuche es später erneut.')).toBeInTheDocument();
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });

  it('clears the reset confirmation when the email changes', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'person@example.de' } });
    fireEvent.click(screen.getByRole('button', { name: 'Passwort vergessen?' }));
    expect(await screen.findByText(RESET_NEUTRAL_MESSAGE)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/E-Mail-Adresse/), { target: { value: 'other@example.de' } });
    expect(screen.queryByText(RESET_NEUTRAL_MESSAGE)).not.toBeInTheDocument();
  });
});


describe('AccountSecurityPanel email removal', () => {
  it('removes the email provider without changing the group identity', async () => {
    mocks.currentUser = { uid: 'secured-uid', email: 'account@example.de', isAnonymous: false };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPanel();
    fireEvent.click(screen.getByText('🔐 Dein Zugang'));
    fireEvent.click(screen.getByRole('button', { name: 'E-Mail-Adresse entfernen' }));
    expect(await screen.findByText('E-Mail-Absicherung entfernt. Deine Gruppenidentität bleibt auf diesem Gerät erhalten.')).toBeInTheDocument();
    expect(mocks.removeEmailSecurity).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });
});
