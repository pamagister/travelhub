/**
 * Gruppenkasse (shared cash) screen: book expenses split equally among
 * the checked participants, see balances and suggested transfers
 * (simplified or pairwise), record compensation payments, evaluate
 * totals by category/day/person, and read the append-only booking
 * log that shows who entered which booking when.
 *
 * Money invariants live in `calc/expenses.ts` and the repository
 * layer; this component only collects input, renders derived cent
 * values and maps validation codes to German UI text (D12). Deletes
 * always require an explicit inline confirmation (group rule).
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import {
  centsToInputValue,
  computeBalances,
  computePairwiseDebts,
  computeSimplifiedTransfers,
  expenseLogEntry,
  formatCents,
  formatDateKeyDE,
  formatTimestampDE,
  parseEuroToCents,
  settlementLogEntry,
  splitByWeights,
  summarizeByCategory,
  summarizeByDay,
  summarizeByPerson,
  todayDateKey,
  validateExpenseDraft,
  validateSettlementDraft,
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseValidationError,
  type MoneyTransfer,
  type SettlementValidationError,
} from '../../calc/expenses';
import { fallbackPersonLabel } from '../../data/parsers';
import type {
  BookingLogEntry,
  Expense,
  ExpenseSettlement,
  Member,
} from '../../data/models';
import { ChevronDisclosureToggle, DisclosureToggle } from '../../components/DisclosureToggle';
import TrashButton from '../../components/TrashButton';
import { Button } from '../../components/Button';
import type { GroupRepositories } from '../../data/repositories';

export interface ExpensesScreenProps {
  repositories: GroupRepositories;
  members: Record<string, Member>;
  memberId: string;
  /** Own display name as stored on this device, if any. */
  displayName?: string | null;
  onWriteError: () => void;
}

const EXPENSE_ERROR_TEXT: Record<ExpenseValidationError, string> = {
  'amount-invalid': 'Bitte gib einen Betrag über 0 € ein (z. B. 24,50).',
  'category-empty': 'Bitte gib eine Kategorie ein.',
  'category-too-long': 'Die Kategorie darf höchstens 50 Zeichen lang sein.',
  'description-too-long': 'Die Beschreibung darf höchstens 100 Zeichen lang sein.',
  'date-invalid': 'Bitte wähle einen gültigen Tag.',
  'payer-missing': 'Bitte wähle, wer bezahlt hat.',
  'participants-empty': 'Bitte wähle mindestens eine beteiligte Person.',
  'participants-duplicate': 'Eine Person ist doppelt ausgewählt.',
};

const SETTLEMENT_ERROR_TEXT: Record<SettlementValidationError, string> = {
  'amount-invalid': 'Bitte gib einen Betrag über 0 € ein (z. B. 12,50).',
  'date-invalid': 'Bitte wähle einen gültigen Tag.',
  'person-missing': 'Bitte wähle beide Personen.',
  'same-person': 'Zahler und Empfänger müssen unterschiedlich sein.',
};

function newBookingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `b-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function bookingCountText(count: number): string {
  return count === 1 ? '1 Buchung' : `${count} Buchungen`;
}

/** Human-readable sentence for one append-only log entry. */
function logSentence(entry: BookingLogEntry): string {
  const amount = formatCents(entry.amountCents);
  const day = formatDateKeyDE(entry.date);
  switch (entry.kind) {
    case 'expense-created':
      return `${entry.actorName} hat eine Ausgabe über ${amount} (${entry.category || 'ohne Kategorie'}) für den ${day} eingetragen (bezahlt von ${entry.payerName || '—'}).`;
    case 'expense-updated':
      return `${entry.actorName} hat die Ausgabe vom ${day} über ${amount} (${entry.category || 'ohne Kategorie'}) bearbeitet (bezahlt von ${entry.payerName || '—'}).`;
    case 'expense-deleted':
      return `${entry.actorName} hat die Ausgabe vom ${day} über ${amount} (${entry.category || 'ohne Kategorie'}) gelöscht.`;
    case 'settlement-created':
      return `${entry.actorName} hat einen Ausgleich über ${amount} verbucht: ${entry.fromName || '—'} → ${entry.toName || '—'} (Tag ${day}).`;
    case 'settlement-deleted':
      return `${entry.actorName} hat die Ausgleichszahlung über ${amount} (${entry.fromName || '—'} → ${entry.toName || '—'}, Tag ${day}) gelöscht.`;
  }
}

type TransferView = 'simplified' | 'pairwise';

export default function ExpensesScreen({
  repositories,
  members,
  memberId,
  displayName,
  onWriteError,
}: ExpensesScreenProps) {
  const [expenses, setExpenses] = useState<Record<string, Expense>>({});
  const [settlements, setSettlements] = useState<Record<string, ExpenseSettlement>>({});
  const [bookingLog, setBookingLog] = useState<Record<string, BookingLogEntry>>({});

  // Expense form state.
  const [amountText, setAmountText] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => todayDateKey());
  const [payerId, setPayerId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const participantsInitialized = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Settlement / transfer state.
  const [transferView, setTransferView] = useState<TransferView>('simplified');
  const [actionError, setActionError] = useState<string | null>(null);
  const [markingKey, setMarkingKey] = useState<string | null>(null);
  const [manualFrom, setManualFrom] = useState('');
  const [manualTo, setManualTo] = useState('');
  const [manualAmountText, setManualAmountText] = useState('');
  const [manualDate, setManualDate] = useState(() => todayDateKey());
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSaving, setManualSaving] = useState(false);

  // Inline delete confirmations (one expense / one settlement at a time).
  const [expenseDeleteId, setExpenseDeleteId] = useState<string | null>(null);
  const [settlementDeleteId, setSettlementDeleteId] = useState<string | null>(null);
  // Confirmation for "Überwiesen" (one suggested transfer at a time).
  const [confirmingTransfer, setConfirmingTransfer] = useState<string | null>(null);

  useEffect(
    () => repositories.expenses.subscribeExpenses(setExpenses),
    [repositories],
  );
  useEffect(
    () => repositories.expenses.subscribeSettlements(setSettlements),
    [repositories],
  );
  useEffect(
    () => repositories.expenses.subscribeBookingLog(setBookingLog),
    [repositories],
  );

  const memberEntries = useMemo(
    () =>
      Object.entries(members).sort(
        ([idA, a], [idB, b]) => a.joinedAt - b.joinedAt || idA.localeCompare(idB),
      ),
    [members],
  );

  const expenseList = useMemo(
    () =>
      Object.values(expenses).sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.createdAt - a.createdAt ||
          b.id.localeCompare(a.id),
      ),
    [expenses],
  );
  const settlementList = useMemo(
    () =>
      Object.values(settlements).sort(
        (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
      ),
    [settlements],
  );
  const logList = useMemo(
    () =>
      Object.values(bookingLog).sort(
        (a, b) => b.at - a.at || b.id.localeCompare(a.id),
      ),
    [bookingLog],
  );

  /**
   * Newest name snapshots per person, used for people who are no
   * longer members (deleted members keep their booked labels).
   */
  const snapshotNames = useMemo(() => {
    const names = new Map<string, string>();
    const oldestFirst = [...expenseList].sort((a, b) => a.createdAt - b.createdAt);
    for (const expense of oldestFirst) {
      for (const [personId, name] of Object.entries(expense.names)) {
        if (name.trim()) names.set(personId, name);
      }
    }
    for (const settlement of [...settlementList].reverse()) {
      if (settlement.fromName.trim()) names.set(settlement.fromId, settlement.fromName);
      if (settlement.toName.trim()) names.set(settlement.toId, settlement.toName);
    }
    return names;
  }, [expenseList, settlementList]);

  const resolveLabel = (personId: string): string => {
    const live = members[personId]?.displayName?.trim();
    if (live) return live;
    return snapshotNames.get(personId) ?? fallbackPersonLabel(personId);
  };

  const actor = useMemo(
    () => ({
      id: memberId,
      name:
        displayName?.trim() ||
        members[memberId]?.displayName?.trim() ||
        fallbackPersonLabel(memberId),
    }),
    [memberId, displayName, members],
  );

  // Persons selectable in the form: current members plus (while
  // editing) payer/participants of the edited booking who may since
  // have left the group.
  const editingExpense = editingId ? (expenses[editingId] ?? null) : null;
  const formPersonIds = useMemo(() => {
    const ids = memberEntries.map(([id]) => id);
    if (editingExpense) {
      if (!ids.includes(editingExpense.payerId)) ids.push(editingExpense.payerId);
      for (const personId of Object.keys(editingExpense.shares)) {
        if (!ids.includes(personId)) ids.push(personId);
      }
    }
    return ids;
    // editingExpense is display-derived; its id drives re-computation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberEntries, editingId]);

  // Default: all members participate. Initialized once, so unchecking
  // everybody stays possible (validation then reports it).
  useEffect(() => {
    if (!participantsInitialized.current && formPersonIds.length > 0) {
      participantsInitialized.current = true;
      setSelectedIds(formPersonIds);
    }
  }, [formPersonIds]);

  const orderedSelectedIds = useMemo(() => {
    const ordered = formPersonIds.filter((id) => selectedIds.includes(id));
    for (const id of selectedIds) {
      if (!ordered.includes(id)) ordered.push(id);
    }
    return ordered;
  }, [formPersonIds, selectedIds]);

  const effectivePayerId =
    payerId && formPersonIds.includes(payerId)
      ? payerId
      : formPersonIds.includes(memberId)
        ? memberId
        : (formPersonIds[0] ?? '');

  const balances = useMemo(
    () => computeBalances(expenseList, settlementList),
    [expenseList, settlementList],
  );
  const balanceById = useMemo(
    () => new Map(balances.map((balance) => [balance.personId, balance])),
    [balances],
  );
  const simplifiedTransfers = useMemo(
    () => computeSimplifiedTransfers(balances),
    [balances],
  );
  const pairwiseTransfers = useMemo(
    () => computePairwiseDebts(expenseList, settlementList),
    [expenseList, settlementList],
  );

  const balanceRows = useMemo(() => {
    const ids = new Set<string>([
      ...balances.map((balance) => balance.personId),
      ...memberEntries.map(([id]) => id),
    ]);
    return [...ids]
      .map((personId) => ({
        personId,
        label: resolveLabel(personId),
        balanceCents: balanceById.get(personId)?.balanceCents ?? 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'de') || a.personId.localeCompare(b.personId));
    // resolveLabel reads live members + snapshots; both are memo inputs above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balances, balanceById, memberEntries, snapshotNames]);

  const categorySummaries = useMemo(() => summarizeByCategory(expenseList), [expenseList]);
  const daySummaries = useMemo(() => summarizeByDay(expenseList), [expenseList]);
  const personSummaries = useMemo(() => summarizeByPerson(expenseList), [expenseList]);
  const totalCents = useMemo(
    () => expenseList.reduce((sum, expense) => sum + expense.amountCents, 0),
    [expenseList],
  );

  const categoryOptions = useMemo(() => {
    const existing = expenseList.map((expense) => expense.category);
    const merged = [...DEFAULT_EXPENSE_CATEGORIES, ...existing];
    return [...new Set(merged)];
  }, [expenseList]);

  const selectedWeights = useMemo(() => Object.fromEntries(orderedSelectedIds.map((id) => [id, members[id]?.costFactor ?? 1])), [orderedSelectedIds, members]);
  const hasPositiveSelectedWeight = orderedSelectedIds.some((id) => (selectedWeights[id] ?? 1) > 0);
  const previewShares = useMemo(() => {
    const amountCents = parseEuroToCents(amountText);
    if (amountCents === null || amountCents <= 0 || orderedSelectedIds.length === 0 || !hasPositiveSelectedWeight) return null;
    return splitByWeights(amountCents, orderedSelectedIds, selectedWeights);
  }, [amountText, orderedSelectedIds, selectedWeights, hasPositiveSelectedWeight]);

  const resetForm = (): void => {
    setEditingId(null);
    setAmountText('');
    setCategory('');
    setDescription('');
    setDate(todayDateKey());
    setFormError(null);
    setSelectedIds(formPersonIds);
    participantsInitialized.current = formPersonIds.length > 0;
  };

  const handleExpenseSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    const amountCents = parseEuroToCents(amountText);
    const draft = {
      amountCents,
      category,
      description,
      date,
      payerId: effectivePayerId,
      participantIds: orderedSelectedIds,
    };
    const errorCode = validateExpenseDraft(draft);
    if (errorCode !== null || amountCents === null) {
      setFormError(
        errorCode
          ? EXPENSE_ERROR_TEXT[errorCode]
          : EXPENSE_ERROR_TEXT['amount-invalid'],
      );
      return;
    }
    if (!hasPositiveSelectedWeight) { setFormError('Mindestens eine teilnehmende Person benötigt einen Kostenfaktor größer als 0.'); return; }
    const shares = splitByWeights(amountCents, orderedSelectedIds, selectedWeights);
    const names: Record<string, string> = {};
    for (const personId of new Set([effectivePayerId, ...orderedSelectedIds])) {
      names[personId] = resolveLabel(personId);
    }
    const now = Date.now();
    const base: Pick<Expense, 'amountCents' | 'category' | 'date' | 'payerId' | 'shares' | 'names'> = {
      amountCents,
      category: category.trim(),
      date,
      payerId: effectivePayerId,
      shares,
      names,
    };
    const cleanDescription = description.trim();
    const expense: Expense =
      editingExpense !== null
        ? {
            ...editingExpense,
            ...base,
            ...(cleanDescription ? { description: cleanDescription } : { description: undefined }),
            updatedBy: actor.id,
            updatedByName: actor.name,
            updatedAt: now,
          }
        : {
            id: newBookingId(),
            ...base,
            ...(cleanDescription ? { description: cleanDescription } : {}),
            createdBy: actor.id,
            createdByName: actor.name,
            createdAt: now,
            updatedBy: actor.id,
            updatedByName: actor.name,
            updatedAt: now,
          };
    const log = expenseLogEntry(
      editingExpense !== null ? 'expense-updated' : 'expense-created',
      expense,
      actor,
      now,
      newBookingId(),
    );
    setSaving(true);
    setFormError(null);
    try {
      await repositories.expenses.saveExpense(expense, log);
      if (editingExpense !== null) {
        resetForm();
      } else {
        // Keep category/payer for a possible next booking at the same
        // place; amount and description start fresh.
        setAmountText('');
        setDescription('');
        setDate(todayDateKey());
        setSelectedIds(formPersonIds);
      }
    } catch {
      setFormError(
        'Die Ausgabe konnte nicht gespeichert werden. Bitte versuche es erneut — deine Eingaben bleiben erhalten.',
      );
      onWriteError();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (expense: Expense): void => {
    setEditingId(expense.id);
    setAmountText(centsToInputValue(expense.amountCents));
    setCategory(expense.category);
    setDescription(expense.description ?? '');
    setDate(expense.date);
    setPayerId(expense.payerId);
    const ids = memberEntries.map(([id]) => id);
    if (!ids.includes(expense.payerId)) ids.push(expense.payerId);
    for (const personId of Object.keys(expense.shares)) {
      if (!ids.includes(personId)) ids.push(personId);
    }
    setSelectedIds(ids.filter((id) => id in expense.shares));
    participantsInitialized.current = true;
    setFormError(null);
    setExpenseDeleteId(null);
    try {
      formRef.current?.scrollIntoView?.({ block: 'start' });
    } catch {
      // Scrolling is a nicety only; never let it break editing.
    }
  };

  const handleDeleteExpense = async (expense: Expense): Promise<void> => {
    if (saving) return;
    const now = Date.now();
    const log = expenseLogEntry('expense-deleted', expense, actor, now, newBookingId());
    setSaving(true);
    setActionError(null);
    try {
      await repositories.expenses.deleteExpense(expense, log);
      setExpenseDeleteId(null);
      if (editingId === expense.id) {
        resetForm();
      }
    } catch {
      setActionError('Die Ausgabe konnte nicht gelöscht werden. Bitte versuche es erneut.');
      onWriteError();
    } finally {
      setSaving(false);
    }
  };

  const recordSettlement = async (
    fromId: string,
    toId: string,
    amountCents: number,
    settlementDate: string,
  ): Promise<boolean> => {
    const now = Date.now();
    const settlement: ExpenseSettlement = {
      id: newBookingId(),
      fromId,
      toId,
      amountCents,
      date: settlementDate,
      fromName: resolveLabel(fromId),
      toName: resolveLabel(toId),
      createdBy: actor.id,
      createdByName: actor.name,
      createdAt: now,
    };
    const log = settlementLogEntry('settlement-created', settlement, actor, now, newBookingId());
    await repositories.expenses.saveSettlement(settlement, log);
    return true;
  };

  const submitMarkPaid = async (transfer: MoneyTransfer): Promise<void> => {
    if (markingKey !== null) return;
    const key = `${transfer.fromId}->${transfer.toId}`;
    setMarkingKey(key);
    setActionError(null);
    try {
      await recordSettlement(transfer.fromId, transfer.toId, transfer.amountCents, todayDateKey());
    } catch {
      setActionError(
        'Die Ausgleichszahlung konnte nicht gespeichert werden. Bitte versuche es erneut.',
      );
      onWriteError();
    } finally {
      setMarkingKey(null);
    }
  };

  /** Opens the confirmation; nothing is booked until it is accepted. */
  const requestMarkPaid = (transfer: MoneyTransfer): void => {
    setConfirmingTransfer(`${transfer.fromId}->${transfer.toId}`);
    setActionError(null);
  };

  const confirmMarkPaid = async (transfer: MoneyTransfer): Promise<void> => {
    setConfirmingTransfer(null);
    await submitMarkPaid(transfer);
  };

  const effectiveManualFrom =
    manualFrom && formPersonIds.includes(manualFrom)
      ? manualFrom
      : formPersonIds.includes(memberId)
        ? memberId
        : (formPersonIds[0] ?? '');
  const effectiveManualTo =
    manualTo && formPersonIds.includes(manualTo) && manualTo !== effectiveManualFrom
      ? manualTo
      : (formPersonIds.find((id) => id !== effectiveManualFrom) ?? '');

  const handleManualSettlement = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (manualSaving) return;
    const amountCents = parseEuroToCents(manualAmountText);
    const errorCode = validateSettlementDraft({
      amountCents,
      date: manualDate,
      fromId: effectiveManualFrom,
      toId: effectiveManualTo,
    });
    if (errorCode !== null || amountCents === null) {
      setManualError(
        errorCode ? SETTLEMENT_ERROR_TEXT[errorCode] : SETTLEMENT_ERROR_TEXT['amount-invalid'],
      );
      return;
    }
    setManualSaving(true);
    setManualError(null);
    setActionError(null);
    try {
      await recordSettlement(effectiveManualFrom, effectiveManualTo, amountCents, manualDate);
      setManualAmountText('');
      setManualDate(todayDateKey());
    } catch {
      setManualError(
        'Die Ausgleichszahlung konnte nicht gespeichert werden. Bitte versuche es erneut — deine Eingaben bleiben erhalten.',
      );
      onWriteError();
    } finally {
      setManualSaving(false);
    }
  };

  const handleDeleteSettlement = async (settlement: ExpenseSettlement): Promise<void> => {
    if (markingKey !== null) return;
    const now = Date.now();
    const log = settlementLogEntry('settlement-deleted', settlement, actor, now, newBookingId());
    setMarkingKey(settlement.id);
    setActionError(null);
    try {
      await repositories.expenses.deleteSettlement(settlement, log);
      setSettlementDeleteId(null);
    } catch {
      setActionError(
        'Die Ausgleichszahlung konnte nicht gelöscht werden. Bitte versuche es erneut.',
      );
      onWriteError();
    } finally {
      setMarkingKey(null);
    }
  };

  const visibleTransfers = transferView === 'simplified' ? simplifiedTransfers : pairwiseTransfers;
  const noMembers = formPersonIds.length === 0;

  return (
    <div className="gruppenkasse">
      <section className="panel" aria-labelledby="gruppenkasse-heading">
        <details className="category-section global-disclosure-exempt">
        <summary className="category-summary overview-summary" aria-label="Übersicht ein- oder ausklappen"><div className="overview-summary-copy"><h2 id="gruppenkasse-heading">Übersicht</h2><span className="overview-summary-line">Gesamt {formatCents(totalCents)} in {bookingCountText(expenseList.length)}</span></div><DisclosureToggle /></summary>
        <div className="gruppenkasse-summary overview-details">
          <p>
            Dein Saldo:{' '}
            {(() => {
              const ownBalance = balanceById.get(memberId)?.balanceCents ?? 0;
              return ownBalance > 0
                ? `bekommst ${formatCents(ownBalance)}`
                : ownBalance < 0
                  ? `schuldest ${formatCents(-ownBalance)}`
                  : 'ausgeglichen';
            })()}
          </p>
          <p>Offene Überweisungen: {simplifiedTransfers.length}</p>
          <p>
            Pro Person:{' '}
            {formatCents(Math.round(totalCents / Math.max(1, memberEntries.length)))}
          </p>
        </div>
        </details>
      </section>

      <section className="panel expense-booking-panel">
        <form ref={formRef} onSubmit={(event) => void handleExpenseSubmit(event)}>
          <h3>{editingExpense !== null ? 'Ausgabe bearbeiten' : 'Ausgabe buchen'}</h3>
          {noMembers && (
            <p>
              Es gibt noch keine Mitglieder in dieser Gruppe. Sobald jemand beitritt,
              kannst du Ausgaben buchen.
            </p>
          )}
          <div className="form-grid expense-booking-grid">
            <div>
              <label htmlFor="expense-amount">Betrag (€)</label>
              <input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="z. B. 24,50"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                disabled={saving || noMembers}
              />
            </div>
            <div>
              <label htmlFor="expense-category">Kategorie</label>
              <input
                id="expense-category"
                type="text"
                list="expense-category-options"
                autoComplete="off"
                maxLength={50}
                placeholder="z. B. Einkauf"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                disabled={saving || noMembers}
              />
              <datalist id="expense-category-options">
                {categoryOptions.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="expense-payer">Bezahlt von</label>
              <select
                id="expense-payer"
                value={effectivePayerId}
                onChange={(event) => setPayerId(event.target.value)}
                disabled={saving || noMembers}
              >
                {formPersonIds.map((personId) => (
                  <option key={personId} value={personId}>
                    {resolveLabel(personId)}
                    {personId === memberId ? ' (du)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="expense-date">Tag</label>
              <input
                id="expense-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                disabled={saving || noMembers}
              />
            </div>
          </div>

          <label htmlFor="expense-description">Beschreibung (optional)</label>
          <input
            id="expense-description"
            type="text"
            autoComplete="off"
            maxLength={100}
            placeholder="z. B. Einkauf fürs Abendessen"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={saving || noMembers}
          />

          <fieldset className="expense-participants">
            <legend>Teilnehmende Personen (Standard: alle)</legend>
            {formPersonIds.map((personId) => (
              <label className="shopping-check" key={personId} htmlFor={`expense-participant-${personId}`}>
                <input
                  id={`expense-participant-${personId}`}
                  type="checkbox"
                  checked={selectedIds.includes(personId)}
                  onChange={(event) =>
                    setSelectedIds((current) =>
                      event.target.checked
                        ? [...current, personId]
                        : current.filter((id) => id !== personId),
                    )
                  }
                  disabled={saving}
                />
                <span>{resolveLabel(personId)}{(members[personId]?.costFactor ?? 1) !== 1 ? ` · Faktor ${String(members[personId]?.costFactor ?? 1).replace('.', ',')}` : ''}</span>
              </label>
            ))}
          </fieldset>

          {previewShares !== null && (
            <p aria-live="polite">
              Gewichtete Aufteilung:{' '}
              {Object.entries(previewShares)
                .map(([personId, cents]) => `${resolveLabel(personId)} ${formatCents(cents)}`)
                .join(' · ')}
            </p>
          )}
          {formError !== null && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
          <div className="expense-form-actions">
            <Button variant="primary" type="submit" disabled={saving || noMembers}>
              {saving
                ? 'Wird gespeichert …'
                : editingExpense !== null
                  ? 'Änderungen speichern'
                  : 'Ausgabe buchen'}
            </Button>
            {editingExpense !== null && (
              <Button variant="secondary"
                type="button"
                onClick={resetForm}
                disabled={saving}
              >
                Abbrechen
              </Button>
            )}
          </div>
          {editingExpense !== null && (
            <p>
              Log: Eingetragen von {editingExpense.createdByName} am{' '}
              {formatTimestampDE(editingExpense.createdAt)} Uhr.
            </p>
          )}
        </form>
      </section>

      <section className="panel" aria-labelledby="balances-heading">
        <details className="category-section">
        <summary className="category-summary" aria-label="Wer schuldet wem? ein- oder ausklappen">
          <h2 id="balances-heading">💸 Wer schuldet wem?</h2>
          <DisclosureToggle />
        </summary>
        {actionError !== null && (
          <p className="error" role="alert">
            {actionError}
          </p>
        )}
        {balanceRows.length === 0 ? (
          <p>Noch keine Salden.</p>
        ) : (
          <ul className="expense-balance-list">
            {balanceRows.map((row) => (
              <li key={row.personId}>
                <strong>{row.label}</strong>{' '}
                {row.balanceCents > 0
                  ? `— bekommt ${formatCents(row.balanceCents)}`
                  : row.balanceCents < 0
                    ? `— schuldet ${formatCents(-row.balanceCents)}`
                    : '— ausgeglichen'}
              </li>
            ))}
          </ul>
        )}

        <div className="expense-view-toggle" role="group" aria-label="Ansicht der Überweisungen">
          <button
            type="button"
            aria-pressed={transferView === 'simplified'}
            onClick={() => setTransferView('simplified')}
          >
            Vereinfacht
          </button>
          <button
            type="button"
            aria-pressed={transferView === 'pairwise'}
            onClick={() => setTransferView('pairwise')}
          >
            Paarweise
          </button>
        </div>

        <h3>{transferView === 'simplified' ? 'Vereinfachte Überweisungen' : 'Paarweise Schulden'}</h3>
        {visibleTransfers.length === 0 ? (
          <p>Alle Salden sind ausgeglichen.</p>
        ) : (
          <ul className="expense-transfer-list">
            {visibleTransfers.map((transfer) => {
              const key = `${transfer.fromId}->${transfer.toId}`;
              return (
                <li key={key}>
                  <span>
                    <strong>{resolveLabel(transfer.fromId)}</strong> →{' '}
                    <strong>{resolveLabel(transfer.toId)}</strong>:{' '}
                    {formatCents(transfer.amountCents)}
                  </span>{' '}
                  {confirmingTransfer === key ? (
                    <span
                      className="expense-transfer-confirmation"
                      role="alertdialog"
                      aria-label={`Ausgleich überweisen bestätigen: ${resolveLabel(transfer.fromId)} an ${resolveLabel(transfer.toId)}`}
                    >
                      <span>
                        Es wird eine Ausgleichszahlung von{' '}
                        {resolveLabel(transfer.fromId)} an{' '}
                        {resolveLabel(transfer.toId)} über{' '}
                        {formatCents(transfer.amountCents)} für heute verbucht.
                        Die Buchung bleibt im Buchungslog sichtbar und kann später
                        gelöscht werden.
                      </span>
                      <span className="expense-transfer-confirmation-actions">
                        <Button variant="primary"
                          type="button"
                          onClick={() => void confirmMarkPaid(transfer)}
                          disabled={markingKey !== null}
                        >
                          {markingKey === key ? 'Wird gespeichert …' : 'Ja, überweisen'}
                        </Button>{' '}
                        <Button variant="secondary"
                          type="button"
                          onClick={() => setConfirmingTransfer(null)}
                          disabled={markingKey !== null}
                        >
                          Abbrechen
                        </Button>
                      </span>
                    </span>
                  ) : (
                    <Button variant="primary"
                      type="button"
                      aria-label={`Überweisen: ${resolveLabel(transfer.fromId)} an ${resolveLabel(transfer.toId)} ${formatCents(transfer.amountCents)}`}
                      onClick={() => requestMarkPaid(transfer)}
                      disabled={markingKey !== null}
                    >
                      {markingKey === key ? 'Wird gespeichert …' : 'Überwiesen'}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <details className="expense-manual-settlement">
          <summary className="disclosure-summary">
            <span>Ausgleich manuell verbuchen</span>
            <ChevronDisclosureToggle />
          </summary>
          <form onSubmit={(event) => void handleManualSettlement(event)}>
            <label htmlFor="settlement-from">Von</label>
            <select
              id="settlement-from"
              value={effectiveManualFrom}
              onChange={(event) => setManualFrom(event.target.value)}
              disabled={manualSaving || noMembers}
            >
              {formPersonIds.map((personId) => (
                <option key={personId} value={personId}>
                  {resolveLabel(personId)}
                </option>
              ))}
            </select>
            <label htmlFor="settlement-to">An</label>
            <select
              id="settlement-to"
              value={effectiveManualTo}
              onChange={(event) => setManualTo(event.target.value)}
              disabled={manualSaving || noMembers}
            >
              {formPersonIds.map((personId) => (
                <option key={personId} value={personId}>
                  {resolveLabel(personId)}
                </option>
              ))}
            </select>
            <div className="form-grid expense-form-grid">
              <div>
                <label htmlFor="settlement-amount">Betrag (€)</label>
                <input
                  id="settlement-amount"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="z. B. 12,50"
                  value={manualAmountText}
                  onChange={(event) => setManualAmountText(event.target.value)}
                  disabled={manualSaving || noMembers}
                />
              </div>
              <div>
                <label htmlFor="settlement-date">Tag</label>
                <input
                  id="settlement-date"
                  type="date"
                  value={manualDate}
                  onChange={(event) => setManualDate(event.target.value)}
                  disabled={manualSaving || noMembers}
                />
              </div>
            </div>
            {manualError !== null && (
              <p className="error" role="alert">
                {manualError}
              </p>
            )}
            <Button variant="primary" type="submit" disabled={manualSaving || noMembers}>
              {manualSaving ? 'Wird gespeichert …' : 'Ausgleich verbuchen'}
            </Button>
          </form>
        </details>

        <h3>💸 Verbuchte Ausgleichszahlungen</h3>
        {settlementList.length === 0 ? (
          <p>Noch keine Ausgleichszahlungen verbucht.</p>
        ) : (
          <ul className="expense-settlement-list">
            {settlementList.map((settlement) => (
              <li key={settlement.id}>
                <span>
                  <strong>{settlement.fromName}</strong> → <strong>{settlement.toName}</strong>:{' '}
                  {formatCents(settlement.amountCents)} am {formatDateKeyDE(settlement.date)}
                </span>
                <span className="expense-log-line">
                  Verbucht von {settlement.createdByName} am{' '}
                  {formatTimestampDE(settlement.createdAt)} Uhr
                </span>
                {settlementDeleteId === settlement.id ? (
                  <span>
                    <span>Diese Zahlung wirklich löschen?</span>{' '}
                    <Button variant="danger"
                      type="button"
                      onClick={() => void handleDeleteSettlement(settlement)}
                      disabled={markingKey !== null}
                    >
                      Ja, löschen
                    </Button>{' '}
                    <Button variant="secondary"
                      type="button"
                      onClick={() => setSettlementDeleteId(null)}
                    >
                      Abbrechen
                    </Button>
                  </span>
                ) : (
                  <TrashButton
                    label={`Ausgleich ${settlement.fromName} an ${settlement.toName} löschen`}
                    title="Löschen"
                    onClick={() => {
                      setSettlementDeleteId(settlement.id);
                      setExpenseDeleteId(null);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        </details>
      </section>

      <section className="panel" aria-labelledby="expenses-heading">
        <details className="category-section">
        <summary className="category-summary" aria-label="Ausgaben ein- oder ausklappen">
          <h2 id="expenses-heading">🧾 Ausgaben</h2>
          <DisclosureToggle />
        </summary>
        {expenseList.length === 0 ? (
          <p>Noch keine Ausgaben gebucht.</p>
        ) : (
          <ul className="expense-list">
            {expenseList.map((expense) => (
              <li className="expense-item" key={expense.id}>
                <div className="expense-item-head">
                  <strong>{formatCents(expense.amountCents)}</strong>
                  <span className="expense-category-chip">{expense.category}</span>
                  <span>{formatDateKeyDE(expense.date)}</span>
                </div>
                {expense.description && <p>{expense.description}</p>}
                <p>
                  Bezahlt von {expense.names[expense.payerId] ?? resolveLabel(expense.payerId)} ·
                  Aufgeteilt auf{' '}
                  {Object.entries(expense.shares)
                    .map(
                      ([personId, cents]) =>
                        `${expense.names[personId] ?? resolveLabel(personId)} (${formatCents(cents)})`,
                    )
                    .join(', ')}
                </p>
                <p className="expense-log-line">
                  Log: Eingetragen von {expense.createdByName} am{' '}
                  {formatTimestampDE(expense.createdAt)} Uhr.
                  {expense.updatedAt !== expense.createdAt && (
                    <>
                      {' '}
                      Zuletzt bearbeitet von {expense.updatedByName} am{' '}
                      {formatTimestampDE(expense.updatedAt)} Uhr.
                    </>
                  )}
                </p>
                {expenseDeleteId === expense.id ? (
                  <p role="alert">
                    Diese Ausgabe wirklich löschen? Der Log-Eintrag bleibt sichtbar; die Salden
                    werden neu berechnet.{' '}
                    <Button variant="danger"
                      type="button"
                      onClick={() => void handleDeleteExpense(expense)}
                      disabled={saving}
                    >
                      Ja, löschen
                    </Button>{' '}
                    <Button variant="secondary"
                      type="button"
                      onClick={() => setExpenseDeleteId(null)}
                      disabled={saving}
                    >
                      Abbrechen
                    </Button>
                  </p>
                ) : (
                  <div className="expense-item-actions">
                    <Button variant="secondary"
                      type="button"
                      aria-label={`Ausgabe ${formatCents(expense.amountCents)} (${expense.category}) bearbeiten`}
                      onClick={() => startEdit(expense)}
                    >
                      Bearbeiten
                    </Button>{' '}
                    <TrashButton
                      label={`Ausgabe ${formatCents(expense.amountCents)} (${expense.category}) löschen`}
                      title="Löschen"
                      onClick={() => {
                        setExpenseDeleteId(expense.id);
                        setSettlementDeleteId(null);
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        </details>
      </section>

      <section className="panel" aria-labelledby="evaluation-heading">
        <details className="category-section">
        <summary className="category-summary" aria-label="Auswertung ein- oder ausklappen">
          <h2 id="evaluation-heading">📊 Auswertung</h2>
          <DisclosureToggle />
        </summary>
        {expenseList.length === 0 ? (
          <p>Noch keine Daten.</p>
        ) : (
          <>
            <details className="category-section">
              <summary className="category-summary" aria-label="Nach Kategorie ein- oder ausklappen">
                <h3>Nach Kategorie</h3>
                <ChevronDisclosureToggle />
              </summary>
              <ul className="expense-summary-list">
                {categorySummaries.map((summary) => (
                  <li key={summary.category}>
                    <span>{summary.category}</span>
                    <span>
                      {formatCents(summary.totalCents)} ({bookingCountText(summary.count)})
                    </span>
                  </li>
                ))}
              </ul>
            </details>
            <details className="category-section">
              <summary className="category-summary" aria-label="Nach Tag ein- oder ausklappen">
                <h3>Nach Tag</h3>
                <ChevronDisclosureToggle />
              </summary>
              <ul className="expense-summary-list">
                {daySummaries.map((summary) => (
                  <li key={summary.date}>
                    <span>{formatDateKeyDE(summary.date)}</span>
                    <span>
                      {formatCents(summary.totalCents)} ({bookingCountText(summary.count)})
                    </span>
                  </li>
                ))}
              </ul>
            </details>
            <details className="category-section">
              <summary className="category-summary" aria-label="Nach Person ein- oder ausklappen">
                <h3>Nach Person</h3>
                <ChevronDisclosureToggle />
              </summary>
              <ul className="expense-summary-list">
                {personSummaries.map((summary) => (
                  <li key={summary.personId}>
                    <span>{resolveLabel(summary.personId)}</span>
                    <span>
                      bezahlt {formatCents(summary.paidCents)} · Anteil{' '}
                      {formatCents(summary.shareCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
        </details>
      </section>

      <section className="panel" aria-labelledby="booking-log-heading">
        <details className="category-section">
        <summary className="category-summary" aria-label="Buchungslog ein- oder ausklappen">
          <h2 id="booking-log-heading">📋 Buchungslog</h2>
          <DisclosureToggle />
        </summary>
        <p>Wer hat wann welche Buchung eingetragen, bearbeitet oder gelöscht?</p>
        {logList.length === 0 ? (
          <p>Noch keine Einträge im Log.</p>
        ) : (
          <ul className="expense-log-list">
            {logList.map((entry) => (
              <li key={entry.id}>
                <strong>{formatTimestampDE(entry.at)} Uhr:</strong> {logSentence(entry)}
              </li>
            ))}
          </ul>
        )}
        </details>
      </section>
    </div>
  );
}
