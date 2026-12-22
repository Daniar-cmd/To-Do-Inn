import { useId, useLayoutEffect, useRef, useState } from 'react';
import { TimerIcon } from '../ui/icons.tsx';
import { uiText } from '../ui/text.ts';
import { defaultTaskStart, durationUntilTaskEnd, formatTaskDurationInput, isTaskDurationValid, parseTaskDurationInput, taskEndTime } from './taskTime.ts';

type TimeFieldsProps = {
  time: string;
  duration: string;
  disabled?: boolean;
  onTime: (value: string) => void;
  onDuration: (value: string) => void;
};

function parseClock(value: string) {
  if (!value) return '';
  const parts = /^([0-9]{1,2}):([0-9]{2})$/.exec(value) ?? /^([0-9]{2})([0-9]{2})$/.exec(value);
  if (!parts || Number(parts[1]) > 23 || Number(parts[2]) > 59) return null;
  return parts[1].padStart(2, '0') + ':' + parts[2];
}

function ScheduleInput({ value, disabled, duration = false, onChange }: {
  value: string;
  disabled?: boolean;
  duration?: boolean;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parse = duration ? parseTaskDurationInput : parseClock;
  const invalid = draft !== null && parse(draft) === null;

  return <input className="task-time-fields__input" type="text" inputMode="numeric"
    autoComplete="off" placeholder={duration ? '0:00' : 'ЧЧ:ММ'} maxLength={5}
    value={draft ?? value} disabled={disabled} aria-invalid={invalid || undefined}
    onChange={event => {
      const typed = event.target.value;
      setDraft(typed);
      const parsed = parse(typed);
      if (parsed !== null) onChange(parsed);
    }}
    onBlur={() => setDraft(null)}
    onKeyDown={event => {
      if (event.key === 'Enter' && invalid) event.preventDefault();
    }} />;
}

export function TaskTimeFields({ time, duration, disabled, onTime, onDuration }: TimeFieldsProps) {
  const error = useId();
  const invalidDuration = !isTaskDurationValid(duration);
  const durationMinutes = Number(duration);
  const start = time || defaultTaskStart;

  function changeDuration(total: number) {
    if (total && !time) onTime(start);
    onDuration(total ? String(total) : '');
  }

  return <div className="task-time-fields" role="group" aria-label="Расписание задачи">
    <label className="task-time-fields__row">
      <span>Начало</span>
      <ScheduleInput value={start} disabled={disabled} onChange={value => {
        onTime(value);
        if (!value) onDuration('');
      }} />
    </label>
    <label className="task-time-fields__row">
      <span>Продолжительность</span>
      <ScheduleInput duration value={invalidDuration ? '' : formatTaskDurationInput(durationMinutes)}
        disabled={disabled} onChange={value => changeDuration(Number(value))} />
    </label>
    <label className="task-time-fields__row">
      <span>Конец</span>
      <ScheduleInput value={time && duration && !invalidDuration ? taskEndTime(start, durationMinutes) : ''}
        disabled={disabled} onChange={end => changeDuration(end ? durationUntilTaskEnd(start, end) : 0)} />
    </label>
    <button className="task-time-fields__row task-time-fields__all-day" type="button"
      aria-pressed={!time} disabled={disabled} onClick={() => {
        onTime(time ? '' : defaultTaskStart);
        onDuration('');
      }}>Весь день</button>
    {invalidDuration && <small id={error} className="task-time-fields__status" role="alert">
      Продолжительность должна быть не больше 24 часов.
    </small>}
  </div>;
}

export function TaskTimePicker({ open, onOpen, ...fields }: TimeFieldsProps & {
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const panel = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const button = trigger.current;
    const element = popup.current;
    if (!open || !button || !element || !element.showPopover) return;

    element.showPopover();
    const viewport = window.visualViewport;

    function place() {
      if (!button || !element) return;
      const margin = 8;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const anchor = button.getBoundingClientRect();
      const below = top + height - anchor.bottom - 2 * margin;
      const above = anchor.top - top - 2 * margin;
      element.style.maxWidth = Math.max(0, width - 2 * margin) + 'px';
      const opensAbove = below < element.scrollHeight + 2 && above > below;
      element.style.maxHeight = Math.max(0, opensAbove ? above : below) + 'px';
      element.style.left = Math.max(left + margin, Math.min(anchor.left, left + width - element.offsetWidth - margin)) + 'px';
      element.style.top = (opensAbove ? anchor.top - element.offsetHeight - margin : anchor.bottom + margin) + 'px';
    }

    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
      if (element.isConnected && element.matches(':popover-open')) element.hidePopover();
    };
  }, [open]);

  return <div className="task-create-property task-time-picker" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    onOpen(false);
    trigger.current?.focus();
  }}>
    <button ref={trigger} type="button"
      className={'list-option-button task-create-property-button' + (fields.time ? ' is-selected' : '')}
      aria-expanded={open} aria-controls={open ? panel : undefined} aria-label={uiText.task.time}
      disabled={fields.disabled} onClick={() => onOpen(!open)}>
      <span className="task-create-menu__icon"><TimerIcon /></span>
      <span>{fields.time || uiText.task.time}</span>
    </button>
    {open && <div ref={popup} id={panel} className="task-time-picker__panel" popover="manual">
      <p className="list-date-picker__heading">Выберите время</p>
      <TaskTimeFields {...fields} />
    </div>}
  </div>;
}
