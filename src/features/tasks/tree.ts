import type { Task } from '../../services/api/contracts';

export type TaskNode = { task: Task; depth: number; siblings: Task[] };

const order = (a: Task, b: Task) => (a.data.sortOrder ?? 0) - (b.data.sortOrder ?? 0) || a.createdAt.localeCompare(b.createdAt);

/** Depth-first flattening of nested subtasks. Orphans (parent deleted elsewhere) are shown at the root. */
export function flattenTasks(tasks: Task[], hide?: (task: Task) => boolean): TaskNode[] {
  const ids = new Set(tasks.map(task => task.id));
  const children = new Map<string | null, Task[]>();
  for (const task of tasks) {
    const parent = task.data.parentTaskId && ids.has(task.data.parentTaskId) ? task.data.parentTaskId : null;
    children.set(parent, [...(children.get(parent) ?? []), task]);
  }
  for (const list of children.values()) list.sort(order);
  const result: TaskNode[] = [];
  const visit = (parent: string | null, depth: number, seen: Set<string>) => {
    const siblings = children.get(parent) ?? [];
    for (const task of siblings) {
      if (seen.has(task.id)) continue; // Defensive against cycles.
      seen.add(task.id);
      if (!hide?.(task)) result.push({ task, depth: Math.min(depth, 4), siblings });
      visit(task.id, depth + 1, seen);
    }
  };
  visit(null, 0, new Set());
  return result;
}
