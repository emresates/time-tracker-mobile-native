import { useQuery, type QueryClient } from '@tanstack/react-query';
import { setServerPremium } from '@/features/premium/state';
import { users } from '@/services/api';
import type { Profile, SyncEntityType } from '@/services/api/contracts';
import { ApiError } from '@/services/api/http';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { entryTotals, getEntity, listEntities, listTimeEntries, onEntitiesChanged, trackedTotals, type EntryQuery } from '@/services/database/entities';

/** UI reads synced data from SQLite. Query keys are invalidated whenever local rows change. */
export const localKey = (type: SyncEntityType, ...rest: unknown[]) => ['local', type, ...rest] as const;

export function bindLocalInvalidation(client: QueryClient) {
  return onEntitiesChanged(types => {
    for (const type of types) void client.invalidateQueries({ queryKey: ['local', type] });
    if (types.includes('TimeEntry') || types.includes('ProjectTask') || types.includes('PomodoroSession') || types.includes('Goal')) void client.invalidateQueries({ queryKey: ['local', 'derived'] });
    // Server analytics are recomputed once local changes have synced (see useAnalyticsReport).
    if (types.includes('TimeEntry') || types.includes('PomodoroSession')) void client.invalidateQueries({ queryKey: ['analytics'] });
    if (types.some(type => type.startsWith('Planner'))) void client.invalidateQueries({ queryKey: ['planner'] });
    // Getting started tour progress counts entries, projects and planner blocks.
    if (types.some(type => type === 'TimeEntry' || type === 'Project' || type.startsWith('Planner'))) void client.invalidateQueries({ queryKey: ['tour'] });
  });
}

const useOwner = () => useSession(state => state.ownerId);

const bySort = <T extends { data: { sortOrder?: number } ; createdAt: string }>(a: T, b: T) =>
  (a.data.sortOrder ?? 0) - (b.data.sortOrder ?? 0) || a.createdAt.localeCompare(b.createdAt);

export function useCategories() {
  const owner = useOwner();
  return useQuery({
    queryKey: localKey('Category'), enabled: !!owner,
    queryFn: async () => (await listEntities(owner!, 'Category')).sort(bySort),
  });
}

export function useProjects() {
  const owner = useOwner();
  return useQuery({
    queryKey: localKey('Project'), enabled: !!owner,
    queryFn: async () => (await listEntities(owner!, 'Project')).sort(bySort),
  });
}

export function useTasks() {
  const owner = useOwner();
  return useQuery({
    queryKey: localKey('ProjectTask'), enabled: !!owner,
    queryFn: async () => (await listEntities(owner!, 'ProjectTask')).sort(bySort),
  });
}

export function useEntity<K extends SyncEntityType>(type: K, id: string | undefined) {
  const owner = useOwner();
  return useQuery({
    queryKey: localKey(type, 'one', id), enabled: !!owner && !!id,
    queryFn: () => getEntity(owner!, type, id!),
  });
}

/**
 * Time entries for a bounded query (date range, project, task and/or limit). Unbounded "load everything" reads are
 * avoided on purpose: totals come from `useTrackedTotals` / `useEntryTotals`, which aggregate in SQL.
 */
export function useTimeEntries(query: EntryQuery = {}) {
  const owner = useOwner();
  return useQuery({
    queryKey: localKey('TimeEntry', query.from?.getTime() ?? null, query.until?.getTime() ?? null,
      query.projectId ?? null, query.taskId ?? null, query.limit ?? null, query.offset ?? null),
    enabled: !!owner,
    queryFn: () => listTimeEntries(owner!, query),
  });
}

export function useTrackedTotals(by: 'project' | 'task') {
  const owner = useOwner();
  return useQuery({ queryKey: localKey('TimeEntry', 'totals', by), enabled: !!owner, queryFn: () => trackedTotals(owner!, by) });
}

export function useEntryTotals() {
  const owner = useOwner();
  return useQuery({ queryKey: localKey('TimeEntry', 'summary'), enabled: !!owner, queryFn: () => entryTotals(owner!) });
}

/** Profile from the API with a per-account cached copy for offline starts. */
export function useProfile() {
  const owner = useOwner();
  return useQuery({
    queryKey: ['profile', owner], enabled: !!owner, staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const key = userKey(owner!, 'profile');
      try {
        const profile = await users.me(signal);
        await kvSetJson(key, profile);
        setServerPremium(profile.premium);
        return profile;
      } catch (error) {
        const cached = await kvGetJson<Profile>(key);
        if (cached && (!(error instanceof ApiError) || error.transient)) return cached;
        throw error;
      }
    },
  });
}
