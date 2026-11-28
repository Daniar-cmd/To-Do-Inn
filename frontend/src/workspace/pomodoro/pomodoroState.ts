export const minutes = 60_000;
export const phases = { focus: 'Фокус', short: 'Короткий перерыв', long: 'Длинный перерыв' } as const;
export type Phase = keyof typeof phases;
export type PomodoroSettings = {
  duration: Record<Phase, number>;
  autoStart: boolean;
  sound: boolean;
};
type Stage = { phase: Phase; completed: number; duration: number } & (
  { status: 'running'; endsAt: number } | { status: 'ready' | 'paused'; remaining: number }
);
export type PomodoroState = { active: boolean; stage: Stage; settings: PomodoroSettings };

const defaults: PomodoroSettings = {
  duration: { focus: 25, short: 5, long: 15 },
  autoStart: false, sound: true,
};

function readyStage(phase: Phase, completed: number, settings: PomodoroSettings): Stage {
  const duration = settings.duration[phase] * minutes;
  return { phase, completed, duration, status: 'ready', remaining: duration };
}

export const initialPomodoro: PomodoroState = { active: false, stage: readyStage('focus', 0, defaults), settings: defaults };

export function migrateFocusTimer(timer: { endsAt: number } | { remaining: number } | undefined): PomodoroState {
  const stage = initialPomodoro.stage;
  if (timer && 'endsAt' in timer && Number.isFinite(timer.endsAt)) {
    return { ...initialPomodoro, active: true, stage: { phase: 'focus', completed: 0, duration: stage.duration, status: 'running', endsAt: timer.endsAt } };
  }
  if (timer && 'remaining' in timer && timer.remaining > 0 && timer.remaining < stage.duration) {
    return { ...initialPomodoro, active: true, stage: { ...stage, status: 'paused', remaining: timer.remaining } };
  }
  return initialPomodoro;
}

export function remainingTime(stage: Stage, now: number) {
  return stage.status === 'running' ? Math.max(0, stage.endsAt - now) : stage.remaining;
}

export function formatRemaining(milliseconds: number) {
  const seconds = Math.ceil(milliseconds / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function resetCycle(state: PomodoroState): PomodoroState {
  return { ...state, active: false, stage: readyStage('focus', 0, state.settings) };
}

export function applyPomodoroSettings(state: PomodoroState, settings: PomodoroSettings): PomodoroState {
  const stage = state.stage.status === 'ready' ? readyStage(state.stage.phase, state.stage.completed, settings) : state.stage;
  return { ...state, settings, stage };
}

function start(stage: Stage, now: number): Stage {
  return { phase: stage.phase, completed: stage.completed, duration: stage.duration, status: 'running', endsAt: now + remainingTime(stage, now) };
}

export function toggleStage(state: PomodoroState, now: number): PomodoroState {
  const { stage } = state;
  return {
    ...state, active: true, stage: stage.status === 'running'
      ? { phase: stage.phase, completed: stage.completed, duration: stage.duration, status: 'paused', remaining: remainingTime(stage, now) }
      : start(stage, now),
  };
}

export function skipStage(state: PomodoroState): PomodoroState {
  const phase = state.stage.phase === 'focus' ? 'short' : 'focus';
  const completed = state.stage.phase === 'long' ? 0 : state.stage.completed;
  return { ...state, active: true, stage: readyStage(phase, completed, state.settings) };
}

export function finishStage(state: PomodoroState, now: number): PomodoroState {
  const { stage, settings } = state;
  if (stage.status !== 'running' || now < stage.endsAt) return state;
  const completed = stage.phase === 'focus' ? stage.completed + 1 : stage.phase === 'long' ? 0 : stage.completed;
  const phase = stage.phase === 'focus' ? (completed === 4 ? 'long' : 'short') : 'focus';
  const next = readyStage(phase, completed, settings);
  return {
    ...state,
    stage: settings.autoStart && now - stage.endsAt < 30_000 ? start(next, now) : next,
  };
}

export function completionMessage(previous: Phase, next: Phase) {
  return previous === 'focus'
    ? `Фокус завершён. Время на ${next === 'long' ? 'длинный' : 'короткий'} перерыв.`
    : 'Перерыв завершён. Можно начать новый рабочий интервал.';
}
