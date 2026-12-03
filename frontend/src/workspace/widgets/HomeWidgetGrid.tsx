import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { CardDragGripIcon } from '../../ui/index.ts';
import { findGridTarget, masonrySlots } from '../listGrid.ts';
import { homeWidgetSlots, moveHomeWidget, type HomeWidgetId, type HomeWidgetLayout } from './homeWidgetLayout.ts';

export type HomeWidgetCards = Partial<Record<HomeWidgetId, ReactNode>>;

const titles: Record<HomeWidgetId, string> = {
  tasks: 'Мои задачи', calendar: 'Календарь', productivity: 'Продуктивность',
  documents: 'Недавние элементы', goals: 'Личные цели', deadlines: 'Ближайшие дедлайны',
  activity: 'Серия активности', boards: 'Недавние доски', timer: 'Таймер продуктивности',
};

export function HomeWidgetGrid({ cards, layout, onChange, readOnly = false }: {
  cards: HomeWidgetCards;
  layout: HomeWidgetLayout;
  onChange: (layout: HomeWidgetLayout) => void;
  readOnly?: boolean;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<HomeWidgetId, HTMLDivElement>());
  const animations = useRef(new Map<HomeWidgetId, Animation>());
  const stopDrag = useRef<(() => void) | null>(null);
  const preview = useRef<HomeWidgetLayout | null>(null);
  const focus = useRef<HomeWidgetId | null>(null);
  const visible = new Set(Object.keys(cards));
  const visibleKey = [...visible].join();

  function columnCount(grid: HTMLElement) {
    return Number(getComputedStyle(grid).getPropertyValue('--home-widget-columns'));
  }

  function arrange(next: HomeWidgetLayout) {
    const grid = gridRef.current;
    if (!grid) return;
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    const columns = columnCount(grid) === 1 ? [homeWidgetSlots(next).map(slot => slot.id)] : next;
    const elements = columns.map(ids => ids.flatMap(id => slots.current.get(id) ?? []));
    elements.forEach((items, column) => items.forEach(item => {
      item.style.gridColumnStart = String(column + 1);
    }));
    const placements = elements.map(items => {
      const heights = items.map(item => Math.max(1, item.offsetHeight));
      const positions = masonrySlots(heights, 1, 1, 0, gap);
      return items.map((item, index) => ({ item, height: heights[index], row: positions[index].row }));
    });
    for (const { item, height, row } of placements.flat()) {
      item.style.gridRowStart = String(row);
      item.style.gridRowEnd = `span ${height}`;
    }
  }

  function changeLayout(next: HomeWidgetLayout, source?: HomeWidgetId, releasedCard?: HTMLElement) {
    const previous = Array.from(slots.current, ([id, slot]) => ({
      id, card: slot.firstElementChild as HTMLElement, rect: slot.firstElementChild!.getBoundingClientRect(),
    }));
    releasedCard?.style.removeProperty('transform');
    arrange(next);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const { id, card, rect } of previous) {
      if (source === id) continue;
      animations.current.get(id)?.cancel();
      animations.current.delete(id);
      if (reducedMotion) continue;
      const nextRect = card.getBoundingClientRect();
      const dx = rect.left - nextRect.left;
      const dy = rect.top - nextRect.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      const animation = card.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' },
      );
      animations.current.set(id, animation);
      animation.onfinish = () => animations.current.delete(id);
    }
  }

  useLayoutEffect(() => {
    const grid = gridRef.current!;
    arrange(preview.current ?? layout);
    if (focus.current) {
      slots.current.get(focus.current)?.querySelector('button')?.focus({ preventScroll: true });
      focus.current = null;
    }
    let width = grid.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== grid.clientWidth) {
        width = grid.clientWidth;
        stopDrag.current?.();
        for (const animation of animations.current.values()) animation.cancel();
        animations.current.clear();
      }
      arrange(preview.current ?? layout);
    });
    observer.observe(grid);
    for (const slot of slots.current.values()) observer.observe(slot);
    return () => observer.disconnect();
  }, [layout, visibleKey]);

  useLayoutEffect(() => () => {
    stopDrag.current?.();
    for (const animation of animations.current.values()) animation.cancel();
  }, []);

  function startDrag(event: PointerEvent<HTMLButtonElement>, id: HomeWidgetId) {
    if (!event.isPrimary || event.button !== 0 || stopDrag.current) return;
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    const grid = gridRef.current!;
    const source = slots.current.get(id)!;
    const card = source.firstElementChild as HTMLElement;
    const compact = columnCount(grid) === 1;
    const base = compact ? [homeWidgetSlots(layout).map(slot => slot.id).filter(item => visible.has(item))] : layout;
    const fromColumn = base.findIndex(items => items.includes(id));
    const fromIndex = base[fromColumn].indexOf(id);
    const origin = source.getBoundingClientRect();
    const initial = { x: event.clientX, y: event.clientY };
    const offset = { x: initial.x - origin.left, y: initial.y - origin.top };
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let point = initial;
    let active = false;
    let frame = 0;
    let destination = '';
    let next: HomeWidgetLayout | null = null;
    let bounds: DOMRect;
    let cells: Array<Array<{ key: HomeWidgetId; left: number; right: number; top: number; bottom: number }>>;

    function update() {
      const x = point.x + scrollX;
      const y = point.y + scrollY;
      const inside = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
      const column = Math.min(base.length - 1, Math.max(0, Math.floor((x - bounds.left) / (bounds.width / base.length))));
      const target = inside ? findGridTarget(cells[column], bounds, x, y) : null;
      const cell = cells[column].find(item => item.key === target);
      const targetIndex = cell ? base[column].indexOf(cell.key) : 0;
      const index = target === id ? -1 : column === fromColumn || !cell
        ? targetIndex
        : targetIndex + Number(y > (cell.top + cell.bottom) / 2);
      const acceptsDrop = inside && index >= 0 && (column !== fromColumn || index !== fromIndex);
      const key = acceptsDrop ? `${column}:${index}` : '';
      if (key !== destination) {
        destination = key;
        if (acceptsDrop && compact) {
          const indexInLayout = homeWidgetSlots(layout).findIndex(slot => slot.id === cell?.key);
          next = moveHomeWidget(layout, id, 0, Math.max(0, indexInLayout), true);
        } else {
          next = acceptsDrop ? moveHomeWidget(layout, id, column, index, false) : null;
        }
        preview.current = next;
        changeLayout(next ?? layout, id);
      }
      const slot = source.getBoundingClientRect();
      const left = Math.max(bounds.left - scrollX, Math.min(point.x - offset.x, bounds.right - scrollX - slot.width));
      const top = Math.max(bounds.top - scrollY, point.y - offset.y);
      card.style.transform = `translate(${left - slot.left}px, ${top - slot.top}px)`;
    }

    function tick() {
      if (point.x + scrollX >= bounds.left && point.x + scrollX <= bounds.right) {
        const edge = 70;
        if (point.y < edge) window.scrollBy(0, -Math.min(14, (edge - point.y) / 4));
        if (point.y > innerHeight - edge) window.scrollBy(0, Math.min(14, (point.y - innerHeight + edge) / 4));
      }
      update();
      frame = requestAnimationFrame(tick);
    }

    function move(pointer: globalThis.PointerEvent) {
      if (pointer.pointerId !== pointerId) return;
      point = { x: pointer.clientX, y: pointer.clientY };
      if (!active && Math.hypot(point.x - initial.x, point.y - initial.y) >= 6) {
        const rect = grid.getBoundingClientRect();
        bounds = new DOMRect(rect.x + scrollX, rect.y + scrollY, rect.width, rect.height);
        cells = base.map(ids => ids.flatMap(key => {
          const slot = slots.current.get(key)?.getBoundingClientRect();
          return slot ? [{ key, left: slot.left + scrollX, right: slot.right + scrollX,
            top: slot.top + scrollY, bottom: slot.bottom + scrollY }] : [];
        }));
        active = true;
        grid.style.minHeight = `${rect.height}px`;
        grid.dataset.dragging = '';
        source.dataset.dragSource = '';
        animations.current.get(id)?.cancel();
        document.body.classList.add('is-list-dragging');
        frame = requestAnimationFrame(tick);
      }
      if (active) pointer.preventDefault();
    }

    function finish(commit: boolean) {
      listeners.abort();
      cancelAnimationFrame(frame);
      stopDrag.current = null;
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      if (!active) return;
      preview.current = null;
      delete grid.dataset.dragging;
      delete source.dataset.dragSource;
      document.body.classList.remove('is-list-dragging');
      grid.style.removeProperty('min-height');
      const result = commit ? next : null;
      changeLayout(result ?? layout, undefined, card);
      if (result) onChange(result);
    }

    stopDrag.current = () => finish(false);
    handle.setPointerCapture(pointerId);
    window.addEventListener('pointermove', move, { ...options, passive: false });
    window.addEventListener('pointerup', pointer => {
      if (pointer.pointerId !== pointerId) return;
      if (active) {
        point = { x: pointer.clientX, y: pointer.clientY };
        update();
      }
      finish(true);
    }, options);
    window.addEventListener('pointercancel', pointer => { if (pointer.pointerId === pointerId) finish(false); }, options);
    window.addEventListener('blur', () => finish(false), options);
    window.addEventListener('resize', () => finish(false), options);
    window.addEventListener('keydown', key => { if (key.key === 'Escape') finish(false); }, options);
    handle.addEventListener('lostpointercapture', () => finish(false), options);
  }

  function moveByKeyboard(event: KeyboardEvent<HTMLButtonElement>, id: HomeWidgetId) {
    if (!event.key.startsWith('Arrow') || stopDrag.current) return;
    const compact = columnCount(gridRef.current!) === 1;
    const slotsInOrder = homeWidgetSlots(layout);
    const current = slotsInOrder.findIndex(slot => slot.id === id);
    const { column, row } = slotsInOrder[current];
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
    const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    const toColumn = horizontal && !compact ? column + direction : column;
    if (!layout[toColumn]) return;
    const index = compact ? current + direction
      : horizontal ? Math.min(row, layout[toColumn].length) : row + direction;
    if (index < 0 || index >= (compact ? slotsInOrder.length : layout[toColumn].length + Number(horizontal))) return;
    event.preventDefault();
    const next = moveHomeWidget(layout, id, toColumn, index, compact);
    focus.current = id;
    changeLayout(next);
    onChange(next);
  }

  return <div ref={gridRef} className="workspace-home__panels workspace-home__widget-grid" inert={readOnly}>
    {homeWidgetSlots(layout).filter(({ id }) => visible.has(id)).map(({ id }) =>
      <div key={id} className="workspace-home__widget-slot" data-home-widget={id} ref={node => {
        if (node) slots.current.set(id, node);
        else slots.current.delete(id);
      }}>
        <div className="workspace-home__widget-card">
          <button type="button" className="task-list-card__drag-handle"
            aria-label={`Переместить «${titles[id]}»`} title="Перетащить виджет или переместить стрелками"
            onPointerDown={event => startDrag(event, id)} onKeyDown={event => moveByKeyboard(event, id)}
            onDragStart={event => event.preventDefault()}><CardDragGripIcon /></button>
          {cards[id]}
        </div>
      </div>)}
  </div>;
}
