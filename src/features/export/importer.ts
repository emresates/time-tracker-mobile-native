import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { insertDayTemplate, maxTemplateBlocks, maxTemplates, type DayBlock } from '@/features/planner/dayTemplates';
import type { Frequency, RecurrenceRule } from '@/features/planner/recurrence';
import { importPlannerRecords, type PlannerImport, type PlannerInput } from '@/features/planner/repository';
import type {
  Activity, Category, CategoryInput, Priority, Project, ProjectInput, ProjectStatus, SyncEntityType, Task, TaskInput, TaskStatus,
  TimeEntry, TimeEntryInput,
} from '@/services/api/contracts';
import { priorities, projectStatuses, taskStatuses } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { getDatabase, kvGetJson, userKey, writeTransaction } from '@/services/database/db';
import { notifyEntitiesChanged, writeEntity } from '@/services/database/entities';
import { synchronize } from '@/services/sync/engine';
import { backupFormat, backupVersion } from './backup';

/**
 * Imports an export (the "Export" action in Data & sync) into the signed-in account: a JSON export, or CSV files
 * already turned into the same Backup shape by csvImport.ts.
 *
 * - Merges: nothing already in the account is changed or deleted.
 * - Ids: record ids are unique on the server across all accounts, so records are written with new ids and every
 *   link between them (category → project → task → time entry, planner links, series → per-date changes) is
 *   rewritten. Restoring into the account the backup came from keeps records that still exist instead.
 * - Repeats: which backup id was written as which record is kept per account on this device, so importing the same
 *   file again (or retrying after a cancelled or failed import) skips what is already there.
 * - Archived categories and projects are created unarchived, then archived as a separate change after everything
 *   linking to them: the server refuses new links to archived records.
 * Writes go through the normal sync queue, so the import works offline and syncs like any local change.
 */

export const importKinds = ['categories', 'projects', 'tasks', 'timeEntries', 'planner', 'plannerSeries', 'dayTemplates'] as const;
export type ImportKind = (typeof importKinds)[number];
export type ImportCounts = Record<ImportKind, number>;
export type Backup = { exportedAt: string | null } & Record<ImportKind, Record<string, unknown>[]>;
export type ImportResult = { added: ImportCounts; existing: ImportCounts; invalid: ImportCounts; cancelled: boolean };

export type ImportFileErrorCode = 'invalid_file' | 'newer_version' | 'empty' | 'too_many';

/** Upper bound on records in one import (all collections together); larger files are refused before anything is written. */
export const maxImportRecords = 100_000;
/** Upper bound on per-day changes kept for one repeating block. */
const maxOccurrences = 1_000;

/** Throws when a backup holds more records than one import accepts. */
export function assertImportSize(backup: Backup) {
  if (importKinds.reduce((sum, kind) => sum + backup[kind].length, 0) > maxImportRecords) throw new ImportFileError('too_many');
}
export class ImportFileError extends Error {
  readonly code: ImportFileErrorCode;
  constructor(code: ImportFileErrorCode) { super(code); this.code = code; }
}
export class ImportCancelled extends Error { constructor() { super('cancelled'); } }

const zero = (): ImportCounts => Object.fromEntries(importKinds.map(kind => [kind, 0])) as ImportCounts;

// --- Reading the file --------------------------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Reads a JSON export. Throws ImportFileError when the file is not one. */
export function parseBackup(text: string): Backup {
  let json: unknown;
  try { json = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new ImportFileError('invalid_file'); }
  if (!isRecord(json)) throw new ImportFileError('invalid_file');
  if (json.format !== undefined && json.format !== backupFormat) throw new ImportFileError('invalid_file');
  if (typeof json.version === 'number' && json.version > backupVersion) throw new ImportFileError('newer_version');
  const known = importKinds.filter(kind => Array.isArray(json[kind]));
  // Exports before the format marker are recognised by their timestamp and collections.
  if (json.format === undefined && (typeof json.exportedAt !== 'string' || !known.length)) throw new ImportFileError('invalid_file');
  const backup = { exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : null } as Backup;
  for (const kind of importKinds) backup[kind] = Array.isArray(json[kind]) ? (json[kind] as unknown[]).filter(isRecord) : [];
  if (!importKinds.some(kind => backup[kind].length)) throw new ImportFileError('empty');
  assertImportSize(backup);
  return backup;
}

export function summarizeBackup(backup: Backup): ImportCounts {
  return Object.fromEntries(importKinds.map(kind => [kind, backup[kind].length])) as ImportCounts;
}

// --- Field readers (exported files can be edited by hand: nothing is trusted) -----------------------------------

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
// Record ids are GUIDs; anything much longer is not one of ours and is treated as missing.
const id = (value: unknown) => (typeof value === 'string' && value.trim() && value.trim().length <= 100 ? value.trim() : null);
const int = (value: unknown, min: number, max: number) =>
  (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null);
const day = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const oneOf = <T extends string>(value: unknown, options: readonly T[]) => (options as readonly unknown[]).includes(value) ? value as T : undefined;
const data = (row: Record<string, unknown>) => (isRecord(row.data) ? row.data : row);
const instant = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);
const tags = (value: unknown) => (Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string' && !!tag.trim()).map(tag => tag.trim().slice(0, 50)).slice(0, 20) : []);

/** Parents before children; links to records outside the list (or in a cycle) are left for `ref` to resolve. */
function parentsFirst<T>(rows: T[], key: (row: T) => string | null, parent: (row: T) => string | null) {
  const byId = new Map(rows.map(row => [key(row), row]));
  const done = new Set<T>();
  const visiting = new Set<T>();
  const out: T[] = [];
  const visit = (row: T) => {
    if (done.has(row) || visiting.has(row)) return;
    visiting.add(row);
    const up = parent(row);
    const parentRow = up ? byId.get(up) : undefined;
    if (parentRow) visit(parentRow);
    visiting.delete(row);
    done.add(row);
    out.push(row);
  };
  rows.forEach(visit);
  return out;
}

function ruleOf(value: unknown): RecurrenceRule | null {
  if (!isRecord(value)) return null;
  const raw = typeof value.freq === 'string' ? value.freq : typeof value.frequency === 'string' ? value.frequency.toLowerCase() : null;
  const freq = oneOf(raw, ['daily', 'weekly', 'monthly', 'yearly'] as const satisfies readonly Frequency[]);
  if (!freq) return null;
  const weekdays = Array.isArray(value.byWeekday) ? value.byWeekday.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) : null;
  return {
    freq, interval: int(value.interval, 1, 365) ?? 1,
    byWeekday: freq === 'weekly' && weekdays?.length ? [...new Set(weekdays)].sort() : null,
    until: day(value.until), count: int(value.count, 1, 10_000),
  };
}

// --- Import ------------------------------------------------------------------------------------------------------

const mapName = 'importedIds';
const chunkSize = 200;

type Context = {
  ownerId: string;
  /** Backup id → id written in this account (this and earlier imports). */
  map: Record<string, string>;
  /** Ids prepared in the chunk being written: links between rows of one chunk (parent categories, parent tasks). */
  pending: Set<string>;
  result: ImportResult;
  step: () => Promise<void>;
};

async function live(db: SQLiteDatabase, ownerId: string, type: SyncEntityType, value: string) {
  return !!(await db.getFirstAsync('SELECT 1 AS found FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0', ownerId, type, value));
}

/** The account's record for a backup id, if it is already there (restored before, or the same account's own record). */
async function existing(ctx: Context, type: SyncEntityType, original: string | null) {
  if (!original) return null;
  const db = await getDatabase();
  if (await live(db, ctx.ownerId, type, original)) return original;
  const mapped = Object.hasOwn(ctx.map, original) ? ctx.map[original] : undefined;
  return mapped && (ctx.pending.has(mapped) || await live(db, ctx.ownerId, type, mapped)) ? mapped : null;
}

/** Rewrites a link: to the record imported for it, to the same id when it exists here, or to nothing. */
const ref = (ctx: Context, type: SyncEntityType, original: unknown) => existing(ctx, type, id(original));

const saveMap = (tx: SQLiteDatabase, ctx: Context) => tx.runAsync(
  'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  userKey(ctx.ownerId, mapName), JSON.stringify(ctx.map));

type Prepared = { original: string | null; id: string; write: (tx: SQLiteDatabase) => Promise<void> };

/**
 * Prepares each row (skipping those already in the account and invalid ones), then writes them in chunks; each
 * chunk and the updated id map land in one transaction, so a cancelled or crashed import resumes cleanly.
 */
async function importRows<T>(ctx: Context, kind: ImportKind, type: SyncEntityType, rows: T[],
  originalOf: (row: T) => string | null, prepare: (row: T, newId: string) => Promise<((tx: SQLiteDatabase) => Promise<void>) | null>) {
  for (let start = 0; start < rows.length; start += chunkSize) {
    const batch: Prepared[] = [];
    for (const row of rows.slice(start, start + chunkSize)) {
      const original = originalOf(row);
      if (await existing(ctx, type, original)) { ctx.result.existing[kind]++; continue; }
      const newId = randomUUID();
      const write = await prepare(row, newId);
      if (!write) { ctx.result.invalid[kind]++; continue; }
      batch.push({ original, id: newId, write });
      if (original) ctx.map[original] = newId;
      ctx.pending.add(newId);
    }
    if (batch.length) {
      await writeTransaction(async tx => {
        for (const item of batch) {
          await item.write(tx);
        }
        await saveMap(tx, ctx);
      });
      ctx.pending.clear();
      ctx.result.added[kind] += batch.length;
      notifyEntitiesChanged([type], 'local');
    }
    await ctx.step();
  }
}

const now = () => new Date().toISOString();

export async function importBackup(backup: Backup, options: {
  onProgress?: (fraction: number) => void; signal?: { cancelled: boolean };
} = {}): Promise<ImportResult> {
  const ownerId = useSession.getState().ownerId;
  if (!ownerId) throw new Error('not_signed_in');
  // Restoring into the same account after a reinstall: pull its records first so they are recognised, not copied.
  await synchronize({ force: true }).catch(() => undefined);

  const total = Math.max(1, importKinds.reduce((sum, kind) => sum + Math.ceil(backup[kind].length / chunkSize), 0) + 1);
  let done = 0;
  const result: ImportResult = { added: zero(), existing: zero(), invalid: zero(), cancelled: false };
  const ctx: Context = {
    ownerId, result,
    // No prototype: backup ids such as "constructor" or "__proto__" must be plain keys.
    map: Object.assign(Object.create(null) as Record<string, string>, await kvGetJson<Record<string, string>>(userKey(ownerId, mapName))), pending: new Set(),
    step: async () => {
      done++;
      options.onProgress?.(Math.min(0.99, done / total));
      await new Promise(resolve => setTimeout(resolve, 0)); // Lets progress render and cancel land.
      if (options.signal?.cancelled) throw new ImportCancelled();
    },
  };
  const archivedCategories: { id: string; view: Category }[] = [];
  const archivedProjects: { id: string; view: Project }[] = [];

  try {
    // Categories, parents first.
    const categories = parentsFirst(backup.categories, row => id(row.id), row => id(data(row).parentCategoryId));
    await importRows(ctx, 'categories', 'Category', categories, row => id(row.id), async (row, newId) => {
      const d = data(row);
      const name = text(d.name, 100);
      if (!name) return null;
      const input: CategoryInput = {
        name, description: text(d.description, 1000), parentCategoryId: await ref(ctx, 'Category', d.parentCategoryId),
        color: text(d.color, 20), icon: text(d.icon, 50), sortOrder: int(d.sortOrder, -1_000_000, 1_000_000) ?? 0, isArchived: false,
      };
      const view: Category = { id: newId, data: input, version: 0, createdAt: now(), updatedAt: now() };
      if (d.isArchived === true) archivedCategories.push({ id: newId, view });
      return tx => writeEntity(tx, ownerId, 'Category', newId, 'Create', input, view);
    });

    await importRows(ctx, 'projects', 'Project', backup.projects, row => id(row.id), async (row, newId) => {
      const d = data(row);
      const name = text(d.name, 200);
      if (!name) return null;
      const status = oneOf(d.status, projectStatuses) ?? 'Active';
      const input: ProjectInput = {
        name, description: text(d.description, 4000), categoryId: await ref(ctx, 'Category', d.categoryId),
        color: text(d.color, 20), icon: text(d.icon, 50), status: status === 'Archived' ? 'Active' : status,
        priority: oneOf<Priority>(d.priority, priorities) ?? 'Normal', estimatedDurationSeconds: int(d.estimatedDurationSeconds, 0, 10 ** 9),
        startDate: day(d.startDate), dueDate: day(d.dueDate), sortOrder: int(d.sortOrder, -1_000_000, 1_000_000) ?? 0,
      };
      const view: Project = { id: newId, data: input, isArchived: false, version: 0, createdAt: now(), updatedAt: now() };
      if (status === 'Archived' || row.isArchived === true) archivedProjects.push({ id: newId, view });
      return tx => writeEntity(tx, ownerId, 'Project', newId, 'Create', input, view);
    });

    const tasks = parentsFirst(backup.tasks, row => id(row.id), row => id(data(row).parentTaskId));
    await importRows(ctx, 'tasks', 'ProjectTask', tasks, row => id(row.id), async (row, newId) => {
      const d = data(row);
      const title = text(d.title, 300);
      const projectId = await ref(ctx, 'Project', d.projectId);
      if (!title || !projectId) return null;
      const status = oneOf<TaskStatus>(d.status, taskStatuses) ?? 'Pending';
      const input: TaskInput = {
        title, projectId, description: text(d.description, 4000), parentTaskId: await ref(ctx, 'ProjectTask', d.parentTaskId),
        status, priority: oneOf<Priority>(d.priority, priorities) ?? 'Normal', estimatedDurationSeconds: int(d.estimatedDurationSeconds, 0, 10 ** 9),
        startDate: day(d.startDate), dueDate: day(d.dueDate), sortOrder: int(d.sortOrder, -1_000_000, 1_000_000) ?? 0,
      };
      const view: Task = {
        id: newId, data: input, completedAt: status === 'Completed' ? instant(row.completedAt) ?? now() : null,
        version: 0, createdAt: now(), updatedAt: now(),
      };
      return tx => writeEntity(tx, ownerId, 'ProjectTask', newId, 'Create', input, view);
    });

    await importRows(ctx, 'timeEntries', 'TimeEntry', backup.timeEntries, row => id(row.id), async (row, newId) => {
      const startedAt = instant(row.startedAt);
      const endedAt = instant(row.endedAt);
      if (!startedAt || !endedAt) return null;
      const start = Date.parse(startedAt);
      const end = Date.parse(endedAt);
      // Backend rule for entries written by clients: positive, not in the future, at most 31 days.
      if (!(end > start) || end > Date.now() + 60_000 || end - start > 31 * 86_400_000) return null;
      const a = isRecord(row.activity) ? row.activity : {};
      const activity: Activity = {
        projectId: await ref(ctx, 'Project', a.projectId), projectTaskId: await ref(ctx, 'ProjectTask', a.projectTaskId),
        categoryId: await ref(ctx, 'Category', a.categoryId), description: text(a.description, 1000), tags: tags(a.tags),
      };
      const input: TimeEntryInput = { startedAt, endedAt, activity };
      const view: TimeEntry = {
        id: newId, activity, startedAt, endedAt, durationSeconds: Math.floor((end - start) / 1000), source: 'Manual',
        version: 0, createdAt: now(), updatedAt: now(),
      };
      return tx => writeEntity(tx, ownerId, 'TimeEntry', newId, 'Create', input, view);
    });

    await importPlanner(ctx, backup);

    // Templates beyond the per-account limit are counted as not imported (checked up front: a limit error inside a
    // chunk would roll back the whole chunk).
    const templateCount = await (await getDatabase()).getFirstAsync<{ total: number }>(
      "SELECT COUNT(*) AS total FROM entities WHERE owner_id = ? AND entity_type = 'DayTemplate' AND deleted = 0", ownerId);
    let templateRoom = maxTemplates - (templateCount?.total ?? 0);
    await importRows(ctx, 'dayTemplates', 'DayTemplate', backup.dayTemplates, row => id(row.id), async (row, newId) => {
      const name = text(row.name ?? data(row).name, 60);
      const rawBlocks = Array.isArray(row.blocks) ? row.blocks : Array.isArray(data(row).blocks) ? data(row).blocks as unknown[] : [];
      const blocks: DayBlock[] = [];
      for (const raw of rawBlocks.filter(isRecord).slice(0, maxTemplateBlocks)) {
        const block = await plannerFields(ctx, raw);
        if (block) blocks.push(block);
      }
      if (!name || !blocks.length || templateRoom <= 0) return null;
      templateRoom--;
      return async tx => { await insertDayTemplate(tx, ownerId, name, blocks, instant(row.createdAt) ?? now(), newId); };
    });

    // Archive last, as separate queued changes, after everything that links to these records.
    if (archivedCategories.length || archivedProjects.length) {
      await writeTransaction(async tx => {
        for (const { id: categoryId, view } of archivedCategories) {
          const archived = { ...view, data: { ...view.data, isArchived: true } };
          await writeEntity(tx, ownerId, 'Category', categoryId, 'Update', archived.data, archived, { separate: true });
        }
        for (const { id: projectId, view } of archivedProjects) {
          const archived = { ...view, isArchived: true, data: { ...view.data, status: 'Archived' as ProjectStatus } };
          await writeEntity(tx, ownerId, 'Project', projectId, 'Update', archived.data, archived, { separate: true });
        }
      });
      notifyEntitiesChanged(['Category', 'Project'], 'local');
    }
    options.onProgress?.(1);
  } catch (error) {
    if (!(error instanceof ImportCancelled)) throw error;
    result.cancelled = true;
  }
  void synchronize().catch(() => undefined);
  return result;
}

/** Shared block fields of planner items, series and template blocks, with links rewritten. */
async function plannerFields(ctx: Context, d: Record<string, unknown>): Promise<Omit<PlannerInput, 'date' | 'completed'> | null> {
  const title = text(d.title, 120);
  const startMinute = int(d.startMinute, 0, 1439);
  const durationMinutes = int(d.durationMinutes, 5, 1440);
  if (!title || startMinute === null || durationMinutes === null) return null;
  return {
    title, notes: text(d.notes, 2000), startMinute, durationMinutes, color: text(d.color, 20),
    projectId: await ref(ctx, 'Project', d.projectId), categoryId: await ref(ctx, 'Category', d.categoryId),
  };
}

async function importPlanner(ctx: Context, backup: Backup) {
  const write = async (kind: 'planner' | 'plannerSeries', type: 'PlannerItem' | 'PlannerSeries', rows: Record<string, unknown>[],
    prepare: (row: Record<string, unknown>, newId: string) => Promise<PlannerImport | null>) => {
    for (let start = 0; start < rows.length; start += chunkSize) {
      const batch: PlannerImport = { items: [], series: [] };
      const written: [string | null, string][] = [];
      for (const row of rows.slice(start, start + chunkSize)) {
        const original = id(row.id);
        if (await existing(ctx, type, original)) { ctx.result.existing[kind]++; continue; }
        const newId = randomUUID();
        const prepared = await prepare(row, newId);
        if (!prepared) { ctx.result.invalid[kind]++; continue; }
        batch.items.push(...prepared.items);
        batch.series.push(...prepared.series);
        written.push([original, newId]);
        if (original) ctx.map[original] = newId;
        ctx.pending.add(newId);
      }
      if (written.length) {
        await importPlannerRecords(batch, async tx => {
          await saveMap(tx, ctx);
        });
        ctx.pending.clear();
        ctx.result.added[kind] += written.length;
      }
      await ctx.step();
    }
  };

  await write('planner', 'PlannerItem', backup.planner, async (row, newId) => {
    const date = day(row.date ?? data(row).date);
    const fields = await plannerFields(ctx, data(row));
    if (!date || !fields) return null;
    return { items: [{ id: newId, input: { ...fields, date, completed: data(row).completed === true } }], series: [] };
  });

  await write('plannerSeries', 'PlannerSeries', backup.plannerSeries, async (row, newId) => {
    const d = data(row);
    const startDate = day(d.startDate);
    const rule = ruleOf(d.rule);
    const fields = await plannerFields(ctx, d);
    if (!startDate || !rule || !fields || (rule.until && rule.until < startDate)) return null;
    const changes = Array.isArray(row.occurrences) ? row.occurrences.filter(isRecord).slice(0, maxOccurrences) : [];
    const occurrences = changes.flatMap(change => {
      const date = day(change.date);
      if (!date) return [];
      return [{
        date, skipped: change.skipped === true, completed: change.completed === true,
        startMinute: int(change.startMinute, 0, 1439), durationMinutes: int(change.durationMinutes, 5, 1440), title: text(change.title, 120),
      }];
    });
    return { items: [], series: [{ id: newId, input: { ...fields, date: startDate }, startDate, rule, occurrences }] };
  });
}
