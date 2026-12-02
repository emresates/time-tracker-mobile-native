import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';

export const todayWidgets = ['overview', 'timer', 'goals', 'timeline', 'tasks', 'distribution'] as const;
export type TodayWidget = (typeof todayWidgets)[number];
export type WidgetConfig = { id: TodayWidget; visible: boolean };

/** Hidden by default: the same breakdown lives in Insights. */
const hiddenByDefault: TodayWidget[] = ['distribution'];
const defaults: WidgetConfig[] = todayWidgets.map(id => ({ id, visible: !hiddenByDefault.includes(id) }));

/** v1 stored a bare array; v2 (simplified Today) hides the distribution once for layouts saved before it. */
type StoredLayout = WidgetConfig[] | { version: 2; widgets: WidgetConfig[] };

export function readStoredLayout(stored: StoredLayout | null): WidgetConfig[] {
  if (!stored) return defaults;
  if (Array.isArray(stored)) {
    return normalizeWidgets(stored).map(item => hiddenByDefault.includes(item.id) ? { ...item, visible: false } : item);
  }
  return normalizeWidgets(stored.widgets);
}

/**
 * Keeps saved order and drops unknown ids. Widgets added in newer versions go in after the widget that precedes them
 * by default (Goals after the timer), or first when none of those is saved.
 */
export function normalizeWidgets(saved: WidgetConfig[] | null): WidgetConfig[] {
  const result = (saved ?? []).filter(item => (todayWidgets as readonly string[]).includes(item.id));
  defaults.forEach((item, index) => {
    if (result.some(existing => existing.id === item.id)) return;
    const before = defaults.slice(0, index).reverse().find(previous => result.some(existing => existing.id === previous.id));
    result.splice(before ? result.findIndex(existing => existing.id === before.id) + 1 : 0, 0, item);
  });
  return result;
}

/**
 * Today dashboard layout, stored per account on this device. The backend has no dashboard contract yet
 * (see BACKEND_INTEGRATION.md), so it does not sync across devices.
 */
export function useTodayLayout() {
  const owner = useSession(state => state.ownerId);
  const client = useQueryClient();
  const key = ['todayLayout', owner];
  const layout = useQuery({
    queryKey: key, enabled: !!owner,
    queryFn: async () => readStoredLayout(await kvGetJson<StoredLayout>(userKey(owner!, 'todayLayout'))),
  });
  const save = useMutation({
    mutationFn: (next: WidgetConfig[]) => kvSetJson(userKey(owner!, 'todayLayout'), { version: 2, widgets: next } satisfies StoredLayout),
    onMutate: next => { client.setQueryData(key, next); },
  });
  return { widgets: layout.data ?? defaults, save: save.mutate, reset: () => save.mutate(defaults) };
}
