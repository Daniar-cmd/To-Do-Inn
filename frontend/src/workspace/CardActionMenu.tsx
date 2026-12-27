import { PencilIcon } from '../ui/icons.tsx';
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { SidebarIcon } from './navigation/icons.tsx';
import type { Board } from './types.ts';

export function CardActionMenu({ kind, pinned, boards, boardId, articleRef, locked = false, disabled = false, onSettings, onPin, onMove, onDuplicate, onDelete, onError }: {
  kind: 'со списком' | 'с заметкой'; pinned: boolean; boards: Board[]; boardId: number;
  articleRef: RefObject<HTMLElement | null>; locked?: boolean; disabled?: boolean;
  onSettings: () => void; onPin: (pinned: boolean) => Promise<unknown> | void;
  onMove?: (boardId: number) => Promise<unknown> | void;
  onDuplicate?: () => Promise<unknown> | void; onDelete?: () => void; onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveUp, setMoveUp] = useState(false);
  const [shifted, setShifted] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [pinDisplay, setPinDisplay] = useState(pinned);
  const [pinning, setPinning] = useState(false);
  const [moving, setMoving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [pinPulse, setPinPulse] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const moveTargets = boards.find(board => board.id === boardId)?.corporate_account_id == null
    ? boards.filter(board => board.id !== boardId && board.corporate_account_id == null) : [];

  useEffect(() => setPinDisplay(pinned), [pinned]);

  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    function showAtPointer(event: MouseEvent) {
      if (disabled || (event.target as Element).closest('.task-list-card__menu')) return;
      event.preventDefault();
      const bounds = rootRef.current?.getBoundingClientRect();
      if (!bounds) return;
      setPosition({ left: Math.max(4, Math.min(event.clientX, window.innerWidth - 186)) - bounds.left,
        top: Math.max(4, Math.min(event.clientY, window.innerHeight - 260)) - bounds.top });
      setMoveOpen(false);
      setMoveUp(false);
      setShifted(false);
      setOpen(true);
    }
    article.addEventListener('contextmenu', showAtPointer);
    return () => article.removeEventListener('contextmenu', showAtPointer);
  }, [articleRef, disabled]);

  useEffect(() => {
    if (!open) return;
    function close(event: PointerEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !articleRef.current?.contains(target)) setOpen(false);
    }
    function dismissCardClick(event: MouseEvent) {
      const target = event.target as Node;
      if (!articleRef.current?.contains(target) || rootRef.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (moveOpen) setMoveOpen(false);
      else setOpen(false);
    }
    document.addEventListener('click', dismissCardClick, true);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', dismissCardClick, true); document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [open, moveOpen]);

  async function togglePin() {
    if (pinning || locked) return;
    const next = !pinDisplay;
    setPinDisplay(next);
    setPinPulse(value => value + 1);
    setPinning(true);
    try { await onPin(next); }
    catch (error) { setPinDisplay(!next); onError((error as Error).message); }
    finally { setPinning(false); }
  }

  async function move(board: Board) {
    if (!onMove || moving) return;
    setMoving(true);
    try { await onMove(board.id); setOpen(false); }
    catch (error) { onError((error as Error).message); }
    finally { setMoving(false); }
  }

  async function duplicate() {
    if (!onDuplicate || duplicating) return;
    setDuplicating(true);
    try { await onDuplicate(); setOpen(false); }
    catch (error) { onError((error as Error).message); }
    finally { setDuplicating(false); }
  }

  function toggleMove() {
    if (moveOpen) { setMoveOpen(false); return; }
    const bounds = rootRef.current?.getBoundingClientRect();
    const menuBounds = rootRef.current?.querySelector('.task-list-card__menu')?.getBoundingClientRect();
    const needsShift = Boolean(bounds && bounds.right + 200 > window.innerWidth);
    setShifted(needsShift);
    setMoveUp(Boolean(menuBounds && menuBounds.top + 290 > window.innerHeight));
    if (position && bounds && needsShift)
      setPosition({ ...position, left: Math.max(4 - bounds.left, Math.min(position.left, window.innerWidth - 394 - bounds.left)) });
    setMoveOpen(true);
  }

  const menuStyle: CSSProperties | undefined = position ? { left: position.left, top: position.top, right: 'auto' } : undefined;
  return <div className="task-list-card__action-menu" ref={rootRef}>
    <button className="task-list-card__edit-button" type="button" aria-label={`Действия ${kind}`} title={`Действия ${kind}`}
      aria-haspopup="menu" aria-expanded={open} disabled={disabled}
      onClick={() => { setPosition(null); setMoveOpen(false); setMoveUp(false); setShifted(false); setOpen(value => !value); }}>
      <PencilIcon />
    </button>
    {open && <div className={`task-list-card__menu${position ? ' is-context' : ''}${shifted && !position ? ' is-shifted' : ''}`} role="group" aria-label={`Действия ${kind}`} style={menuStyle}>
      <button type="button" onClick={() => { setOpen(false); onSettings(); }}><SidebarIcon name="settings" />Настройки</button>
      <button type="button" disabled={pinning || locked} onClick={() => void togglePin()}>
        <svg className={`task-list-card__pin-icon${pinDisplay ? ' is-pinned' : ''}${pinPulse ? ' is-popping' : ''}`} key={pinPulse} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path className="task-list-card__pin-head" d="M8 3h8l-1 5 3 3v2H6v-2l3-3-1-5Z"/><path d="M12 13v8"/></svg>
        {pinDisplay ? 'Открепить' : 'Закрепить'}
      </button>
      <div className="task-list-card__move-entry">
        <button type="button" aria-expanded={moveOpen} disabled={!onMove || moveTargets.length === 0} onClick={toggleMove}><SidebarIcon name="boards" />Переместить<svg className="task-list-card__move-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button>
        {moveOpen && <div className={`task-list-card__move-panel${moveUp ? ' is-up' : ''}`} role="group" aria-label="Выберите доску">
          <span className="task-list-card__move-heading">Переместить на доску</span>
          <div className="task-list-card__move-options">{moveTargets.map(board => <button type="button" key={board.id} disabled={moving} onClick={() => void move(board)}><SidebarIcon name="boards" /><span>{board.name}</span></button>)}</div>
        </div>}
      </div>
      <button type="button" disabled={!onDuplicate || duplicating || locked} onClick={() => void duplicate()}><SidebarIcon name="copy" />Дублировать</button>
      <button type="button" disabled><SidebarIcon name="share" />Поделиться</button>
      <button type="button" disabled><SidebarIcon name="archive" />Архивировать</button>
      <button className="is-danger" type="button" disabled={!onDelete} onClick={() => { setOpen(false); onDelete?.(); }}><SidebarIcon name="trash" />Удалить</button>
    </div>}
  </div>;
}
