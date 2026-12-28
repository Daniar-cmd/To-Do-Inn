import { useEffect, useId, useRef, useState } from 'react';
import { FolderIcon, ListDeleteDialog } from '../ui/index.ts';
import type { Board, HomeCalendarEvent } from './types.ts';

const options = [
  ['deadlines', 'Отображать дедлайны'],
  ['completed', 'Отображать выполненное'],
  ['repeats', 'Отображать повторы'],
] as const;

type Filters = { deadlines: boolean; completed: boolean; repeats: boolean; boardIds: number[] };
const defaults: Filters = { deadlines: true, completed: true, repeats: true, boardIds: [] };

function hasFilters(filters: Filters) {
  return filters.boardIds.length > 0 || options.some(([name]) => !filters[name]);
}

export function readCalendarFilters(key?: string): Filters {
  if (!key) return defaults;
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && options.every(([name]) => typeof value[name] === 'boolean')
      && Array.isArray(value.boardIds) && value.boardIds.every(Number.isSafeInteger)) return value;
  } catch { /* Storage may be unavailable. */ }
  return defaults;
}

export function matchesCalendarFilters(event: HomeCalendarEvent, filters: Filters) {
  return (filters.deadlines || !event.is_deadline)
    && (filters.completed || !event.is_completed)
    && (filters.repeats || (!event.is_repeat && !event.is_projected))
    && (!filters.boardIds.length || filters.boardIds.includes(event.board_id));
}

export function CalendarFilters({ boards, filters, onApply, storageKey }: {
  boards: Pick<Board, 'id' | 'name'>[];
  filters: Filters;
  onApply: (filters: Filters) => void;
  storageKey?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [draft, setDraft] = useState<Filters>();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const open = !!draft;

  useEffect(() => {
    if (!open || confirming) return;
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setDraft(undefined);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open, confirming]);

  function close() {
    setDraft(undefined);
    trigger.current?.focus();
  }

  function apply(action: 'save' | 'install' | 'reset') {
    if (!draft) return;
    setConfirming(false);
    if (action !== 'save' && storageKey) {
      try {
        if (action === 'reset') localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, JSON.stringify(draft));
      } catch {
        setError('Не удалось сохранить правила в браузере.');
        return;
      }
    }
    onApply(action === 'reset' ? defaults : draft);
    close();
  }

  const active = hasFilters(filters);
  const canReset = active || (open && readCalendarFilters(storageKey) !== defaults);
  return <div ref={root} className="calendar-filters" onKeyDown={event => {
    if (event.key === 'Escape' && open && !confirming) {
      event.stopPropagation();
      close();
    }
  }}>
    <button ref={trigger} type="button" className="list-option-button" title="Фильтры" aria-label="Фильтры"
      aria-expanded={open} aria-controls={open ? id : undefined} data-active={active}
      onClick={() => {
        setError('');
        setDraft(open ? undefined : filters);
      }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 5h18l-7 8v5l-4 2v-7z" />
      </svg>
    </button>
    {draft && <div id={id} className="calendar-filters__panel task-list-card__menu" role="group" aria-label="Фильтры календаря">
      {options.map(([name, label]) => <label key={name}>
        <input type="checkbox" checked={draft[name]} onChange={event => setDraft({ ...draft, [name]: event.target.checked })} />
        {label}
      </label>)}
      <details className="workspace-task-board-picker">
        <summary className="list-option-button"><FolderIcon />
          {draft.boardIds.length ? 'Выбрано досок: ' + draft.boardIds.length : 'Все доски'}
        </summary>
        <div className="workspace-task-board-picker__panel task-list-card__menu" role="group" aria-label="Выбор досок">
          <button type="button" aria-pressed={!draft.boardIds.length} onClick={() => setDraft({ ...draft, boardIds: [] })}>Все доски</button>
          {boards.map(board => <label key={board.id}>
            <input type="checkbox" checked={draft.boardIds.includes(board.id)} onChange={event => setDraft({
              ...draft, boardIds: event.target.checked ? [...draft.boardIds, board.id] : draft.boardIds.filter(id => id !== board.id),
            })} />
            <span>{board.name}</span>
          </label>)}
        </div>
      </details>
      {error && <span role="alert">{error}</span>}
      <div className="calendar-filters__actions">
        {canReset && <button type="button" onClick={() => apply('reset')}>Сбросить</button>}
        {hasFilters(draft) && <button type="button" onClick={() => setConfirming(true)}>Установить</button>}
        <button type="button" className="list-creator__submit" onClick={() => apply('save')}>Сохранить</button>
      </div>
    </div>}
    {confirming && <ListDeleteDialog id="calendar-filter-confirmation" title="Установить выбранные фильтры как правила?"
      theme={root.current?.closest<HTMLElement>('.workspace-shell')?.dataset.theme}
      busy={false} confirmLabel="Установить" onClose={() => setConfirming(false)} onConfirm={() => apply('install')}>
      <p>Эти фильтры будут применяться при каждом открытии календаря в этом пространстве.</p>
    </ListDeleteDialog>}
  </div>;
}
