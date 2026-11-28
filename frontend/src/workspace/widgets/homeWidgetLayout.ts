export const defaultHomeLayout = [
  ['tasks', 'boards', 'documents', 'deadlines'],
  ['activity', 'goals', 'productivity'],
  ['calendar', 'timer'],
] as const;

export type HomeWidgetId = typeof defaultHomeLayout[number][number];
export type HomeWidgetLayout = HomeWidgetId[][];

const widgetIds: readonly HomeWidgetId[] = defaultHomeLayout.flat();

export function readHomeLayout(value: unknown): HomeWidgetLayout {
  if (Array.isArray(value) && value.length === defaultHomeLayout.length && value.every(Array.isArray)) {
    const ids = value.flat();
    if (ids.length === widgetIds.length && widgetIds.every(id => ids.includes(id))) return value;
  }
  return defaultHomeLayout.map(column => [...column]);
}

export function homeWidgetSlots(layout: HomeWidgetLayout) {
  return layout.flatMap((items, column) => items.map((id, row) => ({ id, column, row })))
    .sort((a, b) => a.row - b.row || a.column - b.column);
}

export function moveHomeWidget(layout: HomeWidgetLayout, id: HomeWidgetId, column: number, index: number, compact: boolean) {
  if (compact) {
    const slots = homeWidgetSlots(layout);
    const ids = slots.map(slot => slot.id);
    ids.splice(ids.indexOf(id), 1);
    ids.splice(index, 0, id);
    const next = layout.map(items => [...items]);
    slots.forEach((slot, position) => { next[slot.column][slot.row] = ids[position]; });
    return next;
  }
  const next = layout.map(items => items.filter(item => item !== id));
  next[column].splice(index, 0, id);
  return next;
}
