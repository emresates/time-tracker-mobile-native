import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { useEffect } from 'react';
import { fromCache } from '../services/cache';
import type { CategoryInput, Project, Resource, Task, TimeEntry } from '../services/api/contracts';
import { account, categories, entries, projects, tasks, timer } from '../services/api';

type Page<T> = { items: T[]; totalCount: number };
export async function allPages<T extends { id: string }>(load: (pageNumber: number) => Promise<Page<T>>) {
  const items = new Map<string, T>();
  let pageNumber = 1;
  let remaining = 0;
  do {
    const page = await load(pageNumber++);
    for (const item of page.items) {
      items.set(item.id, item);
    }
    remaining = page.totalCount - (pageNumber - 1) * 100;
    if (!page.items.length) break;
  } while (remaining > 0);
  return [...items.values()];
}

export const useProfile = () => useQuery({ queryKey: ['profile'], queryFn: account.profile });
export const useProjects = () => useQuery({
  queryKey: ['projects'], queryFn: () => fromCache<Project, Project[]>('Project',
    () => allPages(pageNumber => projects.list({ pageNumber, pageSize: 100, includeArchived: true })),
    items => items.sort((a, b) => (a.data.sortOrder ?? 0) - (b.data.sortOrder ?? 0)),
  ),
});
export const useCategories = () => useQuery({
  queryKey: ['categories'], queryFn: () => fromCache<Resource<CategoryInput>, Resource<CategoryInput>[]>('Category',
    () => allPages(pageNumber => categories.list({ pageNumber, pageSize: 100, includeArchived: true })),
    items => items.sort((a, b) => (a.data.sortOrder ?? 0) - (b.data.sortOrder ?? 0)),
  ),
});
export const useTasks = (projectId: string) => useQuery({
  queryKey: ['tasks', projectId], enabled: !!projectId,
  queryFn: () => fromCache<Task, Task[]>('ProjectTask',
    () => allPages(pageNumber => tasks.list({ projectId, pageNumber, pageSize: 100 })),
    items => items.filter(item => item.data.projectId === projectId).sort((a, b) => (a.data.sortOrder ?? 0) - (b.data.sortOrder ?? 0)),
  ),
});
export const useEntries = (from?: string, until?: string) => useQuery({
  queryKey: ['entries', from, until],
  queryFn: () => fromCache<TimeEntry, TimeEntry[]>('TimeEntry',
    () => allPages(pageNumber => entries.list({ from, until, pageNumber, pageSize: 100, descending: true })),
    items => items.filter(item => (!from || Date.parse(item.endedAt) > Date.parse(from)) &&
      (!until || Date.parse(item.startedAt) < Date.parse(until)))
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)),
  ),
});
export const useTimer = () => useQuery({ queryKey: ['timer'], queryFn: timer.active, refetchInterval: 30_000 });

export function useRefreshOnForeground() {
  const client = useQueryClient();
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void client.invalidateQueries();
      }
    });
    return () => sub.remove();
  }, [client]);
}
