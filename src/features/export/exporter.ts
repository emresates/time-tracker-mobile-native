import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { listPlannerItems, listPlannerSeries } from '@/features/planner/repository';
import type { SyncEntityType } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { listEntities, listTimeEntries } from '@/services/database/entities';
import { toCsv } from './csv';

export type ExportScope = 'all' | 'projects' | 'tasks' | 'timeEntries' | 'categories' | 'planner';
export type ExportFormat = 'json' | 'csv';

export class ExportCancelled extends Error { constructor() { super('cancelled'); } }

/**
 * Builds an export from this device's synced copy and opens the share sheet. The backend has no export job
 * endpoint, so data that has not been pulled to this device is not included (stated in the UI).
 */
export async function exportData(options: {
  scope: ExportScope; format: ExportFormat; from?: Date; until?: Date;
  onProgress: (fraction: number) => void; signal: { cancelled: boolean };
}) {
  const owner = useSession.getState().ownerId;
  if (!owner) throw new Error('not_signed_in');
  const step = async (fraction: number) => {
    if (options.signal.cancelled) throw new ExportCancelled();
    options.onProgress(fraction);
    await new Promise(resolve => setTimeout(resolve, 0)); // Yield so progress renders and cancel can land.
  };

  const want = (scope: ExportScope) => options.scope === 'all' || options.scope === scope;
  const data: Record<string, unknown[]> = {};
  const load = async (key: string, type: SyncEntityType) => { data[key] = await listEntities(owner, type); };
  await step(0.05);
  if (want('categories')) await load('categories', 'Category');
  await step(0.2);
  if (want('projects')) await load('projects', 'Project');
  await step(0.35);
  if (want('tasks')) await load('tasks', 'ProjectTask');
  await step(0.5);
  if (want('timeEntries')) data.timeEntries = await listTimeEntries(owner, { from: options.from, until: options.until });
  await step(0.7);
  if (want('planner')) {
    // Single blocks plus recurring series as rules (expanding "forever" series would never end).
    data.planner = await listPlannerItems('0000-01-01', '9999-12-31', { includeSeries: false });
    data.plannerSeries = await listPlannerSeries();
  }
  await step(0.8);

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const files: File[] = [];
  const write = (name: string, contents: string) => {
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.write(contents);
    files.push(file);
  };

  if (options.format === 'json') {
    write(`lifetracker-${options.scope}-${stamp}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), ...strip(data) }, null, 2));
  } else {
    // One CSV per collection; "all" exports the richest table (time entries) plus projects and tasks as separate files.
    for (const [key, rows] of Object.entries(strip(data))) {
      if (!rows.length && options.scope === 'all') continue;
      write(`lifetracker-${key}-${stamp}.csv`, csvFor(key, rows as Record<string, unknown>[]));
    }
  }
  await step(0.95);
  if (!files.length) return 0;
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  for (const file of files) {
    if (options.signal.cancelled) throw new ExportCancelled();
    await Sharing.shareAsync(file.uri, { mimeType: options.format === 'json' ? 'application/json' : 'text/csv', dialogTitle: file.name });
  }
  options.onProgress(1);
  return files.length;
}

/** Removes local sync markers from exported records. */
function strip(data: Record<string, unknown[]>) {
  return Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.map(row => {
    const { localPending: _, ...rest } = row as Record<string, unknown>;
    return rest;
  })]));
}

function csvFor(key: string, rows: Record<string, unknown>[]) {
  const pick = (row: Record<string, unknown>, path: string) => path.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], row);
  const columns: Record<string, string[]> = {
    timeEntries: ['id', 'startedAt', 'endedAt', 'durationSeconds', 'source', 'activity.description', 'activity.projectId', 'activity.projectTaskId', 'activity.categoryId', 'activity.tags'],
    projects: ['id', 'data.name', 'data.status', 'data.priority', 'data.categoryId', 'data.estimatedDurationSeconds', 'data.startDate', 'data.dueDate', 'createdAt'],
    tasks: ['id', 'data.title', 'data.projectId', 'data.parentTaskId', 'data.status', 'data.priority', 'data.estimatedDurationSeconds', 'data.dueDate', 'completedAt'],
    categories: ['id', 'data.name', 'data.parentCategoryId', 'data.isArchived', 'createdAt'],
    planner: ['id', 'title', 'date', 'startMinute', 'durationMinutes', 'completed', 'projectId', 'categoryId', 'notes'],
  };
  const headers = columns[key] ?? Object.keys(rows[0] ?? {});
  return toCsv(headers.map(header => header.replace(/^(data|activity)\./, '')), rows.map(row => headers.map(header => pick(row, header))));
}
