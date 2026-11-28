import { useEffect, useRef, useState } from 'react';
import { readWidgets } from '../widgets/homeWidgetsData.ts';
import {
  applyPomodoroSettings, completionMessage, finishStage, initialPomodoro, migrateFocusTimer, resetCycle,
  skipStage, toggleStage, type PomodoroSettings, type PomodoroState,
} from './pomodoroState.ts';

const memory = new Map<string, PomodoroState>();

function read(key: string, legacyKey?: string | null): PomodoroState {
  try {
    const value = localStorage.getItem(key);
    if (value) {
      const parsed: Partial<PomodoroState> = JSON.parse(value);
      if (parsed?.stage && parsed.settings?.duration) {
        const { duration, autoStart, sound } = parsed.settings;
        return { active: Boolean(parsed.active), stage: parsed.stage, settings: { duration, autoStart, sound } };
      }
    }
  } catch { /* Keep the timer usable in this tab. */ }
  return memory.get(key) ?? migrateFocusTimer(legacyKey ? readWidgets(legacyKey).timer : undefined);
}

function write(key: string, next: PomodoroState) {
  memory.set(key, next);
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the timer usable in this tab. */ }
  return next;
}

function playChime(audio: AudioContext) {
  if (audio.state !== 'running') return;
  [523.25, 659.25, 783.99].forEach((pitch, index) => {
    const time = audio.currentTime + index * 0.13;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = pitch;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(0.13, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.4);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.4);
  });
}

export function usePomodoro(userId: number | null, legacyKey?: string | null) {
  const key = userId === null || !legacyKey ? null : `todo-inn-pomodoro-v1:${userId}`;
  const [stored, setStored] = useState<{ key: string | null; state: PomodoroState }>({ key: null, state: initialPomodoro });
  const [banner, setBanner] = useState<{ key: string; message: string } | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const stageState = stored.key === key ? stored.state : key ? read(key, legacyKey) : initialPomodoro;

  function unlockSound() {
    if (!key) return;
    const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    try {
      audio.current ??= new Audio();
      if (audio.current.state !== 'running') void audio.current.resume().catch(() => {});
    } catch { /* Sound is optional. */ }
  }

  useEffect(() => {
    if (!key) return undefined;
    function sync(event: StorageEvent) {
      if (event.key === key) setStored({ key, state: read(key!) });
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  useEffect(() => {
    if (!key) return;
    const state = write(key, read(key, legacyKey));
    setStored({ key, state });
  }, [key, legacyKey]);

  useEffect(() => {
    if (!key || !stageState.active || !stageState.settings.sound) return undefined;
    document.addEventListener('pointerdown', unlockSound, { once: true });
    document.addEventListener('keydown', unlockSound, { once: true });
    return () => {
      document.removeEventListener('pointerdown', unlockSound);
      document.removeEventListener('keydown', unlockSound);
    };
  }, [key, stageState.active, stageState.settings.sound]);

  useEffect(() => () => { if (audio.current) void audio.current.close().catch(() => {}); }, []);

  function announceCompletion(storageKey: string, previous: PomodoroState['stage'], next: PomodoroState, now: number) {
    setBanner({ key: storageKey, message: completionMessage(previous.phase, next.stage.phase) });
    if (previous.status === 'running' && now - previous.endsAt < 30_000 && next.settings.sound && audio.current)
      playChime(audio.current);
  }

  useEffect(() => {
    if ((key && stored.key !== key) || stageState.stage.status !== 'running') return undefined;
    const deadline = stageState.stage.endsAt;
    let timeout = 0;
    let disposed = false;

    function complete() {
      if (disposed) return;
      const current = key ? read(key) : stageState;
      if (current.stage.status !== 'running' || current.stage.endsAt !== deadline) return;
      const now = Date.now();
      const next = finishStage(current, now);
      if (next === current) {
        window.clearTimeout(timeout);
        timeout = window.setTimeout(check, deadline - now);
        return;
      }
      if (key) {
        write(key, next);
        announceCompletion(key, current.stage, next, now);
      }
      setStored({ key, state: next });
    }
    function check() {
      if (key && Date.now() >= deadline && navigator.locks) {
        void navigator.locks.request(key, complete).catch(() => complete());
      } else complete();
    }

    timeout = window.setTimeout(check, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [key, stageState, stored.key]);

  function change(update: (current: PomodoroState, now: number, stageEnded: boolean) => PomodoroState) {
    const current = key ? read(key, legacyKey) : stageState;
    const now = Date.now();
    const settled = finishStage(current, now);
    const stageEnded = settled !== current;
    const next = update(settled, now, stageEnded);
    if (key) {
      write(key, next);
      if (stageEnded) announceCompletion(key, current.stage, settled, now);
    }
    setStored({ key, state: next });
  }

  return {
    state: stageState, banner: banner?.key === key ? banner.message : null,
    dismiss: () => setBanner(null),
    toggle: () => {
      if (stageState.settings.sound) unlockSound();
      change((state, now, stageEnded) => stageEnded ? state : toggleStage(state, now));
    },
    reset: () => change(resetCycle),
    skip: () => change(skipStage),
    save: (settings: PomodoroSettings) => {
      if (settings.sound) unlockSound();
      change(state => applyPomodoroSettings(state, settings));
    },
  };
}

export type Pomodoro = ReturnType<typeof usePomodoro>;
