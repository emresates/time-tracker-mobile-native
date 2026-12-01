import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useSession } from '@/services/api/session';
import { getDatabase, writeTransaction } from '@/services/database/db';
import { normalizeRule, occurrenceDates, splitRule, type RecurrenceRule } from './recurrence';

/**
 * Planner items are stored on this device only: the backend has no planner/calendar contract yet
 * (see BACKEND_INTEGRATION.md). Rows are scoped by account like every other local table.
 *
 * Two kinds of rows produce items:
 * - single blocks (`planner_items`);
 * - recurring series (`planner_series`), expanded into occurrences for the requested window, with per-date
 *   exceptions (`planner_exceptions`) for "only this event" edits: skip, other time/length/title, completed.
 * Occurrence ids are `<seriesId>@<YYYY-MM-DD>`.
 */
export type PlannerItem = {
  id: string;
  title: string;
  notes: string | null;
  date: string;
  startMinute: number;
  durationMinutes: number;
  color: string | null;
  projectId: string | null;
  categoryId: string | null;
  completed: boolean;
  seriesId: string | null;
  rule: RecurrenceRule | null;
};

export type EditScope = 'this' | 'following' | 'all';

type ItemRow = {
  id: string; title: string; notes: string | null; date: string; start_minute: number; duration_minutes: number;
  color: string | null; project_id: string | null; category_id: string | null; completed: number;
};
type SeriesRow = {
  id: string; title: string; notes: string | null; start_date: string; start_minute: number; duration_minutes: number; rule: string;
  color: string | null; project_id: string | null; category_id: string | null;
};
type ExceptionRow = {
  series_id: string; date: string; skipped: number; completed: number; start_minute: number | null; duration_minutes: number | null; title: string | null;
};

const toItem = (row: ItemRow): PlannerItem => ({
  id: row.id, title: row.title, notes: row.notes, date: row.date, startMinute: row.start_minute,
  durationMinutes: row.duration_minutes, color: row.color, projectId: row.project_id, categoryId: row.category_id,
  completed: row.completed === 1, seriesId: null, rule: null,
});

export const occurrenceId = (seriesId: string, date: string) => `${seriesId}@${date}`;
export function parseOccurrenceId(id: string) {
  const at = id.lastIndexOf('@');
  return at > 0 ? { seriesId: id.slice(0, at), date: id.slice(at + 1) } : null;
}

function toOccurrence(series: SeriesRow, date: string, exception?: ExceptionRow): PlannerItem {
  return {
    id: occurrenceId(series.id, date), title: exception?.title ?? series.title, notes: series.notes, date,
    startMinute: exception?.start_minute ?? series.start_minute, durationMinutes: exception?.duration_minutes ?? series.duration_minutes,
    color: series.color, projectId: series.project_id, categoryId: series.category_id, completed: exception?.completed === 1,
    seriesId: series.id, rule: JSON.parse(series.rule) as RecurrenceRule,
  };
}

const owner = () => {
  const id = useSession.getState().ownerId;
  if (!id) throw new Error('not_signed_in');
  return id;
};

const itemColumns = 'id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed';
const seriesColumns = 'id, title, notes, start_date, start_minute, duration_minutes, rule, color, project_id, category_id';

/** Items whose day key is within [fromKey, toKey] inclusive. Items crossing midnight are stored on their start day. */
export async function listPlannerItems(fromKey: string, toKey: string, options: { includeSeries?: boolean } = {}) {
  const db = await getDatabase();
  const ownerId = owner();
  const singles = (await db.getAllAsync<ItemRow>(
    `SELECT ${itemColumns} FROM planner_items WHERE owner_id = ? AND date >= ? AND date <= ?`, ownerId, fromKey, toKey)).map(toItem);
  if (options.includeSeries === false) return singles.sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
  const series = await db.getAllAsync<SeriesRow>(`SELECT ${seriesColumns} FROM planner_series WHERE owner_id = ? AND start_date <= ?`, ownerId, toKey);
  const exceptions = await db.getAllAsync<ExceptionRow>(
    'SELECT series_id, date, skipped, completed, start_minute, duration_minutes, title FROM planner_exceptions WHERE owner_id = ? AND date >= ? AND date <= ?',
    ownerId, fromKey, toKey);
  const byKey = new Map(exceptions.map(row => [row.series_id + '@' + row.date, row]));
  const occurrences: PlannerItem[] = [];
  for (const row of series) {
    for (const date of occurrenceDates(row.start_date, JSON.parse(row.rule) as RecurrenceRule, fromKey, toKey)) {
      const exception = byKey.get(row.id + '@' + date);
      if (exception?.skipped) continue;
      occurrences.push(toOccurrence(row, date, exception));
    }
  }
  return [...singles, ...occurrences].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute || a.id.localeCompare(b.id));
}

export async function getPlannerItem(id: string) {
  const db = await getDatabase();
  const ownerId = owner();
  const occurrence = parseOccurrenceId(id);
  if (!occurrence) {
    const row = await db.getFirstAsync<ItemRow>(`SELECT ${itemColumns} FROM planner_items WHERE owner_id = ? AND id = ?`, ownerId, id);
    return row ? toItem(row) : null;
  }
  const series = await db.getFirstAsync<SeriesRow>(`SELECT ${seriesColumns} FROM planner_series WHERE owner_id = ? AND id = ?`, ownerId, occurrence.seriesId);
  if (!series) return null;
  const exception = await db.getFirstAsync<ExceptionRow>(
    'SELECT series_id, date, skipped, completed, start_minute, duration_minutes, title FROM planner_exceptions WHERE owner_id = ? AND series_id = ? AND date = ?',
    ownerId, occurrence.seriesId, occurrence.date);
  return toOccurrence(series, occurrence.date, exception ?? undefined);
}

export type PlannerInput = {
  title: string; notes: string | null; date: string; startMinute: number; durationMinutes: number;
  color: string | null; projectId: string | null; categoryId: string | null; completed?: boolean;
};

const clean = (input: PlannerInput) => ({
  title: input.title.trim(), notes: input.notes?.trim() || null, startMinute: Math.round(input.startMinute) % 1440,
  durationMinutes: Math.max(5, Math.round(input.durationMinutes)),
});

async function writeSingle(tx: SQLiteDatabase, ownerId: string, input: PlannerInput, id: string) {
  const now = new Date().toISOString();
  const value = clean(input);
  await tx.runAsync(
    `INSERT INTO planner_items (owner_id, id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_id, id) DO UPDATE SET title = excluded.title, notes = excluded.notes, date = excluded.date,
       start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes, color = excluded.color,
       project_id = excluded.project_id, category_id = excluded.category_id, completed = excluded.completed, updated_at = excluded.updated_at`,
    ownerId, id, value.title, value.notes, input.date, value.startMinute, value.durationMinutes, input.color, input.projectId,
    input.categoryId, input.completed ? 1 : 0, now, now);
}

async function writeSeries(tx: SQLiteDatabase, ownerId: string, input: PlannerInput, startDate: string, rule: RecurrenceRule, id: string) {
  const now = new Date().toISOString();
  const value = clean(input);
  await tx.runAsync(
    `INSERT INTO planner_series (owner_id, id, title, notes, start_date, start_minute, duration_minutes, rule, color, project_id, category_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_id, id) DO UPDATE SET title = excluded.title, notes = excluded.notes, start_date = excluded.start_date,
       start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes, rule = excluded.rule, color = excluded.color,
       project_id = excluded.project_id, category_id = excluded.category_id, updated_at = excluded.updated_at`,
    ownerId, id, value.title, value.notes, startDate, value.startMinute, value.durationMinutes,
    JSON.stringify(normalizeRule(rule, startDate)), input.color, input.projectId, input.categoryId, now, now);
}

async function writeException(tx: SQLiteDatabase, ownerId: string, seriesId: string, date: string,
  patch: { skipped?: boolean; completed?: boolean; startMinute?: number | null; durationMinutes?: number | null; title?: string | null }) {
  const existing = await tx.getFirstAsync<ExceptionRow>(
    'SELECT series_id, date, skipped, completed, start_minute, duration_minutes, title FROM planner_exceptions WHERE owner_id = ? AND series_id = ? AND date = ?',
    ownerId, seriesId, date);
  const next = {
    skipped: patch.skipped ?? existing?.skipped === 1,
    completed: patch.completed ?? existing?.completed === 1,
    startMinute: patch.startMinute !== undefined ? patch.startMinute : existing?.start_minute ?? null,
    durationMinutes: patch.durationMinutes !== undefined ? patch.durationMinutes : existing?.duration_minutes ?? null,
    title: patch.title !== undefined ? patch.title : existing?.title ?? null,
  };
  await tx.runAsync(
    `INSERT INTO planner_exceptions (owner_id, series_id, date, skipped, completed, start_minute, duration_minutes, title, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_id, series_id, date) DO UPDATE SET skipped = excluded.skipped, completed = excluded.completed,
       start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes, title = excluded.title, updated_at = excluded.updated_at`,
    ownerId, seriesId, date, next.skipped ? 1 : 0, next.completed ? 1 : 0, next.startMinute, next.durationMinutes, next.title, new Date().toISOString());
}

async function seriesRow(tx: SQLiteDatabase, ownerId: string, seriesId: string) {
  const row = await tx.getFirstAsync<SeriesRow>(`SELECT ${seriesColumns} FROM planner_series WHERE owner_id = ? AND id = ?`, ownerId, seriesId);
  if (!row) throw new Error('not_found');
  return row;
}

/**
 * Creates or updates a block.
 * - New block: single when `rule` is null, otherwise a series starting on `input.date`.
 * - Existing single: updated; adding a rule turns it into a series starting on its date.
 * - Existing occurrence: `scope` decides — only this date (exception), this and following (split), or the whole series.
 *   Removing the rule for the whole series turns it back into a single block on the edited date.
 */
export async function savePlannerItem(input: PlannerInput, rule: RecurrenceRule | null, existing?: PlannerItem, scope: EditScope = 'all') {
  const ownerId = owner();
  return writeTransaction(async tx => {
    if (!existing) {
      const id = randomUUID();
      if (rule) await writeSeries(tx, ownerId, input, input.date, rule, id); else await writeSingle(tx, ownerId, input, id);
      return id;
    }
    if (!existing.seriesId) {
      if (!rule) { await writeSingle(tx, ownerId, input, existing.id); return existing.id; }
      await tx.runAsync('DELETE FROM planner_items WHERE owner_id = ? AND id = ?', ownerId, existing.id);
      const id = randomUUID();
      await writeSeries(tx, ownerId, input, input.date, rule, id);
      return id;
    }
    const series = await seriesRow(tx, ownerId, existing.seriesId);
    const date = existing.date;
    if (scope === 'this') {
      const value = clean(input);
      await writeException(tx, ownerId, series.id, date, {
        title: value.title !== series.title ? value.title : null,
        startMinute: value.startMinute !== series.start_minute ? value.startMinute : null,
        durationMinutes: value.durationMinutes !== series.duration_minutes ? value.durationMinutes : null,
        completed: input.completed,
      });
      return existing.id;
    }
    if (scope === 'following' && date > series.start_date) {
      const current = JSON.parse(series.rule) as RecurrenceRule;
      const { head } = splitRule(series.start_date, current, date);
      await tx.runAsync('UPDATE planner_series SET rule = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
        JSON.stringify(head), new Date().toISOString(), ownerId, series.id);
      const tailId = randomUUID();
      if (rule) {
        const tailRule = current.count && rule.count === current.count ? splitRule(series.start_date, current, date).tail : rule;
        await writeSeries(tx, ownerId, input, date, tailRule, tailId);
        // Later exceptions follow the new series.
        await tx.runAsync('UPDATE planner_exceptions SET series_id = ? WHERE owner_id = ? AND series_id = ? AND date >= ?', tailId, ownerId, series.id, date);
      } else {
        await tx.runAsync('DELETE FROM planner_exceptions WHERE owner_id = ? AND series_id = ? AND date >= ?', ownerId, series.id, date);
        await writeSingle(tx, ownerId, input, tailId);
      }
      return tailId;
    }
    // Whole series (also "following" on the first occurrence).
    if (!rule) {
      await tx.runAsync('DELETE FROM planner_series WHERE owner_id = ? AND id = ?', ownerId, series.id);
      await tx.runAsync('DELETE FROM planner_exceptions WHERE owner_id = ? AND series_id = ?', ownerId, series.id);
      const id = randomUUID();
      await writeSingle(tx, ownerId, input, id);
      return id;
    }
    await writeSeries(tx, ownerId, input, series.start_date, rule, series.id);
    return occurrenceId(series.id, date);
  });
}

/** Deletes a block; for an occurrence, `scope` picks this date, this and following, or the whole series. */
export async function deletePlannerItem(item: PlannerItem, scope: EditScope = 'all') {
  const ownerId = owner();
  await writeTransaction(async tx => {
    if (!item.seriesId) {
      await tx.runAsync('DELETE FROM planner_items WHERE owner_id = ? AND id = ?', ownerId, item.id);
      return;
    }
    const series = await seriesRow(tx, ownerId, item.seriesId);
    if (scope === 'this') { await writeException(tx, ownerId, series.id, item.date, { skipped: true }); return; }
    if (scope === 'following' && item.date > series.start_date) {
      const { head } = splitRule(series.start_date, JSON.parse(series.rule) as RecurrenceRule, item.date);
      await tx.runAsync('UPDATE planner_series SET rule = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
        JSON.stringify(head), new Date().toISOString(), ownerId, series.id);
      await tx.runAsync('DELETE FROM planner_exceptions WHERE owner_id = ? AND series_id = ? AND date >= ?', ownerId, series.id, item.date);
      return;
    }
    await tx.runAsync('DELETE FROM planner_series WHERE owner_id = ? AND id = ?', ownerId, series.id);
    await tx.runAsync('DELETE FROM planner_exceptions WHERE owner_id = ? AND series_id = ?', ownerId, series.id);
  });
}

/** Completion is per date for recurring blocks. */
export async function setPlannerCompleted(item: PlannerItem, completed: boolean) {
  const ownerId = owner();
  await writeTransaction(async tx => {
    if (item.seriesId) await writeException(tx, ownerId, item.seriesId, item.date, { completed });
    else await tx.runAsync('UPDATE planner_items SET completed = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
      completed ? 1 : 0, new Date().toISOString(), ownerId, item.id);
  });
}

/** Drag/resize. For a recurring block this changes only that date (like moving one event in a calendar). */
export async function movePlannerItem(item: PlannerItem, startMinute: number, durationMinutes: number) {
  const ownerId = owner();
  await writeTransaction(async tx => {
    if (item.seriesId) {
      const series = await seriesRow(tx, ownerId, item.seriesId);
      const minute = Math.round(startMinute);
      const length = Math.max(5, Math.round(durationMinutes));
      await writeException(tx, ownerId, item.seriesId, item.date, {
        startMinute: minute !== series.start_minute ? minute : null,
        durationMinutes: length !== series.duration_minutes ? length : null,
      });
      return;
    }
    await tx.runAsync('UPDATE planner_items SET start_minute = ?, duration_minutes = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
      Math.round(startMinute), Math.max(5, Math.round(durationMinutes)), new Date().toISOString(), ownerId, item.id);
  });
}

/** All series, for export. */
export async function listPlannerSeries() {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SeriesRow>(`SELECT ${seriesColumns} FROM planner_series WHERE owner_id = ?`, owner());
  return rows.map(row => ({ ...row, rule: JSON.parse(row.rule) as RecurrenceRule }));
}

export function usePlannerItems(fromKey: string, toKey: string) {
  const ownerId = useSession(state => state.ownerId);
  return useQuery({
    queryKey: ['planner', ownerId, fromKey, toKey], enabled: !!ownerId,
    queryFn: () => listPlannerItems(fromKey, toKey),
  });
}

export function usePlannerItem(id: string | undefined) {
  const ownerId = useSession(state => state.ownerId);
  return useQuery({ queryKey: ['planner', ownerId, 'one', id], enabled: !!ownerId && !!id, queryFn: () => getPlannerItem(id!) });
}

/** Wraps planner writes and refreshes planner queries afterwards. */
export function usePlannerMutation<TArgs>(write: (args: TArgs) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSettled: () => client.invalidateQueries({ queryKey: ['planner'] }),
  });
}

