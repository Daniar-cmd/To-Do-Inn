import { federalHoliday, weekdays } from './calendarDates.ts';
import { calendarDays, dateKey } from './listDate.ts';

const monthName = new Intl.DateTimeFormat('ru', { month: 'long' });

export function CalendarYear({ year, today, onMonth }: {
  year: number; today: string; onMonth: (month: Date) => void;
}) {
  return <div key={year} className="workspace-calendar__year" aria-label={String(year)}>
    {Array.from({ length: 12 }, (_, index) => {
      const month = new Date(year, index, 1, 12);
      const label = monthName.format(month);
      const prefix = dateKey(month).slice(0, 7);
      return <button key={index} type="button" className="workspace-calendar__year-month"
        aria-label={label + ' ' + year} onClick={() => onMonth(month)}>
        <span className="workspace-calendar__year-title">{label}</span>
        <span className="workspace-calendar__year-grid" aria-hidden="true">
          {weekdays.map((day, weekday) => <span className={weekday >= 5 ? 'is-holiday' : undefined} key={day}>{day}</span>)}
          {calendarDays(year, index, true).map((day, cell) => {
            if (!day) return null;
            const adjacent = !day.startsWith(prefix);
            return <span key={day} className={[
              adjacent && 'is-adjacent',
              (cell % 7 >= 5 || federalHoliday(day)) && 'is-holiday',
              !adjacent && day === today && 'is-today',
            ].filter(Boolean).join(' ')}>{Number(day.slice(-2))}</span>;
          })}
        </span>
      </button>;
    })}
  </div>;
}
