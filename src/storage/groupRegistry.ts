/**
 * Local group registry / switcher storage (Phase 3, P3-W04; D10).
 *
 * `localStorage['travelhub:groups']` holds the groups this device has
 * created or joined, so the home screen can list and reopen them
 * without re-entering a link. The registry is purely local metadata —
 * it never grants access (the bearer link in the URL does).
 *
 * Corrupt or malformed stored JSON degrades to an empty registry
 * instead of throwing.
 */

import { isValidGroupId } from '../data/groupId';
import {
  createMemoryStorage,
  type StorageLike,
} from './memberIdentity';

export const GROUP_REGISTRY_KEY = 'travelhub:groups';

export interface LocalGroupRecord {
  groupId: string;
  name: string;
  joinedAt: number;
  lastOpenedAt: number;
  archived?: boolean;
}

function defaultStorage(): StorageLike {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage
      : createMemoryStorage();
  } catch {
    return createMemoryStorage();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNonNegative(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

/**
 * Read the registry. Malformed JSON, non-array payloads and records
 * without a well-formed group ID are ignored; duplicate IDs keep the
 * record with the latest `lastOpenedAt`.
 */
export function listLocalGroups(
  storage: StorageLike = defaultStorage(),
): LocalGroupRecord[] {
  let raw: string | null = null;
  try {
    raw = storage.getItem(GROUP_REGISTRY_KEY);
  } catch {
    return [];
  }
  if (!raw) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const byId = new Map<string, LocalGroupRecord>();
  for (const entry of parsed) {
    if (!isRecord(entry) || !isValidGroupId(entry.groupId)) {
      continue;
    }
    const record: LocalGroupRecord = {
      groupId: entry.groupId,
      name: typeof entry.name === 'string' ? entry.name.slice(0, 100) : '',
      joinedAt: toFiniteNonNegative(entry.joinedAt, 0),
      lastOpenedAt: toFiniteNonNegative(entry.lastOpenedAt, 0),
      ...(entry.archived === true ? { archived: true } : {}),
    };
    const existing = byId.get(record.groupId);
    if (!existing || record.lastOpenedAt >= existing.lastOpenedAt) {
      byId.set(record.groupId, record);
    }
  }
  return [...byId.values()];
}

function saveLocalGroups(
  groups: LocalGroupRecord[],
  storage: StorageLike,
): void {
  try {
    storage.setItem(GROUP_REGISTRY_KEY, JSON.stringify(groups));
  } catch {
    // Quota / privacy mode: the registry simply does not persist.
  }
}

/** Look up one registry record by group ID. */
export function getLocalGroup(
  groupId: string,
  storage: StorageLike = defaultStorage(),
): LocalGroupRecord | undefined {
  return listLocalGroups(storage).find((entry) => entry.groupId === groupId);
}

/**
 * Register (or re-open) a group on this device: creates the record with
 * `joinedAt = lastOpenedAt = now` on first sight, afterwards only
 * updates `lastOpenedAt` (and the name, when a non-empty one is given).
 * `joinedAt` is preserved across re-opens. Returns the full registry.
 */
export function registerLocalGroup(
  groupId: string,
  options: { name?: string; now?: number; storage?: StorageLike } = {},
): LocalGroupRecord[] {
  if (!isValidGroupId(groupId)) {
    throw new TypeError(`Invalid group ID: ${JSON.stringify(groupId)}`);
  }
  const storage = options.storage ?? defaultStorage();
  const now = options.now ?? Date.now();
  const groups = listLocalGroups(storage);
  const existing = groups.find((entry) => entry.groupId === groupId);
  if (existing) {
    existing.lastOpenedAt = now;
    if (options.name?.trim()) {
      existing.name = options.name.trim().slice(0, 100);
    }
  } else {
    groups.push({
      groupId,
      name: options.name?.trim().slice(0, 100) ?? '',
      joinedAt: now,
      lastOpenedAt: now,
    });
  }
  saveLocalGroups(groups, storage);
  return groups;
}

/** Update the locally cached name of a registered group (if present). */
export function updateLocalGroupName(
  groupId: string,
  name: string,
  storage: StorageLike = defaultStorage(),
): LocalGroupRecord[] {
  const groups = listLocalGroups(storage);
  const existing = groups.find((entry) => entry.groupId === groupId);
  if (existing && name.trim() && existing.name !== name) {
    existing.name = name.trim().slice(0, 100);
    saveLocalGroups(groups, storage);
  }
  return groups;
}

/** Update the locally cached archive status without touching timestamps. */
export function updateLocalGroupArchived(
  groupId: string,
  archived: boolean,
  storage: StorageLike = defaultStorage(),
): LocalGroupRecord[] {
  const groups = listLocalGroups(storage);
  const existing = groups.find((entry) => entry.groupId === groupId);
  if (!existing || (existing.archived === true) === archived) {
    return groups;
  }
  if (archived) {
    existing.archived = true;
  } else {
    delete existing.archived;
  }
  saveLocalGroups(groups, storage);
  return groups;
}

/** Remove a group from this device only (the group itself is untouched). */
export function unregisterLocalGroup(
  groupId: string,
  storage: StorageLike = defaultStorage(),
): LocalGroupRecord[] {
  const groups = listLocalGroups(storage).filter(
    (entry) => entry.groupId !== groupId,
  );
  saveLocalGroups(groups, storage);
  return groups;
}
