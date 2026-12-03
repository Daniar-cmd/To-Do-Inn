import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { moveSidebarItem } from './sidebarSettings.ts';

const holdMs = 420;
const moveTolerance = 8;
const edgeSize = 28;

type Gesture = {
  pointerId: number;
  pointerType: string;
  id: string;
  x: number;
  y: number;
  order: string[];
  started: boolean;
  timer: number;
};

export function useSidebarOrder(onChange: (order: string[]) => void, scope: string | null) {
  const group = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const commitOrder = useRef(onChange);
  const [preview, setPreview] = useState<{ id: string; order: string[] } | null>(null);

  useEffect(() => { commitOrder.current = onChange; }, [onChange]);
  useEffect(() => {
    const element = group.current;
    if (!element) return;
    const region = element.closest('.workspace-navigation__scroll');
    let scrollFrame = 0;

    function place(current: Gesture) {
      const rows = Array.from(element!.querySelectorAll<HTMLElement>('[data-order-id]'));
      const source = rows.find(row => row.dataset.orderId === current.id)?.getBoundingClientRect();
      const limit = region?.getBoundingClientRect();
      if (!source || current.x < source.left - edgeSize || current.x > source.right + edgeSize
        || (limit && (current.y < limit.top || current.y > limit.bottom))) return;
      const target = rows.find(row => {
        const bounds = row.getBoundingClientRect();
        if (current.y < bounds.top || current.y >= bounds.bottom || row.dataset.orderId === current.id) return false;
        const center = bounds.top + bounds.height / 2;
        return bounds.top > source.top ? current.y >= center : current.y <= center;
      });
      if (!target) return;
      current.order = moveSidebarItem(current.order, current.order.indexOf(current.id), current.order.indexOf(target.dataset.orderId!));
      setPreview({ id: current.id, order: current.order });
    }

    function scrollAtEdge() {
      const current = gesture.current;
      if (!region || !current?.started) return;
      const bounds = region.getBoundingClientRect();
      if (current.x < bounds.left - edgeSize || current.x > bounds.right + edgeSize
        || current.y < bounds.top || current.y > bounds.bottom) return;
      const distance = current.y < bounds.top + edgeSize ? current.y - bounds.top - edgeSize
        : Math.max(0, current.y - (bounds.bottom - edgeSize));
      if (distance === 0) return;
      region.scrollTop += Math.sign(distance) * Math.ceil(Math.abs(distance) / 4);
      place(current);
      scrollFrame = window.requestAnimationFrame(scrollAtEdge);
    }

    function finish(commit: boolean) {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      window.clearTimeout(current.timer);
      window.cancelAnimationFrame(scrollFrame);
      if (!current.started) return;
      suppressClick.current = true;
      setPreview(null);
      if (commit) commitOrder.current(current.order);
    }

    function move(event: PointerEvent) {
      const current = gesture.current;
      if (!current || event.pointerId !== current.pointerId) return;
      if (!current.started) {
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > moveTolerance) finish(false);
        return;
      }
      current.x = event.clientX;
      current.y = event.clientY;
      place(current);
      window.cancelAnimationFrame(scrollFrame);
      scrollAtEdge();
    }

    function end(event: PointerEvent) {
      if (gesture.current?.pointerId === event.pointerId) finish(event.type === 'pointerup');
    }

    function lockTouch(event: TouchEvent) {
      if (gesture.current?.started && gesture.current.pointerType === 'touch' && event.cancelable) event.preventDefault();
    }

    function cancelOnBlur() { finish(false); }

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', cancelOnBlur);
    element.addEventListener('touchmove', lockTouch, { passive: false, capture: true });
    return () => {
      finish(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', cancelOnBlur);
      element.removeEventListener('touchmove', lockTouch, true);
    };
  }, [scope]);

  function start(event: ReactPointerEvent<HTMLButtonElement>, id: string, order: string[]) {
    if (scope === null || !event.isPrimary || event.button !== 0 || gesture.current) return;
    suppressClick.current = false;
    if (order.length < 2) return;
    const current = { pointerId: event.pointerId, pointerType: event.pointerType, id,
      x: event.clientX, y: event.clientY, order, started: false, timer: 0 };
    const row = event.currentTarget;
    current.timer = window.setTimeout(() => {
      if (gesture.current !== current) return;
      current.started = true;
      if (row.hasPointerCapture(current.pointerId)) row.releasePointerCapture(current.pointerId);
      try { group.current?.setPointerCapture(current.pointerId); } catch { /* The window listeners still track the pointer. */ }
      setPreview({ id, order });
    }, holdMs);
    gesture.current = current;
  }

  function rowProps(id: string, order: string[]) {
    return {
      'data-order-id': id,
      'data-reordering': preview?.id === id || undefined,
      'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => start(event, id, order),
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (scope === null || !event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const from = order.indexOf(id);
        const next = moveSidebarItem(order, from, from + (event.key === 'ArrowUp' ? -1 : 1));
        if (next !== order) commitOrder.current(next);
      },
      onContextMenu: (event: React.MouseEvent<HTMLButtonElement>) => {
        if (gesture.current?.pointerType === 'touch' || preview) event.preventDefault();
      },
    };
  }

  return {
    preview: preview?.order,
    rowProps,
    groupProps: {
      ref: group,
      onClickCapture: (event: React.MouseEvent<HTMLDivElement>) => {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
