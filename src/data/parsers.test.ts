import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TRIP_PARAMS,
  EMPTY_SELECTIONS,
} from './models';
import {
  parseBookingLog,
  parseExpense,
  parseExpenseSettlement,
  parseExpenses,
  parseExpenseSettlements,
  parseGroupInfo,
  parseManualItems,
  parseMembers,
  parseNumberMap,
  parsePlan,
  parseSelections,
  parseShoppingOverrides,
  parseShoppingState,
  parseSurveyResponse,
  parseSurveyResponses,
  parseTripParams,
} from './parsers';

describe('parseGroupInfo', () => {
  it('returns null for missing / non-object nodes', () => {
    expect(parseGroupInfo(null)).toBeNull();
    expect(parseGroupInfo(undefined)).toBeNull();
    expect(parseGroupInfo('x')).toBeNull();
    expect(parseGroupInfo([1, 2])).toBeNull();
  });

  it('parses a valid info node', () => {
    expect(
      parseGroupInfo({
        name: 'Ostsee',
        schemaVersion: 1,
        createdAt: 10,
        updatedAt: 20,
      }),
    ).toEqual({
      name: 'Ostsee',
      schemaVersion: 1,
      createdAt: 10,
      updatedAt: 20,
    });
  });

  it('parses the archived flag only when it is explicitly true', () => {
    const info = {
      name: 'Ostsee',
      archived: true,
      schemaVersion: 1,
      createdAt: 10,
      updatedAt: 20,
    };
    expect(parseGroupInfo(info)).toEqual(info);
    expect(parseGroupInfo({ ...info, archived: false })).not.toHaveProperty('archived');
  });

  it('parses an optional trimmed, capped description and treats empty as unset', () => {
    expect(
      parseGroupInfo({
        name: 'Ostsee',
        description: '  Zwei Tage an der Ostsee  ',
        schemaVersion: 1,
        createdAt: 10,
        updatedAt: 20,
      }),
    ).toEqual({
      name: 'Ostsee',
      description: 'Zwei Tage an der Ostsee',
      schemaVersion: 1,
      createdAt: 10,
      updatedAt: 20,
    });
    expect(
      parseGroupInfo({ name: 'X', description: '   ', schemaVersion: 1, createdAt: 1, updatedAt: 2 }),
    ).toEqual({ name: 'X', schemaVersion: 1, createdAt: 1, updatedAt: 2 });
    const long = 'a'.repeat(150);
    expect(
      parseGroupInfo({ name: 'X', description: long, schemaVersion: 1, createdAt: 1, updatedAt: 2 })?.description,
    ).toBe('a'.repeat(100));
  });

  it('coerces malformed fields to safe defaults', () => {
    expect(
      parseGroupInfo({ name: 42, schemaVersion: 'x', createdAt: -5 }),
    ).toEqual({ name: '', schemaVersion: 1, createdAt: 0, updatedAt: 0 });
  });
});

describe('parseTripParams', () => {
  it('returns defaults for a missing node', () => {
    expect(parseTripParams(null)).toEqual(DEFAULT_TRIP_PARAMS);
    expect(parseTripParams(undefined)).toEqual(DEFAULT_TRIP_PARAMS);
    expect(parseTripParams('junk')).toEqual(DEFAULT_TRIP_PARAMS);
  });

  it('clamps values into the rule ranges', () => {
    expect(
      parseTripParams({ personen: 999, tage: 0, antialkoholiker: -3 }),
    ).toEqual({ personen: 200, tage: 1, antialkoholiker: 0 });
    expect(
      parseTripParams({ personen: 9.6, tage: 7.2, antialkoholiker: 2 }),
    ).toEqual({ personen: 10, tage: 7, antialkoholiker: 2 });
  });

  it('falls back per field for malformed values', () => {
    expect(
      parseTripParams({ personen: 'nine', tage: null, antialkoholiker: 1 }),
    ).toEqual({ personen: 4, tage: 1, antialkoholiker: 1 });
  });
});

describe('parseNumberMap / parseSelections / parsePlan', () => {
  it('drops malformed entries and clamps the rest', () => {
    expect(
      parseNumberMap({
        a: 3,
        b: -1,
        c: 'x',
        d: Number.POSITIVE_INFINITY,
        e: 2_000_000,
        f: 1.5,
      }),
    ).toEqual({ a: 3, e: 100_000, f: 1.5 });
    expect(parseNumberMap(null)).toEqual({});
  });

  it('returns empty buckets for a missing selections node', () => {
    expect(parseSelections(null)).toEqual(EMPTY_SELECTIONS);
    expect(parseSelections('junk')).toEqual(EMPTY_SELECTIONS);
  });

  it('parses all six buckets, ignoring unknown buckets', () => {
    expect(
      parseSelections({
        breakfast: { frueh1: 4 },
        beverages: { wasser: 1.6 },
        expedition: { secret: 99 },
      }),
    ).toEqual({
      breakfast: { frueh1: 4 },
      snacks: {},
      dinners: {},
      drinkRounds: {},
      beverages: { wasser: 1.6 },
      nonFood: {},
    });
  });

  it('builds a calc-ready plan from raw params + selections', () => {
    expect(
      parsePlan(
        { personen: 9, tage: 7, antialkoholiker: 2 },
        { breakfast: { frueh1: 7 } },
      ),
    ).toEqual({
      personen: 9,
      tage: 7,
      antialkoholiker: 2,
      breakfast: { frueh1: 7 },
      snacks: {},
      dinners: {},
      drinkRounds: {},
      beverages: {},
      nonFood: {},
    });
  });
});

describe('parseMembers', () => {
  it('returns {} for missing / malformed nodes', () => {
    expect(parseMembers(null)).toEqual({});
    expect(parseMembers({ m1: 'junk', m2: null })).toEqual({});
  });

  it('keeps valid members, defaults malformed fields', () => {
    expect(
      parseMembers({
        m1: { displayName: 'Martina', joinedAt: 123 },
        m2: { joinedAt: 'soon' },
        m3: { displayName: 7, joinedAt: 5 },
        m4: { displayName: 'Kind', joinedAt: 6, wasAlias: true },
        m5: { joinedAt: 7, wasAlias: false },
      }),
    ).toEqual({
      m1: { displayName: 'Martina', joinedAt: 123 },
      m2: { joinedAt: 0 },
      m3: { joinedAt: 5 },
      m4: { displayName: 'Kind', joinedAt: 6, wasAlias: true },
      m5: { joinedAt: 7 },
    });
  });
});

describe('manual items / shopping state / overrides parsers', () => {
  it('parses manual items with the key as id and optional fields', () => {
    expect(
      parseManualItems({
        item1: {
          name: 'Extra Käse',
          amount: 2,
          unit: 'Pack',
          category: 'Molkerei',
          packSize: 200,
          note: 'würzig',
          createdBy: 'm1',
          createdAt: 42,
        },
        bad: 'nope',
      }),
    ).toEqual({
      item1: {
        id: 'item1',
        name: 'Extra Käse',
        amount: 2,
        unit: 'Pack',
        category: 'Molkerei',
        packSize: 200,
        note: 'würzig',
        createdBy: 'm1',
        createdAt: 42,
      },
    });
  });

  it('defaults malformed manual item fields safely', () => {
    expect(
      parseManualItems({
        i: { name: null, amount: -5, packSize: 0, note: 3 },
      }),
    ).toEqual({
      i: {
        id: 'i',
        name: '',
        amount: 0,
        unit: '',
        category: '',
        createdBy: '',
        createdAt: 0,
      },
    });
  });

  it('parses shopping state strictly (completed only when truly true)', () => {
    expect(
      parseShoppingState({
        a: { completed: true, completedBy: 'm1', completedByName: 'Martina', completedAt: 9 },
        b: { completed: 'yes' },
        c: 'junk',
      }),
    ).toEqual({
      a: {
        completed: true,
        completedBy: 'm1',
        completedByName: 'Martina',
        completedAt: 9,
      },
      b: { completed: false },
    });
  });

  it('parses shopping overrides, dropping malformed fields', () => {
    expect(
      parseShoppingOverrides({
        a: { vorcrewQty: 500, excluded: true },
        b: { vorcrewQty: -1, excluded: 'no' },
      }),
    ).toEqual({
      a: { vorcrewQty: 500, excluded: true },
      b: {},
    });
  });
});

describe('Gruppenkasse parsers', () => {
  const validExpense = {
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
    updatedBy: 'anna',
    updatedByName: 'Anna',
    updatedAt: 222,
  };

  it('parses a valid expense and keeps the audit fields', () => {
    expect(parseExpense('exp-1', validExpense)).toEqual({
      id: 'exp-1',
      ...validExpense,
    });
  });

  it('drops expenses whose shares do not sum exactly to the total', () => {
    expect(parseExpense('x', { ...validExpense, shares: { anna: 1225, ben: 1224 } })).toBeNull();
    expect(parseExpense('x', { ...validExpense, shares: { anna: 1225, ben: 1226 } })).toBeNull();
    expect(parseExpense('x', { ...validExpense, shares: {} })).toBeNull();
    expect(
      parseExpenses({
        good: validExpense,
        bad: { ...validExpense, shares: { anna: 1 } },
      }),
    ).toEqual({ good: { id: 'good', ...validExpense } });
  });

  it('drops expenses with float/negative cents, bad dates or missing audit IDs', () => {
    expect(parseExpense('x', { ...validExpense, amountCents: 24.5 })).toBeNull();
    expect(parseExpense('x', { ...validExpense, amountCents: 0 })).toBeNull();
    expect(parseExpense('x', { ...validExpense, shares: { anna: -1, ben: 2451 } })).toBeNull();
    expect(parseExpense('x', { ...validExpense, date: '2026-02-30' })).toBeNull();
    expect(parseExpense('x', { ...validExpense, createdBy: '' })).toBeNull();
    expect(parseExpense('x', { ...validExpense, category: '  ' })).toBeNull();
    expect(parseExpense('bad/id', validExpense)).toBeNull();
  });

  it('fills missing snapshot names with a readable fallback', () => {
    const parsed = parseExpense('x', { ...validExpense, names: { anna: 'Anna' } });
    expect(parsed?.names).toEqual({ anna: 'Anna', ben: expect.stringContaining('Ohne Namen') });
  });

  it('parses settlements and rejects self-payments', () => {
    const valid = {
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
    expect(parseExpenseSettlement('s-1', valid)).toEqual({ id: 's-1', ...valid });
    expect(parseExpenseSettlement('s-1', { ...valid, toId: 'ben' })).toBeNull();
    expect(parseExpenseSettlements({ s: valid, bad: { ...valid, amountCents: -5 } })).toEqual({
      s: { id: 's', ...valid },
    });
  });

  });

describe('parseSurveyResponse / parseSurveyResponses', () => {
  it('parses diet, beverage preferences and dish votes', () => {
    expect(
      parseSurveyResponse({
        diet: 'all',
        beverages: { bier: 'much', 'wein-rot': 'little' },
        dishVotes: { 'pizza': 'prefer', 'salat': 'veto' },
      }),
    ).toEqual({
      diet: 'all',
      beverages: { bier: 'much', 'wein-rot': 'little' },
      dishVotes: { pizza: 'prefer', salat: 'veto' },
    });
  });

  it('drops invalid enum values, unsafe keys and empty maps', () => {
    expect(
      parseSurveyResponse({
        diet: 'normal',
        beverages: { bier: 'lots', 'bad/key': 'medium', '__proto__': 'prefer' },
        dishVotes: { pizza: 'maybe' },
      }),
    ).toEqual({});
    expect(parseSurveyResponse({ beverages: {}, dishVotes: {} })).toEqual({});
    expect(parseSurveyResponse(null)).toEqual({});
  });

  it('parses optional dietary flags and drops invalid keys/false values', () => {
    expect(
      parseSurveyResponse({
        dietaryFlags: {
          nutAllergy: true,
          lactoseFree: true,
          glutenFree: false,
          'bad/key': true,
          unknown: true,
        },
      }),
    ).toEqual({ dietaryFlags: { nutAllergy: true, lactoseFree: true } });
    expect(parseSurveyResponse({ dietaryFlags: {} })).toEqual({});
  });

  it('parses the survey root and drops empty or unsafe member nodes', () => {
    expect(
      parseSurveyResponses({
        'member-1': { diet: 'all', beverages: { radler: 'much' } },
        'member-2': {},
        'member-3': { dietaryFlags: { nutAllergy: true } },
        'bad/key': { dishVotes: { pizza: 'veto' } },
      }),
    ).toEqual({
      'member-1': { diet: 'all', beverages: { radler: 'much' } },
      'member-3': { dietaryFlags: { nutAllergy: true } },
    });
  });
});

describe('parseBookingLog', () => {
  it('parses booking-log entries and drops unknown kinds', () => {
    const valid = {
      kind: 'expense-created',
      refId: 'exp-1',
      amountCents: 2450,
      date: '2026-08-03',
      category: 'Einkauf',
      payerName: 'Anna',
      actorId: 'ben',
      actorName: 'Ben',
      at: 111,
    };
    expect(parseBookingLog({ log1: valid })).toEqual({ log1: { id: 'log1', ...valid } });
    expect(parseBookingLog({ log1: { ...valid, kind: 'exploded' } })).toEqual({});
    expect(parseBookingLog({ log1: { ...valid, amountCents: 0 } })).toEqual({});
  });
});
