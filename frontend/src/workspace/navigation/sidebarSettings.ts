import type { SidebarIconName } from './icons.tsx';

export const sidebarPages = [
  { id: 'all', label: 'Главная', icon: 'home' },
  { id: 'inbox', label: 'Входящие', icon: 'inbox' },
  { id: 'important', label: 'Избранное', icon: 'star' },
  { id: 'planned', label: 'Календарь', icon: 'calendar' },
  { id: 'activity', label: 'Продуктивность', icon: 'activity' },
  { id: 'trash', label: 'Корзина', icon: 'trash' },
] as const satisfies readonly { id: string; label: string; icon: SidebarIconName }[];

export const boardsPage = { id: 'boards', label: 'Мои доски', icon: 'boards' } as const;
export const sidebarGroups = [
  { id: 'boards', label: boardsPage.label, icon: boardsPage.icon },
  { id: 'flags', label: 'Мои флаги', icon: 'flag' },
] as const;

type SidebarItemId = (typeof sidebarPages)[number]['id'] | (typeof sidebarGroups)[number]['id'];
export const configurableSidebarPages = sidebarPages.filter(page => page.id !== 'all');
export type SidebarLayout = Partial<Record<'pages' | 'groups', string[]>>;
export type SidebarVisibility = Partial<Record<Exclude<SidebarItemId, 'all'>, boolean>>;

export function readSidebarPreference<T>(key: string, fallback: T): T {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? fallback : JSON.parse(saved) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeSidebarPreference<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch { /* Preferences remain active for this page. */ }
}

export function sortSidebarItems<T extends { id: string | number }>(items: readonly T[], order: readonly string[]) {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (rank.get(String(a.id)) ?? order.length) - (rank.get(String(b.id)) ?? order.length));
}

export function moveSidebarItem(ids: string[], from: number, to: number) {
  if (from < 0 || to < 0 || from === to || to >= ids.length || from >= ids.length) return ids;
  const reordered = [...ids];
  reordered.splice(from, 1);
  reordered.splice(to, 0, ids[from]);
  return reordered;
}

export function matchWorkspaceNavigation<T extends { label: string }>(items: readonly T[], query: string) {
  const normalize = (value: string) => value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return items
    .map(item => ({ item, label: normalize(item.label) }))
    .filter(({ label }) => terms.every(term => label.includes(term)))
    .sort((a, b) => Number(b.label.startsWith(terms[0])) - Number(a.label.startsWith(terms[0])))
    .slice(0, 8)
    .map(({ item }) => item);
}
