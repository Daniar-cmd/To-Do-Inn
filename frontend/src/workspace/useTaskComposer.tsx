import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { updateWorkspace } from '../api.ts';
import { AnnotationIcon, FlagIcon, LocationIcon, PlusIcon, StarIcon } from '../ui/icons.tsx';
import { taskUrgencyLevels, uiText } from '../ui/text.ts';
import { ListDatePicker } from './ListDatePicker.tsx';
import { TaskTimePicker } from './TaskTimePicker.tsx';
import { isTaskDurationValid } from './taskTime.ts';
import { TaskBadges } from './TaskBadges.tsx';
import type { Flag, List, Task } from './types.ts';

export function useTaskComposer({
  list, flags, csrfToken, onChange, onFlagCreated, anchorRef, error, setError, destination, inboxBoardId, returnFocusRef,
  isFullscreen = false, archived = false,
}: {
  list: List | undefined;
  flags: Flag[];
  csrfToken: string;
  onChange: (boardId: number) => void | Promise<unknown>;
  onFlagCreated: (flag: Flag) => void;
  anchorRef: RefObject<HTMLElement | null>;
  error: string;
  setError: (message: string) => void;
  destination?: (disabled: boolean) => ReactNode;
  inboxBoardId?: number;
  returnFocusRef?: RefObject<HTMLElement | null>;
  isFullscreen?: boolean;
  archived?: boolean;
}) {
  const composerId = list?.id ?? 'calendar';
  const [parentId, setParentId] = useState<number>();
  const [editing, setEditing] = useState<{ task: Task; boardId: number }>();
  const [taskName, setTaskName] = useState('');
  const isSubtask = parentId !== undefined || Boolean(editing?.task.parent_task_id);
  const [calendarDay, setCalendarDay] = useState<string | null>(null);
  const [taskDescription, setTaskDescription] = useState('');
  const [taskImportant, setTaskImportant] = useState(false);
  const [taskUrgency, setTaskUrgency] = useState(0);
  const [taskUrgencyOpen, setTaskUrgencyOpen] = useState(false);
  const [taskFlagId, setTaskFlagId] = useState<number | string>('');
  const [taskNewFlagName, setTaskNewFlagName] = useState('');
  const [taskDueDate, setTaskDueDate] = useState<string | null>(null);
  const [taskLocation, setTaskLocation] = useState('');
  const [taskTime, setTaskTime] = useState('');
  const [taskDuration, setTaskDuration] = useState('');
  const [taskTimeOpen, setTaskTimeOpen] = useState(false);
  const [taskDeadline, setTaskDeadline] = useState<string | null>(null);
  const [taskRepeat, setTaskRepeat] = useState<string | null>(null);
  const [taskLocationOpen, setTaskLocationOpen] = useState(false);
  const [taskDescriptionOpen, setTaskDescriptionOpen] = useState(false);
  const [taskMoreOptionsOpen, setTaskMoreOptionsOpen] = useState(false);
  const [taskFlagOpen, setTaskFlagOpen] = useState(false);
  const [taskDateOpen, setTaskDateOpen] = useState(false);
  const addingTaskRef = useRef(false);
  const [addingTask, setAddingTask] = useState(false);
  const [taskEntryOpen, setTaskEntryOpen] = useState(false);
  const taskEntryRef = useRef<HTMLInputElement | null>(null);
  const taskTriggerRef = useRef<HTMLInputElement | null>(null);
  const taskInlineComposerRef = useRef<HTMLDivElement | null>(null);
  const taskOptionsRef = useRef<HTMLDivElement | null>(null);
  const draftFlag = taskNewFlagName.trim()
    ? { name: taskNewFlagName.trim(), color: 'blue' }
    : flags.find((flag) => String(flag.id) === String(taskFlagId))
      ?? (editing?.task.flag?.id === taskFlagId ? editing.task.flag : undefined);

  const hasTaskDate = Boolean(taskDueDate || taskDeadline);
  const validDuration = isTaskDurationValid(taskDuration);

  function clearTime() {
    setTaskTime('');
    setTaskDuration('');
    setTaskTimeOpen(false);
  }

  function resetTaskDraft() {
    clearTime();
    setEditing(undefined);
    setParentId(undefined);
    setTaskName('');
    setTaskDescription('');
    setTaskImportant(false);
    setTaskUrgency(0);
    setTaskUrgencyOpen(false);
    setTaskFlagId('');
    setTaskNewFlagName('');
    setTaskDueDate(null);
    setTaskLocation('');
    setTaskDeadline(null);
    setTaskRepeat(null);
    setTaskLocationOpen(false);
    setTaskDescriptionOpen(false);
    setTaskMoreOptionsOpen(false);
    setTaskFlagOpen(false);
    setTaskDateOpen(false);
  }

  function closeTaskPropertyPopovers(except: string | null = null) {
    const keepOptionsOpen = ['options', 'urgency', 'annotation', 'location', 'flag', 'date', 'time'].includes(except ?? '');
    if (!keepOptionsOpen) setTaskMoreOptionsOpen(false);
    if (except !== 'urgency') setTaskUrgencyOpen(false);
    if (except !== 'location') setTaskLocationOpen(false);
    if (except !== 'flag') setTaskFlagOpen(false);
    if (except !== 'date') setTaskDateOpen(false);
    if (except !== 'time') setTaskTimeOpen(false);
  }

  function toggleTaskOptions() {
    const open = !taskMoreOptionsOpen;
    closeTaskPropertyPopovers(open ? 'options' : null);
    setTaskMoreOptionsOpen(open);
  }

  function closeTaskComposer() {
    if (addingTaskRef.current) return;
    setTaskEntryOpen(false);
    resetTaskDraft();
  }

  useEffect(() => {
    if (!taskEntryOpen) return undefined;
    const body = document.body;
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    const mobileOverlay = !isFullscreen && window.matchMedia('(max-width: 700px)').matches;
    const scrollTop = window.scrollY;
    if (!isFullscreen) {
      body.style.overflow = 'hidden';
      if (mobileOverlay) {
        body.style.position = 'fixed';
        body.style.top = `-${scrollTop}px`;
        body.style.left = '0';
        body.style.right = '0';
        body.style.width = '100%';
      }
    }
    taskEntryRef.current?.focus({ preventScroll: true });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !addingTaskRef.current) {
        event.preventDefault();
        closeTaskComposer();
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      if (!isFullscreen) {
        Object.assign(body.style, previous);
        if (mobileOverlay) window.scrollTo(0, scrollTop);
      }
      const trigger = returnFocusRef?.current ?? taskTriggerRef.current;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [taskEntryOpen, isFullscreen, returnFocusRef]);

  useEffect(() => {
    if (!taskMoreOptionsOpen && !taskFlagOpen && !taskDateOpen && !taskTimeOpen) return undefined;
    function closeTaskOptions(event: PointerEvent) {
      if (taskOptionsRef.current?.contains(event.target as Node)) return;
      closeTaskPropertyPopovers();
    }
    document.addEventListener('pointerdown', closeTaskOptions);
    return () => document.removeEventListener('pointerdown', closeTaskOptions);
  }, [taskMoreOptionsOpen, taskFlagOpen, taskDateOpen, taskTimeOpen]);

  const targetBoardId = editing?.boardId ?? list?.board_id ?? inboxBoardId;
  const availableFlags = flags.filter(flag => !flag.board_id || flag.board_id === targetBoardId);
  useEffect(() => {
    if (taskFlagId && flags.some(flag => flag.id === taskFlagId && flag.board_id && flag.board_id !== targetBoardId)) {
      setTaskFlagId('');
    }
  }, [flags, targetBoardId, taskFlagId]);

  async function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (targetBoardId === undefined || !taskName.trim() || !validDuration || addingTaskRef.current) return;
    addingTaskRef.current = true;
    setAddingTask(true);
    try {
      const result = await updateWorkspace({
        ...(editing ? { action: 'update_task', task_id: editing.task.id, edit_properties: true }
          : { action: 'create_task', ...(list ? { list_id: list.id, parent_task_id: parentId } : { inbox_board_id: inboxBoardId, inbox_calendar_day: calendarDay }) }),
        title: taskName.trim(),
        description: taskDescription.trim(), is_important: taskImportant, urgency: taskUrgency,
        flag_id: taskFlagId || null, new_flag_name: taskNewFlagName.trim(), due_date: taskDueDate,
        location: taskLocation.trim() || null, deadline: taskDeadline, repeat_interval: taskRepeat,
        scheduled_time: (hasTaskDate || editing && taskLocation.trim()) && taskTime ? taskTime : null,
        duration_minutes: hasTaskDate && taskTime && taskDuration ? Number(taskDuration) : null,
      }, csrfToken);
      if (result.task?.flag) onFlagCreated({ ...result.task.flag, board_id: targetBoardId });
      resetTaskDraft();
      setTaskEntryOpen(false);
      await onChange(targetBoardId);
    } catch (err) { setError((err as Error).message); }
    finally { addingTaskRef.current = false; setAddingTask(false); }
  }


  function openForDate(day: string | null, schedule?: { start: string; duration: number }) {
    setError('');
    resetTaskDraft();
    setTaskDueDate(day);
    setCalendarDay(day);
    if (schedule) {
      setTaskTime(schedule.start);
      setTaskDuration(String(schedule.duration));
    }
    setTaskEntryOpen(true);
  }

  function openForSubtask(parent: Task) {
    setError('');
    resetTaskDraft();
    setParentId(parent.id);
    setTaskEntryOpen(true);
  }

  function openForEdit(task: Task, boardId: number) {
    setError('');
    resetTaskDraft();
    setEditing({ task, boardId });
    setTaskName(task.title);
    setTaskDescription(task.description);
    setTaskImportant(task.is_important);
    setTaskUrgency(task.urgency);
    setTaskFlagId(task.flag?.id ?? '');
    setTaskDueDate(task.due_date);
    setTaskDeadline(task.deadline);
    setTaskLocation(task.location ?? '');
    setTaskRepeat(task.repeat_interval ?? null);
    setTaskTime(task.scheduled_time?.slice(0, 5) ?? '');
    setTaskDuration(task.duration_minutes?.toString() ?? '');
    setTaskDescriptionOpen(!!task.description && !task.parent_task_id);
    setTaskEntryOpen(true);
  }

  const submitLabel = editing
    ? addingTask ? uiText.feedback.saving : uiText.actions.save
    : addingTask ? 'Добавляем…' : 'Добавить';

  const taskComposer = !archived && taskEntryOpen && createPortal(<div className={isFullscreen ? 'task-create-overlay is-inline' : 'workspace-shell task-create-overlay'} data-theme={anchorRef.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme || 'light'} onMouseDown={(event) => {
    if (event.target === event.currentTarget) closeTaskComposer();
  }}>
    <form className={`task-create-dialog${isFullscreen ? ' task-create-dialog--inline' : ''}`} role="dialog" aria-modal={isFullscreen ? undefined : true} aria-label={editing ? "Редактировать задачу" : isSubtask ? "Добавить подзадачу" : "Добавить новую задачу"} onSubmit={addTask} onKeyDown={(event) => {
      if (event.key === 'Tab') {
        if (isFullscreen) return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
          .filter((control) => control.getClientRects().length > 0
            && (!control.closest('details:not([open])') || control.tagName === 'SUMMARY'));
        const index = controls.indexOf(document.activeElement as HTMLElement);
        if (event.shiftKey && index === 0) { event.preventDefault(); controls.at(-1)?.focus(); }
        else if (!event.shiftKey && index === controls.length - 1) { event.preventDefault(); controls[0]?.focus(); }
      }
    }}>
      {!isFullscreen && <h2 className="task-create-dialog__mobile-title">{editing ? "Редактировать задачу" : isSubtask ? "Новая подзадача" : "Новая задача"}</h2>}
      <div className="task-create-dialog__name-row">
        <button className="task-create-close" type="button" aria-label="Закрыть создание задачи" title="Закрыть" disabled={addingTask} onClick={closeTaskComposer}><PlusIcon /></button>
         <div className="task-create-dialog__inline-field">
            <span className="task-create-dialog__input-wrap"><span className="task-create-dialog__input-measure" aria-hidden="true">{taskName ? `${taskName} ` : 'Что нужно сделать?'}</span><input ref={taskEntryRef} aria-label="Название новой задачи" placeholder="Что нужно сделать?" enterKeyHint="done" maxLength={240} value={taskName} disabled={addingTask} onChange={(event) => setTaskName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent?.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} /></span>
           <TaskBadges flag={draftFlag} dueDate={taskDueDate} deadline={taskDeadline} urgency={taskUrgency} location={taskLocation.trim()} time={taskTime} />
         </div>
         <button className="task-create-dialog__submit" type="submit" aria-label={editing ? uiText.actions.save : "Добавить задачу"} disabled={addingTask || !taskName.trim() || !validDuration || !(editing || list || inboxBoardId)}><span className="task-create-dialog__submit-label">{submitLabel}</span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L19 7" /></svg></button>
      </div>
      <div ref={taskOptionsRef} className="task-create-dialog__options">
         {taskDescriptionOpen && <div id={`task-annotation-${composerId}`} className="task-create-dialog__description"><textarea rows={2} aria-label="Текст аннотации" maxLength={2000} placeholder="Напишите аннотацию" value={taskDescription} onChange={(event) => setTaskDescription(event.target.value)} /></div>}
          <div className={`list-creator__toolbar task-create-toolbar${taskMoreOptionsOpen ? ' is-more-open' : ''}`}>
          <button className={`list-option-button task-create-important-button${taskImportant ? ' is-selected' : ''}`} type="button" aria-label={taskImportant ? uiText.task.removeImportant : uiText.task.markImportant} title="Важная задача" aria-pressed={taskImportant} onClick={() => setTaskImportant((value) => !value)}>
            <StarIcon />
          </button>
          {!isSubtask && <>
          <button className="list-option-button list-creator__more task-create-more-button" type="button" aria-label={taskMoreOptionsOpen ? uiText.task.hideOptions : uiText.task.showOptions} aria-expanded={taskMoreOptionsOpen} aria-controls={`task-options-${composerId}`} onPointerDown={(event) => {
            if (event.button === 0) toggleTaskOptions();
          }} onClick={(event) => {
            // Pointer presses already toggle on down; keyboard/assistive clicks toggle here.
            if (!event || event.detail === 0) toggleTaskOptions();
          }}><PlusIcon /></button>
           <div id={`task-options-${composerId}`} className={`list-creator__extra-row task-create-menu${taskUrgencyOpen ? ' is-urgency-open' : ''}`} inert={!taskMoreOptionsOpen} aria-hidden={!taskMoreOptionsOpen} onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (taskUrgencyOpen) {
              setTaskUrgencyOpen(false);
              taskOptionsRef.current?.querySelector<HTMLElement>('.task-urgency-picker')?.focus();
            } else if (taskLocationOpen) {
              closeTaskPropertyPopovers('options');
              taskOptionsRef.current?.querySelector<HTMLElement>('[aria-label="Локация"]')?.focus();
            } else {
              setTaskMoreOptionsOpen(false);
              taskOptionsRef.current?.querySelector<HTMLElement>('.task-create-more-button')?.focus();
            }
          }}>
            {!isSubtask && <div className="task-create-menu__main">
              <div className="task-create-property">
               <button className={`list-option-button task-create-property-button task-urgency-picker${taskUrgency ? ` is-selected is-level-${taskUrgency}` : ''}`} type="button" aria-label={uiText.task.chooseUrgency} title={uiText.task.urgency} aria-pressed={taskUrgency > 0} aria-expanded={taskUrgencyOpen} aria-controls={`task-urgency-${composerId}`} onClick={() => {
                const open = !taskUrgencyOpen;
                closeTaskPropertyPopovers(open ? 'urgency' : 'options');
                setTaskUrgencyOpen(open);
              }}><span className="task-urgency-picker__mark">{taskUrgencyLevels[taskUrgency - 1]?.mark || '!'}</span><span>Срочность</span><svg className="task-urgency-picker__chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg></button>
              {taskUrgencyOpen && <div id={`task-urgency-${composerId}`} className="task-urgency-picker__panel" role="group" aria-label="Уровень срочности">
                {taskUrgencyLevels.map((level) => <button className={`flag-picker__choice task-urgency-picker__choice is-level-${level.value}${taskUrgency === level.value ? ' is-selected' : ''}`} type="button" key={level.value} aria-pressed={taskUrgency === level.value} onClick={() => { setTaskUrgency((current) => current === level.value ? 0 : level.value); setTaskUrgencyOpen(false); taskOptionsRef.current?.querySelector<HTMLElement>('.task-urgency-picker')?.focus(); }}><span className="task-urgency-picker__mark">{level.mark}</span><span>{level.label}</span></button>)}
            </div>}
              </div>
                <button className={`list-option-button task-create-property-button task-create-menu__toggle${taskDescriptionOpen ? ' is-open' : ''}${taskDescription.trim() ? ' is-selected' : ''}`} type="button" aria-label="Аннотация" title="Аннотация" aria-expanded={taskDescriptionOpen} aria-controls={`task-annotation-${composerId}`} onClick={() => {
                const open = !taskDescriptionOpen;
                closeTaskPropertyPopovers(open ? 'annotation' : 'options');
                setTaskDescriptionOpen(open);
              }}><span className="task-create-menu__icon"><AnnotationIcon /></span><span>Аннотация</span></button>
              <div className="task-create-property">
                <button className={`list-option-button task-create-property-button task-create-menu__toggle${taskLocationOpen ? ' is-open' : ''}${taskLocation.trim() ? ' is-selected' : ''}`} type="button" aria-label="Локация" title="Локация" aria-expanded={taskLocationOpen} aria-controls={`task-location-${composerId}`} onClick={() => {
                const open = !taskLocationOpen;
                closeTaskPropertyPopovers(open ? 'location' : 'options');
                setTaskLocationOpen(open);
              }}><span className="task-create-menu__icon"><LocationIcon /></span><span className="task-create-menu__label">Локация</span><svg className="task-create-menu__chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg></button>
              {taskLocationOpen && <div id={`task-location-${composerId}`} className="task-create-menu__field"><input aria-label="Указать локацию" maxLength={160} placeholder="Введите локацию" value={taskLocation} onChange={(event) => setTaskLocation(event.target.value)} /></div>}
              </div>
            </div>}
          </div>
          </>}
           <div className={`flag-picker${taskFlagOpen ? ' is-open' : ''}`} onKeyDown={(event) => {
             if (event.key !== 'Escape' || !taskFlagOpen) return;
             event.preventDefault();
             event.stopPropagation();
             setTaskFlagOpen(false);
             event.currentTarget.querySelector<HTMLElement>('.task-create-property-button')?.focus();
           }}>
             <button className={`list-option-button task-create-property-button${taskFlagId || taskNewFlagName.trim() ? ' is-selected' : ''}`} type="button" aria-label="Назначить флаг задаче" title={draftFlag?.name || 'Флаг задачи'} aria-expanded={taskFlagOpen} aria-controls={`task-flags-${composerId}`} onClick={() => {
               closeTaskPropertyPopovers('flag');
               setTaskFlagOpen((open) => !open);
             }}><FlagIcon color={draftFlag?.color} /><span className="flag-picker__selected-label">{draftFlag?.name || 'Флаг'}</span></button>
             <div id={`task-flags-${composerId}`} className="flag-picker__panel" hidden={!taskFlagOpen}>
              <p className="flag-picker__title">Выберите флаг</p>
               <button className={`flag-picker__choice${!taskFlagId && !taskNewFlagName ? ' is-selected' : ''}`} type="button" aria-pressed={!taskFlagId && !taskNewFlagName} onClick={() => { setTaskFlagId(''); setTaskNewFlagName(''); setTaskFlagOpen(false); }}>Без флага</button>
               <div className="flag-picker__existing">{availableFlags.map((flag) => <button className={`flag-picker__choice${String(taskFlagId) === String(flag.id) && !taskNewFlagName ? ' is-selected' : ''}`} type="button" key={flag.id} aria-pressed={String(taskFlagId) === String(flag.id) && !taskNewFlagName} onClick={() => { setTaskFlagId(flag.id); setTaskNewFlagName(''); setTaskFlagOpen(false); }}><FlagIcon color={flag.color} /><span>{flag.name}</span></button>)}</div>
               {availableFlags.length === 0 && <p className="task-create-flag-empty">Флагов пока нет — создайте первый ниже.</p>}
              <label className="flag-picker__custom-label" htmlFor={`task-flag-name-${composerId}`}>Или создайте свой</label>
               <div className="flag-picker__create-row"><input className="flag-picker__custom-input" id={`task-flag-name-${composerId}`} maxLength={40} placeholder="Название флага" value={taskNewFlagName} onChange={(event) => { setTaskNewFlagName(event.target.value); setTaskFlagId(''); }} /></div>
            </div>
           </div>
          <div className="list-creator__date"><ListDatePicker value={taskDueDate} open={taskDateOpen} onOpenChange={(open: boolean) => {
            if (open) closeTaskPropertyPopovers('date');
            setTaskDateOpen(open);
           }} onChange={date => {
             setTaskDueDate(date);
             if (date) setTaskDeadline(null);
             else if (!taskDeadline) clearTime();
           }} deadline={taskDeadline} onDeadlineChange={date => {
             setTaskDeadline(date);
             if (date) setTaskDueDate(null);
             else if (!taskDueDate) clearTime();
           }} repeat={taskRepeat} onRepeatChange={isSubtask ? undefined : setTaskRepeat} label="Дата" /></div>
          {hasTaskDate && <TaskTimePicker time={taskTime} duration={taskDuration} disabled={addingTask}
            open={taskTimeOpen} onOpen={open => {
              if (open) closeTaskPropertyPopovers('time');
              setTaskTimeOpen(open);
            }} onTime={setTaskTime} onDuration={setTaskDuration} />}
          {!editing && destination && <div className="task-create-property" onPointerDown={() => closeTaskPropertyPopovers('options')}>{destination(addingTask)}</div>}
         </div>
      </div>
    </form>
    {error && <p className="task-create-error" role="alert">{error}</p>}
  </div>, isFullscreen ? taskInlineComposerRef.current || document.body : anchorRef.current?.closest('.workspace-shell') ?? document.body);

  return { taskName, setTaskName, addingTask, taskEntryOpen, setTaskEntryOpen,
    taskTriggerRef, taskInlineComposerRef, addTask, taskComposer, openForDate, openForEdit, openForSubtask };
}
