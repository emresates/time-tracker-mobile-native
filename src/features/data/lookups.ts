import { useMemo } from 'react';
import type { Activity, Category, Project, Task } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { weekStartIndex } from '@/utils/dates';
import { useCategories, useProfile, useProjects, useTasks } from './hooks';

export type Lookups = {
  projects: Map<string, Project>;
  tasks: Map<string, Task>;
  categories: Map<string, Category>;
  colorOf: (activity: Activity) => string;
  nameOf: (activity: Activity, fallback: string) => string;
  contextOf: (activity: Activity) => string;
};

/** Id → entity maps plus helpers for labelling activities consistently across screens. */
export function useLookups(): Lookups {
  const projects = useProjects();
  const tasks = useTasks();
  const categories = useCategories();
  const theme = useTheme();
  return useMemo(() => {
    const projectMap = new Map((projects.data ?? []).map(item => [item.id, item]));
    const taskMap = new Map((tasks.data ?? []).map(item => [item.id, item]));
    const categoryMap = new Map((categories.data ?? []).map(item => [item.id, item]));
    return {
      projects: projectMap, tasks: taskMap, categories: categoryMap,
      colorOf: activity => {
        const project = activity.projectId ? projectMap.get(activity.projectId) : undefined;
        if (project) return theme.entityColor(project.data.color);
        const category = activity.categoryId ? categoryMap.get(activity.categoryId) : undefined;
        return category ? theme.entityColor(category.data.color) : theme.chartOther;
      },
      nameOf: (activity, fallback) => activity.description?.trim()
        || (activity.projectTaskId && taskMap.get(activity.projectTaskId)?.data.title)
        || (activity.projectId && projectMap.get(activity.projectId)?.data.name)
        || (activity.categoryId && categoryMap.get(activity.categoryId)?.data.name)
        || fallback,
      contextOf: activity => [
        activity.projectId ? projectMap.get(activity.projectId)?.data.name : null,
        activity.projectTaskId ? taskMap.get(activity.projectTaskId)?.data.title : null,
        activity.categoryId ? categoryMap.get(activity.categoryId)?.data.name : null,
      ].filter(Boolean).join(' · '),
    };
  }, [projects.data, tasks.data, categories.data, theme]);
}

export function useWeekStart() {
  const profile = useProfile();
  return weekStartIndex(profile.data?.weekStartDay);
}
