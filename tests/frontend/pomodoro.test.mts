import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPomodoroSettings, completionMessage, finishStage, initialPomodoro, migrateFocusTimer, minutes,
  remainingTime, resetCycle, skipStage, toggleStage,
} from '../../frontend/src/workspace/pomodoro/pomodoroState.ts';

test('the fourth completed focus interval unlocks a long break and it resets the cycle', () => {
  let state = initialPomodoro;
  let now = 60_000;
  for (let completed = 1; completed <= 4; completed++) {
    state = toggleStage(state, now);
    now += 25 * minutes;
    state = finishStage(state, now);
    assert.equal(state.stage.phase, completed === 4 ? 'long' : 'short');
    assert.equal(state.stage.completed, completed);
    assert.equal(state.stage.status, 'ready');
    assert.equal(completionMessage('focus', state.stage.phase),
      completed === 4 ? 'Фокус завершён. Время на длинный перерыв.' : 'Фокус завершён. Время на короткий перерыв.');
    assert.equal(finishStage(state, now), state);
    state = toggleStage(state, now);
    now += (completed === 4 ? 15 : 5) * minutes;
    state = finishStage(state, now);
    assert.equal(state.stage.phase, 'focus');
    assert.equal(state.stage.completed, completed === 4 ? 0 : completed);
  }
});

test('pause and legacy migration retain progress, while skip creates no completed interval', () => {
  const skipped = skipStage(initialPomodoro);
  assert.equal(skipped.stage.phase, 'short');
  assert.equal(skipped.active, true);

  let state = migrateFocusTimer({ remaining: 20 * minutes });
  assert.equal(state.stage.status, 'paused');
  state = toggleStage(state, minutes);
  state = toggleStage(state, 2 * minutes);
  assert.equal(remainingTime(state.stage, 30 * minutes), 19 * minutes);
  assert.equal(finishStage(state, 30 * minutes), state);
  state = skipStage(state);
  assert.equal(state.stage.phase, 'short');
  assert.equal(state.stage.completed, 0);
  assert.equal(resetCycle(state).active, false);
  assert.equal(remainingTime(migrateFocusTimer({ endsAt: 25 * minutes }).stage, 20 * minutes), 5 * minutes);
});

test('auto-start advances only a recent expiry and settings leave the active interval intact', () => {
  const started = toggleStage(initialPomodoro, 0);
  const state = applyPomodoroSettings(started, {
    ...started.settings, duration: { focus: 40, short: 7, long: 18 }, autoStart: true,
  });
  assert.equal(remainingTime(state.stage, 0), 25 * minutes);
  const next = finishStage(state, 25 * minutes);
  assert.equal(next.stage.status, 'running');
  assert.equal(remainingTime(next.stage, 25 * minutes), 7 * minutes);
  const recovered = finishStage(state, 35 * minutes);
  assert.equal(recovered.stage.phase, 'short');
  assert.equal(recovered.stage.status, 'ready');
});
