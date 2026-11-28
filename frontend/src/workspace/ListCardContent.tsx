import type { ReactNode } from 'react';
import { formatListDueDate } from './listDate.ts';
import type { List } from './types.ts';

function formatListCreatedAt(value: string) {
  if (!value) return '';
  const date = new Date(value);
  const dateText = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric',
  }).format(date);
  const timeText = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
  return `${dateText} ${timeText}`;
}

function completedTasksLabel(count: number) {
  const remainder100 = count % 100;
  const remainder10 = count % 10;
  const noun = remainder100 >= 11 && remainder100 <= 14
    ? 'задач'
    : remainder10 === 1 ? 'задача' : remainder10 >= 2 && remainder10 <= 4 ? 'задачи' : 'задач';

  return `Выполнено ${count} ${noun}`;
}

export function ListCardCreated({ list }: { list: List }) {
  return <div className="task-list-card__created">
    {list.is_important && <span className="task-list-card__important-badge" role="img" aria-label="Важный список">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z" /></svg>
    </span>}
    <time dateTime={list.created_at}>{formatListCreatedAt(list.created_at)}</time>
  </div>;
}

export function ListCardIntro({ list }: { list: List }) {
  return <div className="task-list-card__intro">
    <div className="task-list-card__title-row"><h2>{list.name}</h2></div>
    {(list.flag || list.due_date) && <div className="task-list-card__meta-tags">
      {list.flag && <span className={`task-list-card__flag-tag is-${list.flag.color}`}>{list.flag.name}</span>}
      {list.due_date && <time className="task-list-card__due-date" dateTime={list.due_date}>{formatListDueDate(list.due_date)}</time>}
    </div>}
    {list.description && <p className="task-list-card__description">{list.description}</p>}
  </div>;
}

export function ListCardCompleted({ count, expanded, onToggle, children }: {
  count: number; expanded: boolean; onToggle: () => void; children: ReactNode;
}) {
  return <footer className="task-list-card__completed">
    <button type="button" aria-expanded={expanded} onClick={onToggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 10 5 5 5-5" /></svg>
      <span className="task-list-card__completed-label">{completedTasksLabel(count)}</span>
    </button>
    {expanded && <ul className="task-list-card__tasks is-completed">{children}</ul>}
  </footer>;
}
