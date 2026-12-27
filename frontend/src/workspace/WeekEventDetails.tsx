import { useLayoutEffect, useRef } from 'react';
import { CloseIcon, PencilIcon, FolderIcon, TimerIcon } from '../ui/icons.tsx';
import { taskEndTime } from './taskTime.ts';
import type { HomeCalendarEvent } from './types.ts';

const longDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });

export function interval(event: HomeCalendarEvent) {
  if (!event.time) return 'Весь день';
  const start = event.time.slice(0, 5);
  if (!event.duration_minutes) return start;
  const end = taskEndTime(start, event.duration_minutes);
  return start + ' – ' + end + (end <= start ? ' (+1 день)' : '');
}

export function WeekEventDetails({ entry, anchor, onEdit, onClose, onOpenTask }: {
  entry: HomeCalendarEvent;
  anchor: HTMLButtonElement;
  onEdit: () => void;
  onClose: () => void;
  onOpenTask: (boardId: number, taskId: number) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = panel.current!;
    element.showPopover();
    function place() {
      const row = anchor.getBoundingClientRect();
      const calendar = anchor.closest('.calendar-week');
      if (!calendar) {
        element.hidePopover();
        return;
      }
      const bounds = calendar.getBoundingClientRect();
      const top = Math.max(bounds.top, row.top, 0);
      const bottom = Math.min(row.bottom, bounds.bottom, window.innerHeight);
      const left = Math.max(bounds.left, row.left, 0);
      const right = Math.min(row.right, bounds.right, window.innerWidth);
      if (bottom <= top || right <= left) {
        element.hidePopover();
        return;
      }
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const centerX = (left + right) / 2;
      const centerY = (top + bottom) / 2;
      const clamp = (value: number, size: number, limit: number) => Math.max(12, Math.min(value, limit - size - 12));
      const side = right + width + 24 <= window.innerWidth ? 'right' : left >= width + 24 ? 'left'
        : window.innerHeight - bottom >= top ? 'below' : 'above';
      const horizontal = side === 'right' || side === 'left';
      const x = side === 'right' ? right + 12 : side === 'left' ? left - width - 12 : clamp(centerX - width / 2, width, window.innerWidth);
      const y = clamp(horizontal ? centerY - height / 2 : side === 'above' ? top - height - 12 : bottom + 12, height, window.innerHeight);
      element.dataset.side = side;
      element.style.left = x + 'px';
      element.style.top = y + 'px';
      element.style.setProperty('--tip', clamp(horizontal ? centerY - y : centerX - x, 0, horizontal ? height : width) + 'px');
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      if (element.matches(':popover-open')) element.hidePopover();
    };
  }, [anchor]);

  return <div className="calendar-week__details" ref={panel} popover="auto" role="dialog" aria-label={entry.title}
    data-list-theme={entry.list_theme} onToggle={event => { if (event.newState === 'closed') onClose(); }}>
    <div className="calendar-week__details-content">
      <header>
        <h3>{entry.title}</h3>
        <div className="calendar-week__actions">
          {!entry.is_projected && <button type="button" aria-label="Редактировать задачу" title="Редактировать" onClick={onEdit}><PencilIcon /></button>}
          <button type="button" aria-label="Закрыть окно" title="Закрыть" onClick={onClose}><CloseIcon /></button>
        </div>
      </header>
      <div><TimerIcon /><span>{entry.is_deadline && 'Дедлайн · '}{longDate.format(new Date(entry.date + 'T12:00:00'))}<strong>{interval(entry)}</strong></span></div>
      <div><FolderIcon />{entry.board_name}</div>
      {entry.description.trim() && <p>{entry.description}</p>}
      <button type="button" className="list-option-button" onClick={() => { onClose(); onOpenTask(entry.board_id, entry.id); }}>Открыть задачу</button>
    </div>
  </div>;
}
