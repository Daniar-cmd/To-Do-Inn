import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BoardTypeIcon, FlagIcon, SettingsIcon, TimerIcon } from '../../ui/icons.tsx';
import { SpaceIcon } from './SpaceIcon.tsx';
import { boardSpaceKey, originalSpace, personalSpaceKey } from './personalSpaces.ts';
import { SidebarIcon } from './icons.tsx';
import { boardsPage, configurableSidebarPages, sidebarGroups, sidebarPages, sortSidebarItems, type SidebarLayout, type SidebarVisibility } from './sidebarSettings.ts';
import { useSidebarOrder } from './useSidebarOrder.ts';
import type { Board, Flag, PersonalSpace, WorkspaceStorage } from '../types.ts';

const formatStorage = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const bytesInMiB = 1024 * 1024;

type Props = {
  board: Board;
  boards: Board[];
  personalSpaces: PersonalSpace[];
  spaceBoards: Board[];
  visibility: SidebarVisibility;
  layout: SidebarLayout;
  onBoardOrder: (order: string[]) => void;
  organizations: { id: number; name: string }[];
  flags: Flag[];
  filter: string;
  inboxCount: number;
  trashHasItems: boolean;
  storage: WorkspaceStorage | null;
  mobilePomodoro?: ReactNode;
  onClose: () => void;
  onNavigate: (filter: string) => void;
  onBoard: (id: number) => void;
  globalSpace?: PersonalSpace;
  global: boolean;
  onGlobal: () => void;
  onSpace: (boardId: number) => void;
  onCreateBoard: () => void;
  onBoardSettings: (board: Board) => void;
  canManageBoard: (board: Board) => boolean;
  onCreateSpace: () => void;
  onSpaceSettings: (space: PersonalSpace) => void;
  onRestoreSpace: (space: PersonalSpace) => void;
  onOpenArchive: () => void;
  onCreateFlag: (name: string) => Promise<void>;
  onSettings: () => void;
};

export function WorkspaceSidebar({
  board, boards, personalSpaces, spaceBoards, visibility, layout, onBoardOrder, organizations, flags, filter, inboxCount, trashHasItems, storage,
  globalSpace, global, onGlobal, mobilePomodoro, onClose, onNavigate, onBoard, onSpace, onCreateBoard, onBoardSettings, canManageBoard, onCreateSpace, onSpaceSettings, onRestoreSpace, onOpenArchive, onCreateFlag, onSettings,
}: Props) {
  const menu = useRef<HTMLDetailsElement>(null);
  const menuTrigger = useRef<HTMLElement>(null);
  const flagButton = useRef<HTMLButtonElement>(null);
  const flagForm = useRef<HTMLFormElement>(null);
  const scrollRegion = useRef<HTMLDivElement>(null);
  const scrollContent = useRef<HTMLDivElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  useEffect(() => {
    const region = scrollRegion.current;
    const content = scrollContent.current;
    if (!region || !content) return;

    const updateIndicator = () => setHasMoreBelow(region.scrollHeight - region.clientHeight - region.scrollTop > 1);

    const observer = new ResizeObserver(updateIndicator);
    observer.observe(region);
    observer.observe(content);
    region.addEventListener('scroll', updateIndicator, { passive: true });
    updateIndicator();
    return () => {
      observer.disconnect();
      region.removeEventListener('scroll', updateIndicator);
    };
  }, []);

  const [flagEditor, setFlagEditor] = useState<{ boardId: number; name: string; error: string; saving: boolean } | null>(null);
  const editor = flagEditor?.boardId === board.id ? flagEditor : null;
  const canCancelFlag = Boolean(editor && !editor.saving);
  useEffect(() => {
    if (!canCancelFlag) return;
    function cancelOutside(event: PointerEvent) {
      if (!(event.target instanceof Node) || flagButton.current?.contains(event.target)
        || flagForm.current?.contains(event.target)) return;
      setFlagEditor(null);
    }
    document.addEventListener('pointerdown', cancelOutside, true);
    return () => document.removeEventListener('pointerdown', cancelOutside, true);
  }, [canCancelFlag]);

  const space = global ? "global" : boardSpaceKey(board);
  const editable = personalSpaces.some(item => item.is_original) ? personalSpaces : [originalSpace, ...personalSpaces];
  const spaces = [
    ...editable.map(item => ({ ...item, key: personalSpaceKey(item), settings: item })),
    ...organizations.map(item => ({ ...item, key: String(item.id), description: '', icon: 'boards', icon_svg: null,
      delete_at: null, archived_at: null, settings: undefined })),
  ].flatMap(item => {
    const firstBoard = boards.find(candidate => boardSpaceKey(candidate) === item.key);
    return firstBoard ? [{ ...item, firstBoard }] : [];
  }).sort((a, b) => Number(Boolean(a.delete_at)) - Number(Boolean(b.delete_at)));
  const selectedSpace = global && globalSpace
    ? { ...globalSpace, settings: globalSpace }
    : spaces.find(item => item.key === space);
  const activeSpaces = spaces.filter(item => !item.archived_at);
  const archivedSpaces = spaces.filter(item => item.archived_at);
  const boardNames = new Map(spaceBoards.map(item => [item.id, item.name]));
  const duplicateFlags = new Set<string>();
  const seenFlags = new Set<string>();
  for (const flag of flags) {
    if (seenFlags.has(flag.name)) duplicateFlags.add(flag.name);
    seenFlags.add(flag.name);
  }
  const frozenSpace = selectedSpace?.delete_at || selectedSpace?.archived_at ? selectedSpace.settings : undefined;
  useEffect(() => {
    if (global || frozenSpace) setFlagEditor(null);
  }, [Boolean(frozenSpace), global]);
  function openSettings(item: PersonalSpace, fromMenu = false) {
    closeSpaceMenu(fromMenu);
    onSpaceSettings(item);
  }
  const showBoards = visibility.boards !== false;
  const pages = [sidebarPages[0], ...sortSidebarItems(configurableSidebarPages, layout.pages ?? [])];
  const groups = sortSidebarItems(sidebarGroups, layout.groups ?? []);
  const showFlags = visibility.flags !== false;
  const boardDrag = useSidebarOrder(onBoardOrder, showBoards && !frozenSpace ? String(space) : null);
  const orderedBoards = boardDrag.preview ? sortSidebarItems(spaceBoards, boardDrag.preview) : spaceBoards;
  const boardIds = orderedBoards.map(item => String(item.id));

  const used = storage && storage.used_bytes / bytesInMiB;
  const quota = storage && storage.quota_bytes / bytesInMiB;
  const usageLabel = used !== null && quota !== null
    ? (used > 0 && used < 0.1 ? '< 0,1' : formatStorage.format(used)) + ' из ' + formatStorage.format(quota) + ' МБ'
    : '';

  function closeSpaceMenu(restoreFocus = true) {
    if (menu.current) menu.current.open = false;
    if (restoreFocus) menuTrigger.current?.focus();
  }

  async function submitFlag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = editor?.name.trim();
    if (!editor || !name || editor.saving) return;
    setFlagEditor({ ...editor, saving: true, error: '' });
    try {
      await onCreateFlag(name);
      setFlagEditor(current => current?.boardId === editor.boardId ? null : current);
      flagButton.current?.focus();
    } catch (error) {
      setFlagEditor(current => current?.boardId === editor.boardId ? {
        ...editor, error: (error as Error).message, saving: false,
      } : current);
    }
  }

  return (
    <aside className="workspace-sidebar workspace-navigation" id="workspace-sidebar" aria-label="Боковая панель">
      <div className="workspace-navigation__top">
        <div className="workspace-navigation__space-control">
        <details className="workspace-navigation__space" ref={menu}
          onKeyDown={event => { if (event.key === 'Escape' && menu.current?.open) { event.stopPropagation(); closeSpaceMenu(); } }}>
          <summary className="workspace-navigation__switcher" ref={menuTrigger}>
            <span className="workspace-navigation__avatar" data-placeholder={Boolean(selectedSpace?.settings) || undefined} aria-hidden="true">
              <SpaceIcon icon={selectedSpace?.icon ?? 'user'} svg={selectedSpace?.icon_svg} />
            </span>
            <span className="workspace-navigation__space-label">{selectedSpace?.name ?? 'Личное пространство'}</span>
            <SidebarIcon name="chevron" />
          </summary>
          <div className="workspace-navigation__space-menu">
            {globalSpace && <div className="workspace-navigation__space-entry">
              <button type="button" className="workspace-navigation__row" aria-current={global || undefined}
                onClick={() => { closeSpaceMenu(); onGlobal(); }}>
                <span className="workspace-navigation__icon"><SpaceIcon icon="globe" /></span>
                <span className="workspace-navigation__row-label">{globalSpace.name}</span>
              </button>
              <button type="button" className="workspace-navigation__space-settings" aria-label="Настройки пространства «Глобал»"
                aria-haspopup="dialog" onClick={() => openSettings(globalSpace, true)}><SettingsIcon /></button>
            </div>}
            {activeSpaces.map(item => <div key={item.key} className="workspace-navigation__space-entry" data-pending={Boolean(item.delete_at) || undefined}>
              <button type="button" className="workspace-navigation__row"
                aria-current={item.key === space ? 'true' : undefined}
                onClick={() => { closeSpaceMenu(); onSpace(item.firstBoard.id); }}>
                <span className="workspace-navigation__icon" aria-hidden="true">
                  {item.delete_at ? <TimerIcon /> : <SpaceIcon icon={item.icon} svg={item.icon_svg} />}
                </span>
                <span className="workspace-navigation__row-label">
                  {item.name}
                  {!item.delete_at && item.description ? <small className="workspace-navigation__space-description">{item.description}</small> : null}
                </span>
                {global && activeSpaces.some(other => other.key !== item.key && other.name === item.name) &&
                  <small className="workspace-navigation__source">{item.firstBoard.name}</small>}
              </button>
              {item.settings && <button type="button" className="workspace-navigation__space-settings"
                aria-label={`Настройки пространства «${item.name}»`} aria-haspopup="dialog"
                onClick={() => openSettings(item.settings!, true)}><SettingsIcon /></button>}
            </div>)}
            {spaces.length > 0 && <hr className="workspace-navigation__space-divider" />}
            <button type="button" className="workspace-navigation__row workspace-navigation__create-space"
              aria-haspopup="dialog" onClick={() => { closeSpaceMenu(); onCreateSpace(); }}>
              <SidebarIcon name="plus" /> Создать пространство
            </button>
            {archivedSpaces.length > 0 && <><hr className="workspace-navigation__space-divider" />
              <button type="button" className="workspace-navigation__row workspace-navigation__archive-shortcut"
                aria-haspopup="dialog" onClick={() => { closeSpaceMenu(); onOpenArchive(); }}>
                <SidebarIcon name="archive" /> Архив
              </button></>}
          </div>
        </details>
        {selectedSpace?.settings && <button type="button" className="workspace-navigation__avatar workspace-navigation__active-settings"
          data-pending={Boolean(selectedSpace.delete_at || selectedSpace.archived_at) || undefined} aria-label="Настройки текущего пространства"
          aria-haspopup="dialog" onClick={() => openSettings(selectedSpace.settings!)}>
          {selectedSpace.delete_at ? <TimerIcon /> : selectedSpace.archived_at ? <SidebarIcon name="archive" /> : <SpaceIcon icon={selectedSpace.icon} svg={selectedSpace.icon_svg} />}
        </button>}
        </div>
        <button className="workspace-navigation__close" type="button" aria-label="Закрыть боковую панель" onClick={onClose}>×</button>
      </div>

      <div className="workspace-navigation__scroll" ref={scrollRegion} tabIndex={0} role="region" aria-label="Навигация по пространству">
        <div ref={scrollContent}>
          <nav className="workspace-navigation__primary" aria-label="Разделы рабочего пространства">
            {pages.filter(page => page.id === 'all' || visibility[page.id] !== false).map(page => <Fragment key={page.id}>
              <button type="button" className="workspace-navigation__row"
                aria-current={filter === page.id ? 'page' : undefined} onClick={() => onNavigate(page.id)}>
                <SidebarIcon name={page.id === 'trash' && trashHasItems ? 'trashFull' : page.icon} />
                <span className="workspace-navigation__row-label">{page.label}</span>
                {page.id === 'inbox' && <span className="workspace-navigation__badge">{inboxCount}</span>}
              </button>
              {page.id === 'all' && frozenSpace && <button type="button" className="workspace-navigation__row workspace-navigation__restore-space"
                onClick={() => onRestoreSpace(frozenSpace)}>{frozenSpace.archived_at ? 'Восстановить пространство' : 'Отменить удаление'}</button>}
            </Fragment>)}
            {!showBoards && <button type="button" className="workspace-navigation__row"
              aria-current={filter === boardsPage.id ? 'page' : undefined} onClick={() => onNavigate(boardsPage.id)}>
              <SidebarIcon name={boardsPage.icon} />
              <span className="workspace-navigation__row-label">{boardsPage.label}</span>
            </button>}
            {mobilePomodoro}
          </nav>

          {groups.map(group => <Fragment key={group.id}>
          {group.id === 'boards' && showBoards && <section className="workspace-navigation__section" aria-labelledby="boards-heading">
            <header className="workspace-navigation__section-header">
              <h2 id="boards-heading">Мои доски</h2>
              <button className="workspace-navigation__add" type="button" aria-label="Создать доску" disabled={Boolean(frozenSpace) || global} onClick={onCreateBoard}>
                <SidebarIcon name="plus" />
              </button>
            </header>
            <div className="workspace-navigation__boards" {...boardDrag.groupProps}>
              {orderedBoards.map(item => (
                <div key={item.id} className="workspace-navigation__board-entry" data-board-entry={item.id} data-active={filter === 'board' && item.id === board.id || undefined}>
                <button type="button" className="workspace-navigation__row" {...boardDrag.rowProps(String(item.id), boardIds)}
                  aria-current={filter === 'board' && item.id === board.id ? 'page' : undefined} onClick={() => onBoard(item.id)}>
                  <span className="workspace-navigation__icon" aria-hidden="true"><BoardTypeIcon type={item.board_type} /></span>
                  <span className="workspace-navigation__row-label">{item.name}</span>
                </button>
                {!frozenSpace && canManageBoard(item) && <button type="button" className="workspace-navigation__board-settings" aria-label={`Настройки доски «${item.name}»`} aria-haspopup="dialog" onClick={() => onBoardSettings(item)}><SettingsIcon /></button>}
                </div>
              ))}
            </div>
          </section>}

          {group.id === 'flags' && showFlags && <section className="workspace-navigation__section" aria-labelledby="flags-heading">
            <header className="workspace-navigation__section-header">
              <h2 id="flags-heading">Мои флаги</h2>
              <button className="workspace-navigation__add" type="button" ref={flagButton} aria-label={editor ? 'Отменить создание флага' : 'Добавить флаг'}
                aria-expanded={Boolean(editor)} disabled={global || Boolean(frozenSpace) || editor?.saving}
                onClick={() => setFlagEditor(editor ? null : { boardId: board.id, name: '', error: '', saving: false })}>
                <SidebarIcon name="plus" />
              </button>
            </header>
            {editor && !frozenSpace && <>
              <form ref={flagForm} className="workspace-navigation__form" onSubmit={submitFlag}
                onKeyDown={event => {
                  if (event.key === 'Escape' && !editor.saving) { event.stopPropagation(); setFlagEditor(null); flagButton.current?.focus(); }
                }}>
                <input aria-label="Название флага" placeholder="Название флага" maxLength={40} autoFocus required
                  disabled={editor.saving} value={editor.name}
                  onChange={event => setFlagEditor({ ...editor, name: event.target.value, error: '' })} />
                <button className="workspace-navigation__add workspace-navigation__flag-submit" type="submit" aria-label="Сохранить флаг" disabled={editor.saving}>
                  <SidebarIcon name="plus" />
                </button>
              </form>
              {editor.error && <p className="workspace-navigation__error" role="alert">{editor.error}</p>}
            </>}
            <div className="workspace-navigation__boards">
              {flags.map(flag => (
                <button key={flag.id} type="button" className="workspace-navigation__row"
                  aria-current={filter === 'flag:' + flag.id ? 'page' : undefined} onClick={() => onNavigate('flag:' + flag.id)}>
                  <span className="workspace-navigation__icon" aria-hidden="true"><FlagIcon color={flag.color} /></span>
                  <span className="workspace-navigation__row-label">{flag.name}</span>
                  {global && duplicateFlags.has(flag.name) && <small className="workspace-navigation__source">
                    {boardNames.get(flag.source_board_id ?? 0) ?? boardNames.get(flag.board_id ?? 0)}
                  </small>}
                </button>
              ))}
            </div>
          </section>}
          </Fragment>)}
        </div>
      </div>

      <footer className="workspace-navigation__footer" data-more-below={hasMoreBelow || undefined}>
        {used !== null && quota !== null && <div className="workspace-navigation__storage">
          <SidebarIcon name="cloud" />
          <div>
            <span>{usageLabel}</span>
            <progress value={Math.min(used, quota)} max={quota} aria-label="Заполненность облака" aria-valuetext={usageLabel} />
          </div>
        </div>}
        <button className="workspace-navigation__row workspace-navigation__settings" type="button" aria-haspopup="dialog" aria-label="Настройки сайдбара" disabled={Boolean(frozenSpace)} onClick={onSettings}>
          <SidebarIcon name="settings" /><span>Настройки</span>
        </button>
      </footer>
    </aside>
  );
}
