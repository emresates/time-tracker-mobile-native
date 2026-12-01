import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';

export const todayWidgets = ['overview', 'timer', 'quickActions', 'timeline', 'tasks', 'distribution'] as const;
export type TodayWidget = (typeof todayWidgets)[number];
export type WidgetConfig = { id: TodayWidget; visible: boolean };

const defaults: WidgetConfig[] = todayWidgets.map(id => ({ id, visible: true }));

/** Keeps saved order, drops unknown ids and appends widgets added in newer versions. */
export function normalizeWidgets(saved: WidgetConfig[] | null): WidgetConfig[] {
  const known = (saved ?? []).filter(item => (todayWidgets as readonly string[]).includes(item.id));
  const missing = defaults.filter(item => !known.some(existing => existing.id === item.id));
  return [...known, ...missing];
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
    queryFn: async () => normalizeWidgets(await kvGetJson<WidgetConfig[]>(userKey(owner!, 'todayLayout'))),
  });
  const save = useMutation({
    mutationFn: (next: WidgetConfig[]) => kvSetJson(userKey(owner!, 'todayLayout'), next),
    onMutate: next => { client.setQueryData(key, next); },
  });
  return { widgets: layout.data ?? defaults, save: save.mutate, reset: () => save.mutate(defaults) };
}
