import { beforeEach, describe, expect, it } from 'vitest';

import {
  DISPLAY_NAME_KEY,
  MEMBER_ID_KEY,
  createMemoryStorage,
  getOrCreateMemberId,
  getStoredDisplayName,
  peekClaimedGuestMemberId,
  peekGuestPickerPending,
  peekStoredMemberId,
  setClaimedGuestMemberId,
  setGuestPickerPending,
  setStoredDisplayName,
} from './memberIdentity';
import {
  GROUP_REGISTRY_KEY,
  getLocalGroup,
  listLocalGroups,
  registerLocalGroup,
  unregisterLocalGroup,
  updateLocalGroupArchived,
  updateLocalGroupName,
} from './groupRegistry';

const ID_A = 'A'.repeat(43);
const ID_B = 'B'.repeat(43);

beforeEach(() => {
  localStorage.clear();
});

describe('member identity (jsdom localStorage)', () => {
  it('creates a stable member ID on first use', () => {
    const first = getOrCreateMemberId();
    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(getOrCreateMemberId()).toBe(first);
    expect(localStorage.getItem(MEMBER_ID_KEY)).toBe(first);
  });

  it('peekStoredMemberId returns null when absent and never creates a key', () => {
    expect(peekStoredMemberId()).toBeNull();
    expect(localStorage.getItem(MEMBER_ID_KEY)).toBeNull();

    const storage = createMemoryStorage();
    expect(peekStoredMemberId(storage)).toBeNull();
    expect(storage.getItem(MEMBER_ID_KEY)).toBeNull();

    const created = getOrCreateMemberId(storage);
    expect(peekStoredMemberId(storage)).toBe(created);
    // Peeking is read-only: it does not rotate or rewrite the ID.
    expect(peekStoredMemberId(storage)).toBe(created);
    expect(storage.getItem(MEMBER_ID_KEY)).toBe(created);
  });

  it('round-trips the display name and clears it when empty', () => {
    expect(getStoredDisplayName()).toBeNull();
    expect(setStoredDisplayName('  Martina  ')).toBe('Martina');
    expect(getStoredDisplayName()).toBe('Martina');
    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe('Martina');
    expect(setStoredDisplayName('')).toBeNull();
    expect(getStoredDisplayName()).toBeNull();
    expect(setStoredDisplayName(null)).toBeNull();
  });

  it('caps the display name at 20 characters', () => {
    const long = 'x'.repeat(80);
    expect(setStoredDisplayName(long)).toHaveLength(20);
  });

  it('round-trips the guest-picker pending flag and claimed guest per group (#59)', () => {
    expect(peekGuestPickerPending(ID_A)).toBe(false);
    setGuestPickerPending(ID_A, true);
    expect(peekGuestPickerPending(ID_A)).toBe(true);
    expect(peekGuestPickerPending(ID_B)).toBe(false);
    setGuestPickerPending(ID_A, false);
    expect(peekGuestPickerPending(ID_A)).toBe(false);

    expect(peekClaimedGuestMemberId(ID_A)).toBeNull();
    setClaimedGuestMemberId(ID_A, 'guest-1');
    expect(peekClaimedGuestMemberId(ID_A)).toBe('guest-1');
    setClaimedGuestMemberId(ID_A, null);
    expect(peekClaimedGuestMemberId(ID_A)).toBeNull();
  });

  it('works against an injected in-memory storage', () => {
    const storage = createMemoryStorage();
    const id = getOrCreateMemberId(storage);
    expect(getOrCreateMemberId(storage)).toBe(id);
    setStoredDisplayName('InMemory', storage);
    expect(getStoredDisplayName(storage)).toBe('InMemory');
  });
});

describe('local group registry (jsdom localStorage)', () => {
  it('registers, re-opens (preserving joinedAt) and lists groups', () => {
    registerLocalGroup(ID_A, { name: 'Erste', now: 1000 });
    registerLocalGroup(ID_B, { name: 'Zweite', now: 2000 });
    registerLocalGroup(ID_A, { now: 3000 });

    const groups = listLocalGroups();
    expect(groups).toHaveLength(2);
    expect(getLocalGroup(ID_A)).toEqual({
      groupId: ID_A,
      name: 'Erste',
      joinedAt: 1000,
      lastOpenedAt: 3000,
    });
    expect(getLocalGroup(ID_B)?.joinedAt).toBe(2000);
    expect(JSON.parse(localStorage.getItem(GROUP_REGISTRY_KEY)!)).toHaveLength(2);
  });

  it('updates the cached name without touching timestamps', () => {
    registerLocalGroup(ID_A, { name: 'Alt', now: 1000 });
    updateLocalGroupName(ID_A, 'Neu');
    expect(getLocalGroup(ID_A)).toEqual({
      groupId: ID_A,
      name: 'Neu',
      joinedAt: 1000,
      lastOpenedAt: 1000,
    });
  });

  it('updates and clears the cached archive status without touching timestamps', () => {
    registerLocalGroup(ID_A, { name: 'Alt', now: 1000 });
    updateLocalGroupArchived(ID_A, true);
    expect(getLocalGroup(ID_A)).toEqual({
      groupId: ID_A,
      name: 'Alt',
      joinedAt: 1000,
      lastOpenedAt: 1000,
      archived: true,
    });
    updateLocalGroupArchived(ID_A, false);
    expect(getLocalGroup(ID_A)).toEqual({
      groupId: ID_A,
      name: 'Alt',
      joinedAt: 1000,
      lastOpenedAt: 1000,
    });
  });

  it('unregisters a group for this device only', () => {
    registerLocalGroup(ID_A, { now: 1000 });
    registerLocalGroup(ID_B, { now: 1000 });
    unregisterLocalGroup(ID_A);
    expect(listLocalGroups().map((g) => g.groupId)).toEqual([ID_B]);
  });

  it('rejects malformed group IDs', () => {
    expect(() => registerLocalGroup('nope')).toThrowError(/Invalid group ID/);
  });

  it('degrades to an empty registry on corrupt storage', () => {
    localStorage.setItem(GROUP_REGISTRY_KEY, '{not json');
    expect(listLocalGroups()).toEqual([]);
    localStorage.setItem(
      GROUP_REGISTRY_KEY,
      JSON.stringify([
        { groupId: 'invalid', name: 'X', joinedAt: 1, lastOpenedAt: 1 },
        { groupId: ID_A, name: 42, joinedAt: 'x', lastOpenedAt: null },
        'garbage',
        null,
      ]),
    );
    expect(listLocalGroups()).toEqual([
      { groupId: ID_A, name: '', joinedAt: 0, lastOpenedAt: 0 },
    ]);
  });
});
