import { useEffect, useRef, useState } from 'react';
import { getWorkspaceTrash, updateWorkspace, type TrashedList } from '../../api.ts';
import { ArchivedListCard } from '../ArchivedListCard.tsx';
import { ListGrid } from '../ListGrid.tsx';
import { ListDeleteDialog } from '../ListDeleteDialog.tsx';

export function WorkspaceTrash({ global = false, boardId, csrfToken, theme, onCleared }: {
  global?: boolean;
  boardId: number; csrfToken: string; theme: string; onCleared: () => void;
}) {
  const [lists, setLists] = useState<TrashedList[] | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [clearError, setClearError] = useState('');
  const [clearing, setClearing] = useState(false);
  const clearPending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getWorkspaceTrash(boardId, controller.signal, global)
      .then(data => { if (!controller.signal.aborted) setLists(data.lists); })
      .catch(reason => { if (!controller.signal.aborted) setError((reason as Error).message); });
    return () => controller.abort();
  }, [boardId, revision, global]);

  async function clearTrash() {
    if (clearPending.current) return;
    clearPending.current = true;
    setClearing(true);
    setClearError('');
    try {
      await updateWorkspace({ action: 'clear_trash', board_id: boardId }, csrfToken);
      setLists([]);
      setConfirm(false);
      onCleared();
    } catch (reason) {
      setClearError((reason as Error).message);
    } finally {
      clearPending.current = false;
      setClearing(false);
    }
  }

  const tasksByList = new Map(lists?.map(item => [item.id, item.tasks]));

  return <section className="workspace-lists workspace-trash" aria-labelledby="workspace-trash-title">
    <header className="workspace-page-heading">
      <h1 id="workspace-trash-title" className="workspace-page-heading__title">Корзина</h1>
      {!global && !!lists?.length && <button type="button" className="list-creator__submit workspace-page-heading__action workspace-trash__clear" onClick={() => {
        setClearError('');
        setConfirm(true);
      }}>Очистить корзину</button>}
    </header>
    {error ? <div className="workspace-trash__status">
      <p role="alert">{error}</p>
      <button type="button" className="list-option-button" onClick={() => setRevision(value => value + 1)}>Повторить</button>
    </div> : !lists ? <p className="workspace-trash__status" role="status">Загружаем корзину…</p>
      : lists.length === 0 ? <p className="workspace-trash__status" role="status">Корзина пуста</p>
      : <ListGrid lists={lists.map(item => item.list)} readOnly>
        {list => <ArchivedListCard list={list} tasks={tasksByList.get(list.id) ?? []} />}
      </ListGrid>}

    {confirm && <ListDeleteDialog id="workspace-trash-clear" title="Очистить корзину?" theme={theme}
      busy={clearing} error={clearError} confirmLabel="Очистить" onClose={() => setConfirm(false)} onConfirm={clearTrash}>
      Все списки в корзине и их задачи будут удалены без возможности восстановления.
    </ListDeleteDialog>}
  </section>;
}
