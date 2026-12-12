import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TRIP_PARAMS,
  EMPTY_SELECTIONS,
} from './models';
import {
  parseGroupInfo,
  parseManualItems,
  parseMembers,
  parseNumberMap,
  parsePlan,
  parseSelections,
  parseShoppingOverrides,
  parseShoppingState,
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
    ).toEqual({ personen: 1, tage: 1, antialkoholiker: 1 });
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
      }),
    ).toEqual({
      m1: { displayName: 'Martina', joinedAt: 123 },
      m2: { joinedAt: 0 },
      m3: { joinedAt: 5 },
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
