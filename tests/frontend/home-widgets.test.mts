import assert from 'node:assert/strict';
import test from 'node:test';
import { homeWidgetSlots, moveHomeWidget, readHomeLayout } from '../../frontend/src/workspace/widgets/homeWidgetLayout.ts';
import { weeklyActivity } from '../../frontend/src/workspace/widgets/homeWidgetsData.ts';

test('the first missed day keeps the streak and the second resets it', () => {
  const goal = { count: 2, start: '2026-11-23' };
  const completed = { 1: '2026-11-23', 2: '2026-11-23', 3: '2026-11-25' };

  const wednesday = weeklyActivity(goal, completed, new Date(2026, 10, 25, 12));
  assert.equal(wednesday.streak, 1);
  assert.equal(wednesday.todayCount, 1);
  assert.deepEqual(wednesday.days.slice(0, 3).map(day => day.status), ['complete', 'frozen', 'today']);

  const thursday = weeklyActivity(goal, completed, new Date(2026, 10, 26, 12));
  assert.equal(thursday.streak, 0);
  assert.equal(thursday.days[2].status, 'missed');
});

test('a freeze never adds a completed day to the streak', () => {
  const activity = weeklyActivity({ count: 1, start: '2026-11-23' }, {}, new Date(2026, 10, 24, 12));
  assert.equal(activity.days[0].status, 'frozen');
  assert.equal(activity.streak, 0);
});

test('the weekly freeze is available again on Monday', () => {
  const goal = { count: 1, start: '2026-11-28' };
  const completed = { 1: '2026-11-28' };
  const tuesday = weeklyActivity(goal, completed, new Date(2026, 11, 1, 12));
  assert.equal(tuesday.streak, 1);
  assert.deepEqual(tuesday.days.slice(0, 2).map(day => day.status), ['frozen', 'today']);
});

test('widget moves update the selected column and preserve every widget', () => {
  const layout = readHomeLayout(undefined);
  const moved = moveHomeWidget(layout, 'calendar', 1, 1, false);
  assert.deepEqual(moved[1], ['activity', 'calendar', 'goals', 'productivity']);
  assert.deepEqual(moved[2], ['timer']);
  assert.deepEqual(moved.flat().sort(), layout.flat().sort());
  assert.equal(readHomeLayout(moved), moved);
  assert.deepEqual(readHomeLayout([['tasks'], [], []]), layout);
});

test('compact widget moves persist across the desktop column slots', () => {
  const layout = readHomeLayout(undefined);
  const moved = moveHomeWidget(layout, 'activity', 0, 0, true);
  assert.equal(homeWidgetSlots(moved)[0].id, 'activity');
  assert.deepEqual(moved.map(column => column.length), layout.map(column => column.length));
  assert.deepEqual(moved.flat().sort(), layout.flat().sort());
});
