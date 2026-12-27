import React, { useEffect, useRef, useState } from 'react';
import { getWorkspace, updateWorkspace } from '../api.ts';
import { CloseIcon, AnnotationIcon, PlusIcon, StarIcon } from '../ui/icons.tsx';
import { ListDeleteDialog } from './ListDeleteDialog.tsx';
import { TaskBadges } from './TaskBadges.tsx';
import { SidebarIcon } from './navigation/icons.tsx';
import type { List, Task } from './types.ts';

export function ListTask({ task, boardId, csrfToken, onToggle, onChange, onReorder, onDelete, onEdit, onAddSubtask, warning, moveTargets = [], readOnly = false, animating, nativeDrag = false, isFullscreen = false }: {
  task: Task; csrfToken: string;
  boardId?: number;
  warning?: { message: string; attempt: number };
  onEdit?: (task: Task) => void;
  onAddSubtask?: (parent: Task) => void;
  onToggle: (task: Task) => void; onChange: () => Promise<unknown> | void;
  onReorder?: (taskId: number, beforeId: number) => void;
  onDelete?: React.MouseEventHandler<HTMLButtonElement>; animating?: boolean;
  moveTargets?: List[]; readOnly?: boolean;
  nativeDrag?: boolean; isFullscreen?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [error, setError] = useState('');
  const [dropTarget, setDropTarget] = useState(false);
  const [confirmingRepeatStop, setConfirmingRepeatStop] = useState(false);
  const [stoppingRepeat, setStoppingRepeat] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuUp, setMenuUp] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveLeft, setMoveLeft] = useState(false);
  const [availableTargets, setAvailableTargets] = useState<List[] | null>(null);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const savingTitle = useRef(false);
  const draggedRef = useRef(false);
  const completed = task.is_completed || animating;
  const annotation = task.description?.replace(/\s+/g, ' ').trim();

  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => {
    if (!menuOpen) return;
    function outside(event: PointerEvent) { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false); }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') { setMenuOpen(false); setMoveOpen(false); } }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [menuOpen]);

  async function duplicate() {
    if (busy) return;
    setBusy(true);
    try { await updateWorkspace({ action: 'duplicate_task', task_id: task.id }, csrfToken); setMenuOpen(false); setError(''); await onChange(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function move(targetListId: number) {
    if (busy) return;
    setBusy(true);
    try { await updateWorkspace({ action: 'move_task', task_id: task.id, target_list_id: targetListId }, csrfToken); setMenuOpen(false); setError(''); await onChange(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function toggleMove(event: React.MouseEvent<HTMLButtonElement>) {
    if (moveOpen) { setMoveOpen(false); return; }
    setMoveLeft(event.currentTarget.getBoundingClientRect().right + 194 > window.innerWidth);
    setMoveOpen(true);
    if (boardId == null) return;
    setLoadingTargets(true);
    try {
      const workspace = await getWorkspace(boardId);
      setAvailableTargets(workspace.lists.filter((item: List) => String(item.board_id) === String(boardId) && String(item.id) !== String(task.list_id)));
    } catch (err) { setError((err as Error).message); }
    finally { setLoadingTargets(false); }
  }

  function cancelTitle() {
    setEditing(false);
    setTitle(task.title);
  }

  async function saveTitle() {
    if (savingTitle.current) return;
    const nextTitle = title.trim();
    setEditing(false);
    if (!nextTitle || nextTitle === task.title) {
      setTitle(task.title);
      return;
    }
    savingTitle.current = true;
    try {
      await updateWorkspace({ action: 'update_task', task_id: task.id, title: nextTitle }, csrfToken);
      setError('');
      await onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      savingTitle.current = false;
    }
  }

  async function stopRepeat() {
    if (stoppingRepeat) return;
    setStoppingRepeat(true);
    try {
      await updateWorkspace({ action: 'stop_task_repeat', task_id: task.id }, csrfToken);
      setError('');
      setConfirmingRepeatStop(false);
      await onChange();
    } catch (err) { setError((err as Error).message); }
    finally { setStoppingRepeat(false); }
  }

  return <li data-task-id={task.id} data-task-child={task.parent_task_id ? 'true' : undefined} tabIndex={-1} className={`${dropTarget ? 'is-drop-target ' : ''}${nativeDrag && draggedRef.current ? 'is-dragging' : ''}`} onDragOver={nativeDrag ? (event) => { if (task.is_completed) return; event.preventDefault(); setDropTarget(true); } : undefined} onDragLeave={nativeDrag ? () => setDropTarget(false) : undefined} onDrop={nativeDrag ? (event) => { event.preventDefault(); setDropTarget(false); if (task.is_completed) return; const draggedId = Number(event.dataTransfer.getData('text/plain')); if (draggedId && draggedId !== task.id) onReorder?.(draggedId, task.id); } : undefined}>
    <div className={`task-list-card__task${completed ? ' is-completed' : ''}${animating ? ' is-completing' : ''}`}>
      {task.is_important && !editing && <span className="task-list-card__task-important" aria-label="Важная задача" title="Важная задача"><StarIcon /></span>}
      <span className="task-list-card__task-control">
        <input type="checkbox" aria-label={`Отметить задачу «${task.title}» выполненной`} checked={task.is_completed || animating} disabled={readOnly} onChange={() => onToggle(task)} />
        {warning && <span key={warning.attempt} role="alert" className="task-list-card__task-warning">
          <span>{warning.message}</span>
        </span>}
        <span className="task-list-card__task-mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m5 10 3.2 3.2L15 6.5" /></svg></span>
      </span>
      <div className="task-list-card__task-content">
        <div className="task-list-card__task-line">
          {editing ? <div className="task-list-card__rename" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) void saveTitle();
          }} onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              cancelTitle();
            }
          }}>
            <input className="task-list-card__task-edit" aria-label="Название задачи" autoFocus maxLength={240}
              value={title} onChange={event => setTitle(event.target.value)} onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
                  event.preventDefault();
                  void saveTitle();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelTitle();
                }
              }} />
            <button type="button" aria-label="Отменить переименование" title="Отменить"
              onMouseDown={event => event.preventDefault()} onClick={cancelTitle}><CloseIcon /></button>
            <button type="button" aria-label="Сохранить название" title="Сохранить" disabled={!title.trim()}
              onMouseDown={event => event.preventDefault()} onClick={saveTitle}>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 10 3.2 3.2L15 6.5" /></svg>
            </button>
          </div> : <span className="task-list-card__task-title" onDoubleClick={() => { if (!completed) { setTitle(task.title); setEditing(true); } }}>{task.title}</span>}{' '}
           {!editing && <TaskBadges flag={task.flag} dueDate={task.due_date} deadline={task.deadline} urgency={task.urgency} location={task.location} time={task.scheduled_time} />}
        </div>
        {annotation && <span className="task-list-card__task-description" title={task.description}>{Array.from(annotation).slice(0, 60).join('')}{Array.from(annotation).length > 60 ? '…' : ''}</span>}
        {isFullscreen && task.repeat_interval && !readOnly && <button className="task-list-card__stop-repeat" type="button" aria-label={`Остановить повторение: ${({ daily: 'ежедневно', weekly: 'еженедельно', monthly: 'ежемесячно', yearly: 'ежегодно' } as Record<string, string>)[task.repeat_interval]}`} title="Новые экземпляры больше не создадутся" onClick={() => setConfirmingRepeatStop(true)}>Повтор {({ daily: 'ежедневно', weekly: 'еженедельно', monthly: 'ежемесячно', yearly: 'ежегодно' } as Record<string, string>)[task.repeat_interval]} · Остановить</button>}
      </div>
      {!editing && !readOnly && <div className="task-list-card__task-actions" ref={menuRef}>
        {!task.parent_task_id && !task.is_completed && <button className="task-list-card__task-add-child"
          type="button" aria-label="Добавить подзадачу" title="Добавить подзадачу"
          onClick={() => { setMenuOpen(false); onAddSubtask?.(task); }}><PlusIcon /></button>}
        <button className="task-list-card__task-menu" type="button" draggable={nativeDrag && !task.parent_task_id && !task.is_completed} aria-label={`Действия задачи «${task.title}»`} aria-expanded={menuOpen} title="Действия задачи; перетащите для сортировки" onClick={(event) => { if (event.currentTarget.dataset.dragged) { delete event.currentTarget.dataset.dragged; return; } if (!draggedRef.current) { setMoveOpen(false); setMenuUp(event.currentTarget.getBoundingClientRect().bottom + 210 > window.innerHeight); setMenuOpen(value => !value); } }} onDragStart={nativeDrag && !task.parent_task_id && !task.is_completed ? (event) => { draggedRef.current = true; event.currentTarget.closest('li')?.classList.add('is-dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(task.id)); } : undefined} onDragEnd={nativeDrag && !task.parent_task_id && !task.is_completed ? (event) => { event.currentTarget.closest('li')?.classList.remove('is-dragging'); window.setTimeout(() => { draggedRef.current = false; }, 0); } : undefined}><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>
        {menuOpen && <div className={`task-list-card__menu task-list-card__task-action-menu${menuUp ? ' is-up' : ''}`} role="group" aria-label={`Действия задачи «${task.title}»`}>
          <button type="button" onClick={() => { setMenuOpen(false); onEdit?.(task); }}><SidebarIcon name="edit" />Редактировать</button>
          <button type="button" onClick={() => { setMenuOpen(false); setTitle(task.title); setEditing(true); }}><AnnotationIcon />Переименовать</button>
          {!task.parent_task_id && <button type="button" disabled={task.is_completed} onClick={() => { setMenuOpen(false); onAddSubtask?.(task); }}><SidebarIcon name="plus" />Добавить подзадачу</button>}
          <button type="button" disabled={busy} onClick={() => void duplicate()}><SidebarIcon name="copy" />Дублировать</button>
          <div className="task-list-card__move-entry"><button type="button" disabled={busy} aria-expanded={moveOpen} onClick={(event) => void toggleMove(event)}><SidebarIcon name="boards" />Переместить<svg className="task-list-card__move-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button>
            {moveOpen && <div className={`task-list-card__move-panel${moveLeft ? ' is-left' : ''}`} role="group" aria-label="Выберите список"><span className="task-list-card__move-heading">В список на этой доске</span><div className="task-list-card__move-options">{loadingTargets && <span className="task-list-card__move-heading">Загружаем списки…</span>}{!loadingTargets && (availableTargets ?? moveTargets).length === 0 && <span className="task-list-card__move-heading">Других списков нет</span>}{!loadingTargets && (availableTargets ?? moveTargets).map(item => <button type="button" key={item.id} disabled={busy} onClick={() => void move(item.id)}><SidebarIcon name="boards" /><span>{item.name}</span></button>)}</div></div>}
          </div>
          <button className="is-danger" type="button" disabled={!onDelete || busy} onClick={(event) => { setMenuOpen(false); onDelete?.(event); }}><SidebarIcon name="trash" />Удалить</button>
        </div>}
      </div>}
    </div>
    {error && <p className="task-list-card__error" role="alert">{error}</p>}
    {confirmingRepeatStop && <ListDeleteDialog id={`stop-repeat-title-${task.id}`} title="Остановить повторение?" error={error} busy={stoppingRepeat} busyLabel="Останавливаем…" confirmLabel="Остановить" onClose={() => { if (!stoppingRepeat) { setConfirmingRepeatStop(false); setError(''); } }} onConfirm={stopRepeat} theme={document.querySelector?.('.workspace-shell')?.getAttribute('data-theme')}>
      Новые экземпляры задачи «{task.title}» больше не будут создаваться. Уже созданные задачи останутся.
    </ListDeleteDialog>}
  </li>;
}
