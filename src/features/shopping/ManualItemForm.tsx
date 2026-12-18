/**
 * Manual extra-items form (Phase 5, P5-W02; §8/§9).
 *
 * Create and edit share one German form bound to the
 * `ManualItemsRepository` (single-record writes only). On create,
 * `createdBy` is the current member and `createdAt` is set once;
 * edits preserve both fields from the stored record.
 */

import { useEffect, useState, type FormEvent } from 'react';

import type { ManualItem, ManualItemInput } from '../../data/models';
import { generateManualItemId } from './shoppingKeys';
import { Button } from '../../components/Button';

export interface ManualItemFormProps {
  categories: readonly string[];
  memberId: string;
  /** Item being edited, or `null` when creating a new one. */
  editingItem: ManualItem | null;
  onSubmit: (item: ManualItemInput) => void;
  onCancelEdit: () => void;
}

interface Draft {
  name: string;
  amount: string;
  unit: string;
  category: string;
  packSize: string;
  note: string;
}

function emptyDraft(defaultCategory: string): Draft {
  return {
    name: '',
    amount: '',
    unit: '',
    category: defaultCategory,
    packSize: '',
    note: '',
  };
}

function draftFromItem(item: ManualItem): Draft {
  return {
    name: item.name,
    amount: String(item.amount),
    unit: item.unit,
    category: item.category,
    packSize: item.packSize !== undefined ? String(item.packSize) : '',
    note: item.note ?? '',
  };
}

/** Parse a German/English decimal input; `null` when not a finite number. */
export function parseDecimalInput(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export default function ManualItemForm({
  categories,
  memberId,
  editingItem,
  onSubmit,
  onCancelEdit,
}: ManualItemFormProps) {
  const editingId = editingItem?.id ?? null;
  const [draft, setDraft] = useState<Draft>(() =>
    editingItem
      ? draftFromItem(editingItem)
      : emptyDraft(categories[0] ?? 'Sonstiges'),
  );
  const [error, setError] = useState<string | null>(null);

  // Prefill when the edit target changes (or clear back to create mode).
  useEffect(() => {
    setDraft(
      editingItem
        ? draftFromItem(editingItem)
        : emptyDraft(categories[0] ?? 'Sonstiges'),
    );
    setError(null);
    // categories is intentionally not a dependency: only switch drafts
    // when entering/leaving edit mode, not on every catalog re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const setField = (field: keyof Draft, value: string): void => {
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const name = draft.name.trim();
    const unit = draft.unit.trim();
    const amount = parseDecimalInput(draft.amount);
    if (!name) {
      setError('Bitte gib einen Namen ein.');
      return;
    }
    if (amount === null || amount < 0) {
      setError('Bitte gib eine gültige Menge ein (0 oder größer).');
      return;
    }
    if (!unit) {
      setError('Bitte gib eine Einheit ein.');
      return;
    }
    let packSize: number | undefined;
    if (draft.packSize.trim()) {
      const parsed = parseDecimalInput(draft.packSize);
      if (parsed === null || !(parsed > 0)) {
        setError('Die Packgröße muss größer als 0 sein.');
        return;
      }
      packSize = parsed;
    }

    const input: ManualItemInput = {
      id: editingItem?.id ?? generateManualItemId(),
      name,
      amount,
      unit,
      category: draft.category,
      createdBy: editingItem?.createdBy ?? memberId,
      createdAt: editingItem?.createdAt ?? Date.now(),
      ...(packSize !== undefined ? { packSize } : {}),
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
    };
    setError(null);
    onSubmit(input);
    if (!editingItem) {
      setDraft(emptyDraft(categories[0] ?? 'Sonstiges'));
    }
  };

  const isEditing = editingItem !== null;

  return (
    <form
      className="manual-item-form"
      onSubmit={handleSubmit}
      aria-labelledby="manual-item-form-heading"
    >
      <h3 id="manual-item-form-heading">
        {isEditing ? 'Wunsch bearbeiten' : 'Eigenen Wunsch hinzufügen'}
      </h3>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <label htmlFor="manual-item-name">Name</label>
      <input
        id="manual-item-name"
        type="text"
        maxLength={100}
        value={draft.name}
        onChange={(event) => setField('name', event.target.value)}
        placeholder="z. B. Extra Käse"
      />
      <label htmlFor="manual-item-amount">Menge</label>
      <input
        id="manual-item-amount"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={draft.amount}
        onChange={(event) => setField('amount', event.target.value)}
      />
      <label htmlFor="manual-item-unit">Einheit</label>
      <input
        id="manual-item-unit"
        type="text"
        maxLength={30}
        value={draft.unit}
        onChange={(event) => setField('unit', event.target.value)}
        placeholder="z. B. g, Stück, Flasche"
      />
      <label htmlFor="manual-item-category">Kategorie</label>
      <select
        id="manual-item-category"
        value={draft.category}
        onChange={(event) => setField('category', event.target.value)}
      >
        {categories.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
        {/* Keep an out-of-catalog stored category selectable while editing. */}
        {draft.category &&
          !categories.includes(draft.category) && (
            <option value={draft.category}>{draft.category}</option>
          )}
      </select>
      <label htmlFor="manual-item-pack-size">
        Packgröße (optional, in der Einheit oben)
      </label>
      <input
        id="manual-item-pack-size"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={draft.packSize}
        onChange={(event) => setField('packSize', event.target.value)}
      />
      <label htmlFor="manual-item-note">Notiz (optional)</label>
      <input
        id="manual-item-note"
        type="text"
        maxLength={500}
        value={draft.note}
        onChange={(event) => setField('note', event.target.value)}
      />
      <div className="manual-item-form-actions">
        <Button variant="primary" type="submit">
          {isEditing ? 'Änderung speichern' : 'Wunsch hinzufügen'}
        </Button>
        {isEditing && (
          <Button variant="secondary" type="button" onClick={onCancelEdit}>
            Abbrechen
          </Button>
        )}
      </div>
    </form>
  );
}
