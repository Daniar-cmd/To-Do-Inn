import { useState } from 'react';

export type MoveDestination = { id: string; name: string; description?: string };

export function MoveDestinationPicker({ title, destinations, disabled, onClose, onMove, onError }: {
  title: string; destinations: MoveDestination[]; disabled?: boolean;
  onClose: () => void; onMove: (id: string) => Promise<unknown> | void; onError: (message: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  async function confirm() {
    if (selected === null || moving || disabled) return;
    setMoving(true);
    try { await onMove(selected); onClose(); }
    catch (error) { onError((error as Error).message); }
    finally { setMoving(false); }
  }

  return <section className="workspace-move-picker" aria-label={title}>
    <div className="workspace-move-picker__heading"><strong>{title}</strong><span>Выберите место назначения</span></div>
    <div className="workspace-move-picker__options" role="group" aria-label={title}>
      {destinations.map(destination => <button key={destination.id} className={`workspace-move-picker__option${selected === destination.id ? ' is-selected' : ''}`}
        type="button" aria-pressed={selected === destination.id} disabled={moving || disabled} onClick={() => setSelected(destination.id)}>
        <span className="workspace-move-picker__radio" aria-hidden="true" />
        <span className="workspace-move-picker__label"><strong>{destination.name}</strong>{destination.description && <small>{destination.description}</small>}</span>
      </button>)}
    </div>
    <div className="workspace-move-picker__actions">
      <button type="button" onClick={onClose} disabled={moving}>Отмена</button>
      <button type="button" className="is-primary" disabled={selected === null || moving || disabled} onClick={() => void confirm()}>{moving ? 'Перемещаем…' : 'Переместить'}</button>
    </div>
  </section>;
}
