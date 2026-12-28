import React, { useEffect, useMemo, useRef, useState } from 'react';
import { archivePersonalSpace, createBoard, createPersonalSpace, deletePersonalSpace, restorePersonalSpace, undoPersonalSpaceDeletion, updatePersonalSpace, createTaskList, deleteBoard, getProfile, getSession, getWorkspace, getWorkspaceSpaceView, removeNoteImage, searchWorkspace, sendAuthRequest, updateProfile, updateWorkspace, uploadNoteImage } from '../api.ts';
import { NotificationsMenu } from '../NotificationsMenu.tsx';
import { ListCard } from './ListCard.tsx';
import { ListGrid } from './ListGrid.tsx';
import { groupTasksByList, moveWorkspaceCardToSlot, workspaceCards } from './listGrid.ts';
import { ListDatePicker } from './ListDatePicker.tsx';
import { WorkspaceNoteCard } from './WorkspaceNoteCard.tsx';
import { WorkspaceHome } from './WorkspaceHome.tsx';
import { useMobileCalendar as useMobileWorkspace } from './MobileCalendarMonths.tsx';
import { WorkspaceCalendar } from './WorkspaceCalendar.tsx';
import { ConnectedHomeWidgets } from './widgets/ConnectedHomeWidgets.tsx';
import { PomodoroBanner, PomodoroHeader } from './pomodoro/PomodoroControls.tsx';
import { usePomodoro } from './pomodoro/usePomodoro.ts';
import { trackBoardVisit, trackCompletion, widgetsKey } from './widgets/homeWidgetsData.ts';
import { CreateSpaceDialog, type SpaceDraft } from './navigation/CreateSpaceDialog.tsx';
import { PendingSpaceDialog, SpaceDeletionDialog, SpaceUndoToast } from './navigation/SpaceDeletionDialogs.tsx';
import { ArchivedSpaceDialog, ArchiveSpaceDialog, SpaceArchiveListDialog } from './navigation/SpaceArchiveDialogs.tsx';
import { activeSpaceBoards, globalSpace, accentInk, boardSpaceKey, originalSpace, personalSpaceKey, spaceAccentForTheme } from './navigation/personalSpaces.ts';
import { MoveDestinationPicker } from './MoveDestinationPicker.tsx';
import { WorkspaceSidebar } from './navigation/WorkspaceSidebar.tsx';
import { SidebarIcon } from './navigation/icons.tsx';
import { SidebarSettingsDialog } from './navigation/SidebarSettingsDialog.tsx';
import { WorkspaceBoards } from './navigation/WorkspaceBoards.tsx';
import { WorkspaceSearch, type NavigationSuggestion } from './navigation/WorkspaceSearch.tsx';
import { boardsPage, sidebarPages, readSidebarPreference, sortSidebarItems, writeSidebarPreference, type SidebarLayout, type SidebarVisibility } from './navigation/sidebarSettings.ts';
import { WorkspaceTrash } from './navigation/WorkspaceTrash.tsx';
import { WorkspaceNoteCreator } from './WorkspaceNoteCreator.tsx';
import { UserIcon, PlusIcon, SettingsIcon, BoardTypeIcon, FlagIcon, StarIcon, NoteIcon, ListIcon, MoonIcon, SunIcon } from '../ui/icons.tsx';
import { listThemes, uiText } from '../ui/text.ts';
import { imageUploadMaxBytes } from '../uploadLimits.ts';
import brandLogo from '../../../assets/branding/ToDo-Inn-logo.svg';
import { projectVersion } from './projectVersion.ts';
import { ReleaseNotesDialog } from './ReleaseNotesDialog.tsx';
import { WidgetDialog } from './widgets/WidgetDialog.tsx';
import type { Board, Flag, List, Note, Notification, PersonalSpace, Profile, ProfileDraft, SearchResult, SpaceDeletionMode, Task, UndoSpace, WorkspaceStorage } from './types.ts';

const accountTypeLabels = {
  individual: 'Индивидуальный аккаунт',
  team: 'Аккаунт команды',
  corporate: 'Корпоративный аккаунт',
};

function ThemeSwitch({ theme, onChange }: { theme: string; onChange: () => void }) {
  const isDark = theme === 'dark';
  return (
    <button className="theme-toggle" type="button" role="switch" aria-label={isDark ? 'Тёмная тема включена' : 'Светлая тема включена'} aria-checked={isDark} onClick={onChange}>
      <span className="theme-toggle__track" aria-hidden="true">
        <span className="theme-toggle__thumb">
          {isDark ? (
            <MoonIcon className="theme-toggle__moon" />
          ) : (
            <SunIcon className="theme-toggle__sun" />
          )}
        </span>
      </span>
    </button>
  );
}

export function Workspace() {
  const [registrationArrival, setRegistrationArrival] = useState(() => {
    try { return window.sessionStorage.getItem('todo-inn-registration-arrival') === '1'; } catch { return false; }
  });
  const [themePreference, setThemePreference] = useState(() => {
    try { return localStorage.getItem('todo-inn-theme') || 'system'; } catch { return 'system'; }
  });
  const [systemTheme, setSystemTheme] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const theme = themePreference === 'system' ? systemTheme : themePreference;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreListOptionsOpen, setMoreListOptionsOpen] = useState(false);
  const [csrfToken, setCsrfToken] = useState('');
  const [account, setAccount] = useState<Profile | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState('');
  const [notificationBusyId, setNotificationBusyId] = useState<number | null>(null);
  const [legacyUpdateRequired, setLegacyUpdateRequired] = useState(false);
  const [legacyNoticeDismissed, setLegacyNoticeDismissed] = useState(false);
  const [workspaceLoadError, setWorkspaceLoadError] = useState('');
  const [workspaceNotice, setWorkspaceNotice] = useState('');
  const activeBoardId = useRef<string | null>(null);
  const workspaceRequestId = useRef(0);
  const searchRequestId = useRef(0);
  const removedListIds = useRef(new Set<number>());
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft | null>(null);
  const [profileError, setProfileError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarChanged, setAvatarChanged] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [personalSpaces, setPersonalSpaces] = useState<PersonalSpace[]>([]);
  const [global, setGlobal] = useState(false);
  const [globalAccent, setGlobalAccent] = useState<string>();
  const activeBoards = useMemo(() => activeSpaceBoards(boards, personalSpaces), [boards, personalSpaces]);
  const hasGlobal = new Set(activeBoards.map(boardSpaceKey)).size > 1;
  const globalAccentKey = 'todo-inn-global-accent-' + account?.id;
  const globalSettings = useMemo(() => hasGlobal
    ? globalSpace(globalAccent ?? readSidebarPreference(globalAccentKey, ''))
    : undefined, [hasGlobal, globalAccent, globalAccentKey]);
  const [spaceCreationOpen, setSpaceCreationOpen] = useState(false);
  const [spaceSettings, setSpaceSettings] = useState<PersonalSpace | null>(null);
  const [spaceDeletion, setSpaceDeletion] = useState(false);
  const [spaceArchiving, setSpaceArchiving] = useState(false);
  const [spaceArchiveOpen, setSpaceArchiveOpen] = useState(false);
  const [undoSpaces, setUndoSpaces] = useState<UndoSpace[]>([]);
  const [dismissedUndos, setDismissedUndos] = useState<string[]>([]);
  const [corporateAccounts, setCorporateAccounts] = useState<Array<{ id: number; role: string; name: string }>>([]);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteAccountId, setInviteAccountId] = useState('');
  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [inviteRole, setInviteRole] = useState('admin');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviting, setInviting] = useState(false);
  const [boardFormOpen, setBoardFormOpen] = useState(false);
  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false);
  const [boardMoveOpen, setBoardMoveOpen] = useState(false);
  const [editingBoardId, setEditingBoardId] = useState<number | null>(null);
  const [boardDeleteTarget, setBoardDeleteTarget] = useState<Board | null>(null);
  const [boardDeleteError, setBoardDeleteError] = useState('');
  const [deletingBoard, setDeletingBoard] = useState(false);
  const [boardName, setBoardName] = useState('');
  const [boardDescription, setBoardDescription] = useState('');
  const [boardType, setBoardType] = useState('personal');
  const [boardCorporateAccountId, setBoardCorporateAccountId] = useState('');
  const [boardFormError, setBoardFormError] = useState('');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [copyingBoard, setCopyingBoard] = useState(false);
  const [sidebarCounts, setSidebarCounts] = useState({ inboxCount: 0, trashHasItems: false });
  const [storage, setStorage] = useState<WorkspaceStorage | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [lists, setLists] = useState<List[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState('all');
  const [sidebarSettingsOpen, setSidebarSettingsOpen] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [aboutLinkOpen, setAboutLinkOpen] = useState(false);
  const sidebarVisibilityKey = account ? `todo-inn-sidebar-visibility-${account.id}` : null;
  const sidebarLayoutKey = account ? `todo-inn-sidebar-layout-${account.id}` : null;
  const sidebarOrderKey = account && board ? `todo-inn-sidebar-order-${account.id}-${global ? "global" : boardSpaceKey(board)}` : null;
  const savedSidebarVisibility = useMemo(() => sidebarVisibilityKey ? readSidebarPreference<SidebarVisibility>(sidebarVisibilityKey, {}) : {}, [sidebarVisibilityKey]);
  const savedSidebarLayout = useMemo(() => sidebarLayoutKey ? readSidebarPreference<SidebarLayout>(sidebarLayoutKey, {}) : {}, [sidebarLayoutKey]);
  const [sidebarLayoutOverride, setSidebarLayout] = useState<{ key: string; value: SidebarLayout }>();
  const sidebarLayout = sidebarLayoutOverride?.key === sidebarLayoutKey ? sidebarLayoutOverride.value : savedSidebarLayout;
  const savedSidebarOrder = useMemo(() => sidebarOrderKey ? readSidebarPreference<Partial<Record<'boards' | 'flags', string[]>>>(sidebarOrderKey, {}) : {}, [sidebarOrderKey]);
  const [sidebarVisibilityOverride, setSidebarVisibility] = useState<{ key: string; value: SidebarVisibility }>();
  const [sidebarOrderOverride, setSidebarOrder] = useState<{ key: string; value: typeof savedSidebarOrder }>();
  const sidebarVisibility = sidebarVisibilityOverride?.key === sidebarVisibilityKey ? sidebarVisibilityOverride.value : savedSidebarVisibility;
  const sidebarOrder = sidebarOrderOverride?.key === sidebarOrderKey ? sidebarOrderOverride.value : savedSidebarOrder;

  function saveSidebarOrder(group: 'boards' | 'flags', order: string[]) {
    if (!sidebarOrderKey) return;
    const value = { ...sidebarOrder, [group]: order };
    writeSidebarPreference(sidebarOrderKey, value);
    setSidebarOrder({ key: sidebarOrderKey, value });
  }
  const isSpaceView = filter === 'inbox' || filter === 'important' || filter.startsWith('flag:');
  const [spaceRevision, setSpaceRevision] = useState(0);
  const [spaceContent, setSpaceContent] = useState<{ key: string; lists: List[]; notes: Note[]; tasks: Task[] } | null>(null);
  const [spaceError, setSpaceError] = useState<{ key: string; message: string } | null>(null);
  const spaceKey = isSpaceView && board ? board.id + ':' + global + ':' + filter : '';
  const spaceBoardId = board?.id;

  useEffect(() => {
    if (!spaceKey || spaceBoardId === undefined) {
      setSpaceContent(null);
      setSpaceError(null);
      return;
    }
    const controller = new AbortController();
    setSpaceError(null);
    getWorkspaceSpaceView(spaceBoardId, filter, controller.signal, global)
      .then(result => {
        if (!controller.signal.aborted) {
          setSpaceContent({ key: spaceKey, lists: result.lists, notes: result.notes, tasks: result.tasks });
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) setSpaceError({ key: spaceKey, message: (error as Error).message });
      });
    return () => controller.abort();
  }, [spaceKey, spaceBoardId, filter, spaceRevision, global]);
  const activeSpaceContent = spaceContent?.key === spaceKey ? spaceContent : null;
  const visibleTasks = isSpaceView ? activeSpaceContent?.tasks : tasks;
  const tasksByList = useMemo(() => groupTasksByList(visibleTasks ?? []), [visibleTasks]);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const boardGrid = useRef<HTMLElement>(null);
  const mobileWorkspace = useMobileWorkspace();
  const [fullscreenTask, setFullscreenTask] = useState<{ listId: number; taskId: number } | null>(null);
  const [calendarTaskId, setCalendarTaskId] = useState<number | null>(null);
  const [activeListId, setActiveListId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [creationMode, setCreationMode] = useState('list');
  const [listDescription, setListDescription] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [important, setImportant] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState('blue');
  const [selectedFlagId, setSelectedFlagId] = useState<number | string | null>(null);
  const [newFlagName, setNewFlagName] = useState('');
  const [flagPickerOpen, setFlagPickerOpen] = useState(false);
  const [listDate, setListDate] = useState<string | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [creatingFlag, setCreatingFlag] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);

  useEffect(() => {
    document.title = 'Рабочее пространство — To Do Inn!';
    document.body.classList.add('workspace-body');
    return () => document.body.classList.remove('workspace-body');
  }, []);

  useEffect(() => {
    if (!registrationArrival) return undefined;
    try { window.sessionStorage.removeItem('todo-inn-registration-arrival'); } catch { /* Transition is an enhancement only. */ }
    const timer = window.setTimeout(() => setRegistrationArrival(false), 850);
    return () => window.clearTimeout(timer);
  }, [registrationArrival]);

  useEffect(() => {
    function closeOpenMenus(event: MouseEvent) {
      document.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((details) => {
        if (!details.contains(event.target as Node)) details.open = false;
      });
    }
    document.addEventListener('click', closeOpenMenus);
    return () => document.removeEventListener('click', closeOpenMenus);
  }, []);

  useEffect(() => {
    try { localStorage.setItem('todo-inn-theme', themePreference); } catch { /* Theme remains active for this page. */ }
  }, [themePreference]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const updateSystemTheme = (event: MediaQueryListEvent | MediaQueryList) => setSystemTheme(event.matches ? 'dark' : 'light');
    updateSystemTheme(media);
    media.addEventListener?.('change', updateSystemTheme);
    return () => media.removeEventListener?.('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    getSession()
      .then(async (session) => {
        if (!session.user) {
          window.location.replace('/');
          return;
        }

        // The auth session intentionally contains only public identity fields; load the full
        // profile here so a persisted avatar appears in the header after page reloads.
        const [profileData, defaultWorkspace] = await Promise.all([getProfile(), getWorkspace()]);
        const lastBoardStorageKey = `todo-inn-last-board-${session.user.id}`;
        let rememberedBoardId = null;
        try {
          rememberedBoardId = window.localStorage.getItem(lastBoardStorageKey);
        } catch { /* Restore the default board when browser storage is unavailable. */ }
        const rememberedBoardExists = rememberedBoardId
          && defaultWorkspace.boards.some((item: Board) => String(item.id) === rememberedBoardId);
        const workspace = rememberedBoardExists && String(defaultWorkspace.board!.id) !== rememberedBoardId
          ? await getWorkspace(rememberedBoardId)
          : defaultWorkspace;
        activeBoardId.current = String(workspace.board!.id);
        try {
          window.localStorage.setItem(lastBoardStorageKey, String(workspace.board!.id));
        } catch { /* Board selection remains active for this page. */ }
        let restoredTheme = profileData.profile.preferred_theme || 'system';
        let restoredView = 'all';
        try {
          const savedTheme = localStorage.getItem(`todo-inn-workspace-theme-${session.user.id}`);
          if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') restoredTheme = savedTheme;
          const savedView = localStorage.getItem(`todo-inn-workspace-view-${session.user.id}`);
          if (savedView && (['all', 'board', 'boards', 'inbox', 'important', 'planned', 'activity', 'trash'].includes(savedView)
            || workspace.flags.some((flag: Flag) => savedView === `flag:${flag.id}`))) restoredView = savedView;
        } catch { /* Use the profile theme and default view. */ }
        setAccount(profileData.profile);
        setThemePreference(restoredTheme);
        setFilter(restoredView);
        setCsrfToken(session.csrf_token);
        sendAuthRequest('legacy_account_status', {}, session.csrf_token)
          .then((status) => setLegacyUpdateRequired(status.required === true))
          .catch(() => {});
        setBoard(workspace.board);
        setBoards(workspace.boards);
        setPersonalSpaces(workspace.personal_spaces ?? []);
        setUndoSpaces(workspace.undo_spaces ?? []);
        setCorporateAccounts(workspace.corporate_accounts || []);
        setFlags(workspace.flags);
        updateWorkspaceSummary(workspace);
        setLists(workspace.lists);
        setNotes(workspace.notes || []);
        setTasks(workspace.tasks || []);
      })
      .catch((error) => setWorkspaceLoadError((error as Error).message));
  }, []);

  useEffect(() => {
    if (!csrfToken) return undefined;
    let active = true;
    sendAuthRequest('get_notifications', {}, csrfToken)
      .then((data) => {
        if (!active) return;
        const items: Notification[] = data.notifications || [];
        setNotifications(items);
        setUnreadCount(data.unread_count ?? items.filter(item => !item.is_read).length);
      })
      .catch((error) => { if (active) setNotificationError((error as Error).message); });
    return () => { active = false; };
  }, [csrfToken]);

  async function markNotificationRead(notification: Notification) {
    if (notification.is_read || notificationBusyId !== null) return;
    setNotificationBusyId(notification.id);
    setNotificationError('');
    try {
      await sendAuthRequest('mark_notification_read', { notification_id: notification.id }, csrfToken);
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, is_read: true } : item));
      setUnreadCount(count => Math.max(0, count - 1));
    } catch (error) {
      setNotificationError((error as Error).message);
    } finally {
      setNotificationBusyId(null);
    }
  }

  useEffect(() => {
    const query = searchQuery.trim();
    const requestId = ++searchRequestId.current;
    if (!query) {
      setSearchResults(null);
      setSearchLoading(false);
      setSearchError('');
      return undefined;
    }

    let active = true;
    const controller = new AbortController();
    setSearchLoading(true);
    setSearchResults(null);
    setSearchError('');
    searchWorkspace(query, { signal: controller.signal })
      .then(({ results }) => { if (active && requestId === searchRequestId.current) setSearchResults(results.filter((list: SearchResult) => !removedListIds.current.has(list.id))); })
      .catch((error) => { if (active && requestId === searchRequestId.current) setSearchError((error as Error).message); })
      .finally(() => { if (active && requestId === searchRequestId.current) setSearchLoading(false); });

    return () => {
      active = false;
      controller.abort();
    };
  }, [searchQuery]);

  function clearWorkspaceSearch() {
    setSearchInput('');
    setSearchQuery('');
  }

  useEffect(() => {
    if (!account) return;
    try { localStorage.setItem(`todo-inn-workspace-view-${account.id}`, filter); }
    catch { /* The current view still works without browser storage. */ }
  }, [account?.id, filter]);

  function changeWorkspaceTheme(value: string) {
    setThemePreference(value);
    if (!account) return;
    try { localStorage.setItem(`todo-inn-workspace-theme-${account.id}`, value); }
    catch { /* The selected theme remains active in this tab. */ }
  }

  function updateFilter(value: string) {
    setFilter(value);
    setMobileMenuOpen(false);
  }

  useEffect(() => {
    if (calendarTaskId === null || filter !== 'board') return;

    const row = boardGrid.current?.querySelector<HTMLElement>(`[data-task-id="${calendarTaskId}"]`);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    } else {
      setWorkspaceNotice('Задача больше недоступна.');
    }
    setCalendarTaskId(null);
  }, [calendarTaskId, filter]);

  const nextSpaceExpiry = Math.min(...[...personalSpaces, ...undoSpaces].flatMap(space =>
    space.delete_at ? [Date.parse(space.delete_at)] : []));
  useEffect(() => {
    if (board && personalSpaces.some(space => space.delete_at && personalSpaceKey(space) === boardSpaceKey(board)))
      setSidebarSettingsOpen(false);
  }, [board, personalSpaces]);
  useEffect(() => {
    if (!Number.isFinite(nextSpaceExpiry)) return;
    let cancelled = false;
    let timer: number;
    async function refresh() {
      try {
        const workspace = await getWorkspace();
        if (cancelled) return;
        const currentId = Number(activeBoardId.current);
        if (!workspace.boards.some((item: Board) => item.id === currentId)) {
          await selectBoard(workspace.board.id, 'all');
        } else {
          setBoards(workspace.boards);
          setPersonalSpaces(workspace.personal_spaces ?? []);
          setUndoSpaces(workspace.undo_spaces ?? []);
        }
      } catch {
        if (!cancelled) timer = window.setTimeout(() => void refresh(), 5000);
      }
    }
    timer = window.setTimeout(() => void refresh(), Math.max(1000, nextSpaceExpiry - Date.now() + 250));
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [nextSpaceExpiry, board?.id]);

  const activeWidgetsKey = account && board ? widgetsKey(account.id, global ? "global" : boardSpaceKey(board)) : null;
  const pomodoro = usePomodoro(account?.id ?? null, activeWidgetsKey);
  useEffect(() => {
    if (activeWidgetsKey && board && filter === 'board') trackBoardVisit(activeWidgetsKey, board.id);
  }, [activeWidgetsKey, board?.id, filter]);

  function recordTaskCompletion(boardId: number, taskId: number, completed: boolean) {
    const source = boards.find(item => item.id === boardId);
    if (source && account) trackCompletion(widgetsKey(account.id, boardSpaceKey(source)), taskId, completed);
  }

  async function selectBoard(boardId: number, view: 'board' | 'all' = 'board', taskId: number | null = null, force = false, fullscreen = false, nextGlobal = false) {
    const requestId = ++workspaceRequestId.current;
    activeBoardId.current = String(boardId);
    function focusTask(boardTasks: Task[]) {
      const task = fullscreen ? boardTasks.find(item => item.id === taskId) : undefined;
      setFullscreenTask(task ? { listId: task.list_id, taskId: task.id } : null);
      setCalendarTaskId(task ? null : taskId);
    }
    if (!force && global === nextGlobal && String(boardId) === String(board!.id)) {
      setFilter(view);
      focusTask(tasks);
      return;
    }
    try {
      const workspace = await getWorkspace(boardId, { global: nextGlobal });
      if (requestId !== workspaceRequestId.current) return;
      setGlobal(nextGlobal);
      setBoard(workspace.board);
      try {
        if (account?.id) window.localStorage.setItem(`todo-inn-last-board-${account.id}`, String(workspace.board!.id));
      } catch { /* Board selection remains active for this page. */ }
      setBoards(workspace.boards);
      setPersonalSpaces(workspace.personal_spaces ?? []);
      setUndoSpaces(workspace.undo_spaces ?? []);
      setCorporateAccounts(workspace.corporate_accounts || []);
      setFlags(workspace.flags);
      updateWorkspaceSummary(workspace);
      setLists(workspace.lists);
      setNotes(workspace.notes || []);
      setTasks(workspace.tasks || []);
      setFilter(view);
      focusTask(workspace.tasks ?? []);
      setActiveListId(null);
    } catch (error) {
      if (requestId === workspaceRequestId.current) {
        activeBoardId.current = String(board!.id);
        if (taskId !== null) setWorkspaceNotice((error as Error).message);
        else if (view === 'all') setWorkspaceNotice((error as Error).message);
        else setFeedback((error as Error).message);
      }
    }
  }

  function openWorkspaceTask(boardId: number, taskId: number) {
    setWorkspaceNotice('');
    void selectBoard(boardId, 'board', taskId);
  }

  function updateWorkspaceSummary(workspace: { storage?: WorkspaceStorage; inbox_count?: number; trash_has_items?: boolean }) {
    setStorage(workspace.storage ?? null);
    setSidebarCounts({ inboxCount: workspace.inbox_count ?? 0, trashHasItems: workspace.trash_has_items ?? false });
  }

  async function refreshBoardData(boardId: number) {
    if (isSpaceView) setSpaceRevision(current => current + 1);
    if (String(activeBoardId.current) !== String(boardId)) {
      if (!board || !spaceBoards.some(item => item.id === boardId)) return;
      boardId = board.id;
    }
    const requestId = ++workspaceRequestId.current;
    try {
      const workspace = await getWorkspace(boardId, { global });
      if (requestId !== workspaceRequestId.current || String(activeBoardId.current) !== String(boardId)) return;
      setLists(workspace.lists);
      setNotes(workspace.notes || []);
      setFlags(workspace.flags);
      updateWorkspaceSummary(workspace);
      setTasks(workspace.tasks || []);
    } catch (error) {
      if (requestId === workspaceRequestId.current && String(activeBoardId.current) === String(boardId)) {
        setFeedback((error as Error).message);
      }
    }
  }

  function removeListFromView(list: List, unavailable = false) {
    // Invalidate older reads so they cannot resurrect a just-deleted card.
    if (String(activeBoardId.current) === String(list.board_id)) ++workspaceRequestId.current;
    removedListIds.current.add(list.id);
    setLists((current) => current.filter((item) => item.id !== list.id));
    setTasks((current) => current.filter((task) => task.list_id !== list.id));
    setSearchResults((current) => current?.filter((item) => item.id !== list.id) ?? null);
    setWorkspaceNotice(unavailable ? 'Список уже удалён или больше недоступен. Устаревшая карточка убрана.' : '');
  }

  async function toggleListPinned(list: List, isPinned: boolean) {
    await updateWorkspace({ action: 'set_list_pinned', list_id: list.id, is_pinned: isPinned }, csrfToken);
    if (searchQuery.trim()) {
      await refreshSearchResults();
    } else {
      await refreshBoardData(list.board_id);
    }
  }

  async function toggleNotePinned(note: Note, isPinned: boolean) {
    await updateWorkspace({ action: 'set_note_pinned', note_id: note.id, is_pinned: isPinned }, csrfToken);
    await refreshBoardData(note.board_id);
  }

  async function saveNote(note: Note, fields: Partial<Note>, imageChange: { file?: File; offset?: number; remove?: boolean } = {}) {
    await updateWorkspace({ action: 'update_note', note_id: note.id, ...fields }, csrfToken);
    if (imageChange.file) await uploadNoteImage(note.id, imageChange.file, imageChange.offset ?? 0, csrfToken);
    else if (imageChange.remove) await removeNoteImage(note.id, csrfToken);
    await refreshBoardData(note.board_id);
  }

  async function reorderWorkspaceCards(sourceId: number, targetId: number, sourceType: 'list' | 'note', targetType: 'list' | 'note') {
    const boardId = board!.id;
    const requestId = ++workspaceRequestId.current;
    const beforeLists = lists;
    const beforeNotes = notes;
    const cards = workspaceCards(lists, notes);
    const sourceKey = `${sourceType}:${sourceId}`;
    const targetKey = `${targetType}:${targetId}`;
    const insertBefore = cards.findIndex((item) => item.cardKey === sourceKey) > cards.findIndex((item) => item.cardKey === targetKey);
    const nextCards = moveWorkspaceCardToSlot(cards, sourceKey, targetKey)
      .map((item, sort_order) => ({ ...item, sort_order }));
    setLists(nextCards.filter((item): item is List & { cardType: 'list'; cardKey: string } => item.cardType === 'list').map(({ cardType, cardKey, ...item }) => item));
    setNotes(nextCards.filter((item): item is Note & { cardType: 'note'; cardKey: string } => item.cardType === 'note').map(({ cardType, cardKey, ...item }) => item));
    try {
      await updateWorkspace({ action: 'reorder_workspace_item', item_id: sourceId, target_item_id: targetId,
        item_type: sourceType, target_item_type: targetType, insert_before: insertBefore }, csrfToken);
      await refreshBoardData(boardId);
    } catch (error) {
      if (String(activeBoardId.current) === String(boardId)) {
        if (requestId === workspaceRequestId.current) { setLists(beforeLists); setNotes(beforeNotes); }
        else await refreshBoardData(boardId);
      }
      throw error;
    }
  }

  async function moveTask(taskId: number, targetListId: number, targetTaskId: number | null) {
    const boardId = board!.id;
    try {
      await updateWorkspace({ action: 'move_task', task_id: taskId, target_list_id: targetListId,
        target_task_id: targetTaskId }, csrfToken);
    } catch (error) {
      setFeedback((error as Error).message);
    }
    await refreshBoardData(boardId);
  }

  async function handleCreateBoard(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!boardName.trim()) {
      setBoardFormError('Введите название доски.');
      return;
    }
    setCreatingBoard(true);
    setBoardFormError('');
    try {
      const { board: createdBoard } = await createBoard({
        name: boardName.trim(),
        description: boardDescription.trim(),
        board_type: boardType,
        ...(boardType === 'corporate' ? { corporate_account_id: Number(boardCorporateAccountId) }
          : { personal_space_id: board?.personal_space_id ?? null }),
      }, csrfToken);
      const workspace = await getWorkspace(createdBoard.id);
      activeBoardId.current = String(workspace.board!.id);
      setBoards(workspace.boards);
      setPersonalSpaces(workspace.personal_spaces ?? []);
      setUndoSpaces(workspace.undo_spaces ?? []);
      setCorporateAccounts(workspace.corporate_accounts || []);
      setBoard(workspace.board);
      try {
        if (account?.id) window.localStorage.setItem(`todo-inn-last-board-${account.id}`, String(workspace.board!.id));
      } catch { /* Board selection remains active for this page. */ }
      setFlags(workspace.flags);
      updateWorkspaceSummary(workspace);
      setLists(workspace.lists);
      setNotes(workspace.notes || []);
      setTasks(workspace.tasks || []);
      setFilter('board');
      setActiveListId(null);
      clearWorkspaceSearch();
      setBoardName('');
      setBoardDescription('');
      setBoardType('personal');
      setBoardCorporateAccountId('');
      setBoardFormOpen(false);
    } catch (error) {
      setBoardFormError((error as Error).message);
    } finally {
      setCreatingBoard(false);
    }
  }

  function openBoardSettings(item: Board) {
    setEditingBoardId(item.id);
    setBoardName(item.name);
    setBoardDescription(item.description || '');
    setBoardType(item.board_type || 'personal');
    setBoardCorporateAccountId(item.corporate_account_id ? String(item.corporate_account_id) : '');
    setBoardFormError('');
    setBoardMoveOpen(false);
    setBoardSettingsOpen(true);
  }

  async function moveListToBoard(item: List, targetBoardId: number) {
    await updateWorkspace({ action: 'move_list', list_id: item.id, target_board_id: targetBoardId }, csrfToken);
    await refreshBoardData(item.board_id);
    if (searchQuery.trim()) await refreshSearchResults();
    if (isSpaceView) setSpaceRevision(current => current + 1);
  }

  async function moveNoteToBoard(item: Note, targetBoardId: number) {
    await updateWorkspace({ action: 'move_note', note_id: item.id, target_board_id: targetBoardId }, csrfToken);
    await refreshBoardData(item.board_id);
    if (isSpaceView) setSpaceRevision(current => current + 1);
  }

  async function duplicateNote(item: Note) {
    await updateWorkspace({ action: 'duplicate_note', note_id: item.id }, csrfToken);
    await refreshBoardData(item.board_id);
  }

  async function deleteNote(item: Note) {
    await updateWorkspace({ action: 'delete_note', note_id: item.id }, csrfToken);
    setNotes(current => current.filter(note => note.id !== item.id));
    await refreshBoardData(item.board_id);
    if (isSpaceView) setSpaceRevision(current => current + 1);
  }

  async function handleInviteMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inviteIdentifier.trim() || !inviteAccountId || inviting) return;
    setInviting(true);
    setInviteMessage('');
    try {
      const result = await updateWorkspace({
        action: 'invite_member',
        corporate_account_id: Number(inviteAccountId),
        identifier: inviteIdentifier.trim(),
        role: inviteRole,
      }, csrfToken);
      setInviteMessage(result.email_sent ? 'Приглашение отправлено.' : 'Приглашение создано, но письмо не отправилось.');
      if (result.email_sent) setInviteIdentifier('');
    } catch (error) {
      setInviteMessage((error as Error).message);
    } finally {
      setInviting(false);
    }
  }

  async function handleUpdateBoard(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!boardName.trim()) {
      setBoardFormError('Введите название доски.');
      return;
    }
    setCreatingBoard(true);
    setBoardFormError('');
    try {
      const { board: updatedBoard } = await updateWorkspace({
        action: 'update_board',
        board_id: editingBoardId,
        name: boardName.trim(),
        description: boardDescription.trim(),
        board_type: boardType,
      }, csrfToken);
      setBoards((current) => current.map((item) => item.id === updatedBoard.id ? updatedBoard : item));
      if (board!.id === updatedBoard.id) setBoard(updatedBoard);
      setBoardSettingsOpen(false);
      setEditingBoardId(null);
    } catch (error) {
      setBoardFormError((error as Error).message);
    } finally {
      setCreatingBoard(false);
    }
  }

  async function handleCopyBoard() {
    if (!editingBoardId || creatingBoard) return;
    setCreatingBoard(true);
    setCopyingBoard(true);
    setBoardFormError('');
    try {
      const { board_id: copiedBoardId } = await updateWorkspace({ action: 'copy_board', board_id: editingBoardId }, csrfToken);
      clearWorkspaceSearch();
      setMobileMenuOpen(false);
      setBoardSettingsOpen(false);
      setEditingBoardId(null);
      await selectBoard(copiedBoardId, 'board', null, true);
    } catch (error) {
      setBoardFormError((error as Error).message);
    } finally {
      setCreatingBoard(false);
      setCopyingBoard(false);
    }
  }

  async function handleDeleteBoard() {
    if (!boardDeleteTarget) return;
    setDeletingBoard(true);
    setBoardDeleteError('');
    try {
      const { replacement_board_id: replacementBoardId } = await deleteBoard(boardDeleteTarget.id, csrfToken);
      setBoards(current => current.filter(item => item.id !== boardDeleteTarget.id));
      setBoardDeleteTarget(null);
      setBoardSettingsOpen(false);
      setEditingBoardId(null);
      clearWorkspaceSearch();
      if (global) {
        await reloadSpaceNavigation();
        return;
      }
      if (board!.id === boardDeleteTarget.id) {
        const workspace = await getWorkspace(replacementBoardId);
        activeBoardId.current = String(workspace.board!.id);
        setGlobal(false);
        setBoard(workspace.board);
        try {
          if (account?.id) window.localStorage.setItem(`todo-inn-last-board-${account.id}`, String(workspace.board!.id));
        } catch { /* Board selection remains active for this page. */ }
        setBoards(workspace.boards);
        setPersonalSpaces(workspace.personal_spaces ?? []);
        setUndoSpaces(workspace.undo_spaces ?? []);
        setCorporateAccounts(workspace.corporate_accounts || []);
        setFlags(workspace.flags);
        updateWorkspaceSummary(workspace);
        setLists(workspace.lists);
        setNotes(workspace.notes || []);
        setTasks(workspace.tasks || []);
        setFilter(current => current === 'boards' ? current : 'board');
        setActiveListId(null);
      }
    } catch (error) {
      setBoardDeleteError((error as Error).message);
    } finally {
      setDeletingBoard(false);
    }
  }

  async function refreshSearchResults() {
    const requestId = ++searchRequestId.current;
    try {
      const { results } = await searchWorkspace(searchQuery.trim());
      if (requestId !== searchRequestId.current) return;
      setSearchResults(results.filter((list: SearchResult) => !removedListIds.current.has(list.id)));
      await refreshBoardData(board!.id);
    } finally {
      if (requestId === searchRequestId.current) setSearchLoading(false);
    }
  }

  function addCreatedFlag(flag: Flag) {
    const appendUnique = (current: Flag[]) => current.some((item) => String(item.id) === String(flag.id))
      ? current
      : [...current, flag].sort((first, second) => first.name.localeCompare(second.name, 'ru'));
    const source = boards.find(item => String(item.id) === String(flag.board_id));
    function sharesSpace(boardId: number | string | null) {
      if (String(boardId) === String(flag.board_id)) return true;
      const target = boards.find(item => String(item.id) === String(boardId));
      return Boolean(source && target && boardSpaceKey(source) === boardSpaceKey(target));
    }
    if (global || sharesSpace(activeBoardId.current)) setFlags(appendUnique);
    setSearchResults((current) => current?.map((result) => sharesSpace(result.board_id)
      ? { ...result, flags: appendUnique(result.flags) }
      : result) ?? null);
  }

  async function createBoardFlag(name: string): Promise<Flag> {
    const { flag } = await updateWorkspace({ action: 'create_flag', board_id: board!.id, name }, csrfToken);
    addCreatedFlag(flag);
    void refreshBoardData(board!.id);
    return flag;
  }

  async function createFlagForNewList(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    const trimmedName = newFlagName.trim();
    if (!trimmedName) return;
    const details = event.currentTarget.closest('details');
    setCreatingFlag(true);
    setFeedback('');
    try {
      const flag = await createBoardFlag(trimmedName);
      setSelectedFlagId(flag.id);
      setNewFlagName('');
      setFlagPickerOpen(false);
      if (details) details.open = false;
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setCreatingFlag(false);
    }
  }

  function chooseFlag(id: number | string | null) {
    setSelectedFlagId(id);
    setNewFlagName('');
    setFlagPickerOpen(false);
  }

  function handleNameChange(value: string) {
    setName(value);
    const hasName = value.trim().length > 0;
    setExpanded(creationMode === 'list' && hasName);
    if (!hasName) setFeedback('');
  }

  function toggleCreationMode() {
    const nextMode = creationMode === 'list' ? 'note' : 'list';
    setCreationMode(nextMode);
    setExpanded(nextMode === 'list' && Boolean(name.trim()));
    setFeedback('');
    setMoreListOptionsOpen(false);
    setFlagPickerOpen(false);
    setDatePickerOpen(false);
  }

  function cancelListCreation() {
    if (saving) return;
    setName('');
    setListDescription('');
    setExpanded(false);
    setImportant(false);
    setSelectedTheme('blue');
    setSelectedFlagId(null);
    setNewFlagName('');
    setFlagPickerOpen(false);
    setListDate(null);
    setDatePickerOpen(false);
    setMoreListOptionsOpen(false);
    setFeedback('');
  }

  async function handleCreateList(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creationMode !== 'list') return;
    if (!name.trim()) {
      setFeedback('Введите название списка.');
      return;
    }

    setSaving(true);
    setFeedback('');
    try {
      const { list } = await createTaskList({
        board_id: board!.id,
        name: name.trim(),
        is_important: important,
        theme: selectedTheme,
        flag_id: selectedFlagId,
        new_flag_name: newFlagName.trim(),
        due_date: listDate,
      }, csrfToken);

      let descriptionSaveError = '';
      const descriptionText = listDescription.trim();
      if (descriptionText) {
        try {
          await updateWorkspace({
            action: 'update_list',
            list_id: list.id,
            name: list.name,
            description: descriptionText,
            theme: list.theme,
            flag_id: list.flag?.id || null,
            new_flag_name: '',
            is_important: list.is_important,
          }, csrfToken);
        } catch (error) {
          descriptionSaveError = (error as Error).message;
        }
      }

      if (list.flag) {
        setFlags((current) => current.some((flag) => flag.id === list.flag.id)
          ? current
          : [...current, list.flag].sort((first, second) => first.name.localeCompare(second.name, 'ru')));
      }
      setActiveListId(list.id);
      setName('');
      setListDescription('');
      setExpanded(Boolean(descriptionSaveError));
      setImportant(false);
      setSelectedTheme('blue');
      setSelectedFlagId(null);
      setNewFlagName('');
      setFlagPickerOpen(false);
      setListDate(null);
      setDatePickerOpen(false);
      setMoreListOptionsOpen(false);
      setFeedback(descriptionSaveError ? `Список создан, но описание не сохранено: ${descriptionSaveError}` : '');
      await refreshBoardData(board!.id);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    try {
      await sendAuthRequest('logout', {}, csrfToken);
      window.location.assign('/');
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function openProfileSettings() {
    setProfileError('');
    setProfileDraft(null);
    setProfileSettingsOpen(true);
    try {
      const { profile } = await getProfile();
      setAccount(profile);
      setProfileDraft({
        username: profile.username,
        email: profile.email || '',
        secondary_email: profile.secondary_email || '',
        about: profile.about || '',
        github_url: profile.github_url || '',
        telegram_url: profile.telegram_url || '',
        preferred_theme: profile.preferred_theme || 'system',
        avatar: profile.avatar,
        current_password: '',
        new_password: '',
        confirm_password: '',
      });
      setAvatarChanged(false);
    } catch (error) {
      setProfileError((error as Error).message);
    }
  }

  function handleAvatarFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > imageUploadMaxBytes) {
      setProfileError(uiText.uploads.avatarTooLarge);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('Выберите изображение JPEG, PNG или WebP.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfileDraft((current) => current ? { ...current, avatar: reader.result as string } : current);
        setAvatarChanged(true);
        setProfileError('');
      }
    };
    reader.onerror = () => setProfileError('Не удалось прочитать изображение.');
    reader.readAsDataURL(file);
  }

  async function saveProfileSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDraft) return;
    setProfileSaving(true);
    setProfileError('');
    const data: Partial<ProfileDraft> = { ...profileDraft };
    if (!avatarChanged) delete data.avatar;
    try {
      const { profile, signed_out: signedOut } = await updateProfile(data, csrfToken);
      if (signedOut) {
        window.location.assign('/');
        return;
      }
      setAccount(profile);
      if (profile.preferred_theme !== account?.preferred_theme) changeWorkspaceTheme(profile.preferred_theme || 'system');
      setProfileDraft({
        ...profile,
        email: profile.email || '',
        secondary_email: profile.secondary_email || '',
        avatar: profile.avatar,
        current_password: '',
        new_password: '',
        confirm_password: '',
      });
      setAvatarChanged(false);
      setProfileSettingsOpen(false);
      if (avatarChanged && board) void refreshBoardData(board.id);
    } catch (error) {
      setProfileError((error as Error).message);
    } finally {
      setProfileSaving(false);
    }
  }

  if (!account || !board) {
    return <div className="app-loading" role={workspaceLoadError ? 'alert' : 'status'}>
      {workspaceLoadError
        ? <><p>{workspaceLoadError}</p><button type="button" onClick={() => window.location.reload()}>Повторить</button></>
        : 'Загрузка рабочего пространства…'}
    </div>;
  }

  const activeList = lists.find((list) => list.id === activeListId);
  const selectedFlag = flags.find((flag) => flag.id === selectedFlagId);
  const visibleLists = isSpaceView ? activeSpaceContent?.lists ?? [] : lists;
  const visibleNotes = isSpaceView ? activeSpaceContent?.notes ?? [] : notes;
  const manageableCorporateAccounts = corporateAccounts.filter((item) => item.role === 'owner');
  const sidebarToggle = (
    <button className={`sidebar-toggle ${sidebarCollapsed ? 'is-collapsed' : 'is-expanded'}`} type="button" aria-label={sidebarCollapsed ? 'Показать боковую панель' : 'Скрыть боковую панель'} aria-controls="workspace-sidebar" aria-expanded={!sidebarCollapsed} title={sidebarCollapsed ? 'Показать боковую панель' : 'Скрыть боковую панель'} onClick={() => setSidebarCollapsed((current) => !current)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M14 9l-3 3 3 3" /></svg></button>
  );
  const showHome = filter === 'all' && !searchQuery;
  const showCalendar = filter === 'planned' && !searchQuery.trim();
  const showBoardsPage = filter === 'boards' && !searchQuery;
  const spaceKeyForBoard = global ? "global" : boardSpaceKey(board);
  const spaceBoards = sortSidebarItems(global ? activeBoards : boards.filter(item => boardSpaceKey(item) === spaceKeyForBoard), sidebarOrder.boards ?? []);
  const selectedPersonalSpace = global ? globalSettings : personalSpaces.find(space => personalSpaceKey(space) === spaceKeyForBoard);
  const frozenSpace = selectedPersonalSpace?.delete_at || selectedPersonalSpace?.archived_at ? selectedPersonalSpace : null;
  const spaceAccent = selectedPersonalSpace?.accent;
  const themedSpaceAccent = spaceAccent ? spaceAccentForTheme(spaceAccent, theme) : null;
  const spaceInk = themedSpaceAccent && themedSpaceAccent !== 'monochrome' ? accentInk(themedSpaceAccent) : undefined;
  const accentStyle = spaceInk ? {
    '--space-color': themedSpaceAccent, '--space-color-ink': spaceInk,
    '--space-color-shade': spaceInk === '#ffffff' ? '#000000' : '#ffffff',
  } as React.CSSProperties : undefined;
  const spaceFlags = sortSidebarItems([...new Map(flags.map(flag => [flag.id, flag])).values()], sidebarOrder.flags ?? []);

  function openSidebarPage(value: string) {
    clearWorkspaceSearch();
    updateFilter(value);
  }

  function openSidebarBoard(id: number) {
    clearWorkspaceSearch();
    setMobileMenuOpen(false);
    void selectBoard(id);
  }

  const navigationSuggestions: NavigationSuggestion[] = [
    ...[...sidebarPages, boardsPage].map(page => ({
      key: page.id, label: page.label, icon: page.icon, kind: 'Раздел', open: () => openSidebarPage(page.id),
    })),
    ...spaceBoards.map(item => ({
      key: 'board:' + item.id, label: item.name, icon: 'boards' as const, kind: 'Доска', open: () => openSidebarBoard(item.id),
    })),
    ...spaceFlags.map(flag => ({
      key: 'flag:' + flag.id, label: flag.name, icon: 'flag' as const, kind: 'Флаг', open: () => openSidebarPage('flag:' + flag.id),
    })),
  ];
  async function createSpace(draft: SpaceDraft) {
    const { board_id: boardId } = await createPersonalSpace(draft, csrfToken);
    clearWorkspaceSearch();
    setSpaceCreationOpen(false);
    setMobileMenuOpen(false);
    await selectBoard(boardId, 'all');
  }

  const pendingSpaceKeys = new Set(personalSpaces.filter(space => space.delete_at || space.archived_at).map(personalSpaceKey));
  const archivedSpaceKeys = new Set(personalSpaces.filter(space => space.archived_at).map(personalSpaceKey));
  const isArchivedBoard = (boardId: number) => {
    const owner = boards.find(item => item.id === boardId);
    return Boolean(owner && archivedSpaceKeys.has(boardSpaceKey(owner)));
  };
  const usablePersonalSpaces = new Set(boards.filter(item => item.corporate_account_id == null)
    .map(boardSpaceKey).filter(key => !pendingSpaceKeys.has(key)));

  async function reloadSpaceNavigation() {
    try {
      const workspace = await getWorkspace();
      const activeId = Number(activeBoardId.current);
      if (!global && !workspace.boards.some((item: Board) => item.id === activeId)) {
        await selectBoard(workspace.board.id, 'all');
        return;
      }
      setBoards(workspace.boards);
      setPersonalSpaces(workspace.personal_spaces ?? []);
      setUndoSpaces(workspace.undo_spaces ?? []);
      if (global) {
        const available = activeSpaceBoards(workspace.boards, workspace.personal_spaces ?? []);
        const next = available.find(item => item.id === activeId) ?? available[0];
        if (next) await selectBoard(next.id, 'all', null, true, false, new Set(available.map(boardSpaceKey)).size > 1);
      }
    } catch (reason) {
      setWorkspaceNotice((reason as Error).message);
    }
  }

  async function saveSpaceSettings(draft: SpaceDraft) {
    if (!spaceSettings) return;
    if (spaceSettings.icon === 'globe') {
      const accent = globalSpace(draft.accent).accent!;
      writeSidebarPreference(globalAccentKey, accent);
      setGlobalAccent(accent);
      setSpaceSettings(null);
      return;
    }
    await updatePersonalSpace(spaceSettings.id, draft, csrfToken);
    setSpaceSettings(null);
    await reloadSpaceNavigation();
  }

  async function deleteSpace(mode: SpaceDeletionMode, password: string) {
    if (!spaceSettings || spaceSettings.icon === 'globe') return;
    const targetKey = personalSpaceKey(spaceSettings);
    const result = await deletePersonalSpace(spaceSettings.id, mode, password, csrfToken);
    setWorkspaceNotice('');
    setSpaceDeletion(false);
    setSpaceSettings(null);
    if (mode === 'immediate') {
      setUndoSpaces(current => [...current.filter(item => item.id !== result.id), result]);
      if (targetKey === spaceKeyForBoard) {
        clearWorkspaceSearch();
        setMobileMenuOpen(false);
        await selectBoard(result.replacement_board_id, 'all');
        return;
      }
    }
    await reloadSpaceNavigation();
  }

  async function undoSpaceDeletion(id: number) {
    await undoPersonalSpaceDeletion(id, csrfToken);
    setUndoSpaces(current => current.filter(space => space.id !== id));
    setSpaceSettings(current => current?.id === id && current.delete_at ? null : current);
    await reloadSpaceNavigation();
  }

  async function archiveSpace(reason: string) {
    if (!spaceSettings || spaceSettings.icon === 'globe') return;
    const targetKey = personalSpaceKey(spaceSettings);
    const result = await archivePersonalSpace(spaceSettings.id, reason, csrfToken);
    setSpaceArchiving(false);
    setSpaceSettings(null);
    if (targetKey === spaceKeyForBoard) {
      clearWorkspaceSearch();
      setMobileMenuOpen(false);
      await selectBoard(result.replacement_board_id, 'all');
    } else await reloadSpaceNavigation();
  }

  async function restoreSpace(id: number) {
    await restorePersonalSpace(id, csrfToken);
    setSpaceSettings(current => current?.id === id && current.archived_at ? null : current);
    if (personalSpaces.filter(space => space.archived_at).length === 1) setSpaceArchiveOpen(false);
    await reloadSpaceNavigation();
  }

  function openBoardCreation() {
    const organization = manageableCorporateAccounts.find(item => item.id === board?.corporate_account_id);
    setMobileMenuOpen(false);
    setBoardFormError('');
    setBoardType(organization ? 'corporate' : 'personal');
    setBoardCorporateAccountId(String(organization?.id ?? manageableCorporateAccounts[0]?.id ?? ''));
    setBoardFormOpen(true);
  }
  const editingBoard = boards.find(item => item.id === editingBoardId);
  const canDeleteEditingBoard = Boolean(editingBoard && boards.some(item => item.id !== editingBoard.id
    && boardSpaceKey(item) === boardSpaceKey(editingBoard)));
  const boardMoveDestinations = editingBoard && editingBoard.corporate_account_id == null ?
    (personalSpaces.some(space => space.is_original) || !boards.some(item => item.corporate_account_id == null && item.personal_space_id == null)
      ? personalSpaces : [originalSpace, ...personalSpaces])
    .filter(space => !space.delete_at && !space.archived_at && personalSpaceKey(space) !== boardSpaceKey(editingBoard))
    .map(space => ({ id: space.is_original || space.id == null ? 'original' : String(space.id), name: space.name, description: space.description })) : [];
  const canMoveEditingBoard = canDeleteEditingBoard && boardMoveDestinations.length > 0;
  const canManageBoard = (item: Board) => !item.corporate_account_id
    || corporateAccounts.some((organization) => organization.id === item.corporate_account_id && organization.role === 'owner');

  return (
    <div className={`workspace-shell${sidebarCollapsed ? ' is-sidebar-collapsed' : ''}${mobileMenuOpen ? ' is-mobile-menu-open' : ''}${registrationArrival ? ' is-registration-arrival' : ''}`} data-theme={theme} data-space-accent={spaceAccent === 'monochrome' ? 'monochrome' : spaceAccent ? 'color' : undefined} style={accentStyle}>
      <div className="workspace-layout">
        <WorkspaceSidebar board={board} boards={boards} personalSpaces={personalSpaces} spaceBoards={spaceBoards} organizations={corporateAccounts} flags={spaceFlags} filter={filter}
          visibility={sidebarVisibility} layout={sidebarLayout} onBoardOrder={order => saveSidebarOrder('boards', order)}
          {...sidebarCounts} storage={storage}
          mobilePomodoro={mobileWorkspace && mobileMenuOpen ? <PomodoroHeader timer={pomodoro} inSidebar /> : undefined}
          onClose={() => setMobileMenuOpen(false)}
          onNavigate={openSidebarPage}
          onBoard={openSidebarBoard}
          global={global} globalSpace={globalSettings} onGlobal={() => {
            clearWorkspaceSearch();
            setMobileMenuOpen(false);
            const anchor = activeBoards.find(item => item.id === board.id) ?? activeBoards[0];
            if (anchor) void selectBoard(anchor.id, 'all', null, true, false, true);
          }}
          onSpace={id => { clearWorkspaceSearch(); setMobileMenuOpen(false); void selectBoard(id, 'all'); }}
          onCreateBoard={openBoardCreation} onCreateSpace={() => setSpaceCreationOpen(true)}
          onBoardSettings={openBoardSettings} canManageBoard={canManageBoard}
          onSpaceSettings={space => { setSpaceSettings(space); setSpaceDeletion(false); setSpaceArchiving(false); }} onCreateFlag={async name => { await createBoardFlag(name); }}
          onRestoreSpace={space => setSpaceSettings(space)}
          onOpenArchive={() => setSpaceArchiveOpen(true)}
          onSettings={() => { if (!frozenSpace) setSidebarSettingsOpen(true); }} />
        {spaceCreationOpen && <CreateSpaceDialog theme={theme} onCreate={createSpace} onClose={() => setSpaceCreationOpen(false)} />}
        {spaceSettings && (spaceSettings.delete_at ? <PendingSpaceDialog space={spaceSettings}
          onClose={() => setSpaceSettings(null)} onUndo={() => undoSpaceDeletion(spaceSettings.id!)} />
          : spaceSettings.archived_at ? <ArchivedSpaceDialog space={spaceSettings}
            onClose={() => setSpaceSettings(null)} onRestore={() => restoreSpace(spaceSettings.id!)} />
          : spaceArchiving ? <ArchiveSpaceDialog space={spaceSettings}
            onClose={() => setSpaceArchiving(false)} onArchive={archiveSpace} />
          : spaceDeletion ? <SpaceDeletionDialog space={spaceSettings} onClose={() => setSpaceDeletion(false)} onDelete={deleteSpace} />
          : <CreateSpaceDialog theme={theme} space={spaceSettings} onCreate={saveSpaceSettings} onClose={() => setSpaceSettings(null)}
            onDelete={spaceSettings.icon === "globe" ? undefined : () => setSpaceDeletion(true)} onArchive={spaceSettings.icon === "globe" ? undefined : () => setSpaceArchiving(true)} canDelete={usablePersonalSpaces.size > 1} />)}
        {spaceArchiveOpen && <SpaceArchiveListDialog spaces={personalSpaces.filter(space => space.archived_at)} boards={boards}
          onClose={() => setSpaceArchiveOpen(false)} onOpen={id => {
            setSpaceArchiveOpen(false); clearWorkspaceSearch(); setMobileMenuOpen(false); void selectBoard(id, 'all');
          }} onRestore={restoreSpace} />}
        {undoSpaces.length > 0 && <div className="workspace-space-undo-stack">
          {undoSpaces.filter(space => !dismissedUndos.includes(space.delete_at)).map(space =>
            <SpaceUndoToast key={space.id + ':' + space.delete_at} space={space}
              onUndo={() => undoSpaceDeletion(space.id)} onDismiss={() => setDismissedUndos(items => [...items, space.delete_at])} />)}
        </div>}
        {sidebarSettingsOpen && !frozenSpace && <SidebarSettingsDialog visibility={sidebarVisibility} layout={sidebarLayout}
          onClose={() => setSidebarSettingsOpen(false)} onSave={(value, layout) => {
            if (!frozenSpace && sidebarLayoutKey) {
              writeSidebarPreference(sidebarLayoutKey, layout);
              setSidebarLayout({ key: sidebarLayoutKey, value: layout });
            }
            if (!frozenSpace && sidebarVisibilityKey) {
              writeSidebarPreference(sidebarVisibilityKey, value);
              setSidebarVisibility({ key: sidebarVisibilityKey, value });
            }
            setSidebarSettingsOpen(false);
          }} />}
        <div className="workspace-content">
      <header className="workspace-header">
        <div className="workspace-header__left">
          {sidebarToggle}
          <button className="mobile-menu-toggle" type="button" aria-label={mobileMenuOpen ? 'Закрыть боковую панель' : 'Открыть боковую панель'} aria-controls="workspace-sidebar" aria-expanded={mobileMenuOpen} onClick={() => { setSidebarCollapsed(false); setMobileMenuOpen((current) => !current); }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
        </div>

        <div className="workspace-header__search">
          {!mobileWorkspace && <PomodoroHeader timer={pomodoro} />}
          <WorkspaceSearch query={searchInput} onQuery={setSearchInput} onSubmit={setSearchQuery} entries={navigationSuggestions} />
        </div>

        <div className="workspace-header__right">
          <ThemeSwitch theme={theme} onChange={() => changeWorkspaceTheme(theme === 'dark' ? 'light' : 'dark')} />
          <div className="workspace-header__notifications"><NotificationsMenu notifications={notifications} unreadCount={unreadCount} onRead={markNotificationRead} busyId={notificationBusyId} error={notificationError} /></div>

          <details className="profile-menu">
            <summary className="profile-menu__trigger" aria-label="Открыть профиль">
              <span className="profile-menu__avatar" aria-hidden="true">{account.avatar ? <img src={account.avatar} alt="" /> : <UserIcon />}</span>
              <span className="profile-menu__identity">
                <span className="profile-menu__name">{account.username}</span>
                <span className="profile-menu__caption">Личный кабинет</span>
              </span>
              <svg className="profile-menu__chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m7 10 5 5 5-5" /></svg>
            </summary>
            <div className="profile-menu__panel">
              <p className="profile-menu__account-type">{accountTypeLabels[account.account_type as keyof typeof accountTypeLabels] || 'Аккаунт'}</p>
              <div className="profile-menu__notifications"><NotificationsMenu notifications={notifications} unreadCount={unreadCount} onRead={markNotificationRead} busyId={notificationBusyId} error={notificationError} /></div>
              <button className="profile-menu__settings" type="button" onClick={openProfileSettings}><SettingsIcon /><span>Настройки аккаунта</span></button>
              <button className="profile-menu__logout" type="button" onClick={handleLogout}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 17l5-5-5-5m5 5H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg><span>Выйти из аккаунта</span></button>
            </div>
          </details>
        </div>
      </header>
      <PomodoroBanner timer={pomodoro} />
      {legacyUpdateRequired && !legacyNoticeDismissed && <aside className="legacy-update-notice" role="status">
        <button className="legacy-update-notice__close" type="button" aria-label="Закрыть предупреждение" onClick={() => setLegacyNoticeDismissed(true)}>×</button>
        <h2>Обновите данные!</h2>
        <p>С 1 ноября 2026 года мы прекращаем поддержку старых аккаунтов. Пройдите регистрацию заново, чтобы сохранить доступ. Ваши доски, списки и задачи останутся на месте.</p>
        <a className="legacy-update-notice__action" href="/pages/register.html?upgrade=1">Обновить</a>
      </aside>}
      {mobileMenuOpen && <button className="mobile-menu-backdrop" type="button" aria-label="Закрыть боковую панель" onClick={() => setMobileMenuOpen(false)} />}

        <main className={`workspace-main${showHome || showCalendar ? ' workspace-main--home' : ''}${showCalendar ? ' workspace-main--calendar' : ''}`} aria-label="Рабочая область" inert={Boolean(frozenSpace) && !showHome}>
          {workspaceNotice && <p className="workspace-notice" role="status">{workspaceNotice}</p>}
          {showHome ? (
            <ConnectedHomeWidgets global={global} key={activeWidgetsKey} storageKey={activeWidgetsKey!} pomodoro={pomodoro} board={board!} boards={global ? activeBoards : boards}
              lists={lists} tasks={tasks} onOpenBoard={id => { void selectBoard(id); }} onOpenTask={openWorkspaceTask}
              renderLayout={(widgets, widgetLayout, onWidgetLayoutChange) => (
                <WorkspaceHome global={global} key={board!.id} board={board!} lists={lists} csrfToken={csrfToken} username={account!.username}
                  inboxCount={sidebarCounts.inboxCount} onInbox={() => updateFilter('inbox')}
                  boards={spaceBoards} flags={flags} onFlagCreated={addCreatedFlag} onTaskCreated={id => void refreshBoardData(id)}
                  onOpenTask={openWorkspaceTask} widgets={widgets}
                  readOnly={Boolean(frozenSpace)} restoreLabel={frozenSpace?.archived_at ? 'Восстановить пространство' : 'Отменить удаление'}
                  onRestoreSpace={() => frozenSpace && setSpaceSettings(frozenSpace)}
                  widgetLayout={widgetLayout} onWidgetLayoutChange={onWidgetLayoutChange}
                  onTaskCompletion={(taskId, completed) => trackCompletion(activeWidgetsKey!, taskId, completed)}
                  onTaskChange={() => refreshBoardData(board!.id)} />
              )} />
          ) : showBoardsPage ? (
            <WorkspaceBoards boards={spaceBoards} onBoard={openSidebarBoard} onCreateBoard={global ? undefined : openBoardCreation}
              canManageBoard={canManageBoard} onManageBoard={openBoardSettings} />
          ) : !searchQuery.trim() && filter === 'trash' ? (
            <WorkspaceTrash global={global} key={String(global) + board.id} boardId={board.id} csrfToken={csrfToken} theme={theme}
              onCleared={() => { void refreshBoardData(board.id).catch(() => {}); }} />
          ) : showCalendar ? (
            <WorkspaceCalendar global={global} filterKey={account ? `todo-inn-calendar-filters-${account.id}-${spaceKeyForBoard}` : undefined} key={board.id} boardId={board.id} boards={spaceBoards} lists={lists} flags={flags} csrfToken={csrfToken}
              onOpenTask={(id, taskId) => { setWorkspaceNotice(''); void selectBoard(id, 'board', taskId, false, true); }}
              onFlagCreated={addCreatedFlag} onTaskCreated={id => void refreshBoardData(id)} />
          ) : !searchQuery.trim() && filter === 'activity'
            ? <div className="workspace-placeholder" role="status">Эта функция пока в разработке</div> : <>
          {!searchQuery.trim() && (filter === 'inbox' || filter === 'important') && <header className="workspace-page-heading">
            <h1 className="workspace-page-heading__title">{filter === 'inbox' ? 'Входящие' : 'Избранное'}</h1>
          </header>}
          {!searchQuery.trim() && !isSpaceView && <section className="list-creator" aria-label="Создать список или заметку">
            <div className="list-creator__mode-row">
              <button className="list-option-button list-creator__mode-toggle" type="button" aria-label={creationMode === 'note' ? uiText.creator.switchToList : uiText.creator.switchToNote} title={creationMode === 'note' ? uiText.creator.switchToList : uiText.creator.switchToNote} aria-pressed={creationMode === 'note'} disabled={saving || noteSaving} onClick={toggleCreationMode}><span className="list-creator__mode-icon is-note" aria-hidden="true"><NoteIcon /></span><span className="list-creator__mode-icon is-list" aria-hidden="true"><ListIcon /></span></button>
              {creationMode === 'list' ? <form className={expanded ? 'is-expanded' : ''} onSubmit={handleCreateList}>
                <div className="list-creator__name-row">
                  <button className="list-creator__cancel" type="button" aria-label={expanded ? 'Отменить создание списка' : 'Ввести название нового списка'} title={expanded ? 'Отменить создание' : uiText.creator.newList} disabled={saving} onClick={() => expanded ? cancelListCreation() : document.getElementById('new-list-name')?.focus()}><PlusIcon /></button>
                  <label className="list-creator__name-field" htmlFor="new-list-name">
                    <input id="new-list-name" name="todo-list-title" type="text" maxLength={80} placeholder={uiText.creator.newList} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" aria-label="Название нового списка" value={name} onChange={(event) => handleNameChange(event.target.value)} />
                  </label>
                  {expanded && creationMode === 'list' && <button className="list-creator__submit" type="submit" disabled={saving}>{saving ? 'Сохраняем…' : 'Создать'}</button>}
                </div>

                {expanded && creationMode === 'list' && (
                <div className="list-creator__options">
                  <div className={`list-creator__toolbar${moreListOptionsOpen ? ' is-more-open' : ''}`}>
                    <button className={`list-option-button${important ? ' is-selected' : ''}`} type="button" aria-pressed={important} aria-label={important ? 'Убрать важность списка' : 'Сделать список важным'} title="Важный список" onClick={() => setImportant((current) => !current)}>
                      <StarIcon />
                    </button>

                    <div className="list-creator__extra-row">
                    <details className="list-description-picker">
                      <summary className="list-option-button" aria-label="Добавить описание списка" title="Описание списка">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 5h14M5 10h14M5 15h9M5 19h6"/></svg>
                      </summary>
                      <div className="list-description-picker__panel">
                        <textarea id="new-list-description" aria-label="Описание нового списка" maxLength={2000} placeholder="Напишите описание" value={listDescription} onChange={(event) => setListDescription(event.target.value)} />
                      </div>
                    </details>

                    <details className="flag-picker" open={flagPickerOpen} onToggle={(event) => setFlagPickerOpen(event.currentTarget.open)}>
                      <summary className={`list-option-button${selectedFlag || newFlagName.trim() ? ' is-selected' : ''}`} aria-label="Назначить флаг" title="Назначить флаг">
                        <FlagIcon color={newFlagName.trim() ? 'blue' : selectedFlag?.color} />
                        <span className="flag-picker__selected-label">{newFlagName ? 'Новый флаг' : selectedFlag?.name || 'Флаг'}</span>
                      </summary>
                      <div className="flag-picker__panel">
                        <p className="flag-picker__title">Выберите флаг</p>
                        <button className={`flag-picker__choice${selectedFlagId === null && !newFlagName ? ' is-selected' : ''}`} type="button" aria-pressed={selectedFlagId === null && !newFlagName} onClick={() => chooseFlag(null)}>Без флага</button>
              <div className="flag-picker__existing">
                          {flags.map((flag) => (
                            <button className={`flag-picker__choice${selectedFlagId === flag.id ? ' is-selected' : ''}`} type="button" key={flag.id} aria-pressed={selectedFlagId === flag.id} onClick={() => chooseFlag(flag.id)}>
                              <FlagIcon color={flag.color} /><span>{flag.name}</span>
                            </button>
                          ))}
                        </div>
                        <label className="flag-picker__custom-label" htmlFor="custom-flag-name">Или создайте свой</label>
                        <div className="flag-picker__create-row"><input className="flag-picker__custom-input" id="custom-flag-name" name="todo-flag-label" type="text" maxLength={40} placeholder="Название флага" autoComplete="off" autoCorrect="off" spellCheck="false" value={newFlagName} onChange={(event) => { setNewFlagName(event.target.value); setSelectedFlagId(null); }} />{newFlagName.trim() && <button className="flag-picker__create-button" type="button" aria-label="Создать флаг" title="Создать флаг" disabled={creatingFlag} onClick={createFlagForNewList}><PlusIcon /></button>}</div>
                      </div>
                    </details>

                    <div className="list-creator__date"><ListDatePicker value={listDate} open={datePickerOpen} onOpenChange={setDatePickerOpen} onChange={setListDate} /></div>
                    </div>

                    <div className="list-theme-picker" role="group" aria-label="Цвет темы списка">
                      {listThemes.map(([value, label]) => (
                        <button className={`list-theme-swatch${selectedTheme === value ? ' is-selected' : ''}`} type="button" data-list-theme={value} aria-label={label} aria-pressed={selectedTheme === value} key={value} onClick={() => setSelectedTheme(value)} />
                      ))}
                    </div>

                    <button className="list-option-button list-creator__more" type="button" aria-label={moreListOptionsOpen ? 'Скрыть дополнительные настройки списка' : 'Показать флаг, описание и дату'} aria-expanded={moreListOptionsOpen} onClick={() => { setMoreListOptionsOpen((current) => !current); setFlagPickerOpen(false); setDatePickerOpen(false); }}><PlusIcon /></button>

                  </div>
                  {feedback && <p className="list-creator__feedback" role="alert">{feedback}</p>}
                </div>
                )}
              </form> : <WorkspaceNoteCreator boardId={board!.id} title={name} onTitleChange={setName} flags={flags} csrfToken={csrfToken} isSaving={noteSaving} onSavingChange={setNoteSaving} onImageError={(message: string) => setWorkspaceNotice(`Заметка создана, изображение не прикреплено: ${message}`)} onCreated={(note: Note) => { if (String(activeBoardId.current) === String(note.board_id)) setNotes((current) => [note, ...current]); }} onFlagCreated={addCreatedFlag} />}
            </div>
          </section>}

          <section ref={boardGrid} className="workspace-lists" aria-label="Списки и заметки">
            {isSpaceView && !searchQuery.trim() && spaceError?.key === spaceKey
              && <p className="workspace-search-results__message is-error" role="alert">{spaceError.message}</p>}
            {isSpaceView && !searchQuery.trim() && !activeSpaceContent && spaceError?.key !== spaceKey
              && <p className="workspace-search-results__message" role="status">Загружаем…</p>}
            {isSpaceView && !searchQuery.trim() && activeSpaceContent && visibleLists.length + visibleNotes.length === 0
              && <p className="workspace-search-results__message" role="status">Здесь пока ничего нет</p>}
            {searchQuery.trim() ? <div className="workspace-search-results" aria-live="polite">
              <div className="workspace-search-results__heading">
                <h1>Результаты поиска</h1>
                <button className="list-option-button" type="button" onClick={clearWorkspaceSearch}>Закрыть поиск</button>
              </div>
              {searchLoading && <p className="workspace-search-results__message">Ищем по доскам…</p>}
              {searchError && <p className="workspace-search-results__message is-error" role="alert">{searchError}</p>}
              {!searchLoading && !searchError && searchResults?.length === 0 && <p className="workspace-search-results__message">Совпадений не найдено</p>}
              {searchResults?.map((result) => <div className="workspace-search-result" data-theme={result.theme} key={`${result.board_id}:${result.id}`}>
                <p className="workspace-search-result__board">{result.board_name}</p>
                <ListCard lists={lists} list={result} tasks={result.tasks} flags={result.flags} boards={spaceBoards} csrfToken={csrfToken} archived={isArchivedBoard(result.board_id)} onTaskCompletion={(id, completed) => recordTaskCompletion(result.board_id, id, completed)} onChange={() => refreshSearchResults().catch((error) => setSearchError((error as Error).message))} onDeleted={removeListFromView} onFlagCreated={addCreatedFlag} onTogglePin={toggleListPinned} onMove={moveListToBoard} />
              </div>)}
            </div> : <ListGrid key={`${board!.id}:${filter}`} lists={visibleLists} notes={visibleNotes} focusRequest={filter === 'board' ? fullscreenTask : null}
              onFocusRequestHandled={() => setFullscreenTask(null)} renderNote={(note, dragHandle, isFullscreen = false) => <WorkspaceNoteCard note={note} flags={global ? flags.filter(flag => flag.board_id === note.board_id) : flags} boards={spaceBoards} onSave={saveNote} onTogglePin={toggleNotePinned} onMove={moveNoteToBoard} onDuplicate={duplicateNote} onDelete={deleteNote} onDrag={dragHandle} isFullscreen={isFullscreen} />} onSwap={isSpaceView ? undefined : reorderWorkspaceCards} onMoveTask={isSpaceView ? undefined : moveTask}>
              {(list, dragHandle, isFullscreen = false) => <ListCard lists={lists} list={list} flags={global ? flags.filter(flag => flag.board_id === list.board_id) : flags} boards={spaceBoards} tasks={tasksByList.get(list.id) || []} csrfToken={csrfToken} archived={isArchivedBoard(list.board_id)} onTaskCompletion={(id, completed) => recordTaskCompletion(list.board_id, id, completed)} onChange={() => refreshBoardData(list.board_id)} onDeleted={removeListFromView} onFlagCreated={addCreatedFlag} onTogglePin={toggleListPinned} onMove={moveListToBoard} dragHandle={dragHandle} isFullscreen={isFullscreen} />}
            </ListGrid>}
          </section>
          </>}
        </main>

      <footer className="workspace-footer">
        <span className="workspace-footer__brand"><span className="workspace-footer__logo-wrap" style={spaceAccent ? { maskImage: `url("${brandLogo}")` } : undefined}>
          <img className="workspace-footer__logo" src={brandLogo} alt="To Do Inn!" />
        </span><span aria-hidden="true">·</span> Пространство для важных дел</span>
        <span className="workspace-footer__links">
          <button type="button" className="workspace-footer__link" aria-haspopup="dialog"
            onClick={() => setReleaseNotesOpen(true)}>Версия {projectVersion}</button>
          <button type="button" className="workspace-footer__link" aria-haspopup="dialog"
            onClick={() => setAboutLinkOpen(true)}>О проекте</button>
        </span>
      </footer>
      {releaseNotesOpen && <ReleaseNotesDialog onClose={() => setReleaseNotesOpen(false)} />}
      {aboutLinkOpen && <WidgetDialog title="Переход на GitHub" canSave saveLabel="Перейти"
        onClose={() => setAboutLinkOpen(false)} onSave={() => {
          window.open('https://github.com/Daniar-cmd/To-Do-Inn', '_blank', 'noopener,noreferrer');
          setAboutLinkOpen(false);
        }}>
        <p className="workspace-footer-dialog__message">Ссылка ведёт на сторонний сайт GitHub.com и откроется в новой вкладке.</p>
      </WidgetDialog>}
        </div>
      </div>
      {(boardFormOpen || boardSettingsOpen) && <div className="board-form-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !creatingBoard) { setBoardFormOpen(false); setBoardSettingsOpen(false); } }}>
        <section className="board-form-dialog" role="dialog" aria-modal="true" aria-labelledby="board-form-title">
          <header className="board-form-dialog__header"><h2 id="board-form-title">{boardSettingsOpen ? 'Настройки доски' : 'Новая доска'}</h2><button type="button" aria-label="Закрыть форму" onClick={() => { setBoardFormOpen(false); setBoardSettingsOpen(false); }} disabled={creatingBoard}>×</button></header>
          <form onSubmit={boardSettingsOpen ? handleUpdateBoard : handleCreateBoard}>
            <label className="board-form-dialog__field"><span>Название доски <b aria-hidden="true">*</b></span><input autoFocus required maxLength={60} value={boardName} onChange={(event) => setBoardName(event.target.value)} placeholder="Например, Домашние дела" /></label>
            <label className="board-form-dialog__field"><span>Описание <small>необязательно</small></span><textarea maxLength={2000} value={boardDescription} onChange={(event) => setBoardDescription(event.target.value)} placeholder="Кратко опишите назначение доски" /></label>
            {!boardSettingsOpen && <fieldset className="board-form-dialog__types type-choice-grid"><legend>Для кого эта доска?</legend>
              {[
                ['personal', 'Личный'],
                ...(manageableCorporateAccounts.length > 0 && (!boardSettingsOpen || Boolean(editingBoard?.corporate_account_id)) ? [['corporate', 'Организации']] : []),
              ].map(([value, label]) => <label className={`board-form-dialog__type type-choice${boardType === value ? ' is-selected' : ''}`} key={value}>
                <input type="radio" name="board-type" value={value} checked={boardType === value} onChange={(event) => { setBoardType(event.target.value); if (event.target.value === 'corporate' && !boardCorporateAccountId) setBoardCorporateAccountId(String(manageableCorporateAccounts[0]?.id || '')); }} />
                <BoardTypeIcon type={value} />
                <span>{label}</span>
              </label>)}
            </fieldset>}
            {!boardSettingsOpen && boardType === 'corporate' && <label className="board-form-dialog__field"><span>Организация</span><select value={boardCorporateAccountId || String(manageableCorporateAccounts[0]?.id || '')} onChange={(event) => setBoardCorporateAccountId(event.target.value)} required>{manageableCorporateAccounts.map((organization) => <option value={organization.id} key={organization.id}>{organization.name}</option>)}</select></label>}
            {boardFormError && <p className="board-form-dialog__error" role="alert">{boardFormError}</p>}
            {boardSettingsOpen && !canDeleteEditingBoard && <small className="board-form-dialog__delete-note">Нельзя удалить последнюю доску пространства.</small>}
            {boardSettingsOpen && boardMoveOpen && <MoveDestinationPicker title="Переместить доску в пространство" destinations={boardMoveDestinations} disabled={creatingBoard}
              onClose={() => setBoardMoveOpen(false)} onError={setBoardFormError} onMove={async id => {
                if (!editingBoardId) return;
                await updateWorkspace({ action: 'move_board', board_id: editingBoardId, target_space_id: id === 'original' ? null : Number(id) }, csrfToken);
                clearWorkspaceSearch();
                setMobileMenuOpen(false);
                setBoardSettingsOpen(false);
                await selectBoard(editingBoardId, 'all', null, true);
              }} />}
            <div className="board-form-dialog__actions">
              {boardSettingsOpen && <div className="board-form-dialog__lifecycle-actions">
                <button className="workspace-card-settings__action is-danger" type="button" aria-label="Удалить доску" onClick={() => { setBoardDeleteError(''); setBoardDeleteTarget(editingBoard ?? null); }} disabled={creatingBoard || !canDeleteEditingBoard}><SidebarIcon name="trash" /></button>
                <button className="workspace-card-settings__action" type="button" aria-label="Архивировать доску — пока недоступно" disabled><SidebarIcon name="archive" /></button>
                <button className="workspace-card-settings__action" type="button" aria-label="Копировать доску" onClick={() => void handleCopyBoard()} disabled={creatingBoard}><SidebarIcon name="copy" /></button>
                <button className="workspace-card-settings__action" type="button" aria-label="Переместить доску" aria-expanded={boardMoveOpen} onClick={() => setBoardMoveOpen(value => !value)} disabled={creatingBoard || !canMoveEditingBoard}><SidebarIcon name="boards" /></button>
              </div>}
              <button type="button" onClick={() => { setBoardFormOpen(false); setBoardSettingsOpen(false); }} disabled={creatingBoard}>Отмена</button><button type="submit" disabled={creatingBoard}>{copyingBoard ? 'Копируем…' : creatingBoard ? (boardSettingsOpen ? 'Сохраняем…' : 'Создаём…') : (boardSettingsOpen ? 'Сохранить' : 'Создать доску')}</button>
            </div>
          </form>
        </section>
      </div>}
      {inviteDialogOpen && <div className="board-form-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !inviting) setInviteDialogOpen(false); }}>
        <section className="board-form-dialog" role="dialog" aria-modal="true" aria-labelledby="invite-member-title">
          <header className="board-form-dialog__header"><h2 id="invite-member-title">Пригласить участника</h2><button type="button" aria-label="Закрыть форму" onClick={() => setInviteDialogOpen(false)} disabled={inviting}>×</button></header>
          <form onSubmit={handleInviteMember}>
            {manageableCorporateAccounts.length > 1 && <label className="board-form-dialog__field"><span>Организация</span><select value={inviteAccountId} onChange={(event) => setInviteAccountId(event.target.value)}>{manageableCorporateAccounts.map((organization) => <option value={organization.id} key={organization.id}>{organization.name}</option>)}</select></label>}
            <label className="board-form-dialog__field"><span>Логин или e-mail</span><input autoFocus required maxLength={254} value={inviteIdentifier} onChange={(event) => setInviteIdentifier(event.target.value)} placeholder="@username или name@example.com" /></label>
            <label className="board-form-dialog__field"><span>Роль</span><select value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}><option value="admin">admin</option><option value="manager">manager</option><option value="support">support</option></select></label>
            {inviteMessage && <p className="board-form-dialog__error" role="status">{inviteMessage}</p>}
            <div className="board-form-dialog__actions"><button type="button" onClick={() => setInviteDialogOpen(false)} disabled={inviting}>Закрыть</button><button type="submit" disabled={inviting}>{inviting ? 'Отправляем…' : 'Отправить приглашение'}</button></div>
          </form>
        </section>
      </div>}
      {boardDeleteTarget && <div className="board-delete-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deletingBoard) setBoardDeleteTarget(null); }}>
        <section className="board-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="board-delete-title">
          <h2 id="board-delete-title">Удалить доску?</h2>
          <p>Доска «{boardDeleteTarget.name}», все её списки и задачи будут удалены без возможности восстановления.</p>
          {boardDeleteError && <p className="board-delete-dialog__error" role="alert">{boardDeleteError}</p>}
          <div className="board-delete-dialog__actions"><button type="button" onClick={() => setBoardDeleteTarget(null)} disabled={deletingBoard}>Отмена</button><button type="button" onClick={handleDeleteBoard} disabled={deletingBoard}>{deletingBoard ? 'Удаляем…' : 'Удалить доску'}</button></div>
        </section>
      </div>}
      {profileSettingsOpen && <div className="profile-settings-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !profileSaving) setProfileSettingsOpen(false); }}>
        <section className="profile-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-settings-title">
          <header className="profile-settings-dialog__header"><div><p>АККАУНТ</p><h2 id="profile-settings-title">Настройки профиля</h2></div><button type="button" aria-label="Закрыть настройки" onClick={() => setProfileSettingsOpen(false)} disabled={profileSaving}>×</button></header>
          {!profileDraft && !profileError && <p className="profile-settings-dialog__loading" role="status">Загружаем настройки…</p>}
          {profileError && !profileDraft && <p className="profile-settings-dialog__error" role="alert">{profileError}</p>}
          {profileDraft && <form onSubmit={saveProfileSettings}>
            <section className="profile-settings-dialog__avatar-section" aria-label="Аватар профиля">
              <span className="profile-settings-dialog__avatar">{profileDraft.avatar ? <img src={profileDraft.avatar} alt="Аватар профиля" /> : <UserIcon />}</span>
              <div><strong>Фото профиля</strong><p>{uiText.uploads.avatarFormats}</p><div className="profile-settings-dialog__avatar-actions"><label className="profile-settings-dialog__file-button">{profileDraft.avatar ? 'Изменить фото' : 'Загрузить фото'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarFile} /></label>{profileDraft.avatar && <button type="button" onClick={() => { setProfileDraft((current) => current ? ({ ...current, avatar: null }) : current); setAvatarChanged(true); }}>Удалить</button>}</div></div>
            </section>
            <label className="profile-settings-dialog__field"><span>Логин</span><input value={profileDraft.username} disabled title="Изменение логина временно недоступно" /><small>Логин также используется для входа.</small></label>
            <div className="profile-settings-dialog__two-columns">
              <label className="profile-settings-dialog__field"><span>Основная почта</span><input type="email" maxLength={254} autoComplete="email" value={profileDraft.email} disabled title="Изменение почты временно недоступно" placeholder="name@example.com" /></label>
              <label className="profile-settings-dialog__field"><span>Дополнительная почта</span><input type="email" maxLength={254} autoComplete="email" value={profileDraft.secondary_email} disabled title="Изменение почты временно недоступно" placeholder="name@example.com" /></label>
            </div>
            <label className="profile-settings-dialog__field"><span>О себе</span><textarea maxLength={1200} value={profileDraft.about} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, about: event.target.value }) : current)} placeholder="Расскажите немного о себе" /></label>
            <label className="profile-settings-dialog__field"><span>GitHub</span><span className="profile-settings-social"><svg className="is-github" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 1.7 2.61 1.21 3.25.93.1-.72.39-1.21.71-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.06 1.15a10.6 10.6 0 0 1 5.57 0c2.12-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.12 2.96.71.78 1.14 1.78 1.14 3.01 0 4.29-2.62 5.23-5.11 5.5.4.35.75 1.03.75 2.08v3.09c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z"/></svg><input type="url" maxLength={255} value={profileDraft.github_url} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, github_url: event.target.value }) : current)} placeholder="https://github.com/username" /></span></label>
            <label className="profile-settings-dialog__field"><span>Telegram</span><span className="profile-settings-social"><svg className="is-telegram" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.7 3.3 18.5 20c-.24 1.18-.87 1.47-1.76.91l-4.86-3.58-2.35 2.26c-.26.26-.48.48-.98.48l.35-4.94 8.99-8.12c.39-.35-.08-.55-.6-.2L6.17 13.87l-4.8-1.5c-1.04-.33-1.06-1.04.22-1.55L20.38 3.1c.86-.32 1.61.2 1.33.2Z"/></svg><input type="url" maxLength={255} value={profileDraft.telegram_url} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, telegram_url: event.target.value }) : current)} placeholder="https://t.me/username" /></span></label>
            <label className="profile-settings-dialog__field"><span>Тема по умолчанию</span><select value={profileDraft.preferred_theme} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, preferred_theme: event.target.value }) : current)}><option value="light">Светлая</option><option value="dark">Тёмная</option><option value="system">Как в системе</option></select></label>
            <details className="profile-settings-dialog__password"><summary>Изменить пароль</summary><div className="profile-settings-dialog__password-fields"><p>После смены пароля потребуется войти заново на всех устройствах.</p><label className="profile-settings-dialog__field"><span>Текущий пароль</span><input type="password" autoComplete="current-password" value={profileDraft.current_password} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, current_password: event.target.value }) : current)} /></label><div className="profile-settings-dialog__two-columns"><label className="profile-settings-dialog__field"><span>Новый пароль</span><input type="password" autoComplete="new-password" value={profileDraft.new_password} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, new_password: event.target.value }) : current)} /></label><label className="profile-settings-dialog__field"><span>Повторите новый пароль</span><input type="password" autoComplete="new-password" value={profileDraft.confirm_password} onChange={(event) => setProfileDraft((current) => current ? ({ ...current, confirm_password: event.target.value }) : current)} /></label></div></div></details>
            {profileError && <p className="profile-settings-dialog__error" role="alert">{profileError}</p>}
            <div className="profile-settings-dialog__actions"><button type="button" onClick={() => setProfileSettingsOpen(false)} disabled={profileSaving}>Отмена</button><button type="submit" disabled={profileSaving}>{profileSaving ? 'Сохраняем…' : 'Сохранить'}</button></div>
          </form>}
        </section>
      </div>}
    </div>
  );
}
