import { FlagIcon, PlusIcon, SettingsIcon, StarIcon, UserIcon } from '../../ui/icons.tsx';

const sharedIcons = { flag: FlagIcon, plus: PlusIcon, settings: SettingsIcon, star: StarIcon, user: UserIcon };

const paths = {
  home: 'm2.5 11 9.5-8 9.5 8M5.5 9v11h4v-6h5v6h4V9',
  inbox: 'M3 13 5.5 4.5h13L21 13v5.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V13Zm0 0h5l2 3h4l2-3h5',
  calendar: 'M3 9h18M7 3v4m10-4v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  activity: 'M4.5 12h2a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5Zm6-4h2a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5Zm6-5h2a.5.5 0 0 1 .5.5v16a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-16a.5.5 0 0 1 .5-.5Z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 14h12l1-14M10 10v6m4-6v6',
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
        <path d={paths[name as keyof typeof paths]} />
      </svg>
    </span>
  );
}
