/**
 * Connection status helpers (P6-W01, D10): German status texts, the
 * RTDB/browser signal combination, and the browser online/offline
 * subscription. No Firebase network is involved — the pure helpers
 * and window events are driven directly.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  combineConnectionSignals,
  connectionStatusText,
  subscribeBrowserOnline,
} from './connection';

describe('connectionStatusText', () => {
  it('shows the German online text', () => {
    expect(connectionStatusText(true)).toBe(
      'Online – Änderungen werden synchronisiert',
    );
  });

  it('shows the German offline text (queued, never blocking)', () => {
    expect(connectionStatusText(false)).toBe(
      'Offline – du siehst den zuletzt synchronisierten Stand. Änderungen werden beim nächsten Verbinden synchronisiert',
    );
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
