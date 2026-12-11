/**
 * Home screen (Phase 3, P3-W02/P3-W04; §9): create a group, join by
 * link/ID, and reopen or remove the groups registered on this device.
 * Meal planning itself follows in Phase 4 — this screen is deliberately
 * limited to the group lifecycle. UI text is German (D12); the screen
 * talks to Firebase only through the injected `createGroup` callback
 * (repository layer wired up in `App.tsx`).
 */

import { useState, type FormEvent } from 'react';

import { parseGroupIdInput } from '../../data/groupId';
import type { CreateGroupInput } from '../../data/models';
import {
  listLocalGroups,
  registerLocalGroup,
  unregisterLocalGroup,
  type LocalGroupRecord,
} from '../../storage/groupRegistry';

export interface HomeScreenProps {
  /** Create a group via the repository layer; resolves to the group ID. */
  createGroup(input: CreateGroupInput): Promise<string>;
  /** Navigate to a group's screen (sets the `#/g/<id>` fragment). */
  onOpenGroup(groupId: string): void;
  /** Show the German notice for a malformed `#/g/...` link. */
  invalidLink?: boolean;
}

function parseBoundedInt(
  value: string,
  min: number,
  max: number,
): number | null {
  const trimmed = value.trim();
  // Whole numbers only: reject floats ("1.5"), signs and empty input.
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

export default function HomeScreen({
  createGroup,
  onOpenGroup,
  invalidLink = false,
}: HomeScreenProps) {
  const [localGroups, setLocalGroups] = useState<LocalGroupRecord[]>(() =>
    listLocalGroups(),
  );
  const [name, setName] = useState('');
  const [personen, setPersonen] = useState('4');
  const [tage, setTage] = useState('7');
  const [antialkoholiker, setAntialkoholiker] = useState('0');
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setCreateError('Bitte gib einen Gruppennamen ein.');
      return;
    }
    if (trimmedName.length > 100) {
      setCreateError('Der Gruppenname darf höchstens 100 Zeichen lang sein.');
      return;
    }
    const personenValue = parseBoundedInt(personen, 1, 200);
    const tageValue = parseBoundedInt(tage, 1, 365);
    const antialkoholikerValue = parseBoundedInt(antialkoholiker, 0, 200);
    if (
      personenValue === null ||
      tageValue === null ||
      antialkoholikerValue === null
    ) {
      setCreateError(
        'Bitte prüfe die Zahlen: Personen 1–200, Tage 1–365, Antialkoholiker 0–200.',
      );
      return;
    }
    setBusy(true);
    try {
      const groupId = await createGroup({
        name: trimmedName,
        personen: personenValue,
        tage: tageValue,
        antialkoholiker: antialkoholikerValue,
      });
      registerLocalGroup(groupId, { name: trimmedName });
      setLocalGroups(listLocalGroups());
      onOpenGroup(groupId);
    } catch {
      setCreateError(
        'Die Gruppe konnte nicht erstellt werden. Bitte versuche es erneut.',
      );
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

  const handleRemoveLocal = (groupId: string) => {
    setLocalGroups(unregisterLocalGroup(groupId));
  };

  return (
    <main className="app-shell">
      <header>
        <h1>TravelHub</h1>
        <p>Die Planungsfunktionen für eure Reise folgen in Kürze.</p>
      </header>

      {invalidLink && (
        <p className="error" role="alert">
          Der Link ist ungültig. Bitte prüfe die Gruppen-ID.
        </p>
      )}

      <section className="panel" aria-labelledby="create-group-heading">
        <h2 id="create-group-heading">Neue Gruppe erstellen</h2>
        <form onSubmit={handleCreate} noValidate>
          <label htmlFor="group-name">Gruppenname</label>
          <input
            id="group-name"
            type="text"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            placeholder="z. B. Segeltörn Ostsee"
          />
          <label htmlFor="group-personen">Personen</label>
          <input
            id="group-personen"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={personen}
            onChange={(event) => setPersonen(event.target.value)}
          />
          <label htmlFor="group-tage">Tage</label>
          <input
            id="group-tage"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            value={tage}
            onChange={(event) => setTage(event.target.value)}
          />
          <label htmlFor="group-antialkoholiker">Antialkoholiker</label>
          <input
            id="group-antialkoholiker"
            type="number"
            inputMode="numeric"
            min={0}
            max={200}
            value={antialkoholiker}
            onChange={(event) => setAntialkoholiker(event.target.value)}
          />
          {createError && (
            <p className="error" role="alert">
              {createError}
            </p>
          )}
          <button type="submit" disabled={busy}>
            Gruppe erstellen
          </button>
        </form>
      </section>

      <section className="panel" aria-labelledby="join-heading">
        <h2 id="join-heading">Gruppe beitreten</h2>
        <form onSubmit={handleJoin} noValidate>
          <label htmlFor="join-input">Link oder Gruppen-ID</label>
          <input
            id="join-input"
            type="text"
            value={joinInput}
            onChange={(event) => setJoinInput(event.target.value)}
            placeholder="Einladungslink oder ID einfügen"
          />
          {joinError && (
            <p className="error" role="alert">
              {joinError}
            </p>
          )}
          <button type="submit">Beitreten</button>
        </form>
      </section>

      <section className="panel" aria-labelledby="local-groups-heading">
        <h2 id="local-groups-heading">Meine Gruppen auf diesem Gerät</h2>
        {localGroups.length === 0 ? (
          <p>Noch keine Gruppen auf diesem Gerät.</p>
        ) : (
          <ul className="group-list">
            {localGroups.map((entry) => (
              <li key={entry.groupId}>
                <span className="group-list-name">
                  {entry.name || 'Gruppe ohne Namen'}
                </span>
                <span className="group-list-id">{entry.groupId}</span>
                <span className="group-list-actions">
                  <button
                    type="button"
                    onClick={() => {
                      registerLocalGroup(entry.groupId);
                      onOpenGroup(entry.groupId);
                    }}
                  >
                    Öffnen
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveLocal(entry.groupId)}
                    aria-label={`Gruppe ${entry.name || 'ohne Namen'} von diesem Gerät entfernen`}
                  >
                    Entfernen
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
