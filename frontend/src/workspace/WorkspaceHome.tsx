import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { getWorkspaceHome, updateWorkspace } from '../api.ts';
import { ListIcon, NoteIcon, PlusIcon, uiText } from '../ui/index.ts';
import { calendarDays, dateKey } from './listDate.ts';
import { SidebarIcon } from './navigation/icons.tsx';
import type { Board, HomeTask, List, WorkspaceHomeData } from './types.ts';
import { HomeWidgetGrid, type HomeWidgetCards } from './widgets/HomeWidgetGrid.tsx';
import type { HomeWidgetLayout } from './widgets/homeWidgetLayout.ts';

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const calendarDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const calendarWeekday = new Intl.DateTimeFormat('ru', { weekday: 'long' });
// Fixed federal holidays under Article 112 of the Russian Labor Code.
const federalHolidays = new Map([
  ['01-07', 'Рождество Христово'],
  ['02-23', 'День защитника Отечества'],
  ['03-08', 'Международный женский день'],
  ['05-01', 'Праздник Весны и Труда'],
  ['05-09', 'День Победы'],
  ['06-12', 'День России'],
  ['11-04', 'День народного единства'],
]);
const calendarMonth = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const numberFormat = new Intl.NumberFormat('ru');

type CalendarPage = {
  month: string;
  days: ReturnType<typeof calendarDays>;
  events: Map<string, WorkspaceHomeData['events']>;
  selectedDay: string | null;
};

function federalHoliday(date: string) {
  const day = date.slice(5);
  return federalHolidays.get(day) ?? (day >= '01-01' && day <= '01-08' ? 'Новогодние каникулы' : undefined);
}

function weekStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7, 12);
}

function completeRecentTask(data: WorkspaceHomeData, taskId: number): WorkspaceHomeData {
  const task = data.recent_tasks.find(item => item.id === taskId);
  if (!task) return data;
  return {
    ...data,
    task_count: data.task_count - 1,
    recent_tasks: data.recent_tasks.filter(item => item.id !== taskId),
    events: data.events.filter(event => event.id !== taskId),
    week_completed_count: data.week_completed_count + Number(task.counts_for_week),
  };
}

function HomeMetric({ icon, label, value, onClick }: {
  icon: ReactNode; label: string; value: string | number | null; onClick?: () => void;
}) {
  const content = <>
    <span className="workspace-home__icon" aria-hidden="true">{icon}</span>
    <span><strong>{typeof value === 'number' ? numberFormat.format(value) : value ?? '—'}</strong><small>{label}</small></span>
  </>;
  return onClick
    ? <button className="workspace-home__metric" type="button" onClick={onClick}>{content}</button>
    : <div className="workspace-home__metric">{content}</div>;
}

export function WorkspaceHome({ board, lists, csrfToken, username, unreadCount, onInbox, onBoard, onOpenTask, onTaskChange, onTaskCompletion, widgets, widgetLayout, onWidgetLayoutChange, readOnly = false, restoreLabel = 'Отменить удаление', onRestoreSpace }: {
  board: Board;
  lists: List[];
  csrfToken: string;
  username: string;
  unreadCount: number;
  onInbox: () => void;
  onBoard: () => void;
  onOpenTask: (boardId: number, taskId: number) => void;
  onTaskChange: () => Promise<void>;
  onTaskCompletion?: (taskId: number, completed: boolean) => void;
  widgets: HomeWidgetCards;
  widgetLayout: HomeWidgetLayout;
  onWidgetLayoutChange: (layout: HomeWidgetLayout) => void;
  readOnly?: boolean;
  restoreLabel?: string;
  onRestoreSpace?: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<string | null>();
  const [calendarStart, setCalendarStart] = useState<Date | null>(null);
  const [leavingMonth, setLeavingMonth] = useState<{ page: CalendarPage; direction: 'next' | 'previous' } | null>(null);
  const [snapshot, setSnapshot] = useState<{ month: string; data: WorkspaceHomeData } | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [pendingTask, setPendingTask] = useState<number | null>(null);
  const [taskError, setTaskError] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickList, setQuickList] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState('');
  const quickForm = useRef<HTMLFormElement>(null);
  const quickInput = useRef<HTMLInputElement>(null);
  const quickButton = useRef<HTMLButtonElement>(null);
  const addTaskButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  const start = calendarStart ?? currentMonth;
  const month = dateKey(start);
  const isCurrentMonth = month === dateKey(currentMonth);
  const monday = weekStart(now);
  const currentWeek = dateKey(monday);
  const today = dateKey(now);
  const activeDay = selectedDay === undefined ? today : selectedDay;

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getWorkspaceHome(board.id, month, currentWeek, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setSnapshot({ month, data });
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      });
    return () => controller.abort();
  }, [board.id, month, currentWeek, revision]);

  function showMonth(next: Date, selectToday = false) {
    const nextMonth = dateKey(next);
    if (nextMonth !== month) {
      setLeavingMonth(window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? null : { page: calendarPage, direction: nextMonth > month ? 'next' : 'previous' });
      setCalendarStart(nextMonth === dateKey(currentMonth) ? null : next);
    }
    setSelectedDay(selectToday ? undefined : null);
  }

  function stepMonth(offset: number) {
    showMonth(new Date(start.getFullYear(), start.getMonth() + offset, 1, 12));
  }

  function openQuickEntry() {
    setQuickOpen(true);
    requestAnimationFrame(() => {
      quickForm.current?.scrollIntoView({ block: 'nearest' });
      quickInput.current?.focus({ preventScroll: true });
    });
  }

  function closeQuickEntry() {
    setQuickOpen(false);
    setQuickError('');
    quickButton.current?.focus();
  }

  const listId = lists.some(list => String(list.id) === quickList) ? quickList : String(lists[0]?.id ?? '');

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!listId || !quickTitle.trim() || quickBusy) return;
    setQuickBusy(true);
    setQuickError('');
    try {
      await updateWorkspace({ action: 'create_task', list_id: Number(listId), title: quickTitle.trim() }, csrfToken);
      setQuickTitle('');
      closeQuickEntry();
      setRevision(value => value + 1);
      void onTaskChange();
    } catch (reason) {
      setQuickError((reason as Error).message);
    } finally {
      setQuickBusy(false);
    }
  }

  async function completeTask(task: HomeTask) {
    if (pendingTask !== null) return;
    setPendingTask(task.id);
    setTaskError('');
    try {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const animation = reducedMotion ? Promise.resolve() : new Promise(resolve => window.setTimeout(resolve, 320));
      await Promise.all([updateWorkspace({ action: 'toggle_task', task_id: task.id, is_completed: true }, csrfToken), animation]);
      onTaskCompletion?.(task.id, true);
      setSnapshot(current => current && ({ ...current, data: completeRecentTask(current.data, task.id) }));
      setRevision(value => value + 1);
      void onTaskChange();
    } catch (reason) {
      setTaskError((reason as Error).message);
    } finally {
      setPendingTask(null);
    }
  }

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const emoji = hour < 12 ? '🌅' : hour < 18 ? '☀️' : '🌙';
  const data = snapshot?.data;
  const completing = data?.recent_tasks.find(task => task.id === pendingTask);
  const completedCount = data && data.week_completed_count + Number(completing?.counts_for_week ?? false);
  const allTasksDone = data?.recent_tasks.length === 0;
  const firstName = data ? data.first_name.trim() || username.replace(/^@/, '') : '';
  const percent = completedCount === undefined ? null
    : data?.week_planned_count ? Math.round(completedCount * 100 / data.week_planned_count) : 0;
  const percentText = percent === null ? '—' : `${percent}%`;
  const days = calendarDays(start.getFullYear(), start.getMonth(), true);
  const events = snapshot?.month === month ? snapshot.data.events : undefined;
  const eventsByDay = new Map<string, WorkspaceHomeData['events']>();
  for (const event of events ?? []) {
    if (event.id === pendingTask) continue;
    const day = eventsByDay.get(event.date);
    if (day) day.push(event);
    else eventsByDay.set(event.date, [event]);
  }
  const calendarPage: CalendarPage = { month, days, events: eventsByDay, selectedDay: activeDay };
  const dayEvents = activeDay ? eventsByDay.get(activeDay) : undefined;
  const activeHoliday = activeDay ? federalHoliday(activeDay) : undefined;

  function renderMonth(page: CalendarPage, leaving = false) {
    return (
      <div className={`workspace-home__month${leaving ? ' is-leaving' : ''}`} key={page.month}
        role={leaving ? undefined : 'group'} aria-label={leaving ? undefined : 'Дни месяца'}
        inert={leaving} aria-hidden={leaving || undefined}
        onAnimationEnd={leaving ? () => setLeavingMonth(null) : undefined}>
        {page.days.map(key => {
          if (!key) return null;
          const date = new Date(`${key}T12:00:00`);
          const dayTasks = page.events.get(key)?.slice(0, 5) ?? [];
          const adjacent = key.slice(0, 7) !== page.month.slice(0, 7);
          const holiday = federalHoliday(key);
          const weekend = date.getDay() === 0 || date.getDay() === 6;
          return <button type="button" key={key} className={`${adjacent ? 'is-adjacent' : ''}${holiday || weekend ? ' is-weekend' : ''}`}
            aria-label={`${calendarDate.format(date)}${holiday ? ', праздник' : ''}${dayTasks.length ? ', есть события' : ''}`}
            aria-pressed={key === page.selectedDay} aria-current={key === today ? 'date' : undefined} onClick={() => setSelectedDay(key)}>
            <span>{date.getDate()}</span>
            <span aria-hidden="true" className="workspace-home__calendar-preview">
              {dayTasks.length > 0 && <span className="workspace-home__calendar-dots">
                {dayTasks.map(event => (
                  <i key={`${event.id}:${event.is_deadline}`} className="workspace-home__event-dot" data-list-theme={event.list_theme} />
                ))}
              </span>}
            </span>
          </button>;
        })}
      </div>
    );
  }

  const cards: HomeWidgetCards = {
    ...widgets,
    tasks: (
      <section className="workspace-home__panel workspace-home__recent-tasks" aria-labelledby="home-recent-tasks">
        <header><h2 id="home-recent-tasks"><ListIcon />Мои задачи</h2></header>
        <ul className="workspace-home__rows">
          {data?.recent_tasks.map(task => (
            <li key={task.id} className={`workspace-home__row task-list-card__task${task.id === pendingTask ? ' is-completing is-completed' : ''}`}>
              <span className="task-list-card__task-control">
                <input type="checkbox" aria-label={task.title} checked={task.id === pendingTask}
                  disabled={pendingTask !== null} onChange={event => {
                    if (event.currentTarget.matches(':focus-visible')) addTaskButton.current?.focus({ preventScroll: true });
                    void completeTask(task);
                  }} />
                <span className="task-list-card__task-mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" /></svg></span>
              </span>
              <span className="workspace-home__row-text"><span className="task-list-card__task-title">{task.title}</span><small>{task.list_name}</small></span>
              <time dateTime={task.created_at}>{shortDate.format(new Date(task.created_at))}</time>
            </li>
          ))}
        </ul>
        {allTasksDone && <div className="workspace-home__done" role="status">
          <strong>Задач больше нет</strong>
          <p>Вы все сделали!</p>
        </div>}
        {taskError && <p className="workspace-home__empty" role="alert">{taskError}</p>}
        <button type="button" className="workspace-home__add" ref={addTaskButton} onClick={openQuickEntry}><PlusIcon />Добавить задачу</button>
      </section>
    ),
    documents: (
      <section className="workspace-home__panel workspace-home__documents" aria-labelledby="home-documents">
        <header><h2 id="home-documents"><NoteIcon />Недавние элементы</h2></header>
        <p className="workspace-home__empty">У вас пока нет элементов</p>
      </section>
    ),
    calendar: (
      <section className="workspace-home__panel workspace-home__calendar" aria-labelledby="home-calendar">
        <header>
          <h2 id="home-calendar">
            <button className="workspace-home__calendar-today" type="button" disabled={isCurrentMonth}
              title={isCurrentMonth ? undefined : 'Вернуться к текущему месяцу'} onClick={() => showMonth(currentMonth, true)}>
              <time dateTime={today}>{calendarDate.format(now)}, {calendarWeekday.format(now)}</time>
            </button>
          </h2>
          <div className="workspace-home__calendar-nav">
            <button type="button" className="list-option-button workspace-home__previous" aria-label="Предыдущий месяц" onClick={() => stepMonth(-1)} disabled={start.getFullYear() === 1900 && start.getMonth() === 0}><SidebarIcon name="chevron" /></button>
            <span>{calendarMonth.format(start).replace(/ г\.$/, '')}</span>
            <button type="button" className="list-option-button workspace-home__next" aria-label="Следующий месяц" onClick={() => stepMonth(1)} disabled={start.getFullYear() === 9998 && start.getMonth() === 11}><SidebarIcon name="chevron" /></button>
          </div>
        </header>
        <div className="workspace-home__weekdays" aria-hidden="true">
          {weekdays.map((day, index) => <small key={day} className={index >= 5 ? 'is-weekend' : undefined}>{day}</small>)}
        </div>
        <div className="workspace-home__month-window" data-direction={leavingMonth?.direction}>
          {leavingMonth && renderMonth(leavingMonth.page, true)}
          {renderMonth(calendarPage)}
        </div>
        <div className="workspace-home__agenda" aria-live="polite">
          {(activeHoliday || dayEvents?.length) ? <ul className="workspace-home__rows">
            {activeHoliday && <li>
              <div className="workspace-home__agenda-event is-holiday">
                <i className="workspace-home__event-dot" aria-hidden="true" />
                <span className="workspace-home__agenda-title">
                  <span title={activeHoliday}>{activeHoliday}</span>
                  <small className="workspace-home__agenda-board">Федеральный праздник</small>
                </span>
                <small>Весь день</small>
              </div>
            </li>}
            {dayEvents?.map(event => (
              <li key={`${event.id}:${event.is_deadline}`}>
                <button className="workspace-home__agenda-event" type="button" onClick={() => onOpenTask(event.board_id, event.id)}>
                  <i className="workspace-home__event-dot" data-list-theme={event.list_theme} aria-hidden="true" />
                  <span className="workspace-home__row-text">
                    <span className="workspace-home__agenda-title">
                      <span title={event.title}>{event.title}</span>
                      <small className="workspace-home__agenda-board" title={event.board_name}>{event.board_name}</small>
                    </span>
                    {event.description.trim() && <small className="workspace-home__agenda-description">{event.description}</small>}
                  </span>
                  {event.time ? <time dateTime={event.time}>{event.time.slice(0, 5)}</time>
                    : <small>{event.is_deadline ? 'Срок' : 'Весь день'}</small>}
                </button>
              </li>
            ))}
          </ul> : activeDay && <p className="workspace-home__empty">{events ? (activeDay === today ? 'На сегодня событий нет' : 'На этот день нет событий') : !error ? 'Загружаем календарь…' : 'Календарь недоступен'}</p>}
        </div>
      </section>
    ),
    productivity: (
      <section className="workspace-home__panel workspace-home__productivity-panel" aria-labelledby="home-productivity">
        <header><h2 id="home-productivity"><SidebarIcon name="activity" />Продуктивность</h2></header>
        <div className="workspace-home__productivity" aria-live="polite">
          <div className="workspace-home__ring">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="43" />
              <circle cx="50" cy="50" r="43" pathLength="100" strokeDasharray={`${percent ?? 0} 100`} opacity={percent ? 1 : 0} />
            </svg>
            <strong>{percentText}</strong>
          </div>
          <div><strong>{data?.week_planned_count ?? '—'}</strong><small>Запланировано</small></div>
          <div><strong>{completedCount ?? '—'}</strong><small>Выполнено за неделю</small></div>
        </div>
      </section>
    ),
  };

  return (
    <section className="workspace-home" aria-labelledby="workspace-home-title">
      <header className="workspace-page-heading workspace-home__intro">
        <h1 id="workspace-home-title" className="workspace-page-heading__title"><span>{firstName ? `${greeting}, ${firstName}` : greeting}</span><span className="workspace-home__greeting-emoji">{emoji}</span></h1>
        {readOnly ? <button type="button" className="list-creator__submit workspace-page-heading__action workspace-page-heading__action--quick workspace-home__quick-toggle"
          onClick={onRestoreSpace}>{restoreLabel}</button> : <button ref={quickButton} type="button" className="list-creator__submit workspace-page-heading__action workspace-page-heading__action--quick workspace-home__quick-toggle"
          aria-expanded={quickOpen} aria-controls={quickOpen ? 'home-quick-entry' : undefined}
          onClick={quickOpen ? closeQuickEntry : openQuickEntry}><PlusIcon />Быстрая запись</button>}
        <p>Давайте приступим к ежедневным делам</p>
      </header>

      {!readOnly && quickOpen && <form ref={quickForm} id="home-quick-entry" className="workspace-home__quick" onSubmit={createTask} onKeyDown={event => {
        if (event.key === 'Escape' && !quickBusy) closeQuickEntry();
      }}>
        {lists.length ? <>
          <label><span>Новая задача</span><input ref={quickInput} type="text" required maxLength={240} value={quickTitle} onChange={event => setQuickTitle(event.target.value)} /></label>
          <label><span>Список · {board.name}</span><select value={listId} onChange={event => setQuickList(event.target.value)}>
            {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select></label>
          <button className="list-creator__submit" type="submit" disabled={quickBusy || !quickTitle.trim()}>{quickBusy ? uiText.feedback.saving : uiText.actions.create}</button>
        </> : <><p>На доске «{board.name}» пока нет списков.</p><button type="button" className="list-option-button" onClick={onBoard}>Перейти к доске</button></>}
        {quickError && <p role="alert">{quickError}</p>}
      </form>}

      {error && <div className="workspace-home__error" role="alert" inert={readOnly}>
        <p>{error}</p>
        <button className="list-option-button" type="button" onClick={() => setRevision(value => value + 1)}>Повторить</button>
      </div>}

      <div className="workspace-home__metrics" aria-label="Сводка" inert={readOnly}>
        <HomeMetric icon={<ListIcon />} value={data ? data.task_count - Number(Boolean(completing)) : null} label="Всего задач" />
        <HomeMetric icon={<SidebarIcon name="inbox" />} value={unreadCount} label="Во входящих" onClick={onInbox} />
        <HomeMetric icon={<SidebarIcon name="calendar" />} value={completedCount ?? null} label="Выполнено на этой неделе" />
        <HomeMetric icon={<SidebarIcon name="activity" />} value={percentText} label="Продуктивность за неделю" />
      </div>

      <HomeWidgetGrid cards={cards} layout={widgetLayout} onChange={onWidgetLayoutChange} readOnly={readOnly} />
    </section>
  );
}
