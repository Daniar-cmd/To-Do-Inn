import type { List, SpaceDeletionMode, Task, UndoSpace, WorkspaceHomeData } from './workspace/types.ts';

const authEndpoint = '/api/auth.php';
const workspaceEndpoint = '/api/workspace.php';
const profileEndpoint = '/api/profile.php';
type ApiError = Error & { status?: number; isApiError?: boolean };
type RequestOptions = { method?: string; data?: Record<string, unknown>; csrfToken?: string; signal?: AbortSignal };
let sessionRequest: Promise<any> | null = null;
const pendingListDeletions = new Map<string, Promise<any>>();

async function readResponse(response: Response) {
  let result;
  try {
    result = await response.json();
  } catch {
    const error: ApiError = new Error('Не удалось прочитать ответ сервера. Попробуйте позже.');
    error.status = response.status;
    throw error;
  }
  if (!response.ok || result?.success !== true) {
    const error: ApiError = new Error(typeof result?.error === 'string' ? result.error : 'Не удалось выполнить запрос. Попробуйте позже.');
    error.status = response.status;
    error.isApiError = result?.success === false;
    throw error;
  }
  return result.data;
}

async function request(endpoint: string, { method = 'GET', data, csrfToken, signal }: RequestOptions = {}) {
  const options: RequestInit = { method, credentials: 'same-origin' };
  if (signal) options.signal = signal;
  if (data !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(data);
  }
  if (csrfToken !== undefined) options.headers = { ...options.headers, 'X-CSRF-Token': csrfToken };
  const response = await fetch(endpoint, options);
  if (response.status === 401 && typeof window !== 'undefined'
      && window.location.pathname === '/pages/workspace.html') {
    window.location.replace('/');
  }
  return readResponse(response);
}

export function getSession() {
  // App and the auth form mount together. Share their initial request so a cookie-less
  // visit cannot create two sessions and pair one session's cookie with the other's CSRF token.
  // Do not cache settled responses: login/logout rotate the session and token.
  if (!sessionRequest) {
    sessionRequest = request(authEndpoint)
      .finally(() => { sessionRequest = null; });
  }
  return sessionRequest;
}

export async function getProfile() {
  return request(profileEndpoint);
}

export async function updateProfile(data: Record<string, unknown>, csrfToken: string) {
  return request(profileEndpoint, { method: 'POST', data, csrfToken });
}

export async function sendAuthRequest(action: string, data: Record<string, unknown>, csrfToken: string) {
  return request(authEndpoint, { method: 'POST', data: { action, ...data }, csrfToken });
}

export async function getWorkspace(boardId: number | string | null = null, { signal, global = false }: { signal?: AbortSignal; global?: boolean } = {}) {
  const query = boardId === null ? '' : `?${new URLSearchParams({ board_id: String(boardId) })}`;
  return request(`${workspaceEndpoint}${query}${global && query ? "&scope=global" : ""}`, { signal });
}

export function getWorkspaceHome(boardId: number, month: string, currentWeek: string, signal: AbortSignal, global = false): Promise<WorkspaceHomeData> {
  const params = new URLSearchParams({ board_id: String(boardId), view: 'home', month, current_week: currentWeek });
  if (global) params.set("scope", "global");
  return request(workspaceEndpoint + '?' + params, { signal });
}

export type TrashedList = {
  id: number; name: string; board_name: string; deleted_at: string; task_count: number;
  list: List; tasks: Task[];
};

export function getWorkspaceTrash(boardId: number, signal: AbortSignal, global = false): Promise<{ lists: TrashedList[] }> {
  const query = new URLSearchParams({ board_id: String(boardId), view: 'trash' });
  if (global) query.set("scope", "global");
  return request(`${workspaceEndpoint}?${query}`, { signal });
}

export function getWorkspaceSpaceView(boardId: number, view: string, signal: AbortSignal, global = false) {
  const params = new URLSearchParams({ board_id: String(boardId), view });
  if (global) params.set("scope", "global");
  return request(workspaceEndpoint + '?' + params, { signal });
}

export async function searchWorkspace(query: string, { signal }: { signal?: AbortSignal } = {}) {
  const params = new URLSearchParams({ search: query });
  return request(`${workspaceEndpoint}?${params}`, { signal });
}

export async function createTaskList(data: Record<string, unknown>, csrfToken: string) {
  return request(workspaceEndpoint, { method: 'POST', data: { action: 'create_list', ...data }, csrfToken });
}

export async function createWorkspaceNote(data: Record<string, unknown>, csrfToken: string) {
  return request(workspaceEndpoint, { method: 'POST', data: { action: 'create_note', ...data }, csrfToken });
}

export async function uploadNoteImage(noteId: number | string, file: File, offset: number, csrfToken: string) {
  const data = new FormData();
  data.append('image', file);
  data.append('offset', String(offset));
  const response = await fetch(`/api/notes/${noteId}/image`, {
    method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrfToken }, body: data,
  });
  return readResponse(response);
}

export async function removeNoteImage(noteId: number | string, csrfToken: string) {
  const response = await fetch(`/api/notes/${noteId}/image`, {
    method: 'DELETE', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrfToken },
  });
  return readResponse(response);
}

export async function createPersonalSpace(data: Record<string, unknown>, csrfToken: string): Promise<{ board_id: number }> {
  return request(workspaceEndpoint, { method: 'POST', data: { action: 'create_space', ...data }, csrfToken });
}

export function updatePersonalSpace(spaceId: number | null, fields: Record<string, unknown>, csrfToken: string) {
  return updateWorkspace({ ...fields, action: 'update_space', space_id: spaceId }, csrfToken);
}

export function deletePersonalSpace(spaceId: number | null, mode: SpaceDeletionMode, password: string, csrfToken: string): Promise<UndoSpace & { replacement_board_id: number }> {
  return updateWorkspace({ action: 'delete_space', space_id: spaceId, mode, password }, csrfToken);
}

export function undoPersonalSpaceDeletion(spaceId: number, csrfToken: string) {
  return updateWorkspace({ action: 'undo_space_deletion', space_id: spaceId }, csrfToken);
}

export function archivePersonalSpace(spaceId: number | null, reason: string, csrfToken: string): Promise<{ id: number; archived_at: string; replacement_board_id: number }> {
  return updateWorkspace({ action: 'archive_space', space_id: spaceId, reason }, csrfToken);
}

export function restorePersonalSpace(spaceId: number, csrfToken: string): Promise<{ id: number }> {
  return updateWorkspace({ action: 'restore_space', space_id: spaceId }, csrfToken);
}

export async function createBoard(data: Record<string, unknown>, csrfToken: string) {
  return request(workspaceEndpoint, { method: 'POST', data: { action: 'create_board', ...data }, csrfToken });
}

export async function deleteBoard(boardId: number | string, csrfToken: string) {
  const query = new URLSearchParams({ board_id: String(boardId) });
  return request(`${workspaceEndpoint}?${query}`, { method: 'DELETE', csrfToken });
}

export async function updateWorkspace(data: Record<string, unknown>, csrfToken: string) {
  return request(workspaceEndpoint, { method: 'POST', data, csrfToken });
}

export function deleteTaskList(listId: number | string, csrfToken: string) {
  const key = `${csrfToken}:${listId}`;
  if (pendingListDeletions.has(key)) return pendingListDeletions.get(key);
  const query = new URLSearchParams({ list_id: String(listId) });
  const deletion = request(`${workspaceEndpoint}?${query}`, { method: 'DELETE', csrfToken })
    .finally(() => pendingListDeletions.delete(key));
  pendingListDeletions.set(key, deletion);
  return deletion;
}
