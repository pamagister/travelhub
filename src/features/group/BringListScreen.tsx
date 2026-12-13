import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { BringItem, Member } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import ValueStepper from '../planning/ValueStepper';

interface Props {
  repositories: GroupRepositories;
  members: Record<string, Member>;
  memberId: string;
  onWriteError: () => void;
}

export default function BringListScreen({ repositories, members, memberId, onWriteError }: Props) {
  const [items, setItems] = useState<Record<string, BringItem>>({});
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('Stück');
  const [busy, setBusy] = useState(false);
  const defaultsSeeded = useRef(false);
  useEffect(() => repositories.bringItems.subscribeBringItems((snapshot) => { setItems(snapshot); setItemsLoaded(true); }), [repositories]);

  // Stable IDs avoid duplicates and seed only missing defaults after the
  // initial shared snapshot has arrived.
  useEffect(() => {
    if (!itemsLoaded || defaultsSeeded.current) return;
    defaultsSeeded.current = true;
    const defaults = [
      ['default-powerbank', 'Powerbank', 1, 'Stück'],
      ['default-jbl-box', 'JBL Bluetooth Box', 1, 'Stück'],
      ['default-swim-toys', 'Aufblasbare Schwimmtiere', 1, 'Set'],
      ['default-clothespins', 'Wäscheklammern', 1, 'Pack'],
      ['default-dish-towels', 'Geschirrtücher', 3, 'Stück'],
      ['default-12v-adapter', 'USB-Adapter für die 12V-Steckdose', 1, 'Stück'],
      ['default-kitchen-knife', 'Gutes Küchenmesser', 1, 'Stück'],
      ['default-evening-game', 'Kleines Spiel für den Abend', 1, 'Stück'],
    ] as const;
    void Promise.all(defaults.filter(([id]) => !items[id]).map(([id, itemName, requiredQuantity, itemUnit]) =>
      repositories.bringItems.createBringItem({
        id, name: itemName, requiredQuantity, unit: itemUnit,
        active: true, createdBy: memberId, createdAt: Date.now(),
      }),
    )).catch(onWriteError);
  }, [items, itemsLoaded, memberId, onWriteError, repositories]);
  const people = useMemo(() => Object.entries(members).sort((a,b) =>
    (a[1].displayName || '').localeCompare(b[1].displayName || '', 'de')), [members]);

  const addItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = name.trim();
    const amount = Number(quantity);
    if (!clean || !Number.isFinite(amount) || amount < 1) return;
    setBusy(true);
    try {
      await repositories.bringItems.createBringItem({
        id: crypto.randomUUID(), name: clean, requiredQuantity: Math.round(amount),
        unit: unit.trim() || 'Stück', active: true, createdBy: memberId, createdAt: Date.now(),
      });
      setName(''); setQuantity('1'); setUnit('Stück');
    } catch { onWriteError(); } finally { setBusy(false); }
  };



  const activeItems = Object.values(items).filter(item => item.active).sort((a,b) => a.name.localeCompare(b.name, 'de'));
  const inactiveItems = Object.values(items).filter(item => !item.active).sort((a,b) => a.name.localeCompare(b.name, 'de'));

  return <section className="panel bring-list-panel" aria-labelledby="bring-list-heading">
    <h2 id="bring-list-heading">Wer bringt was?</h2>
    <p>Tragt ein, was benötigt wird. Mehrere Personen können Teilmengen übernehmen.</p>
    <form className="bring-add-form" onSubmit={event => void addItem(event)}>
      <label htmlFor="bring-name">Gegenstand</label>
      <input id="bring-name" value={name} maxLength={100} onChange={event => setName(event.target.value)} placeholder="z. B. Badesachen, Spiele, Grillkohle" required />
      <div className="form-grid">
        <div><label htmlFor="bring-quantity">Benötigte Menge</label><input id="bring-quantity" type="number" min="1" max="10000" value={quantity} onChange={event => setQuantity(event.target.value)} /></div>
        <div><label htmlFor="bring-unit">Einheit</label><input id="bring-unit" value={unit} maxLength={30} onChange={event => setUnit(event.target.value)} /></div>
      </div>
      <button type="submit" disabled={busy || !name.trim()}>Eintrag hinzufügen</button>
    </form>
    {activeItems.length === 0 && <p>Noch keine Mitbringsel eingetragen.</p>}
    {activeItems.map(item => {
      const assigned = Object.values(item.assignments).reduce((sum, entry) => sum + entry.quantity, 0);
      const complete = assigned >= item.requiredQuantity;
      const contributors = people.flatMap(([personId, person]) => {
        const amount = item.assignments[personId]?.quantity ?? 0;
        return amount > 0 ? [`${amount}x ${person.displayName || 'Ohne Namen'}`] : [];
      });
      return <article className="bring-item" key={item.id}>
        <div className="bring-item-head">
          <div className="bring-item-title">
            <h3>{item.name}</h3>
            <p className="bring-item-progress">
              <span aria-label={complete ? 'Vollständig' : 'Noch offen'}>{complete ? '✓' : 'ℹ️'}</span>
              <span>{assigned} / {item.requiredQuantity} {item.unit}</span>
              {contributors.length > 0 && <span className="bring-item-contributors">({contributors.join(', ')})</span>}
            </p>
          </div>
          <button
            className="bring-item-delete"
            type="button"
            aria-label={`${item.name} ausblenden`}
            title="Eintrag ausblenden"
            onClick={() => void repositories.bringItems.setBringItemActive(item.id, false).catch(onWriteError)}
          >🗑</button>
        </div>
        <div className="bring-item-assignments">
          {people.map(([personId, person]) => {
            const amount = item.assignments[personId]?.quantity ?? 0;
            if (personId !== memberId && amount <= 0) return null;
            const label = person.displayName || 'Ohne Namen';
            return <div className="bring-assignment" key={personId}>
              <span className="bring-assignment-person">{label}{personId === memberId ? ' (du)' : ''}</span>
              {personId === memberId ? (
                <ValueStepper
                  label={`${item.name}: eigene Menge`}
                  value={amount}
                  step={1}
                  onChange={(value) => repositories.bringItems.setBringAssignment(item.id, memberId, value > 0 ? value : null).catch(onWriteError)}
                />
              ) : (
                <span className="bring-assignment-static">{amount} {item.unit}</span>
              )}
            </div>;
          })}
        </div>
      </article>;
    })}
    {inactiveItems.length > 0 && <details><summary>Ausgeblendete Einträge ({inactiveItems.length})</summary>
      {inactiveItems.map(item => <p key={item.id}>{item.name} <button type="button" onClick={() => void repositories.bringItems.setBringItemActive(item.id, true).catch(onWriteError)}>Wiederherstellen</button></p>)}
    </details>}
  </section>;
}
