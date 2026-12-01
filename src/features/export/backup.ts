// The JSON backup document: what an export contains and its format marker. No native imports, so Node tests cover it.
import { listDayTemplates } from '@/features/planner/dayTemplates';
import { listPlannerItems, listPlannerSeries } from '@/features/planner/repository';
import type { SyncEntityType } from '@/services/api/contracts';
import { listEntities, listTimeEntries } from '@/services/database/entities';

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

