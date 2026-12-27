import React, { useEffect, useRef, useState } from 'react';
import { deleteTaskList, updateWorkspace } from '../api.ts';
import { CardDragGripIcon, FlagIcon, PlusIcon, StarIcon } from '../ui/icons.tsx';
import { listThemes } from '../ui/text.ts';
import { ListDeleteDialog } from './ListDeleteDialog.tsx';
import { ListTask } from './ListTask.tsx';
import { ListCardCompleted, ListCardCreated, ListCardIntro } from './ListCardContent.tsx';
import { CardActionMenu } from './CardActionMenu.tsx';
import { CardSettingsDialog } from './CardSettingsDialog.tsx';
import { CardSettingsActions } from './CardSettingsActions.tsx';
import { useTaskComposer } from './useTaskComposer.tsx';
import type { Board, Flag, List, Task } from './types.ts';

export function ListCard({ list, tasks, flags, boards = [], lists = [], csrfToken, onChange, onDeleted, onFlagCreated, onTogglePin, onMove, onTaskCompletion, dragHandle, isFullscreen = false, archived = false }: {
  list: List; tasks: Task[]; flags: Flag[]; boards?: Board[]; lists?: List[]; csrfToken: string;
  onChange: () => Promise<unknown> | void; onDeleted: (list: List, unavailable?: boolean) => void;
  onFlagCreated: (flag: Flag) => void; onTogglePin: (list: List, pinned: boolean) => Promise<unknown> | void;
  onMove?: (list: List, boardId: number) => Promise<unknown> | void;
  onTaskCompletion?: (taskId: number, completed: boolean) => void;
  dragHandle?: { disabled: boolean; locked: boolean; onPointerDown: React.PointerEventHandler<HTMLElement>; onOpen: React.MouseEventHandler<HTMLElement> };
  isFullscreen?: boolean;
  archived?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [taskDeleteTarget, setTaskDeleteTarget] = useState<Task | null>(null);
  const [deletingTask, setDeletingTask] = useState(false);
  const [taskDeleteError, setTaskDeleteError] = useState('');
  const [animatingTasks, setAnimatingTasks] = useState(() => new Set<number>());
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description || '');
  const [cardTheme, setCardTheme] = useState(list.theme);
  const [important, setImportant] = useState(list.is_important);
  const [flagId, setFlagId] = useState<number | string>(list.flag?.id || '');
  const [newFlagName, setNewFlagName] = useState('');
  const [creatingFlag, setCreatingFlag] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState<{ id: number; message: string; attempt: number }>();
  useEffect(() => {
    if (!warning) return;
    const timeout = window.setTimeout(() => setWarning(undefined), 3000);
    return () => window.clearTimeout(timeout);
  }, [warning]);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const deletingRef = useRef(false);
  const deletingTaskRef = useRef(false);
  const pendingToggles = useRef(new Set<number>());
  const savingDetailsRef = useRef(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const taskIds = new Set(tasks.map(task => String(task.id)));
  const childrenByParent = new Map<string, Task[]>();
  for (const task of tasks) if (task.parent_task_id) {
    const key = String(task.parent_task_id);
    childrenByParent.set(key, [...(childrenByParent.get(key) ?? []), task]);
  }
  const groupedTasks = tasks.filter(task => !task.parent_task_id || !taskIds.has(String(task.parent_task_id)))
    .flatMap(task => [task, ...(childrenByParent.get(String(task.id)) ?? [])]);
  const pending = groupedTasks.filter((task) => !task.is_completed);
  const completed = groupedTasks.filter((task) => task.is_completed);
  const taskMoveTargets = lists.filter(item => String(item.board_id) === String(list.board_id) && String(item.id) !== String(list.id));
  const { taskName, setTaskName, addingTask, taskEntryOpen, setTaskEntryOpen,
    taskTriggerRef, taskInlineComposerRef, addTask, taskComposer, openForEdit, openForSubtask } = useTaskComposer({
    list, flags, csrfToken, onChange, onFlagCreated, isFullscreen, archived, anchorRef: articleRef, error, setError,
  });

  useEffect(() => {
    if (editing) return;
    setName(list.name);
    setDescription(list.description || '');
    setCardTheme(list.theme);
    setImportant(list.is_important);
    setFlagId(list.flag?.id || '');
    setNewFlagName('');
  }, [editing, list.name, list.description, list.theme, list.is_important, list.flag?.id]);

  useEffect(() => {
    if (!editing || !descriptionRef.current) return;
    descriptionRef.current.style.height = 'auto';
    descriptionRef.current.style.height = `${descriptionRef.current.scrollHeight}px`;
  }, [editing, description]);

  async function toggleTask(task: Task) {
    if (pendingToggles.current.has(task.id)) return;
    const warn = (message: string) => setWarning(previous => ({
      id: task.id, message, attempt: (previous?.attempt ?? 0) + 1,
    }));
    if (!task.is_completed && childrenByParent.get(String(task.id))?.some(child => !child.is_completed)) {
      warn('Сначала выполните все подзадачи.');
      return;
    }
    setWarning(undefined);
    setError('');
    pendingToggles.current.add(task.id);
    const isCompleting = !task.is_completed;
    if (isCompleting) {
      setAnimatingTasks((current) => new Set(current).add(task.id));
    }
    try {
      await updateWorkspace({ action: 'toggle_task', task_id: task.id, is_completed: isCompleting }, csrfToken);
      onTaskCompletion?.(task.id, isCompleting);
      if (isCompleting) await new Promise((resolve) => window.setTimeout(resolve, 320));
      await onChange();
    } catch (err) {
      warn((err as Error).message);
    } finally {
      pendingToggles.current.delete(task.id);
      if (isCompleting) setAnimatingTasks((current) => {
        const next = new Set(current);
        next.delete(task.id);
        return next;
      });
    }
  }

  async function reorderTask(taskId: number, targetTaskId: number) {
    try {
      await updateWorkspace({ action: 'reorder_task', task_id: taskId, target_task_id: targetTaskId }, csrfToken);
      await onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveDetails(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingDetailsRef.current) return;
    savingDetailsRef.current = true;
    setSavingDetails(true);
    setError('');
    try {
      const saved = await updateWorkspace({ action: 'update_list', list_id: list.id, name, description, theme: cardTheme, flag_id: flagId || null, new_flag_name: newFlagName.trim(), is_important: important }, csrfToken);
      setFlagId(saved.flag?.id || '');
      setNewFlagName('');
      setEditing(false);
      await onChange();
    } catch (err) { setError((err as Error).message); }
    finally { savingDetailsRef.current = false; setSavingDetails(false); }
  }

  async function createFlag(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    const trimmedName = newFlagName.trim();
    if (!trimmedName) return;
    const details = event.currentTarget.closest('details');
    setCreatingFlag(true);
    setError('');
    try {
      const { flag } = await updateWorkspace({ action: 'create_flag', board_id: list.board_id, name: trimmedName }, csrfToken);
      onFlagCreated(flag);
      setFlagId(flag.id);
      setNewFlagName('');
      details!.open = false;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingFlag(false);
    }
  }

  async function handleDeleteList() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setError('');
    try {
      await deleteTaskList(list.id, csrfToken);
      setConfirmingDelete(false);
      onDeleted(list);
      await onChange();
    } catch (err) {
      if ((err as { status?: number; isApiError?: boolean }).status === 404 && (err as { status?: number; isApiError?: boolean }).isApiError) {
        setConfirmingDelete(false);
        onDeleted(list, true);
        await onChange();
      } else {
        setError((err as Error).message);
      }
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  async function handleDeleteTask() {
    if (!taskDeleteTarget || deletingTaskRef.current) return;
    deletingTaskRef.current = true;
    setDeletingTask(true);
    setTaskDeleteError('');
    try {
      await updateWorkspace({ action: 'delete_task', task_id: taskDeleteTarget.id, menu_delete: true }, csrfToken);
      setTaskDeleteTarget(null);
      await onChange();
    } catch (err) {
      setTaskDeleteError((err as Error).message);
    } finally {
      deletingTaskRef.current = false;
      setDeletingTask(false);
    }
  }

  return <>
  <article ref={articleRef} className={`task-list-card${editing ? ' is-editing' : ''}${list.is_pinned ? ' is-pinned' : ''}`} data-theme={editing ? cardTheme : list.theme}>
    <header className="task-list-card__header">
      {dragHandle && !editing && <button className={`task-list-card__drag-handle${list.is_pinned ? ' is-disabled' : ''}`} type="button" aria-label={list.is_pinned ? 'Список закреплён' : `Переместить список «${list.name}»`} title={list.is_pinned ? 'Сначала открепите список' : 'Перетащить список'} disabled={dragHandle.disabled} aria-disabled={list.is_pinned} onPointerDown={dragHandle.onPointerDown} onDragStart={(event) => event.preventDefault()}><CardDragGripIcon /></button>}
      <ListCardCreated list={list} />
      <div className="task-list-card__actions">
      {dragHandle?.onOpen && <button className="task-list-card__open-button" type="button" aria-label={`Открыть список «${list.name}»`} title="Открыть список" onClick={dragHandle.onOpen}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/><path d="M8 8h8v8H8z"/></svg>
      </button>}
      <CardActionMenu kind="со списком" pinned={list.is_pinned} boards={boards} boardId={list.board_id} articleRef={articleRef}
        locked={dragHandle?.locked} disabled={savingDetails} onSettings={() => setEditing(true)}
        onPin={pinned => onTogglePin(list, pinned)} onMove={onMove ? boardId => onMove(list, boardId) : undefined}
        onDuplicate={archived ? undefined : async () => { await updateWorkspace({ action: 'duplicate_list', list_id: list.id }, csrfToken); await onChange(); }}
        onDelete={() => setConfirmingDelete(true)} onError={setError} />
      </div>
    </header>
       <ListCardIntro list={list} />
          {!archived && <div className={`task-list-card__composer-anchor${taskEntryOpen && isFullscreen ? ' is-expanded' : ''}`}>
            <form className="task-list-card__add" onSubmit={addTask}><input ref={taskTriggerRef} aria-label="Добавить новую задачу" placeholder="Добавить новую задачу" maxLength={240} value={taskName} disabled={addingTask} onClick={() => setTaskEntryOpen(true)} onChange={(event) => { setTaskName(event.target.value); if (event.target.value) setTaskEntryOpen(true); }} /><button type="submit" aria-label="Добавить задачу" disabled={addingTask}>Добавить</button></form>
            {isFullscreen && <div ref={taskInlineComposerRef} className={`task-list-card__inline-composer${taskEntryOpen ? ' is-open' : ''}`} />}
         </div>}
       {pending.length > 0 && <div className="task-list-card__section-label">ЗАДАЧИ</div>}
        <ul data-list-id={list.id} data-board-id={list.board_id} className={`task-list-card__tasks${completed.length === 0 ? ' has-no-completed' : ''}`}>{pending.map((task) => <ListTask warning={warning?.id === task.id ? warning : undefined} onEdit={item => openForEdit(item, list.board_id)} onAddSubtask={openForSubtask} boardId={list.board_id} moveTargets={taskMoveTargets} readOnly={archived} key={task.id} task={task} csrfToken={csrfToken} onToggle={toggleTask} onChange={onChange} onReorder={reorderTask} onDelete={() => { setTaskDeleteTarget(task); setTaskDeleteError(''); }} animating={animatingTasks.has(task.id)} nativeDrag={!dragHandle || isFullscreen} isFullscreen={isFullscreen} />)}</ul>
       {completed.length > 0 && <ListCardCompleted count={completed.length} expanded={showDone} onToggle={() => setShowDone(value => !value)}>
         {completed.map((task) => <ListTask warning={warning?.id === task.id ? warning : undefined} onEdit={item => openForEdit(item, list.board_id)} onAddSubtask={openForSubtask} boardId={list.board_id} moveTargets={taskMoveTargets} readOnly={archived} key={task.id} task={task} csrfToken={csrfToken} onToggle={toggleTask} onChange={onChange} onReorder={reorderTask} onDelete={() => { setTaskDeleteTarget(task); setTaskDeleteError(''); }} animating={false} nativeDrag={!dragHandle || isFullscreen} isFullscreen={isFullscreen} />)}
       </ListCardCompleted>}
      {error && <p role="alert" className="task-list-card__error">{error}</p>}
  </article>
  {editing && <CardSettingsDialog title="Настройки списка" busy={savingDetails} onClose={() => setEditing(false)}>
    <form onSubmit={saveDetails} className="task-list-card__edit">
      <label className="task-list-card__field"><span>Название</span><input className="task-list-card__title-input" aria-label="Название списка" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="task-list-card__field"><span>Описание</span><textarea ref={descriptionRef} aria-label="Описание списка" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="task-list-card__edit-toolbar">
        <button className={`list-option-button${important ? ' is-selected' : ''}`} type="button" aria-pressed={important} aria-label="Важный список" onClick={() => setImportant(value => !value)}><StarIcon /></button>
        <div className="list-theme-picker" role="group" aria-label="Цвет темы списка">{listThemes.map(([value, label]) => <button className={`list-theme-swatch${cardTheme === value ? ' is-selected' : ''}`} type="button" data-list-theme={value} aria-label={label} aria-pressed={cardTheme === value} key={value} onClick={() => setCardTheme(value)} />)}</div>
        <CardSettingsActions boards={boards} boardId={list.board_id} disabled={savingDetails}
          onDelete={() => { setEditing(false); setConfirmingDelete(true); }}
          onMove={onMove ? async boardId => { await onMove(list, boardId); setEditing(false); } : undefined}
          onError={setError} />
      </div>
      <div className="task-list-card__field"><span>Флаг</span><details className="flag-picker task-list-card__flag-picker"><summary className="list-option-button" aria-label="Изменить флаг списка"><FlagIcon color={newFlagName.trim() ? 'blue' : flags.find((item) => String(item.id) === String(flagId))?.color} /><span>{newFlagName ? 'Новый флаг' : flags.find((item) => String(item.id) === String(flagId))?.name || 'Без флага'}</span><svg className="task-list-card__flag-chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m7 10 5 5 5-5" /></svg></summary><div className="flag-picker__panel"><p className="flag-picker__title">Выберите флаг</p><button className={`flag-picker__choice${!flagId && !newFlagName ? ' is-selected' : ''}`} type="button" onClick={(event) => { setFlagId(''); setNewFlagName(''); event.currentTarget.closest('details')!.open = false; }}><span className="flag-picker__empty-icon" aria-hidden="true" />Без флага</button>{flags.map((flag) => <button className={`flag-picker__choice${String(flagId) === String(flag.id) && !newFlagName ? ' is-selected' : ''}`} type="button" key={flag.id} onClick={(event) => { setFlagId(flag.id); setNewFlagName(''); event.currentTarget.closest('details')!.open = false; }}><FlagIcon color={flag.color} /><span>{flag.name}</span></button>)}<label className="flag-picker__custom-label" htmlFor={`edit-flag-name-${list.id}`}>Или создайте новый</label><div className="flag-picker__create-row"><input className="flag-picker__custom-input" id={`edit-flag-name-${list.id}`} type="text" maxLength={40} placeholder="Название флага" value={newFlagName} onChange={(event) => { setNewFlagName(event.target.value); setFlagId(''); }} />{newFlagName.trim() && <button className="flag-picker__create-button" type="button" aria-label="Создать флаг" title="Создать флаг" disabled={creatingFlag} onClick={createFlag}><PlusIcon /></button>}</div></div></details></div>
      {error && <p className="task-list-card__error" role="alert">{error}</p>}
      <div className="task-list-card__edit-actions"><button type="button" className="task-list-card__cancel" disabled={savingDetails} onClick={() => setEditing(false)}>Отмена</button><button type="submit" disabled={savingDetails}>{savingDetails ? 'Сохраняем…' : 'Сохранить'}</button></div>
    </form>
  </CardSettingsDialog>}
  {taskComposer}
  {confirmingDelete && <ListDeleteDialog id={`delete-list-title-${list.id}`} title="Переместить список в корзину?" error={error} busy={deleting} confirmLabel="Удалить" onClose={() => setConfirmingDelete(false)} onConfirm={handleDeleteList} theme={articleRef.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme}>
    Список и его задачи будут храниться в корзине до её очистки.
  </ListDeleteDialog>}
  {taskDeleteTarget && <ListDeleteDialog id={`delete-task-title-${taskDeleteTarget.id}`} title="Удалить задачу?" error={taskDeleteError} busy={deletingTask} confirmLabel="Удалить задачу" onClose={() => setTaskDeleteTarget(null)} onConfirm={handleDeleteTask} theme={articleRef.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme}>
    {tasks.some(task => task.parent_task_id === taskDeleteTarget.id) && <p>Подзадачи тоже будут удалены.</p>}
    «{taskDeleteTarget.title}» будет удалена без возможности восстановления. Удалённые задачи не учитываются в продуктивности и общем количестве выполненных задач.
  </ListDeleteDialog>}
  </>;
}
