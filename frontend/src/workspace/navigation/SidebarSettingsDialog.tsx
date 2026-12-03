import { useState } from 'react';
import { SettingsSwitch } from '../../ui/index.ts';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { SidebarIcon } from './icons.tsx';
import { sidebarGroups, sidebarPages, type SidebarVisibility } from './sidebarSettings.ts';

export function SidebarSettingsDialog({ visibility, onSave, onClose }: {
  visibility: SidebarVisibility;
  onSave: (visibility: SidebarVisibility) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(visibility);

  const configurablePages = sidebarPages.filter(page => page.id !== 'all');

  function renderToggle(item: (typeof configurablePages)[number] | (typeof sidebarGroups)[number]) {
    const id = item.id;
    return <label className="workspace-sidebar-settings__row" key={id}>
      <SidebarIcon name={item.icon} />
      <span>{item.label}</span>
      <SettingsSwitch checked={draft[id] !== false} onChange={checked => setDraft(current => ({ ...current, [id]: checked }))} />
    </label>;
  }

  return <WidgetDialog title="Настройки сайдбара" className="workspace-sidebar-settings"
    canSave onSave={() => onSave(draft)} onClose={onClose}>
    <fieldset>
      <legend>Разделы</legend>
      {configurablePages.map(renderToggle)}
    </fieldset>
    <fieldset>
      <legend>Группы</legend>
      {sidebarGroups.map(renderToggle)}
    </fieldset>
  </WidgetDialog>;
}
