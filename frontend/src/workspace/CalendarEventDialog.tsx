import { useRef, useState } from 'react';
import { updateWorkspace } from '../api.ts';
import { ListDeleteDialog } from './ListDeleteDialog.tsx';
import type { HomeCalendarEvent } from './types.ts';

export function CalendarEventDialog({ entry, csrfToken, theme, onClose, onChange }: {
  entry: HomeCalendarEvent;
  csrfToken: string;
  theme?: string;
  onClose: () => void;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function remove() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await updateWorkspace({ action: 'delete_task', task_id: entry.id, calendar_delete: true }, csrfToken);
      onClose();
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось удалить задачу.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ListDeleteDialog id="calendar-delete-task" title="Удалить задачу?"
    error={error} busy={busy} confirmLabel="Удалить задачу" onClose={onClose} onConfirm={remove} theme={theme}>
    «{entry.title}» будет удалена без возможности восстановления.
  </ListDeleteDialog>;
}
