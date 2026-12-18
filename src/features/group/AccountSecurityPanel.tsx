import { useState, type FormEvent } from 'react';
import { requestPasswordReset, secureCurrentAccount } from '../../services/auth';
import { getFirebaseAuth } from '../../services/auth';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import { Button } from '../../components/Button';

// The reset confirmation never reveals whether an account exists for the
// entered address; only generic format and rate-limit failures differ.
const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';
const RESET_INVALID_EMAIL_MESSAGE = 'Bitte gib eine gültige E-Mail-Adresse ein.';
const RESET_RETRY_MESSAGE = 'Zu viele Versuche. Bitte versuche es später erneut.';

/** Optional conversion of the current anonymous identity to email/password. */
export default function AccountSecurityPanel() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const user = getFirebaseAuth().currentUser;
  const anonymous = user?.isAnonymous ?? true;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await secureCurrentAccount(email, password);
      setPassword('');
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
      {anonymous ? (
        <>
          <p>Du nutzt TravelHub derzeit anonym. Optional kannst du deinen Zugang mit E-Mail und Passwort absichern, damit du ihn nach dem Löschen von Browserdaten selbst wiederherstellen kannst – ohne Absicherung geht der Zugang sonst verloren. Ein frei gewählter Nutzername ohne E-Mail ist nicht möglich. Ein Gruppenadmin kann deinen Zugang über die Geräte-ID unten wieder einer bestehenden Mitgliedschaft zuordnen.</p>
          <form onSubmit={(event) => void submit(event)}>
            <label htmlFor="account-email">E-Mail-Adresse (nur zur Anmeldung)</label>
            <input id="account-email" type="email" autoComplete="email" required value={email} onChange={(event) => { setEmail(event.target.value); setResetMessage(null); }} />
            <label htmlFor="account-password">Passwort</label>
            <input id="account-password" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <Button variant="primary" type="submit" disabled={busy || resetBusy}>{busy ? 'Wird gespeichert …' : 'Zugang absichern'}</Button>
            <Button variant="primary" type="button" disabled={busy || resetBusy} onClick={() => void handlePasswordReset(email)}>{resetBusy ? 'Reset wird gesendet …' : 'Passwort vergessen?'}</Button>
          </form>
        </>
      ) : (
        <>
          <p>Dein Zugang ist abgesichert. Melde dich auf einem anderen Gerät mit derselben E-Mail-Adresse und demselben Passwort an und öffne danach den Einladungslink der gewünschten Gruppe erneut – deine bestehende Mitgliedschaft wird dann wiedergefunden. Die Gruppenliste des ersten Geräts wird nicht übertragen, und die Anmeldung ersetzt auf dem zweiten Gerät den bisherigen anonymen Zugang. Dein Passwort kannst du bei Bedarf per E-Mail zurücksetzen.</p>
          {user?.email && <Button variant="primary" type="button" disabled={busy || resetBusy} onClick={() => void handlePasswordReset(user.email ?? '')}>{resetBusy ? 'Reset wird gesendet …' : 'Passwort vergessen?'}</Button>}
        </>
      )}
      {message && <p role="status" aria-live="polite">{message}</p>}
      {resetMessage && <p role="status" aria-live="polite">{resetMessage}</p>}
      {user?.uid && <div><small>Geräte-ID für eine Wiederherstellung durch einen Gruppenadmin:</small><p><code>{user.uid}</code></p><Button variant="primary" type="button" onClick={() => { if (!navigator.clipboard?.writeText) { setCopyMessage('Bitte kopiere die UID manuell.'); return; } void navigator.clipboard.writeText(user.uid).then(() => setCopyMessage('UID kopiert.')).catch(() => setCopyMessage('Bitte kopiere die UID manuell.')); }}>UID kopieren</Button>{copyMessage && <small role="status">{copyMessage}</small>}</div>}
      <small>Die E-Mail-Adresse wird nicht als Gruppenname angezeigt und nicht an andere Gruppenmitglieder weitergegeben.</small>
        </details>
    </section>
  );
}
