/**
 * Group screen (Phase 3, P3-W02/P3-W04; §9): group name and trip
 * parameters, member list with per-device display name, copyable
 * invite link, minimal connection status and delete-group flow.
 *
 * Meal planning (Phase 4) lives in the `PlanningScreen` child below;
 * the shopping list follows in Phase 5. The screen talks to Firebase
 * only through the injected repositories and connection subscription
 * (repository/sync layers wired up in `App.tsx`). UI text is German
 * (D12); edits are per-field writes on blur (repository contract, §8).
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from 'react';

import { CatalogRepository } from '../../data/catalog';
import {
  DEFAULT_TRIP_PARAMS,
  type Group,
  type Member,
  type Unsubscribe,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import {
  getOrCreateMemberId,
  getStoredDisplayName,
  setStoredDisplayName,
} from '../../storage/memberIdentity';
import {
  registerLocalGroup,
  unregisterLocalGroup,
  updateLocalGroupName,
} from '../../storage/groupRegistry';
import {
  groupExportFileName,
  serializeGroupExport,
} from '../../data/exportImport';
import {
  combineConnectionSignals,
  connectionStatusText,
  getBrowserOnline,
  subscribeBrowserOnline,
} from '../../sync/connection';
import PlanningScreen, {
  type PlanningCatalog,
} from '../planning/PlanningScreen';
import ShoppingScreen from '../shopping/ShoppingScreen';
import RecipeInstructionsScreen from '../planning/RecipeInstructionsScreen';
import { buildGroupLink } from './routing';

export interface GroupScreenProps {
  groupId: string;
  repositories: GroupRepositories;
  /** Minimal `.info/connected` subscription (sync layer). */
  subscribeToConnected: (
    callback: (connected: boolean) => void,
  ) => Unsubscribe;
  onNavigateHome: () => void;
  /**
   * Bundled catalog for the planning UI. Loaded once in `App.tsx` and
   * passed down; when omitted (e.g. in older tests) it is loaded here
   * once per screen instance.
   */
  catalog?: PlanningCatalog;
}

const PARAM_RANGES = {
  personen: { min: 1, max: 200, label: 'Personen' },
  tage: { min: 1, max: 365, label: 'Tage' },
  antialkoholiker: { min: 0, max: 200, label: 'Antialkoholiker' },
} as const;

type ParamField = keyof typeof PARAM_RANGES;

/**
 * Group sections of the structured menu (#9): home is the
 * Gesamtüberblick; inside a group the menu switches between the
 * selection/planning screens, the shopping list, the recipe
 * instructions page and settings/members/export/delete.
 */
type GroupSection = 'auswahl' | 'einkaufsliste' | 'anleitungen' | 'einstellungen';

const GROUP_SECTIONS: readonly { id: GroupSection; label: string }[] = [
  { id: 'auswahl', label: 'Auswahl der Menüs und Positionen' },
  { id: 'einkaufsliste', label: 'Einkaufsliste' },
  { id: 'anleitungen', label: 'Rezept-Anleitungen' },
  { id: 'einstellungen', label: 'Einstellungen und Mitglieder' },
];

/**
 * Download `text` as a file via a temporary anchor element (P6-W02
 * export). Throws when the Blob/URL APIs are unavailable so callers
 * can show a German error instead of crashing.
 */
export function downloadTextFile(
  fileName: string,
  text: string,
  mimeType = 'application/json',
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function parseParamValue(
  raw: string,
  field: ParamField,
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed, 10);
  const range = PARAM_RANGES[field];
  if (!Number.isFinite(value) || value < range.min || value > range.max) {
    return null;
  }
  return value;
}

export default function GroupScreen({
  groupId,
  repositories,
  subscribeToConnected,
  onNavigateHome,
  catalog: catalogProp,
}: GroupScreenProps) {
  const catalog = useMemo(
    () => catalogProp ?? CatalogRepository.loadBundled(),
    [catalogProp],
  );
  const memberId = useMemo(() => getOrCreateMemberId(), []);
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [connected, setConnected] = useState<boolean | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    getBrowserOnline(),
  );
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [section, setSection] = useState<GroupSection>('auswahl');

  const [storedDisplayName, setStoredDisplayNameState] = useState<
    string | null
  >(() => getStoredDisplayName());
  const [promptDraft, setPromptDraft] = useState('');
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(
    () => getStoredDisplayName() ?? '',
  );
  const joinedHandledRef = useRef(false);

  const handlePlanningWriteError = useCallback(() => {
    setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
  }, []);

  const inviteLink = useMemo(() => buildGroupLink(groupId), [groupId]);
  const ownMember = members[memberId];
  const showNamePrompt =
    !storedDisplayName && !promptDismissed && !ownMember && !joinedHandledRef.current;

  // Register locally, then keep info/params, members and connection in sync.
  useEffect(() => {
    registerLocalGroup(groupId);
  }, [groupId]);

  useEffect(() => {
    return repositories.group.subscribeGroup((snapshot) => {
      setGroup(snapshot);
      if (snapshot.info?.name) {
        updateLocalGroupName(groupId, snapshot.info.name);
      }
    });
  }, [groupId, repositories]);

  useEffect(() => {
    return repositories.members.subscribeMembers(setMembers);
  }, [repositories]);

  useEffect(() => {
    return subscribeToConnected(setConnected);
  }, [subscribeToConnected]);

  // Browser online/offline events refine the status text only (P6-W01);
  // the RTDB `.info/connected` signal remains authoritative for sync.
  useEffect(() => {
    return subscribeBrowserOnline(setBrowserOnline);
  }, []);

  // Initial member upsert: with a stored display name, or once a member
  // record already exists (joined in an earlier session). Without a
  // stored name we wait for the inline prompt (save / skip) below.
  useEffect(() => {
    if (joinedHandledRef.current) {
      return;
    }
    const stored = getStoredDisplayName();
    if (stored) {
      joinedHandledRef.current = true;
      void repositories.members
        .upsertMember(memberId, stored)
        .catch(() => setError('Die Änderung konnte nicht gespeichert werden.'));
    } else if (ownMember) {
      joinedHandledRef.current = true;
    }
  }, [memberId, ownMember, repositories]);

  const runSave = async (save: () => Promise<void>): Promise<void> => {
    setError(null);
    try {
      await save();
    } catch {
      setResetNonce((nonce) => nonce + 1);
      setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
    }
  };

  const handleNameBlur = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value.trim();
    const current = group?.info?.name ?? '';
    if (next === current) {
      return;
    }
    if (!next || next.length > 100) {
      setResetNonce((nonce) => nonce + 1);
      setError('Bitte gib einen Gruppennamen mit höchstens 100 Zeichen ein.');
      return;
    }
    void runSave(() => repositories.group.setName(next));
  };

  const handleParamBlur = (
    field: ParamField,
    event: FocusEvent<HTMLInputElement>,
  ) => {
    const current = group?.params[field];
    const next = parseParamValue(event.currentTarget.value, field);
    if (next === null) {
      setResetNonce((nonce) => nonce + 1);
      const range = PARAM_RANGES[field];
      setError(
        `Bitte gib für „${range.label}“ eine Zahl zwischen ${range.min} und ${range.max} ein.`,
      );
      return;
    }
    if (next === current) {
      return;
    }
    void runSave(async () => {
      if (field === 'personen') {
        await repositories.group.setPersonen(next);
      } else if (field === 'tage') {
        await repositories.group.setTage(next);
      } else {
        await repositories.group.setAntialkoholiker(next);
      }
    });
  };

  const handlePromptSave = async (): Promise<void> => {
    const stored = setStoredDisplayName(promptDraft || null);
    setStoredDisplayNameState(stored);
    setDisplayNameDraft(stored ?? '');
    setPromptDismissed(true);
    joinedHandledRef.current = true;
    await runSave(() =>
      repositories.members.upsertMember(memberId, stored ?? undefined),
    );
  };

  const handlePromptSkip = async (): Promise<void> => {
    setPromptDismissed(true);
    joinedHandledRef.current = true;
    await runSave(() => repositories.members.upsertMember(memberId));
  };

  const handleDisplayNameSave = async (): Promise<void> => {
    const stored = setStoredDisplayName(displayNameDraft || null);
    setStoredDisplayNameState(stored);
    await runSave(() => repositories.members.setDisplayName(memberId, stored));
  };

  const handleCopyLink = async (): Promise<void> => {
    setCopyMessage(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(inviteLink);
      setCopyMessage('Link kopiert.');
    } catch {
      setCopyMessage(
        'Das Kopieren hat nicht geklappt. Bitte kopiere den Link oben manuell.',
      );
    }
  };

  const handleExportGroup = async (): Promise<void> => {
    setError(null);
    setExportMessage(null);
    try {
      if (typeof repositories.group.exportGroup !== 'function') {
        throw new Error('exportGroup repository method unavailable');
      }
      const envelope = await repositories.group.exportGroup();
      const fileName = groupExportFileName(
        group?.info?.name?.trim() ? group.info.name : groupId,
      );
      downloadTextFile(fileName, serializeGroupExport(envelope));
      setExportMessage('Gruppe exportiert.');
    } catch {
      setError(
        'Die Gruppe konnte nicht exportiert werden. Bitte versuche es erneut.',
      );
    }
  };

  const handleDeleteGroup = async (): Promise<void> => {
    setError(null);
    setDeleting(true);
    try {
      await repositories.group.deleteGroup();
      unregisterLocalGroup(groupId);
      onNavigateHome();
    } catch {
      setDeleting(false);
      setError('Die Gruppe konnte nicht gelöscht werden. Bitte versuche es erneut.');
    }
  };

  const memberEntries = useMemo(
    () =>
      Object.entries(members).sort(
        ([idA, a], [idB, b]) =>
          a.joinedAt - b.joinedAt || idA.localeCompare(idB),
      ),
    [members],
  );

  const infoName = group?.info?.name ?? '';

  return (
    <main className="group-shell">
      <button type="button" onClick={onNavigateHome}>
        ← Gesamtüberblick (alle Reisen und Gruppen)
      </button>
      <h1>{infoName || 'Gruppe'}</h1>
      <p aria-live="polite">
        {connectionStatusText(
          combineConnectionSignals(connected, browserOnline),
        )}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {showNamePrompt && (
        <section className="panel" aria-labelledby="name-prompt-heading">
          <h2 id="name-prompt-heading">Dein Anzeigename (optional)</h2>
          <p>
            Wie sollen dich die anderen in der Gruppe sehen? Du kannst
            auch ohne Namen weitermachen.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handlePromptSave();
            }}
          >
            <label htmlFor="prompt-display-name">Anzeigename</label>
            <input
              id="prompt-display-name"
              type="text"
              maxLength={50}
              value={promptDraft}
              onChange={(event) => setPromptDraft(event.target.value)}
              placeholder="z. B. Paul"
            />
            <button type="submit">Speichern</button>{' '}
            <button type="button" onClick={() => void handlePromptSkip()}>
              Ohne Namen weiter
            </button>
          </form>
        </section>
      )}

      

      <nav className="group-nav" aria-label="Gruppenmenü">
        {GROUP_SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={section === item.id ? 'page' : undefined}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {section === 'auswahl' && (
        <PlanningScreen
          repositories={repositories}
          catalog={catalog}
          params={group?.params ?? DEFAULT_TRIP_PARAMS}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {section === 'einkaufsliste' && (
        <ShoppingScreen
          repositories={repositories}
          catalog={catalog}
          params={group?.params ?? DEFAULT_TRIP_PARAMS}
          groupName={infoName}
          memberId={memberId}
          displayName={storedDisplayName ?? ownMember?.displayName ?? null}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {section === 'anleitungen' && (
        <RecipeInstructionsScreen repositories={repositories} catalog={catalog} />
      )}

      {section === 'einstellungen' && (
        <>
          <section className="panel" aria-labelledby="group-settings-heading">
        <h2 id="group-settings-heading">Gruppe und Reise</h2>
        <label htmlFor="group-name">Gruppenname</label>
        <input
          key={`name-${infoName}-${resetNonce}`}
          id="group-name"
          type="text"
          maxLength={100}
          defaultValue={infoName}
          onBlur={handleNameBlur}
        />
        <label htmlFor="param-personen">Personen</label>
        <input
          key={`personen-${group?.params.personen ?? ''}-${resetNonce}`}
          id="param-personen"
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          defaultValue={group?.params.personen ?? ''}
          onBlur={(event) => handleParamBlur('personen', event)}
        />
        <label htmlFor="param-tage">Tage</label>
        <input
          key={`tage-${group?.params.tage ?? ''}-${resetNonce}`}
          id="param-tage"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          defaultValue={group?.params.tage ?? ''}
          onBlur={(event) => handleParamBlur('tage', event)}
        />
        <label htmlFor="param-antialkoholiker">Antialkoholiker</label>
        <input
          key={`antialkoholiker-${group?.params.antialkoholiker ?? ''}-${resetNonce}`}
          id="param-antialkoholiker"
          type="number"
          inputMode="numeric"
          min={0}
          max={200}
          defaultValue={group?.params.antialkoholiker ?? ''}
          onBlur={(event) => handleParamBlur('antialkoholiker', event)}
        />
      </section>
          <section className="panel" aria-labelledby="invite-heading">
        <h2 id="invite-heading">Einladungslink</h2>
        <label htmlFor="invite-link">Link zu dieser Gruppe</label>
        <input
          id="invite-link"
          type="text"
          readOnly
          value={inviteLink}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" onClick={() => void handleCopyLink()}>
          Link kopieren
        </button>
        {copyMessage && <p aria-live="polite">{copyMessage}</p>}
      </section>
          <section className="panel" aria-labelledby="members-heading">
        <h2 id="members-heading">Mitglieder</h2>
        {memberEntries.length === 0 ? (
          <p>Noch keine Mitglieder.</p>
        ) : (
          <ul className="member-list">
            {memberEntries.map(([memberIdKey, member]) => (
              <li key={memberIdKey}>
                <span>
                  {member.displayName || 'Ohne Namen'}
                  {memberIdKey === memberId ? ' (du)' : ''}
                </span>
                {member.joinedAt > 0 && (
                  <span>
                    {' '}
                    · beigetreten am{' '}
                    {new Date(member.joinedAt).toLocaleDateString('de-DE')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!showNamePrompt && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleDisplayNameSave();
            }}
          >
            <label htmlFor="display-name">Dein Anzeigename</label>
            <input
              id="display-name"
              type="text"
              maxLength={50}
              value={displayNameDraft}
              onChange={(event) => setDisplayNameDraft(event.target.value)}
              placeholder="Optional"
            />
            <button type="submit">Anzeigenamen speichern</button>
          </form>
        )}
      </section>
          <section className="panel" aria-labelledby="export-heading">
        <h2 id="export-heading">Sicherung</h2>
        <p>
          Lade alle Daten dieser Gruppe als JSON-Datei herunter — zum
          Sichern oder um sie auf der Startseite in eine neue Gruppe zu
          importieren.
        </p>
        <button type="button" onClick={() => void handleExportGroup()}>
          Gruppe exportieren (JSON)
        </button>
        {exportMessage && <p aria-live="polite">{exportMessage}</p>}
      </section>
          <section className="panel danger" aria-labelledby="delete-heading">
        <h2 id="delete-heading">Gruppe löschen</h2>
        <p>
          Das Löschen entfernt diese Gruppe unwiderruflich für alle, die
          den Link haben.
        </p>
        {confirmingDelete ? (
          <div role="alertdialog" aria-label="Löschen bestätigen">
            <p>Gruppe wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.</p>
            <button type="button" onClick={() => void handleDeleteGroup()} disabled={deleting}>
              Ja, löschen
            </button>{' '}
            <button type="button" onClick={() => setConfirmingDelete(false)} disabled={deleting}>
              Abbrechen
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmingDelete(true)}>
            Gruppe löschen
          </button>
        )}
      </section>
        </>
      )}

      

      

      

      
    </main>
  );
}
