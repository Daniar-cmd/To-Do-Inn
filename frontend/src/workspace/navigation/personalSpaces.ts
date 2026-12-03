import type { Board, PersonalSpace } from '../types.ts';

export const originalSpace: PersonalSpace = {
  id: null, is_original: true, name: 'Личное пространство', description: '', icon: 'user', icon_svg: null, accent: null,
};

export function personalSpaceKey(space: PersonalSpace) {
  return space.is_original ? 'personal' : `space-${space.id}`;
}

export const defaultSpaceAccent = '#465de3';
export const spacePalette = [
  { label: 'Ультрамарин', value: defaultSpaceAccent },
  { label: 'Фиолетовый', value: '#8055c7' },
  { label: 'Розовый', value: '#c04b78' },
  { label: 'Янтарный', value: '#ad6419' },
  { label: 'Зелёный', value: '#27805a' },
  { label: 'Бирюзовый', value: '#16818d' },
];

export function boardSpaceKey(board: Board) {
  if (board.corporate_account_id != null) return String(board.corporate_account_id);
  return board.personal_space_id == null ? 'personal' : `space-${board.personal_space_id}`;
}

export function accentInk(hex: string) {
  const values = [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
  return luminance > .179 ? '#000000' : '#ffffff';
}
