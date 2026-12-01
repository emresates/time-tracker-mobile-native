import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { EntityByType, InputByType, MutationOperation, SyncEntityType } from '../api/contracts';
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

/** Time entries overlapping [from, until). Uses julianday so both `Z` and `+00:00` offsets compare correctly. */
export async function listTimeEntries(ownerId: string, range: { from?: Date; until?: Date; limit?: number; offset?: number } = {}) {
  const db = await getDatabase();
  const where = ['owner_id = ?', "entity_type = 'TimeEntry'", 'deleted = 0'];
  const params: (string | number)[] = [ownerId];
  if (range.from) { where.push("julianday(json_extract(payload, '$.endedAt')) > julianday(?)"); params.push(range.from.toISOString()); }
  if (range.until) { where.push("julianday(json_extract(payload, '$.startedAt')) < julianday(?)"); params.push(range.until.toISOString()); }
  let sql = `SELECT id, payload, pending, server_version, server_payload, deleted FROM entities WHERE ${where.join(' AND ')}
    ORDER BY julianday(json_extract(payload, '$.startedAt')) DESC`;
  if (range.limit) { sql += ' LIMIT ? OFFSET ?'; params.push(range.limit, range.offset ?? 0); }
  const rows = await db.getAllAsync<EntityRow>(sql, ...params);
  return rows.map(row => parse<EntityByType['TimeEntry']>(row));
}

export async function countEntities(ownerId: string) {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ entity_type: SyncEntityType; total: number }>(
    'SELECT entity_type, COUNT(*) AS total FROM entities WHERE owner_id = ? AND deleted = 0 GROUP BY entity_type', ownerId);
  return Object.fromEntries(rows.map(row => [row.entity_type, row.total])) as Partial<Record<SyncEntityType, number>>;
}

type PendingMutationRow = { seq: number; operation: MutationOperation; sent: number; state: string };

async function enqueue(tx: SQLiteDatabase, ownerId: string, type: SyncEntityType, id: string,
  operation: MutationOperation, payload: unknown, baseVersion: number) {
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
    if (operation === 'Update') {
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
 */
export async function saveEntity<K extends SyncEntityType>(ownerId: string, type: K, id: string,
  operation: 'Create' | 'Update', input: InputByType[K], view: EntityByType[K]) {
  await writeTransaction(async tx => {
    const existing = await tx.getFirstAsync<{ server_version: number }>(
      'SELECT server_version FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, type, id);
    await tx.runAsync(
      `INSERT INTO entities (owner_id, entity_type, id, server_version, payload, pending, deleted, updated_at)
       VALUES (?, ?, ?, 0, ?, 1, 0, ?)
       ON CONFLICT(owner_id, entity_type, id) DO UPDATE SET payload = excluded.payload, pending = 1, deleted = 0, updated_at = excluded.updated_at`,
      ownerId, type, id, JSON.stringify(view), new Date().toISOString());
    // An update for a row that never existed locally is a create. Rows created offline keep base version 0
    // until their create is acknowledged; the sync engine rebases queued follow-ups at that point.
    await enqueue(tx, ownerId, type, id, !existing && operation === 'Update' ? 'Create' : operation, input, existing?.server_version ?? 0);
  });
  notifyEntitiesChanged([type], 'local');
}

export async function deleteEntity(ownerId: string, type: SyncEntityType, id: string) {
  await writeTransaction(async tx => {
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
  });
  notifyEntitiesChanged([type], 'local');
}
