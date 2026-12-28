import type { Board, PersonalSpace } from '../types.ts';

export const originalSpace: PersonalSpace = {
  id: null, is_original: true, name: 'Личное пространство', description: '', icon: 'user', icon_svg: null, accent: null,
};

export function personalSpaceKey(space: PersonalSpace) {
  return space.is_original ? 'personal' : `space-${space.id}`;
}

export const defaultSpaceAccent = '#0a447d';
export const spacePalette = [
  { label: 'Фирменный синий', value: defaultSpaceAccent, dark: '#3274bd' },
  { label: 'Фиолетовый', value: '#8055c7', dark: '#a37ade' },
  { label: 'Розовый', value: '#c04b78', dark: '#d9749b' },
  { label: 'Янтарный', value: '#ad6419', dark: '#d59342' },
  { label: 'Зелёный', value: '#27805a', dark: '#43a87a' },
  { label: 'Бирюзовый', value: '#16818d', dark: '#3ca5af' },
];

export function spaceAccentForTheme(accent: string, theme: string) {
  return theme === 'dark' ? spacePalette.find(color => color.value === accent)?.dark ?? accent : accent;
}

export function boardSpaceKey(board: Board) {
  if (board.corporate_account_id != null) return String(board.corporate_account_id);
  return board.personal_space_id == null ? 'personal' : `space-${board.personal_space_id}`;
}

export function accentInk(hex: string) {
  const values = [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
  return luminance > .45 ? '#000000' : '#ffffff';
}

export function activeSpaceBoards(boards: Board[], spaces: PersonalSpace[]) {
  const inactive = new Set(spaces.filter(space => space.archived_at || space.delete_at).map(personalSpaceKey));
  return boards.filter(board => !inactive.has(boardSpaceKey(board)));
}

export function globalSpace(accent: string): PersonalSpace {
  return {
    id: null, name: 'Глобал', description: '', icon: 'globe', icon_svg: null,
    accent: accent === 'monochrome' || spacePalette.some(color => color.value === accent) ? accent : defaultSpaceAccent,
  };
}
