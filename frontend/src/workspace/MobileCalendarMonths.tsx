import { useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import { DeadlineFlameIcon } from './DeadlineFlameIcon.tsx';
import { federalHoliday, weekdays } from './calendarDates.ts';
import { calendarDays, dateKey } from './listDate.ts';
import type { HomeCalendarEvent } from './types.ts';

const mobileQuery = '(max-width: 700px)';
const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const dayFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const monthOffset = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth() + offset, 1, 12);

function subscribeToViewport(update: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function useMobileCalendar() {
  return useSyncExternalStore(subscribeToViewport, () => window.matchMedia(mobileQuery).matches, () => false);
}

export function MobileCalendarMonths({ month, today, events, onMonth, onDay }: {
  month: Date;
  today: string;
  events: Map<string, HomeCalendarEvent[]>;
  onMonth: (month: Date) => void;
  onDay: (date: string, button: HTMLButtonElement) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const activeKey = dateKey(month);
  const first = activeKey === '1900-01-01' ? 0 : -1;
  const last = activeKey === '9998-12-01' ? 0 : 1;
  const months = Array.from({ length: last - first + 1 }, (_, index) => monthOffset(month, first + index));
  const activeIndex = -first;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    function center() {
      if (!element) return;
      window.clearTimeout(settleTimer.current);
      element.scrollTop = activeIndex * element.clientHeight;
    }
    center();
    const observer = new ResizeObserver(center);
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(settleTimer.current);
    };
  }, [activeKey, activeIndex]);

  function settle() {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const element = scroller.current;
      if (!element?.clientHeight) return;
      const index = Math.round(element.scrollTop / element.clientHeight);
      const next = months[index];
      if (next && index !== activeIndex) onMonth(next);
    }, 140);
  }

  return <div className="workspace-calendar-mobile__months" ref={scroller} onScroll={settle}
    aria-label="Лента месяцев календаря" tabIndex={0}>
    {months.map((date, index) => {
      const key = dateKey(date);
      const active = index === activeIndex;
      const year = date.getFullYear();
      const monthIndex = date.getMonth();
      const days = calendarDays(year, monthIndex, true).slice(0, calendarDays(year, monthIndex).length);
      // The label belongs to its month and moves with it.
      return <section className="workspace-calendar-mobile__month-page" key={key} aria-hidden={!active} inert={!active}>
        <div className="workspace-calendar-mobile__month-content" style={{ '--month-weeks': days.length / 7 } as CSSProperties}>
          <h2>{monthFormat.format(date).replace(/ г\.$/, '')}</h2>
          <div className="workspace-calendar-mobile__weekdays" aria-hidden="true">
            {weekdays.map((day, dayIndex) => <span key={day} className={dayIndex >= 5 ? 'is-holiday' : undefined}>{day}</span>)}
          </div>
          <div className="workspace-calendar-mobile__days">
            {days.map((day, dayIndex) => {
              if (!day) return null;
              const holiday = federalHoliday(day);
              const dayEvents = events.get(day) ?? [];
              const count = dayEvents.length + Number(Boolean(holiday));
              const differentMonth = day.slice(0, 7) !== key.slice(0, 7);
              return <button type="button" className={['workspace-calendar-mobile__day', differentMonth && 'is-adjacent',
                (holiday || dayIndex % 7 >= 5) && 'is-holiday'].filter(Boolean).join(' ')}
                key={day} aria-current={day === today ? 'date' : undefined}
                aria-label={[dayFormat.format(new Date(day + 'T12:00:00')), holiday, count ? 'Записей: ' + count : null].filter(Boolean).join(', ')}
                onClick={event => onDay(day, event.currentTarget)}>
                <span>{Number(day.slice(-2))}</span>
                <span className="workspace-calendar-mobile__markers" aria-hidden="true">
                  {holiday && <i className="workspace-calendar-mobile__dot is-holiday" />}
                  {dayEvents.slice(0, holiday ? 2 : 3).map(event =>
                    <i className="workspace-calendar-mobile__dot" data-deadline={event.is_deadline || undefined} data-completed={event.is_completed || undefined} data-repeat={event.is_repeat || undefined} data-list-theme={event.list_theme} key={event.id + ':' + event.is_deadline}>{event.is_deadline && <DeadlineFlameIcon />}</i>)}
                </span>
                {count > 3 && <small aria-hidden="true">+{count - 3}</small>}
              </button>;
            })}
          </div>
        </div>
      </section>;
    })}
  </div>;
}
