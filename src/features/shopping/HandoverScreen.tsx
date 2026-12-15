/**
 * End-of-trip inventory handover. Exports stable catalog item IDs so the
 * next group can import the JSON and apply the quantities as Vorcrew stock.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { calculateTrip } from '../../calc/calculate';
import type { ShoppingLine } from '../../calc/types';
import { EMPTY_SELECTIONS, type ManualItem, type PlanSelections, type ShoppingOverrides, type TripParams } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import { formatNumber } from '../planning/format';
import { effectiveBeverageValues, type PlanningCatalog } from '../planning/PlanningScreen';
import { effectiveNonFoodValues } from '../planning/NonFoodSection';

interface Props {
  repositories: Pick<GroupRepositories, 'plan' | 'shoppingOverrides' | 'manualItems'>;
  catalog: PlanningCatalog;
  params: TripParams;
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
      !!item && typeof item.itemId === 'string' && (item.kind === 'catalog' || item.kind === 'manual') && typeof item.name === 'string' &&
      typeof item.category === 'string' && typeof item.unit === 'string' &&
      typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity >= 0);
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

export default function HandoverScreen({ repositories, catalog, params, groupName }: Props) {
  const [selections, setSelections] = useState<PlanSelections>(EMPTY_SELECTIONS);
  const [overrides, setOverrides] = useState<ShoppingOverrides>({});
  const [manualItems, setManualItems] = useState<Record<string, ManualItem>>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => repositories.plan.subscribeSelections(setSelections), [repositories.plan]);
  useEffect(() => repositories.shoppingOverrides.subscribeShoppingOverrides(setOverrides), [repositories.shoppingOverrides]);
  useEffect(() => repositories.manualItems.subscribeManualItems(setManualItems), [repositories.manualItems]);

  const effectiveBeverages = useMemo(
    () => effectiveBeverageValues(catalog.shoppingItems, selections.beverages),
    [catalog.shoppingItems, selections.beverages],
  );
  const effectiveNonFood = useMemo(
    () => effectiveNonFoodValues(catalog.shoppingItems, selections.nonFood ?? {}, params.personen, params.tage),
    [catalog.shoppingItems, selections.nonFood, params.personen, params.tage],
  );
  const plan = useMemo(() => ({
    ...params, breakfast: selections.breakfast, snacks: selections.snacks,
    dinners: selections.dinners, drinkRounds: selections.drinkRounds,
    beverages: effectiveBeverages, nonFood: effectiveNonFood,
  }), [params, selections, effectiveBeverages, effectiveNonFood]);
  const calcCatalog = useMemo(() => ({ foods: catalog.foods, recipes: catalog.recipes, shopping: catalog.shoppingItems }), [catalog]);
  const result = useMemo(() => calculateTrip(plan, calcCatalog, overrides), [plan, calcCatalog, overrides]);

  useEffect(() => {
    setQuantities((current) => {
      const next = { ...current };
      for (const line of result.lines) {
        if (next[line.itemId] === undefined) {
          next[line.itemId] = Math.max(0, line.totalBasis - line.vorcrewQty);
        }
      }
      return next;
    });
  }, [result.lines]);

  const rows = useMemo(() => {
    const byId = new Map<string, HandoverItem>();
    for (const line of result.lines) {
      byId.set(line.itemId, {
        itemId: line.itemId, kind: 'catalog', name: line.name, category: line.category,
        quantity: quantities[line.itemId] ?? Math.max(0, line.totalBasis - line.vorcrewQty),
        unit: line.basis,
      });
    }
    for (const item of Object.values(manualItems)) {
      byId.set(`manual:${item.id}`, {
        itemId: item.id, kind: 'manual', name: item.name, category: item.category || 'Sonstiges',
        quantity: quantities[`manual:${item.id}`] ?? item.amount, unit: item.unit,
        packSize: item.packSize, note: item.note,
      });
    }
    return [...byId.values()].sort((a, b) => a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'));
  }, [result.lines, quantities, manualItems]);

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
      for (const item of parsed.items.filter((entry) => entry.kind === 'catalog')) incoming.set(item.itemId, (incoming.get(item.itemId) ?? 0) + item.quantity);
      const knownIds = new Set(catalog.shoppingItems.map((item) => item.id));
      const catalogItems = parsed.items.filter((item) => item.kind === 'catalog');
      const manualEntries = parsed.items.filter((item) => item.kind === 'manual');
      const unknown = catalogItems.filter((item) => !knownIds.has(item.itemId));
      if (unknown.length) throw new Error(`${unknown.length} Artikel gehören nicht zum aktuellen Katalog. Bitte Datei mit derselben Travelhub-Katalogversion öffnen.`);
      for (const [itemId, quantity] of incoming) {
        if (!knownIds.has(itemId)) continue;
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
          <div><h2>Bestand zur Übergabe</h2><p>{rows.length} Positionen aus der aktuellen Einkaufsplanung. Mengen bitte an den tatsächlich vorhandenen Bestand anpassen.</p></div>
        </div>
        {rows.length === 0 ? <p>In der aktuellen Planung sind noch keine Artikel enthalten.</p> : (
          <div className="handover-list">
            {rows.map((item) => (
              <div className="handover-row" key={item.itemId}>
                <div className="handover-item">
                  <strong>{item.name}</strong>
                  <small>{item.category} · {item.unit}</small>
                </div>
                <label>
                  <span>Übriger Bestand</span>
                  <input type="number" min="0" step="any" value={quantities[item.kind === 'manual' ? `manual:${item.itemId}` : item.itemId] ?? item.quantity}
                    onChange={(event) => { const key = item.kind === 'manual' ? `manual:${item.itemId}` : item.itemId; setQuantities((current) => ({ ...current, [key]: Math.max(0, Number(event.target.value) || 0) })); }} />
                </label>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>Hinweis zum Import</h2>
        <p>Importierte Mengen werden zu bereits vorhandenem Vorcrew-Bestand addiert. Mehrere Übergaben lassen sich dadurch nacheinander importieren. Artikel werden über ihre stabile Katalog-ID zugeordnet; der Name allein wird bewusst nicht als unsichere Zuordnung verwendet.</p>
        {Object.keys(manualItems).length > 0 && <p>Zusätzliche manuell angelegte Einkaufspositionen ({Object.keys(manualItems).length}) sind derzeit nicht Teil des automatischen Katalogimports.</p>}
      </section>
    </div>
  );
}
