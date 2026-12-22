import assert from 'node:assert/strict';
import test from 'node:test';
import { formatNumericDate } from '../../frontend/src/workspace/listDate.ts';
import { formatTaskDurationInput, parseTaskDurationInput, taskEndTime } from '../../frontend/src/workspace/taskTime.ts';

test('duration accepts short minute counts and compact hours and minutes', () => {
  for (const [typed, minutes, display, end] of [
    ['60', '60', '1:00', '11:00'],
    ['120', '80', '1:20', '11:20'],
    ['800', '480', '8:00', '18:00'],
    ['1020', '620', '10:20', '20:20'],
    ['1:20', '80', '1:20', '11:20'],
    ['2400', '1440', '24:00', '10:00'],
  ]) {
    assert.equal(parseTaskDurationInput(typed), minutes);
    assert.equal(formatTaskDurationInput(Number(minutes)), display);
    assert.equal(taskEndTime('10:00', Number(minutes)), end);
  }
  assert.equal(parseTaskDurationInput(''), '');
  assert.equal(parseTaskDurationInput('0'), '');
  assert.equal(parseTaskDurationInput('1:60'), null);
  assert.equal(parseTaskDurationInput('2401'), null);
});

test('task badge dates have the same numeric format across years', () => {
  assert.equal(formatNumericDate('2026-12-20'), '20.12.2026');
  assert.equal(formatNumericDate('2027-10-02'), '02.10.2027');
});
