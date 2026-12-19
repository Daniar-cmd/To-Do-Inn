import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { getWorkspaceHome } from '../api.ts';
import { AnnotationIcon, PlusIcon } from '../ui/index.ts';
import { federalHoliday, weekStart, weekdays } from './calendarDates.ts';
import { calendarDays, dateKey } from './listDate.ts';
import { SidebarIcon } from './navigation/icons.tsx';
import type { Board, Flag, HomeCalendarEvent, List } from './types.ts';
import { useTaskComposer } from './useTaskComposer.tsx';
import { TaskDestinationPicker } from './TaskDestinationPicker.tsx';
import { MobileCalendarMonths, useMobileCalendar } from './MobileCalendarMonths.tsx';

import { CalendarYear } from './CalendarYear.tsx';
import { CalendarEventDialog } from './CalendarEventDialog.tsx';

const monthName = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const views = ['День', 'Неделя', 'Месяц', 'Год'];
const previewLimit = 3;

function timeLabel(event: HomeCalendarEvent) {
  return event.is_deadline ? 'Дедлайн' : event.time?.slice(0, 5) ?? 'Весь день';
}

export function WorkspaceCalendar({ boardId, boards = [], lists, flags, csrfToken, onOpenTask, onTaskCreated, onFlagCreated }: {
  boardId: number;
  boards?: Board[];
  lists: List[];
  flags: Flag[];
  csrfToken: string;
  onTaskCreated: (boardId: number) => void;
  onFlagCreated: (flag: Flag) => void;
  onOpenTask: (boardId: number, taskId: number) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const mobile = useMobileCalendar();
  const [view, setView] = useState<'Месяц' | 'Год'>('Месяц');
  const yearView = view === 'Год';
  const [mobileDay, setMobileDay] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const calendarRef = useRef<HTMLElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const [context, setContext] = useState<({ day: string } | { entry: HomeCalendarEvent }) & { left: number; top: number } | null>(null);
  const [eventDialog, setEventDialog] = useState<{ entry: HomeCalendarEvent; action: 'edit' | 'delete' }>();
  const [destination, setDestination] = useState<List>();
  const [revision, setRevision] = useState(0);
  const [composerError, setComposerError] = useState('');
  const { taskComposer, openForDate } = useTaskComposer({
    list: destination, flags, csrfToken, onFlagCreated, anchorRef: calendarRef,
    returnFocusRef: dateButtonRef, error: composerError, setError: setComposerError,
    onChange: id => { setRevision(value => value + 1); onTaskCreated(id); },
    inboxBoardId: boardId,
    destination: disabled => <TaskDestinationPicker boards={boards.length ? boards : [{ id: boardId, name: 'Текущая доска' }]}
      activeBoardId={boardId} activeLists={lists} selectedList={destination} disabled={disabled}
      onList={list => { setDestination(list); setComposerError(''); }} />,
  });

  useEffect(() => {
    if (!context) return;
    contextRef.current?.querySelector('button')?.focus({ preventScroll: true });
    function dismiss(event: PointerEvent) {
      if (!contextRef.current?.contains(event.target as Node)) setContext(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setContext(null);
      dateButtonRef.current?.focus({ preventScroll: true });
    }
    const close = () => setContext(null);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [context]);

  const [viewMonth, setViewMonth] = useState<Date | null>(null);
  const monthWindowRef = useRef<HTMLDivElement>(null);
  const previousMonthHeight = useRef<number | null>(null);
  const [monthDirection, setMonthDirection] = useState<'previous' | 'next'>();

  const [selection, setSelection] = useState<{ month: string; day: string } | null>();
  const [result, setResult] = useState<{ boardId: number; month: string; events: HomeCalendarEvent[] | null }>();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const today = dateKey(now);
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  const start = viewMonth ?? currentMonth;
  const month = dateKey(start);
  const week = dateKey(weekStart(now));
  const selectedDay = yearView ? null : mobile ? mobileDay : selection === undefined && month === dateKey(currentMonth)
    ? today : selection?.month === month ? selection.day : null;

  useEffect(() => {
    if (mobile && mobileDay) backRef.current?.focus({ preventScroll: true });
  }, [mobile, mobileDay]);
  const currentResult = result?.month === month && result.boardId === boardId ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    if (yearView) return;
    getWorkspaceHome(boardId, month, week, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ boardId, month, events: data.events });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ boardId, month, events: null });
    });
    return () => controller.abort();
  }, [boardId, month, week, revision, yearView]);

  function openMenu(event: MouseEvent<HTMLButtonElement>, target: { day: string } | { entry: HomeCalendarEvent }) {
    event.preventDefault();
    event.stopPropagation();
    dateButtonRef.current = event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || rect.left;
    const y = event.clientY || rect.bottom;
    if ('day' in target) setSelection({ month, day: target.day });
    setContext({ ...target, left: Math.max(4, Math.min(x, window.innerWidth - 186)),
      top: Math.max(4, Math.min(y, window.innerHeight - ('entry' in target ? 126 : 45))) });
  }

  useLayoutEffect(() => {
    const windowElement = monthWindowRef.current;
    const previousHeight = previousMonthHeight.current;
    previousMonthHeight.current = null;
    if (!windowElement || previousHeight === null) return;
    const nextHeight = windowElement.getBoundingClientRect().height;
    if (previousHeight === nextHeight) return;
    const animation = windowElement.animate([{ height: previousHeight + 'px' }, { height: nextHeight + 'px' }],
      { duration: 230, easing: 'ease-out' });
    return () => animation.cancel();
  }, [month]);

  function goToMonth(next: Date | null) {
    const nextKey = dateKey(next ?? currentMonth);
    const animate = !mobile && nextKey !== month && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    previousMonthHeight.current = animate ? monthWindowRef.current?.getBoundingClientRect().height ?? null : null;
    setMonthDirection(animate ? nextKey < month ? 'previous' : 'next' : undefined);
    setViewMonth(next);
    setSelection(next ? null : undefined);
  }

  function stepPeriod(offset: number) {
    if (yearView) {
      goToMonth(new Date(year + offset, monthIndex, 1, 12));
    } else {
      goToMonth(new Date(year, monthIndex + offset, 1, 12));
    }
  }

  function showMonth(next: Date | null) {
    setView('Месяц');
    goToMonth(next);
  }

  function openTask(day: string | null, trigger?: HTMLButtonElement) {
    if (trigger) dateButtonRef.current = trigger;
    setDestination(undefined);
    openForDate(day);
  }

  function closeMobileDay() {
    setMobileDay(null);
    requestAnimationFrame(() => dateButtonRef.current?.focus({ preventScroll: true }));
  }

  const eventsByDay = new Map<string, HomeCalendarEvent[]>();
  for (const event of currentResult?.events ?? []) {
    const events = eventsByDay.get(event.date);
    if (events) events.push(event);
    else eventsByDay.set(event.date, [event]);
  }
  const agendaEvents = selectedDay ? eventsByDay.get(selectedDay) : undefined;
  const agendaHoliday = selectedDay ? federalHoliday(selectedDay) : undefined;
  const displayedMonth = monthName.format(start).replace(/ г\.$/, '');
  const isCurrentMonth = month === dateKey(currentMonth);
  const year = start.getFullYear();
  const monthIndex = start.getMonth();
  const days = calendarDays(year, monthIndex, true).slice(0, calendarDays(year, monthIndex).length);

  const viewButtons = <div className="workspace-calendar__views" role="group" aria-label="Представление календаря">
    {views.map(option => <button key={option} className="list-option-button workspace-calendar__text-button"
      type="button" aria-pressed={option === view} disabled={option !== 'Месяц' && option !== 'Год'}
      onClick={() => { if (option === 'Месяц' || option === 'Год') setView(option); }}>{option}</button>)}
  </div>;

  const agenda = selectedDay && <section className={'workspace-calendar__agenda workspace-home__agenda' + (mobile ? ' is-mobile-day' : '')}
      role={mobile ? 'dialog' : undefined} aria-modal={mobile || undefined} aria-labelledby="workspace-calendar-agenda"
      onKeyDown={mobile ? event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeMobileDay();
        } else if (event.key === 'Tab') {
          const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      } : undefined}>
      <header className="workspace-calendar__agenda-heading">
        {mobile && <button ref={backRef} type="button" className="list-option-button workspace-home__previous"
          aria-label="Вернуться к календарю" onClick={closeMobileDay}><SidebarIcon name="chevron" /></button>}
        <h2 id="workspace-calendar-agenda"><time dateTime={selectedDay}
          aria-label={fullDate.format(new Date(selectedDay + 'T12:00:00'))}>{shortDate.format(new Date(selectedDay + 'T12:00:00'))}</time></h2>
      </header>
      {(agendaHoliday || agendaEvents?.length) ? <ul className="workspace-home__rows">
        {agendaHoliday && <li><div className="workspace-home__agenda-event workspace-calendar__agenda-entry is-holiday">
          <span className="workspace-home__agenda-title"><span>{agendaHoliday}</span><small className="workspace-home__agenda-board">Федеральный праздник</small></span>
          <small>Весь день</small>
        </div></li>}
        {agendaEvents?.map(event => <li key={event.id + ':' + event.is_deadline}>
          <button className="workspace-home__agenda-event workspace-calendar__agenda-entry" type="button"
            data-list-theme={event.list_theme} onContextMenu={click => openMenu(click, { entry: event })}
            onClick={() => onOpenTask(event.board_id, event.id)}>
            <span className="workspace-home__agenda-title">
              <span title={event.title}>{event.title}</span><small className="workspace-home__agenda-board" title={event.board_name}>{event.board_name}</small>
            </span>
            {event.time && !event.is_deadline
              ? <time dateTime={event.time}>{timeLabel(event)}</time>
              : <small>{timeLabel(event)}</small>}
            {event.description.trim() && <small className="workspace-home__agenda-description">{event.description}</small>}
          </button>
        </li>)}
      </ul> : selectedDay && currentResult?.events && <p>Нет запланированных событий и задач</p>}
      {!currentResult && <p role="status">Загружаем календарь…</p>}
      {currentResult?.events === null && <p role="status">Не удалось загрузить задачи календаря</p>}
      <button className="workspace-calendar__agenda-create" type="button" onClick={event => openTask(selectedDay, event.currentTarget)}>
        <PlusIcon /> Создать
      </button>
    </section>;

  const yearGrid = yearView && <CalendarYear year={year} today={today} onMonth={showMonth} />;
  const navigation = <div className="workspace-calendar__navigation workspace-home__calendar-nav">
    {(!mobile || yearView) && <button className="list-option-button workspace-home__previous" type="button"
      aria-label={yearView ? 'Предыдущий год' : 'Предыдущий месяц'}
      disabled={yearView ? year <= 1900 : month === '1900-01-01'} onClick={() => stepPeriod(-1)}><SidebarIcon name="chevron" /></button>}
    <button className={'list-option-button workspace-calendar__text-button' + (mobile ? ' workspace-calendar-mobile__today' : '')} type="button"
      disabled={!mobile && !yearView && isCurrentMonth && selectedDay === today}
      onClick={() => showMonth(null)}>Сегодня</button>
    {(!mobile || yearView) && <button className="list-option-button workspace-home__next" type="button"
      aria-label={yearView ? 'Следующий год' : 'Следующий месяц'}
      disabled={yearView ? year >= 9998 : month === '9998-12-01'} onClick={() => stepPeriod(1)}><SidebarIcon name="chevron" /></button>}
  </div>;

  return <section ref={calendarRef} className="workspace-calendar" aria-label="Календарь">
    {mobile ? <div className="workspace-calendar-mobile" inert={mobileDay !== null}>
      <div className="workspace-calendar-mobile__toolbar">
        {viewButtons}
        <button className="list-creator__submit workspace-calendar-mobile__create" type="button" aria-label="Создать"
          onClick={event => openTask(null, event.currentTarget)}><PlusIcon /></button>
      </div>
      {yearView ? <div className="workspace-calendar-mobile__year">
        <h2 className="workspace-calendar__today-date" aria-live="polite">{year}</h2>
        {yearGrid}
      </div> : <MobileCalendarMonths month={start} today={today} events={eventsByDay} onMonth={goToMonth}
        onDay={(day, button) => { dateButtonRef.current = button; setMobileDay(day); }} />}
      <div className="workspace-calendar-mobile__bottom">
        {navigation}
      </div>
    </div> : <>
    <header className="workspace-page-heading">
      <h1 className="workspace-page-heading__title" id="workspace-calendar-title">Календарь</h1>
      <button className="workspace-page-heading__action list-creator__submit" type="button"
        onClick={event => openTask(null, event.currentTarget)}>
        <PlusIcon /> Создать
      </button>
    </header>

    <div className="workspace-calendar__toolbar">
      <h2 className="workspace-calendar__today-date" aria-live="polite">
        {!yearView && isCurrentMonth && <time dateTime={today} aria-label={fullDate.format(now)}>{now.getDate()}</time>}
        <span>{yearView ? year : displayedMonth}</span>
      </h2>
      {viewButtons}
      {navigation}
    </div>

    {yearView ? yearGrid : <>
    <div className="workspace-calendar__weekdays" aria-hidden="true">
      {weekdays.map((day, index) => <span key={day} className={index >= 5 ? 'is-holiday' : undefined}>{day}</span>)}
    </div>
    <div ref={monthWindowRef} className="workspace-calendar__month-window">
    <div key={month} className="workspace-calendar__month" data-direction={monthDirection} aria-label={displayedMonth} role="group">
      {days.map((day, index) => {
        if (!day) return null;
        const holiday = federalHoliday(day);
        const events = eventsByDay.get(day) ?? [];
        const adjacent = day.slice(0, 7) !== month.slice(0, 7);
        const remaining = Math.max(0, events.length + Number(Boolean(holiday)) - previewLimit);
        return <div key={day} className={['workspace-calendar__day', adjacent && 'is-adjacent',
          (holiday || index % 7 >= 5) && 'is-holiday'].filter(Boolean).join(' ')}
          data-current={day === today || undefined} data-selected={selectedDay === day || undefined}
          onClick={() => setSelection({ month, day })}>
          <button type="button" className="workspace-calendar__day-trigger" aria-current={day === today ? 'date' : undefined}
          aria-pressed={selectedDay === day} aria-label={[fullDate.format(new Date(day + 'T12:00:00')), holiday, events.length ? 'Записей: ' + events.length : null].filter(Boolean).join(', ')}
          onContextMenu={event => openMenu(event, { day })} />
          <span className="workspace-calendar__day-header">
            {remaining > 0 && <span className="workspace-calendar__more">+{remaining}</span>}
            <span className="workspace-calendar__number">{Number(day.slice(-2))}</span>
          </span>
          {holiday && <span className="workspace-calendar__event is-holiday" title={holiday}><span>{holiday}</span></span>}
          {events.slice(0, holiday ? previewLimit - 1 : previewLimit).map(event =>
            <button type="button" className="workspace-calendar__event" data-list-theme={event.list_theme} key={event.id + ':' + event.is_deadline}
              title={timeLabel(event) + ' · ' + event.title}
              aria-haspopup="true" onContextMenu={click => openMenu(click, { entry: event })}>
              <span>{event.is_deadline ? 'Дедлайн · ' : event.time ? event.time.slice(0, 5) + ' · ' : ''}{event.title}</span>
            </button>)}
        </div>;
      })}
    </div>
    </div>
    </>}
    </>}

    {mobile && agenda && calendarRef.current
      ? createPortal(agenda, calendarRef.current.closest('.workspace-shell') ?? document.body) : agenda}

    {context && <div ref={contextRef} className="task-list-card__menu workspace-calendar__context-menu" role="group"
      aria-label={'entry' in context ? 'Действия с задачей' : 'Действия с датой'} style={{ left: context.left, top: context.top }}>
      {'entry' in context ? <>
        <button type="button" onClick={() => { setContext(null); onOpenTask(context.entry.board_id, context.entry.id); }}>
          <SidebarIcon name="boards" />Подробнее
        </button>
        <button type="button" onClick={() => { setContext(null); setEventDialog({ entry: context.entry, action: 'edit' }); }}>
          <AnnotationIcon />Редактировать
        </button>
        <button type="button" className="is-danger" onClick={() => { setContext(null); setEventDialog({ entry: context.entry, action: 'delete' }); }}>
          <SidebarIcon name="trash" />Удалить
        </button>
      </> : <button type="button" onClick={() => { setContext(null); openTask(context.day); }}><PlusIcon />Новая задача</button>}
    </div>}
    {eventDialog && <CalendarEventDialog {...eventDialog} csrfToken={csrfToken}
      theme={calendarRef.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme}
      onClose={() => {
        setEventDialog(undefined);
        requestAnimationFrame(() => dateButtonRef.current?.focus({ preventScroll: true }));
      }}
      onChange={() => { setRevision(value => value + 1); onTaskCreated(eventDialog.entry.board_id); }} />}
    {taskComposer}
  </section>;
}
