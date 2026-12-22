import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { moveEvent, resizeEvent, type Edge } from './weekSchedule.ts';
import type { HomeCalendarEvent } from './types.ts';

type Ghost = { left: number; top: number; width: number; height: number };
type Preview = { ghost?: Ghost; source: HomeCalendarEvent; next: HomeCalendarEvent; edge?: Edge };

export function useWeekDrag(week: string, save: (source: HomeCalendarEvent, next: HomeCalendarEvent) => Promise<void>, verticalOnly = false) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const cancel = useRef<() => void>(undefined);
  const suppressClick = useRef(false);
  const saving = useRef(false);
  useEffect(() => {
    setError('');
    return () => cancel.current?.();
  }, [week]);

  function begin(e: MouseEvent<HTMLButtonElement>, source: HomeCalendarEvent, close: () => void) {
    if (e.button !== 0 || e.ctrlKey || saving.current || verticalOnly && !source.time) return;
    cancel.current?.();
    suppressClick.current = false;
    const edge = (e.target as HTMLElement).dataset.edge as Edge | undefined;
    const pane = e.currentTarget.closest<HTMLElement>('.calendar-week')!;
    const columns = [...pane.querySelectorAll<HTMLElement>('.calendar-week__column')];
    const startY = e.clientY - columns[0].getBoundingClientRect().top;
    const origin = e.currentTarget.getBoundingClientRect();
    let active = false;
    let next = source;
    let frame = 0;
    let x = e.clientX;
    let y = e.clientY;

    function update() {
      const bounds = pane.getBoundingClientRect();
      const beforeX = pane.scrollLeft;
      const beforeY = pane.scrollTop;
      if (!edge && !verticalOnly) pane.scrollLeft += x < bounds.left + 20 ? -7 : x > bounds.right - 20 ? 7 : 0;
      if (source.time) {
        const top = bounds.top + (pane.querySelector('.calendar-week__all')?.clientHeight ?? 0);
        pane.scrollTop += y < top + 16 ? -7 : y > bounds.bottom - 16 ? 7 : 0;
      }
      const rect = columns[0].getBoundingClientRect();
      const delta = Math.round((y - rect.top - startY) * 96 / rect.height) * 15;
      if (edge) {
        next = resizeEvent(source, edge, delta);
      } else if (verticalOnly) {
        next = y >= bounds.top && y <= bounds.bottom ? moveEvent(source, source.date, delta) : source;
      } else {
        const target = columns.find(column => {
          const box = column.getBoundingClientRect();
          return x >= box.left && x < box.right;
        });
        next = target && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
          ? moveEvent(source, target.dataset.date!, delta) : source;
      }
      const ghost = edge ? undefined : {
        left: verticalOnly ? origin.left : origin.left + x - e.clientX,
        top: origin.top + y - e.clientY,
        width: origin.width,
        height: origin.height,
      };
      setPreview({ source, next, edge, ghost });
      if (beforeX !== pane.scrollLeft || beforeY !== pane.scrollTop) frame = requestAnimationFrame(update);
    }

    function move(event: globalThis.MouseEvent) {
      x = event.clientX;
      y = event.clientY;
      if (!active && Math.max(edge || verticalOnly ? 0 : Math.abs(x - e.clientX), edge || source.time ? Math.abs(y - e.clientY) : 0) < 4) return;
      if (!active) {
        active = true;
        suppressClick.current = true;
        setError('');
        close();
      }
      cancelAnimationFrame(frame);
      update();
    }
    function stop() {
      cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', finish);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', stop);
      cancel.current = undefined;
      setPreview(undefined);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') stop();
    }
    async function finish(event: globalThis.MouseEvent) {
      if (event.button !== 0) return;
      if (active) move(event);
      stop();
      if (!active || (source.date === next.date && source.time?.slice(0, 5) === next.time?.slice(0, 5)
          && source.duration_minutes === next.duration_minutes)) return;
      saving.current = true;
      setPreview({ source, next, edge });
      try {
        await save(source, next);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Не удалось сохранить расписание.');
      } finally {
        saving.current = false;
        setPreview(undefined);
      }
    }
    cancel.current = stop;
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', stop);
  }
  return { preview, begin, suppressClick, error };
}
