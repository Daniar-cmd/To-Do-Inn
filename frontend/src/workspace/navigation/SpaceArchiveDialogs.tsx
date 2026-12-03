import { useState } from 'react';
import type { Board, PersonalSpace } from '../types.ts';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { boardSpaceKey, personalSpaceKey } from './personalSpaces.ts';
import { SidebarIcon } from './icons.tsx';

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
function showDate(value?: string | null) { return value ? dateFormat.format(new Date(value)) : '—'; }

export function ArchiveSpaceDialog({ space, onClose, onArchive }: {
  space: PersonalSpace; onClose: () => void; onArchive: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await onArchive(reason.trim()); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <WidgetDialog className="workspace-space-archive" title="Архивировать пространство" canSave busy={busy}
    saveLabel="Архивировать" onClose={onClose} onSave={() => void submit()}>
    <p>Пространство «{space.name}» и его содержимое останутся доступны для просмотра. В любое время его можно восстановить.</p>
    <label className="board-form-dialog__field"><span>Причина <small>необязательно</small></span>
      <textarea autoFocus maxLength={240} placeholder="Например: завершили проект" value={reason}
        onChange={event => setReason(event.target.value)} /></label>
    {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
  </WidgetDialog>;
}

export function ArchivedSpaceDialog({ space, onClose, onRestore }: {
  space: PersonalSpace; onClose: () => void; onRestore: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <WidgetDialog className="workspace-space-archive" title="Пространство в архиве" canSave busy={busy}
    saveLabel="Восстановить" onClose={onClose} onSave={() => {
      setBusy(true); setError('');
      void onRestore().catch(failure => setError((failure as Error).message)).finally(() => setBusy(false));
    }}>
    <p>«{space.name}» доступно только для просмотра.</p>
    {space.archived_at && <p>В архиве с {showDate(space.archived_at)}.</p>}
    {space.archive_reason && <p>Причина: {space.archive_reason}</p>}
    {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
  </WidgetDialog>;
}

export function SpaceArchiveListDialog({ spaces, boards, onClose, onOpen, onRestore }: {
  spaces: PersonalSpace[]; boards: Board[]; onClose: () => void;
  onOpen: (boardId: number) => void; onRestore: (id: number) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  return <WidgetDialog className="workspace-space-archive-list" title="Архив пространств" canSave={false}
    showActions={false} onClose={onClose} onSave={() => {}}>
    <div className="workspace-space-archive-list__items">
      {spaces.map(space => {
        const firstBoard = boards.find(board => boardSpaceKey(board) === personalSpaceKey(space));
        return <div className="workspace-space-archive-list__item" key={space.id}>
          <button type="button" className="workspace-space-archive-list__open" disabled={!firstBoard}
            onClick={() => firstBoard && onOpen(firstBoard.id)}>
            <SidebarIcon name="archive" />
            <span className="workspace-space-archive-list__details"><strong>{space.name}</strong>
              <small>Создано: {showDate(space.created_at)} · В архиве с {showDate(space.archived_at)}</small>
              {space.archive_reason && <small className="workspace-space-archive-list__reason">{space.archive_reason}</small>}
            </span>
          </button>
          <button className="workspace-space-archive-list__restore" type="button"
            aria-label={`Восстановить пространство «${space.name}»`} title="Восстановить пространство"
            disabled={busyId !== null || space.id === null}
            onClick={() => {
              if (space.id === null) return;
              setBusyId(space.id); setError('');
              void onRestore(space.id).catch(failure => setError((failure as Error).message)).finally(() => setBusyId(null));
            }}><SidebarIcon name="restore" /></button>
        </div>;
      })}
    </div>
    {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
  </WidgetDialog>;
}
