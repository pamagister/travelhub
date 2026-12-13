/**
 * Pure shared-cash (Gruppenkasse) calculations — no React, no Firebase.
 *
 * Money rules enforced here (single source of truth for every layer):
 * - All amounts are integer euro cents. Floats never enter balances.
 * - `parseEuroToCents` accepts German decimal input ("24,50", "24.5",
 *   "12") with at most two decimal digits and no thousand separators;
 *   anything else is rejected instead of being silently rounded.
 * - Equal splits (`splitEqually`) assign the remainder cents to the
 *   first participants in the given order, so shares always sum
 *   exactly to the total — for every amount and participant count.
 * - Balances net expenses against recorded settlements, so the sum
 *   of all balances over any valid booking set is exactly zero.
 * - Simplified transfers are the greedy minimal set; pairwise debts
 *   net direct payer/participant debts (and settlements) per pair
 *   without chain netting. Both views derive from the same bookings.
 */

import {
  LIMITS,
  type BookingLogEntry,
  type BookingLogKind,
  type Expense,
  type ExpenseSettlement,
} from '../data/models';

/** Predefined categories offered in the UI; users may add their own. */
export const DEFAULT_EXPENSE_CATEGORIES: readonly string[] = [
  'Einkauf',
  'Restaurant',
  'Übernachtung',
  'Reisekosten',
  'Alkohol',
] as const;

/* ------------------------------------------------------------------ */
/* Amount parsing / formatting                                         */
/* ------------------------------------------------------------------ */

/**
 * Parse a German euro amount ("24,50", "24.5", "12") into integer
 * cents. Returns `null` for anything ambiguous or out of range:
 * empty input, signs, thousand separators, more than two decimal
 * digits, or values above the rule maximum. "0" parses to 0 — the
 * callers decide that expenses/settlements must be > 0.
 */
export function parseEuroToCents(input: string): number | null {
  const trimmed = input.trim();
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const euros = Number.parseInt(match[1]!, 10);
  const cents = match[2] === undefined ? 0 : Number.parseInt(match[2].padEnd(2, '0'), 10);
  const total = euros * 100 + cents;
  if (!Number.isSafeInteger(total) || total > LIMITS.expenseAmountCents.max) {
    return null;
  }
  return total;
}

/** Format integer cents as a German euro string, e.g. `12,34 €`. */
export function formatCents(cents: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100);
}

/** Format cents as a plain editable input value like `24,50`. */
export function centsToInputValue(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  const euros = Math.floor(absolute / 100);
  const rest = String(absolute % 100).padStart(2, '0');
  return `${sign}${euros},${rest}`;
}

/* ------------------------------------------------------------------ */
/* Date keys (local calendar days, `YYYY-MM-DD`)                       */
/* ------------------------------------------------------------------ */

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when `value` is a real calendar day in `YYYY-MM-DD` shape. */
export function isValidDateKey(value: string): boolean {
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Local today as a `YYYY-MM-DD` key (no UTC day-shift surprises). */
export function todayDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Render a date key German-style (`13.12.2026`); invalid keys pass through. */
export function formatDateKeyDE(dateKey: string): string {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match || !isValidDateKey(dateKey)) {
    return dateKey;
  }
  return `${match[3]}.${match[2]}.${match[1]}`;
}

/** Render an epoch-ms timestamp as German date + time (`13.12.2026, 14:03`). */
export function formatTimestampDE(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '—';
  }
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

/* ------------------------------------------------------------------ */
/* Splitting                                                           */
/* ------------------------------------------------------------------ */

/**
 * Split `amountCents` equally over `participantIds` (order matters:
 * the first `amount % n` participants receive one extra cent).
 * The returned shares always sum exactly to `amountCents` and every
 * participant is present, even with a 0 share. Throws on invalid
 * input instead of producing a lossy split.
 */
export function splitEqually(
  amountCents: number,
  participantIds: readonly string[],
): Record<string, number> {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new RangeError('amountCents must be a non-negative integer');
  }
  if (participantIds.length === 0) {
    throw new RangeError('At least one participant is required');
  }
  const seen = new Set<string>();
  for (const id of participantIds) {
    if (!id || seen.has(id)) {
      throw new RangeError(`Invalid or duplicate participant: ${JSON.stringify(id)}`);
    }
    seen.add(id);
  }
  const count = participantIds.length;
  const base = Math.floor(amountCents / count);
  const remainder = amountCents - base * count;
  const shares: Record<string, number> = {};
  participantIds.forEach((id, index) => {
    shares[id] = base + (index < remainder ? 1 : 0);
  });
  return shares;
}

/** True when the shares of a booking exactly cover its total. */
/** Weighted cent-exact split using the largest-remainder method. */
export function splitByWeights(amountCents: number, participantIds: readonly string[], weights: Readonly<Record<string, number>>): Record<string, number> {
  if (!Number.isInteger(amountCents) || amountCents < 0) throw new RangeError('Invalid amount');
  if (!participantIds.length || new Set(participantIds).size !== participantIds.length || participantIds.some((id) => !id)) throw new RangeError('Participants must be unique non-empty IDs');
  const entries = participantIds.map((id, index) => {
    const weight = weights[id] ?? 1;
    if (!Number.isFinite(weight) || weight < 0) throw new RangeError(`Invalid weight for ${id}`);
    return { id, index, weight, cents: 0, remainder: 0 };
  });
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(totalWeight > 0) || !Number.isFinite(totalWeight)) throw new RangeError('At least one positive cost factor is required');
  let allocated = 0;
  for (const entry of entries) { const exact = amountCents * entry.weight / totalWeight; entry.cents = Math.floor(exact); entry.remainder = exact - entry.cents; allocated += entry.cents; }
  const order = [...entries].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < amountCents - allocated; i += 1) order[i]!.cents += 1;
  return Object.fromEntries(entries.map(({ id, cents }) => [id, cents]));
}

export function sharesSumToTotal(expense: Pick<Expense, 'amountCents' | 'shares'>): boolean {
  let sum = 0;
  for (const cents of Object.values(expense.shares)) {
    sum += cents;
  }
  return sum === expense.amountCents;
}

/* ------------------------------------------------------------------ */
/* Input validation (structured codes; the UI maps them to German)     */
/* ------------------------------------------------------------------ */

export type ExpenseValidationError =
  | 'amount-invalid'
  | 'category-empty'
  | 'category-too-long'
  | 'description-too-long'
  | 'date-invalid'
  | 'payer-missing'
  | 'participants-empty'
  | 'participants-duplicate';

export interface ExpenseDraft {
  amountCents: number | null;
  category: string;
  description?: string;
  date: string;
  payerId: string;
  participantIds: readonly string[];
}

/** Validate an expense draft; `null` means valid. First error wins. */
export function validateExpenseDraft(draft: ExpenseDraft): ExpenseValidationError | null {
  if (
    draft.amountCents === null ||
    !Number.isInteger(draft.amountCents) ||
    draft.amountCents < LIMITS.expenseAmountCents.min ||
    draft.amountCents > LIMITS.expenseAmountCents.max
  ) {
    return 'amount-invalid';
  }
  const category = draft.category.trim();
  if (!category) {
    return 'category-empty';
  }
  if (category.length > LIMITS.expenseCategoryMaxLength) {
    return 'category-too-long';
  }
  if ((draft.description ?? '').length > LIMITS.expenseDescriptionMaxLength) {
    return 'description-too-long';
  }
  if (!isValidDateKey(draft.date)) {
    return 'date-invalid';
  }
  if (!draft.payerId) {
    return 'payer-missing';
  }
  if (draft.participantIds.length === 0) {
    return 'participants-empty';
  }
  if (new Set(draft.participantIds).size !== draft.participantIds.length) {
    return 'participants-duplicate';
  }
  return null;
}

export type SettlementValidationError =
  | 'amount-invalid'
  | 'date-invalid'
  | 'person-missing'
  | 'same-person';

export interface SettlementDraft {
  amountCents: number | null;
  date: string;
  fromId: string;
  toId: string;
}

/** Validate a settlement draft; `null` means valid. First error wins. */
export function validateSettlementDraft(draft: SettlementDraft): SettlementValidationError | null {
  if (
    draft.amountCents === null ||
    !Number.isInteger(draft.amountCents) ||
    draft.amountCents < LIMITS.expenseAmountCents.min ||
    draft.amountCents > LIMITS.expenseAmountCents.max
  ) {
    return 'amount-invalid';
  }
  if (!isValidDateKey(draft.date)) {
    return 'date-invalid';
  }
  if (!draft.fromId || !draft.toId) {
    return 'person-missing';
  }
  if (draft.fromId === draft.toId) {
    return 'same-person';
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Balances, simplified transfers, pairwise debts                      */
/* ------------------------------------------------------------------ */

export interface PersonBalance {
  personId: string;
  /** Positive: the crew owes this person; negative: this person owes. */
  balanceCents: number;
  paidCents: number;
  shareCents: number;
  settlementsOutCents: number;
  settlementsInCents: number;
}

export interface MoneyTransfer {
  fromId: string;
  toId: string;
  amountCents: number;
}

function emptyBalance(personId: string): PersonBalance {
  return {
    personId,
    balanceCents: 0,
    paidCents: 0,
    shareCents: 0,
    settlementsOutCents: 0,
    settlementsInCents: 0,
  };
}

/**
 * Net balance per person: paid expenses minus own shares plus
 * settlements paid out minus settlements received. Self-shares (payer is a
 * participant) cancel out correctly — they add to both `paidCents`
 * and `shareCents`. Over every valid booking set the balances sum
 * to exactly zero.
 */
export function computeBalances(
  expenses: readonly Expense[],
  settlements: readonly ExpenseSettlement[],
): PersonBalance[] {
  const byId = new Map<string, PersonBalance>();
  const ensure = (personId: string): PersonBalance => {
    let balance = byId.get(personId);
    if (!balance) {
      balance = emptyBalance(personId);
      byId.set(personId, balance);
    }
    return balance;
  };
  for (const expense of expenses) {
    ensure(expense.payerId).paidCents += expense.amountCents;
    for (const [personId, cents] of Object.entries(expense.shares)) {
      ensure(personId).shareCents += cents;
    }
  }
  for (const settlement of settlements) {
    if (settlement.fromId === settlement.toId) {
      continue;
    }
    ensure(settlement.fromId).settlementsOutCents += settlement.amountCents;
    ensure(settlement.toId).settlementsInCents += settlement.amountCents;
  }
  const result = [...byId.values()];
  for (const balance of result) {
    // Settlements paid out move a debtor's balance up towards zero
    // (and a creditor's down), hence +out / −instead of the reverse.
    balance.balanceCents =
      balance.paidCents -
      balance.shareCents +
      balance.settlementsOutCents -
      balance.settlementsInCents;
  }
  result.sort((a, b) => a.personId.localeCompare(b.personId));
  return result;
}

/**
 * Greedy minimal transfer set settling all balances (at most n−1
 * transfers for n people with non-zero balances). Deterministic:
 * largest debts/credits first, ties broken by person ID.
 * Assumes zero-sum balances (guaranteed for parsed bookings).
 */
export function computeSimplifiedTransfers(
  balances: readonly PersonBalance[],
): MoneyTransfer[] {
  const debtors = balances
    .filter((balance) => balance.balanceCents < 0)
    .map((balance) => ({ personId: balance.personId, open: -balance.balanceCents }))
    .sort((a, b) => b.open - a.open || a.personId.localeCompare(b.personId));
  const creditors = balances
    .filter((balance) => balance.balanceCents > 0)
    .map((balance) => ({ personId: balance.personId, open: balance.balanceCents }))
    .sort((a, b) => b.open - a.open || a.personId.localeCompare(b.personId));
  const transfers: MoneyTransfer[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex]!;
    const creditor = creditors[creditorIndex]!;
    const amountCents = Math.min(debtor.open, creditor.open);
    if (amountCents > 0) {
      transfers.push({ fromId: debtor.personId, toId: creditor.personId, amountCents });
      debtor.open -= amountCents;
      creditor.open -= amountCents;
    }
    if (debtor.open === 0) {
      debtorIndex += 1;
    }
    if (creditor.open === 0) {
      creditorIndex += 1;
    }
  }
  return transfers;
}

/**
 * Pairwise direct debts: who owes the payer of each expense for
 * their share, netted per unordered pair (A owes B €10 while B owes
 * A €4 shows as A → B €6). Settlements reduce the corresponding
 * pair and may flip its direction when overpaid. No chain netting
 * across different people — this is the "pairwise" view.
 */
export function computePairwiseDebts(
  expenses: readonly Expense[],
  settlements: readonly ExpenseSettlement[],
): MoneyTransfer[] {
  const directed = new Map<string, Map<string, number>>();
  const add = (fromId: string, toId: string, cents: number): void => {
    if (fromId === toId || cents === 0) {
      return;
    }
    let targets = directed.get(fromId);
    if (!targets) {
      targets = new Map<string, number>();
      directed.set(fromId, targets);
    }
    targets.set(toId, (targets.get(toId) ?? 0) + cents);
  };
  const get = (fromId: string, toId: string): number =>
    directed.get(fromId)?.get(toId) ?? 0;
  for (const expense of expenses) {
    for (const [personId, cents] of Object.entries(expense.shares)) {
      add(personId, expense.payerId, cents);
    }
  }
  for (const settlement of settlements) {
    // A settlement from A to B reduces what A owes B, i.e. it acts
    // like a reverse debt of B against A in the pairwise netting.
    add(settlement.toId, settlement.fromId, settlement.amountCents);
  }
  const pairIds = new Set<string>();
  for (const [fromId, targets] of directed.entries()) {
    for (const toId of targets.keys()) {
      pairIds.add(JSON.stringify([fromId, toId].sort()));
    }
  }
  const transfers: MoneyTransfer[] = [];
  for (const pairKey of pairIds) {
    const [a, b] = JSON.parse(pairKey) as [string, string];
    const net = get(a, b) - get(b, a);
    if (net > 0) {
      transfers.push({ fromId: a, toId: b, amountCents: net });
    } else if (net < 0) {
      transfers.push({ fromId: b, toId: a, amountCents: -net });
    }
  }
  transfers.sort(
    (x, y) =>
      y.amountCents - x.amountCents ||
      x.fromId.localeCompare(y.fromId) ||
      x.toId.localeCompare(y.toId),
  );
  return transfers;
}

/* ------------------------------------------------------------------ */
/* Summaries (Auswertung)                                              */
/* ------------------------------------------------------------------ */

export interface CategorySummary {
  category: string;
  totalCents: number;
  count: number;
}

/** Totals per category, largest first (ties alphabetical, de-DE). */
export function summarizeByCategory(expenses: readonly Expense[]): CategorySummary[] {
  const byCategory = new Map<string, CategorySummary>();
  for (const expense of expenses) {
    const entry = byCategory.get(expense.category) ?? {
      category: expense.category,
      totalCents: 0,
      count: 0,
    };
    entry.totalCents += expense.amountCents;
    entry.count += 1;
    byCategory.set(expense.category, entry);
  }
  return [...byCategory.values()].sort(
    (a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category, 'de'),
  );
}

export interface DaySummary {
  date: string;
  totalCents: number;
  count: number;
}

/** Totals per expense day, chronological (ISO keys sort lexically). */
export function summarizeByDay(expenses: readonly Expense[]): DaySummary[] {
  const byDay = new Map<string, DaySummary>();
  for (const expense of expenses) {
    const entry = byDay.get(expense.date) ?? { date: expense.date, totalCents: 0, count: 0 };
    entry.totalCents += expense.amountCents;
    entry.count += 1;
    byDay.set(expense.date, entry);
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface PersonSummary {
  personId: string;
  paidCents: number;
  shareCents: number;
}

/** Paid and owed-share totals per person, largest payments first. */
export function summarizeByPerson(expenses: readonly Expense[]): PersonSummary[] {
  const byId = new Map<string, PersonSummary>();
  const ensure = (personId: string): PersonSummary => {
    let entry = byId.get(personId);
    if (!entry) {
      entry = { personId, paidCents: 0, shareCents: 0 };
      byId.set(personId, entry);
    }
    return entry;
  };
  for (const expense of expenses) {
    ensure(expense.payerId).paidCents += expense.amountCents;
    for (const [personId, cents] of Object.entries(expense.shares)) {
      ensure(personId).shareCents += cents;
    }
  }
  return [...byId.values()].sort(
    (a, b) => b.paidCents - a.paidCents || a.personId.localeCompare(b.personId),
  );
}

/* ------------------------------------------------------------------ */
/* Booking-log entry builders (snapshots taken at action time)         */
/* ------------------------------------------------------------------ */

export interface BookingActor {
  id: string;
  name: string;
}

/** Log entry for an expense action (created/updated/deleted). */
export function expenseLogEntry(
  kind: Extract<BookingLogKind, `expense-${string}`>,
  expense: Expense,
  actor: BookingActor,
  at: number,
  logId: string,
): BookingLogEntry {
  return {
    id: logId,
    kind,
    refId: expense.id,
    amountCents: expense.amountCents,
    date: expense.date,
    category: expense.category,
    payerName: expense.names[expense.payerId] ?? '',
    actorId: actor.id,
    actorName: actor.name,
    at,
  };
}

/** Log entry for a settlement action (created/deleted). */
export function settlementLogEntry(
  kind: Extract<BookingLogKind, `settlement-${string}`>,
  settlement: ExpenseSettlement,
  actor: BookingActor,
  at: number,
  logId: string,
): BookingLogEntry {
  return {
    id: logId,
    kind,
    refId: settlement.id,
    amountCents: settlement.amountCents,
    date: settlement.date,
    fromName: settlement.fromName,
    toName: settlement.toName,
    actorId: actor.id,
    actorName: actor.name,
    at,
  };
}
