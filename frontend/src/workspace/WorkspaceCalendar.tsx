import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { scheduleChange } from './weekSchedule.ts';
import { getWorkspace, getWorkspaceHome, updateWorkspace } from '../api.ts';
import { AnnotationIcon, PlusIcon } from '../ui/index.ts';
import { CalendarFilters, matchesCalendarFilters, readCalendarFilters } from './CalendarFilters.tsx';
import { DeadlineFlameIcon } from './DeadlineFlameIcon.tsx';
import { federalHoliday, weekStart, weekdays } from './calendarDates.ts';
import { calendarDays, dateKey } from './listDate.ts';
import { SidebarIcon } from './navigation/icons.tsx';
import type { Board, Flag, HomeCalendarEvent, List } from './types.ts';
import { useTaskComposer } from './useTaskComposer.tsx';
import { TaskDestinationPicker } from './TaskDestinationPicker.tsx';
import { MobileCalendarMonths, useMobileCalendar } from './MobileCalendarMonths.tsx';

import { formatTaskTime } from './taskTime.ts';
import { CalendarWeek, shiftDate } from './CalendarWeek.tsx';
import { CalendarDayPicker } from './CalendarDayPicker.tsx';
import { CalendarYear } from './CalendarYear.tsx';
import { CalendarEventDialog } from './CalendarEventDialog.tsx';

const monthName = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const views = ['День', 'Неделя', 'Месяц', 'Год'] as const;
const previewLimit = 3;

const repeatLabels: Record<string, string> = {
  daily: 'каждый день', weekly: 'каждую неделю', monthly: 'каждый месяц', yearly: 'каждый год',
};

function timeLabel(event: HomeCalendarEvent, showRepeat = false) {
  const timing = event.time ? formatTaskTime(event.time, event.duration_minutes) : 'Весь день';
  const repeat = event.repeat_interval && repeatLabels[event.repeat_interval];
  const label = event.is_deadline ? 'Дедлайн · ' + timing : timing;
  if (showRepeat && event.parent_task_id) return label + ' · Подзадача';
  return showRepeat && repeat ? label + ' · Повторяется ' + repeat : label;
}

export function WorkspaceCalendar({ filterKey, boardId, boards = [], lists, flags, csrfToken, onOpenTask, onTaskCreated, onFlagCreated }: {
  boardId: number;
  boards?: Board[];
  filterKey?: string;
  lists: List[];
  flags: Flag[];
  csrfToken: string;
  onTaskCreated: (boardId: number) => void;
  onFlagCreated: (flag: Flag) => void;
  onOpenTask: (boardId: number, taskId: number) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const mobile = useMobileCalendar();
  const [view, setView] = useState<(typeof views)[number]>('Месяц');
  const [weekAnchor, setWeekAnchor] = useState<Date | null>(null);
  const [dayAnchor, setDayAnchor] = useState<Date | null>(null);
  const [dayPickerRevision, setDayPickerRevision] = useState(0);
  const dayView = view === 'День';
  const weekView = view === 'Неделя';
  const yearView = view === 'Год';
  const [mobileDay, setMobileDay] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const calendarRef = useRef<HTMLElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  const dateButtonRef = useRef<HTMLButtonElement>(null);
  const [context, setContext] = useState<({ day: string } | { entry: HomeCalendarEvent }) & { left: number; top: number } | null>(null);
  const [eventDialog, setEventDialog] = useState<{ entry: HomeCalendarEvent; action: 'delete' }>();
  const [destination, setDestination] = useState<List>();
  const [revision, setRevision] = useState(0);
  const [composerError, setComposerError] = useState('');
  const [editError, setEditError] = useState('');
  const editRequest = useRef<AbortController>(null);
  useEffect(() => () => editRequest.current?.abort(), [boardId]);
  const { taskComposer, openForDate, openForEdit } = useTaskComposer({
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
  const monday = weekStart(weekAnchor ?? now);
  const sunday = shiftDate(monday, 6);
  const activeDate = dayAnchor ?? now;
  const dayLabel = fullDate.format(activeDate);
  // The earlier month also includes the trailing days needed for overnight tasks.
  const earliest = shiftDate(dayView ? activeDate : monday, -1);
  const queryMonth = (dayView || weekView) && earliest.getFullYear() >= 1900
    ? dateKey(new Date(earliest.getFullYear(), earliest.getMonth(), 1, 12)) : month;
  const range = shortDate.formatRange(monday, sunday) + ' ' + sunday.getFullYear();
  const selectedDay = yearView || weekView || dayView ? null : mobile ? mobileDay : selection === undefined && month === dateKey(currentMonth)
    ? today : selection?.month === month ? selection.day : null;

  useEffect(() => {
    if (mobile && mobileDay) backRef.current?.focus({ preventScroll: true });
  }, [mobile, mobileDay]);
  const currentResult = result?.month === queryMonth && result.boardId === boardId ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    if (yearView) setResult(undefined);
    if (yearView) return;
    getWorkspaceHome(boardId, queryMonth, week, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ boardId, month: queryMonth, events: data.events });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ boardId, month: queryMonth, events: null });
    });
    return () => controller.abort();
  }, [boardId, queryMonth, week, revision, yearView]);

  async function editEvent(entry: HomeCalendarEvent) {
    editRequest.current?.abort();
    const controller = new AbortController();
    editRequest.current = controller;
    setEditError('');
    try {
      const data = await getWorkspace(entry.board_id, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const task = data.tasks?.find((item: import('./types.ts').Task) => item.id === entry.id);
      if (!task) throw new Error('Задача больше не доступна.');
      openForEdit(task, entry.board_id);
    } catch (reason) {
      if (!controller.signal.aborted) setEditError(reason instanceof Error ? reason.message : 'Не удалось открыть задачу.');
    }
  }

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
    if (dayView) {
      setDayAnchor(shiftDate(activeDate, offset));
    } else if (weekView) {
      setWeekAnchor(shiftDate(weekAnchor ?? now, offset * 7));
    } else if (yearView) {
      goToMonth(new Date(year + offset, monthIndex, 1, 12));
    } else {
      goToMonth(new Date(year, monthIndex + offset, 1, 12));
    }
  }

  function showMonth(next: Date | null) {
    setView('Месяц');
    goToMonth(next);
  }

  function openTask(day: string | null, trigger?: HTMLButtonElement, schedule?: { start: string; duration: number }) {
    if (trigger) dateButtonRef.current = trigger;
    setDestination(undefined);
    editRequest.current?.abort();
    openForDate(day, schedule);
  }

  function closeMobileDay() {
    setMobileDay(null);
    requestAnimationFrame(() => dateButtonRef.current?.focus({ preventScroll: true }));
  }

  const [filters, setFilters] = useState(() => readCalendarFilters(filterKey));
  const filterButton = <CalendarFilters boards={boards} filters={filters} onApply={setFilters} storageKey={filterKey} />;
  const eventsByDay = new Map<string, HomeCalendarEvent[]>();
  for (const event of currentResult?.events ?? []) {
    if (!matchesCalendarFilters(event, filters)) continue;
    const events = eventsByDay.get(event.date);
    if (events) events.push(event);
    else eventsByDay.set(event.date, [event]);
  }
  const [pendingTask, setPendingTask] = useState<number | null>(null);
  const agendaEvents = selectedDay ? eventsByDay.get(selectedDay)?.slice().sort(
    (a, b) => Number(Boolean(a.is_completed)) - Number(Boolean(b.is_completed))
  ) : undefined;

  async function completeTask(event: HomeCalendarEvent) {
    if (pendingTask !== null || event.is_projected || event.is_completed) return;
    setPendingTask(event.id);
    setEditError('');
    try {
      await updateWorkspace({ action: 'toggle_task', task_id: event.id, is_completed: true }, csrfToken);
      setResult(current => current?.events ? {
        ...current,
        events: current.events.filter(item => item.id !== event.id || !item.is_projected)
          .map(item => item.id === event.id ? { ...item, is_completed: true } : item),
      } : current);
      onTaskCreated(event.board_id);
      setRevision(value => value + 1);
    } catch (error) {
      setEditError((error as Error).message);
    } finally {
      setPendingTask(null);
    }
  }
  const agendaHoliday = selectedDay ? federalHoliday(selectedDay) : undefined;
  const displayedMonth = monthName.format(start).replace(/ г\.$/, '');
  const isCurrentMonth = month === dateKey(currentMonth);
  const year = start.getFullYear();
  const monthIndex = start.getMonth();
  const days = calendarDays(year, monthIndex, true).slice(0, calendarDays(year, monthIndex).length);

  function changeView(next: typeof view) {
    if (next === view) return;
    const anchor = dayView ? activeDate : weekView ? weekAnchor ?? now
      : selectedDay ? new Date(selectedDay + 'T12:00:00') : isCurrentMonth ? now : start;
    if (next === 'День') {
      setDayAnchor(anchor);
    } else if (next === 'Неделя') {
      setWeekAnchor(anchor);
    } else if (dayView || weekView) {
      goToMonth(new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12));
      setSelection({ month: dateKey(anchor).slice(0, 7) + '-01', day: dateKey(anchor) });
    }
    setView(next);
  }

  const schedule = (dayView || weekView) && <div className="calendar-week-view">
    {mobile && <h2 className="workspace-calendar__today-date" aria-live="polite">{dayView ? dayLabel : range}</h2>}
    {currentResult?.events === null && <p role="status">Не удалось загрузить задачи календаря</p>}
    <CalendarWeek key={dayView ? dateKey(activeDate) : 'week'} monday={monday}
      day={dayView ? activeDate : undefined} now={now} events={eventsByDay} onOpenTask={onOpenTask} onMenu={openMenu}
      onEdit={editEvent}
      onSave={async (source, next) => {
        await updateWorkspace(scheduleChange(source, next), csrfToken);
        setResult(current => current?.events ? { ...current, events: current.events.map(item => item === source ? next : item) } : current);
        setRevision(value => value + 1);
        onTaskCreated(source.board_id);
      }}
      onCreate={(day, start, duration) => openTask(day, undefined, { start, duration })} />
  </div>;

  const viewButtons = <div className="workspace-calendar__views" role="group" aria-label="Представление календаря">
    {views.map(option => <button key={option} className="list-option-button workspace-calendar__text-button"
      type="button" aria-pressed={option === view}
      onClick={() => changeView(option)}>{option}</button>)}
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
        {agendaHoliday && <li className="workspace-calendar__agenda-row"><div className="workspace-home__agenda-event workspace-calendar__agenda-entry is-holiday">
          <span className="workspace-home__agenda-title"><span>{agendaHoliday}</span><small className="workspace-home__agenda-board">Федеральный праздник</small></span>
          <small>Весь день</small>
        </div></li>}
        {agendaEvents?.map(event => <li className="workspace-calendar__agenda-row" key={event.id + ':' + event.is_deadline}>
          {!event.is_projected && <span className="task-list-card__task-control">
            <input type="checkbox" aria-label={'Выполнить: ' + event.title} checked={Boolean(event.is_completed)}
              disabled={pendingTask !== null || event.is_completed} onChange={() => void completeTask(event)} />
            <span className="task-list-card__task-mark" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" /></svg>
            </span>
          </span>}
          <button className="workspace-home__agenda-event workspace-calendar__agenda-entry" type="button"
            data-deadline={event.is_deadline || undefined} data-completed={event.is_completed || undefined} data-repeat={event.is_repeat || undefined} data-list-theme={event.list_theme} onContextMenu={click => openMenu(click, { entry: event })}
            onClick={() => onOpenTask(event.board_id, event.id)}>
            <span className="workspace-home__agenda-title">
              {event.is_deadline && <DeadlineFlameIcon />}<span title={event.title}>{event.title}</span><small className="workspace-home__agenda-board" title={event.board_name}>{event.board_name}</small>
            </span>
            {event.time
              ? <time dateTime={event.time}>{timeLabel(event, true)}</time>
              : <small>{timeLabel(event, true)}</small>}
            {event.is_completed && <small>Выполнена</small>}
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
    {(!mobile || yearView || weekView || dayView) && <button className="list-option-button workspace-home__previous" type="button"
      aria-label={dayView ? 'Предыдущий день' : weekView ? 'Предыдущая неделя' : yearView ? 'Предыдущий год' : 'Предыдущий месяц'}
      disabled={dayView ? dateKey(activeDate) <= '1900-01-01' : weekView ? dateKey(monday) <= '1900-01-01' : yearView ? year <= 1900 : month === '1900-01-01'} onClick={() => stepPeriod(-1)}><SidebarIcon name="chevron" /></button>}
    <button className={'list-option-button workspace-calendar__text-button' + (mobile ? ' workspace-calendar-mobile__today' : '')} type="button"
      disabled={weekView ? dateKey(monday) === week : !dayView && !mobile && !yearView && isCurrentMonth && selectedDay === today}
      onClick={() => {
        if (dayView) {
          setDayAnchor(null);
          setDayPickerRevision(value => value + 1);
        } else if (weekView) setWeekAnchor(null);
        else showMonth(null);
      }}>Сегодня</button>
    {(!mobile || yearView || weekView || dayView) && <button className="list-option-button workspace-home__next" type="button"
      aria-label={dayView ? 'Следующий день' : weekView ? 'Следующая неделя' : yearView ? 'Следующий год' : 'Следующий месяц'}
      disabled={dayView ? dateKey(activeDate) >= '9998-12-31' : weekView ? dateKey(sunday) >= '9998-12-31' : yearView ? year >= 9998 : month === '9998-12-01'} onClick={() => stepPeriod(1)}><SidebarIcon name="chevron" /></button>}
  </div>;

  const dayGrid = dayView && <div className="calendar-day">
    {schedule}
    <CalendarDayPicker key={dayPickerRevision} date={activeDate} today={today} onDay={setDayAnchor} />
  </div>;

  return <section ref={calendarRef} className="workspace-calendar" aria-label="Календарь">
    {mobile ? <div className="workspace-calendar-mobile" inert={mobileDay !== null}>
      <div className="workspace-calendar-mobile__toolbar">
        {filterButton}
        {viewButtons}
        <button className="list-creator__submit workspace-calendar-mobile__create" type="button" aria-label="Создать"
          onClick={event => openTask(dayView ? dateKey(activeDate) : null, event.currentTarget)}><PlusIcon /></button>
      </div>
      {dayView ? dayGrid : weekView ? schedule : yearView ? <div className="workspace-calendar-mobile__year">
        <h2 className="workspace-calendar__today-date" data-week={weekView || undefined} aria-live="polite">{year}</h2>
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
        onClick={event => openTask(dayView ? dateKey(activeDate) : null, event.currentTarget)}>
        <PlusIcon /> Создать
      </button>
    </header>

    <div className="workspace-calendar__toolbar">
      <h2 className="workspace-calendar__today-date" data-week={weekView || undefined} aria-live="polite">
        {!dayView && !weekView && !yearView && isCurrentMonth && <time dateTime={today} aria-label={fullDate.format(now)}>{now.getDate()}</time>}
        <span>{dayView ? dayLabel : weekView ? range : yearView ? year : displayedMonth}</span>
      </h2>
      <div className="workspace-calendar__view-controls">
        {filterButton}
        {viewButtons}
      </div>
      {navigation}
    </div>

    {dayView ? dayGrid : weekView ? schedule : yearView ? yearGrid : <>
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
            <button type="button" className="workspace-calendar__event" data-deadline={event.is_deadline || undefined} data-completed={event.is_completed || undefined} data-repeat={event.is_repeat || undefined} data-list-theme={event.list_theme} key={event.id + ':' + event.is_deadline}
              title={timeLabel(event) + ' · ' + event.title}
              aria-haspopup="true" onContextMenu={click => openMenu(click, { entry: event })}>
              {event.is_deadline && <DeadlineFlameIcon />}<span>{(event.time ? event.time.slice(0, 5) + ' · ' : '')}{event.title}</span>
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
        {!context.entry.is_projected && <><button type="button" onClick={() => { setContext(null); void editEvent(context.entry); }}>
          <AnnotationIcon />Редактировать
        </button>
        <button type="button" className="is-danger" onClick={() => { setContext(null); setEventDialog({ entry: context.entry, action: 'delete' }); }}>
          <SidebarIcon name="trash" />Удалить
        </button></>}
      </> : <button type="button" onClick={() => { setContext(null); openTask(context.day); }}><PlusIcon />Новая задача</button>}
    </div>}
    {eventDialog && <CalendarEventDialog {...eventDialog} csrfToken={csrfToken}
      theme={calendarRef.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme}
      onClose={() => {
        setEventDialog(undefined);
        requestAnimationFrame(() => dateButtonRef.current?.focus({ preventScroll: true }));
      }}
      onChange={() => { setRevision(value => value + 1); onTaskCreated(eventDialog.entry.board_id); }} />}
    {editError && <p role="alert" className="task-list-card__error">{editError}</p>}
    {taskComposer}
  </section>;
}
