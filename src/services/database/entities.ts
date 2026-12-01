import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { EntityByType, InputByType, MutationOperation, SyncEntityType } from '../api/contracts';
import { inputFromView } from '../sync/mapping';
import { getDatabase, writeTransaction } from './db';

/** Local view of a synced entity: the server payload shape plus local sync markers. */
export type Local<T> = T & { localPending: boolean };

type EntityRow = { id: string; payload: string; pending: number; server_version: number; server_payload: string | null; deleted: number };

export type ChangeSource = 'local' | 'sync';
type Listener = (types: SyncEntityType[], source: ChangeSource) => void;
const listeners = new Set<Listener>();
/** Subscribe to local data changes: optimistic local writes ('local') and applied server data ('sync'). */
export function onEntitiesChanged(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function notifyEntitiesChanged(types: SyncEntityType[], source: ChangeSource) {
  if (types.length) listeners.forEach(listener => listener(types, source));
}

const parse = <T>(row: EntityRow) => ({ ...(JSON.parse(row.payload) as T), localPending: row.pending === 1 });

export async function listEntities<K extends SyncEntityType>(ownerId: string, type: K): Promise<Local<EntityByType[K]>[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<EntityRow>(
    'SELECT id, payload, pending, server_version, server_payload, deleted FROM entities WHERE owner_id = ? AND entity_type = ? AND deleted = 0',
    ownerId, type);
  return rows.map(row => parse<EntityByType[K]>(row));
}

export async function getEntity<K extends SyncEntityType>(ownerId: string, type: K, id: string): Promise<Local<EntityByType[K]> | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<EntityRow>(
    'SELECT id, payload, pending, server_version, server_payload, deleted FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0',
    ownerId, type, id);
  return row ? parse<EntityByType[K]>(row) : null;
}

export type EntryQuery = { from?: Date; until?: Date; projectId?: string; taskId?: string; limit?: number; offset?: number };

/**
 * Time entries overlapping [from, until), newest first. Filters run on indexed generated columns
 * (started_ms, ended_ms, project_ref, task_ref), so large histories are not parsed row by row.
 */
export async function listTimeEntries(ownerId: string, query: EntryQuery = {}) {
  const db = await getDatabase();
  const where = ['owner_id = ?', "entity_type = 'TimeEntry'", 'deleted = 0'];
  const params: (string | number)[] = [ownerId];
  if (query.from) { where.push('ended_ms > ?'); params.push(query.from.getTime()); }
  if (query.until) { where.push('started_ms < ?'); params.push(query.until.getTime()); }
  if (query.projectId) { where.push('project_ref = ?'); params.push(query.projectId); }
  if (query.taskId) { where.push('task_ref = ?'); params.push(query.taskId); }
  let sql = `SELECT id, payload, pending, server_version, server_payload, deleted FROM entities WHERE ${where.join(' AND ')}
    ORDER BY started_ms DESC`;
  if (query.limit) { sql += ' LIMIT ? OFFSET ?'; params.push(query.limit, query.offset ?? 0); }
  const rows = await db.getAllAsync<EntityRow>(sql, ...params);
  return rows.map(row => parse<EntityByType['TimeEntry']>(row));
}

/** Tracked seconds per project or task across all time, aggregated in SQL. */
export async function trackedTotals(ownerId: string, by: 'project' | 'task') {
  const db = await getDatabase();
  const column = by === 'project' ? 'project_ref' : 'task_ref';
  const rows = await db.getAllAsync<{ ref: string; seconds: number }>(
    `SELECT ${column} AS ref, SUM(duration_s) AS seconds FROM entities
     WHERE owner_id = ? AND entity_type = 'TimeEntry' AND deleted = 0 AND ${column} IS NOT NULL GROUP BY ${column}`, ownerId);
  return new Map(rows.map(row => [row.ref, Number(row.seconds) || 0]));
}

/** Count and total seconds of all time entries. */
export async function entryTotals(ownerId: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ total: number; seconds: number | null }>(
    "SELECT COUNT(*) AS total, SUM(duration_s) AS seconds FROM entities WHERE owner_id = ? AND entity_type = 'TimeEntry' AND deleted = 0", ownerId);
  return { count: row?.total ?? 0, seconds: Number(row?.seconds ?? 0) };
}

export async function countEntities(ownerId: string) {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ entity_type: SyncEntityType; total: number }>(
    'SELECT entity_type, COUNT(*) AS total FROM entities WHERE owner_id = ? AND deleted = 0 GROUP BY entity_type', ownerId);
  return Object.fromEntries(rows.map(row => [row.entity_type, row.total])) as Partial<Record<SyncEntityType, number>>;
}

type PendingMutationRow = { seq: number; operation: MutationOperation; sent: number; state: string };

async function enqueue(tx: SQLiteDatabase, ownerId: string, type: SyncEntityType, id: string,
  operation: MutationOperation, payload: unknown, baseVersion: number, separate = false) {
  const last = await tx.getFirstAsync<PendingMutationRow>(
    'SELECT seq, operation, sent, state FROM mutations WHERE owner_id = ? AND entity_id = ? ORDER BY seq DESC LIMIT 1',
    ownerId, id);
  const now = new Date().toISOString();
  // A queued change that has never left the device can be rewritten safely: it has no server receipt yet.
  if (last && last.state === 'pending' && last.sent === 0) {
    if (operation === 'Delete' && last.operation === 'Create') {
      await tx.runAsync('DELETE FROM mutations WHERE seq = ?', last.seq);
      return 'dropped' as const;
    }
    if (operation === 'Delete') {
      await tx.runAsync("UPDATE mutations SET operation = 'Delete', payload = NULL, client_timestamp = ? WHERE seq = ?", now, last.seq);
      return 'merged' as const;
    }
    if (operation === 'Update' && !separate) {
      await tx.runAsync('UPDATE mutations SET payload = ?, client_timestamp = ? WHERE seq = ?', JSON.stringify(payload), now, last.seq);
      return 'merged' as const;
    }
  }
  await tx.runAsync(
    `INSERT INTO mutations (owner_id, mutation_id, entity_type, entity_id, operation, base_version, payload, client_timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ownerId, randomUUID(), type, id, operation, operation === 'Create' ? 0 : baseVersion,
    payload === null ? null : JSON.stringify(payload), now);
  return 'queued' as const;
}

/**
 * Writes the optimistic local copy and its outbound mutation in one SQLite transaction,
 * so a crash can never leave one without the other.
 * `separate`: queue an update as its own mutation instead of folding it into an unsent create, so the server sees
 * both states in order (an import creates a project unarchived, links its tasks, then archives it).
 */
export async function writeEntity<K extends SyncEntityType>(tx: SQLiteDatabase, ownerId: string, type: K, id: string,
  operation: 'Create' | 'Update', input: InputByType[K], view: EntityByType[K], options: { separate?: boolean } = {}) {
  const existing = await tx.getFirstAsync<{ server_version: number }>(
    'SELECT server_version FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, type, id);
  await tx.runAsync(
    `INSERT INTO entities (owner_id, entity_type, id, server_version, payload, pending, deleted, updated_at)
     VALUES (?, ?, ?, 0, ?, 1, 0, ?)
     ON CONFLICT(owner_id, entity_type, id) DO UPDATE SET payload = excluded.payload, pending = 1, deleted = 0, updated_at = excluded.updated_at`,
    ownerId, type, id, JSON.stringify(view), new Date().toISOString());
  // An update for a row that never existed locally is a create. Rows created offline keep base version 0
  // until their create is acknowledged; the sync engine rebases queued follow-ups at that point.
  await enqueue(tx, ownerId, type, id, !existing && operation === 'Update' ? 'Create' : operation, input, existing?.server_version ?? 0, options.separate);
}

export async function saveEntity<K extends SyncEntityType>(ownerId: string, type: K, id: string,
  operation: 'Create' | 'Update', input: InputByType[K], view: EntityByType[K]) {
  await writeTransaction(tx => writeEntity(tx, ownerId, type, id, operation, input, view));
  notifyEntitiesChanged([type], 'local');
}

export type NewEntity<K extends SyncEntityType> = { type: K; id: string; input: InputByType[K]; view: EntityByType[K] };

/**
 * Creates several entities and runs `alsoInTransaction` atomically: either all rows, their queued mutations and the
 * extra write land, or none do. Rows whose id already exists are skipped, so a deterministic id makes retries safe.
 */
export async function createEntitiesAtomically(ownerId: string, items: NewEntity<SyncEntityType>[],
  alsoInTransaction?: (tx: SQLiteDatabase) => Promise<void>) {
  await writeTransaction(async tx => {
    for (const item of items) {
      const exists = await tx.getFirstAsync('SELECT 1 AS found FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, item.type, item.id);
      if (!exists) await writeEntity(tx, ownerId, item.type, item.id, 'Create', item.input, item.view);
    }
    await alsoInTransaction?.(tx);
  });
  notifyEntitiesChanged([...new Set(items.map(item => item.type))], 'local');
}

/** Queues a delete inside an existing write transaction (see deleteEntity). */
export async function deleteEntityInTransaction(tx: SQLiteDatabase, ownerId: string, type: SyncEntityType, id: string) {
  const existing = await tx.getFirstAsync<{ server_version: number }>(
    'SELECT server_version FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, type, id);
  if (!existing) return;
  const result = await enqueue(tx, ownerId, type, id, 'Delete', null, existing.server_version);
  const remaining = await tx.getFirstAsync<{ total: number }>(
    'SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, id);
  if (result === 'dropped' && !remaining?.total) {
    // The create never left the device: forget the row entirely.
    await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, type, id);
  } else {
    await tx.runAsync('UPDATE entities SET deleted = 1, pending = 1, updated_at = ? WHERE owner_id = ? AND entity_type = ? AND id = ?',
      new Date().toISOString(), ownerId, type, id);
  }
}

/** The stored view of an entity (without local markers), e.g. to restore it after a delete. */
export async function getStoredView<K extends SyncEntityType>(ownerId: string, type: K, id: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0', ownerId, type, id);
  return row ? JSON.parse(row.payload) as EntityByType[K] : null;
}

/**
 * Undoes a delete that has not reached the server yet, keeping the same record (and, for timer entries, the exact
 * tracked duration). Returns false when the delete was already sent; the caller can then recreate the record.
 */
export async function restoreDeletedEntity<K extends SyncEntityType>(ownerId: string, type: K, view: EntityByType[K]) {
  const id = (view as { id: string }).id;
  const restored = await writeTransaction(async tx => {
    const row = await tx.getFirstAsync<{ deleted: number }>(
      'SELECT deleted FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, type, id);
    const last = await tx.getFirstAsync<PendingMutationRow>(
      'SELECT seq, operation, sent, state FROM mutations WHERE owner_id = ? AND entity_id = ? ORDER BY seq DESC LIMIT 1', ownerId, id);
    const input = inputFromView(type, view);
    if (!row) {
      // Its create never left the device and was dropped with the delete: create it again under the same id.
      // A record the server has seen (version > 0) whose row is gone was deleted there too: the id cannot be reused.
      if (last || (view as { version?: number }).version) return false;
      await writeEntity(tx, ownerId, type, id, 'Create', input, view);
      return true;
    }
    if (!last || last.operation !== 'Delete' || last.sent !== 0 || last.state !== 'pending') return false;
    // The queued delete may have absorbed an unsent update, so it becomes an update carrying the full record.
    const now = new Date().toISOString();
    await tx.runAsync("UPDATE mutations SET operation = 'Update', payload = ?, client_timestamp = ? WHERE seq = ?", JSON.stringify(input), now, last.seq);
    await tx.runAsync('UPDATE entities SET deleted = 0, pending = 1, payload = ?, updated_at = ? WHERE owner_id = ? AND entity_type = ? AND id = ?',
      JSON.stringify(view), now, ownerId, type, id);
    return true;
  });
  if (restored) notifyEntitiesChanged([type], 'local');
  return restored;
}

export async function deleteEntity(ownerId: string, type: SyncEntityType, id: string) {
  await writeTransaction(tx => deleteEntityInTransaction(tx, ownerId, type, id));
  notifyEntitiesChanged([type], 'local');
}
