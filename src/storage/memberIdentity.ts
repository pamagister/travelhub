/**
 * Per-device member identity (Phase 3, P3-W02; §9/D3/D6).
 *
 * There are no accounts: each device owns a random member ID plus an
 * optional display name, both in `localStorage`. The member ID is what
 * gets written to `groups/{groupId}/members/{memberId}`; the display
 * name is used for "completed by" attribution (Phase 5).
 *
 * Storage access is wrapped so a blocked/full `localStorage` (private
 * mode, quota) degrades to in-memory behaviour instead of crashing.
 */

import { LIMITS } from '../data/models';

export const MEMBER_ID_KEY = 'travelhub:memberId';
export const DISPLAY_NAME_KEY = 'travelhub:displayName';

/** Minimal storage surface (real `localStorage` or an in-memory fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** In-memory fallback used when `localStorage` is unavailable. */
export function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function safeGet(storage: StorageLike | null, key: string): string | null {
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(
  storage: StorageLike | null,
  key: string,
  value: string,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    // Quota / privacy mode: identity simply does not persist.
  }
}

function safeRemove(storage: StorageLike | null, key: string): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(key);
  } catch {
    // Ignore: nothing sensible to do when removal itself fails.
  }
}

/** Generate a random UUID (crypto.randomUUID with a manual fallback). */
export function generateMemberId(): string {
  const maybeRandomUUID = (
    crypto as { randomUUID?: unknown }
  ).randomUUID;
  if (typeof maybeRandomUUID === 'function') {
    return (maybeRandomUUID as () => string).call(crypto);
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Return this device's member ID, creating and persisting one on first
 * use. The ID is stable across calls (and groups) for the device.
 */
export function getOrCreateMemberId(
  storage: StorageLike = defaultStorage() ?? createMemoryStorage(),
): string {
  const existing = safeGet(storage, MEMBER_ID_KEY)?.trim();
  if (existing) {
    return existing;
  }
  const created = generateMemberId();
  safeSet(storage, MEMBER_ID_KEY, created);
  return created;
}

/**
 * Return the already-stored member ID without creating one (`null` when
 * none was stored yet). Read-only counterpart of `getOrCreateMemberId`,
 * used by the offline auth gate in `App.tsx`, which must not mint a new
 * identity while offline.
 */
export function peekStoredMemberId(
  storage: StorageLike = defaultStorage() ?? createMemoryStorage(),
): string | null {
  const existing = safeGet(storage, MEMBER_ID_KEY)?.trim();
  return existing ? existing : null;
}

/** Persist a known stable member ID after account recovery. */
export function setMemberId(memberId: string): void {
  if (!memberId.trim()) throw new TypeError('Member ID must not be empty');
  safeSet(defaultStorage(), MEMBER_ID_KEY, memberId);
}

/** The stored display name, or `null` when none was given (yet). */
export function getStoredDisplayName(
  storage: StorageLike = defaultStorage() ?? createMemoryStorage(),
): string | null {
  const value = safeGet(storage, DISPLAY_NAME_KEY)?.trim();
  if (!value) {
    return null;
  }
  return value.slice(0, LIMITS.displayNameMaxLength);
}

/**
 * Store the display name (trimmed, capped). Empty/`null` clears it.
 * Returns the effective stored value after the operation.
 */
export function setStoredDisplayName(
  name: string | null,
  storage: StorageLike = defaultStorage() ?? createMemoryStorage(),
): string | null {
  const cleaned = name?.trim().slice(0, LIMITS.displayNameMaxLength) ?? '';
  if (!cleaned) {
    safeRemove(storage, DISPLAY_NAME_KEY);
    return null;
  }
  safeSet(storage, DISPLAY_NAME_KEY, cleaned);
  return cleaned;
}
