/**
 * End-of-trip inventory handover. Exports stable catalog item IDs so the
 * next group can import the JSON and apply the quantities as Vorcrew stock.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ManualItem, ShoppingOverrides } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import type { PlanningCatalog } from '../planning/PlanningScreen';

interface Props {
  repositories: Pick<GroupRepositories, 'shoppingOverrides' | 'manualItems'>;
  catalog: PlanningCatalog;
  groupName: string;
}

interface HandoverItem {
  itemId: string;
  kind: 'catalog' | 'manual';
  name: string;
  category: string;
  quantity: number;
  unit: string;
  packSize?: number;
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

export default function HandoverScreen({ repositories, catalog, groupName }: Props) {
  const [overrides, setOverrides] = useState<ShoppingOverrides>({});
  const [manualItems, setManualItems] = useState<Record<string, ManualItem>>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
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
        quantity: quantities[item.id] ?? 0, unit: item.basis,
      });
    }
    for (const item of Object.values(manualItems)) {
      byId.set(`manual:${item.id}`, {
        itemId: item.id, kind: 'manual', name: item.name, category: item.category || 'Sonstiges',
        quantity: quantities[`manual:${item.id}`] ?? 0, unit: item.unit,
        packSize: item.packSize, note: item.note,
      });
    }
    return [...byId.values()].sort((a, b) =>
      a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'),
    );
  }, [catalog.shoppingItems, quantities, manualItems]);

  const groupedRows = useMemo(() => {
    const groups = new Map<string, HandoverItem[]>();
    for (const item of rows) {
      const group = groups.get(item.category) ?? [];
      group.push(item);
      groups.set(item.category, group);
    }
    return [...groups.entries()];
  }, [rows]);

  const updateQuantity = (item: HandoverItem, delta: number) => {
    const key = item.kind === 'manual' ? `manual:${item.itemId}` : item.itemId;
    setQuantities((current) => ({
      ...current,
      [key]: Math.max(0, Math.round(((current[key] ?? 0) + delta) * 1000) / 1000),
    }));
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

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isHandoverFile(parsed)) throw new Error('Ungültiges oder nicht unterstütztes Übergabeformat.');
      const incoming = new Map<string, number>();
      for (const item of parsed.items.filter((entry) => entry.kind === 'catalog')) {
        incoming.set(item.itemId, (incoming.get(item.itemId) ?? 0) + item.quantity);
      }
      const knownIds = new Set(catalog.shoppingItems.map((item) => item.id));
      const catalogItems = parsed.items.filter((item) => item.kind === 'catalog');
      const manualEntries = parsed.items.filter((item) => item.kind === 'manual');
      const unknown = catalogItems.filter((item) => !knownIds.has(item.itemId));
      if (unknown.length) {
        throw new Error(`${unknown.length} Artikel gehören nicht zum aktuellen Katalog. Bitte Datei mit derselben Travelhub-Katalogversion öffnen.`);
      }
      for (const [itemId, quantity] of incoming) {
        const current = overrides[itemId]?.vorcrewQty ?? 0;
        await repositories.shoppingOverrides.setVorcrewQty(itemId, current + quantity);
      }
      for (const item of manualEntries) {
        const id = `handover-${crypto.randomUUID()}`;
        await repositories.manualItems.upsertManualItem({
          id, name: item.name, amount: item.quantity, unit: item.unit,
          category: item.category, packSize: item.packSize, note: item.note,
          createdBy: 'handover-import', createdAt: Date.now(),
        });
      }
      setMessage(`${parsed.items.length} Positionen aus „${parsed.sourceGroup || 'anderer Gruppe'}“ übernommen. Der Bestand wurde vom Einkaufsbedarf abgezogen.`);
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
      <section className="panel">
        <h2>Lebensmittel und Ausrüstung übergeben</h2>
        <p>Am Ende der Reise den tatsächlich übrigen Bestand eintragen und als JSON weitergeben. Die nächste Gruppe importiert die Datei; vorhandene Mengen werden dann automatisch vom Einkaufsbedarf abgezogen.</p>
        <div className="handover-actions">
          <button type="button" onClick={exportFile}>Übergabe als JSON exportieren</button>
          <button type="button" className="button-secondary" onClick={() => fileRef.current?.click()}>Übergabe importieren</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(event) => void importFile(event.target.files?.[0])} />
        </div>
        {message && <p className="success-message" role="status">{message}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
      </section>
      <section className="panel">
        <div className="section-heading">
          <div><h2>Bestand zur Übergabe</h2><p>{rows.length} Artikel aus dem vollständigen Katalog. Mengen bitte an den tatsächlich vorhandenen Bestand anpassen.</p></div>
        </div>
        {rows.length === 0 ? <p>Im Katalog sind keine Artikel enthalten.</p> : (
          <div className="handover-list">
            {groupedRows.map(([category, items]) => (
              <section className="handover-category" key={category}>
                <h3><span aria-hidden="true">{CATEGORY_ICONS[category] ?? '🛒'} </span>{category}</h3>
                {items.map((item) => {
                  const key = item.kind === 'manual' ? `manual:${item.itemId}` : item.itemId;
                  const value = quantities[key] ?? 0;
                  const step = item.unit === 'Stück' ? 0.1 : 1;
                  return (
                    <div className="handover-row" key={key}>
                      <div className="handover-item">
                        <strong>{item.name} <span className="handover-unit">({item.unit})</span></strong>
                      </div>
                      <div className="handover-quantity" aria-label={`Bestand für ${item.name}`}>
                        <button type="button" className="handover-step" aria-label={`${item.name} verringern`}
                          onClick={() => updateQuantity(item, -step)} disabled={value <= 0}>−</button>
                        <input type="number" min="0" step={step} inputMode="decimal" aria-label={`${item.name}, übriger Bestand in ${item.unit}`}
                          value={value}
                          onChange={(event) => setQuantities((current) => ({
                            ...current, [key]: Math.max(0, Number(event.target.value) || 0),
                          }))} />
                        <button type="button" className="handover-step" aria-label={`${item.name} erhöhen`}
                          onClick={() => updateQuantity(item, step)}>+</button>
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>Hinweis zum Import</h2>
        <p>Importierte Mengen werden zu bereits vorhandenem Vorcrew-Bestand addiert. Mehrere Übergaben lassen sich dadurch nacheinander importieren. Artikel werden über ihre stabile Katalog-ID zugeordnet; der Name allein wird bewusst nicht als unsichere Zuordnung verwendet.</p>
        {Object.keys(manualItems).length > 0 && <p>Zusätzliche manuell angelegte Einkaufspositionen ({Object.keys(manualItems).length}) sind ebenfalls in der Übergabeliste enthalten.</p>}
      </section>
    </div>
  );
}
