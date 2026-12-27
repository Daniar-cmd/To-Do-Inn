import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { DeadlineFlameIcon } from './DeadlineFlameIcon.tsx';
import { federalHoliday, weekdays } from './calendarDates.ts';
import { dateKey } from './listDate.ts';
import { maxTaskDuration } from './taskTime.ts';
import { interval, WeekEventDetails } from './WeekEventDetails.tsx';
import { useWeekDrag } from './useWeekDrag.ts';
import { clockLabel, useWeekSelection } from './useWeekSelection.ts';
import type { HomeCalendarEvent } from './types.ts';

const hourHeight = 68;
const hours = Array.from({ length: 24 }, (_, hour) => clockLabel(hour * 60));
const halfHours = Array.from({ length: 48 }, (_, index) => clockLabel(index * 30));
export function shiftDate(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
}

function layoutDay(current: HomeCalendarEvent[], previous: HomeCalendarEvent[]) {
  const segments = [...previous, ...current].flatMap(event => {
    if (!event.time) return [];
    const [hour, minute] = event.time.split(':').map(Number);
    const start = hour * 60 + minute - (previous.includes(event) ? maxTaskDuration : 0);
    const end = Math.min(maxTaskDuration, start + (event.duration_minutes || 30));
    if (end <= 0 || (start < 0 && !event.duration_minutes)) return [];
    const top = Math.min(Math.max(0, start), maxTaskDuration - 20);
    return [{ event, hasStart: start >= 0, hasEnd: start + (event.duration_minutes || 30) <= maxTaskDuration, top, bottom: Math.max(top + 20, end), lane: 0, count: 1 }];
  }).sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  // Only overlapping groups share the column width.
  let groupStart = 0;
  let groupEnd = 0;
  const lanes: number[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment.top >= groupEnd) {
      groupStart = index;
      lanes.length = 0;
    }
    const free = lanes.findIndex(end => end <= segment.top);
    segment.lane = free < 0 ? lanes.length : free;
    lanes[segment.lane] = segment.bottom;
    groupEnd = Math.max(groupEnd, segment.bottom);
    if (!segments[index + 1] || segments[index + 1].top >= groupEnd) {
      for (let i = groupStart; i <= index; i++) segments[i].count = lanes.length;
    }
  }
  return segments;
}

export function CalendarWeek({ monday, day, now, events, onOpenTask, onCreate, onMenu, onEdit, onSave }: {
  monday: Date;
  day?: Date;
  now: Date;
  events: Map<string, HomeCalendarEvent[]>;
  onOpenTask: (boardId: number, taskId: number) => void;
  onEdit: (entry: HomeCalendarEvent) => void;
  onSave: (source: HomeCalendarEvent, next: HomeCalendarEvent) => Promise<void>;
  onCreate: (day: string, start: string, duration: number) => void;
  onMenu: (event: MouseEvent<HTMLButtonElement>, target: { entry: HomeCalendarEvent }) => void;
}) {
  const [detail, setDetail] = useState<{ entry: HomeCalendarEvent; anchor: HTMLButtonElement }>();
  const { selection, begin } = useWeekSelection(onCreate);
  const header = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const today = dateKey(now);
  const drag = useWeekDrag(dateKey(day ?? monday), onSave, Boolean(day));
  const { preview } = drag;
  function entriesFor(key: string) {
    const list = events.get(key) ?? [];
    if (!preview) return list;
    const items = list.filter(entry => entry !== preview.source);
    if (key === preview.next.date) items.push(preview.next);
    return items;
  }
  const days = useMemo(() => (day ? [''] : weekdays).map((name, index) => {
    const date = day ?? shiftDate(monday, index);
    const key = dateKey(date);
    const previousKey = dateKey(shiftDate(date, -1));
    const holiday = federalHoliday(key);
    const segments = layoutDay(events.get(key) ?? [], events.get(previousKey) ?? []);
    const lanes = segments.reduce((peak, segment) => Math.max(peak, segment.count), 0);
    // Keep column boundaries steady until a drag is saved.
    const weight = lanes >= 3 ? Math.min(1.75, 1.35 + (lanes - 3) * .2) : 1;
    return { key, name, date, holiday, weekend: index >= 5 || !!holiday, previousKey, segments, weight };
  }), [events, monday, day]);

  const gridStyle: CSSProperties = {
    gridTemplateColumns: 'var(--week-axis) ' + days.map(day => 'minmax(0, ' + day.weight + 'fr)').join(' '),
  };

  const schedule = days.map(day => ({
    ...day,
    allDay: entriesFor(day.key).filter(event => !event.time),
    segments: preview ? layoutDay(entriesFor(day.key), entriesFor(day.previousKey)) : day.segments,
  }));

  useLayoutEffect(() => {
    const pane = scroller.current;
    const head = header.current;
    if (!pane) return;
    pane.scrollTop = 8 * hourHeight;
    function alignHeader() {
      if (!pane || !head) return;
      head.style.width = pane.clientWidth + 'px';
      head.scrollLeft = pane.scrollLeft;
    }
    alignHeader();
    const observer = new ResizeObserver(alignHeader);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [Boolean(day)]);

  function eventButton(event: HomeCalendarEvent, segment?: ReturnType<typeof layoutDay>[number]) {
    const title = (event.is_deadline ? 'Дедлайн · ' : '') + event.title;
    const label = title + ' · ' + interval(event);
    const selected = detail?.entry === event;
    const moving = preview?.next === event;
    return <button type="button" className="calendar-week__event" aria-expanded={selected}
      data-moving={moving || undefined} data-drop-target={moving && !!preview?.ghost || undefined} onMouseDown={click => !event.is_projected && drag.begin(click, event, () => setDetail(undefined))} key={event.id + ':' + event.is_deadline + ':' + event.date}
      aria-label={label} aria-haspopup="dialog" data-deadline={event.is_deadline || undefined} data-completed={event.is_completed || undefined} data-repeat={event.is_repeat || undefined} data-list-theme={event.list_theme}
      onClick={click => {
        if (click.detail && drag.suppressClick.current) return;
        setDetail({ entry: event, anchor: click.currentTarget });
      }} onContextMenu={click => onMenu(click, { entry: event })}
      style={segment && {
        top: segment.top * hourHeight / 60,
        height: (segment.bottom - segment.top) * hourHeight / 60 - 2,
        left: 'calc(' + segment.lane * 100 / segment.count + '% + 2px)',
        width: 'calc(' + 100 / segment.count + '% - 4px)',
      }}>
      {segment && !event.is_projected && (selected || moving) && <>
        {segment.hasStart && <i data-edge="start" aria-hidden="true" />}
        {segment.hasEnd && <i data-edge="end" aria-hidden="true" />}
      </>}
      <span>{event.is_deadline && <DeadlineFlameIcon />}{moving && segment ? interval(event) : event.title}</span>
      {!moving && segment && segment.bottom - segment.top >= 40 && <small>{interval(event)}</small>}
    </button>;
  }

  return <>
    {drag.error && <div role="alert" className="task-list-card__error">{drag.error}</div>}
    {!day && <div className="calendar-week__head" ref={header}>
        <div className="calendar-week__dates" style={gridStyle}>
          <span />
          {days.map(day => <time key={day.key} dateTime={day.key} title={day.holiday} aria-current={day.key === today ? 'date' : undefined}
            className={day.weekend ? 'is-holiday' : undefined}>
            {day.name}<strong>{day.date.getDate()}</strong>
          </time>)}
        </div>
    </div>}
    <div ref={scroller} className={day ? "calendar-week calendar-week--day" : "calendar-week"} data-drag={preview && (preview.edge || 'move')} role="region" aria-label={day ? "Расписание дня" : "Расписание недели"} tabIndex={0}
      onScroll={event => { if (header.current) header.current.scrollLeft = event.currentTarget.scrollLeft; }}>
      {schedule.some(column => column.allDay.length > 0 || day && column.holiday) && <div className="calendar-week__all" style={gridStyle}>
          <span>Весь день</span>
          {schedule.map(column => <div key={column.key}>
            {day && column.holiday && <span className="calendar-week__holiday">{column.holiday}</span>}
            {column.allDay.map(event => eventButton(event))}
          </div>)}
      </div>}
      <div className="calendar-week__body" style={{ ...gridStyle, height: hours.length * hourHeight }}>
        <div className="calendar-week__hours">{(day ? halfHours : hours).map(hour => <span key={hour}>{hour}</span>)}</div>
        {schedule.map(day => <div key={day.key} className="calendar-week__column" data-date={day.key} data-weekend={schedule.length > 1 && day.weekend || undefined}
          onMouseDown={event => begin(event, day.key)}>
          {selection?.day === day.key && <div className="calendar-week__selection" style={{
            top: selection.start * hourHeight / 60,
            height: (selection.end - selection.start) * hourHeight / 60,
          }}><span>{clockLabel(selection.start)} – {clockLabel(selection.end)}</span></div>}
          {day.segments.map(segment => eventButton(segment.event, segment))}
          {day.key === today && <span className="calendar-week__now" style={{ top: (now.getHours() + now.getMinutes() / 60) * hourHeight }} />}
        </div>)}
      </div>
    </div>
    {preview?.ghost && <div className="calendar-week__event calendar-week__ghost" aria-hidden="true"
      data-list-theme={preview.source.list_theme}
      style={{ width: preview.ghost.width, height: preview.ghost.height,
        transform: 'translate3d(' + preview.ghost.left + 'px, ' + preview.ghost.top + 'px, 0)' }}>
      <span>{preview.source.title}</span>
      {preview.next.time && <small>{interval(preview.next)}</small>}
    </div>}
    {detail && <WeekEventDetails {...detail} onEdit={() => { setDetail(undefined); onEdit(detail.entry); }} onClose={() => setDetail(undefined)} onOpenTask={onOpenTask} />}
  </>;
}
