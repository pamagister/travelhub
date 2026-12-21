import { useState, type FormEvent } from 'react';
import { requestPasswordReset, secureCurrentAccount, removeEmailSecurity } from '../../services/auth';
import { getFirebaseAuth } from '../../services/auth';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import { Button } from '../../components/Button';
import { LIMITS } from '../../data/models';

// The reset confirmation never reveals whether an account exists for the
// entered address; only generic format and rate-limit failures differ.
const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';
const RESET_INVALID_EMAIL_MESSAGE = 'Bitte gib eine gültige E-Mail-Adresse ein.';
const RESET_RETRY_MESSAGE = 'Zu viele Versuche. Bitte versuche es später erneut.';

interface AccountSecurityPanelProps {
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  onSaveDisplayName: () => Promise<void>;
  showNamePrompt: boolean;
}

/** Optional conversion of the current anonymous identity to email/password. */
export default function AccountSecurityPanel({
  displayName,
  onDisplayNameChange,
  onSaveDisplayName,
  showNamePrompt,
}: AccountSecurityPanelProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [secured, setSecured] = useState(!getFirebaseAuth().currentUser?.isAnonymous);
  const user = getFirebaseAuth().currentUser;


  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setMessage('Die Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await secureCurrentAccount(email, password);
      setPassword('');
      setConfirmPassword('');
      setSecured(true);
      setMessage('Zugang abgesichert. Deine Gruppenidentität bleibt unverändert.');
    } catch (error) {
      const code = (error as { code?: string }).code;
      setMessage(code === 'auth/email-already-in-use'
        ? 'Diese E-Mail-Adresse ist bereits mit einem anderen Konto verknüpft.'
        : code === 'auth/weak-password'
          ? 'Bitte verwende ein Passwort mit mindestens 6 Zeichen.'
          : 'Der Zugang konnte nicht abgesichert werden. Bitte prüfe E-Mail und Passwort.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveEmailSecurity = async () => {
    if (!window.confirm('E-Mail-Adresse und Passwort wirklich von diesem Zugang entfernen? Die Gruppenidentität auf diesem Gerät bleibt erhalten. Eine Wiederherstellung über diese E-Mail ist danach nicht mehr möglich.')) return;
    setBusy(true);
    setMessage(null);
    try {
      await removeEmailSecurity();
      setSecured(false);
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setMessage('E-Mail-Absicherung entfernt. Deine Gruppenidentität bleibt auf diesem Gerät erhalten.');
    } catch {
      setMessage('Die E-Mail-Absicherung konnte nicht entfernt werden. Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (targetEmail: string) => {
    setResetMessage(null);
    const trimmedEmail = targetEmail.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(trimmedEmail)) {
      setResetMessage(RESET_INVALID_EMAIL_MESSAGE);
      return;
    }
    setResetBusy(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setResetMessage(RESET_NEUTRAL_MESSAGE);
    } catch (error) {
      const code = (error as { code?: string }).code;
      setResetMessage(code === 'auth/too-many-requests'
        ? RESET_RETRY_MESSAGE
        : code === 'auth/invalid-email'
          ? RESET_INVALID_EMAIL_MESSAGE
          : RESET_NEUTRAL_MESSAGE);
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <section className="panel settings-panel account-security-panel" aria-labelledby="account-security-heading">
      <details className="category-section">
        <summary className="category-summary"><h2 id="account-security-heading">🔐 Dein Zugang</h2><DisclosureToggle /></summary>
      {!secured ? (
        <>
          <form onSubmit={(event) => void submit(event)}>
            <label htmlFor="account-email">E-Mail-Adresse (nur zur Anmeldung)</label>
            <input id="account-email" type="email" autoComplete="email" required value={email} onChange={(event) => { setEmail(event.target.value); setResetMessage(null); }} />
            <label htmlFor="account-password">Passwort</label>
            <input id="account-password" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <label htmlFor="account-password-confirm">Passwort wiederholen</label>
            <input id="account-password-confirm" type="password" autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
            <Button variant="primary" type="submit" disabled={busy || resetBusy}>{busy ? 'Wird gespeichert …' : 'Zugang absichern'}</Button>
            <Button variant="primary" type="button" disabled={busy || resetBusy} onClick={() => void handlePasswordReset(email)}>{resetBusy ? 'Reset wird gesendet …' : 'Passwort vergessen?'}</Button>
          </form>
        </>
      ) : (
        <>
          <p>Dein Zugang ist abgesichert.</p>
          {user?.email && <Button variant="primary" type="button" disabled={busy || resetBusy} onClick={() => void handlePasswordReset(user.email ?? '')}>{resetBusy ? 'Reset wird gesendet …' : 'Passwort vergessen?'}</Button>}
          <p className="hint">Du kannst die E-Mail-Absicherung jederzeit entfernen. Dein Zugang bleibt auf diesem Gerät pseudonym erhalten; die Wiederherstellung über diese E-Mail ist danach nicht mehr möglich.</p>
          <Button variant="secondary" type="button" disabled={busy || resetBusy} onClick={() => void handleRemoveEmailSecurity()}>{busy ? 'Wird entfernt …' : 'E-Mail-Adresse entfernen'}</Button>
        </>
      )}
      {!showNamePrompt && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void onSaveDisplayName();
          }}
        >
          <label htmlFor="account-display-name">Dein Anzeigename</label>
          <input
            id="account-display-name"
            type="text"
            maxLength={LIMITS.displayNameMaxLength}
            value={displayName}
            onChange={(event) => onDisplayNameChange(event.target.value)}
            placeholder="Optional"
            autoComplete="nickname"
          />
          <Button variant="primary" type="submit">Anzeigenamen speichern</Button>
        </form>
      )}
      {message && <p role="status" aria-live="polite">{message}</p>}
      {resetMessage && <p role="status" aria-live="polite">{resetMessage}</p>}
      {user?.uid && <div><small>Geräte-ID für eine Wiederherstellung durch einen Gruppenadmin:</small><p><code>{user.uid}</code></p><Button variant="primary" type="button" onClick={() => { if (!navigator.clipboard?.writeText) { setCopyMessage('Bitte kopiere die UID manuell.'); return; } void navigator.clipboard.writeText(user.uid).then(() => setCopyMessage('UID kopiert.')).catch(() => setCopyMessage('Bitte kopiere die UID manuell.')); }}>UID kopieren</Button>{copyMessage && <small role="status">{copyMessage}</small>}</div>}
      <small>Die E-Mail-Adresse wird nicht als Gruppenname angezeigt und nicht an andere Gruppenmitglieder weitergegeben.</small>
        </details>
    </section>
  );
}
