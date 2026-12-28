import { boardSpaceKey } from '../navigation/personalSpaces.ts';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { getWorkspace } from '../../api.ts';
import type { Board, List, Task } from '../types.ts';
import { HomeWidgets } from './HomeWidgets.tsx';
import type { Pomodoro } from '../pomodoro/usePomodoro.ts';
import { readWidgets, updateWidgets, widgetCompletionEvent, type BoardTasks, type WidgetCompletion, type WidgetSettings } from './homeWidgetsData.ts';

export function ConnectedHomeWidgets({ global = false, storageKey, pomodoro, board, boards, lists, tasks, onOpenBoard, onOpenTask, renderLayout }: {
  global?: boolean;
  storageKey: string; pomodoro: Pomodoro; board: Board; boards: Board[]; lists: List[]; tasks: Task[];
  renderLayout: NonNullable<ComponentProps<typeof HomeWidgets>['renderLayout']>;
  onOpenBoard: (boardId: number) => void; onOpenTask: (boardId: number, taskId: number) => void;
}) {
  const [settings, setSettings] = useState(() => readWidgets(storageKey));
  const [now, setNow] = useState(() => new Date());
  const [snapshots, setSnapshots] = useState(new Map<number, BoardTasks>());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  const taskChanges = useRef(new Map<number, boolean>());
  const space = boardSpaceKey(board);
  const visibleBoards = global ? boards : boards.filter(item => boardSpaceKey(item) === space);
  const remoteIds = global ? '' : visibleBoards.filter(item => item.id !== board.id).map(item => item.id).join(',');

  useEffect(() => {
    function onCompletion(event: Event) {
      const { key, taskId, completed } = (event as CustomEvent<WidgetCompletion>).detail;
      if (key !== storageKey) return;
      taskChanges.current.set(taskId, completed);
      setSettings(readWidgets(storageKey));
    }
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey) setSettings(readWidgets(storageKey));
    }
    window.addEventListener(widgetCompletionEvent, onCompletion);
    window.addEventListener('storage', onStorage);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.removeEventListener(widgetCompletionEvent, onCompletion);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
    };
  }, [storageKey]);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setLoading(Boolean(remoteIds));
    setSnapshots(new Map());
    async function readBoards() {
      for (const rawId of remoteIds.split(',').filter(Boolean)) {
        const id = Number(rawId);
        try {
          const result = await getWorkspace(id, { signal: controller.signal });
          if (controller.signal.aborted) return;
          setSnapshots(current => new Map(current).set(id, { lists: result.lists, tasks: result.tasks ?? [] }));
        } catch (reason) {
          if (controller.signal.aborted) return;
          setError(true);
          if ((reason as { status?: number }).status === 429) break;
        }
      }
      if (!controller.signal.aborted) setLoading(false);
    }
    void readBoards();
    return () => controller.abort();
  }, [remoteIds, version]);

  const data = new Map(snapshots).set(board.id, { lists, tasks });
  if (global) {
    const owners = new Map(lists.map(list => [list.id, list.board_id]));
    for (const item of visibleBoards) {
      data.set(item.id, {
        lists: lists.filter(list => list.board_id === item.id),
        tasks: tasks.filter(task => owners.get(task.list_id) === item.id),
      });
    }
  }
  if (taskChanges.current.size) {
    for (const [id, snapshot] of data) {
      data.set(id, { ...snapshot, tasks: snapshot.tasks.map(task => taskChanges.current.has(task.id)
        ? { ...task, is_completed: taskChanges.current.get(task.id)! } : task) });
    }
  }

  return <HomeWidgets settings={settings} pomodoro={pomodoro} boards={visibleBoards} data={data} now={now} loading={loading} error={error}
    onChange={(updater: (value: WidgetSettings) => WidgetSettings) => setSettings(updateWidgets(storageKey, updater))}
    onRetry={() => setVersion(current => current + 1)} onOpenBoard={onOpenBoard} onOpenTask={onOpenTask} renderLayout={renderLayout} />;
}
