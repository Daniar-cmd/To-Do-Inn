import { useState } from 'react';
import { StarIcon } from '../ui/icons.tsx';
import { ListCardCompleted, ListCardCreated, ListCardIntro } from './ListCardContent.tsx';
import { TaskBadges } from './TaskBadges.tsx';
import type { List, Task } from './types.ts';

function ArchivedTask({ task }: { task: Task }) {
  const annotation = Array.from(task.description?.replace(/\s+/g, ' ').trim() ?? '');
  const place = task.location && (task.scheduled_time ? `${task.location} · ${task.scheduled_time.slice(0, 5)}` : task.location);

  return <li>
    <div className={`task-list-card__task${task.is_completed ? ' is-completed' : ''}`}>
      {task.is_important && <span className="task-list-card__task-important" aria-label="Важная задача" title="Важная задача"><StarIcon /></span>}
      <span className="task-list-card__task-control">
        <input type="checkbox" checked={task.is_completed} disabled aria-label={task.title} />
        <span className="task-list-card__task-mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" /></svg></span>
      </span>
      <div className="task-list-card__task-content">
        <div className="task-list-card__task-line">
          <span className="task-list-card__task-title">{task.title}</span>{' '}
          <TaskBadges flag={task.flag} dueDate={task.due_date} deadline={task.deadline} urgency={task.urgency} location={place} />
        </div>
        {annotation.length > 0 && <span className="task-list-card__task-description" title={task.description}>
          {annotation.slice(0, 60).join('')}{annotation.length > 60 ? '…' : ''}
        </span>}
      </div>
    </div>
  </li>;
}

export function ArchivedListCard({ list, tasks }: { list: List; tasks: Task[] }) {
  const [expanded, setExpanded] = useState(false);
  const pending = tasks.filter(task => !task.is_completed);
  const completed = tasks.filter(task => task.is_completed);

  return <article className="task-list-card task-list-card--archived" data-theme={list.theme}>
    <header className="task-list-card__header"><ListCardCreated list={list} /></header>
    <ListCardIntro list={list} />
    {pending.length > 0 && <div className="task-list-card__section-label">ЗАДАЧИ</div>}
    <ul className={`task-list-card__tasks${completed.length === 0 ? ' has-no-completed' : ''}`}>
      {pending.map(task => <ArchivedTask key={task.id} task={task} />)}
    </ul>
    {completed.length > 0 && <ListCardCompleted count={completed.length} expanded={expanded} onToggle={() => setExpanded(value => !value)}>
      {completed.map(task => <ArchivedTask key={task.id} task={task} />)}
    </ListCardCompleted>}
  </article>;
}
