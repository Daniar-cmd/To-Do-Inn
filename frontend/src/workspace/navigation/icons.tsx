import { PencilIcon, FlagIcon, FolderIcon, PlusIcon, SettingsIcon, StarIcon, UserIcon } from '../../ui/icons.tsx';

const sharedIcons = { edit: PencilIcon, boards: FolderIcon, flag: FlagIcon, plus: PlusIcon, settings: SettingsIcon, star: StarIcon, user: UserIcon };

const paths = {
  home: 'm2.5 11 9.5-8 9.5 8M5.5 9v11h4v-6h5v6h4V9',
  inbox: 'M3 13 5.5 4.5h13L21 13v5.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V13Zm0 0h5l2 3h4l2-3h5',
  calendar: 'M3 9h18M7 3v4m10-4v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  activity: 'M4.5 12h2a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5Zm6-4h2a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5Zm6-5h2a.5.5 0 0 1 .5.5v16a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-16a.5.5 0 0 1 .5-.5Z',
  trash: 'M3 7h18M5 7l1 14h12l1-14M10 11v6m4-6v6',
  trashFull: 'M7 7 6 3h5l2 4M12 5l4-3 2 5',
  archive: 'M3 4.5h18v4H3v-4Zm1.5 4v11h15v-11M9 12.5h6',
  copy: 'M8 8h12v13H8V8Zm-4 9H3V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v1',
  share: 'M12 16V3m0 0L7 8m5-5 5 5M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6',
  restore: 'M20 11a8 8 0 1 1-2.2-5.5M20 4v7h-7',
  chevron: 'm6 9 6 6 6-6',
  cloud: 'M6 19a4.5 4.5 0 0 1-.8-8.9 6.8 6.8 0 0 1 13.1-1.2 5.1 5.1 0 0 1 .2 10.1H6Z',
};

export type SidebarIconName = keyof typeof sharedIcons | keyof typeof paths;

export function SidebarIcon({ name }: { name: SidebarIconName }) {
  const SharedIcon = sharedIcons[name as keyof typeof sharedIcons];
  if (SharedIcon) return <span className="workspace-navigation__icon" aria-hidden="true"><SharedIcon /></span>;

  return (
    <span className="workspace-navigation__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        {name === 'trashFull' && <path d={paths.trash} />}
        <path d={paths[name as keyof typeof paths]} />
      </svg>
    </span>
  );
}
