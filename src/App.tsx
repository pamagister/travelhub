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
import type { GroupDatabase } from './data/repositories';
import type { CreateGroupInput, Unsubscribe } from './data/models';
import GroupScreen from './features/group/GroupScreen';
import HomeScreen from './features/group/HomeScreen';
import {
  HOME_HASH,
  buildGroupHash,
  parseHash,
  type Route,
} from './features/group/routing';
import { subscribeConnected } from './sync/connection';
import { getFirebaseDatabase } from './services/firebase';
import { ensureAnonymousUser, restoreAccount } from './services/auth';

function currentRoute(): Route {
  return parseHash(
    typeof window !== 'undefined' ? window.location.hash : '',
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => currentRoute());
  const [authUid, setAuthUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const databaseRef = useRef<GroupDatabase | null>(null);

  useEffect(() => {
    const onHashChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const getDatabase = useCallback((): GroupDatabase => {
    if (!databaseRef.current) {
      databaseRef.current = new RtdbGroupDatabase(getFirebaseDatabase());
    }
    return databaseRef.current;
  }, []);

  useEffect(() => {
    if (route.kind !== 'group') {
      setAuthUid(null);
      setAuthError(null);
      return;
    }
    let active = true;
    void ensureAnonymousUser().then((user) => {
      if (active) setAuthUid(user.uid);
    }).catch(() => {
      if (active) setAuthError('Die pseudonyme Anmeldung ist fehlgeschlagen. Bitte prüfe die Firebase-Authentifizierung.');
    });
    return () => { active = false; };
  }, [route]);

  const navigateToGroup = useCallback((groupId: string) => {
    window.location.hash = buildGroupHash(groupId);
  }, []);

  const navigateHome = useCallback(() => {
    window.location.hash = HOME_HASH;
  }, []);

  const handleCreateGroup = useCallback(
    async (input: CreateGroupInput): Promise<string> => {
      const user = await ensureAnonymousUser();
      return createGroupWith(getDatabase(), input, { ownerUid: user.uid });
    },
    [getDatabase],
  );

  const handleImportGroup = useCallback(
    async (input: unknown) => {
      const user = await ensureAnonymousUser();
      return importGroupWith(getDatabase(), input, { ownerUid: user.uid });
    },
    [getDatabase],
  );

  const handleSubscribeConnected = useCallback(
    (callback: (connected: boolean) => void): Unsubscribe =>
      subscribeConnected(callback),
    [],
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

  if (route.kind === 'group' && authError) {
    return <HomeScreen createGroup={handleCreateGroup} importGroup={handleImportGroup} onOpenGroup={navigateToGroup} restoreAccount={async (email, password) => { await restoreAccount(email, password); }} invalidLink={false} />;
  }

  if (route.kind === 'group' && groupRepositories && authUid) {
    return (
      <GroupScreen
        key={route.groupId}
        groupId={route.groupId}
        memberId={authUid}
        repositories={groupRepositories}
        subscribeToConnected={handleSubscribeConnected}
        onNavigateHome={navigateHome}
        catalog={catalog}
      />
    );
  }

  return (
    <>
      {route.kind === 'group' && (
        <p className="error" role="alert">
          {authError ?? (authUid ? 'Die Verbindung zur Gruppe konnte nicht aufgebaut werden.' : 'TravelHub wird sicher angemeldet …')}
        </p>
      )}
      <HomeScreen
        createGroup={handleCreateGroup}
        importGroup={handleImportGroup}
        restoreAccount={async (email, password) => { await restoreAccount(email, password); }}
        onOpenGroup={navigateToGroup}
        invalidLink={route.kind === 'invalid'}
      />
    </>
  );
}
