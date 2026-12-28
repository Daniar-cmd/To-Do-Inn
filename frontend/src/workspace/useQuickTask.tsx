import { useState, type RefObject } from 'react';
import { TaskDestinationPicker } from './TaskDestinationPicker.tsx';
import { useTaskComposer } from './useTaskComposer.tsx';
import type { Board, Flag, List } from './types.ts';

export function useQuickTask({ boardId, boards, lists, flags, csrfToken, onFlagCreated, onTaskCreated, anchorRef, returnFocusRef }: {
  boardId: number;
  boards: Board[];
  lists: List[];
  flags: Flag[];
  csrfToken: string;
  onFlagCreated: (flag: Flag) => void;
  onTaskCreated: (boardId: number) => void;
  anchorRef: RefObject<HTMLElement | null>;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const [destination, setDestination] = useState<List>();
  const [composerError, setComposerError] = useState('');
  const { taskComposer, openForDate, openForEdit } = useTaskComposer({
    list: destination, flags, csrfToken, onFlagCreated, anchorRef,
    returnFocusRef, error: composerError, setError: setComposerError,
    onChange: onTaskCreated,
    inboxBoardId: boardId,
    destination: disabled => <TaskDestinationPicker boards={boards.length ? boards : [{ id: boardId, name: 'Текущая доска' }]}
      activeBoardId={boardId} activeLists={lists.filter(list => list.board_id === boardId)} selectedList={destination} disabled={disabled}
      onList={list => { setDestination(list); setComposerError(''); }} />,
  });

  function openQuickTask(day: string | null, schedule?: { start: string; duration: number }) {
    setDestination(undefined);
    openForDate(day, schedule);
  }

  return { taskComposer, openQuickTask, openForEdit };
}
