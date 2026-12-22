import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { maxTaskDuration, taskEndTime } from './taskTime.ts';

const step = 15;

export function clockLabel(minute: number) {
  return minute === maxTaskDuration ? '24:00' : taskEndTime('00:00', minute);
}

export function useWeekSelection(onCreate: (day: string, start: string, duration: number) => void) {
  const [selection, setSelection] = useState<{ day: string; start: number; end: number }>();
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), []);

  function begin(event: MouseEvent<HTMLDivElement>, day: string) {
    if (event.button !== 0 || event.ctrlKey || event.target !== event.currentTarget) return;
    event.preventDefault();
    cancel.current?.();
    const column = event.currentTarget;
    const scroller = column.closest<HTMLElement>('.calendar-week')!;
    const origin = event.clientY;
    let pointer = origin;
    let frame = 0;
    let dragging = false;

    function minuteAt(y: number) {
      const rect = column.getBoundingClientRect();
      const minute = Math.round((y - rect.top) / rect.height * maxTaskDuration / step) * step;
      return Math.max(0, Math.min(maxTaskDuration, minute));
    }
    const anchor = minuteAt(origin);

    function range() {
      const cursor = minuteAt(pointer);
      const start = Math.min(anchor, cursor, maxTaskDuration - step);
      return { day, start, end: Math.max(anchor, cursor, start + step) };
    }
    function update() {
      const rect = scroller.getBoundingClientRect();
      const top = rect.top + (scroller.querySelector('.calendar-week__all')?.clientHeight ?? 0);
      const speed = pointer < top + 20 ? -8 : pointer > rect.bottom - 20 ? 8 : 0;
      const before = scroller.scrollTop;
      if (speed) scroller.scrollTop += speed;
      const next = range();
      setSelection(last => last?.start === next.start && last.end === next.end ? last : next);
      if (before !== scroller.scrollTop) frame = requestAnimationFrame(update);
    }
    function move(e: globalThis.MouseEvent) {
      pointer = e.clientY;
      if (!dragging && Math.abs(pointer - origin) < 4) return;
      dragging = true;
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
      setSelection(undefined);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') stop();
    }
    function finish(e: globalThis.MouseEvent) {
      if (e.button !== 0) return;
      pointer = e.clientY;
      stop();
      if (!dragging) return;
      const { start, end } = range();
      onCreate(day, clockLabel(start), end - start);
    }
    cancel.current = stop;
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', stop);
  }
  return { selection, begin };
}
