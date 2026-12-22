/**
 * Repository adapters against an in-memory fake `GroupDatabase` (no
 * network). The fake implements the same port as the RTDB adapter with
 * RTDB-like semantics: path-addressed trees, `null` = missing, listeners
 * fire immediately and on writes affecting their subtree. The tests pin
 * the §8 write contract: create-group is one atomic update, every other
 * setter writes only its own leaf/record and never clobbers siblings,
 * and member upserts preserve `joinedAt`.
 */

import { describe, expect, it } from 'vitest';

import type { Plan, SurveyResponses } from './models';
import {
  createGroupWith,
  repositoriesForGroup,
} from './rtdb';
import { FakeGroupDatabase } from './fakeGroupDatabase';

const GROUP_ID = 'A'.repeat(43);
const OTHER_GROUP_ID = 'B'.repeat(43);

async function seededDb(): Promise<{
  db: FakeGroupDatabase;
  repos: ReturnType<typeof repositoriesForGroup>;
}> {
  const db = new FakeGroupDatabase();
  await createGroupWith(
    db,
    { name: 'Testgruppe', personen: 9, tage: 7, antialkoholiker: 2 },
    { groupId: GROUP_ID, now: 1000 },
  );
  db.writes.length = 0;
  return { db, repos: repositoriesForGroup(db, GROUP_ID) };
}

describe('createGroupWith', () => {
  it('writes info+params in ONE atomic update at the group root', async () => {
    const db = new FakeGroupDatabase();
    const groupId = await createGroupWith(
      db,
      { name: '  Ostsee-Törn  ', personen: 9, tage: 7, antialkoholiker: 2 },
      { groupId: GROUP_ID, now: 1234 },
    );

    expect(groupId).toBe(GROUP_ID);
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0]).toEqual({
      op: 'update',
      path: `groups/${GROUP_ID}`,
      updates: {
        'info/name': 'Ostsee-Törn',
        'info/schemaVersion': 1,
        'info/createdAt': 1234,
        'info/updatedAt': 1234,
        'params/personen': 9,
        'params/tage': 7,
        'params/antialkoholiker': 2,
        'joinOptions/ready': true,
        'joinOptions/joinClosed': false,
        'joinOptions/guests': {},
      },
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/info`)).toEqual({
      name: 'Ostsee-Törn',
      schemaVersion: 1,
      createdAt: 1234,
      updatedAt: 1234,
    });
  });

  it('writes an optional description when creating a group', async () => {
    const db = new FakeGroupDatabase();
    await createGroupWith(
      db,
      {
        name: 'Mit Beschreibung',
        description: '  Zwei Tage Ostsee  ',
        personen: 4,
        tage: 2,
        antialkoholiker: 0,
      },
      { groupId: GROUP_ID, now: 1000 },
    );
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/description`)).toBe('Zwei Tage Ostsee');
  });

  it('generates a valid ID by default and rejects an empty name', async () => {
    const db = new FakeGroupDatabase();
    const groupId = await createGroupWith(db, {
      name: 'X',
      personen: 1,
      tage: 1,
      antialkoholiker: 0,
    });
    expect(groupId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(
      createGroupWith(db, { name: '  ', personen: 1, tage: 1, antialkoholiker: 0 }),
    ).rejects.toThrowError(/Group name must not be empty/);
  });
});

describe('group repository leaf writes', () => {
  it('setPersonen writes only its leaf and clobbers no siblings', async () => {
    const { db, repos } = await seededDb();
    await repos.group.setPersonen(5);

    expect(db.writes).toEqual([
      { op: 'set', path: `groups/${GROUP_ID}/params/personen`, value: 5 },
    ]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/params`)).toEqual({
      personen: 5,
      tage: 7,
      antialkoholiker: 2,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/name`)).toBe('Testgruppe');
  });

  it('setName updates only name+updatedAt leaves', async () => {
    const { db, repos } = await seededDb();
    await repos.group.setName('Neuer Name');

    expect(db.snapshotAt(`groups/${GROUP_ID}/info/name`)).toBe('Neuer Name');
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/schemaVersion`)).toBe(1);
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/createdAt`)).toBe(1000);
    const updatedAt = db.snapshotAt(`groups/${GROUP_ID}/info/updatedAt`);
    expect(typeof updatedAt).toBe('number');
    expect(updatedAt as number).toBeGreaterThan(1000);
    expect(db.snapshotAt(`groups/${GROUP_ID}/params`)).toEqual({
      personen: 9,
      tage: 7,
      antialkoholiker: 2,
    });
  });

  it('setGroupDescription writes only the description leaf and clears it when empty', async () => {
    const { db, repos } = await seededDb();
    await repos.group.setGroupDescription('  Zwei Tage  ');
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/description`)).toBe('Zwei Tage');
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/name`)).toBe('Testgruppe');
    expect(db.snapshotAt(`groups/${GROUP_ID}/params`)).toEqual({
      personen: 9,
      tage: 7,
      antialkoholiker: 2,
    });

    await repos.group.setGroupDescription('   ');
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/description`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/name`)).toBe('Testgruppe');
  });

  it('archives and reactivates a group through its info record', async () => {
    const { db, repos } = await seededDb();
    await repos.group.setArchived(true);
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/archived`)).toBe(true);

    await repos.group.setArchived(false);
    expect(db.snapshotAt(`groups/${GROUP_ID}/info/archived`)).toBeNull();
  });

  it('publishes only unassigned guest names when the join setting is saved', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${GROUP_ID}`, {
      'members/guest-free/joinedAt': 1,
      'members/guest-free/displayName': 'Freier Gast',
      'members/guest-free/isAlias': true,
      'members/guest-assigned/joinedAt': 2,
      'members/guest-assigned/displayName': 'Vorab zugewiesen',
      'members/guest-assigned/isAlias': true,
      'uidMembers/uid-assigned': 'guest-assigned',
    });
    await repos.group.setJoinClosed(true);

    expect(db.snapshotAt(`groups/${GROUP_ID}/joinOptions`)).toEqual({
      ready: true,
      joinClosed: true,
      guests: { 'guest-free': 'Freier Gast' },
    });
    const options: Array<{ ready: boolean; joinClosed: boolean; guests: Record<string, string> }> = [];
    const unsubscribe = repos.group.subscribeJoinOptions((value) => options.push(value));
    expect(options).toEqual([
      { ready: true, joinClosed: true, guests: { 'guest-free': 'Freier Gast' } },
    ]);
    unsubscribe();
  });

  it('deleteGroup removes only this group subtree', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${OTHER_GROUP_ID}`, {
      'info/name': 'Andere',
      'info/schemaVersion': 1,
      'info/createdAt': 1,
      'info/updatedAt': 1,
      'params/personen': 2,
      'params/tage': 3,
      'params/antialkoholiker': 0,
    });
    await repos.group.deleteGroup();
    expect(db.snapshotAt(`groups/${GROUP_ID}`)).toBeNull();
    expect(db.snapshotAt(`groups/${OTHER_GROUP_ID}/info/name`)).toBe('Andere');
    expect(db.writes.at(-1)).toEqual({
      op: 'remove',
      path: `groups/${GROUP_ID}`,
    });
  });
});

describe('bring-list repository', () => {
  it('creates item fields without replacing existing member assignments', async () => {
    const { db, repos } = await seededDb();
    const itemPath = `groups/${GROUP_ID}/bringItems/default-dish-towels`;
    await db.set(itemPath, {
      name: 'Geschirrtücher',
      requiredQuantity: 3,
      unit: 'Stück',
      active: true,
      createdBy: 'member-1',
      createdAt: 1000,
      assignments: {
        'member-2': { memberId: 'member-2', quantity: 3 },
      },
    });
    db.writes.length = 0;

    await repos.bringItems.createBringItem({
      id: 'default-dish-towels',
      name: 'Geschirrtücher',
      requiredQuantity: 3,
      unit: 'Stück',
      active: true,
      createdBy: 'member-1',
      createdAt: 2000,
    });

    expect(db.writes).toEqual([{
      op: 'update',
      path: itemPath,
      updates: {
        name: 'Geschirrtücher',
        requiredQuantity: 3,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 2000,
      },
    }]);
    expect(db.snapshotAt(`${itemPath}/assignments/member-2`)).toEqual({
      memberId: 'member-2',
      quantity: 3,
    });
  });
});

describe('plan repository', () => {
  it('selection and beverage writes are single leaves', async () => {
    const { db, repos } = await seededDb();
    await repos.plan.setBreakfastCount('frueh1', 7);
    await repos.plan.setBeverageValue('wasser-still', 1.6);
    await repos.plan.setDrinkRounds('gin-tonic', 4);

    expect(db.writes).toEqual([
      {
        op: 'set',
        path: `groups/${GROUP_ID}/selections/breakfast/frueh1`,
        value: 7,
      },
      {
        op: 'set',
        path: `groups/${GROUP_ID}/selections/beverages/wasser-still`,
        value: 1.6,
      },
      {
        op: 'set',
        path: `groups/${GROUP_ID}/selections/drinkRounds/gin-tonic`,
        value: 4,
      },
    ]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/params`)).toEqual({
      personen: 9,
      tage: 7,
      antialkoholiker: 2,
    });
  });

  it('subscribePlan emits parsed plans and reacts to leaf writes', async () => {
    const { repos } = await seededDb();
    const plans: Plan[] = [];
    const unsubscribe = repos.plan.subscribePlan((plan) => plans.push(plan));
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      personen: 9,
      tage: 7,
      antialkoholiker: 2,
      breakfast: {},
    });

    await repos.plan.setSnackCount('snack1', 1);
    expect(plans.at(-1)?.snacks).toEqual({ snack1: 1 });
    await repos.group.setTage(10);
    expect(plans.at(-1)?.tage).toBe(10);
    unsubscribe();
  });
});

describe('members repository', () => {
  it('creates a new named membership only when explicitly requested', async () => {
    const { db, repos } = await seededDb();
    await expect(repos.members.joinAsNew('uid-new', 'member-new', '  Paul Chrome  ')).resolves.toBeUndefined();
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/uid-new`)).toBe('member-new');
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-new`)).toMatchObject({
      displayName: 'Paul Chrome',
    });

    db.writes.length = 0;
    await expect(repos.members.joinAsNew('uid-blank', 'member-blank', '   ')).rejects.toThrow(/must not be empty/);
    await expect(repos.members.joinAsNew('uid-long', 'member-long', '123456789012345678901')).rejects.toThrow(/at most 20/);
    expect(db.writes).toHaveLength(0);
  });

  it('claims a free guest in two writes with the required joining name', async () => {
    const { db, repos } = await seededDb();
    await repos.members.createAlias('guest-1', 'Vorab angelegt');
    db.writes.length = 0;

    await repos.members.claimGuest('uid-new', 'guest-1', 'Paul Chrome');

    // Mapping first, then transformation + guest-index consumption: the
    // rules bind via the pre-write mapping, so one atomic update is denied.
    expect(db.writes).toEqual([
      {
        op: 'set',
        path: `groups/${GROUP_ID}/uidMembers/uid-new`,
        value: 'guest-1',
      },
      {
        op: 'update',
        path: `groups/${GROUP_ID}`,
        updates: {
          'members/guest-1/displayName': 'Paul Chrome',
          'members/guest-1/isAlias': null,
          'members/guest-1/wasAlias': true,
          'joinOptions/guests/guest-1': null,
        },
      },
    ]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/guest-1`)).toMatchObject({
      displayName: 'Paul Chrome',
      wasAlias: true,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/uid-new`)).toBe('guest-1');
    expect(db.snapshotAt(`groups/${GROUP_ID}/joinOptions/guests/guest-1`)).toBeNull();

    db.writes.length = 0;
    await expect(repos.members.claimGuest('uid-second', 'guest-1', 'Second Person')).rejects.toThrow(/no longer available/);
    expect(db.writes).toHaveLength(0);
  });

  it('creates the member once, then preserves joinedAt on renames', async () => {
    const { db, repos } = await seededDb();
    await repos.members.upsertMember('member-1', 'Martina');
    const afterCreate = db.snapshotAt(
      `groups/${GROUP_ID}/members/member-1`,
    ) as { displayName: string; joinedAt: number };
    expect(afterCreate.displayName).toBe('Martina');
    expect(afterCreate.joinedAt).toBeGreaterThan(0);

    const writeCount = db.writes.length;
    // Unchanged name: no write at all.
    await repos.members.upsertMember('member-1', 'Martina');
    await repos.members.upsertMember('member-1');
    expect(db.writes.length).toBe(writeCount);

    await repos.members.upsertMember('member-1', 'Martinaa');
    expect(db.writes.at(-1)).toEqual({
      op: 'set',
      path: `groups/${GROUP_ID}/members/member-1/displayName`,
      value: 'Martinaa',
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-1`)).toEqual({
      displayName: 'Martinaa',
      joinedAt: afterCreate.joinedAt,
    });
  });

  it('supports nameless members and clearing the name', async () => {
    const { db, repos } = await seededDb();
    await repos.members.upsertMember('member-2');
    const created = db.snapshotAt(
      `groups/${GROUP_ID}/members/member-2`,
    ) as Record<string, unknown>;
    expect(created).not.toHaveProperty('displayName');
    expect(typeof created.joinedAt).toBe('number');

    await repos.members.setDisplayName('member-2', 'Max');
    await repos.members.setDisplayName('member-2', null);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-2`)).toEqual({
      joinedAt: created.joinedAt,
    });
  });

  it('creates the member when the pre-write read is permission-denied (WP1 join)', async () => {
    const { db, repos } = await seededDb();
    // Simulate the member-only read rules for a joining user: the
    // `uidMembers` mapping exists (written by registerIdentity), but
    // `members/{id}` cannot be read until the record is created.
    const denied = new Error('Permission denied') as Error & { code: string };
    denied.code = 'PERMISSION_DENIED';
    const originalOnce = db.once.bind(db);
    db.once = async (path: string) => {
      if (path === `groups/${GROUP_ID}/members/member-join`) throw denied;
      return originalOnce(path);
    };

    await repos.members.registerIdentity('uid-join', 'member-join');
    await repos.members.upsertMember('member-join', 'Neu');

    const created = db.snapshotAt(
      `groups/${GROUP_ID}/members/member-join`,
    ) as { displayName: string; joinedAt: number };
    expect(created.displayName).toBe('Neu');
    expect(typeof created.joinedAt).toBe('number');

    // Non-permission read failures still propagate instead of creating.
    db.once = async () => {
      throw new Error('boom');
    };
    await expect(repos.members.upsertMember('member-join', 'Neu')).rejects.toThrow('boom');
  });
});

describe('member deletion', () => {
  it('atomically removes the member, all UID mappings, admin role and bring-list assignments', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${GROUP_ID}`, {
      'members/member-1/joinedAt': 1,
      'members/member-2/joinedAt': 2,
      'uidMembers/old-device': 'member-2',
      'uidMembers/new-device': 'member-2',
      'admins/member-1': true,
      'admins/member-2': true,
      'admins/_count': 2,
      'bringItems/item-1/name': 'Zelt',
      'bringItems/item-1/requiredQuantity': 1,
      'bringItems/item-1/unit': 'Stück',
      'bringItems/item-1/active': true,
      'bringItems/item-1/createdBy': 'member-1',
      'bringItems/item-1/createdAt': 1,
      'bringItems/item-1/assignments/member-2/memberId': 'member-2',
      'bringItems/item-1/assignments/member-2/quantity': 1,
      'shoppingState/item-a/completed': true,
      'shoppingState/item-a/completedBy': 'member-2',
      'shoppingState/item-a/completedByName': 'Ron',
      'shoppingState/item-a/completedAt': 10,
      'survey/member-2/diet': 'vegan',
      'survey/member-2/beverages/bier': 'much',
      'survey/member-2/dishVotes/pizza': 'prefer',
    });
    await repos.members.deleteMember('member-2', 'member-1');

    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-2`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-2`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/admins`)).toEqual({ 'member-1': true, _count: 1 });
    expect(db.snapshotAt(`groups/${GROUP_ID}/bringItems/item-1/assignments`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/shoppingState/item-a/completedByName`)).toBe('Ron');
    const lastWrite = db.writes.at(-1);
    expect(lastWrite?.op).toBe('update');
    expect(lastWrite?.path).toBe(`groups/${GROUP_ID}`);
    expect(lastWrite?.updates).toEqual(
      expect.objectContaining({ 'survey/member-2': null }),
    );
  });

  it('refuses self-deletion and deletion of the last administrator', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${GROUP_ID}`, {
      'members/member-1/joinedAt': 1,
      'members/member-2/joinedAt': 2,
      'admins/member-1': true,
      'admins/_count': 1,
    });
    await expect(repos.members.deleteMember('member-1', 'member-1')).rejects.toThrow(/own group membership/);
    await expect(repos.members.deleteMember('member-1', 'member-2')).rejects.toThrow(/last group administrator/);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-1`)).not.toBeNull();
  });

  it('leaveGroup removes the own membership and unlinks the UID afterwards', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${GROUP_ID}`, {
      'members/member-1/joinedAt': 1,
      'members/member-2/joinedAt': 2,
      'uidMembers/uid-1': 'member-1',
      'admins/member-1': true,
      'admins/member-2': true,
      'admins/_count': 2,
      'bringItems/item-1/name': 'Zelt',
      'bringItems/item-1/requiredQuantity': 1,
      'bringItems/item-1/unit': 'Stück',
      'bringItems/item-1/active': true,
      'bringItems/item-1/createdBy': 'member-2',
      'bringItems/item-1/createdAt': 1,
      'bringItems/item-1/assignments/member-1/memberId': 'member-1',
      'survey/member-1/diet': 'vegan',
    });

    await repos.members.leaveGroup('member-1', 'member-1');

    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-1`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-1`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/admins`)).toEqual({ 'member-2': true, _count: 1 });
    expect(db.snapshotAt(`groups/${GROUP_ID}/bringItems/item-1/assignments`)).toBeNull();
    // The UID mapping unlink is a separate, later write than the removal.
    const lastWrite = db.writes.at(-1);
    expect(lastWrite?.op).toBe('update');
    expect(lastWrite?.updates).toEqual({ 'uidMembers/uid-1': null });
  });

  it('leaveGroup refuses leaving for another member and as the last administrator', async () => {
    const { db, repos } = await seededDb();
    await db.update(`groups/${GROUP_ID}`, {
      'members/member-1/joinedAt': 1,
      'members/member-2/joinedAt': 2,
      'admins/member-1': true,
      'admins/_count': 1,
    });

    await expect(repos.members.leaveGroup('member-2', 'member-1')).rejects.toThrow(/only leave the group with your own/);
    await expect(repos.members.leaveGroup('member-1', 'member-1')).rejects.toThrow(/last group administrator cannot leave/);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-1`)).not.toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/member-2`)).not.toBeNull();
  });
});

describe('admin management', () => {
  it('updates the admin count atomically and prevents removing the last admin', async () => {
    const { db, repos } = await seededDb();
    await db.set(`groups/${GROUP_ID}/admins/member-1`, true);
    await db.set(`groups/${GROUP_ID}/admins/_count`, 1);
    await expect(repos.members.setAdmin('member-1', false)).rejects.toThrow(/last group administrator/);
    await repos.members.setAdmin('member-2', true);
    expect(db.snapshotAt(`groups/${GROUP_ID}/admins`)).toEqual({
      'member-1': true,
      _count: 2,
      'member-2': true,
    });
    await repos.members.setAdmin('member-2', false);
    expect(db.snapshotAt(`groups/${GROUP_ID}/admins`)).toEqual({
      'member-1': true,
      _count: 1,
    });
  });
});

describe('stable member identity mapping', () => {
  it('registers a UID once and rejects reassignment through self-registration', async () => {
    const { db, repos } = await seededDb();
    await repos.members.upsertMember('member-1', 'Martina');
    await repos.members.registerIdentity('firebase-uid-1', 'member-1');
    await expect(repos.members.registerIdentity('firebase-uid-1', 'member-2')).rejects.toThrow(/already assigned/);
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/firebase-uid-1`)).toBe('member-1');
  });

  it('notifies a recovered device when an admin assigns its UID to an existing member', async () => {
    const { db, repos } = await seededDb();
    await repos.members.upsertMember('member-1', 'Martina');
    const observed: Array<string | null> = [];
    const unsubscribe = repos.members.subscribeIdentity('firebase-uid-2', (id) => observed.push(id));
    await repos.members.assignIdentity('firebase-uid-2', 'member-1');
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/firebase-uid-2`)).toBe('member-1');
    expect(observed).toEqual([null, 'member-1']);
    await expect(repos.members.assignIdentity('firebase-uid-3', 'missing-member')).rejects.toThrow(/missing member/);
    unsubscribe();
  });
});

describe('guest claiming and releasing (#59)', () => {
  async function seededGuest() {
    const { db, repos } = await seededDb();
    await repos.members.registerIdentity('uid-new', 'placeholder-1');
    await repos.members.upsertMember('placeholder-1');
    await repos.members.createAlias('guest-1', 'Familie Müller');
    await repos.members.setAdmin('guest-1', true);
    const aliasBefore = db.snapshotAt(`groups/${GROUP_ID}/members/guest-1`) as {
      displayName: string;
      joinedAt: number;
    };
    db.writes.length = 0;
    return { db, repos, aliasBefore };
  }

  it('claims in two group-root updates and preserves the alias record', async () => {
    const { db, repos, aliasBefore } = await seededGuest();

    await repos.members.claimAlias('uid-new', 'placeholder-1', 'guest-1');

    // Remap + placeholder removal first, then flag flips + guest-index
    // consumption (rules bind via the pre-write mapping; see claimGuest).
    expect(db.writes).toEqual([
      {
        op: 'update',
        path: `groups/${GROUP_ID}`,
        updates: {
          'uidMembers/uid-new': 'guest-1',
          'members/placeholder-1': null,
        },
      },
      {
        op: 'update',
        path: `groups/${GROUP_ID}`,
        updates: {
          'members/guest-1/isAlias': null,
          'members/guest-1/wasAlias': true,
          'joinOptions/guests/guest-1': null,
        },
      },
    ]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/guest-1`)).toEqual({
      displayName: 'Familie Müller',
      joinedAt: aliasBefore.joinedAt,
      wasAlias: true,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/placeholder-1`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/uid-new`)).toBe('guest-1');
    expect(db.snapshotAt(`groups/${GROUP_ID}/admins/guest-1`)).toBe(true);
  });

  it('releases a claimed guest back to a free alias in one update', async () => {
    const { db, repos, aliasBefore } = await seededGuest();
    await repos.members.claimAlias('uid-new', 'placeholder-1', 'guest-1');
    db.writes.length = 0;

    await repos.members.releaseAlias('guest-1');

    expect(db.writes).toHaveLength(1);
    expect(db.writes[0]).toEqual({
      op: 'update',
      path: `groups/${GROUP_ID}`,
      updates: {
        'members/guest-1/isAlias': true,
        'members/guest-1/wasAlias': null,
        'uidMembers/uid-new': null,
        'joinOptions/guests/guest-1': 'Familie Müller',
      },
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/guest-1`)).toEqual({
      displayName: 'Familie Müller',
      joinedAt: aliasBefore.joinedAt,
      isAlias: true,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/uid-new`)).toBeNull();
  });

  it('renames an unclaimed guest alias in one atomic update', async () => {
    const { db, repos } = await seededGuest();
    db.writes.length = 0;

    await repos.members.renameGuestAlias('guest-1', 'Familie Schmidt');

    expect(db.writes).toEqual([{
      op: 'update',
      path: `groups/${GROUP_ID}`,
      updates: {
        'members/guest-1/displayName': 'Familie Schmidt',
        'joinOptions/guests/guest-1': 'Familie Schmidt',
      },
    }]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/guest-1`)).toMatchObject({
      displayName: 'Familie Schmidt',
      isAlias: true,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/joinOptions/guests/guest-1`)).toBe('Familie Schmidt');
  });

  it('rejects claimed or device-mapped guests and empty names without writing', async () => {
    const { db, repos } = await seededGuest();
    await repos.members.claimAlias('uid-new', 'placeholder-1', 'guest-1');
    await repos.members.createAlias('guest-2', 'Anderer Gast');
    await repos.members.assignIdentity('uid-other', 'guest-2');
    db.writes.length = 0;

    await expect(repos.members.renameGuestAlias('guest-1', 'Neuer Name')).rejects.toThrow(/Only an unclaimed guest alias/);
    await expect(repos.members.renameGuestAlias('guest-2', 'Neuer Name')).rejects.toThrow(/already linked/);
    await expect(repos.members.renameGuestAlias('guest-2', '   ')).rejects.toThrow(/must not be empty/);
    expect(db.writes).toHaveLength(0);
  });

  it('rejects unavailable guests and wrong placeholders without writing', async () => {
    const { db, repos } = await seededGuest();
    await repos.members.upsertMember('member-real', 'Echt');
    await repos.members.assignIdentity('uid-other', 'guest-1');
    db.writes.length = 0;

    await expect(
      repos.members.claimAlias('uid-new', 'placeholder-1', 'guest-1'),
    ).rejects.toThrow(/already linked/);
    await expect(
      repos.members.claimAlias('uid-new', 'placeholder-1', 'member-real'),
    ).rejects.toThrow(/no longer available/);
    await expect(
      repos.members.claimAlias('uid-new', 'placeholder-1', 'missing'),
    ).rejects.toThrow(/no longer available/);
    await expect(
      repos.members.claimAlias('uid-new', 'member-real', 'guest-1'),
    ).rejects.toThrow(/not registered/);
    await expect(repos.members.releaseAlias('member-real')).rejects.toThrow(
      /not a claimed guest/,
    );

    expect(db.writes).toHaveLength(0);
    expect(db.snapshotAt(`groups/${GROUP_ID}/members/placeholder-1`)).not.toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/uidMembers/uid-new`)).toBe('placeholder-1');
  });
});

describe('manual items, shopping state and overrides', () => {
  it('manual item upsert/delete touches only its own record', async () => {
    const { db, repos } = await seededDb();
    await repos.manualItems.upsertManualItem({
      id: 'extra-1',
      name: 'Extra Käse',
      amount: 200,
      unit: 'g',
      category: 'Molkereiprodukte',
      createdBy: 'member-1',
      createdAt: 42,
    });
    await repos.manualItems.upsertManualItem({
      id: 'extra-2',
      name: 'Olivenöl',
      amount: 1,
      unit: 'Flasche',
      category: 'Öl und Saucen',
      note: 'für Pasta',
      createdBy: 'member-1',
      createdAt: 43,
    });
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/manualItems/extra-1`),
    ).toEqual({
      name: 'Extra Käse',
      amount: 200,
      unit: 'g',
      category: 'Molkereiprodukte',
      createdBy: 'member-1',
      createdAt: 42,
    });

    await repos.manualItems.deleteManualItem('extra-1');
    expect(db.snapshotAt(`groups/${GROUP_ID}/manualItems/extra-1`)).toBeNull();
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/manualItems/extra-2/name`),
    ).toBe('Olivenöl');
  });

  it('shopping state checkoff writes one record, null removes it', async () => {
    const { db, repos } = await seededDb();
    await repos.shoppingState.setCompleted('item-a', true, {
      memberId: 'member-1',
      displayName: 'Martina',
      at: 999,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/shoppingState/item-a`)).toEqual({
      completed: true,
      completedBy: 'member-1',
      completedByName: 'Martina',
      completedAt: 999,
    });
    await repos.shoppingState.setShoppingState('item-a', null);
    expect(db.snapshotAt(`groups/${GROUP_ID}/shoppingState/item-a`)).toBeNull();
  });

  it('override leaves do not clobber each other', async () => {
    const { db, repos } = await seededDb();
    await repos.shoppingOverrides.setExcluded('item-a', true);
    await repos.shoppingOverrides.setVorcrewQty('item-a', 500);
    expect(db.snapshotAt(`groups/${GROUP_ID}/shoppingOverrides/item-a`)).toEqual({
      excluded: true,
      vorcrewQty: 500,
    });
    expect(db.writes.at(-1)).toEqual({
      op: 'set',
      path: `groups/${GROUP_ID}/shoppingOverrides/item-a/vorcrewQty`,
      value: 500,
    });
  });

  it('clearAllVorcrewQuantities removes every quantity leaf in ONE atomic update', async () => {
    const { db, repos } = await seededDb();
    await repos.shoppingOverrides.setVorcrewQty('item-a', 500);
    await repos.shoppingOverrides.setExcluded('item-a', true);
    await repos.shoppingOverrides.setVorcrewQty('item-b', 2);

    db.writes.length = 0;
    await repos.shoppingOverrides.clearAllVorcrewQuantities?.();

    expect(db.writes).toEqual([
      {
        op: 'update',
        path: `groups/${GROUP_ID}`,
        updates: {
          'shoppingOverrides/item-a/vorcrewQty': null,
          'shoppingOverrides/item-b/vorcrewQty': null,
        },
      },
    ]);
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/shoppingOverrides/item-a`),
    ).toEqual({ excluded: true });
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/shoppingOverrides/item-b`),
    ).toBeNull();
  });

  it('clearAllVorcrewQuantities writes nothing when all quantities are zero', async () => {
    const { db, repos } = await seededDb();
    await repos.shoppingOverrides.setExcluded('item-a', true);
    await repos.shoppingOverrides.setVorcrewQty('item-a', 0);

    db.writes.length = 0;
    await repos.shoppingOverrides.clearAllVorcrewQuantities?.();

    expect(db.writes).toEqual([]);
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/shoppingOverrides/item-a`),
    ).toEqual({ excluded: true, vorcrewQty: 0 });
  });
});

describe('survey repository', () => {
  it('writes one leaf per answer and clears it with null', async () => {
    const { db, repos } = await seededDb();
    await repos.survey.setDiet('member-1', 'vegan');
    await repos.survey.setBeveragePreference('member-1', 'bier', 'much');
    await repos.survey.setDishVote('member-1', 'pizza', 'prefer');

    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-1`)).toEqual({
      diet: 'vegan',
      beverages: { bier: 'much' },
      dishVotes: { pizza: 'prefer' },
    });
    expect(db.writes.at(-1)).toEqual({
      op: 'set',
      path: `groups/${GROUP_ID}/survey/member-1/dishVotes/pizza`,
      value: 'prefer',
    });

    await repos.survey.setDiet('member-1', null);
    await repos.survey.setBeveragePreference('member-1', 'bier', null);
    await repos.survey.setDishVote('member-1', 'pizza', null);
    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-1`)).toBeNull();
  });

  it('writes and clears one optional dietary flag leaf', async () => {
    const { db, repos } = await seededDb();
    await repos.survey.setDietaryFlag('member-1', 'nutAllergy', true);
    await repos.survey.setDietaryFlag('member-1', 'glutenFree', true);
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/survey/member-1/dietaryFlags`),
    ).toEqual({ nutAllergy: true, glutenFree: true });
    expect(db.writes.at(-1)).toEqual({
      op: 'set',
      path: `groups/${GROUP_ID}/survey/member-1/dietaryFlags/glutenFree`,
      value: true,
    });

    await repos.survey.setDietaryFlag('member-1', 'nutAllergy', false);
    expect(
      db.snapshotAt(`groups/${GROUP_ID}/survey/member-1/dietaryFlags`),
    ).toEqual({ glutenFree: true });
    expect(db.writes.at(-1)).toEqual({
      op: 'remove',
      path: `groups/${GROUP_ID}/survey/member-1/dietaryFlags/nutAllergy`,
    });
  });

  it('rejects invalid dietary flags without writing', async () => {
    const { db, repos } = await seededDb();
    await expect(
      repos.survey.setDietaryFlag('member-1', 'nuts' as never, true),
    ).rejects.toThrow(RangeError);
    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-1`)).toBeNull();
  });

  it('rejects invalid enums without writing', async () => {
    const { db, repos } = await seededDb();
    await expect(
      repos.survey.setDiet('member-1', 'normal' as never),
    ).rejects.toThrow(RangeError);
    await expect(
      repos.survey.setBeveragePreference('member-1', 'bier', 'lots' as never),
    ).rejects.toThrow(RangeError);
    await expect(
      repos.survey.setDishVote('member-1', 'pizza', 'neutral' as never),
    ).rejects.toThrow(RangeError);
    expect(db.snapshotAt(`groups/${GROUP_ID}/survey/member-1`)).toBeNull();
  });

  it('subscribes parsed survey responses and drops invalid values', async () => {
    const { db, repos } = await seededDb();
    const seen: SurveyResponses[] = [];
    const unsubscribe = repos.survey.subscribeSurvey((responses) => seen.push(responses));
    db.set(`groups/${GROUP_ID}/survey/member-1/diet`, 'normal');
    db.set(`groups/${GROUP_ID}/survey/member-1/beverages/bier`, 'much');
    db.set(`groups/${GROUP_ID}/survey/member-1/dietaryFlags/nutAllergy`, true);
    db.set(`groups/${GROUP_ID}/survey/member-2/diet`, 'vegan');
    expect(seen.at(-1)).toEqual({
      'member-1': {
        beverages: { bier: 'much' },
        dietaryFlags: { nutAllergy: true },
      },
      'member-2': { diet: 'vegan' },
    });
    unsubscribe();
  });
});

describe('Gruppenkasse repository (expenses + settlements + booking log)', () => {
  const expense = {
    id: 'exp-1',
    amountCents: 2450,
    category: 'Einkauf',
    description: 'Tankquittung',
    date: '2026-08-03',
    payerId: 'anna',
    shares: { anna: 1225, ben: 1225 },
    names: { anna: 'Anna', ben: 'Ben' },
    createdBy: 'ben',
    createdByName: 'Ben',
    createdAt: 111,
    updatedBy: 'ben',
    updatedByName: 'Ben',
    updatedAt: 111,
  };
  const createdLog = {
    id: 'log-1',
    kind: 'expense-created' as const,
    refId: 'exp-1',
    amountCents: 2450,
    date: '2026-08-03',
    category: 'Einkauf',
    payerName: 'Anna',
    actorId: 'ben',
    actorName: 'Ben',
    at: 111,
  };

  it('writes expense + log in ONE atomic update at the group root', async () => {
    const { db, repos } = await seededDb();
    await repos.expenses.saveExpense(expense, createdLog);

    expect(db.writes).toHaveLength(1);
    const write = db.writes[0]!;
    expect(write.op).toBe('update');
    expect(write.path).toBe(`groups/${GROUP_ID}`);
    expect(Object.keys(write.updates ?? {}).sort()).toEqual([
      'bookingLog/log-1',
      'expenses/exp-1',
    ]);
    expect(db.snapshotAt(`groups/${GROUP_ID}/expenses/exp-1`)).toEqual({
      amountCents: 2450,
      category: 'Einkauf',
      description: 'Tankquittung',
      date: '2026-08-03',
      payerId: 'anna',
      shares: { anna: 1225, ben: 1225 },
      names: { anna: 'Anna', ben: 'Ben' },
      createdBy: 'ben',
      createdByName: 'Ben',
      createdAt: 111,
      updatedBy: 'ben',
      updatedByName: 'Ben',
      updatedAt: 111,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/bookingLog/log-1`)).toMatchObject({
      kind: 'expense-created',
      actorName: 'Ben',
      amountCents: 2450,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/params/personen`)).toBe(9);
  });

  it('rejects expenses whose shares do not sum to the total — without writing', async () => {
    const { db, repos } = await seededDb();
    await expect(
      repos.expenses.saveExpense(
        { ...expense, shares: { anna: 1225, ben: 1224 } },
        createdLog,
      ),
    ).rejects.toThrow(/must sum exactly/);
    await expect(
      repos.expenses.saveExpense({ ...expense, date: '2026-02-30' }, createdLog),
    ).rejects.toThrow(/Invalid expense date/);
    expect(db.writes).toHaveLength(0);
    expect(db.snapshotAt(`groups/${GROUP_ID}/expenses`)).toBeNull();
  });

  it('deleting an expense keeps its full log trail (created + deleted)', async () => {
    const { db, repos } = await seededDb();
    await repos.expenses.saveExpense(expense, createdLog);
    await repos.expenses.deleteExpense(expense, {
      ...createdLog,
      id: 'log-2',
      kind: 'expense-deleted',
      at: 222,
    });

    expect(db.snapshotAt(`groups/${GROUP_ID}/expenses/exp-1`)).toBeNull();
    const log = db.snapshotAt(`groups/${GROUP_ID}/bookingLog`) as Record<string, { kind: string }>;
    expect(Object.values(log).map((entry) => entry.kind).sort()).toEqual([
      'expense-created',
      'expense-deleted',
    ]);
  });

  it('rejects a log entry that does not belong to the mutated record', async () => {
    const { db, repos } = await seededDb();
    await expect(
      repos.expenses.saveExpense(expense, { ...createdLog, refId: 'exp-other' }),
    ).rejects.toThrow(/does not belong/);
    expect(db.writes).toHaveLength(0);
  });

  it('settlements save/delete atomically with their log entries', async () => {
    const { db, repos } = await seededDb();
    const settlement = {
      id: 'set-1',
      fromId: 'ben',
      toId: 'anna',
      amountCents: 1225,
      date: '2026-08-04',
      fromName: 'Ben',
      toName: 'Anna',
      createdBy: 'anna',
      createdByName: 'Anna',
      createdAt: 333,
    };
    const log = {
      id: 'log-1',
      kind: 'settlement-created' as const,
      refId: 'set-1',
      amountCents: 1225,
      date: '2026-08-04',
      fromName: 'Ben',
      toName: 'Anna',
      actorId: 'anna',
      actorName: 'Anna',
      at: 333,
    };
    await repos.expenses.saveSettlement(settlement, log);
    expect(db.snapshotAt(`groups/${GROUP_ID}/settlements/set-1/amountCents`)).toBe(1225);

    await expect(
      repos.expenses.saveSettlement({ ...settlement, id: 'set-2', toId: 'ben' }, { ...log, id: 'log-2', refId: 'set-2' }),
    ).rejects.toThrow(/two different people/);

    await repos.expenses.deleteSettlement(settlement, {
      ...log,
      id: 'log-3',
      kind: 'settlement-deleted',
      at: 444,
    });
    expect(db.snapshotAt(`groups/${GROUP_ID}/settlements/set-1`)).toBeNull();
    expect(db.snapshotAt(`groups/${GROUP_ID}/bookingLog/log-3/kind`)).toBe('settlement-deleted');
  });

  it('subscriptions deliver parsed records and drop corrupt ones', async () => {
    const { db, repos } = await seededDb();
    await repos.expenses.saveExpense(expense, createdLog);
    const seen: unknown[] = [];
    const unsubscribe = repos.expenses.subscribeExpenses((value) => seen.push(value));
    expect(seen.at(-1)).toEqual({ 'exp-1': expense });
    unsubscribe();

    await db.set(`groups/${GROUP_ID}/expenses/corrupt`, {
      amountCents: 100,
      category: 'Einkauf',
      date: '2026-08-03',
      payerId: 'anna',
      shares: { anna: 99 },
      names: { anna: 'Anna' },
      createdBy: 'anna',
      createdByName: 'Anna',
      createdAt: 1,
      updatedBy: 'anna',
      updatedByName: 'Anna',
      updatedAt: 1,
    });
    const afterCorrupt: unknown[] = [];
    const unsubscribe2 = repos.expenses.subscribeExpenses((value) => afterCorrupt.push(value));
    expect(Object.keys(afterCorrupt.at(-1) as Record<string, unknown>)).toEqual(['exp-1']);
    unsubscribe2();
  });
});
