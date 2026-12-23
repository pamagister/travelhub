/**
 * Generated shopping list (Phase 5, P5-W01–P5-W05; §8/§9, D5/D9/D12).
 *
 * Subscribes to plan selections, shopping state, overrides and manual
 * items via the injected repositories, feeds params + selections +
 * effective beverages (stored ?? seed default, like the planning
 * screen, never written back) + D9 overrides into `calculateTrip`,
 * and renders the visible lines grouped by the catalog categories
 * with manual items merged into the same grouped/filtered view.
 *
 * Checkoff writes go through `shoppingState` with per-device member
 * attribution (identity props come from `GroupScreen`, which owns the
 * localStorage-backed identity): checking stores
 * `{completed, completedBy, completedByName, completedAt}`, unchecking
 * removes the record (`null`) so no stale attribution remains.
 * Excluded items are hidden by `calc/`; they stay reachable behind an
 * explicit "Ausgeschlossene anzeigen" disclosure so the exclude flag
 * can be turned off again. UI and share text are German (D12); this
 * module imports no `firebase/*` — repositories + calc only.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import { calculateTrip } from '../../calc/calculate';
import type { ShoppingLine, ShoppingLineSource, TripTotals } from '../../calc/types';
import {
  EMPTY_SELECTIONS,
  type ManualItem,
  type ManualItemInput,
  type PlanSelections,
  type ShoppingOverrides,
  type ShoppingState,
  type TripParams,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import { formatNumber } from '../planning/format';
import {
  effectiveBeverageValues,
  type PlanningCatalog,
} from '../planning/PlanningScreen';
import { effectiveNonFoodValues } from '../planning/NonFoodSection';
import { CATEGORY_ICONS } from '../planning/categoryIcons';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import OverviewPanel from '../../components/OverviewPanel';
import TrashButton from '../../components/TrashButton';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import ShareIcon from '../../components/ShareIcon';
import ManualItemForm, { parseDecimalInput } from './ManualItemForm';
import { buildShareText, type ShareGroup } from './shareText';
import { manualShoppingStateKey } from './shoppingKeys';

export interface ShoppingScreenProps {
  repositories: Pick<
    GroupRepositories,
    'plan' | 'shoppingState' | 'shoppingOverrides' | 'manualItems'
  >;
  catalog: PlanningCatalog;
  params: TripParams;
  groupName: string;
  /** Per-device member ID from `GroupScreen` (see module doc). */
  memberId: string;
  /** Per-device display name from `GroupScreen`, if any. */
  displayName?: string | null;
  /** Called when a single-leaf/record write fails (German error in parent). */
  onWriteError?: () => void;
}

type ListFilter = 'alle' | 'offen' | 'erledigt';

const FILTERS: readonly { id: ListFilter; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'offen', label: 'Offen' },
  { id: 'erledigt', label: 'Erledigt' },
];

/** Fallback attribution name when the device has no display name. */
const FALLBACK_MEMBER_NAME = 'Teammitglied';

function formatStockAmount(value: number, basis: string): string {
  const scaled = basis === 'ml' || basis === 'g';
  const amount = scaled ? value / 1000 : value;
  const unit = basis === 'ml' ? 'L' : basis === 'g' ? 'kg' : basis;
  return `${formatNumber(amount)} ${unit}`;
}

/**
 * Label for an expanded shopping line's "Benötigt für" source.
 *
 * Recipe sources keep their title. Beverage sources are drinks when the
 * line category is Getränke; non-drink `absoluteUnits` entries (snacks,
 * kg-priced produce) stay "Snacks und Fingerfood". Teebeutel is an
 * absoluteUnits *drink*, so it must not be labelled as a snack (#87 follow-up).
 */
function shoppingSourceLabel(line: ShoppingLine, source: ShoppingLineSource): string {
  if (source.kind === 'recipe') {
    return `${source.label ?? source.sourceId} ×${formatNumber(source.count, 0)}`;
  }
  if (source.kind === 'beverage') {
    if (source.beverageKind === 'absoluteUnits' && line.category !== 'Getränke') {
      return 'Snacks und Fingerfood';
    }
    return 'Getränke-Grundversorgung';
  }
  return 'Eingeplante Non-Food-Menge';
}

export interface CategoryGroup {
  category: string;
  generated: ShoppingLine[];
  manual: ManualItem[];
}

export interface CategoryProgress {
  done: number;
  total: number;
}

/**
 * Count completed versus total rows in a category. Generated lines are
 * keyed by itemId, manual items by their prefixed shopping-state key.
 * Excluded items are not part of the group and therefore not counted.
 */
export function categoryProgress(
  group: CategoryGroup,
  isCompletedKey: (itemKey: string) => boolean,
): CategoryProgress {
  let done = 0;
  for (const line of group.generated) {
    if (isCompletedKey(line.itemId)) done += 1;
  }
  for (const item of group.manual) {
    if (isCompletedKey(manualShoppingStateKey(item.id))) done += 1;
  }
  return { done, total: group.generated.length + group.manual.length };
}

/** Parse a Vorcrew input (German decimals allowed); empty/invalid → 0. */
function parseVorcrewInput(raw: string): number {
  const parsed = parseDecimalInput(raw);
  return parsed !== null && parsed > 0 ? parsed : 0;
}

/**
 * Vorcrew number input with a local draft so typing (and the
 * subscription round-trip it triggers) does not lose focus or reset
 * the field; remote changes are adopted while the field is unfocused.
 */
function VorcrewInput({
  itemId,
  name,
  basis,
  value,
  onSave,
}: {
  itemId: string;
  name: string;
  basis: string;
  value: number;
  onSave: (itemId: string, vorcrewQty: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = draft ?? (value > 0 ? String(value) : '');

  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      aria-label={`${name} Vorcrew (${basis})`}
      value={shown}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        setDraft(null);
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        if (!focused) {
          setFocused(true);
        }
        onSave(itemId, parseVorcrewInput(event.target.value));
      }}
    />
  );
}

/**
 * Compact one-line summary in the Übersicht card, e.g.
 * "25/70 erledigt  ·  8.430 kJ  ·  322 €  ·  90 kg" (all values rounded
 * to whole numbers). The kJ value is energy per person per day without
 * Getränke (total minus the alcoholic/non-alcoholic drink segments);
 * without a per-day divisor it shows `—`. The done/total progress is
 * prepended only when there is at least one countable line (#87).
 */
export function shoppingTitleSummary(
  totals: TripTotals,
  personen: number,
  tage: number,
  progress?: { done: number; total: number },
): string {
  const perDayDivisor = personen * tage;
  const drinkKj =
    totals.energyBreakdown.alkoholfrei + totals.energyBreakdown.alkoholisch;
  const kjPerPersonDay =
    perDayDivisor > 0
      ? (totals.totalKj - drinkKj) / perDayDivisor
      : null;
  const whole = (value: number) => formatNumber(Math.round(value), 0);
  return [
    ...(progress && progress.total > 0
      ? [`${progress.done}/${progress.total} erledigt`]
      : []),
    `${kjPerPersonDay === null ? '—' : whole(kjPerPersonDay)} kJ`,
    `${whole(totals.totalPrice)} €`,
    `${whole(totals.totalWeightKg)} kg`,
  ].join('  ·  ');
}

export default function ShoppingScreen({
  repositories,
  catalog,
  params,
  groupName,
  memberId,
  displayName,
  onWriteError,
}: ShoppingScreenProps) {
  const [selections, setSelections] = useState<PlanSelections>(EMPTY_SELECTIONS);
  const [shoppingState, setShoppingState] = useState<ShoppingState>({});
  const [overrides, setOverrides] = useState<ShoppingOverrides>({});
  const [manualItems, setManualItems] = useState<
    Record<string, ManualItem>
  >({});
  const [filter, setFilter] = useState<ListFilter>('alle');
  const [editingManualId, setEditingManualId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [expandedItemIds, setExpandedItemIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [showShareTextFallback, setShowShareTextFallback] = useState(false);

  const planRepository = repositories.plan;
  const shoppingStateRepository = repositories.shoppingState;
  const overridesRepository = repositories.shoppingOverrides;
  const manualItemsRepository = repositories.manualItems;

  useEffect(
    () => planRepository.subscribeSelections(setSelections),
    [planRepository],
  );
  useEffect(
    () => shoppingStateRepository.subscribeShoppingState(setShoppingState),
    [shoppingStateRepository],
  );
  useEffect(
    () => overridesRepository.subscribeShoppingOverrides(setOverrides),
    [overridesRepository],
  );
  useEffect(
    () => manualItemsRepository.subscribeManualItems(setManualItems),
    [manualItemsRepository],
  );

  const runWrite = useCallback(
    async (write: () => Promise<void>): Promise<boolean> => {
      try {
        await write();
        return true;
      } catch {
        if (onWriteError) {
          onWriteError();
        } else {
          setLocalError(
            'Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.',
          );
        }
        return false;
      }
    },
    [onWriteError],
  );

  const effectiveBeverages = useMemo(
    () =>
      effectiveBeverageValues(catalog.shoppingItems, selections.beverages),
    [catalog.shoppingItems, selections.beverages],
  );

  const effectiveNonFood = useMemo(
    () =>
      effectiveNonFoodValues(
        catalog.shoppingItems,
        selections.nonFood ?? {},
        params.personen,
        params.tage,
      ),
    [catalog.shoppingItems, selections.nonFood, params.personen, params.tage],
  );

  const planInput = useMemo(
    () => ({
      personen: params.personen,
      tage: params.tage,
      antialkoholiker: params.antialkoholiker,
      breakfast: selections.breakfast,
      snacks: selections.snacks,
      dinners: selections.dinners,
      drinkRounds: selections.drinkRounds,
      beverages: effectiveBeverages,
      nonFood: effectiveNonFood,
    }),
    [params, selections, effectiveBeverages, effectiveNonFood],
  );

  const catalogForCalc = useMemo(
    () => ({
      foods: catalog.foods,
      recipes: catalog.recipes,
      shopping: catalog.shoppingItems,
    }),
    [catalog],
  );

  const result = useMemo(
    () => calculateTrip(planInput, catalogForCalc, overrides),
    [planInput, catalogForCalc, overrides],
  );

  // Excluded lines are hidden by calc; recompute without the flag so
  // they can be shown (and un-excluded) behind the disclosure above.
  const excludedLines = useMemo<readonly ShoppingLine[]>(() => {
    const excludedIds = new Set(
      Object.entries(overrides)
        .filter(([, override]) => override.excluded === true)
        .map(([itemId]) => itemId),
    );
    if (excludedIds.size === 0) {
      return [];
    }
    const withoutExcluded: ShoppingOverrides = {};
    for (const [itemId, override] of Object.entries(overrides)) {
      withoutExcluded[itemId] = { vorcrewQty: override.vorcrewQty };
    }
    return calculateTrip(planInput, catalogForCalc, withoutExcluded).lines.filter(
      (line) => excludedIds.has(line.itemId),
    );
  }, [overrides, planInput, catalogForCalc]);

  const totals: TripTotals = result.totals;

  const catalogCategories = useMemo(() => {
    const seen: string[] = [];
    for (const item of catalog.shoppingItems) {
      if (!seen.includes(item.category)) {
        seen.push(item.category);
      }
    }
    return seen;
  }, [catalog.shoppingItems]);

  const manualItemOptions = useMemo(() => {
    const options = [...catalogCategories];
    if (!options.includes('Sonstiges')) {
      options.push('Sonstiges');
    }
    return options;
  }, [catalogCategories]);

  const sortedManualItems = useMemo(
    () =>
      Object.values(manualItems).sort(
        (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      ),
    [manualItems],
  );

  const groups = useMemo<CategoryGroup[]>(() => {
    const byCategory = new Map<string, CategoryGroup>();
    const ensure = (category: string): CategoryGroup => {
      let group = byCategory.get(category);
      if (!group) {
        group = { category, generated: [], manual: [] };
        byCategory.set(category, group);
      }
      return group;
    };
    for (const category of catalogCategories) {
      ensure(category);
    }
    for (const line of result.lines) {
      ensure(line.category).generated.push(line);
    }
    for (const item of sortedManualItems) {
      ensure(item.category || 'Sonstiges').manual.push(item);
    }
    return [...byCategory.values()]
      .map((group) => ({
        ...group,
        generated: [...group.generated].sort((a, b) => a.name.localeCompare(b.name, 'de')),
        manual: [...group.manual].sort((a, b) => a.name.localeCompare(b.name, 'de')),
      }))
      .sort((a, b) => a.category.localeCompare(b.category, 'de'));
  }, [catalogCategories, result.lines, sortedManualItems]);

  const isCompletedKey = useCallback(
    (itemKey: string) => shoppingState[itemKey]?.completed === true,
    [shoppingState],
  );

  const matchesFilter = useCallback(
    (itemKey: string): boolean => {
      if (filter === 'alle') {
        return true;
      }
      const completed = isCompletedKey(itemKey);
      return filter === 'erledigt' ? completed : !completed;
    },
    [filter, isCompletedKey],
  );

  const shareGroups: readonly ShareGroup[] = useMemo(
    () =>
      groups.map((group) => ({
        category: group.category,
        generated: group.generated,
        manual: group.manual,
      })),
    [groups],
  );

  const shareText = useMemo(
    () =>
      buildShareText(
        groupName,
        shareGroups,
        isCompletedKey,
        (manualId) =>
          overrides[manualShoppingStateKey(manualId)]?.vorcrewQty ?? 0,
        filter,
      ),
    [groupName, shareGroups, isCompletedKey, overrides, filter],
  );

  const listCounts = useMemo(() => {
    let open = 0;
    let done = 0;
    const countKey = (itemKey: string) => {
      if (isCompletedKey(itemKey)) done += 1;
      else open += 1;
    };
    for (const group of groups) {
      group.generated.forEach((line) => countKey(line.itemId));
      group.manual.forEach((item) => countKey(manualShoppingStateKey(item.id)));
    }
    return { open, done, total: open + done };
  }, [groups, isCompletedKey]);

  const visibleLineCount = useMemo(() => {
    let count = 0;
    for (const group of groups) {
      count += group.generated.filter((line) =>
        matchesFilter(line.itemId),
      ).length;
      count += group.manual.filter((item) =>
        matchesFilter(manualShoppingStateKey(item.id)),
      ).length;
    }
    return count;
  }, [groups, matchesFilter]);

  const handleToggleCompleted = useCallback(
    (itemKey: string, completed: boolean): void => {
      void runWrite(async () => {
        if (typeof shoppingStateRepository.setShoppingState === 'function') {
          await shoppingStateRepository.setShoppingState(
            itemKey,
            completed
              ? {
                  completed: true,
                  completedBy: memberId,
                  completedByName:
                    displayName?.trim() || FALLBACK_MEMBER_NAME,
                  completedAt: Date.now(),
                }
              : null,
          );
          return;
        }
        await shoppingStateRepository.setCompleted(
          itemKey,
          completed,
          completed
            ? {
                memberId,
                displayName: displayName?.trim() || FALLBACK_MEMBER_NAME,
                at: Date.now(),
              }
            : undefined,
        );
      });
    },
    [runWrite, shoppingStateRepository, memberId, displayName],
  );

  const handleVorcrewSave = useCallback(
    (itemId: string, vorcrewQty: number): void => {
      void runWrite(() =>
        overridesRepository.setVorcrewQty(itemId, vorcrewQty),
      );
    },
    [runWrite, overridesRepository],
  );

  const handleExcludedToggle = useCallback(
    (itemId: string, excluded: boolean): void => {
      void runWrite(() => overridesRepository.setExcluded(itemId, excluded));
    },
    [runWrite, overridesRepository],
  );

  const handleManualSubmit = useCallback(
    async (item: ManualItemInput): Promise<void> => {
      const saved = await runWrite(() =>
        manualItemsRepository.upsertManualItem(item),
      );
      if (saved) {
        setEditingManualId(null);
      }
    },
    [runWrite, manualItemsRepository],
  );

  const handleManualDelete = useCallback(
    (itemId: string): void => {
      void runWrite(async () => {
        await manualItemsRepository.deleteManualItem(itemId);
      }).then((deleted) => {
        if (deleted) {
          setConfirmingDeleteId(null);
          setEditingManualId((current) =>
            current === itemId ? null : current,
          );
        }
      });
    },
    [runWrite, manualItemsRepository],
  );

  const handleShare = async (): Promise<void> => {
    setShareMessage(null);
    setShowShareTextFallback(false);
    if (!shareText) {
      setShareMessage(
        'Die Liste ist leer – es gibt nichts zu teilen.',
      );
      return;
    }
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({
          title: groupName.trim()
            ? `Einkaufsliste ${groupName.trim()}`
            : 'Einkaufsliste',
          text: shareText,
        });
        setShareMessage('Liste geteilt.');
        return;
      } catch {
        // Fall through to the clipboard fallback below.
      }
    }
    try {
      if (!nav?.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await nav.clipboard.writeText(shareText);
      setShareMessage('Liste in die Zwischenablage kopiert.');
    } catch {
      setShareMessage(
        'Das Kopieren hat nicht geklappt. Bitte kopiere die Liste unten manuell.',
      );
      setShowShareTextFallback(true);
    }
  };

  const editingItem =
    editingManualId !== null
      ? (sortedManualItems.find((item) => item.id === editingManualId) ??
        null)
      : null;

  const renderCompletedBy = (itemKey: string) => {
    const entry = shoppingState[itemKey];
    if (!entry?.completed) {
      return null;
    }
    const name = entry.completedByName?.trim() || FALLBACK_MEMBER_NAME;
    return (
      <span
        className="shopping-completed-by"
        aria-label={`Erledigt von ${name}`}
      >
        🛒 {name}
      </span>
    );
  };

  const toggleOptions = (itemId: string): void => {
    setExpandedItemIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const renderGeneratedLine = (line: ShoppingLine) => {
    const completed = isCompletedKey(line.itemId);
    const override = overrides[line.itemId];
    const expanded = expandedItemIds.has(line.itemId);
    const completedBy = renderCompletedBy(line.itemId);
    const hasAmount = line.vorcrewQty > 0 || line.totalBasis > 0;
    const checkboxId = `shopping-completed-${line.itemId}`;
    return (
      <li key={line.itemId} className="shopping-line">
        <div className="shopping-line-top">
          <div className="shopping-line-main">
            <div className="shopping-line-head">
              <input
                id={checkboxId}
                type="checkbox"
                aria-label={`${line.name} erledigt`}
                checked={completed}
                onChange={(event) =>
                  handleToggleCompleted(line.itemId, event.target.checked)
                }
              />
              <label htmlFor={checkboxId} className="shopping-line-label">
                <span className="shopping-name">{line.name}</span>
                {line.packs !== null && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="shopping-packs">
                      {`${formatNumber(line.packs, 0)}× ${line.packLabel ?? line.name}`}
                    </span>
                  </>
                )}
              </label>
            </div>
            {(hasAmount || completedBy) && (
              <div className="shopping-line-amount">
                {hasAmount ? (
                  <label
                    htmlFor={checkboxId}
                    className="shopping-line-amount-label"
                  >
                    {line.vorcrewQty > 0 ? (
                      <span className="shopping-stock" title="Vorhandener Bestand wird vom Einkaufsbedarf abgezogen">
                        {`${formatStockAmount(line.totalBasis, line.basis)} − ${formatStockAmount(line.vorcrewQty, line.basis)} Bestand = ${formatStockAmount(Math.max(0, line.totalBasis - line.vorcrewQty), line.basis)}`}
                      </span>
                    ) : (
                      <span className="shopping-amount">
                        {`${formatNumber(line.displayAmount)} ${line.displayUnit}`}
                      </span>
                    )}
                  </label>
                ) : null}
                {completedBy}
              </div>
            )}
          </div>
          <button
            type="button"
            className="shopping-line-expand"
            aria-expanded={expanded}
            aria-label={`Optionen für ${line.name} ${expanded ? 'ausblenden' : 'anzeigen'}`}
            onClick={() => toggleOptions(line.itemId)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={expanded ? 'M6 9h12l-6 10z' : 'M9 5l10 7-10 7z'} />
            </svg>
          </button>
        </div>
        {expanded && (
          <div className="line-options-body">
            <label className="line-vorcrew">
              {`Vorcrew (${line.basis})`}
              <VorcrewInput
                itemId={line.itemId}
                name={line.name}
                basis={line.basis}
                value={override?.vorcrewQty ?? line.vorcrewQty ?? 0}
                onSave={handleVorcrewSave}
              />
            </label>
            <label className="line-exclude">
              <input
                type="checkbox"
                aria-label={`${line.name} nicht kaufen`}
                checked={override?.excluded === true}
                onChange={(event) =>
                  handleExcludedToggle(line.itemId, event.target.checked)
                }
              />
              Nicht kaufen
            </label>
            {line.sources.length > 0 && (
              <div className="line-sources">
                <span className="line-sources-heading">Benötigt für:</span>
                <ul className="line-sources-list">
                  {line.sources.map((source) => (
                    <li key={`${source.kind}-${source.sourceId}`}>
                      <span>
                        {shoppingSourceLabel(line, source)}
                      </span>
                      {source.amountBasis > 0 && (
                        <span className="line-source-amount">
                          {`${formatNumber(source.amountBasis)} ${line.basis}`}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  const renderManualLine = (item: ManualItem) => {
    const itemKey = manualShoppingStateKey(item.id);
    const completed = isCompletedKey(itemKey);
    // Handover/Vorcrew stock entered for this manual item is deducted
    // from its purchase amount, exactly like generated lines.
    const stockQty = overrides[itemKey]?.vorcrewQty ?? 0;
    const remaining = Math.max(0, item.amount - stockQty);
    return (
      <li key={item.id} className="shopping-line manual-line">
        <div className="shopping-line-head">
          <label className="shopping-check">
            <input
              type="checkbox"
              aria-label={`${item.name} erledigt`}
              checked={completed}
              onChange={(event) =>
                handleToggleCompleted(itemKey, event.target.checked)
              }
            />
            <span className="shopping-name">{item.name}</span>
          </label>
          <span className="manual-line-actions">
            <Button variant="primary"
              type="button"
              onClick={() => setEditingManualId(item.id)}
            >
              Bearbeiten
            </Button>{' '}
            <TrashButton
              label={`${item.name} löschen`}
              title="Löschen"
              onClick={() => setConfirmingDeleteId(item.id)}
            />
          </span>
        </div>
        {(remaining > 0 ||
          stockQty > 0 ||
          item.packSize !== undefined ||
          Boolean(item.note) ||
          completed) && (
          <div className="shopping-line-amount">
            {remaining > 0 && (
              <span className="shopping-amount">
                {`${formatNumber(remaining)} ${item.unit}`}
              </span>
            )}
            {stockQty > 0 && (
              <span className="shopping-stock" title="Vorhandener Bestand wird vom Einkaufsbedarf abgezogen">
                {`${formatNumber(item.amount)} ${item.unit} − ${formatNumber(stockQty)} Bestand = ${formatNumber(remaining)} ${item.unit}`}
              </span>
            )}
            {item.packSize !== undefined && (
              <span className="shopping-packs hint">
                {`Packgröße: ${formatNumber(item.packSize)} ${item.unit}`}
              </span>
            )}
            {item.note && <span className="hint">{item.note}</span>}
            {renderCompletedBy(itemKey)}
          </div>
        )}
        {confirmingDeleteId === item.id && (
          <div role="alertdialog" aria-label={`${item.name} löschen`}>
            <p>{`„${item.name}“ wirklich löschen?`}</p>
            <Button variant="danger"
              type="button"
              onClick={() => handleManualDelete(item.id)}
            >
              Ja, löschen
            </Button>{' '}
            <Button variant="secondary"
              type="button"
              onClick={() => setConfirmingDeleteId(null)}
            >
              Abbrechen
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="shopping">
      <OverviewPanel
        className="shopping-overview"
        titleId="shopping-heading"
        status={shoppingTitleSummary(totals, params.personen, params.tage, {
          done: listCounts.done,
          total: listCounts.total,
        })}
      >
        <div className="overview-details">
          <p>
            Offen {listCounts.open} · Erledigt {listCounts.done}
            {listCounts.total > 0 &&
              ` (${formatNumber(Math.round((listCounts.done / listCounts.total) * 100), 0)} %)`}
          </p>
          <p>Ausgeschlossen {excludedLines.length}</p>
          {totals.missingPriceItems.length > 0 && (
            <p>{totals.missingPriceItems.length} Positionen ohne Preis</p>
          )}
          {totals.missingWeightItems.length > 0 && (
            <p>{totals.missingWeightItems.length} Positionen ohne Gewicht</p>
          )}
        </div>
        {localError && (
          <p className="error" role="alert">
            {localError}
          </p>
        )}
      </OverviewPanel>

      <section className="panel panel-slim shopping-actions-panel">
        <div className="shopping-actions-row">
          <div
            className="shopping-filter"
            role="group"
            aria-label="Filter"
          >
            {FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <IconButton
            label="Liste teilen"
            className="shopping-share-button"
            onClick={() => void handleShare()}
          >
            <ShareIcon />
          </IconButton>
        </div>
        <div className="shopping-share">
          {shareText === null && (
            <p className="hint">
              Die Liste ist leer – es gibt nichts zu teilen.
            </p>
          )}
          {shareMessage && (
            <p aria-live="polite">{shareMessage}</p>
          )}
          {showShareTextFallback && shareText !== null && (
            <textarea
              aria-label="Liste als Text"
              readOnly
              rows={8}
              value={shareText}
            />
          )}
        </div>
      </section>

      {visibleLineCount === 0 ? (
        <section className="panel">
          <p>Keine Einträge für diesen Filter.</p>
        </section>
      ) : (
        groups.map((group, groupIndex) => {
          const generated = group.generated.filter((line) =>
            matchesFilter(line.itemId),
          );
          const manual = group.manual.filter((item) =>
            matchesFilter(manualShoppingStateKey(item.id)),
          );
          const items = [
            ...generated.map((item) => ({ kind: 'generated' as const, item })),
            ...manual.map((item) => ({ kind: 'manual' as const, item })),
          ].sort((a, b) => a.item.name.localeCompare(b.item.name, 'de'));
          if (items.length === 0) {
            return null;
          }
          const progress = categoryProgress(group, isCompletedKey);
          const complete =
            progress.total > 0 && progress.done === progress.total;
          const progressLabel = complete
            ? 'alle in dieser Kategorie gekauft'
            : `${progress.done} von ${progress.total} gekauft`;
          return (
            <section
              key={group.category}
              className="panel shopping-category-panel"
              aria-labelledby={`shopping-category-${groupIndex}`}
            >
              <details className="shopping-category category-section">
                <summary
                  className="category-summary"
                  aria-label={`${group.category}: ${progressLabel}. Ein- oder ausklappen`}
                >
                  <h3 id={`shopping-category-${groupIndex}`}>
                    <span aria-hidden="true">{CATEGORY_ICONS[group.category] ?? '🛒'} </span>
                    {group.category}
                  </h3>
                  <span className="shopping-category-hint" aria-hidden="true">
                    {complete ? '✓' : `${progress.done}/${progress.total}`}
                  </span>
                  <DisclosureToggle />
                </summary>
                <ul className="shopping-list">
                  {items.map(({ kind, item }) =>
                    kind === 'generated'
                      ? renderGeneratedLine(item)
                      : renderManualLine(item),
                  )}
                </ul>
              </details>
            </section>
          );
        })
      )}

      {excludedLines.length > 0 && (
        <section className="panel" aria-labelledby="excluded-heading">
          <details className="excluded-items category-section">
            <summary
              className="category-summary"
              aria-label="Ausgeschlossene ein- oder ausklappen"
            >
              <h3 id="excluded-heading">
                {`Ausgeschlossen (${excludedLines.length})`}
              </h3>
              <DisclosureToggle />
            </summary>
            <ul className="shopping-list">
              {excludedLines.map(renderGeneratedLine)}
            </ul>
          </details>
        </section>
      )}

      <section className="panel" aria-labelledby="manual-items-heading">
        <h2 id="manual-items-heading">Eigene Wünsche</h2>
        <ManualItemForm
          categories={manualItemOptions}
          memberId={memberId}
          editingItem={editingItem}
          onSubmit={(item) => void handleManualSubmit(item)}
          onCancelEdit={() => setEditingManualId(null)}
        />
      </section>
    </div>
  );
}
