import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { moveSidebarItem } from './sidebarSettings.ts';

const moveTolerance = 8;
const edgeSize = 28;
const settleMs = 180;
const touchHoldMs = 360;
const entrySelector = '[data-board-entry], [data-sidebar-order-entry]';
const entryId = (entry: HTMLElement) => entry.dataset.sidebarOrderEntry ?? entry.dataset.boardEntry;

type Gesture = {
  pointerId: number;
  pointerType: string;
  id: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  order: string[];
  started: boolean;
  origin: DOMRect | null;
  overlay: HTMLDivElement | null;
  holdTimer: number | null;
};

export function useSidebarOrder(onChange: (order: string[]) => void, scope: string | null) {
  const group = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClickUntil = useRef(0);
  const commitOrder = useRef(onChange);
  const liftGesture = useRef<(current: Gesture) => void>(() => {});
  const previousPositions = useRef<Map<string, number> | null>(null);
  const [preview, setPreview] = useState<{ id: string; order: string[] } | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  useEffect(() => { commitOrder.current = onChange; }, [onChange]);

  useLayoutEffect(() => {
    const before = previousPositions.current;
    previousPositions.current = null;
    if (!before || !group.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const entry of group.current.querySelectorAll<HTMLElement>(entrySelector)) {
      const id = entryId(entry);
      if (!id || id === gesture.current?.id || !before.has(id)) continue;
      entry.getAnimations().forEach(animation => animation.cancel());
      const distance = before.get(id)! - entry.getBoundingClientRect().top;
      if (Math.abs(distance) < 1) continue;
      entry.animate([{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }], {
        duration: settleMs, easing: 'cubic-bezier(.2, .8, .2, 1)',
      });
    }
  }, [preview]);

  useEffect(() => {
    const element = group.current;
    if (!element) return;
    const region = element.closest<HTMLElement>('.workspace-navigation__scroll, .workspace-sidebar-settings');
    let scrollFrame = 0;
    let settleTimer = 0;
    let settleOverlay: HTMLDivElement | null = null;

    function rememberPositions() {
      previousPositions.current = new Map(Array.from(element!.querySelectorAll<HTMLElement>(entrySelector))
        .map(entry => [entryId(entry)!, entry.getBoundingClientRect().top]));
    }

    function createOverlay(current: Gesture, row: HTMLElement) {
      const source = row.closest<HTMLElement>('[data-sidebar-order-entry]') ?? row;
      const dialog = row.closest<HTMLDialogElement>('dialog');
      const bounds = source.getBoundingClientRect();
      const sidebar = row.closest<HTMLElement>('.workspace-navigation');
      const overlay = document.createElement('div');
      const copy = source.cloneNode(true) as HTMLElement;
      overlay.className = dialog ? 'workspace-sidebar-settings__drag-preview workspace-navigation__drag-preview'
        : 'workspace-navigation workspace-navigation__drag-preview';
      overlay.setAttribute('aria-hidden', 'true');
      overlay.inert = true;
      overlay.style.left = `${bounds.left}px`;
      overlay.style.top = `${bounds.top}px`;
      overlay.style.width = `${bounds.width}px`;
      overlay.style.height = `${bounds.height}px`;
      if (sidebar) {
        const styles = getComputedStyle(sidebar);
        overlay.style.fontFamily = styles.fontFamily;
        overlay.style.fontSize = styles.fontSize;
        for (const token of ['--text', '--muted', '--row-active', '--row-height', '--icon-size', '--text-size'])
          overlay.style.setProperty(token, styles.getPropertyValue(token));
      }
      copy.removeAttribute('data-order-id');
      copy.removeAttribute('data-reordering');
      copy.removeAttribute('aria-current');
      copy.tabIndex = -1;
      overlay.append(copy);
      (dialog ?? document.body).append(overlay);
      current.origin = bounds;
      current.overlay = overlay;
    }

    function place(current: Gesture) {
      const rows = Array.from(element!.querySelectorAll<HTMLElement>('[data-order-id]'));
      const bounds = element!.getBoundingClientRect();
      const limit = region?.getBoundingClientRect();
      if (current.x < bounds.left - edgeSize || current.x > bounds.right + edgeSize
        || (limit && (current.y < limit.top || current.y > limit.bottom))) return;
      const from = current.order.indexOf(current.id);
      let to = from;
      rows.forEach((row, index) => {
        if (row.dataset.orderId === current.id) return;
        const entry = row.parentElement as HTMLElement;
        const rect = (row.closest<HTMLElement>('[data-sidebar-order-entry]') ?? entry).getBoundingClientRect();
        const transform = getComputedStyle(entry).transform;
        const animatedOffset = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
        const middle = rect.top - animatedOffset + rect.height / 2;
        if (index > from && current.y >= middle) to = index;
        if (index < from && current.y <= middle && to === from) to = index;
      });
      if (to === from) return;
      rememberPositions();
      current.order = moveSidebarItem(current.order, from, to);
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

    function lift(current: Gesture) {
      if (current.started) return;
      current.started = true;
      if (current.holdTimer !== null) window.clearTimeout(current.holdTimer);
      current.holdTimer = null;
      const row = Array.from(element!.querySelectorAll<HTMLElement>('[data-order-id]'))
        .find(item => item.dataset.orderId === current.id);
      if (row) {
        if (row.hasPointerCapture(current.pointerId)) row.releasePointerCapture(current.pointerId);
        createOverlay(current, row);
      }
      try { element!.setPointerCapture(current.pointerId); } catch { /* Window listeners still track the pointer. */ }
      setPreview({ id: current.id, order: current.order });
    }
    liftGesture.current = lift;

    function finish(commit: boolean) {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      if (current.holdTimer !== null) window.clearTimeout(current.holdTimer);
      window.cancelAnimationFrame(scrollFrame);
      if (!current.started) return;
      suppressClickUntil.current = Date.now() + 500;
      rememberPositions();
      const handle = element!.querySelector<HTMLElement>(`[data-order-id="${current.id}"]`);
      const destination = commit
        ? (handle?.closest<HTMLElement>('[data-sidebar-order-entry]') ?? handle)?.getBoundingClientRect()
        : current.origin;
      if (current.overlay) {
        const overlay = current.overlay;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (destination && current.origin && !reduced) {
          setSettlingId(current.id);
          window.clearTimeout(settleTimer);
          settleOverlay?.remove();
          settleOverlay = overlay;
          void overlay.offsetWidth;
          overlay.classList.add('is-settling');
          overlay.style.transform = `translate3d(${destination.left - current.origin.left}px, ${destination.top - current.origin.top}px, 0)`;
          settleTimer = window.setTimeout(() => { overlay.remove(); settleOverlay = null; setSettlingId(null); }, settleMs);
        } else overlay.remove();
      }
      setPreview(null);
      if (commit) commitOrder.current(current.order);
    }

    function move(event: PointerEvent) {
      const current = gesture.current;
      if (!current || event.pointerId !== current.pointerId) return;
      if (!current.started) {
        const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
        if (distance <= moveTolerance) return;
        if (current.pointerType === 'touch') { finish(false); return; }
        lift(current);
      }
      event.preventDefault();
      current.x = event.clientX;
      current.y = event.clientY;
      if (current.overlay) current.overlay.style.transform = `translate3d(${current.x - current.startX}px, ${current.y - current.startY}px, 0)`;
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
      liftGesture.current = () => {};
      window.clearTimeout(settleTimer);
      settleOverlay?.remove();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', cancelOnBlur);
      element.removeEventListener('touchmove', lockTouch, true);
    };
  }, [scope]);

  function start(event: ReactPointerEvent<HTMLButtonElement>, id: string, order: string[]) {
    if (scope === null || !event.isPrimary || event.button !== 0 || gesture.current || order.length < 2) return;
    suppressClickUntil.current = 0;
    const current: Gesture = { pointerId: event.pointerId, pointerType: event.pointerType, id,
      startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
      order, started: false, origin: null, overlay: null, holdTimer: null };
    gesture.current = current;
    if (event.pointerType === 'touch') current.holdTimer = window.setTimeout(() => {
      if (gesture.current === current) liftGesture.current(current);
    }, touchHoldMs);
  }

  function rowProps(id: string, order: string[]) {
    return {
      'data-order-id': id,
      'data-reordering': preview?.id === id || settlingId === id || undefined,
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
        if (Date.now() > suppressClickUntil.current || event.detail === 0) return;
        suppressClickUntil.current = 0;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
