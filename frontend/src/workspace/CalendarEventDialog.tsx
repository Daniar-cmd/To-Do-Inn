import { useRef, useState, type FormEvent } from 'react';
import { updateWorkspace } from '../api.ts';
import { uiText } from '../ui/index.ts';
import { CardSettingsDialog } from './CardSettingsDialog.tsx';
import { ListDeleteDialog } from './ListDeleteDialog.tsx';
import { dateKey } from './listDate.ts';
import type { HomeCalendarEvent } from './types.ts';

export function CalendarEventDialog({ entry, action, csrfToken, theme, onClose, onChange }: {
  entry: HomeCalendarEvent;
  action: 'edit' | 'delete';
  csrfToken: string;
  theme?: string;
  onClose: () => void;
  onChange: () => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [description, setDescription] = useState(entry.description);
  const [date, setDate] = useState(entry.date);
  const [time, setTime] = useState(entry.time?.slice(0, 5) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (pending.current) return;
    if (action === 'edit' && date !== entry.date && date < dateKey(new Date())) {
      setError('Выберите дату не раньше сегодняшнего дня.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await updateWorkspace(action === 'delete' ? { action: 'delete_task', task_id: entry.id, calendar_delete: true } : {
        action: 'update_task', task_id: entry.id, title: title.trim(),
        ...(description !== entry.description ? { description: description.trim() } : {}),
        ...(date !== entry.date ? { calendar_date: date, calendar_deadline: entry.is_deadline } : {}),
        ...(entry.time && time !== entry.time.slice(0, 5) ? { scheduled_time: time || null } : {}),
      }, csrfToken);
      onClose();
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить изменения.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (action === 'delete') return <ListDeleteDialog id="calendar-delete-task" title="Удалить задачу?"
    error={error} busy={busy} confirmLabel="Удалить задачу" onClose={onClose} onConfirm={() => submit()} theme={theme}>
    «{entry.title}» будет удалена без возможности восстановления.
  </ListDeleteDialog>;

  return <CardSettingsDialog title="Редактировать задачу" busy={busy} onClose={onClose}>
    <form className="task-list-card__edit" onSubmit={submit}>
      <label className="task-list-card__field"><span>Название</span>
        <input required autoFocus maxLength={240} value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="task-list-card__field"><span>Аннотация</span>
        <textarea maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      <label className="task-list-card__field"><span>{entry.is_deadline ? 'Дедлайн' : 'Дата'}</span>
        <input required type="date" value={date} onChange={event => setDate(event.target.value)} />
      </label>
      {!entry.is_deadline && entry.time && <label className="task-list-card__field"><span>Время</span>
        <input type="time" value={time} onChange={event => setTime(event.target.value)} />
      </label>}
      {error && <p className="task-list-card__error" role="alert">{error}</p>}
      <div className="task-list-card__edit-actions">
        <button type="button" className="task-list-card__cancel" disabled={busy} onClick={onClose}>{uiText.actions.cancel}</button>
        <button type="submit" disabled={busy || !title.trim() || !date}>{busy ? uiText.feedback.saving : uiText.actions.save}</button>
      </div>
    </form>
  </CardSettingsDialog>;
}
