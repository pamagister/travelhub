/**
 * Connection status subscription (Phase 3, P3-W02; minimal for now).
 *
 * Wraps RTDB's `.info/connected` pseudo-node. The full sync-status UI
 * is Phase 6 (P6-W01, D10); the group screen currently shows a simple
 * German connected/offline text derived from this subscription.
 * This module lives in the sync layer and is the only non-repository
 * place allowed to talk to `firebase/database` directly.
 */

import { onValue, ref } from 'firebase/database';

import type { Unsubscribe } from '../data/models';
import { getFirebaseDatabase } from '../services/firebase';
import type { Database } from 'firebase/database';

/**
 * Subscribe to RTDB connectivity. The callback receives `true`/`false`;
 * listener errors are reported as `false` (offline) rather than thrown.
 * The database handle can be injected for tests.
 */
export function subscribeConnected(
  callback: (connected: boolean) => void,
  database: Database = getFirebaseDatabase(),
): Unsubscribe {
  return onValue(
    ref(database, '.info/connected'),
    (snapshot) => callback(snapshot.val() === true),
    () => callback(false),
  );
}
