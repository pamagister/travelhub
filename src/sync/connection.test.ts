/**
 * Connection status helpers (P6-W01, D10): German status texts, the
 * RTDB/browser signal combination, and the browser online/offline
 * subscription. No Firebase network is involved — the pure helpers
 * and window events are driven directly.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  combineConnectionSignals,
  connectionPillState,
  connectionPillText,
  connectionStatusText,
  subscribeBrowserOnline,
} from './connection';

describe('connectionStatusText', () => {
  it('shows the concise online label', () => {
    expect(connectionStatusText(true)).toBe('Online');
  });

  it('shows the concise offline label', () => {
    expect(connectionStatusText(false)).toBe('Offline');
  });

  it('shows the connecting text while the RTDB signal is unknown', () => {
    expect(connectionStatusText(null)).toBe('Verbinde…');
  });
});

describe('combineConnectionSignals', () => {
  it('browser-offline always wins over the RTDB signal', () => {
    expect(combineConnectionSignals(true, false)).toBe(false);
    expect(combineConnectionSignals(null, false)).toBe(false);
    expect(combineConnectionSignals(false, false)).toBe(false);
  });

  it('otherwise follows the RTDB signal, including unknown', () => {
    expect(combineConnectionSignals(true, true)).toBe(true);
    expect(combineConnectionSignals(false, true)).toBe(false);
    expect(combineConnectionSignals(null, true)).toBeNull();
  });
});

describe('connectionPillState (#88)', () => {
  it('shows a single pill with offline winning over a sync failure', () => {
    expect(connectionPillState(false, true)).toBe('offline');
  });

  it('shows sync-fail when a change failed but the connection is up', () => {
    expect(connectionPillState(true, true)).toBe('sync-fail');
    expect(connectionPillState(null, true)).toBe('sync-fail');
  });

  it('falls back to connecting/online without a sync error', () => {
    expect(connectionPillState(null, false)).toBe('connecting');
    expect(connectionPillState(true, false)).toBe('online');
  });

  it('labels the sync-fail pill with a short visible and descriptive screen-reader text', () => {
    expect(connectionPillText('sync-fail')).toBe('Sync-Fail');
  });
});

describe('subscribeBrowserOnline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports immediately and on online/offline events, then unsubscribes', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const seen: boolean[] = [];
    const unsubscribe = subscribeBrowserOnline((online) => seen.push(online));
    expect(seen).toEqual([true]);

    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    expect(seen).toEqual([true, false, true]);

    unsubscribe();
    window.dispatchEvent(new Event('offline'));
    expect(seen).toEqual([true, false, true]);
  });
});
