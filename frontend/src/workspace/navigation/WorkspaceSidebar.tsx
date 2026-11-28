import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BoardTypeIcon, FlagIcon } from '../../ui/icons.tsx';
import { SidebarIcon, type SidebarIconName } from './icons.tsx';
import type { Board, Flag, WorkspaceStorage } from '../types.ts';

const pages: { id: string; label: string; icon: SidebarIconName }[] = [
  { id: 'all', label: 'Главная', icon: 'home' },
  { id: 'inbox', label: 'Входящие', icon: 'inbox' },
  { id: 'important', label: 'Избранное', icon: 'star' },
  { id: 'planned', label: 'Календарь', icon: 'calendar' },
  { id: 'activity', label: 'Продуктивность', icon: 'activity' },
  { id: 'trash', label: 'Корзина', icon: 'trash' },
];

const formatStorage = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const bytesInMiB = 1024 * 1024;

type Props = {
  board: Board;
  boards: Board[];
  organizations: { id: number; name: string }[];
  flags: Flag[];
  filter: string;
  unreadCount: number;
  storage: WorkspaceStorage | null;
  onClose: () => void;
  onNavigate: (filter: string) => void;
  onBoard: (id: number) => void;
  onSpace: (boardId: number) => void;
  onCreateBoard: () => void;
  onCreateFlag: (name: string) => Promise<void>;
  onSettings: () => void;
};

export function WorkspaceSidebar({
  board, boards, organizations, flags, filter, unreadCount, storage,
  onClose, onNavigate, onBoard, onSpace, onCreateBoard, onCreateFlag, onSettings,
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

  const space = board.corporate_account_id ?? null;
  const spaces = [
    { id: null, name: 'Личное пространство' },
    ...organizations.filter(organization => boards.some(item => item.corporate_account_id === organization.id)),
  ];
  const spaceName = spaces.find(item => item.id === space)?.name ?? 'Личное пространство';
  const spaceBoards = boards.filter(item => (item.corporate_account_id ?? null) === space);

  const used = storage && storage.used_bytes / bytesInMiB;
  const quota = storage && storage.quota_bytes / bytesInMiB;
  const usageLabel = used !== null && quota !== null
    ? (used > 0 && used < 0.1 ? '< 0,1' : formatStorage.format(used)) + ' из ' + formatStorage.format(quota) + ' МБ'
    : '';

  function closeSpaceMenu() {
    if (menu.current) menu.current.open = false;
    menuTrigger.current?.focus();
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
        <details className="workspace-navigation__space" ref={menu}
          onKeyDown={event => { if (event.key === 'Escape' && menu.current?.open) { event.stopPropagation(); closeSpaceMenu(); } }}>
          <summary className="workspace-navigation__switcher" ref={menuTrigger}>
            <span className="workspace-navigation__avatar"><SidebarIcon name="user" /></span>
            <span className="workspace-navigation__space-label">{spaceName}</span>
            <SidebarIcon name="chevron" />
          </summary>
          <div className="workspace-navigation__space-menu">
            {spaces.map(item => {
              const firstBoard = boards.find(candidate => (candidate.corporate_account_id ?? null) === item.id);
              return (
                <button key={item.id ?? 'personal'} type="button" className="workspace-navigation__row"
                  disabled={!firstBoard} aria-current={item.id === space ? 'true' : undefined}
                  onClick={() => { closeSpaceMenu(); if (firstBoard) onSpace(firstBoard.id); }}>
                  <span className="workspace-navigation__icon" aria-hidden="true"><BoardTypeIcon type={item.id === null ? 'personal' : 'corporate'} /></span>
                  <span className="workspace-navigation__row-label">{item.name}</span>
                </button>
              );
            })}
          </div>
        </details>
        <button className="workspace-navigation__close" type="button" aria-label="Закрыть боковую панель" onClick={onClose}>×</button>
      </div>

      <div className="workspace-navigation__scroll" ref={scrollRegion} tabIndex={0} role="region" aria-label="Навигация по пространству">
        <div ref={scrollContent}>
          <nav className="workspace-navigation__primary" aria-label="Разделы рабочего пространства">
            {pages.map(page => (
              <button key={page.id} type="button" className="workspace-navigation__row"
                aria-current={filter === page.id ? 'page' : undefined} onClick={() => onNavigate(page.id)}>
                <SidebarIcon name={page.icon} />
                <span className="workspace-navigation__row-label">{page.label}</span>
                {page.id === 'inbox' && unreadCount > 0 && <span className="workspace-navigation__badge">{unreadCount}</span>}
              </button>
            ))}
          </nav>

          <section className="workspace-navigation__section" aria-labelledby="boards-heading">
            <header className="workspace-navigation__section-header">
              <h2 id="boards-heading">Мои доски</h2>
              <button className="workspace-navigation__add" type="button" aria-label="Создать доску" onClick={onCreateBoard}>
                <SidebarIcon name="plus" />
              </button>
            </header>
            <div className="workspace-navigation__boards">
              {spaceBoards.map(item => (
                <button key={item.id} type="button" className="workspace-navigation__row"
                  aria-current={filter === 'board' && item.id === board.id ? 'page' : undefined} onClick={() => onBoard(item.id)}>
                  <span className="workspace-navigation__icon" aria-hidden="true"><BoardTypeIcon type={item.board_type} /></span>
                  <span className="workspace-navigation__row-label">{item.name}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="workspace-navigation__section" aria-labelledby="flags-heading">
            <header className="workspace-navigation__section-header">
              <h2 id="flags-heading">Мои флаги</h2>
              <button className="workspace-navigation__add" type="button" ref={flagButton} aria-label={editor ? 'Отменить создание флага' : 'Добавить флаг'}
                aria-expanded={Boolean(editor)} disabled={editor?.saving}
                onClick={() => setFlagEditor(editor ? null : { boardId: board.id, name: '', error: '', saving: false })}>
                <SidebarIcon name="plus" />
              </button>
            </header>
            {editor && <>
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
            {flags.map(flag => (
              <button key={flag.id} type="button" className="workspace-navigation__row"
                aria-current={filter === 'flag:' + flag.id ? 'page' : undefined} onClick={() => onNavigate('flag:' + flag.id)}>
                <span className="workspace-navigation__icon" aria-hidden="true"><FlagIcon color={flag.color} /></span>
                <span className="workspace-navigation__row-label">{flag.name}</span>
              </button>
            ))}
          </section>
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
        <button className="workspace-navigation__row workspace-navigation__settings" type="button" onClick={onSettings}>
          <SidebarIcon name="settings" /><span>Настройки</span>
        </button>
      </footer>
    </aside>
  );
}
