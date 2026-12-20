/**
 * Group export/import (P6-W02): pure helpers, validation negatives,
 * sanitization against the deployed rules' shape, and a round-trip
 * against an in-memory fake `GroupDatabase` (existing fake style from
 * `repositories.test.ts`, no network).
 */

import { describe, expect, it } from 'vitest';

import {
  createGroupExportEnvelope,
  flattenLeaves,
  groupExportFileName,
  isSafePathSegment,
  parseGroupExportJson,
  sanitizeGroupExport,
  serializeGroupExport,
  validateGroupExportEnvelope,
  GroupExportError,
} from './exportImport';
import { createGroupWith, exportGroupWith, importGroupWith } from './rtdb';
import type { GroupDatabase } from './repositories';
import type { Unsubscribe } from './models';

const GROUP_ID = 'F'.repeat(43);
const NEW_GROUP_ID = 'G'.repeat(43);

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

/** Minimal in-memory fake implementing the GroupDatabase port. */
class FakeGroupDatabase implements GroupDatabase {
  private tree: Record<string, unknown> = {};
  readonly writes: Array<{ op: string; path: string }> = [];

  private segments(path: string): string[] {
    return path.split('/').filter((part) => part.length > 0);
  }

  snapshotAt(path: string): unknown {
    let node: unknown = this.tree;
    for (const segment of this.segments(path)) {
      if (
        typeof node !== 'object' ||
        node === null ||
        !(segment in (node as Record<string, unknown>))
      ) {
        return null;
      }
      node = (node as Record<string, unknown>)[segment];
    }
    return clone(node) ?? null;
  }

  private writeAt(path: string, value: unknown): void {
    const segments = this.segments(path);
    if (value === null) {
      let node: Record<string, unknown> = this.tree;
      for (const segment of segments.slice(0, -1)) {
        node = node[segment] as Record<string, unknown>;
        if (!node) return;
      }
      delete node[segments[segments.length - 1]!];
      return;
    }
    let node: Record<string, unknown> = this.tree;
    for (const segment of segments.slice(0, -1)) {
      const child = node[segment];
      if (typeof child !== 'object' || child === null || Array.isArray(child)) {
        node[segment] = {};
      }
      node = node[segment] as Record<string, unknown>;
    }
    node[segments[segments.length - 1]!] = clone(value);
  }

  async set(path: string, value: unknown): Promise<void> {
    this.writes.push({ op: 'set', path });
    this.writeAt(path, value);
  }

  async update(
    path: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    this.writes.push({ op: 'update', path });
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        this.writeAt(`${path}/${key}`, value);
      }
    }
  }

  async remove(path: string): Promise<void> {
    this.writes.push({ op: 'remove', path });
    this.writeAt(path, null);
  }

  async once(path: string): Promise<unknown> {
    return this.snapshotAt(path);
  }

  onValue(
    path: string,
    callback: (value: unknown) => void,
  ): Unsubscribe {
    callback(this.snapshotAt(path));
    return () => undefined;
  }
}

function validGroup(): Record<string, unknown> {
  return {
    info: {
      name: 'Ostsee-Törn',
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 2000,
    },
    params: { personen: 9, tage: 7, antialkoholiker: 2 },
    members: {
      'member-1': { displayName: 'Martina', joinedAt: 42 },
      'member-2': { joinedAt: 43 },
    },
    selections: {
      breakfast: { 'basic-kaffee': 4 },
      beverages: { wasser: 1.6 },
    },
    manualItems: {
      'extra-1': {
        name: 'Extra Käse',
        amount: 200,
        unit: 'g',
        category: 'Molkereiprodukte',
        createdBy: 'member-1',
        createdAt: 55,
      },
    },
    shoppingState: {
      'item-a': {
        completed: true,
        completedBy: 'member-1',
        completedByName: 'Martina',
        completedAt: 999,
      },
    },
    shoppingOverrides: {
      'item-a': { vorcrewQty: 500, excluded: false },
    },
    survey: {
      'member-1': {
        diet: 'vegan',
        beverages: { bier: 'much' },
        dishVotes: { pizza: 'prefer' },
        dietaryFlags: { nutAllergy: true, glutenFree: true },
      },
      'member-2': { beverages: { radler: 'little' } },
    },
  };
}

describe('envelope helpers', () => {
  it('wraps a subtree in a versioned envelope and round-trips via JSON', () => {
    const envelope = createGroupExportEnvelope(validGroup(), 1700000000000);
    expect(envelope).toMatchObject({
      format: 'travelhub-group',
      version: 1,
      exportedAt: new Date(1700000000000).toISOString(),
    });
    const text = serializeGroupExport(envelope);
    const parsed = parseGroupExportJson(text);
    expect(validateGroupExportEnvelope(parsed)).toEqual(envelope);
  });

  it('rejects missing / non-object subtrees (empty group export)', () => {
    expect(() => createGroupExportEnvelope(null)).toThrow(GroupExportError);
    expect(() => createGroupExportEnvelope(42)).toThrow(GroupExportError);
    expect(() => parseGroupExportJson('{broken')).toThrow(GroupExportError);
  });

  it('rejects wrong format, version != 1 (envelope and schemaVersion)', () => {
    const base = createGroupExportEnvelope(validGroup());
    expect(() =>
      validateGroupExportEnvelope({ ...base, format: 'other' }),
    ).toThrow(/format/);
    expect(() =>
      validateGroupExportEnvelope({ ...base, version: 2 }),
    ).toThrow(/version/);
    expect(() =>
      validateGroupExportEnvelope({
        ...base,
        group: {
          ...validGroup(),
          info: { ...(validGroup().info as object), schemaVersion: 2 },
        },
      }),
    ).toThrow(/schemaVersion/);
  });

  it('rejects missing info/params and primitive sections', () => {
    const base = createGroupExportEnvelope(validGroup());
    const noInfo = validGroup();
    delete noInfo.info;
    expect(() =>
      validateGroupExportEnvelope({ ...base, group: noInfo }),
    ).toThrow(/info/);
    const noParams = validGroup();
    delete noParams.params;
    expect(() =>
      validateGroupExportEnvelope({ ...base, group: noParams }),
    ).toThrow(/params/);
    expect(() =>
      validateGroupExportEnvelope({ ...base, group: 'primitive' }),
    ).toThrow(GroupExportError);
    expect(() => validateGroupExportEnvelope(null)).toThrow(GroupExportError);
    expect(() => validateGroupExportEnvelope([1, 2])).toThrow(GroupExportError);
  });
});

describe('sanitizeGroupExport + flattenLeaves', () => {
  it('drops unknown fields/namespaces, unsafe keys and bad values; sets updatedAt', () => {
    const dirty = {
      ...validGroup(),
      preferences: { smoking: true },
      info: {
        ...(validGroup().info as Record<string, unknown>),
        hacker: 'field',
      },
      params: { personen: 9999, tage: 7, antialkoholiker: -3, extra: 1 },
      members: {
        'member-1': { displayName: 'Martina', joinedAt: 42, role: 'admin' },
        'bad.key': { joinedAt: 1 },
        'bad$key': { joinedAt: 1 },
        'bad#key': { joinedAt: 1 },
        'bad[key]': { joinedAt: 1 },
        '': { joinedAt: 1 },
      },
      selections: {
        breakfast: { good: 2, 'bad/key': 3, negative: -1, text: 'x' },
        unknownBucket: { a: 1 },
      },
      manualItems: {
        'extra-1': {
          name: 'Extra Käse',
          amount: 200,
          unit: 'g',
          category: 'Molkereiprodukte',
          createdBy: 'member-1',
          createdAt: 55,
          id: 'inside-record',
        },
        nameless: {
          name: '   ',
          amount: 1,
          unit: 'g',
          category: 'X',
          createdBy: 'member-1',
          createdAt: 1,
        },
      },
      shoppingState: {
        'item-a': { completed: true, evil: 1 },
        'bad.key': { completed: true },
      },
      shoppingOverrides: { 'item-a': { vorcrewQty: 5, unknown: true } },
      survey: {
        'member-1': {
          diet: 'normal',
          beverages: { bier: 'much', 'bad/key': 'little', __proto__: 'prefer' },
          dishVotes: { pizza: 'maybe' },
          dietaryFlags: { nutAllergy: true, 'bad/key': true, glutenFree: false },
        },
        'bad/key': { dishVotes: { pizza: 'veto' } },
        'member-2': {},
      },
    };
    const envelope = createGroupExportEnvelope(dirty);
    const sanitized = sanitizeGroupExport(envelope, 5555);

    expect(sanitized.info).toEqual({
      name: 'Ostsee-Törn',
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 5555,
    });
    expect(sanitized.params).toEqual({
      personen: 200,
      tage: 7,
      antialkoholiker: 0,
    });
    expect(sanitized).not.toHaveProperty('preferences');
    expect(sanitized.members).toEqual({
      'member-1': { displayName: 'Martina', joinedAt: 42 },
    });
    expect(sanitized.selections).toEqual({ breakfast: { good: 2 } });
    expect(sanitized.manualItems).toEqual({
      'extra-1': {
        name: 'Extra Käse',
        amount: 200,
        unit: 'g',
        category: 'Molkereiprodukte',
        createdBy: 'member-1',
        createdAt: 55,
      },
    });
    expect(sanitized.shoppingState).toEqual({
      'item-a': { completed: true },
    });
    expect(sanitized.shoppingOverrides).toEqual({
      'item-a': { vorcrewQty: 5 },
    });
    expect(
      sanitizeGroupExport(createGroupExportEnvelope(dirty), 5555).survey,
    ).toEqual({
      'member-1': {
        beverages: { bier: 'much' },
        dietaryFlags: { nutAllergy: true },
      },
    });

    const flat = flattenLeaves(sanitized);
    expect(flat['info/name']).toBe('Ostsee-Törn');
    expect(flat['params/personen']).toBe(200);
    for (const key of Object.keys(flat)) {
      expect(key.split('/').every(isSafePathSegment)).toBe(true);
    }
  });

  it('preserves the optional group description through sanitize/import', () => {
    const withDescription = {
      ...validGroup(),
      info: { ...(validGroup().info as Record<string, unknown>), description: '  Zwei Tage Ostsee  ' },
    };
    const sanitized = sanitizeGroupExport(createGroupExportEnvelope(withDescription), 5555);
    expect(sanitized.info).toEqual({
      name: 'Ostsee-Törn',
      description: 'Zwei Tage Ostsee',
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 5555,
    });
  });

  it('keeps Gruppenkasse records + booking log and alias flags; drops corrupt expenses', () => {
    const expense = {
      amountCents: 2450,
      category: 'Einkauf',
      description: 'Tankquittung',
      date: '2026-08-03',
      payerId: 'member-1',
      shares: { 'member-1': 1225, 'member-2': 1225 },
      names: { 'member-1': 'Martina', 'member-2': 'Kind' },
      createdBy: 'member-2',
      createdByName: 'Kind',
      createdAt: 111,
      updatedBy: 'member-1',
      updatedByName: 'Martina',
      updatedAt: 222,
    };
    const dirty = {
      ...validGroup(),
      members: {
        'member-1': { displayName: 'Martina', joinedAt: 42 },
        'member-2': { displayName: 'Kind', joinedAt: 43, isAlias: true },
        'member-3': { displayName: 'Ron', joinedAt: 44, wasAlias: true },
      },
      expenses: {
        'exp-1': expense,
        // Shares do not sum to the total: must not survive an import.
        corrupt: { ...expense, shares: { 'member-1': 1 } },
      },
      settlements: {
        'set-1': {
          fromId: 'member-2',
          toId: 'member-1',
          amountCents: 1225,
          date: '2026-08-04',
          fromName: 'Kind',
          toName: 'Martina',
          createdBy: 'member-1',
          createdByName: 'Martina',
          createdAt: 333,
        },
      },
      bookingLog: {
        'log-1': {
          kind: 'expense-created',
          refId: 'exp-1',
          amountCents: 2450,
          date: '2026-08-03',
          category: 'Einkauf',
          payerName: 'Martina',
          actorId: 'member-2',
          actorName: 'Kind',
          at: 111,
        },
      },
    };
    const sanitized = sanitizeGroupExport(createGroupExportEnvelope(dirty), 5555);

    expect(sanitized.members).toEqual({
      'member-1': { displayName: 'Martina', joinedAt: 42 },
      'member-2': { displayName: 'Kind', joinedAt: 43, isAlias: true },
      'member-3': { displayName: 'Ron', joinedAt: 44, wasAlias: true },
    });
    expect(sanitized.expenses).toEqual({ 'exp-1': expense });
    expect(sanitized.settlements).toMatchObject({
      'set-1': { amountCents: 1225, fromId: 'member-2', toId: 'member-1' },
    });
    expect(sanitized.bookingLog).toMatchObject({
      'log-1': { kind: 'expense-created', actorName: 'Kind', amountCents: 2450 },
    });

    const flat = flattenLeaves(sanitized);
    expect(flat['expenses/exp-1/amountCents']).toBe(2450);
    expect(flat['expenses/exp-1/shares/member-2']).toBe(1225);
    expect(flat['settlements/set-1/fromName']).toBe('Kind');
    expect(flat['bookingLog/log-1/at']).toBe(111);
    for (const key of Object.keys(flat)) {
      expect(key.split('/').every(isSafePathSegment)).toBe(true);
    }
  });

  it('flattens leaves and skips empty objects / null values', () => {
    expect(
      flattenLeaves({ a: { b: 1, empty: {} }, c: null, d: 'x' }),
    ).toEqual({ 'a/b': 1, d: 'x' });
  });

  it('builds a safe download file name', () => {
    expect(groupExportFileName('Ostsee Törn 2026')).toBe(
      'Ostsee-Törn-2026.json',
    );
    expect(groupExportFileName('a/b:c')).toBe('a-b-c.json');
    expect(groupExportFileName('///')).toBe('travelhub-gruppe.json');
  });

  it('isSafePathSegment mirrors the RTDB segment rules', () => {
    expect(isSafePathSegment('basic-kaffee')).toBe(true);
    for (const bad of ['a.b', 'a$b', 'a#b', 'a[b', 'a]b', 'a/b', '', ' x']) {
      expect(isSafePathSegment(bad)).toBe(false);
    }
  });
});

describe('export/import round-trip with fake DB', () => {
  it('export -> delete -> import reproduces the sanitized subtree under a new ID', async () => {
    const db = new FakeGroupDatabase();
    await createGroupWith(
      db,
      { name: 'Ostsee-Törn', personen: 9, tage: 7, antialkoholiker: 2 },
      { groupId: GROUP_ID, now: 1000 },
    );
    // Seed the remaining namespaces through single leaf writes.
    await db.update(`groups/${GROUP_ID}`, {
      'members/member-1/displayName': 'Martina',
      'members/member-1/joinedAt': 42,
      'selections/breakfast/basic-kaffee': 4,
      'selections/beverages/wasser': 1.6,
      'manualItems/extra-1/name': 'Extra Käse',
      'manualItems/extra-1/amount': 200,
      'manualItems/extra-1/unit': 'g',
      'manualItems/extra-1/category': 'Molkereiprodukte',
      'manualItems/extra-1/createdBy': 'member-1',
      'manualItems/extra-1/createdAt': 55,
      'shoppingState/item-a/completed': true,
      'shoppingState/item-a/completedBy': 'member-1',
      'shoppingState/item-a/completedByName': 'Martina',
      'shoppingState/item-a/completedAt': 999,
      'shoppingOverrides/item-a/vorcrewQty': 500,
      'shoppingOverrides/item-a/excluded': false,
      'survey/member-1/diet': 'vegan',
      'survey/member-1/beverages/bier': 'much',
      'survey/member-1/dishVotes/pizza': 'prefer',
      'survey/member-2/beverages/radler': 'little',
    });
    const original = db.snapshotAt(`groups/${GROUP_ID}`) as Record<
      string,
      unknown
    >;

    const envelope = await exportGroupWith(db, GROUP_ID, {
      now: 1700000000000,
    });
    expect(envelope.format).toBe('travelhub-group');
    expect(envelope.group).toEqual(original);

    await db.remove(`groups/${GROUP_ID}`);
    expect(db.snapshotAt(`groups/${GROUP_ID}`)).toBeNull();

    // Import from the serialized JSON text, deterministic new ID + clock.
    const writesBefore = db.writes.length;
    const result = await importGroupWith(
      db,
      serializeGroupExport(envelope),
      { groupId: NEW_GROUP_ID, now: 7777 },
    );
    expect(result).toEqual({ groupId: NEW_GROUP_ID, name: 'Ostsee-Törn' });
    // Exactly ONE atomic update at the new group root.
    expect(db.writes.slice(writesBefore)).toEqual([
      { op: 'update', path: `groups/${NEW_GROUP_ID}` },
    ]);

    const imported = db.snapshotAt(`groups/${NEW_GROUP_ID}`) as Record<
      string,
      unknown
    >;
    const expected = clone(original);
    (expected.info as Record<string, unknown>).updatedAt = 7777;
    expect(imported).toEqual(expected);
  });

  it('exporting a missing group rejects instead of crashing', async () => {
    const db = new FakeGroupDatabase();
    await expect(exportGroupWith(db, GROUP_ID)).rejects.toThrow(
      GroupExportError,
    );
  });

  it('importing a malformed envelope rejects and writes nothing', async () => {
    const db = new FakeGroupDatabase();
    await expect(
      importGroupWith(db, { format: 'nope', version: 1, group: validGroup() }),
    ).rejects.toThrow(GroupExportError);
    await expect(importGroupWith(db, '{not json')).rejects.toThrow(
      GroupExportError,
    );
    expect(db.writes).toHaveLength(0);
  });
});
