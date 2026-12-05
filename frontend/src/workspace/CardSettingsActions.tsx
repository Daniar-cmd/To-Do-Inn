import { useState } from 'react';
import { PaperclipIcon } from '../ui/icons.tsx';
import { SidebarIcon } from './navigation/icons.tsx';
import { MoveDestinationPicker } from './MoveDestinationPicker.tsx';
import type { Board } from './types.ts';

export function CardSettingsActions({ boards, boardId, disabled, onDelete, onMove, onAttach, onError }: {
  boards: Board[]; boardId: number; disabled: boolean; onDelete?: () => void;
  onMove?: (boardId: number) => Promise<unknown> | void;
  onAttach?: () => void; onError: (message: string) => void;
}) {
  const [moveOpen, setMoveOpen] = useState(false);
  const moveTargets = boards.find(board => board.id === boardId)?.corporate_account_id == null
    ? boards.filter(board => board.id !== boardId && board.corporate_account_id == null) : [];

  return <>
    <div className="workspace-card-settings__toolbar-actions">
      <button className="workspace-card-settings__action is-danger" type="button" title="Удалить" aria-label="Удалить" disabled={disabled || !onDelete} onClick={onDelete}><SidebarIcon name="trash" /></button>
      <button className="workspace-card-settings__action" type="button" title="Архивировать — скоро" aria-label="Архивировать — пока недоступно" disabled><SidebarIcon name="archive" /></button>
      <button className="workspace-card-settings__action" type="button" title="Переместить" aria-label="Переместить" aria-expanded={moveOpen} disabled={disabled || !onMove || moveTargets.length === 0} onClick={() => setMoveOpen(value => !value)}><SidebarIcon name="boards" /></button>
      {onAttach && <button className="workspace-card-settings__action" type="button" title="Прикрепить изображение" aria-label="Прикрепить изображение" disabled={disabled} onClick={onAttach}><PaperclipIcon /></button>}
    </div>
    {moveOpen && onMove && <MoveDestinationPicker title="Переместить в доску" disabled={disabled}
      destinations={moveTargets.map(board => ({ id: String(board.id), name: board.name, description: board.description }))}
      onClose={() => setMoveOpen(false)} onMove={id => onMove(Number(id))} onError={onError} />}
  </>;
}
