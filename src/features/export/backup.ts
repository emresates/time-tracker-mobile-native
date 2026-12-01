// The JSON backup document: what an export contains and its format marker. No native imports, so Node tests cover it.
import { listDayTemplates } from '@/features/planner/dayTemplates';
import { listPlannerItems, listPlannerSeries } from '@/features/planner/repository';
import type { SyncEntityType } from '@/services/api/contracts';
import { listEntities, listTimeEntries } from '@/services/database/entities';
import { toCsv } from './csv';

export type ExportScope = 'all' | 'projects' | 'tasks' | 'timeEntries' | 'categories' | 'planner';

/** Marker and version written into JSON exports; the importer reads files with or without it (older exports). */
export const backupFormat = 'lifetracker-backup';
export const backupVersion = 1;

/**
 * The records an export contains, read from this device's synced copy. Planner: single blocks plus recurring series as
 * rules with their per-date changes (expanding "forever" series would never end), and day templates.
 */
export async function collectExport(owner: string, options: { scope: ExportScope; from?: Date; until?: Date },
  step: (fraction: number) => Promise<void> = async () => undefined) {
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
    data.planner = await listPlannerItems('0000-01-01', '9999-12-31', { includeSeries: false });
    data.plannerSeries = await listPlannerSeries();
    data.dayTemplates = await listDayTemplates();
  }
  return data;
}

/** The JSON document written by a JSON export. */
export const backupDocument = (data: Record<string, unknown[]>) =>
  ({ format: backupFormat, version: backupVersion, exportedAt: new Date().toISOString(), ...strip(data) });

/** Removes local sync markers from exported records. */
export function strip(data: Record<string, unknown[]>) {
  return Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.map(row => {
    const { localPending: _, ...rest } = row as Record<string, unknown>;
    return rest;
  })]));
}

/** One collection as CSV, as written by a CSV export (and read back by csvImport.ts). */
export function csvFor(key: string, rows: Record<string, unknown>[]) {
  const pick = (row: Record<string, unknown>, path: string) => path.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], row);
  // Columns added later go at the end, so files from older versions still line up for spreadsheets and the importer.
  const columns: Record<string, string[]> = {
    timeEntries: ['id', 'startedAt', 'endedAt', 'durationSeconds', 'source', 'activity.description', 'activity.projectId', 'activity.projectTaskId', 'activity.categoryId', 'activity.tags'],
    projects: ['id', 'data.name', 'data.status', 'data.priority', 'data.categoryId', 'data.estimatedDurationSeconds', 'data.startDate', 'data.dueDate', 'createdAt',
      'data.description', 'data.color', 'data.icon', 'data.sortOrder'],
    tasks: ['id', 'data.title', 'data.projectId', 'data.parentTaskId', 'data.status', 'data.priority', 'data.estimatedDurationSeconds', 'data.dueDate', 'completedAt',
      'data.description', 'data.startDate', 'data.sortOrder'],
    categories: ['id', 'data.name', 'data.parentCategoryId', 'data.isArchived', 'createdAt', 'data.description', 'data.color', 'data.icon', 'data.sortOrder'],
    planner: ['id', 'title', 'date', 'startMinute', 'durationMinutes', 'completed', 'projectId', 'categoryId', 'notes', 'color'],
    // The rule and per-date changes are JSON in their cells.
    plannerSeries: ['id', 'title', 'startDate', 'startMinute', 'durationMinutes', 'rule', 'occurrences', 'notes', 'color', 'projectId', 'categoryId'],
  };
  const headers = columns[key] ?? Object.keys(rows[0] ?? {});
  return toCsv(headers.map(header => header.replace(/^(data|activity)\./, '')), rows.map(row => headers.map(header => pick(row, header))));
}
