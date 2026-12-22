import { maxTaskDuration, taskEndTime } from './taskTime.ts';
import type { HomeCalendarEvent } from './types.ts';

export type Edge = 'start' | 'end';
export function resizeEvent(entry: HomeCalendarEvent, edge: Edge, delta: number): HomeCalendarEvent {
  if (!entry.time || !delta) return entry;
  const [hours, minutes] = entry.time.split(':').map(Number);
  const start = hours * 60 + minutes;
  const end = start + (entry.duration_minutes ?? 30);
  const newStart = edge === 'start'
    ? Math.max(0, end - maxTaskDuration, Math.min(start + delta, end - 1, maxTaskDuration - 1)) : start;
  const newEnd = edge === 'end' ? Math.min(start + maxTaskDuration, Math.max(start + 1, end + delta)) : end;
  return { ...entry, time: taskEndTime('00:00', newStart), duration_minutes: newEnd - newStart };
}

export function moveEvent(entry: HomeCalendarEvent, date: string, delta: number): HomeCalendarEvent {
  if (!entry.time || !delta) return { ...entry, date };
  const [hours, minutes] = entry.time.split(':').map(Number);
  const start = Math.max(0, Math.min(maxTaskDuration - 1, hours * 60 + minutes + delta));
  return { ...entry, date, time: taskEndTime('00:00', start) };
}

export function scheduleChange(entry: HomeCalendarEvent, next: HomeCalendarEvent) {
  return {
    action: 'update_task', task_id: entry.id, title: entry.title,
    calendar_week_source: entry.date, calendar_date: next.date, calendar_deadline: entry.is_deadline,
    ...(entry.time?.slice(0, 5) !== next.time?.slice(0, 5) ? { scheduled_time: next.time } : {}),
    ...(entry.duration_minutes !== next.duration_minutes ? { duration_minutes: next.duration_minutes } : {}),
  };
}
