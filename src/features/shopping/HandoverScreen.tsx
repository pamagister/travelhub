/**
 * End-of-trip inventory handover.
 *
 * One list, two uses: at trip start the quantities are the Vorcrew
 * stock deducted from the shopping list; at trip end they are the
 * actual leftovers. Every edit writes `vorcrewQty` on the shopping
 * overrides through the repository immediately, so values survive
 * navigation/reloads and take effect in the shopping list at once.
 * Manual items store their handover quantity under the
 * `manual-{id}` override key. Export writes stable catalog IDs as
 * JSON; import always adds to the existing stock (clear first with
 * the trash button to effectively replace). The copy button produces
 * a messenger-readable text.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ManualItem, ShoppingOverrides } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import type { PlanningCatalog } from '../planning/PlanningScreen';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import TrashIcon from '../../components/TrashIcon';
import { parseDecimalInput } from './ManualItemForm';
import { generateManualItemId, manualShoppingStateKey } from './shoppingKeys';
import { buildHandoverShareText } from './handoverShareText';
import { matchHandoverEntry } from './handoverImport';
import { formatHandoverAmount, handoverStep } from './handoverStep';

export interface Props {
  repositories: Pick<GroupRepositories, 'shoppingOverrides' | 'manualItems'>;
  catalog: PlanningCatalog;
  groupName: string;
  /** Called when a write fails (German error in parent). */
  onWriteError?: () => void;
}

interface HandoverItem {
  itemId: string;
  kind: 'catalog' | 'manual';
  name: string;
  category: string;
  quantity: number;
  unit: string;
  packSize?: number;
  packLabel?: string;
  note?: string;
}

interface HandoverFile {
  format: 'travelhub-handover';
  version: 1;
  createdAt: string;
  sourceGroup?: string;
  items: HandoverItem[];
}

function isHandoverFile(value: unknown): value is HandoverFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Partial<HandoverFile>;
  return file.format === 'travelhub-handover' && file.version === 1 &&
    Array.isArray(file.items) && file.items.every((item) =>
      !!item && typeof item.itemId === 'string' &&
      (item.kind === 'catalog' || item.kind === 'manual') &&
      typeof item.name === 'string' && typeof item.category === 'string' &&
      typeof item.unit === 'string' && typeof item.quantity === 'number' &&
      Number.isFinite(item.quantity) && item.quantity >= 0);
}

function downloadJson(name: string, value: HandoverFile): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

const CATEGORY_ICONS: Record<string, string> = {
  Getränke: '🥤',
  Grundnahrungsmittel: '🌾',
  Snacks: '🍿',
  Konserven: '🥫',
  Molkereiprodukte: '🧀',
  'Fleisch- und Wurstwaren': '🥩',
  Gemüse: '🥕',
  Obst: '🍎',
  'Öl und Saucen': '🫒',
  Gewürze: '🧂',
  'Non-Food': '🧻',
  Sonstiges: '🧺',
};

/** Override key for one row: raw catalog ID or the manual-item key. */
function overrideKey(item: Pick<HandoverItem, 'itemId' | 'kind'>): string {
  return item.kind === 'manual'
    ? manualShoppingStateKey(item.itemId)
    : item.itemId;
}

function roundQty(value: number): number {
  return Math.max(0, Math.round(value * 1000) / 1000);
}

/**
 * Quantity stepper bound to the persisted override: buttons and the
 * number input save immediately through the repository; a local
 * draft while focused prevents subscription round-trips from
 * resetting the field (same pattern as the shopping Vorcrew input).
 */
function HandoverQuantityInput({
  item,
  value,
  step,
  onSave,
}: {
  item: HandoverItem;
  value: number;
  step: number;
  onSave: (key: string, quantity: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const key = overrideKey(item);
  const shown = draft ?? String(value);

  return (
    <div className="handover-quantity" aria-label={`Bestand für ${item.name}`}>
      <button type="button" className="handover-step" aria-label={`${item.name} verringern`}
        onClick={() => onSave(key, roundQty(value - step))} disabled={value <= 0}>−</button>
      <input type="text" inputMode="decimal" aria-label={`${item.name}, übriger Bestand in ${item.unit}`}
        value={shown}
        onFocus={() => setDraft(shown)}
        onBlur={() => setDraft(null)}
        onChange={(event) => {
          setDraft(event.target.value);
          const parsed = parseDecimalInput(event.target.value);
          onSave(key, roundQty(parsed ?? 0));
        }} />
      <button type="button" className="handover-step" aria-label={`${item.name} erhöhen`}
        onClick={() => onSave(key, roundQty(value + step))}>+</button>
    </div>
  );
}

export default function HandoverScreen({ repositories, catalog, groupName, onWriteError }: Props) {
  const [overrides, setOverrides] = useState<ShoppingOverrides>({});
  const [manualItems, setManualItems] = useState<Record<string, ManualItem>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmingTrash, setConfirmingTrash] = useState(false);
  const [showCopyFallback, setShowCopyFallback] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => repositories.shoppingOverrides.subscribeShoppingOverrides(setOverrides),
    [repositories.shoppingOverrides],
  );
  useEffect(
    () => repositories.manualItems.subscribeManualItems(setManualItems),
    [repositories.manualItems],
  );

  const rows = useMemo(() => {
    const byId = new Map<string, HandoverItem>();
    for (const item of catalog.shoppingItems) {
      byId.set(item.id, {
        itemId: item.id, kind: 'catalog', name: item.name, category: item.category,
        quantity: overrides[item.id]?.vorcrewQty ?? 0, unit: item.basis,
        packSize: item.packSize ?? undefined,
        packLabel: item.packLabel ?? undefined,
      });
    }
    for (const item of Object.values(manualItems)) {
      const key = manualShoppingStateKey(item.id);
      byId.set(key, {
        itemId: item.id, kind: 'manual', name: item.name, category: item.category || 'Sonstiges',
        quantity: overrides[key]?.vorcrewQty ?? 0, unit: item.unit,
        packSize: item.packSize, note: item.note,
      });
    }
    return [...byId.values()].sort((a, b) =>
      a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'),
    );
  }, [catalog.shoppingItems, overrides, manualItems]);

  const groupedRows = useMemo(() => {
    const groups = new Map<string, HandoverItem[]>();
    for (const item of rows) {
      const group = groups.get(item.category) ?? [];
      group.push(item);
      groups.set(item.category, group);
    }
    return [...groups.entries()];
  }, [rows]);

  const nonZeroCount = rows.filter((item) => item.quantity > 0).length;
  const shareText = useMemo(
    () => buildHandoverShareText(groupName, rows),
    [groupName, rows],
  );

  const runWrite = async (write: () => Promise<void>): Promise<boolean> => {
    try {
      await write();
      return true;
    } catch {
      if (onWriteError) {
        onWriteError();
      } else {
        setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
      }
      return false;
    }
  };

  const saveQuantity = (key: string, quantity: number) => {
    void runWrite(() => repositories.shoppingOverrides.setVorcrewQty(key, quantity));
  };

  const clearAllQuantities = async () => {
    const repo = repositories.shoppingOverrides;
    if (typeof repo.clearAllVorcrewQuantities === 'function') {
      await repo.clearAllVorcrewQuantities();
      return;
    }
    for (const key of Object.keys(overrides)) {
      if ((overrides[key]?.vorcrewQty ?? 0) > 0) {
        await repo.setVorcrewQty(key, 0);
      }
    }
  };

  const handleTrash = async () => {
    const cleared = await runWrite(clearAllQuantities);
    setConfirmingTrash(false);
    if (cleared) {
      setMessage('Gesamter Bestand auf 0 gesetzt.');
      setError('');
    }
  };

  const exportFile = () => {
    const file: HandoverFile = {
      format: 'travelhub-handover', version: 1, createdAt: new Date().toISOString(),
      sourceGroup: groupName, items: rows.filter((item) => item.quantity > 0),
    };
    downloadJson(`travelhub-uebergabe-${new Date().toISOString().slice(0, 10)}.json`, file);
    setMessage(`${file.items.length} Artikel als Übergabe exportiert.`);
    setError('');
  };

  const handleCopy = async () => {
    setMessage('');
    setError('');
    setShowCopyFallback(false);
    if (!shareText) {
      setMessage('Die Liste ist leer – es gibt nichts zu kopieren.');
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(shareText);
      setMessage('Übergabe in die Zwischenablage kopiert.');
    } catch {
      setMessage('Das Kopieren hat nicht geklappt. Bitte kopiere die Liste unten manuell.');
      setShowCopyFallback(true);
    }
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      // `Blob.text()` is unavailable in some environments (older
      // jsdom/Safari); fall back to FileReader.
      const text =
        typeof file.text === 'function'
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ''));
              reader.onerror = () => reject(reader.error ?? new Error('read failed'));
              reader.readAsText(file);
            });
      const parsed: unknown = JSON.parse(text);
      if (!isHandoverFile(parsed)) throw new Error('Ungültiges oder nicht unterstütztes Übergabeformat.');
      const existingManualItems = Object.values(manualItems);
      // Additive import: sum onto the current stock, tracking locally
      // because the subscription may not have refreshed between writes.
      const next = new Map<string, number>();
      let matchedCount = 0;
      let newManualCount = 0;
      for (const entry of parsed.items) {
        if (!(entry.quantity > 0)) continue;
        const match = matchHandoverEntry(entry, catalog.shoppingItems, existingManualItems);
        if (match.type === 'catalog') {
          const base = next.get(match.itemId) ?? overrides[match.itemId]?.vorcrewQty ?? 0;
          next.set(match.itemId, base + match.quantity);
          matchedCount += 1;
        } else if (match.type === 'existing-manual') {
          const key = manualShoppingStateKey(match.manualId);
          const base = next.get(key) ?? overrides[key]?.vorcrewQty ?? 0;
          next.set(key, base + match.quantity);
          matchedCount += 1;
        } else {
          const id = `handover-${generateManualItemId()}`;
          const created: ManualItem = {
            id, name: match.entry.name, amount: match.entry.quantity, unit: match.entry.unit,
            category: match.entry.category, packSize: match.entry.packSize, note: match.entry.note,
            createdBy: 'handover-import', createdAt: Date.now(),
          };
          await repositories.manualItems.upsertManualItem(created);
          // The imported quantity is stock, not a purchase need: apply
          // it to the new item's override so the handover row shows it
          // and the shopping list deducts it from `amount`.
          const key = manualShoppingStateKey(id);
          const base = next.get(key) ?? overrides[key]?.vorcrewQty ?? 0;
          next.set(key, base + match.entry.quantity);
          // Track locally so duplicate unmatched entries in the same
          // file aggregate onto this item instead of creating twins.
          existingManualItems.push(created);
          newManualCount += 1;
        }
      }
      for (const [key, quantity] of next) {
        await repositories.shoppingOverrides.setVorcrewQty(key, quantity);
      }
      setMessage(`Import aus „${parsed.sourceGroup || 'anderer Gruppe'}“: ${matchedCount} Positionen auf den Bestand addiert${newManualCount > 0 ? `, ${newManualCount} als neue Position angelegt` : ''}. Der Bestand wird vom Einkaufsbedarf abgezogen.`);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Die Übergabedatei konnte nicht gelesen werden.');
      setMessage('');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="screen-content handover-screen">
      <section className="panel handover-overview">
        <details className="category-section global-disclosure-exempt">
        <summary className="category-summary"><h2>Übergabe</h2><DisclosureToggle /></summary>
        <p>Die eingegebenen Mengen werden sofort gespeichert und in der Einkaufsliste vom Bedarf abgezogen — zu Reisebeginn als Vorcrew-Bestand, am Ende der Reise als übriger Bestand. Die Liste kann als JSON weitergegeben oder als Text kopiert werden; die nächste Gruppe importiert die Datei und addiert die Mengen zu ihrem Bestand.</p>
        <p>Bestand erfassen und als Übergabe an eine andere Gruppe weitergeben. Die Mengen werden sofort gespeichert und in der Einkaufsliste vom Bedarf abgezogen.</p>
        </details>
      </section>
      <section className="panel handover-action-panel">
        <div className="handover-actions">
          <button type="button" onClick={exportFile}>Übergabe als JSON exportieren</button>
          <button type="button" className="button-secondary" onClick={() => void handleCopy()}>Liste kopieren</button>
          <button type="button" className="button-secondary" onClick={() => fileRef.current?.click()}>Übergabe importieren</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(event) => void importFile(event.target.files?.[0])} />
        </div>
        {message && <p className="success-message" role="status">{message}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
        {showCopyFallback && shareText !== null && (
          <textarea
            aria-label="Übergabe als Text"
            readOnly
            rows={8}
            value={shareText}
          />
        )}
      </section>
      <section className="panel">
        <div className="section-heading">
          <div><h2>Bestand zur Übergabe</h2><p>{rows.length} Artikel aus dem vollständigen Katalog. Mengen bitte an den tatsächlich vorhandenen Bestand anpassen.</p></div>
        </div>
        <div className="handover-actions handover-clear-action">
          <button
            type="button"
            className="trash-button"
            aria-label="Gesamten Bestand auf 0 setzen"
            title="Gesamten Bestand auf 0 setzen"
            disabled={nonZeroCount === 0}
            onClick={() => setConfirmingTrash(true)}
          >
            <TrashIcon />
          </button>
        </div>
        {confirmingTrash && (
          <div role="alertdialog" aria-label="Bestand auf 0 setzen">
            <p>{`Wirklich alle ${nonZeroCount} Bestandsmengen auf 0 setzen? Die Mengen werden dann nicht mehr von der Einkaufsliste abgezogen. Manuell angelegte Positionen selbst bleiben erhalten.`}</p>
            <button type="button" onClick={() => void handleTrash()}>Ja, alles auf 0 setzen</button>{' '}
            <button type="button" className="button-secondary" onClick={() => setConfirmingTrash(false)}>Abbrechen</button>
          </div>
        )}
        {rows.length === 0 ? <p>Im Katalog sind keine Artikel enthalten.</p> : (
          <div className="handover-list">
            {groupedRows.map(([category, items]) => (
              <details className="handover-category category-section" key={category}>
                <summary
                  className="category-summary"
                  aria-label={`${category} ein- oder ausklappen`}
                >
                  <h3><span aria-hidden="true">{CATEGORY_ICONS[category] ?? '🛒'} </span>{category}</h3>
                  <DisclosureToggle />
                </summary>
                {items.map((item) => {
                  const value = item.quantity;
                  const step = handoverStep(item.packSize, item.unit);
                  const packLabel = item.packLabel?.trim();
                  const showPackLabel = !!packLabel &&
                    !['g', 'kg', 'ml', 'L', 'Stück'].includes(packLabel);
                  const readableAmount = value >= 1000 &&
                    (item.unit === 'g' || item.unit === 'ml')
                    ? formatHandoverAmount(value, item.unit)
                    : null;
                  return (
                    <div className="handover-row" key={overrideKey(item)}>
                      <div className="handover-item">
                        <strong>{item.name} <span className="handover-unit">({item.unit})</span></strong>
                        {showPackLabel && <small>{item.packLabel}</small>}
                        {readableAmount && <small>(= {readableAmount})</small>}
                      </div>
                      <HandoverQuantityInput item={item} value={value} step={step} onSave={saveQuantity} />
                    </div>
                  );
                })}
              </details>
            ))}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>Hinweis zum Import</h2>
        <p>Importierte Mengen werden zu bereits vorhandenem Vorcrew-Bestand addiert. Mehrere Übergaben lassen sich dadurch nacheinander importieren. Um stattdessen nur den Bestand aus einer Datei zu übernehmen, zuerst mit dem Papierkorb-Button oben alles auf 0 setzen und dann importieren. Artikel werden über ihre stabile Katalog-ID zugeordnet, sonst über den exakt übereinstimmenden Namen (mit einfacher kg/L-Umrechnung) — was nicht zugeordnet werden kann, wird als neue Position angelegt.</p>
        {Object.keys(manualItems).length > 0 && <p>Zusätzliche manuell angelegte Einkaufspositionen ({Object.keys(manualItems).length}) sind ebenfalls in der Übergabeliste enthalten.</p>}
      </section>
    </div>
  );
}
