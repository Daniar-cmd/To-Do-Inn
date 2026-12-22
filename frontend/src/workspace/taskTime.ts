export const maxTaskDuration = 24 * 60;
export const defaultTaskStart = '10:00';

function clockMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function taskEndTime(start: string, duration: number) {
  const end = (clockMinutes(start) + duration) % maxTaskDuration;
  return [Math.floor(end / 60), end % 60].map(value => String(value).padStart(2, '0')).join(':');
}

export function durationUntilTaskEnd(start: string, end: string) {
  const difference = clockMinutes(end) - clockMinutes(start);
  return difference > 0 ? difference : difference + maxTaskDuration;
}

export function parseTaskDurationInput(value: string): string | null {
  if (!value) return '';
  const hoursAndMinutes = /^(\d{1,2}):?(\d{2})$/.exec(value);
  let total: number;
  if (hoursAndMinutes) {
    const [, hours, minutes] = hoursAndMinutes;
    if (Number(minutes) > 59) return null;
    total = Number(hours) * 60 + Number(minutes);
  } else if (/^\d{1,2}$/.test(value)) {
    total = Number(value);
  } else {
    return null;
  }

  return total > maxTaskDuration ? null : total ? String(total) : '';
}

export function formatTaskDurationInput(duration: number): string {
  if (!duration) return '';
  return Math.floor(duration / 60) + ':' + String(duration % 60).padStart(2, '0');
}

export function isTaskDurationValid(duration: string) {
  if (!duration) return true;
  const minutes = Number(duration);
  return Number.isInteger(minutes) && minutes > 0 && minutes <= maxTaskDuration;
}

export function formatTaskTime(time: string, duration?: number | null) {
  const start = time.slice(0, 5);
  if (!duration) return start;
  const hours = Math.floor(duration / 60);
  const minutes = duration % 60;
  const length = [hours ? hours + ' ч' : '', minutes ? minutes + ' мин' : ''].filter(Boolean).join(' ');
  return start + ' · ' + length;
}
