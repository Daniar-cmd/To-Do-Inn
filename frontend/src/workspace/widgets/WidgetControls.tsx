import { SettingsIcon } from '../../ui/index.ts';
import { SidebarIcon } from '../navigation/icons.tsx';

export function WidgetSettingsButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="list-option-button workspace-widget__icon-button workspace-widget__settings-button"
    aria-label={label} title={label} onClick={onClick}><SettingsIcon /></button>;
}

export function WidgetNumberField({ id, value, min, max, autoFocus, increaseLabel, decreaseLabel, onChange }: {
  id: string; value: string; min: number; max: number; autoFocus?: boolean;
  increaseLabel: string; decreaseLabel: string; onChange: (value: string) => void;
}) {
  const number = Number(value);
  const step = (offset: number) => onChange(String(Math.max(min, Math.min(max, Math.trunc(number) + offset))));
  return <span className="workspace-widget__number-field">
    <input id={id} type="number" required min={min} max={max} autoFocus={autoFocus}
      value={value} onChange={event => onChange(event.target.value)} />
    <span className="workspace-widget__number-steps">
      <button type="button" className="list-option-button" aria-label={increaseLabel}
        disabled={number >= max} onClick={() => step(1)}><SidebarIcon name="chevron" /></button>
      <button type="button" className="list-option-button" aria-label={decreaseLabel}
        disabled={number <= min} onClick={() => step(-1)}><SidebarIcon name="chevron" /></button>
    </span>
  </span>;
}
