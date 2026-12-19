import { useEffect, useId, useRef, useState } from 'react';
import { getWorkspace } from '../api.ts';
import { FolderIcon, ListIcon } from '../ui/index.ts';
import { SidebarIcon } from './navigation/icons.tsx';
import type { Board, List } from './types.ts';

const boardOrder = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

function BoardLists({ boardId, available, selectedId, onSelect }: {
  boardId: number;
  available?: List[];
  selectedId?: number;
  onSelect: (list: List) => void;
}) {
  const [loaded, setLoaded] = useState<List[] | null>();
  useEffect(() => {
    if (available) return;
    const controller = new AbortController();
    getWorkspace(boardId, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setLoaded(data.lists);
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded(null);
    });
    return () => controller.abort();
  }, [boardId, available]);

  const lists = available ?? loaded;
  return <div className="workspace-task-board-picker__lists">
    {lists?.length ? [...lists].sort((a, b) => boardOrder.compare(a.name, b.name)).map(list =>
      <button type="button" key={list.id} aria-pressed={selectedId === list.id} onClick={() => onSelect(list)}>
        <ListIcon /><span>{list.name}</span>
      </button>) : <small>{lists === undefined ? 'Загружаем списки…'
        : lists === null ? 'Не удалось загрузить списки' : 'На доске нет списков'}</small>}
  </div>;
}

export function TaskDestinationPicker({ boards, activeBoardId, activeLists, selectedList, disabled, onList }: {
  boards: Pick<Board, 'id' | 'name'>[];
  activeBoardId: number;
  activeLists: List[];
  selectedList?: List;
  disabled: boolean;
  onList: (list: List | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set<number>());
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function choose(list?: List) {
    onList(list);
    setOpen(false);
    trigger.current?.focus();
  }

  return <div ref={root} className="workspace-task-board-picker" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }}>
    <button ref={trigger} className={'list-option-button task-create-property-button' + (selectedList ? ' is-selected' : '')}
      type="button" disabled={disabled} aria-expanded={open} aria-controls={open ? panelId : undefined}
      title={selectedList?.name ?? 'Новая задача попадёт во входящие'} onClick={() => { if (!open) setExpanded(new Set()); setOpen(!open); }}>
      <FolderIcon /><span>Доска</span>
    </button>
    {open && <div id={panelId} className="workspace-task-board-picker__panel task-list-card__menu"
      role="group" aria-label="Куда добавить задачу">
      <button type="button" className="workspace-task-board-picker__inbox" aria-pressed={!selectedList} onClick={() => choose()}>
        <SidebarIcon name="inbox" /><span>Входящие</span>
      </button>
      {[...boards].sort((a, b) => boardOrder.compare(a.name, b.name)).map(board => <section key={board.id}>
        <button type="button" className="workspace-task-board-picker__board"
          aria-expanded={expanded.has(board.id)} onClick={() => setExpanded(current => {
            const next = new Set(current);
            if (next.has(board.id)) next.delete(board.id);
            else next.add(board.id);
            return next;
          })}>
          <SidebarIcon name="boards" /><span>{board.name}</span><SidebarIcon name="chevron" />
        </button>
        {expanded.has(board.id) && <BoardLists boardId={board.id}
          available={activeBoardId === board.id ? activeLists : undefined} selectedId={selectedList?.id} onSelect={choose} />}
      </section>)}
    </div>}
  </div>;
}
