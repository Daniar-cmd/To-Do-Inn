import { useState } from 'react';
import { CardDragGripIcon, SettingsSwitch } from '../../ui/index.ts';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { SidebarIcon } from './icons.tsx';
import { configurableSidebarPages, sidebarGroups, sortSidebarItems, type SidebarLayout, type SidebarVisibility } from './sidebarSettings.ts';

import { useSidebarOrder } from './useSidebarOrder.ts';

export function SidebarSettingsDialog({ visibility, layout, onSave, onClose }: {
  visibility: SidebarVisibility;
  layout: SidebarLayout;
  onSave: (visibility: SidebarVisibility, layout: SidebarLayout) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(visibility);

  const [draftLayout, setDraftLayout] = useState(layout);
  const pages = useSidebarOrder(order => setDraftLayout(value => ({ ...value, pages: order })), 'settings-pages');
  const groups = useSidebarOrder(order => setDraftLayout(value => ({ ...value, groups: order })), 'settings-groups');

  function renderGroup(items: readonly ((typeof configurableSidebarPages)[number] | (typeof sidebarGroups)[number])[],
    order: string[] | undefined, drag: ReturnType<typeof useSidebarOrder>) {
    const ordered = sortSidebarItems(items, drag.preview ?? order ?? []);
    const ids = ordered.map(item => item.id);
    return <div {...drag.groupProps}>
      {ordered.map(item => <div className="workspace-sidebar-settings__entry" key={item.id} data-sidebar-order-entry={item.id}>
        <button type="button" className="workspace-sidebar-settings__grip" {...drag.rowProps(item.id, ids)}
          aria-label={`Переместить «${item.label}»`} title="Перетащить или нажать Alt и стрелку">
          <CardDragGripIcon />
        </button>
        <label className="workspace-sidebar-settings__row">
          <SidebarIcon name={item.icon} />
          <span>{item.label}</span>
          <SettingsSwitch checked={draft[item.id] !== false}
            onChange={checked => setDraft(current => ({ ...current, [item.id]: checked }))} />
        </label>
      </div>)}
    </div>;
  }

  return <WidgetDialog title="Настройки сайдбара" className="workspace-sidebar-settings"
    canSave onSave={() => onSave(draft, draftLayout)} onClose={onClose}>
    <fieldset>
      <legend>Разделы</legend>
      {renderGroup(configurableSidebarPages, draftLayout.pages, pages)}
    </fieldset>
    <fieldset>
      <legend>Группы</legend>
      {renderGroup(sidebarGroups, draftLayout.groups, groups)}
    </fieldset>
  </WidgetDialog>;
}
