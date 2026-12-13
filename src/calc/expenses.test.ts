/**
 * Money-safety tests for the Gruppenkasse calc layer (pure functions):
 * cent-exact splitting for every amount/participant count, zero-sum
 * balances, transfers that really settle everyone, pairwise netting,
 * and strict German amount parsing that never rounds silently.
 */
import { describe, expect, it } from 'vitest';

import type { Expense, ExpenseSettlement } from '../data/models';
import {
  centsToInputValue,
  computeBalances,
  computePairwiseDebts,
  computeSimplifiedTransfers,
  expenseLogEntry,
  formatCents,
  formatDateKeyDE,
  isValidDateKey,
  parseEuroToCents,
  settlementLogEntry,
  sharesSumToTotal,
  splitEqually,
  splitByWeights,
  summarizeByCategory,
  summarizeByDay,
  summarizeByPerson,
  todayDateKey,
  validateExpenseDraft,
  validateSettlementDraft,
  type PersonBalance,
} from './expenses';

let seq = 0;
function makeExpense(
  overrides: Partial<Expense> & Pick<Expense, 'amountCents' | 'payerId' | 'shares'>,
): Expense {
  seq += 1;
  return {
    id: `expense-${seq}`,
    category: 'Einkauf',
    date: '2026-08-03',
    names: {},
    createdBy: overrides.payerId,
    createdByName: overrides.payerId,
    createdAt: 1000 + seq,
    updatedBy: overrides.payerId,
    updatedByName: overrides.payerId,
    updatedAt: 1000 + seq,
    ...overrides,
  };
}

function makeSettlement(
  overrides: Partial<ExpenseSettlement> & Pick<ExpenseSettlement, 'fromId' | 'toId' | 'amountCents'>,
): ExpenseSettlement {
  seq += 1;
  return {
    id: `settlement-${seq}`,
    date: '2026-08-04',
    fromName: overrides.fromId,
    toName: overrides.toId,
    createdBy: overrides.fromId,
    createdByName: overrides.fromId,
    createdAt: 2000 + seq,
    ...overrides,
  };
}

describe('parseEuroToCents', () => {
  it('parses German and dotted decimal input to integer cents', () => {
    expect(parseEuroToCents('24,50')).toBe(2450);
    expect(parseEuroToCents('24.50')).toBe(2450);
    expect(parseEuroToCents('24,5')).toBe(2450);
    expect(parseEuroToCents('12')).toBe(1200);
    expect(parseEuroToCents('0,01')).toBe(1);
    expect(parseEuroToCents(' 7,99 ')).toBe(799);
    expect(parseEuroToCents('100000')).toBe(10_000_000);
  });

  it('rejects anything ambiguous instead of rounding silently', () => {
    for (const bad of ['', ' ', '-5', '+5', '1,234', '12,345', '1.234,56', '100.000', 'abc', '12a', '1 000', '12,', ',50', '€ 12']) {
      expect(parseEuroToCents(bad), bad).toBeNull();
    }
    expect(parseEuroToCents('100000,01')).toBeNull(); // above the rule maximum
  });
});

describe('formatting', () => {
  it('formats cents as German euros and back to editable input', () => {
    expect(formatCents(1234)).toContain('12,34');
    expect(formatCents(1234)).toContain('€');
    expect(formatCents(0)).toContain('0,00');
    expect(formatCents(-250)).toContain('-2,50');
    expect(centsToInputValue(2450)).toBe('24,50');
    expect(centsToInputValue(5)).toBe('0,05');
    expect(centsToInputValue(1200)).toBe('12,00');
    expect(parseEuroToCents(centsToInputValue(9999))).toBe(9999);
  });

  it('validates real calendar days and renders them German-style', () => {
    expect(isValidDateKey('2024-02-29')).toBe(true); // leap year
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidDateKey('2026-8-3')).toBe(false);
    expect(isValidDateKey('03.08.2026')).toBe(false);
    expect(formatDateKeyDE('2026-08-03')).toBe('03.08.2026');
    expect(formatDateKeyDE('nonsense')).toBe('nonsense');
    expect(todayDateKey(new Date(2026, 11, 13))).toBe('2026-12-13');
  });
});

describe('splitEqually', () => {
  it('gives remainder cents to the first participants and always sums exactly', () => {
    expect(splitEqually(1000, ['a', 'b', 'c'])).toEqual({ a: 334, b: 333, c: 333 });
    expect(splitEqually(1, ['a', 'b', 'c'])).toEqual({ a: 1, b: 0, c: 0 });
    expect(splitEqually(9999, ['a', 'b', 'c', 'd'])).toEqual({
      a: 2500,
      b: 2500,
      c: 2500,
      d: 2499,
    });
    expect(splitEqually(500, ['a'])).toEqual({ a: 500 });
  });

  it('sums exactly for a sweep of amounts and participant counts', () => {
    for (const amount of [0, 1, 2, 3, 7, 99, 100, 101, 12345, 999999]) {
      for (let count = 1; count <= 9; count += 1) {
        const ids = Array.from({ length: count }, (_, i) => `p${i}`);
        const shares = splitEqually(amount, ids);
        expect(Object.values(shares).reduce((sum, cents) => sum + cents, 0)).toBe(amount);
        expect(Object.keys(shares)).toHaveLength(count);
      }
    }
  });

  it('throws on empty/duplicate participants and non-integer amounts', () => {
    expect(() => splitEqually(100, [])).toThrow(RangeError);
    expect(() => splitEqually(100, ['a', 'a'])).toThrow(RangeError);
    expect(() => splitEqually(-1, ['a'])).toThrow(RangeError);
    expect(() => splitEqually(10.5, ['a'])).toThrow(RangeError);
  });
});

describe('splitByWeights', () => {
  it('allocates weighted shares exactly and deterministically', () => {
    expect(splitByWeights(1000, ['adult', 'child'], { adult: 1, child: 0.5 })).toEqual({ adult: 667, child: 333 });
    expect(splitByWeights(1000, ['a', 'b', 'c'], { a: 1, b: 0.5, c: 0 })).toEqual({ a: 667, b: 333, c: 0 });
    expect(splitByWeights(1, ['a', 'b'], { a: 1, b: 1 })).toEqual({ a: 1, b: 0 });
  });
  it('rejects invalid and all-zero weights', () => {
    expect(() => splitByWeights(100, ['a'], { a: 0 })).toThrow(RangeError);
    expect(() => splitByWeights(100, ['a'], { a: -1 })).toThrow(RangeError);
    expect(() => splitByWeights(100, ['a'], { a: Number.NaN })).toThrow(RangeError);
  });
});

describe('draft validation', () => {
  const valid = {
    amountCents: 2450,
    category: 'Einkauf',
    description: '',
    date: '2026-08-03',
    payerId: 'anna',
    participantIds: ['anna', 'ben'],
  };

  it('accepts a valid expense and settlement draft', () => {
    expect(validateExpenseDraft(valid)).toBeNull();
    expect(
      validateSettlementDraft({ amountCents: 100, date: '2026-08-03', fromId: 'ben', toId: 'anna' }),
    ).toBeNull();
  });

  it('reports each expense problem with a stable code', () => {
    expect(validateExpenseDraft({ ...valid, amountCents: 0 })).toBe('amount-invalid');
    expect(validateExpenseDraft({ ...valid, amountCents: null })).toBe('amount-invalid');
    expect(validateExpenseDraft({ ...valid, amountCents: 10.5 })).toBe('amount-invalid');
    expect(validateExpenseDraft({ ...valid, category: '  ' })).toBe('category-empty');
    expect(validateExpenseDraft({ ...valid, category: 'x'.repeat(51) })).toBe('category-too-long');
    expect(validateExpenseDraft({ ...valid, description: 'x'.repeat(101) })).toBe('description-too-long');
    expect(validateExpenseDraft({ ...valid, date: '2026-02-30' })).toBe('date-invalid');
    expect(validateExpenseDraft({ ...valid, payerId: '' })).toBe('payer-missing');
    expect(validateExpenseDraft({ ...valid, participantIds: [] })).toBe('participants-empty');
    expect(validateExpenseDraft({ ...valid, participantIds: ['anna', 'anna'] })).toBe('participants-duplicate');
  });

  it('reports each settlement problem with a stable code', () => {
    const base = { amountCents: 100, date: '2026-08-03', fromId: 'ben', toId: 'anna' };
    expect(validateSettlementDraft({ ...base, amountCents: 0 })).toBe('amount-invalid');
    expect(validateSettlementDraft({ ...base, date: 'kaputt' })).toBe('date-invalid');
    expect(validateSettlementDraft({ ...base, fromId: '' })).toBe('person-missing');
    expect(validateSettlementDraft({ ...base, toId: 'ben' })).toBe('same-person');
  });
});

describe('balances and simplified transfers', () => {
  const expenses = [
    // Anna pays 100 € for all four (2500 each).
    makeExpense({
      amountCents: 10000,
      payerId: 'anna',
      shares: { anna: 2500, ben: 2500, clara: 2500, david: 2500 },
      category: 'Einkauf',
    }),
    // Ben pays 30 € for Anna+Ben only (children excluded): 1500 each.
    makeExpense({
      amountCents: 3000,
      payerId: 'ben',
      shares: { anna: 1500, ben: 1500 },
      category: 'Alkohol',
      date: '2026-08-04',
    }),
  ];

  it('nets paid, shares and settlements to zero-sum balances', () => {
    const balances = computeBalances(expenses, []);
    const byId = new Map(balances.map((b) => [b.personId, b.balanceCents]));
    expect(byId.get('anna')).toBe(6000);
    expect(byId.get('ben')).toBe(-1000);
    expect(byId.get('clara')).toBe(-2500);
    expect(byId.get('david')).toBe(-2500);
    expect(balances.reduce((sum, b) => sum + b.balanceCents, 0)).toBe(0);

    const settled = computeBalances(expenses, [
      makeSettlement({ fromId: 'ben', toId: 'anna', amountCents: 1000 }),
    ]);
    const settledById = new Map(settled.map((b) => [b.personId, b.balanceCents]));
    expect(settledById.get('ben')).toBe(0);
    expect(settledById.get('anna')).toBe(5000);
    expect(settled.reduce((sum, b) => sum + b.balanceCents, 0)).toBe(0);
  });

  it('settles with the greedy minimal transfers and zeroes everyone out', () => {
    const balances = computeBalances(expenses, [
      makeSettlement({ fromId: 'ben', toId: 'anna', amountCents: 1000 }),
    ]);
    const transfers = computeSimplifiedTransfers(balances);
    expect(transfers).toEqual([
      { fromId: 'clara', toId: 'anna', amountCents: 2500 },
      { fromId: 'david', toId: 'anna', amountCents: 2500 },
    ]);
    const after = new Map(balances.map((b) => [b.personId, b.balanceCents]));
    for (const transfer of transfers) {
      after.set(transfer.fromId, after.get(transfer.fromId)! + transfer.amountCents);
      after.set(transfer.toId, after.get(transfer.toId)! - transfer.amountCents);
    }
    expect([...after.values()].every((value) => value === 0)).toBe(true);
  });

  it('spans partial debts across creditors deterministically (n−1 transfers)', () => {
    const balances: PersonBalance[] = [
      { personId: 'a', balanceCents: 1000, paidCents: 0, shareCents: 0, settlementsInCents: 0, settlementsOutCents: 0 },
      { personId: 'b', balanceCents: 4000, paidCents: 0, shareCents: 0, settlementsInCents: 0, settlementsOutCents: 0 },
      { personId: 'c', balanceCents: -2000, paidCents: 0, shareCents: 0, settlementsInCents: 0, settlementsOutCents: 0 },
      { personId: 'd', balanceCents: -3000, paidCents: 0, shareCents: 0, settlementsInCents: 0, settlementsOutCents: 0 },
    ];
    expect(computeSimplifiedTransfers(balances)).toEqual([
      { fromId: 'd', toId: 'b', amountCents: 3000 },
      { fromId: 'c', toId: 'b', amountCents: 1000 },
      { fromId: 'c', toId: 'a', amountCents: 1000 },
    ]);
    expect(computeSimplifiedTransfers([])).toEqual([]);
    expect(
      computeSimplifiedTransfers(
        balances.map((b) => ({ ...b, balanceCents: 0 })),
      ),
    ).toEqual([]);
  });

  it('keeps zero-sum and settles fully for a deterministic pseudo-random trip', () => {
    // LCG with a fixed seed: same bookings on every run.
    let state = 42;
    const next = (): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state;
    };
    const people = ['anna', 'ben', 'clara', 'david', 'emma'];
    const randomExpenses: Expense[] = [];
    const randomSettlements: ExpenseSettlement[] = [];
    for (let i = 0; i < 60; i += 1) {
      const amountCents = 1 + (next() % 50000);
      const payer = people[next() % people.length]!;
      const count = 1 + (next() % people.length);
      const participants = [...people].sort(() => (next() % 3) - 1).slice(0, count);
      randomExpenses.push(
        makeExpense({ amountCents, payerId: payer, shares: splitEqually(amountCents, participants) }),
      );
    }
    for (let i = 0; i < 15; i += 1) {
      const from = people[next() % people.length]!;
      const to = people[next() % people.length]!;
      if (from === to) continue;
      randomSettlements.push(
        makeSettlement({ fromId: from, toId: to, amountCents: 1 + (next() % 10000) }),
      );
    }
    const balances = computeBalances(randomExpenses, randomSettlements);
    expect(balances.reduce((sum, b) => sum + b.balanceCents, 0)).toBe(0);
    const transfers = computeSimplifiedTransfers(balances);
    const after = new Map(balances.map((b) => [b.personId, b.balanceCents]));
    for (const transfer of transfers) {
      expect(transfer.amountCents).toBeGreaterThan(0);
      after.set(transfer.fromId, after.get(transfer.fromId)! + transfer.amountCents);
      after.set(transfer.toId, after.get(transfer.toId)! - transfer.amountCents);
    }
    expect([...after.values()].every((value) => value === 0)).toBe(true);
    const nonzero = balances.filter((b) => b.balanceCents !== 0).length;
    expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nonzero - 1));
    for (const expense of randomExpenses) {
      expect(sharesSumToTotal(expense)).toBe(true);
    }
  });
});

describe('pairwise debts', () => {
  const expenses = [
    makeExpense({
      amountCents: 10000,
      payerId: 'anna',
      shares: { anna: 2500, ben: 2500, clara: 2500 },
      category: 'Einkauf',
    }),
    // Ben pays for Anna+Ben: Anna owes Ben 1500 of this, netted against above.
    makeExpense({
      amountCents: 3000,
      payerId: 'ben',
      shares: { anna: 1500, ben: 1500 },
      category: 'Alkohol',
    }),
  ];

  it('nets direct debts per pair without involving third parties', () => {
    expect(computePairwiseDebts(expenses, [])).toEqual([
      { fromId: 'clara', toId: 'anna', amountCents: 2500 },
      { fromId: 'ben', toId: 'anna', amountCents: 1000 },
    ]);
  });

  it('settlements reduce, remove and flip pairwise debts', () => {
    expect(
      computePairwiseDebts(expenses, [makeSettlement({ fromId: 'ben', toId: 'anna', amountCents: 1000 })]),
    ).toEqual([{ fromId: 'clara', toId: 'anna', amountCents: 2500 }]);

    expect(
      computePairwiseDebts(expenses, [makeSettlement({ fromId: 'ben', toId: 'anna', amountCents: 1500 })]),
    ).toEqual([
      { fromId: 'clara', toId: 'anna', amountCents: 2500 },
      { fromId: 'anna', toId: 'ben', amountCents: 500 },
    ]);
  });

  it('ignores a payer-only expense in pairwise view when nobody shares it', () => {
    const solo = [
      makeExpense({ amountCents: 999, payerId: 'anna', shares: { anna: 999 } }),
    ];
    expect(computePairwiseDebts(solo, [])).toEqual([]);
    expect(computeBalances(solo, []).map((b) => b.balanceCents)).toEqual([0]);
  });
});

describe('summaries', () => {
  const expenses = [
    makeExpense({ amountCents: 10000, payerId: 'anna', shares: { anna: 5000, ben: 5000 }, category: 'Diesel', date: '2026-08-03' }),
    makeExpense({ amountCents: 3000, payerId: 'ben', shares: { anna: 1500, ben: 1500 }, category: 'Alkohol', date: '2026-08-03' }),
    makeExpense({ amountCents: 4500, payerId: 'anna', shares: { ben: 4500 }, category: 'Diesel', date: '2026-08-04' }),
  ];

  it('groups totals by category (largest first), day (chronological) and person', () => {
    expect(summarizeByCategory(expenses)).toEqual([
      { category: 'Diesel', totalCents: 14500, count: 2 },
      { category: 'Alkohol', totalCents: 3000, count: 1 },
    ]);
    expect(summarizeByDay(expenses)).toEqual([
      { date: '2026-08-03', totalCents: 13000, count: 2 },
      { date: '2026-08-04', totalCents: 4500, count: 1 },
    ]);
    expect(summarizeByPerson(expenses)).toEqual([
      { personId: 'anna', paidCents: 14500, shareCents: 6500 },
      { personId: 'ben', paidCents: 3000, shareCents: 11000 },
    ]);
  });
});

describe('booking-log builders', () => {
  it('snapshots amount, category, date and names at action time', () => {
    const expense = makeExpense({
      amountCents: 2450,
      category: 'Einkauf',
      date: '2026-08-03',
      payerId: 'anna',
      shares: { anna: 1225, ben: 1225 },
      names: { anna: 'Anna', ben: 'Ben' },
    });
    expect(expenseLogEntry('expense-created', expense, { id: 'ben', name: 'Ben' }, 555, 'log-1')).toEqual({
      id: 'log-1',
      kind: 'expense-created',
      refId: expense.id,
      amountCents: 2450,
      date: '2026-08-03',
      category: 'Einkauf',
      payerName: 'Anna',
      actorId: 'ben',
      actorName: 'Ben',
      at: 555,
    });

    const settlement = makeSettlement({
      fromId: 'ben',
      toId: 'anna',
      amountCents: 1000,
      fromName: 'Ben',
      toName: 'Anna',
    });
    expect(
      settlementLogEntry('settlement-created', settlement, { id: 'anna', name: 'Anna' }, 777, 'log-9'),
    ).toMatchObject({
      kind: 'settlement-created',
      refId: settlement.id,
      amountCents: 1000,
      date: '2026-08-04',
      fromName: 'Ben',
      toName: 'Anna',
      actorName: 'Anna',
      at: 777,
    });
  });
});
