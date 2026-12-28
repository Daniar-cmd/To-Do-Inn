import { PlusIcon, SettingsIcon } from '../../ui/index.ts';
import type { Board } from '../types.ts';

export function WorkspaceBoards({ boards, onBoard, onCreateBoard, canManageBoard, onManageBoard }: {
  boards: Board[];
  onBoard: (id: number) => void;
  onCreateBoard?: () => void;
  canManageBoard: (board: Board) => boolean;
  onManageBoard: (board: Board) => void;
}) {
  return <section className="workspace-lists workspace-boards" aria-labelledby="workspace-boards-title">
    <header className="workspace-page-heading">
      <h1 className="workspace-page-heading__title" id="workspace-boards-title">Мои доски</h1>
      {onCreateBoard && <button type="button" className="list-creator__submit workspace-page-heading__action workspace-page-heading__action--quick"
        aria-haspopup="dialog" onClick={onCreateBoard}><PlusIcon />Создать доску</button>}
    </header>
    {boards.length > 0 ? <div className="workspace-boards-grid">
      {boards.map(board => <article key={board.id} className="workspace-boards-grid__tile">
        <button className="workspace-boards-grid__open" type="button" onClick={() => onBoard(board.id)}>
          <span className="workspace-boards-grid__name">{board.name}</span>
          {board.description && <span className="workspace-boards-grid__description">{board.description}</span>}
        </button>
        {canManageBoard(board) && <button className="workspace-boards-grid__settings" type="button"
          aria-haspopup="dialog" aria-label={`Настройки доски «${board.name}»`} onClick={() => onManageBoard(board)}>
          <SettingsIcon />
        </button>}
      </article>)}
    </div> : <p className="workspace-trash__status">В этом пространстве пока нет досок</p>}
  </section>;
}
