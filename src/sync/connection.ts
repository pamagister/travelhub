/**
 * Connection status subscription (Phase 3, P3-W02; Phase 6, P6-W01).
 *
 * Wraps RTDB's `.info/connected` pseudo-node and combines it with the
 * browser's own `online`/`offline` events for display text only: the
 * RTDB signal stays authoritative for sync, while a browser-offline
 * event makes the status text switch to the offline wording
 * immediately. The status is informational and never blocks the UI
 * (D10 online-first: writes queue in the SDK while disconnected).
 *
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

/** German status texts shown on the group screen (D12, P6-W01). */
export const CONNECTION_STATUS_TEXT = {
  connecting: 'Verbinde…',
  online: 'Online',
  offline: 'Offline',
  syncFail: 'Sync-Fail',
} as const;

/** Display state of the single connection pill in the group header. */
export type ConnectionPillState = 'connecting' | 'online' | 'offline' | 'sync-fail';

/**
 * The header shows exactly one pill (#88): offline wins over a sync
 * failure (while offline nothing can sync anyway), which in turn
 * replaces the online label while a queued change has failed.
 */
export function connectionPillState(
  connected: boolean | null,
  hasSyncError: boolean,
): ConnectionPillState {
  if (connected === false) {
    return 'offline';
  }
  if (hasSyncError) {
    return 'sync-fail';
  }
  return connected === null ? 'connecting' : 'online';
}

/** German pill text for a `ConnectionPillState`. */
export function connectionPillText(state: ConnectionPillState): string {
  return state === 'sync-fail'
    ? CONNECTION_STATUS_TEXT.syncFail
    : connectionStatusText(state === 'online' ? true : state === 'offline' ? false : null);
}

/** Map an effective connection state to its German display text. */
export function connectionStatusText(
  connected: boolean | null,
): string {
  if (connected === null) {
    return CONNECTION_STATUS_TEXT.connecting;
  }
  return connected
    ? CONNECTION_STATUS_TEXT.online
    : CONNECTION_STATUS_TEXT.offline;
}

/**
 * Combine the RTDB signal (`null` = not yet known) with the browser's
 * `navigator.onLine` flag. Browser-offline always wins (the RTDB
 * socket cannot be up without a network); otherwise the RTDB signal
 * decides, staying `null` until its first callback.
 */
export function combineConnectionSignals(
  rtdbConnected: boolean | null,
  browserOnline: boolean,
): boolean | null {
  if (!browserOnline) {
    return false;
  }
  return rtdbConnected;
}

/** Current browser online flag; `true` when unknown (non-browser env). */
export function getBrowserOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/**
 * Subscribe to the browser `online`/`offline` events (display text
 * only). The callback fires immediately with the current flag and on
 * every event. No-op subscription outside a browser environment.
 */
export function subscribeBrowserOnline(
  callback: (online: boolean) => void,
): Unsubscribe {
  if (typeof window === 'undefined') {
    callback(true);
    return () => undefined;
  }
  callback(getBrowserOnline());
  const onOnline = (): void => callback(true);
  const onOffline = (): void => callback(false);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
}

/**
 * Subscribe to the effective connection state: RTDB `.info/connected`
 * combined with the browser online flag. Listener errors and
 * browser-offline both report `false`.
 */
export function subscribeConnectionStatus(
  callback: (connected: boolean | null) => void,
  database: Database = getFirebaseDatabase(),
): Unsubscribe {
  let rtdbConnected: boolean | null = null;
  let browserOnline = getBrowserOnline();
  const emit = (): void =>
    callback(combineConnectionSignals(rtdbConnected, browserOnline));
  const unsubscribeRtdb = subscribeConnected((connected) => {
    rtdbConnected = connected;
    emit();
  }, database);
  const unsubscribeBrowser = subscribeBrowserOnline((online) => {
    browserOnline = online;
    emit();
  });
  return () => {
    unsubscribeRtdb();
    unsubscribeBrowser();
  };
}
