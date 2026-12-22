import assert from 'node:assert/strict';
import test from 'node:test';
import { resizeEvent, scheduleChange } from '../../frontend/src/workspace/weekSchedule.ts';

const task = { id: 1, title: 'Test', board_id: 1, board_name: 'Board', date: '2026-12-22',
  time: '10:00:00', duration_minutes: 60, description: '', is_deadline: false, list_theme: 'blue' };

test('resizing keeps the opposite edge fixed', () => {
  const earlier = resizeEvent(task, 'start', -30);
  assert.equal(earlier.time, '09:30');
  assert.equal(earlier.duration_minutes, 90);
  const extended = scheduleChange(task, resizeEvent(task, 'end', 45));
  assert.equal(extended.duration_minutes, 105);
  assert.equal('scheduled_time' in extended, false);
  assert.equal(resizeEvent({ ...task, time: '23:30' }, 'end', 30).duration_minutes, 90);
  assert.equal(resizeEvent(task, 'end', 1800).duration_minutes, 1440);
});

test('moving an all-day deadline only updates its calendar date', () => {
  const item = { ...task, time: null, duration_minutes: null, is_deadline: true };
  const change = scheduleChange(item, { ...item, date: '2026-12-21' });
  assert.equal(change.calendar_deadline, true);
  assert.equal(change.calendar_week_source, task.date);
  assert.equal(change.calendar_date, '2026-12-21');
  assert.equal('scheduled_time' in change, false);
  assert.equal('duration_minutes' in change, false);
});
