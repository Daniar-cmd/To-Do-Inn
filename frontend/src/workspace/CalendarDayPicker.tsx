import { useState } from 'react';
import { SidebarIcon } from './navigation/icons.tsx';
import { federalHoliday, weekdays } from './calendarDates.ts';
import { calendarDays, dateKey } from './listDate.ts';

const monthName = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const accessibleDate = new Intl.DateTimeFormat('ru', { dateStyle: 'full' });

export function CalendarDayPicker({ date, today, onDay }: {
  date: Date;
  today: string;
  onDay: (date: Date) => void;
}) {
  const active = dateKey(date);
  const [browse, setBrowse] = useState<{ selected: string; month: Date }>();
  const [expanded, setExpanded] = useState(false);
  const month = browse?.selected === active ? browse.month : date;
  const year = month.getFullYear();
  const index = month.getMonth();
  const prefix = dateKey(month).slice(0, 7);
  const label = monthName.format(month).replace(/ г\.$/, '');
  function browseMonth(offset: number) {
    setBrowse({ selected: active, month: new Date(year, index + offset, 1, 12) });
  }

  return <aside className="calendar-day__sidebar" aria-label="Выбор дня">
    <button className="list-option-button calendar-day__picker-toggle" type="button" aria-expanded={expanded}
      aria-controls="calendar-day-picker" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Свернуть календарь' : 'Выбрать дату'}
    </button>
    <div id="calendar-day-picker" className="calendar-day__picker" data-expanded={expanded || undefined}>
      <div className="calendar-day__picker-heading workspace-home__calendar-nav">
        <h3 aria-live="polite">{label}</h3>
        <button className="list-option-button workspace-home__previous" type="button" aria-label="Предыдущий месяц"
          disabled={prefix <= '1900-01'} onClick={() => browseMonth(-1)}><SidebarIcon name="chevron" /></button>
        <button className="list-option-button workspace-home__next" type="button" aria-label="Следующий месяц"
          disabled={prefix >= '9998-12'} onClick={() => browseMonth(1)}><SidebarIcon name="chevron" /></button>
      </div>
      <div className="calendar-day__month" role="group" aria-label={label}>
        {weekdays.map((name, i) => <span className={i >= 5 ? 'is-holiday' : undefined} key={name}>{name}</span>)}
        {calendarDays(year, index, true).map((day, i) => {
          if (!day) return null;
          const dayDate = new Date(day + 'T12:00:00');
          const holiday = federalHoliday(day);
          return <button key={day} type="button" data-date={day}
            className={(i % 7 >= 5 || holiday ? 'is-holiday ' : '') + (!day.startsWith(prefix) ? 'is-adjacent' : '')}
            aria-label={accessibleDate.format(dayDate) + (holiday ? ', ' + holiday : '')}
            aria-pressed={day === active} aria-current={day === today ? 'date' : undefined}
            disabled={day < '1900-01-01' || day > '9998-12-31'}
            onClick={() => { setBrowse(undefined); setExpanded(false); onDay(dayDate); }}>
            {dayDate.getDate()}
          </button>;
        })}
      </div>
    </div>
  </aside>;
}
