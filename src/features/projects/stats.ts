import { useMemo } from 'react';
import { useProjects, useTasks, useTrackedTotals } from '@/features/data/hooks';
import type { ProjectStats } from './ProjectRow';

/** Per-project tracked time and task progress, computed from local data so it works offline. */
export function useProjectStats() {
  const projects = useProjects();
  const tasks = useTasks();
  const totals = useTrackedTotals('project');
  const stats = useMemo(() => {
    const tracked = totals.data ?? new Map<string, number>();
    const map = new Map<string, ProjectStats>();
    for (const project of projects.data ?? []) map.set(project.id, { tracked: tracked.get(project.id) ?? 0, total: 0, done: 0 });
    for (const task of tasks.data ?? []) {
      const item = map.get(task.data.projectId);
      if (!item || task.data.status === 'Cancelled') continue;
      item.total += 1;
      if (task.data.status === 'Completed') item.done += 1;
    }
    return map;
  }, [projects.data, tasks.data, totals.data]);
  return { projects, stats, isPending: projects.isPending };
}

export const emptyStats: ProjectStats = { tracked: 0, total: 0, done: 0 };
