import { FlameIcon, ListIcon, LocationIcon, NoteIcon, PaperclipIcon, TargetIcon, TimerIcon } from '../../ui/index.ts';
import { SidebarIcon } from './icons.tsx';

const legacyIcons = {
  user: ['Личное', () => <SidebarIcon name="user" />],
  home: ['Дом', () => <SidebarIcon name="home" />],
  boards: ['Доски', () => <SidebarIcon name="boards" />],
  star: ['Звезда', () => <SidebarIcon name="star" />],
  flag: ['Флаг', () => <SidebarIcon name="flag" />],
  calendar: ['Календарь', () => <SidebarIcon name="calendar" />],
  activity: ['График', () => <SidebarIcon name="activity" />],
  inbox: ['Входящие', () => <SidebarIcon name="inbox" />],
  note: ['Заметка', NoteIcon],
  list: ['Задачи', ListIcon],
  target: ['Цель', TargetIcon],
  timer: ['Таймер', TimerIcon],
  flame: ['Огонь', FlameIcon],
  location: ['Метка', LocationIcon],
  cloud: ['Облако', () => <SidebarIcon name="cloud" />],
  attachment: ['Скрепка', PaperclipIcon],
} as const;

const icons = {
  compass: ['Компас', 'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4Z M15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5 5.5-2.1Z'],
  plane: ['Самолёт', 'm20.6 3.4-5.3 17.2-3.6-7.5-7.5-3.6 16.4-6.1ZM20.6 3.4l-8.9 9.7'],
  book: ['Книга', 'M12 6.4C10.1 4.7 7.3 4.4 3.8 5.2v13.2c3.5-.8 6.3-.5 8.2 1.2 1.9-1.7 4.7-2 8.2-1.2V5.2c-3.5-.8-6.3-.5-8.2 1.2Zm0 0v13.2'],
  code: ['Код', 'm8 7.5-4.5 4.5L8 16.5m8-9 4.5 4.5-4.5 4.5M13.5 5.5l-3 13'],
  coffee: ['Кофе', 'M4.5 8.5h12v5.3a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V8.5Zm12 1.5h1.7a2.3 2.3 0 0 1 0 4.6h-1.8M4.5 21h14m-9-17v1.5m4-1.5v1.5'],
  leaf: ['Лист', 'M5.2 18.8c-2.6-5.1 1-12.6 13.7-13.7-.5 11-7.5 16.1-13.7 13.7ZM4.4 20l9.1-9.1'],
  camera: ['Фото', 'M5 7.5h2.5L9 5h6l1.5 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V9A1.5 1.5 0 0 1 5 7.5Zm7 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  headphones: ['Музыка', 'M4 14v-2a8 8 0 0 1 16 0v2M4 13.5h2.5A1.5 1.5 0 0 1 8 15v4a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2v-4.5Zm16 0h-2.5A1.5 1.5 0 0 0 16 15v4a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2v-4.5Z'],
  mountain: ['Горы', 'm3.3 19 6-10.5 3.7 6.2 3.6-5.8L21 19H3.3Zm4.5-7.9 1.5 1.4 1.5-1.4'],
  palette: ['Творчество', 'M12 4a8 8 0 1 0 0 16c1.6 0 2.1-1.3 1.3-2.3-.7-.9-.1-1.9 1.3-1.9h1.8c2.1 0 3.6-1.5 3.6-3.8a8 8 0 0 0-8-8Zm-4 8h.1m3.4-4.2h.1m4.1 2.3h.1'],
  sparkle: ['Идеи', 'M11 4.2 13 9.5l5.3 2-5.3 2-2 5.3-2-5.3-5.3-2 5.3-2 2-5.3ZM19 4v4m-2-2h4'],
  suitcase: ['Работа', 'M5 7.5h14A1.5 1.5 0 0 1 20.5 9v9A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18V9A1.5 1.5 0 0 1 5 7.5Zm4 0v-3h6v3m-11.5 5.2a23 23 0 0 0 17 0m-8.5 1v2'],
  heart: ['Личное', 'M12 19.5 5.3 13a4.5 4.5 0 0 1 6.4-6.4l.3.3.3-.3a4.5 4.5 0 0 1 6.4 6.4L12 19.5Z'],
  bicycle: ['Спорт', 'M6 13.5a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Zm12 0a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6ZM6 16.8l4-7.3 3.1 4.7H7.4M18 16.8l-3-9h2.2M8.8 9.5H11'],
  paw: ['Питомцы', 'M12 12.2c-1.5 0-2.2 1.6-3.6 2.6-1.2.9-2 1.6-2 2.9 0 1.2 1 2 2.2 2 1.1 0 2.2-.8 3.4-.8s2.3.8 3.4.8c1.2 0 2.2-.8 2.2-2 0-1.3-.8-2-2-2.9-1.4-1-2.1-2.6-3.6-2.6ZM5.2 10.1l.5 1.8m3.3-5.7.4 2m5.6-2-.4 2m4.2 1.9-.5 1.8'],
  rocket: ['Старт', 'M8.4 14.8 5 14l1.6-3.5 3.2-.8C12.2 6.3 15.6 4.7 20 4c-.7 4.4-2.3 7.8-5.7 10.2l-.8 3.2L10 19l-.8-3.4m-.8-.8 1.6 1.6m-2.9.4L4.5 19.5m10.4-9.4h.1'],
} as const;

export const defaultSpaceIcon = 'user';
export const spaceIcons = [
  { id: defaultSpaceIcon, label: 'Пользователь' },
  ...Object.entries(icons).filter(([id]) => id !== 'compass').map(([id, [label]]) => ({ id, label })),
];

export function SpaceIcon({ icon, svg }: { icon: string; svg?: string | null }) {
  if (icon === 'globe') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" />
    <ellipse cx="12" cy="12" rx="4.5" ry="9.5" />
    <path d="M2.5 12h19" />
  </svg>;
  if (icon === 'custom' && svg) return <img alt="" src={`data:image/svg+xml;base64,${svg}`} />;
  if (Object.hasOwn(icons, icon)) return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[icon as keyof typeof icons][1]} />
  </svg>;
  const Glyph = Object.hasOwn(legacyIcons, icon) ? legacyIcons[icon as keyof typeof legacyIcons][1] : legacyIcons.user[1];
  return <Glyph />;
}
