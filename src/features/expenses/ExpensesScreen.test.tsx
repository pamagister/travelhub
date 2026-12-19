/**
 * Gruppenkasse screen tests against a fake ExpensesRepository that
 * mimics RTDB subscriptions (immediate callback + notify on write).
 * The money assertions check the exact records handed to the
 * repository — including the audit/log fields — not just the DOM.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BookingLogEntry,
  Expense,
  ExpenseSettlement,
  Member,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import ExpensesScreen from './ExpensesScreen';

const MEMBERS: Record<string, Member> = {
  'member-anna': { displayName: 'Anna', joinedAt: 100 },
  'member-ben': { displayName: 'Ben', joinedAt: 200 },
  'member-kind': { displayName: 'Kind', joinedAt: 300, isAlias: true },
};

type Subscriber<T> = (value: T) => void;

class FakeExpensesRepository {
  expenses: Record<string, Expense>;
  settlements: Record<string, ExpenseSettlement>;
  bookingLog: Record<string, BookingLogEntry>;
  failNextSave = false;
  private expenseSubs = new Set<Subscriber<Record<string, Expense>>>();
  private settlementSubs = new Set<Subscriber<Record<string, ExpenseSettlement>>>();
  private logSubs = new Set<Subscriber<Record<string, BookingLogEntry>>>();

  constructor(seed: {
    expenses?: Record<string, Expense>;
    settlements?: Record<string, ExpenseSettlement>;
    bookingLog?: Record<string, BookingLogEntry>;
  } = {}) {
    this.expenses = seed.expenses ?? {};
    this.settlements = seed.settlements ?? {};
    this.bookingLog = seed.bookingLog ?? {};
  }

  subscribeExpenses = (callback: Subscriber<Record<string, Expense>>) => {
    this.expenseSubs.add(callback);
    callback(this.expenses);
    return () => { this.expenseSubs.delete(callback); };
  };
  subscribeSettlements = (callback: Subscriber<Record<string, ExpenseSettlement>>) => {
    this.settlementSubs.add(callback);
    callback(this.settlements);
    return () => { this.settlementSubs.delete(callback); };
  };
  subscribeBookingLog = (callback: Subscriber<Record<string, BookingLogEntry>>) => {
    this.logSubs.add(callback);
    callback(this.bookingLog);
    return () => { this.logSubs.delete(callback); };
  };

  saveExpense = vi.fn(async (expense: Expense, log: BookingLogEntry) => {
    if (this.failNextSave) {
      this.failNextSave = false;
      throw new Error('permission denied (rules not deployed yet)');
    }
    this.expenses = { ...this.expenses, [expense.id]: expense };
    this.bookingLog = { ...this.bookingLog, [log.id]: log };
    this.expenseSubs.forEach((cb) => cb(this.expenses));
    this.logSubs.forEach((cb) => cb(this.bookingLog));
  });

  deleteExpense = vi.fn(async (expense: Expense, log: BookingLogEntry) => {
    const next = { ...this.expenses };
    delete next[expense.id];
    this.expenses = next;
    this.bookingLog = { ...this.bookingLog, [log.id]: log };
    this.expenseSubs.forEach((cb) => cb(this.expenses));
    this.logSubs.forEach((cb) => cb(this.bookingLog));
  });

  saveSettlement = vi.fn(async (settlement: ExpenseSettlement, log: BookingLogEntry) => {
    this.settlements = { ...this.settlements, [settlement.id]: settlement };
    this.bookingLog = { ...this.bookingLog, [log.id]: log };
    this.settlementSubs.forEach((cb) => cb(this.settlements));
    this.logSubs.forEach((cb) => cb(this.bookingLog));
  });

  deleteSettlement = vi.fn(async (settlement: ExpenseSettlement, log: BookingLogEntry) => {
    const next = { ...this.settlements };
    delete next[settlement.id];
    this.settlements = next;
    this.bookingLog = { ...this.bookingLog, [log.id]: log };
    this.settlementSubs.forEach((cb) => cb(this.settlements));
    this.logSubs.forEach((cb) => cb(this.bookingLog));
  });
}

function seededExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'exp-1',
    amountCents: 3000,
    category: 'Einkauf',
    date: '2026-08-03',
    payerId: 'member-anna',
    shares: { 'member-anna': 1500, 'member-ben': 1500 },
    names: { 'member-anna': 'Anna', 'member-ben': 'Ben' },
    createdBy: 'member-ben',
    createdByName: 'Ben',
    createdAt: 1000,
    updatedBy: 'member-ben',
    updatedByName: 'Ben',
    updatedAt: 1000,
    ...overrides,
  };
}

function renderScreen(repo = new FakeExpensesRepository()) {
  const repositories = { expenses: repo } as unknown as GroupRepositories;
  const utils = render(
    <ExpensesScreen
      repositories={repositories}
      members={MEMBERS}
      memberId="member-anna"
      displayName="Anna"
      onWriteError={vi.fn()}
    />,
  );
  const input = (selector: string): HTMLInputElement =>
    utils.container.querySelector(selector) as HTMLInputElement;
  return { ...utils, repo, input };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('ExpensesScreen booking', () => {
  it('places payer below amount and date in the right column', () => {
    const { container } = renderScreen();
    const grid = container.querySelector('.expense-booking-grid');
    expect(grid).not.toBeNull();
    expect(
      Array.from(grid?.children ?? []).map((field) => field.querySelector('label')?.textContent),
    ).toEqual(['Betrag (€)', 'Kategorie', 'Bezahlt von', 'Tag']);
    expect(container.querySelector('#expense-payer')?.closest('.expense-booking-grid')).toBe(grid);
    expect(container.querySelector('#expense-date')?.closest('.expense-booking-grid')).toBe(grid);
  });

  it('renders the empty cash desk with all panels', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: 'Übersicht' })).toBeTruthy();
    expect(screen.getByText(/Gesamt 0,00 €/)).toBeTruthy();
    expect(screen.getByText(/in 0 Buchungen/)).toBeTruthy();
    expect(screen.getByText(/Dein Saldo: ausgeglichen/)).toBeTruthy();
    expect(
      screen.queryByText(/Buchungen können bearbeitet werden, bleiben aber als Log-Eintrag sichtbar\./),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Noch keine Ausgaben gebucht.')).toBeTruthy();
    expect(screen.getByText('Alle Salden sind ausgeglichen.')).toBeTruthy();
    expect(screen.getByText('📋 Buchungslog')).toBeTruthy();
  });

  it('renders the individual sections as collapsible details', () => {
    renderScreen();

    for (const label of ['💸 Wer schuldet wem?', '🧾 Ausgaben', '📊 Auswertung', '📋 Buchungslog']) {
      const summary = screen.getByText(label).closest('summary');
      expect(summary).not.toBeNull();
      expect(summary?.parentElement?.tagName).toBe('DETAILS');
      expect(summary?.parentElement).not.toHaveAttribute('open');
    }
  });

  it('books an expense split equally over all checked members by default', async () => {
    const { repo, input } = renderScreen();
    fireEvent.change(input('#expense-amount'), { target: { value: '24,50' } });
    fireEvent.change(input('#expense-category'), { target: { value: 'Einkauf' } });

    // Preview shows the cent-exact split before submitting (digit order:
    // Anna, Ben, Kind by joinedAt — remainder cents go to the first).
    expect(screen.getByText(/Gewichtete Aufteilung/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ausgabe buchen' }));

    await waitFor(() => expect(repo.saveExpense).toHaveBeenCalledTimes(1));
    const [expense, log] = repo.saveExpense.mock.calls[0]!;
    expect(expense.amountCents).toBe(2450);
    expect(expense.category).toBe('Einkauf');
    expect(expense.payerId).toBe('member-anna');
    expect(expense.shares).toEqual({
      'member-anna': 817,
      'member-ben': 817,
      'member-kind': 816,
    });
    expect(expense.names).toEqual({
      'member-anna': 'Anna',
      'member-ben': 'Ben',
      'member-kind': 'Kind',
    });
    expect(expense.createdBy).toBe('member-anna');
    expect(expense.createdByName).toBe('Anna');
    expect(expense.createdAt).toBeGreaterThan(0);
    expect(expense.updatedAt).toBe(expense.createdAt);
    expect(expense.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(log.kind).toBe('expense-created');
    expect(log.refId).toBe(expense.id);
    expect(log.actorName).toBe('Anna');
    expect(log.amountCents).toBe(2450);

    // The booking, its log line, balances and evaluation appear.
    expect(await screen.findByText(/Bezahlt von Anna/)).toBeTruthy();
    expect(screen.getByText(/Log: Eingetragen von Anna am/)).toBeTruthy();
    expect(
      screen.getByText((_content, element) =>
        element?.tagName === 'LI' && ((element.textContent ?? '').replace(/\s+/g, ' ')).includes('Ben — schuldet 8,17 €'),
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Gesamt 24,50 €/)).toBeTruthy();
    expect(input('#expense-amount').value).toBe('');
  });

  it('excludes unchecked participants (e.g. a child for alcohol)', async () => {
    const { repo, input } = renderScreen();
    fireEvent.change(input('#expense-amount'), { target: { value: '10,00' } });
    fireEvent.change(input('#expense-category'), { target: { value: 'Alkohol' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kind' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ausgabe buchen' }));

    await waitFor(() => expect(repo.saveExpense).toHaveBeenCalledTimes(1));
    expect(repo.saveExpense.mock.calls[0]![0].shares).toEqual({
      'member-anna': 500,
      'member-ben': 500,
    });
  });

  it('rejects invalid amounts and empty participant selection without saving', async () => {
    const { repo, input } = renderScreen();
    fireEvent.change(input('#expense-amount'), { target: { value: '12,345' } });
    fireEvent.change(input('#expense-category'), { target: { value: 'Einkauf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ausgabe buchen' }));
    expect(await screen.findByText(/Betrag über 0 €/)).toBeTruthy();
    expect(repo.saveExpense).not.toHaveBeenCalled();

    fireEvent.change(input('#expense-amount'), { target: { value: '10,00' } });
    for (const name of ['Anna', 'Ben', 'Kind']) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ausgabe buchen' }));
    expect(await screen.findByText(/mindestens eine beteiligte Person/)).toBeTruthy();
    expect(repo.saveExpense).not.toHaveBeenCalled();
  });

  it('keeps the entered values when the write fails', async () => {
    const repo = new FakeExpensesRepository();
    repo.failNextSave = true;
    const { input } = renderScreen(repo);
    fireEvent.change(input('#expense-amount'), { target: { value: '9,99' } });
    fireEvent.change(input('#expense-category'), { target: { value: 'Restaurant' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ausgabe buchen' }));

    expect(await screen.findByText(/konnte nicht gespeichert werden/)).toBeTruthy();
    expect(input('#expense-amount').value).toBe('9,99');
  });

  it('offers default and existing categories in the datalist', () => {
    const repo = new FakeExpensesRepository({
      expenses: { 'exp-1': seededExpense({ category: 'Hafen' }) },
    });
    const { container } = renderScreen(repo);
    const values = [...container.querySelectorAll('#expense-category-options option')].map(
      (option) => (option as HTMLOptionElement).value,
    );
    expect(values).toContain('Einkauf');
    expect(values).toContain('Alkohol');
    expect(values).toContain('Hafen');
  });
});

describe('ExpensesScreen edit/delete', () => {
  it('edits an expense, preserves the creation audit and logs the update', async () => {
    const repo = new FakeExpensesRepository({ expenses: { 'exp-1': seededExpense() } });
    const { input } = renderScreen(repo);

    expect(screen.getByText(/Eingetragen von Ben am/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /bearbeiten/ }));
    expect(input('#expense-amount').value).toBe('30,00');
    expect(input('#expense-category').value).toBe('Einkauf');

    fireEvent.change(input('#expense-amount'), { target: { value: '40,00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));

    await waitFor(() => expect(repo.saveExpense).toHaveBeenCalledTimes(1));
    const [expense, log] = repo.saveExpense.mock.calls[0]!;
    expect(expense.id).toBe('exp-1');
    expect(expense.amountCents).toBe(4000);
    expect(expense.createdBy).toBe('member-ben');
    expect(expense.createdAt).toBe(1000);
    expect(expense.updatedBy).toBe('member-anna');
    expect(expense.updatedAt).toBeGreaterThan(1000);
    expect(log.kind).toBe('expense-updated');
    expect(log.actorName).toBe('Anna');
  });

  it('deletes only after explicit confirmation and logs the deletion', async () => {
    const repo = new FakeExpensesRepository({ expenses: { 'exp-1': seededExpense() } });
    renderScreen(repo);

    fireEvent.click(screen.getByRole('button', { name: /löschen/ }));
    expect(screen.getByText(/Log-Eintrag bleibt sichtbar/)).toBeTruthy();
    expect(repo.deleteExpense).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByText(/Log-Eintrag bleibt sichtbar/)).toBeNull();
    expect(repo.deleteExpense).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /löschen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, löschen' }));
    await waitFor(() => expect(repo.deleteExpense).toHaveBeenCalledTimes(1));
    const [, log] = repo.deleteExpense.mock.calls[0]!;
    expect(log.kind).toBe('expense-deleted');
    expect(log.actorName).toBe('Anna');
    expect(await screen.findByText('Noch keine Ausgaben gebucht.')).toBeTruthy();
  });
});

describe('ExpensesScreen settlements', () => {
  it('asks for confirmation before marking a suggested transfer as transferred', async () => {
    const repo = new FakeExpensesRepository({ expenses: { 'exp-1': seededExpense() } });
    renderScreen(repo);

    expect(
      screen.getByText((_content, element) =>
        element?.tagName === 'LI' && ((element.textContent ?? '').replace(/\s+/g, ' ')).includes('Ben — schuldet 15,00 €'),
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Überweisen: Ben an Anna/ }));

    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText(/Es wird eine Ausgleichszahlung von Ben an Anna über 15,00 € für heute verbucht\./),
    ).toBeTruthy();
    expect(repo.saveSettlement).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(repo.saveSettlement).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Überweisen: Ben an Anna/ })).toBeTruthy();
  });

  it('marks a suggested transfer as paid after confirmation and zeroes the balance', async () => {
    const repo = new FakeExpensesRepository({ expenses: { 'exp-1': seededExpense() } });
    renderScreen(repo);

    fireEvent.click(screen.getByRole('button', { name: /Überweisen: Ben an Anna/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, überweisen' }));

    await waitFor(() => expect(repo.saveSettlement).toHaveBeenCalledTimes(1));
    const [settlement, log] = repo.saveSettlement.mock.calls[0]!;
    expect(settlement.fromId).toBe('member-ben');
    expect(settlement.toId).toBe('member-anna');
    expect(settlement.amountCents).toBe(1500);
    expect(settlement.createdByName).toBe('Anna');
    expect(log.kind).toBe('settlement-created');

    expect(await screen.findByText(/Alle Salden sind ausgeglichen\./)).toBeTruthy();
    expect(screen.getByText(/Verbucht von Anna am/)).toBeTruthy();
    expect(screen.getByText(/Ausgleich über 15,00 € verbucht/)).toBeTruthy();
  });

  it('switches between simplified chain transfers and pairwise debts', () => {
    // Anna pays for Anna+Ben; Ben pays for Ben+Kind:
    // simplified = Kind → Anna (chain netting), pairwise = Kind → Ben → Anna.
    const repo = new FakeExpensesRepository({
      expenses: {
        'exp-1': seededExpense({
          id: 'exp-1',
          amountCents: 2000,
          payerId: 'member-anna',
          shares: { 'member-anna': 1000, 'member-ben': 1000 },
          names: { 'member-anna': 'Anna', 'member-ben': 'Ben' },
        }),
        'exp-2': seededExpense({
          id: 'exp-2',
          amountCents: 2000,
          payerId: 'member-ben',
          shares: { 'member-ben': 1000, 'member-kind': 1000 },
          names: { 'member-ben': 'Ben', 'member-kind': 'Kind' },
        }),
      },
    });
    renderScreen(repo);

    const rowWith = (text: string) =>
      screen.getByText((_content, element) =>
        element?.tagName === 'LI' && ((element.textContent ?? '').replace(/\s+/g, ' ')).includes(text),
      );
    expect(rowWith('Kind → Anna')).toBeTruthy();
    expect(
      screen.queryByText((_content, element) =>
        element?.tagName === 'LI' && ((element.textContent ?? '').replace(/\s+/g, ' ')).includes('Kind → Ben'),
      ),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Paarweise' }));
    expect(rowWith('Kind → Ben')).toBeTruthy();
    expect(rowWith('Ben → Anna')).toBeTruthy();
  });

  it('books a manual settlement and deletes it only with confirmation', async () => {
    const repo = new FakeExpensesRepository({ expenses: { 'exp-1': seededExpense() } });
    const { container, input } = renderScreen(repo);

    const from = container.querySelector('#settlement-from') as HTMLSelectElement;
    const to = container.querySelector('#settlement-to') as HTMLSelectElement;
    fireEvent.change(from, { target: { value: 'member-ben' } });
    fireEvent.change(to, { target: { value: 'member-anna' } });
    fireEvent.change(input('#settlement-amount'), { target: { value: '1,23' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ausgleich verbuchen' }));

    await waitFor(() => expect(repo.saveSettlement).toHaveBeenCalledTimes(1));
    expect(repo.saveSettlement.mock.calls[0]![0]).toMatchObject({
      fromId: 'member-ben',
      toId: 'member-anna',
      amountCents: 123,
    });

    fireEvent.click(screen.getByRole('button', { name: /Ausgleich Ben an Anna löschen/ }));
    expect(screen.getByText(/wirklich löschen\?/)).toBeTruthy();
    expect(repo.deleteSettlement).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Ja, löschen' })[0]!);
    await waitFor(() => expect(repo.deleteSettlement).toHaveBeenCalledTimes(1));
    expect(repo.deleteSettlement.mock.calls[0]![1].kind).toBe('settlement-deleted');
  });
});

describe('ExpensesScreen evaluation and log', () => {
  it('evaluates by category, day and person', () => {
    const repo = new FakeExpensesRepository({
      expenses: {
        'exp-1': seededExpense(),
        'exp-2': seededExpense({
          id: 'exp-2',
          amountCents: 4500,
          category: 'Diesel',
          date: '2026-08-04',
          payerId: 'member-ben',
          shares: { 'member-ben': 4500 },
          names: { 'member-ben': 'Ben' },
        }),
      },
    });
    renderScreen(repo);

    // Category chip on the booking plus the category summary row.
    expect(screen.getAllByText('Diesel').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/45,00 € \(1 Buchung\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/03\.08\.2026/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/04\.08\.2026/).length).toBeGreaterThan(0);
    expect(screen.getByText(/bezahlt 30,00 € · Anteil 15,00 €/)).toBeTruthy();
    expect(screen.getByText(/bezahlt 45,00 € · Anteil 60,00 €/)).toBeTruthy();
  });

  it('shows the booking log, including entries for deleted bookings', () => {
    const repo = new FakeExpensesRepository({
      expenses: { 'exp-1': seededExpense() },
      bookingLog: {
        'log-1': {
          id: 'log-1',
          kind: 'expense-created',
          refId: 'exp-1',
          amountCents: 3000,
          date: '2026-08-03',
          category: 'Einkauf',
          payerName: 'Anna',
          actorId: 'member-ben',
          actorName: 'Ben',
          at: 1000,
        },
        'log-2': {
          id: 'log-2',
          kind: 'expense-deleted',
          refId: 'exp-gone',
          amountCents: 999,
          date: '2026-08-02',
          category: 'Restaurant',
          actorId: 'member-anna',
          actorName: 'Anna',
          at: 2000,
        },
      },
    });
    renderScreen(repo);

    expect(screen.getByText(/Ben hat eine Ausgabe über 30,00 € \(Einkauf\) für den 03\.08\.2026 eingetragen/)).toBeTruthy();
    expect(screen.getByText(/Anna hat die Ausgabe vom 02\.08\.2026 über 9,99 € \(Restaurant\) gelöscht/)).toBeTruthy();
  });
});
