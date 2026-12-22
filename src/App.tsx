/**
 * App shell with hash-fragment routing (Phase 3, P3-W02; §6/D6).
 *
 * Routes: `#/` home (create/join/local registry) and `#/g/<groupId>`
 * (group screen). This component is the composition root: it creates
 * the Firebase database adapter lazily (only when a group action is
 * actually used) and injects the repositories into the screens, so UI
 * components never import `firebase/database` directly.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  createGroupWith,
  importGroupWith,
  repositoriesForGroup,
  RtdbGroupDatabase,
} from './data/rtdb';
import { CatalogRepository } from './data/catalog';
import { LocalFirstGroupDatabase } from './data/localFirst';
import {
  createLocalFirstStore,
  requestPersistentStorage,
} from './data/localStore';
import type { GroupDatabase } from './data/repositories';
import type { CreateGroupInput, GroupInfo, Unsubscribe } from './data/models';
import GroupScreen from './features/group/GroupScreen';
import HomeScreen from './features/group/HomeScreen';
import {
  HOME_HASH,
  buildGroupHash,
  parseHash,
  type Route,
} from './features/group/routing';
import {
  getBrowserOnline,
  subscribeBrowserOnline,
  subscribeConnected,
} from './sync/connection';
import { getFirebaseDatabase } from './services/firebase';
import { ensureAnonymousUser, restoreAccount } from './services/auth';
import { getLocalGroup } from './storage/groupRegistry';
import {
  getOrCreateMemberId,
  peekStoredMemberId,
} from './storage/memberIdentity';

function currentRoute(): Route {
  return parseHash(
    typeof window !== 'undefined' ? window.location.hash : '',
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => currentRoute());
  const [authUid, setAuthUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  // Outbox flush failures (#72, discreet since #88): the local-first
  // write already resolved optimistically, so a server rejection (e.g.
  // PERMISSION_DENIED) would otherwise only show in the console while
  // the UI looks synced. The failed entry's opId drives the yellow
  // "Sync-Fail" pill in the group header; dismissing it remembers the
  // opId so retries of the same entry do not resurrect the pill, and a
  // successful retry clears it automatically.
  const [syncError, setSyncError] = useState<{ opId: string } | null>(null);
  const dismissedSyncOpRef = useRef<string | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    getBrowserOnline(),
  );
  const databaseRef = useRef<GroupDatabase | null>(null);
  const authPromiseRef = useRef<ReturnType<typeof ensureAnonymousUser> | null>(null);

  useEffect(() => {
    const onHashChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const getDatabase = useCallback((): GroupDatabase => {
    if (!databaseRef.current) {
      // Local-first decorator (Phase 4, P4-W04): every repository now
      // reads from the persistent cache and queues writes offline.
      // The store falls back to memory when IndexedDB is unavailable.
      // Flush failures (e.g. genuine rule rejections) surface as the
      // discreet Sync-Fail pill (#88) — the queued entry retries on
      // reconnect and clears the pill when it succeeds.
      databaseRef.current = new LocalFirstGroupDatabase(
        new RtdbGroupDatabase(getFirebaseDatabase()),
        createLocalFirstStore(),
        {
          subscribeConnected,
          onFlushError: (error, entry) => {
            console.warn(
              `TravelHub: queued change could not be synced (${entry.op} ${entry.path}); it will retry on reconnect.`,
              error,
            );
            if (dismissedSyncOpRef.current !== entry.opId) {
              setSyncError({ opId: entry.opId });
            }
          },
          onFlushSuccess: (entry) => {
            setSyncError((current) =>
              current?.opId === entry.opId ? null : current,
            );
          },
        },
      );
    }
    return databaseRef.current;
  }, []);

  // Track the browser online flag: it drives both the offline hint
  // below and the auth retry when connectivity returns.
  useEffect(() => subscribeBrowserOnline(setBrowserOnline), []);

  // Ask the browser to exempt the local-first cache from eviction
  // when a group is first opened (P4-W01; fire-and-forget, guarded).
  const groupRouteId = route.kind === 'group' ? route.groupId : null;
  useEffect(() => {
    if (groupRouteId) {
      requestPersistentStorage();
    }
  }, [groupRouteId]);

  // Anonymous auth as a background concern (P3-W02): attempt it while
  // online, and retry automatically when the browser comes back online
  // and no UID is known yet. Offline, a locally known group can be
  // opened without waiting for this (see the render gate below).
  useEffect(() => {
    if (!browserOnline || authUid) {
      return;
    }
    // Share one in-flight sign-in promise across effect re-runs and
    // remounts: never abandon its result. (The previous boolean guard
    // plus an `active` cleanup flag could drop the resolved user when
    // the effect re-ran — e.g. a browser online flip — while sign-in
    // was still pending, leaving fresh joiners stuck on the auth gate
    // forever even though Firebase had answered successfully.)
    authPromiseRef.current ??= ensureAnonymousUser();
    const promise = authPromiseRef.current;
    void promise
      .then((user) => {
        if (authPromiseRef.current === promise) {
          authPromiseRef.current = null;
        }
        setAuthUid(user.uid);
        setAuthError(null);
        // Auth readiness is a flush trigger: writes queued before the
        // identity was restored (e.g. the startup outbox flush) may
        // have been denied unauthenticated and would otherwise wait
        // for the next write/reconnect.
        const db = databaseRef.current as
          | (GroupDatabase & { flushOutbox?: () => Promise<void> })
          | null;
        void db?.flushOutbox?.().catch(() => undefined);
      })
      .catch(() => {
        if (authPromiseRef.current === promise) {
          authPromiseRef.current = null;
        }
        setAuthError('Die pseudonyme Anmeldung ist fehlgeschlagen. Bitte prüfe die Firebase-Authentifizierung.');
      });
  }, [authUid, browserOnline]);

  const navigateToGroup = useCallback((groupId: string) => {
    window.location.hash = buildGroupHash(groupId);
  }, []);

  const navigateHome = useCallback(() => {
    window.location.hash = HOME_HASH;
  }, []);

  const handleCreateGroup = useCallback(
    async (input: CreateGroupInput): Promise<string> => {
      const user = await ensureAnonymousUser();
      return createGroupWith(getDatabase(), input, { ownerUid: user.uid, ownerMemberId: getOrCreateMemberId() });
    },
    [getDatabase],
  );

  const handleImportGroup = useCallback(
    async (input: unknown) => {
      const user = await ensureAnonymousUser();
      return importGroupWith(getDatabase(), input, { ownerUid: user.uid, ownerMemberId: getOrCreateMemberId() });
    },
    [getDatabase],
  );

  // "Quittieren" on the Sync-Fail pill (#88): hide the pill for this
  // failed change only; the queued entry keeps retrying in the
  // background and a later success needs no further action.
  const handleDismissSyncError = useCallback(() => {
    if (syncError) {
      dismissedSyncOpRef.current = syncError.opId;
    }
    setSyncError(null);
  }, [syncError]);

  const handleSubscribeConnected = useCallback(
    (callback: (connected: boolean) => void): Unsubscribe =>
      subscribeConnected(callback),
    [],
  );

  const handleSubscribeGroupInfo = useCallback(
    (
      groupId: string,
      callback: (info: GroupInfo | null) => void,
    ): Unsubscribe => {
      if (!authUid) return () => {};
      return repositoriesForGroup(getDatabase(), groupId).group.subscribeInfo(callback);
    },
    [authUid, getDatabase],
  );

  // Bundled catalog, loaded once at the app level and passed down to
  // the planning UI (P4-W02: CatalogRepository.loadBundled() data).
  const catalog = useMemo(() => CatalogRepository.loadBundled(), []);

  const groupRepositories = useMemo(() => {
    if (route.kind !== 'group') {
      return null;
    }
    // Home rendering never reaches this; the Firebase app initializes
    // here, on first entry into a valid group route.
    try {
      return repositoriesForGroup(getDatabase(), route.groupId);
    } catch {
      return null;
    }
  }, [route, getDatabase]);

  // Offline fallback (P3-W02): a group that is in this device's local
  // registry and an already-stored member ID are enough to open the
  // group screen while anonymous auth is still pending/offline. The
  // identity handshake inside GroupScreen defers until connectivity
  // returns; online behaviour (authUid present) is unchanged.
  const storedMemberId = peekStoredMemberId();
  const canOpenLocalGroup =
    route.kind === 'group' &&
    storedMemberId !== null &&
    getLocalGroup(route.groupId) !== undefined;

  if (
    route.kind === 'group' &&
    groupRepositories &&
    (authUid || canOpenLocalGroup)
  ) {
    return (
      <GroupScreen
        key={route.groupId}
        groupId={route.groupId}
        memberId={storedMemberId ?? getOrCreateMemberId()}
        authUid={authUid ?? undefined}
        repositories={groupRepositories}
        subscribeToConnected={handleSubscribeConnected}
        onNavigateHome={navigateHome}
        catalog={catalog}
        syncError={syncError !== null}
        onDismissSyncError={handleDismissSyncError}
      />
    );
  }

  return (
    <>
      {route.kind === 'group' && (
        <p className="error" role="alert">
          {!browserOnline && !authUid
            ? 'Du bist offline und kannst diese Gruppe auf diesem Gerät noch nicht öffnen. Verbinde dich wieder mit dem Internet, um die Gruppe zu laden. Bereits geladene Gruppen stehen auf der Startseite zur Verfügung.'
            : (authError ?? (authUid ? 'Die Verbindung zur Gruppe konnte nicht aufgebaut werden.' : 'TravelHub wird sicher angemeldet …'))}
        </p>
      )}
      <HomeScreen
        createGroup={handleCreateGroup}
        importGroup={handleImportGroup}
        subscribeGroupInfo={handleSubscribeGroupInfo}
        deviceId={authUid}
        restoreAccount={async (email, password) => {
          const user = await restoreAccount(email, password);
          setAuthUid(user.uid);
          return user.uid;
        }}
        onOpenGroup={navigateToGroup}
        invalidLink={route.kind === 'invalid'}
      />
    </>
  );
}
