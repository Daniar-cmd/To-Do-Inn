import { dateKey } from '../listDate.ts';
import type { List, Task } from '../types.ts';
import type { HomeWidgetLayout } from './homeWidgetLayout.ts';

export const recentBoardLimit = 8;
export type DailyGoal = { count: number; start: string };
export type Goal = { id: string; title: string; boardId: number; listId: number | null };
type LegacyFocusTimer = { endsAt: number } | { remaining: number };
export type BoardTasks = { lists: List[]; tasks: Task[] };
export type WidgetSettings = {
  dailyGoal: DailyGoal | null;
  completions: Record<number, string>;
  timer?: LegacyFocusTimer;
  goals: Goal[];
  recentBoardIds: number[];
  layout?: HomeWidgetLayout;
};

export const initialWidgets: WidgetSettings = {
  dailyGoal: null, completions: {}, goals: [], recentBoardIds: [],
};

const inMemorySettings = new Map<string, WidgetSettings>();
export function widgetsKey(userId: number, organizationId: number | null) {
  return `todo-inn-widgets-v1:${userId}:${organizationId ?? 'personal'}`;
}

export function readWidgets(key: string): WidgetSettings {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...initialWidgets, ...JSON.parse(raw) };
  } catch { /* Use in-memory settings if storage is unavailable. */ }
  return inMemorySettings.get(key) ?? initialWidgets;
}

export function updateWidgets(key: string, updater: (current: WidgetSettings) => WidgetSettings) {
  const next = updater(readWidgets(key));
  inMemorySettings.set(key, next);
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the session usable. */ }
  return next;
}

export const widgetCompletionEvent = 'todo-inn:widget-completion';
export type WidgetCompletion = { key: string; taskId: number; completed: boolean };

export function trackCompletion(key: string, taskId: number, completed: boolean) {
  updateWidgets(key, current => {
    const completions = { ...current.completions };
    if (completed) completions[taskId] ??= dateKey(new Date());
    else delete completions[taskId];
    return { ...current, completions };
  });
  window.dispatchEvent(new CustomEvent<WidgetCompletion>(widgetCompletionEvent, { detail: { key, taskId, completed } }));
}

export function trackBoardVisit(key: string, boardId: number) {
  updateWidgets(key, current => ({
    ...current, recentBoardIds: [boardId, ...current.recentBoardIds.filter(id => id !== boardId)].slice(0, recentBoardLimit),
  }));
}

type ActivityStatus = 'complete' | 'frozen' | 'missed' | 'today' | 'future' | 'before';
function plusDays(day: Date, offset: number) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, 12);
}

export function weeklyActivity(goal: DailyGoal, completions: WidgetSettings['completions'], now: Date) {
  const today = dateKey(now);
  const monday = plusDays(now, -((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, index) => dateKey(plusDays(monday, index)));
  const counts = new Map<string, number>();
  for (const date of Object.values(completions)) counts.set(date, (counts.get(date) ?? 0) + 1);
  const statuses = new Map<string, ActivityStatus>();
  let streak = 0;
  let freezeUsed = false;
  for (let day = new Date(`${goal.start}T12:00:00`); dateKey(day) <= today; day = plusDays(day, 1)) {
    if (day.getDay() === 1) freezeUsed = false;
    const key = dateKey(day);
    if ((counts.get(key) ?? 0) >= goal.count) {
      streak++;
      statuses.set(key, 'complete');
    } else if (key === today) {
      statuses.set(key, 'today');
    } else if (!freezeUsed) {
      freezeUsed = true;
      statuses.set(key, 'frozen');
    } else {
      streak = 0;
      statuses.set(key, 'missed');
    }
  }
  return {
    streak,
    todayCount: counts.get(today) ?? 0,
    days: week.map(date => ({ date, status: statuses.get(date) ?? (date > today ? 'future' : 'before') })),
  };
}
