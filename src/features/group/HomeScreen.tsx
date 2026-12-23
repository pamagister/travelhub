/**
 * Home screen for creating, joining and reopening TravelHub groups.
 * Group access stays behind callbacks injected by App.tsx; the password
 * reset goes through the auth service in `src/services/auth.ts`.
 */
import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { parseGroupIdInput } from '../../data/groupId';
import type { CreateGroupInput } from '../../data/models';
import type { ImportGroupResult } from '../../data/exportImport';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { requestPasswordReset } from '../../services/auth';
import LegalLinks from '../../components/LegalLinks';
import { PwaInstallHint } from '../../components/PwaInstallHint';
import type { GroupInfo, Unsubscribe } from '../../data/models';
import {
  listLocalGroups,
  registerLocalGroup,
  type LocalGroupRecord,
  updateLocalGroupArchived,
  updateLocalGroupName,
} from '../../storage/groupRegistry';

export interface HomeScreenProps {
  createGroup(input: CreateGroupInput): Promise<string>;
  importGroup?(input: unknown): Promise<ImportGroupResult>;
  onOpenGroup(groupId: string): void;
  invalidLink?: boolean;
  restoreAccount?(email: string, password: string): Promise<string | void>;
  /** Current Firebase UID, available even before joining a group. */
  deviceId?: string | null;
  subscribeGroupInfo?(
    groupId: string,
    callback: (info: GroupInfo | null) => void,
  ): Unsubscribe;
}

const IMPORT_FILE_ERROR = 'Datei konnte nicht gelesen werden. Bitte eine gültige TravelHub-JSON-Datei wählen.';

// The reset confirmation never reveals whether an account exists for the
// entered address; only generic format and rate-limit failures differ.
const RESET_NEUTRAL_MESSAGE = 'Falls ein Konto mit dieser E-Mail existiert, ist eine E-Mail zum Zurücksetzen unterwegs.';
const RESET_INVALID_EMAIL_MESSAGE = 'Bitte gib eine gültige E-Mail-Adresse ein.';
const RESET_RETRY_MESSAGE = 'Zu viele Versuche. Bitte versuche es später erneut.';

export async function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

function parseBoundedInt(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function Icon({ name }: { name: 'plus' | 'arrow' | 'upload' | 'users' | 'plane' }) {
  const paths: Record<typeof name, ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    arrow: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 20h16" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    plane: <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function HomeScreen({ createGroup, importGroup, onOpenGroup, invalidLink = false, restoreAccount, deviceId = null, subscribeGroupInfo }: HomeScreenProps) {
  const [localGroups, setLocalGroups] = useState<LocalGroupRecord[]>(() => listLocalGroups());
  const [displayedDeviceId, setDisplayedDeviceId] = useState<string | null>(deviceId);
  const [deviceIdCopyMessage, setDeviceIdCopyMessage] = useState<string | null>(null);

  useEffect(() => setDisplayedDeviceId(deviceId), [deviceId]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [personen, setPersonen] = useState('4');
  const [tage, setTage] = useState('7');
  const [antialkoholiker, setAntialkoholiker] = useState('0');
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [restoreEmail, setRestoreEmail] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const groupIdsKey = localGroups.map((entry) => entry.groupId).join('|');

  useEffect(() => {
    if (!deviceId || !subscribeGroupInfo) return;
    const subscriptions = localGroups.map(({ groupId }) =>
      subscribeGroupInfo(groupId, (info) => {
        if (!info) return;
        if (info.name) updateLocalGroupName(groupId, info.name);
        updateLocalGroupArchived(groupId, info.archived === true);
        setLocalGroups(listLocalGroups());
      }),
    );
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [deviceId, groupIdsKey, subscribeGroupInfo]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 100) {
      setCreateError('Bitte gib einen Gruppennamen mit höchstens 100 Zeichen ein.');
      return;
    }
    const personenValue = parseBoundedInt(personen, 1, 200);
    const tageValue = parseBoundedInt(tage, 1, 365);
    const antialkoholikerValue = parseBoundedInt(antialkoholiker, 0, 200);
    if (personenValue === null || tageValue === null || antialkoholikerValue === null) {
      setCreateError('Bitte prüfe die Zahlen: Personen 1–200, Tage 1–365, Antialkoholiker 0–200.');
      return;
    }
    setBusy(true);
    try {
      const input: CreateGroupInput = {
        name: trimmedName,
        personen: personenValue,
        tage: tageValue,
        antialkoholiker: antialkoholikerValue,
      };
      const trimmedDescription = description.trim();
      if (trimmedDescription) {
        input.description = trimmedDescription;
      }
      const groupId = await createGroup(input);
      registerLocalGroup(groupId, { name: trimmedName });
      setLocalGroups(listLocalGroups());
      onOpenGroup(groupId);
    } catch {
      setCreateError('Die Gruppe konnte nicht erstellt werden. Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setJoinError(null);
    const groupId = parseGroupIdInput(joinInput);
    if (!groupId) {
      setJoinError('Dieser Link oder diese Gruppen-ID ist ungültig.');
      return;
    }
    registerLocalGroup(groupId);
    setLocalGroups(listLocalGroups());
    onOpenGroup(groupId);
  };

  const handleRestore = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!restoreAccount) return;
    setRestoreError(null);
    setRestoreBusy(true);
    try {
      const restoredDeviceId = await restoreAccount(restoreEmail, restorePassword);
      if (typeof restoredDeviceId === 'string') setDisplayedDeviceId(restoredDeviceId);
      setRestorePassword('');
      setRestoreError('Zugang wiederhergestellt. Öffne jetzt die gewünschte Gruppe über ihren Einladungslink.');
    } catch {
      setRestoreError('Anmeldung fehlgeschlagen. Bitte prüfe E-Mail-Adresse und Passwort.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    setResetMessage(null);
    const trimmedEmail = restoreEmail.trim();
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

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !importGroup) return;
    setImportError(null);
    setImportBusy(true);
    try {
      const text = await readFileText(file);
      const parsed: unknown = JSON.parse(text);
      const result = await importGroup(parsed);
      registerLocalGroup(result.groupId, { name: result.name });
      setLocalGroups(listLocalGroups());
      onOpenGroup(result.groupId);
    } catch {
      setImportError(IMPORT_FILE_ERROR);
    } finally {
      setImportBusy(false);
    }
  };

  const activeGroups = localGroups.filter((entry) => entry.archived !== true);
  const archivedGroups = localGroups.filter((entry) => entry.archived === true);

  return (
    <main className="home-layout">
      <header className="home-topbar">
        <a className="brand-mark" href="#/" aria-label="TravelHub Startseite"><Icon name="plane" /></a>
        <span className="brand-name">TravelHub</span>
        <span className="topbar-caption">Gemeinsam unterwegs</span>
      </header>

      <section className="home-hero">
        <div className="hero-copy">
          <span className="eyebrow">REISEN. PLANEN. TEILEN.</span>
          <h1>Weniger organisieren.<br /><span>Mehr erleben.</span></h1>
          <p>Plane Reisen gemeinsam, behalte Mahlzeiten und Einkäufe im Blick und bring alle auf denselben Stand.</p>
          <Button variant="primary" size="hero" type="button" onClick={() => { setCreateError(null); setCreateOpen(true); }}>
            <Icon name="plus" /> Neue Gruppe erstellen
          </Button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-card"><Icon name="plane" /><span>Dein nächstes<br />Abenteuer wartet.</span><i>✦</i></div>
          <span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✦</span>
        </div>
      </section>

      <PwaInstallHint />

      {invalidLink && <p className="error home-notice" role="alert">Der Link ist ungültig. Bitte prüfe die Gruppen-ID.</p>}

      <section className="home-groups" aria-labelledby="local-groups-heading">
        <div className="section-heading">
          <div><span className="eyebrow">DEIN ÜBERBLICK</span><h2 id="local-groups-heading">Meine Gruppen auf diesem Gerät</h2></div>
          <span className="group-count">{activeGroups.length} {activeGroups.length === 1 ? 'Gruppe' : 'Gruppen'}</span>
        </div>
        {activeGroups.length === 0 ? (
          <div className="empty-groups"><span className="empty-icon"><Icon name="users" /></span><strong>Hier ist noch Platz für dein nächstes Abenteuer.</strong><p>Erstelle eine Gruppe oder tritt einer bestehenden Reise bei.</p></div>
        ) : (
          <div className="group-grid">
            {activeGroups.map((entry) => (
              <button className="group-card" key={entry.groupId} type="button" onClick={() => { registerLocalGroup(entry.groupId); onOpenGroup(entry.groupId); }}>
                <span className="group-card-icon"><Icon name="plane" /></span>
                <span className="group-card-name">{entry.name || 'Gruppe ohne Namen'}</span>
                <span className="group-card-arrow"><Icon name="arrow" /></span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="home-secondary" aria-label="Weitere Möglichkeiten">
        <details className="utility-card">
          <summary><span className="utility-icon"><Icon name="users" /></span><span><strong>Gruppe beitreten</strong><small>Mit Einladungslink oder Gruppen-ID</small></span><DisclosureToggle /></summary>
          <form onSubmit={handleJoin} noValidate>
            <label htmlFor="join-input">Einladungslink oder Gruppen-ID</label>
            <div className="inline-form"><input id="join-input" value={joinInput} onChange={(event) => setJoinInput(event.target.value)} placeholder="Link oder ID einfügen" /><Button variant="primary" type="submit">Beitreten</Button></div>
            {joinError && <p className="error" role="alert">{joinError}</p>}
          </form>
        </details>
        {archivedGroups.length > 0 && (
          <details className="utility-card archived-groups-card">
            <summary>
              <span className="utility-icon"><Icon name="users" /></span>
              <span><strong>Archivierte Gruppen</strong><small>{archivedGroups.length} {archivedGroups.length === 1 ? 'Gruppe' : 'Gruppen'} — weiterhin geöffnet</small></span>
              <DisclosureToggle />
            </summary>
            <div className="archived-group-list">
              {archivedGroups.map((entry) => (
                <button
                  className="archived-group-button"
                  key={entry.groupId}
                  type="button"
                  onClick={() => {
                    registerLocalGroup(entry.groupId);
                    onOpenGroup(entry.groupId);
                  }}
                >
                  {entry.name || 'Gruppe ohne Namen'}
                </button>
              ))}
            </div>
          </details>
        )}
        {importGroup && <details className="utility-card">
          <summary><span className="utility-icon"><Icon name="upload" /></span><span><strong>Gruppe importieren</strong><small>Eine vorhandene TravelHub-Sicherung laden</small></span><DisclosureToggle /></summary>
          <div className="utility-content"><label htmlFor="import-file">TravelHub-JSON-Datei</label><input id="import-file" type="file" accept=".json,application/json" disabled={importBusy} onChange={(event) => void handleImportFile(event)} />{importError && <p className="error" role="alert">{importError}</p>}</div>
        </details>}
        {restoreAccount && <details className="utility-card">
          <summary><span className="utility-icon"><Icon name="users" /></span><span><strong>Abgesicherten Zugang wiederherstellen</strong><small>Nach Gerätewechsel oder gelöschten Browserdaten</small></span><DisclosureToggle /></summary>
          <form onSubmit={(event) => void handleRestore(event)}>
            <div className="utility-content">
              <strong>Deine Geräte-ID für den Gruppenadmin</strong>
              <p>Du kannst diese ID bereits vor dem Gruppenbeitritt weitergeben. Der Admin kann sie Deiner bestehenden Mitgliedschaft zuordnen.</p>
              {displayedDeviceId ? (
                <>
                  <code>{displayedDeviceId}</code>
                  <Button variant="primary" type="button" onClick={() => {
                    if (!navigator.clipboard?.writeText) {
                      setDeviceIdCopyMessage('Bitte kopiere die Geräte-ID manuell.');
                      return;
                    }
                    void navigator.clipboard.writeText(displayedDeviceId)
                      .then(() => setDeviceIdCopyMessage('Geräte-ID kopiert.'))
                      .catch(() => setDeviceIdCopyMessage('Bitte kopiere die Geräte-ID manuell.'));
                  }}>Geräte-ID kopieren</Button>
                </>
              ) : <p>Geräte-ID wird vorbereitet …</p>}
              {deviceIdCopyMessage && <small role="status">{deviceIdCopyMessage}</small>}
            </div>
            <label htmlFor="restore-email">E-Mail-Adresse</label>
            <input id="restore-email" type="email" autoComplete="email" required value={restoreEmail} onChange={(event) => { setRestoreEmail(event.target.value); setResetMessage(null); }} />
            <label htmlFor="restore-password">Passwort</label>
            <input id="restore-password" type="password" autoComplete="current-password" required value={restorePassword} onChange={(event) => setRestorePassword(event.target.value)} />
            <p>Nach der Anmeldung öffnest du die gewünschte Gruppe über ihren Einladungslink erneut – deine bestehende Mitgliedschaft wird wiedergefunden. Die Gruppenliste dieses Geräts bleibt dabei unverändert; sie wird nicht vom anderen Gerät übertragen.</p>
            <Button variant="primary" type="submit" disabled={restoreBusy}>{restoreBusy ? 'Anmeldung läuft …' : 'Anmelden'}</Button>
            <Button variant="primary" type="button" disabled={resetBusy || restoreBusy} onClick={() => void handlePasswordReset()}>{resetBusy ? 'Reset wird gesendet …' : 'Passwort vergessen?'}</Button>
            {resetMessage && <p role="status" aria-live="polite">{resetMessage}</p>}
            {restoreError && <p role="status" aria-live="polite">{restoreError}</p>}
          </form>
        </details>}
      </section>

      <footer className="home-footer"><LegalLinks /></footer>

      {createOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setCreateOpen(false); }}>
        <section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="create-group-heading">
          <IconButton variant="ghost" className="modal-close" label="Schließen" onClick={() => setCreateOpen(false)}>×</IconButton>
          <span className="eyebrow">LOS GEHT’S</span><h2 id="create-group-heading">Neue Gruppe erstellen</h2>
          <p>Gib deiner Reise einen Namen und leg die wichtigsten Eckdaten fest.</p>
          <form onSubmit={handleCreate} noValidate>
            <label htmlFor="group-name">Gruppenname</label><input autoFocus id="group-name" type="text" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} placeholder="z. B. Segeltörn Ostsee" />
            <label htmlFor="group-description">Gruppenbeschreibung (optional)</label><input id="group-description" type="text" value={description} maxLength={100} onChange={(event) => setDescription(event.target.value)} placeholder="z. B. Zwei Tage an der Ostsee" />
            <div className="form-grid">
              <div><label htmlFor="group-personen">Personen</label><input id="group-personen" type="number" inputMode="numeric" min={1} max={200} value={personen} onChange={(event) => setPersonen(event.target.value)} /></div>
              <div><label htmlFor="group-tage">Tage</label><input id="group-tage" type="number" inputMode="numeric" min={1} max={365} value={tage} onChange={(event) => setTage(event.target.value)} /></div>
              <div><label htmlFor="group-antialkoholiker">Alkoholfrei</label><input id="group-antialkoholiker" type="number" inputMode="numeric" min={0} max={200} value={antialkoholiker} onChange={(event) => setAntialkoholiker(event.target.value)} /></div>
            </div>
            {createError && <p className="error" role="alert">{createError}</p>}
            <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setCreateOpen(false)} disabled={busy}>Abbrechen</Button><Button variant="primary" size="hero" type="submit" disabled={busy}>{busy ? 'Wird erstellt …' : 'Gruppe erstellen'} <Icon name="arrow" /></Button></div>
          </form>
        </section>
      </div>}
    </main>
  );
}
