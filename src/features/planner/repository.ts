import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  PlannerEntityType, PlannerItemInput, PlannerItemView, PlannerOccurrenceInput,
  PlannerOccurrenceView, PlannerSeriesInput, PlannerSeriesView, RecurrenceRuleDto,
} from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { getDatabase, legacyPlannerTables, writeTransaction } from '@/services/database/db';
import { deleteEntityInTransaction, notifyEntitiesChanged, writeEntity } from '@/services/database/entities';
import { normalizeRule, occurrenceDates, occurrenceRecordId, splitRule, type Frequency, type RecurrenceRule } from './recurrence';

/**
 * Planner data is synced with the backend (api/v1/planner/*) through the same offline-first queue as every other
 * entity: each write updates the local copy and queues its mutation in one SQLite transaction.
 *
 * Three record types produce the items shown in the planner:
 * - `PlannerItem`: a one-off block;
 * - `PlannerSeries`: a recurring block, expanded into occurrences for the requested window;
 * - `PlannerOccurrence`: the per-date state of one occurrence ("only this event": skip, done, other time/length/title),
 *   with an id derived from (series, date) so every device writes the same record.
 * Occurrence item ids shown in the UI are `<seriesId>@<YYYY-MM-DD>`.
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

export const occurrenceId = (seriesId: string, date: string) => `${seriesId}@${date}`;
export function parseOccurrenceId(id: string) {
  const at = id.lastIndexOf('@');
  return at > 0 ? { seriesId: id.slice(0, at), date: id.slice(at + 1) } : null;
}

// --- Rule mapping (API uses PascalCase frequencies) --------------------------------------------------------------

const toFrequency = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' } as const;

export function ruleToDto(rule: RecurrenceRule, startDate: string): RecurrenceRuleDto {
  const value = normalizeRule(rule, startDate);
  return {
    frequency: toFrequency[value.freq], interval: value.interval,
    byWeekday: value.freq === 'weekly' ? value.byWeekday ?? null : null, until: value.until ?? null, count: value.count ?? null,
  };
}

export function ruleFromDto(rule: RecurrenceRuleDto): RecurrenceRule {
  return {
    freq: rule.frequency.toLowerCase() as Frequency, interval: rule.interval,
    byWeekday: rule.byWeekday ?? null, until: rule.until ?? null, count: rule.count ?? null,
  };
}

// --- Reading -----------------------------------------------------------------------------------------------------

const toItem = (view: PlannerItemView): PlannerItem => ({
  id: view.id, title: view.data.title, notes: view.data.notes, date: view.data.date, startMinute: view.data.startMinute,
  durationMinutes: view.data.durationMinutes, color: view.data.color, projectId: view.data.projectId, categoryId: view.data.categoryId,
  completed: view.data.completed, seriesId: null, rule: null,
});

function toOccurrence(series: PlannerSeriesView, date: string, change?: PlannerOccurrenceView): PlannerItem {
  const data = series.data;
  return {
    id: occurrenceId(series.id, date), title: change?.data.title ?? data.title, notes: data.notes, date,
    startMinute: change?.data.startMinute ?? data.startMinute, durationMinutes: change?.data.durationMinutes ?? data.durationMinutes,
    color: data.color, projectId: data.projectId, categoryId: data.categoryId, completed: change?.data.completed ?? false,
    seriesId: series.id, rule: ruleFromDto(data.rule),
  };
}

const owner = () => {
  const id = useSession.getState().ownerId;
  if (!id) throw new Error('not_signed_in');
  return id;
};

async function select<T>(db: SQLiteDatabase, ownerId: string, type: PlannerEntityType, where = '', ...params: (string | number)[]) {
  const rows = await db.getAllAsync<{ payload: string }>(
    `SELECT payload FROM entities WHERE owner_id = ? AND entity_type = ? AND deleted = 0 ${where}`, ownerId, type, ...params);
  return rows.map(row => JSON.parse(row.payload) as T);
}

async function one<T>(db: SQLiteDatabase, ownerId: string, type: PlannerEntityType, id: string) {
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0', ownerId, type, id);
  return row ? JSON.parse(row.payload) as T : null;
}

/** Items whose day key is within [fromKey, toKey] inclusive. Items crossing midnight are stored on their start day. */
export async function listPlannerItems(fromKey: string, toKey: string, options: { includeSeries?: boolean } = {}) {
  const ownerId = owner();
  await adoptLegacyPlanner(ownerId);
  const db = await getDatabase();
  const singles = (await select<PlannerItemView>(db, ownerId, 'PlannerItem', 'AND plan_date >= ? AND plan_date <= ?', fromKey, toKey)).map(toItem);
  if (options.includeSeries === false) return singles.sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
  const series = await select<PlannerSeriesView>(db, ownerId, 'PlannerSeries', 'AND plan_date <= ?', toKey);
  const changes = await select<PlannerOccurrenceView>(db, ownerId, 'PlannerOccurrence', 'AND plan_date >= ? AND plan_date <= ?', fromKey, toKey);
  const byKey = new Map(changes.map(change => [change.data.seriesId + '@' + change.data.date, change]));
  const occurrences: PlannerItem[] = [];
  for (const row of series) {
    if (row.data.rule.until && row.data.rule.until < fromKey) continue;
    for (const date of occurrenceDates(row.data.startDate, ruleFromDto(row.data.rule), fromKey, toKey)) {
      const change = byKey.get(row.id + '@' + date);
      if (change?.data.skipped) continue;
      occurrences.push(toOccurrence(row, date, change));
    }
  }
  return [...singles, ...occurrences].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute || a.id.localeCompare(b.id));
}

export async function getPlannerItem(id: string) {
  const ownerId = owner();
  await adoptLegacyPlanner(ownerId);
  const db = await getDatabase();
  const occurrence = parseOccurrenceId(id);
  if (!occurrence) {
    const view = await one<PlannerItemView>(db, ownerId, 'PlannerItem', id);
    return view ? toItem(view) : null;
  }
  const series = await one<PlannerSeriesView>(db, ownerId, 'PlannerSeries', occurrence.seriesId);
  if (!series) return null;
  const change = await one<PlannerOccurrenceView>(db, ownerId, 'PlannerOccurrence', occurrenceRecordId(series.id, occurrence.date));
  return toOccurrence(series, occurrence.date, change ?? undefined);
}

// --- Writing -----------------------------------------------------------------------------------------------------

export type PlannerInput = {
  title: string; notes: string | null; date: string; startMinute: number; durationMinutes: number;
  color: string | null; projectId: string | null; categoryId: string | null; completed?: boolean;
};

const clampMinute = (value: number) => ((Math.round(value) % 1440) + 1440) % 1440;
const clampLength = (value: number) => Math.min(1440, Math.max(5, Math.round(value)));

const clean = (input: PlannerInput) => ({
  title: input.title.trim().slice(0, 120), notes: input.notes?.trim().slice(0, 2000) || null,
  startMinute: clampMinute(input.startMinute), durationMinutes: clampLength(input.durationMinutes),
});

/** Links to a project or category that no longer exist on this device are dropped, so the server accepts the write. */
async function links(tx: SQLiteDatabase, ownerId: string, input: PlannerInput) {
  const exists = async (type: 'Project' | 'Category', id: string | null) => !!id && !!(await tx.getFirstAsync(
    'SELECT 1 AS found FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0', ownerId, type, id));
  return {
    projectId: await exists('Project', input.projectId) ? input.projectId : null,
    categoryId: await exists('Category', input.categoryId) ? input.categoryId : null,
  };
}

type Writer = { tx: SQLiteDatabase; ownerId: string; touched: Set<PlannerEntityType> };

async function put<K extends PlannerEntityType>(w: Writer, type: K, id: string,
  data: K extends 'PlannerItem' ? PlannerItemInput : K extends 'PlannerSeries' ? PlannerSeriesInput : PlannerOccurrenceInput) {
  const existing = await one<{ version: number; createdAt: string }>(w.tx, w.ownerId, type, id);
  const now = new Date().toISOString();
  const view = { id, data, version: existing?.version ?? 0, createdAt: existing?.createdAt ?? now, updatedAt: now };
  // writeEntity's input/view types are keyed by entity type; the planner shapes match them by construction.
  await writeEntity(w.tx, w.ownerId, type, id, existing ? 'Update' : 'Create', data as never, view as never);
  w.touched.add(type);
}

async function remove(w: Writer, type: PlannerEntityType, id: string) {
  await deleteEntityInTransaction(w.tx, w.ownerId, type, id);
  w.touched.add(type);
}

async function putItem(w: Writer, id: string, input: PlannerInput) {
  const value = clean(input);
  await put(w, 'PlannerItem', id, {
    title: value.title, date: input.date, startMinute: value.startMinute, durationMinutes: value.durationMinutes, notes: value.notes,
    color: input.color, ...(await links(w.tx, w.ownerId, input)), completed: !!input.completed,
  });
}

async function putSeries(w: Writer, id: string, input: PlannerInput, startDate: string, rule: RecurrenceRule | RecurrenceRuleDto) {
  const value = clean(input);
  const dto = 'frequency' in rule ? rule : ruleToDto(rule, startDate);
  await put(w, 'PlannerSeries', id, {
    title: value.title, startDate, startMinute: value.startMinute, durationMinutes: value.durationMinutes, rule: dto,
    notes: value.notes, color: input.color, ...(await links(w.tx, w.ownerId, input)),
  });
}

type OccurrencePatch = Partial<Pick<PlannerOccurrenceInput, 'skipped' | 'completed' | 'startMinute' | 'durationMinutes' | 'title'>>;

async function patchOccurrence(w: Writer, seriesId: string, date: string, patch: OccurrencePatch) {
  const id = occurrenceRecordId(seriesId, date);
  const current = (await one<PlannerOccurrenceView>(w.tx, w.ownerId, 'PlannerOccurrence', id))?.data;
  await put(w, 'PlannerOccurrence', id, {
    seriesId, date,
    skipped: patch.skipped ?? current?.skipped ?? false,
    completed: patch.completed ?? current?.completed ?? false,
    startMinute: patch.startMinute !== undefined ? patch.startMinute : current?.startMinute ?? null,
    durationMinutes: patch.durationMinutes !== undefined ? patch.durationMinutes : current?.durationMinutes ?? null,
    title: patch.title !== undefined ? patch.title : current?.title ?? null,
  });
}

const occurrencesOf = (w: Writer, seriesId: string, fromDate = '0000-01-01') =>
  select<PlannerOccurrenceView>(w.tx, w.ownerId, 'PlannerOccurrence', 'AND series_ref = ? AND plan_date >= ?', seriesId, fromDate);

async function seriesView(w: Writer, seriesId: string) {
  const view = await one<PlannerSeriesView>(w.tx, w.ownerId, 'PlannerSeries', seriesId);
  if (!view) throw new Error('not_found');
  return view;
}

const seriesInput = (series: PlannerSeriesView): PlannerInput => ({ ...series.data, date: series.data.startDate });

/** Ends a series the day before `date` ("this and following"). */
async function endSeriesBefore(w: Writer, series: PlannerSeriesView, date: string) {
  const { head } = splitRule(series.data.startDate, ruleFromDto(series.data.rule), date);
  await putSeries(w, series.id, seriesInput(series), series.data.startDate, head);
}

async function planner<T>(work: (w: Writer) => Promise<T>) {
  const ownerId = owner();
  await adoptLegacyPlanner(ownerId);
  const touched = new Set<PlannerEntityType>();
  const result = await writeTransaction(tx => work({ tx, ownerId, touched }));
  notifyEntitiesChanged([...touched], 'local');
  return result;
}

/**
 * Creates or updates a block.
 * - New block: single when `rule` is null, otherwise a series starting on `input.date`.
 * - Existing single: updated; adding a rule turns it into a series starting on its date.
 * - Existing occurrence: `scope` decides — only this date, this and following (split), or the whole series.
 *   Removing the rule for the whole series turns it back into a single block on the edited date.
 */
export function savePlannerItem(input: PlannerInput, rule: RecurrenceRule | null, existing?: PlannerItem, scope: EditScope = 'all') {
  return planner(async w => {
    if (!existing) {
      const id = randomUUID();
      if (rule) await putSeries(w, id, input, input.date, rule); else await putItem(w, id, input);
      return id;
    }
    if (!existing.seriesId) {
      if (!rule) { await putItem(w, existing.id, input); return existing.id; }
      await remove(w, 'PlannerItem', existing.id);
      const id = randomUUID();
      await putSeries(w, id, input, input.date, rule);
      return id;
    }
    const series = await seriesView(w, existing.seriesId);
    const date = existing.date;
    if (scope === 'this') {
      const value = clean(input);
      await patchOccurrence(w, series.id, date, {
        title: value.title !== series.data.title ? value.title : null,
        startMinute: value.startMinute !== series.data.startMinute ? value.startMinute : null,
        durationMinutes: value.durationMinutes !== series.data.durationMinutes ? value.durationMinutes : null,
        completed: input.completed,
      });
      return existing.id;
    }
    if (scope === 'following' && date > series.data.startDate) {
      const current = ruleFromDto(series.data.rule);
      await endSeriesBefore(w, series, date);
      const later = await occurrencesOf(w, series.id, date);
      for (const change of later) await remove(w, 'PlannerOccurrence', change.id);
      const tailId = randomUUID();
      if (!rule) { await putItem(w, tailId, input); return tailId; }
      const tailRule = current.count && rule.count === current.count ? splitRule(series.data.startDate, current, date).tail : rule;
      await putSeries(w, tailId, input, date, tailRule);
      // Per-date changes after the split follow the new series.
      for (const change of later) await patchOccurrence(w, tailId, change.data.date, change.data);
      return occurrenceId(tailId, date);
    }
    // Whole series (also "following" on the first occurrence).
    if (!rule) {
      for (const change of await occurrencesOf(w, series.id)) await remove(w, 'PlannerOccurrence', change.id);
      await remove(w, 'PlannerSeries', series.id);
      const id = randomUUID();
      await putItem(w, id, input);
      return id;
    }
    await putSeries(w, series.id, input, series.data.startDate, rule);
    return occurrenceId(series.id, date);
  });
}

/** Deletes a block; for an occurrence, `scope` picks this date, this and following, or the whole series. */
export function deletePlannerItem(item: PlannerItem, scope: EditScope = 'all') {
  return planner(async w => {
    if (!item.seriesId) { await remove(w, 'PlannerItem', item.id); return; }
    const series = await seriesView(w, item.seriesId);
    if (scope === 'this') { await patchOccurrence(w, series.id, item.date, { skipped: true }); return; }
    if (scope === 'following' && item.date > series.data.startDate) {
      await endSeriesBefore(w, series, item.date);
      for (const change of await occurrencesOf(w, series.id, item.date)) await remove(w, 'PlannerOccurrence', change.id);
      return;
    }
    // Per-date changes go first; the server also removes any it has that this device has not seen yet.
    for (const change of await occurrencesOf(w, series.id)) await remove(w, 'PlannerOccurrence', change.id);
    await remove(w, 'PlannerSeries', series.id);
  });
}

/** Undoes "delete only this occurrence". */
export function restoreOccurrence(item: PlannerItem) {
  return planner(async w => { if (item.seriesId) await patchOccurrence(w, item.seriesId, item.date, { skipped: false }); });
}

/** Completion is per date for recurring blocks. */
export function setPlannerCompleted(item: PlannerItem, completed: boolean) {
  return planner(async w => {
    if (item.seriesId) { await patchOccurrence(w, item.seriesId, item.date, { completed }); return; }
    await putItem(w, item.id, { ...item, completed });
  });
}

/** Drag/resize. For a recurring block this changes only that date (like moving one event in a calendar). */
export function movePlannerItem(item: PlannerItem, startMinute: number, durationMinutes: number) {
  return planner(async w => {
    const minute = clampMinute(startMinute);
    const length = clampLength(durationMinutes);
    if (!item.seriesId) { await putItem(w, item.id, { ...item, startMinute: minute, durationMinutes: length }); return; }
    const series = await seriesView(w, item.seriesId);
    await patchOccurrence(w, item.seriesId, item.date, {
      startMinute: minute !== series.data.startMinute ? minute : null,
      durationMinutes: length !== series.data.durationMinutes ? length : null,
    });
  });
}

/**
 * Adds one-off blocks on `date` in one transaction (pasting a copied day or applying a day template).
 * Returns the new ids, so the paste can be undone with `deletePlannerBlocks`.
 */
export function addPlannerBlocks(date: string, blocks: Omit<PlannerInput, 'date' | 'completed'>[]) {
  return planner(async w => {
    const ids: string[] = [];
    for (const block of blocks) {
      const id = randomUUID();
      await putItem(w, id, { ...block, date, completed: false });
      ids.push(id);
    }
    return ids;
  });
}

/** Removes one-off blocks by id in one transaction; ids that no longer exist are ignored. */
export function deletePlannerBlocks(ids: string[]) {
  return planner(async w => {
    for (const id of ids) {
      if (await one(w.tx, w.ownerId, 'PlannerItem', id)) await remove(w, 'PlannerItem', id);
    }
  });
}

export type PlannerImport = {
  items: { id: string; input: PlannerInput }[];
  series: {
    id: string; input: PlannerInput; startDate: string; rule: RecurrenceRule;
    occurrences: ({ date: string } & OccurrencePatch)[];
  }[];
};

/**
 * Writes imported blocks and series with the ids the importer chose, in one transaction together with
 * `alsoInTransaction` (the importer records which backup ids it has written, so a retry does not duplicate).
 */
export function importPlannerRecords(data: PlannerImport, alsoInTransaction?: (tx: SQLiteDatabase) => Promise<void>) {
  return planner(async w => {
    for (const item of data.items) await putItem(w, item.id, item.input);
    for (const series of data.series) {
      await putSeries(w, series.id, series.input, series.startDate, series.rule);
      for (const { date, ...patch } of series.occurrences) {
        if (date >= series.startDate) await patchOccurrence(w, series.id, date, patch);
      }
    }
    await alsoInTransaction?.(w.tx);
  });
}

/** All series with their per-date changes, for export. */
export async function listPlannerSeries() {
  const ownerId = owner();
  await adoptLegacyPlanner(ownerId);
  const db = await getDatabase();
  const series = await select<PlannerSeriesView>(db, ownerId, 'PlannerSeries');
  const changes = await select<PlannerOccurrenceView>(db, ownerId, 'PlannerOccurrence');
  return series.map(view => ({
    id: view.id, ...view.data, rule: ruleFromDto(view.data.rule),
    occurrences: changes.filter(change => change.data.seriesId === view.id).map(change => change.data),
  }));
}

// --- Pre-sync data -----------------------------------------------------------------------------------------------

type LegacyItem = { id: string; title: string; notes: string | null; date: string; start_minute: number; duration_minutes: number; color: string | null; project_id: string | null; category_id: string | null; completed: number };
type LegacySeries = Omit<LegacyItem, 'date' | 'completed'> & { start_date: string; rule: string };
type LegacyException = { series_id: string; date: string; skipped: number; completed: number; start_minute: number | null; duration_minutes: number | null; title: string | null };

const adoption = new Map<string, Promise<void>>();

/**
 * Before the backend had a planner API, blocks lived in device-only tables. The first time their account uses the
 * planner afterwards, they are queued for upload like new local changes and removed from the old tables.
 */
export function adoptLegacyPlanner(ownerId: string) {
  let pending = adoption.get(ownerId);
  if (!pending) {
    pending = adopt(ownerId).catch(error => { adoption.delete(ownerId); throw error; });
    adoption.set(ownerId, pending);
  }
  return pending;
}

async function adopt(ownerId: string) {
  const db = await getDatabase();
  const found = await db.getFirstAsync<{ total: number }>(
    `SELECT (SELECT COUNT(*) FROM planner_items WHERE owner_id = ?) + (SELECT COUNT(*) FROM planner_series WHERE owner_id = ?) AS total`, ownerId, ownerId);
  if (!found?.total) return;
  const touched = new Set<PlannerEntityType>();
  await writeTransaction(async tx => {
    const w: Writer = { tx, ownerId, touched };
    const fields = (row: LegacyItem | LegacySeries) => ({
      title: row.title || '—', notes: row.notes, startMinute: row.start_minute, durationMinutes: row.duration_minutes,
      color: row.color, projectId: row.project_id, categoryId: row.category_id,
    });
    for (const row of await tx.getAllAsync<LegacyItem>('SELECT * FROM planner_items WHERE owner_id = ?', ownerId)) {
      await putItem(w, row.id, { ...fields(row), date: row.date, completed: row.completed === 1 });
    }
    for (const row of await tx.getAllAsync<LegacySeries>('SELECT * FROM planner_series WHERE owner_id = ?', ownerId)) {
      await putSeries(w, row.id, { ...fields(row), date: row.start_date }, row.start_date, JSON.parse(row.rule) as RecurrenceRule);
    }
    for (const row of await tx.getAllAsync<LegacyException>('SELECT * FROM planner_exceptions WHERE owner_id = ?', ownerId)) {
      if (!(await one(tx, ownerId, 'PlannerSeries', row.series_id))) continue;
      await patchOccurrence(w, row.series_id, row.date, {
        skipped: row.skipped === 1, completed: row.completed === 1, startMinute: row.start_minute,
        durationMinutes: row.duration_minutes, title: row.title,
      });
    }
    for (const table of legacyPlannerTables) await tx.runAsync(`DELETE FROM ${table} WHERE owner_id = ?`, ownerId);
  });
  notifyEntitiesChanged([...touched], 'local');
}

// --- Hooks -------------------------------------------------------------------------------------------------------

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
