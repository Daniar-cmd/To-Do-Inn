import { useEffect, useId, useRef, useState } from 'react';
import { CloseIcon, SettingsSwitch, TimerIcon } from '../../ui/index.ts';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { WidgetNumberField, WidgetSettingsButton } from '../widgets/WidgetControls.tsx';
import { formatRemaining, phases, remainingTime, type Phase } from './pomodoroState.ts';
import type { Pomodoro } from './usePomodoro.ts';

const phaseNames = Object.keys(phases) as Phase[];
export function PomodoroEmoji() {
  return <span className="pomodoro-emoji" aria-hidden="true">🍅</span>;
}

function useRemaining(stage: Pomodoro['state']['stage']) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (stage.status !== 'running') return undefined;
    const interval = window.setInterval(() => tick(value => value + 1), 250);
    const refresh = () => tick(value => value + 1);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [stage.status]);
  return remainingTime(stage, Date.now());
}

function PomodoroSettingsDialog({ timer, onClose }: { timer: Pomodoro; onClose: () => void }) {
  const settings = timer.state.settings;
  const fieldId = useId();
  const [durations, setDurations] = useState(() => phaseNames.map(phase => String(settings.duration[phase])));
  const [sound, setSound] = useState(settings.sound);
  const [autoStart, setAutoStart] = useState(settings.autoStart);
  const numbers = durations.map(Number);
  const valid = numbers.every(value => Number.isInteger(value) && value >= 1 && value <= 120);

  return <WidgetDialog className="pomodoro-settings-dialog" title="Настройки Помодоро" canSave={valid} onClose={onClose} onSave={() => {
    timer.save({ duration: { focus: numbers[0], short: numbers[1], long: numbers[2] }, autoStart, sound });
    onClose();
  }}>
    <fieldset className="pomodoro-settings__group">
      <legend>Длительность, мин</legend>
      <div className="pomodoro-settings__rows">
        {phaseNames.map((phase, index) => {
          const id = `${fieldId}-${phase}`;
          return <div key={phase} className="pomodoro-settings__row">
            <label htmlFor={id}>{phases[phase]}</label>
            <WidgetNumberField id={id} min={1} max={120} value={durations[index]}
              increaseLabel={`Увеличить длительность: ${phases[phase]}`}
              decreaseLabel={`Уменьшить длительность: ${phases[phase]}`}
              onChange={value => setDurations(current => current.map((old, position) => position === index ? value : old))} />
          </div>;
        })}
      </div>
    </fieldset>
    <fieldset className="pomodoro-settings__group">
      <legend>Поведение таймера</legend>
      <div className="pomodoro-settings__rows">
        <label className="pomodoro-settings__row">
          <span>Автозапуск следующего этапа</span>
          <SettingsSwitch checked={autoStart} onChange={setAutoStart} />
        </label>
        <label className="pomodoro-settings__row">
          <span>Звуковой сигнал</span>
          <SettingsSwitch checked={sound} onChange={setSound} />
        </label>
      </div>
    </fieldset>
  </WidgetDialog>;
}

export function PomodoroSettings({ timer }: { timer: Pomodoro }) {
  const [open, setOpen] = useState(false);
  return <>
    <WidgetSettingsButton label="Настройки Помодоро" onClick={() => setOpen(true)} />
    {open && <PomodoroSettingsDialog timer={timer} onClose={() => setOpen(false)} />}
  </>;
}

export function PomodoroControls({ timer, inPanel = false }: { timer: Pomodoro; inPanel?: boolean }) {
  const { stage } = timer.state;
  const remaining = useRemaining(stage);
  const running = stage.status === 'running';
  const paused = stage.status === 'paused';
  const active = timer.state.active;
  const label = running ? 'Пауза' : paused ? 'Продолжить' : 'Старт';
  return <div className="pomodoro">
    <div className="pomodoro__session">
      <p className="pomodoro__phase">{phases[stage.phase]}{inPanel && paused && ' · Пауза'}</p>
      <div className="pomodoro__clock">
        <strong role="timer" aria-label={phases[stage.phase]} className="pomodoro__time">{formatRemaining(remaining)}</strong>
      </div>
      <progress className="pomodoro__progress" max={stage.duration}
        value={Math.max(0, stage.duration - remaining)} aria-label="Прогресс этапа" />
      {inPanel ? <small className="pomodoro__cycle">
        <span>Интервалы фокуса</span><strong>{stage.completed} из 4</strong>
      </small> : <small className="pomodoro__count">Интервалы фокуса · {stage.completed} из 4{paused ? ' · Пауза' : ''}</small>}
    </div>
    <div className="pomodoro__actions">
      <button type="button" className="list-creator__submit" onClick={timer.toggle}>{label}</button>
      <button type="button" className="list-option-button" onClick={timer.skip}>Пропустить</button>
      {active && <button type="button" className="list-option-button" onClick={timer.reset}>Сбросить</button>}
    </div>
  </div>;
}

export function PomodoroHeader({ timer, inSidebar = false }: { timer: Pomodoro; inSidebar?: boolean }) {
  const { stage } = timer.state;
  const remaining = useRemaining(stage);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();

  useEffect(() => {
    if (!open) return undefined;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function close(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || root.current?.querySelector('dialog[open]')) return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return <div ref={root} className={inSidebar ? 'pomodoro-header is-in-sidebar' : 'pomodoro-header'}>
    <button ref={trigger} type="button" className={inSidebar ? 'workspace-navigation__row pomodoro-header__trigger' : 'list-option-button pomodoro-header__trigger'}
      aria-label="Таймер Помодоро" aria-expanded={open} aria-controls={open ? panel : undefined}
      title={`${phases[stage.phase]} · ${formatRemaining(remaining)}`} onClick={() => setOpen(!open)}>
      {inSidebar ? <><span className="workspace-navigation__icon"><TimerIcon /></span>
        <span className="workspace-navigation__row-label">Помодоро</span></> : <TimerIcon />}
      <span className="pomodoro-header__time" aria-hidden="true">{formatRemaining(remaining)}</span>
    </button>
    {open && <section id={panel} className="pomodoro-header__panel" aria-label="Таймер Помодоро">
      <header className="pomodoro__heading">
        <h2><PomodoroEmoji />Помодоро</h2>
        <PomodoroSettings timer={timer} />
      </header>
      <PomodoroControls timer={timer} inPanel />
    </section>}
  </div>;
}

export function PomodoroBanner({ timer }: { timer: Pomodoro }) {
  return timer.banner && <aside className="pomodoro-banner">
    <PomodoroEmoji />
    <p role="status">{timer.banner}</p>
    <button type="button" className="list-option-button" aria-label="Закрыть уведомление Помодоро"
      onClick={timer.dismiss}><CloseIcon /></button>
  </aside>;
}
