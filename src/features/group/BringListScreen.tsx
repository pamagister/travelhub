import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { BringItem, Member } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import ValueStepper from '../planning/ValueStepper';
import { ChevronDisclosureToggle, DisclosureToggle } from '../../components/DisclosureToggle';
import TrashButton from '../../components/TrashButton';
import { Button } from '../../components/Button';
import IconButton from '../../components/IconButton';
import RedoIcon from '../../components/RedoIcon';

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
  const missingItemCount = activeItems.filter((item) => {
    const assigned = Object.values(item.assignments).reduce(
      (sum, entry) => sum + entry.quantity,
      0,
    );
    return assigned < item.requiredQuantity;
  }).length;

  // Active and hidden entries share the same card head (#87); hidden
  // ones swap the controls for a redo icon button (no stepper).
  const renderBringItem = (item: BringItem, hidden: boolean) => {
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
          {contributors.length > 0 && <p className="bring-item-contributors">
            {contributors.join(', ')}
          </p>}
        </div>
        <span
          className={`bring-item-status${complete ? ' is-complete' : ''}`}
          aria-label={`${assigned} von ${item.requiredQuantity} ${item.unit} eingepackt`}
        >
          {assigned} von {item.requiredQuantity} eingepackt
        </span>
      </div>
      <div className="bring-item-controls">
        {hidden ? (
          <IconButton
            className="bring-item-restore"
            label={`${item.name} wiederherstellen`}
            onClick={() => void repositories.bringItems.setBringItemActive(item.id, true).catch(onWriteError)}
          >
            <RedoIcon />
          </IconButton>
        ) : <>
          <TrashButton
            className="bring-item-trash"
            label={`${item.name} ausblenden`}
            title="Eintrag ausblenden"
            onClick={() => void repositories.bringItems.setBringItemActive(item.id, false).catch(onWriteError)}
          />
          <ValueStepper
            label={`${item.name}: eigene Menge`}
            value={item.assignments[memberId]?.quantity ?? 0}
            step={1}
            onChange={(value) => repositories.bringItems.setBringAssignment(item.id, memberId, value > 0 ? value : null).catch(onWriteError)}
          />
        </>}
      </div>
    </article>;
  };

  return <section className="panel bring-list-panel" aria-labelledby="bring-list-heading">
    <details className="category-section">
    <summary className="category-summary" aria-label="Mitbringen ein- oder ausklappen">
      <h2 id="bring-list-heading">Mitbringen</h2>
      <span className="bring-list-total">
        {missingItemCount} {missingItemCount === 1 ? 'Item fehlt' : 'Items fehlen'} noch
      </span>
      <DisclosureToggle />
    </summary>
    <form className="bring-add-form" onSubmit={event => void addItem(event)}>
      <label htmlFor="bring-name">Gegenstand</label>
      <input id="bring-name" value={name} maxLength={100} onChange={event => setName(event.target.value)} placeholder="z. B. Badesachen, Spiele, Grillkohle" required />
      <div className="form-grid">
        <div><label htmlFor="bring-quantity">Benötigte Menge</label><input id="bring-quantity" type="number" min="1" max="10000" value={quantity} onChange={event => setQuantity(event.target.value)} /></div>
        <div><label htmlFor="bring-unit">Einheit</label><input id="bring-unit" value={unit} maxLength={30} onChange={event => setUnit(event.target.value)} /></div>
      </div>
      <Button variant="primary" type="submit" disabled={busy || !name.trim()}>Eintrag hinzufügen</Button>
    </form>
    {activeItems.length === 0 && <p>Noch keine Mitbringsel eingetragen.</p>}
    {activeItems.map(item => renderBringItem(item, false))}
    {inactiveItems.length > 0 && (
      // Nested sub-expand: round chevron, not the square card affordance.
      <details>
        <summary className="disclosure-summary">
          <span>Ausgeblendete Einträge ({inactiveItems.length})</span>
          <ChevronDisclosureToggle />
        </summary>
        {inactiveItems.map((item) => renderBringItem(item, true))}
      </details>
    )}
    </details>
  </section>;
}
