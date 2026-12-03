export function SettingsSwitch({ checked, onChange, disabled }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return <input className="ui-settings-switch" type="checkbox" role="switch"
    checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />;
}
