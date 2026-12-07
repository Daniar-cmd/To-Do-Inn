import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardsPage, matchWorkspaceNavigation, moveSidebarItem, sidebarPages, sortSidebarItems,
} from '../../frontend/src/workspace/navigation/sidebarSettings.ts';
import { accentInk, defaultSpaceAccent, spaceAccentForTheme, spacePalette } from '../../frontend/src/workspace/navigation/personalSpaces.ts';

test('space accents use a lighter logo blue and white text on saturated colors', () => {
  assert.equal(defaultSpaceAccent, '#0a447d');
  assert.equal(spacePalette[0].value, defaultSpaceAccent);
  for (const color of spacePalette) {
    assert.equal(spaceAccentForTheme(color.value, 'light'), color.value, color.label);
    assert.equal(spaceAccentForTheme(color.value, 'dark'), color.dark, color.label);
    assert.notEqual(color.dark, color.value, color.label);
    assert.equal(accentInk(color.value), '#ffffff', color.label);
    assert.equal(accentInk(color.dark), '#ffffff', color.label);
  }
  assert.equal(spaceAccentForTheme('#f4e6dc', 'dark'), '#f4e6dc');
  assert.equal(spaceAccentForTheme('monochrome', 'dark'), 'monochrome');
  assert.equal(accentInk('#3478d4'), '#ffffff');
  assert.equal(accentInk('#f4e6dc'), '#000000');
});

test('navigation suggests hidden pages from partial Russian names and ignores case and ё', () => {
  const entries = [...sidebarPages, boardsPage, { id: 'flag:1', label: 'Учёба' }];
  const hidden = new Set(['trash', 'boards']);
  assert.deepEqual(matchWorkspaceNavigation(entries, '  коРЗ ').filter(item => hidden.has(item.id)).map(item => item.id), ['trash']);
  assert.deepEqual(matchWorkspaceNavigation(entries, 'доск').map(item => item.id), ['boards']);
  assert.deepEqual(matchWorkspaceNavigation(entries, 'учеб').map(item => item.id), ['flag:1']);
  assert.deepEqual(matchWorkspaceNavigation(entries, '  '), []);
});

test('prefix suggestions come first and the dropdown shows up to eight entries', () => {
  const entries = [{ label: 'Важная доска' }, ...Array.from({ length: 9 }, (_, index) => ({ label: 'Доска ' + index }))];
  assert.deepEqual(matchWorkspaceNavigation(entries, 'дос').map(item => item.label),
    entries.slice(1, 9).map(item => item.label));
});

test('saved sidebar order skips deleted items and appends new items in server order', () => {
  const items = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  assert.deepEqual(sortSidebarItems(items, ['3', '99', '1']).map(item => item.id), [3, 1, 2, 4]);

  const order = items.map(item => String(item.id));
  assert.deepEqual(moveSidebarItem(order, 0, 2), ['2', '3', '1', '4']);
  assert.deepEqual(moveSidebarItem(order, 3, 1), ['1', '4', '2', '3']);
  assert.equal(moveSidebarItem(order, 0, -1), order);
  assert.deepEqual(order, ['1', '2', '3', '4']);
});
