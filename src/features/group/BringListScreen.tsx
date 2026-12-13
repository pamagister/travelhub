import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { BringItem, Member } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';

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
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, string>>({});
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

  const updateAssignment = async (item: BringItem, personId: string) => {
    const raw = assignmentDrafts[item.id + ':' + personId] ?? String(item.assignments[personId]?.quantity ?? '');
    const amount = raw.trim() ? Number(raw) : 0;
    try {
      await repositories.bringItems.setBringAssignment(item.id, personId, amount > 0 ? amount : null);
    } catch { onWriteError(); }
  };

  const activeItems = Object.values(items).filter(item => item.active).sort((a,b) => a.name.localeCompare(b.name, 'de'));
  const inactiveItems = Object.values(items).filter(item => !item.active).sort((a,b) => a.name.localeCompare(b.name, 'de'));

  return <section className="panel" aria-labelledby="bring-list-heading">
    <h2 id="bring-list-heading">Wer bringt was?</h2>
    <p>Tragt ein, was benötigt wird. Mehrere Personen können Teilmengen übernehmen.</p>
    <form onSubmit={event => void addItem(event)}>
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
      return <article className="bring-item" key={item.id}>
        <div className="section-heading">
          <div><h3>{item.name}</h3><p>{assigned} / {item.requiredQuantity} {item.unit} übernommen · {complete ? 'Vollständig' : assigned ? 'Teilweise offen' : 'Noch offen'}</p></div>
          <button type="button" onClick={() => void repositories.bringItems.setBringItemActive(item.id, false).catch(onWriteError)}>Erledigt / ausblenden</button>
        </div>
        {people.map(([personId, person]) => <div className="inline-form" key={personId}>
          <label htmlFor={item.id + '-' + personId}>{person.displayName || 'Ohne Namen'}{personId === memberId ? ' (du)' : ''}</label>
          <input id={item.id + '-' + personId} type="number" min="0" max="10000" placeholder="0" value={assignmentDrafts[item.id + ':' + personId] ?? String(item.assignments[personId]?.quantity ?? '')} onChange={event => setAssignmentDrafts(old => ({...old, [item.id + ':' + personId]: event.target.value}))} onBlur={() => void updateAssignment(item, personId)} />
        </div>)}
      </article>;
    })}
    {inactiveItems.length > 0 && <details><summary>Ausgeblendete Einträge ({inactiveItems.length})</summary>
      {inactiveItems.map(item => <p key={item.id}>{item.name} <button type="button" onClick={() => void repositories.bringItems.setBringItemActive(item.id, true).catch(onWriteError)}>Wiederherstellen</button></p>)}
    </details>}
  </section>;
}
