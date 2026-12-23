/**
 * PWA install prompt state for the mobile install hint.
 *
 * TravelHub is already installable (manifest + service worker from
 * `vite-plugin-pwa`); this module only captures Chromium's
 * `beforeinstallprompt` event early so the hint component can call
 * `prompt()` on a user tap instead of missing the event, tracks
 * whether the hint was dismissed on this device, and classifies the
 * platform for the mobile-only visibility rule.
 */

export const PWA_INSTALL_DISMISSED_KEY = 'travelhub:pwa-install-hint-dismissed';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaInstallSnapshot {
  promptAvailable: boolean;
  dismissed: boolean;
}

export interface PwaPlatform {
  isIos: boolean;
  isMobile: boolean;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function peekPwaInstallDismissed(
  storage: StorageLike | null = defaultStorage(),
): boolean {
  try {
    return storage?.getItem(PWA_INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function storePwaInstallDismissed(
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(PWA_INSTALL_DISMISSED_KEY, '1');
  } catch {
    // Blocked storage: dismissal simply lasts for this session.
  }
}

/** True when the app runs as an installed PWA (not in a browser tab). */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    for (const query of ['(display-mode: standalone)', '(display-mode: fullscreen)', '(display-mode: minimal-ui)']) {
      try {
        if (window.matchMedia(query).matches) return true;
      } catch {
        // Ignore unsupported queries.
      }
    }
  }
  // iOS Safari exposes `navigator.standalone` instead of display-mode.
  return (navigator as Navigator & { standalone?: unknown }).standalone === true;
}

/**
 * Mobile-only classification: iOS (incl. iPadOS desktop UA with touch),
 * Android, or a coarse-pointer device in a narrow viewport. Desktop
 * stays excluded even in a narrow window or with a prompt event.
 */
export function detectPwaPlatform(
  userAgent: string,
  maxTouchPoints: number,
  coarsePointer: boolean,
  narrowViewport: boolean,
): PwaPlatform {
  const isIos = /iPhone|iPad|iPod/.test(userAgent)
    || (/Macintosh/.test(userAgent) && maxTouchPoints > 0);
  const isAndroid = /Android/.test(userAgent);
  return {
    isIos,
    isMobile: isIos || isAndroid || (coarsePointer && narrowViewport),
  };
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let snapshot: PwaInstallSnapshot = { promptAvailable: false, dismissed: false };
let initialized = false;
const listeners = new Set<() => void>();

function emit(patch: Partial<PwaInstallSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return snapshot;
}

export function subscribePwaInstall(listener: () => void): () => void {
  // Subscribing at App start guarantees the prompt event is captured
  // before the hint components mount (e.g. deep links into a group).
  initializePwaInstallPrompt();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function initializePwaInstallPrompt(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  snapshot = { promptAvailable: deferredPrompt !== null, dismissed: peekPwaInstallDismissed() };
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit({ promptAvailable: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    storePwaInstallDismissed();
    emit({ promptAvailable: false, dismissed: true });
  });
}

/**
 * Consume the deferred prompt (single-use in Chromium) and report the
 * user's choice, or `null` when no prompt was available.
 */
export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | null> {
  const event = deferredPrompt;
  if (!event) return null;
  deferredPrompt = null;
  emit({ promptAvailable: false });
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome;
}

/** Dismiss the home hint permanently on this device (origin-scoped). */
export function dismissPwaInstallHint(): void {
  storePwaInstallDismissed();
  if (!snapshot.dismissed) emit({ dismissed: true });
}
