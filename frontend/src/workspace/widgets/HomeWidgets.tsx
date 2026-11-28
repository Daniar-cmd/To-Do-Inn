import { useEffect, useId, useState, type ReactNode } from 'react';
import { FlameIcon, FolderIcon, PlusIcon, StreakFlameIcon, TargetIcon } from '../../ui/index.ts';
import { formatListDueDate, dateKey } from '../listDate.ts';
import type { Board, Task } from '../types.ts';
import { PomodoroControls, PomodoroEmoji, PomodoroSettings } from '../pomodoro/PomodoroControls.tsx';
import type { Pomodoro } from '../pomodoro/usePomodoro.ts';
import { HomeWidgetGrid, type HomeWidgetCards } from './HomeWidgetGrid.tsx';
import { readHomeLayout, type HomeWidgetLayout } from './homeWidgetLayout.ts';
import { recentBoardLimit, weeklyActivity, type BoardTasks, type DailyGoal, type Goal, type WidgetSettings } from './homeWidgetsData.ts';
import { WidgetDialog } from './WidgetDialog.tsx';
import { WidgetNumberField, WidgetSettingsButton } from './WidgetControls.tsx';

type ChangeSettings = (update: (current: WidgetSettings) => WidgetSettings) => void;
type BoardCollection = ReadonlyMap<number, BoardTasks>;
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const pluralDays = new Intl.PluralRules('ru');

function Card({ title, icon, action, children }: { title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return <section className="workspace-home__panel workspace-widget" aria-labelledby={id}>
    <header><h2 id={id}>{icon}{title}</h2>{action}</header>
    {children}
  </section>;
}

function Activity({ settings, onChange, now }: { settings: WidgetSettings; onChange: ChangeSettings; now: Date }) {
  const { dailyGoal, completions } = settings;
  const numberField = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const goalCount = Number(draft);
  const activity = dailyGoal && weeklyActivity(dailyGoal, completions, now);
  function openGoal() { setDraft(dailyGoal ? String(dailyGoal.count) : ''); }
  function saveGoal() {
    const goal: DailyGoal = { count: goalCount, start: dateKey(now) };
    onChange(current => ({ ...current, dailyGoal: current.dailyGoal?.count === goalCount ? current.dailyGoal : goal }));
    setDraft(null);
  }
  const days = activity?.streak ?? 0;
  const daysLabel = pluralDays.select(days) === 'one' ? 'день' : pluralDays.select(days) === 'few' ? 'дня' : 'дней';
  const statusLabels = {
    complete: 'Цель выполнена', frozen: 'Заморозка', missed: 'Цель не выполнена', today: 'Сегодня',
    future: 'Предстоящий день', before: 'До начала цели',
  };
  return <Card title="Серия активности" action={activity &&
    <WidgetSettingsButton label="Изменить дневную цель" onClick={openGoal} />}>
    {activity && dailyGoal ? <div className="workspace-widget__content">
      <strong className="workspace-widget__value">{days} {daysLabel} в серии</strong>
      <small>{activity.todayCount} из {dailyGoal.count} задач сегодня</small>
      <ol className="workspace-widget__week">
        {activity.days.map(({ date, status }, index) => {
          const current = date === dateKey(now);
          const percent = current ? Math.min(100, activity.todayCount * 100 / dailyGoal.count) : 0;
          return <li key={date} data-status={status} data-today={current || undefined} aria-label={`${weekdays[index]} · ${statusLabels[status]}`} title={statusLabels[status]}>
            <small>{weekdays[index]}</small>
            <span className="workspace-widget__day">
              {status === 'complete' && <StreakFlameIcon />}
              {status === 'frozen' && <span className="workspace-widget__frost" aria-hidden="true">❄︎</span>}
              {current && <svg className="workspace-widget__day-ring" viewBox="0 0 36 36" aria-hidden="true">
                <circle className="workspace-widget__day-track" cx="18" cy="18" r="16" />
                <circle className="workspace-widget__day-progress" cx="18" cy="18" r="16" pathLength="100"
                  strokeDasharray={`${percent} 100`} opacity={percent ? 1 : 0} />
              </svg>}
            </span>
          </li>;
        })}
      </ol>
    </div> : <div className="workspace-widget__content">
      <p>Задайте, сколько задач хотите выполнять каждый день.</p>
      <button className="list-option-button workspace-widget__action" type="button" onClick={openGoal}><PlusIcon />Задать цель</button>
    </div>}
    {draft !== null && <WidgetDialog title="Дневная цель" canSave={Number.isInteger(goalCount) && goalCount >= 1 && goalCount <= 999}
      onClose={() => setDraft(null)} onSave={saveGoal}>
      <div className="board-form-dialog__field">
        <label htmlFor={numberField}>Задач в день</label>
        <WidgetNumberField id={numberField} min={1} max={999} value={draft} autoFocus
          increaseLabel="Увеличить число задач" decreaseLabel="Уменьшить число задач" onChange={setDraft} />
      </div>
    </WidgetDialog>}
  </Card>;
}

function PersonalGoals({ boards, data, goals, loading, onChange }: {
  boards: Board[]; data: BoardCollection; goals: Goal[]; loading: boolean; onChange: ChangeSettings;
}) {
  const [draft, setDraft] = useState<{ title: string; listId: number | null } | null>(null);
  const groups = boards.flatMap(board => {
    const lists = data.get(board.id)?.lists;
    return lists?.length ? [{ board, lists }] : [];
  });
  const source = groups.find(group => group.lists.some(list => list.id === draft?.listId));

  function saveGoal() {
    if (!draft?.title.trim() || draft.listId === null || !source) return;
    const goal: Goal = { id: crypto.randomUUID(), title: draft.title.trim(), boardId: source.board.id, listId: draft.listId };
    onChange(current => ({ ...current, goals: [...current.goals, goal] }));
    setDraft(null);
  }

  return <Card title="Личные цели" icon={<TargetIcon />}>
    {goals.length > 0 && <ul className="workspace-widget__items">
      {goals.map(goal => {
        const board = boards.find(item => item.id === goal.boardId);
        const snapshot = data.get(goal.boardId);
        const list = snapshot?.lists.find(item => item.id === goal.listId);
        const available = board && snapshot && (goal.listId === null || list);
        const tasks = available ? snapshot.tasks.filter(task => goal.listId === null || task.list_id === goal.listId) : [];
        const done = tasks.filter(task => task.is_completed).length;
        const percent = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
        const sourceLabel = list?.name ?? board?.name;
        const status = !board || (snapshot && !available) ? 'Источник недоступен'
          : !snapshot ? 'Данные пока не загружены'
          : !tasks.length ? 'Пока нет задач'
          : done === tasks.length ? 'Цель выполнена' : `${done} из ${tasks.length}`;
        return <li key={goal.id} className="workspace-widget__goal">
          <div>
            <strong>{goal.title}</strong>
            <small>{sourceLabel ? `${sourceLabel} · ` : ''}{status}</small>
            {tasks.length > 0 && <div className="workspace-widget__goal-progress">
              <progress max={tasks.length} value={done} aria-label={`Прогресс цели «${goal.title}»`} />
              <small>{percent}%</small>
            </div>}
          </div>
          <button className="list-option-button workspace-widget__icon-button" type="button"
            aria-label={`Удалить цель «${goal.title}»`} onClick={() => onChange(current => ({
              ...current, goals: current.goals.filter(item => item.id !== goal.id),
            }))}>×</button>
        </li>;
      })}
    </ul>}
    <div className="workspace-widget__content">
      {goals.length === 0 && <p>{groups.length ? 'Свяжите цель со списком задач.'
        : loading ? 'Загружаем списки…' : 'Создайте список, чтобы связать с ним цель.'}</p>}
      <button type="button" className="list-option-button workspace-widget__action" disabled={!groups.length}
        onClick={() => setDraft({ title: '', listId: null })}><PlusIcon />Добавить цель</button>
    </div>
    {draft && <WidgetDialog title="Новая цель" canSave={Boolean(draft.title.trim() && source)} onSave={saveGoal} onClose={() => setDraft(null)}>
      <label className="board-form-dialog__field"><span>Название цели</span>
        <input autoFocus required maxLength={80} placeholder="Например, закончить курс по дизайну" value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      <fieldset className="workspace-widget__list-picker">
        <legend>Выберите список</legend>
        <p className="workspace-widget__list-help">Цель выполнится, когда вы закроете все задачи в этом списке.</p>
        <div className="workspace-widget__list-options">
          {groups.map(({ board, lists }) => <div key={board.id} className="workspace-widget__list-group">
            <span>{board.name}</span>
            {lists.map(list => (
              <label key={list.id} className="workspace-widget__list-option">
                <span className="list-theme-swatch" data-list-theme={list.theme} aria-hidden="true" />
                <span>{list.name}</span>
                <input type="radio" name="goal-list" checked={draft.listId === list.id}
                  onChange={() => setDraft({ ...draft, listId: list.id })} />
                <span className="workspace-widget__list-radio" aria-hidden="true" />
              </label>
            ))}
          </div>)}
        </div>
      </fieldset>
    </WidgetDialog>}
  </Card>;
}

function UpcomingDeadlines({ boards, data, now, loading, error, onRetry, onOpenTask }: {
  boards: Board[]; data: BoardCollection; now: Date; loading: boolean; error: boolean; onRetry: () => void;
  onOpenTask: (boardId: number, taskId: number) => void;
}) {
  const today = dateKey(now);
  const deadlines = boards.flatMap(board => (data.get(board.id)?.tasks ?? [])
    .filter((task): task is Task & { deadline: string } => !task.is_completed && task.deadline !== null && task.deadline >= today)
    .map(task => ({ board, task })))
    .sort((a, b) => a.task.deadline.localeCompare(b.task.deadline)
      || (a.task.scheduled_time ?? '24:00').localeCompare(b.task.scheduled_time ?? '24:00') || a.task.id - b.task.id)
    .slice(0, 5);

  return <Card title="Ближайшие дедлайны" icon={<FlameIcon />}>
    {deadlines.length > 0 && <ul className="workspace-widget__items">
      {deadlines.map(({ board, task }) => <li key={task.id}>
        <button type="button" className="workspace-widget__row" onClick={() => onOpenTask(board.id, task.id)}>
          <span><strong>{task.title}</strong><small>{board.name}</small></span>
          <time dateTime={task.deadline}>{formatListDueDate(task.deadline, now)}</time>
        </button>
      </li>)}
    </ul>}
    {loading && <p className="workspace-widget__status" role="status">Загружаем доски…</p>}
    {error && <div className="workspace-widget__content">
      <p role="status">Часть досок недоступна.</p>
      <button type="button" className="list-option-button workspace-widget__action" onClick={onRetry}>Повторить</button>
    </div>}
    {!loading && !error && deadlines.length === 0 && <p className="workspace-widget__status">Ближайших дедлайнов нет</p>}
  </Card>;
}

function RecentBoards({ boards, recentBoardIds, onOpenBoard }: {
  boards: Board[]; recentBoardIds: number[]; onOpenBoard: (boardId: number) => void;
}) {
  const recent = [
    ...recentBoardIds.flatMap(id => boards.filter(board => board.id === id)),
    ...boards.filter(board => !recentBoardIds.includes(board.id)),
  ].slice(0, recentBoardLimit);
  return <Card title="Недавние доски" icon={<FolderIcon />}>
    {recent.length ? <ul className="workspace-widget__recent">
      {recent.map(board => {
        const description = board.description?.trim();
        return <li key={board.id}>
          <button type="button" className="workspace-widget__board" onClick={() => onOpenBoard(board.id)}>
            <span title={board.name}>{board.name}</span>
            {description && <small title={description}>{description}</small>}
          </button>
        </li>;
      })}
    </ul> : <p className="workspace-widget__status">Здесь появятся доски, которые вы открывали</p>}
  </Card>;
}

export function HomeWidgets({ settings, pomodoro, boards, data, now, loading = false, error = false, onChange, onRetry, onOpenBoard, onOpenTask, renderLayout }: {
  settings: WidgetSettings; pomodoro: Pomodoro; boards: Board[]; data: BoardCollection; now: Date; loading?: boolean; error?: boolean;
  onChange: ChangeSettings; onRetry: () => void; onOpenBoard: (id: number) => void; onOpenTask: (boardId: number, taskId: number) => void;
  renderLayout?: (cards: HomeWidgetCards, layout: HomeWidgetLayout, onLayoutChange: (layout: HomeWidgetLayout) => void) => ReactNode;
}) {
  const cards: HomeWidgetCards = {
    activity: <Activity settings={settings} onChange={onChange} now={now} />,
    timer: <Card title="Таймер продуктивности" icon={<PomodoroEmoji />} action={<PomodoroSettings timer={pomodoro} />}>
      <PomodoroControls timer={pomodoro} />
    </Card>,
    goals: <PersonalGoals boards={boards} data={data} goals={settings.goals} loading={loading} onChange={onChange} />,
    deadlines: <UpcomingDeadlines boards={boards} data={data} now={now} loading={loading} error={error} onRetry={onRetry} onOpenTask={onOpenTask} />,
    boards: <RecentBoards boards={boards} recentBoardIds={settings.recentBoardIds} onOpenBoard={onOpenBoard} />,
  };
  const layout = readHomeLayout(settings.layout);
  const changeLayout = (next: HomeWidgetLayout) => onChange(current => ({ ...current, layout: next }));

  return renderLayout ? renderLayout(cards, layout, changeLayout) : (
    <section className="workspace-home workspace-home--widget-preview" aria-label="Виджеты рабочего пространства">
      <HomeWidgetGrid cards={cards} layout={layout} onChange={changeLayout} />
    </section>
  );
}
