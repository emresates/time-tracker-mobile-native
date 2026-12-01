import { openDatabaseAsync } from 'expo-sqlite';
import { sync } from './api';
import type { EntityType, SyncPage } from './api/contracts';
import { ApiError } from './api/http';
import { useSession } from './api/session';

let database: ReturnType<typeof openDatabaseAsync> | undefined;
function openCache() {
  return database ??= (async () => {
    const db = await openDatabaseAsync('lifetracker-cache.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS sync_cursor (
        session_id TEXT PRIMARY KEY, cursor INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_record (
        session_id TEXT NOT NULL, entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (session_id, entity_type, entity_id)
      );
    `);
    return db;
  })().catch((error: unknown) => {
    database = undefined;
    throw error;
  });
}

const activeSession = () => useSession.getState().tokens?.sessionId;
let pending: { sessionId: string; promise: Promise<void> } | undefined;
let writes = Promise.resolve();

function serializeWrite(operation: () => Promise<void>) {
  const work = writes.then(operation);
  writes = work.catch(() => undefined);
  return work;
}

function writePage(sessionId: string, page: SyncPage, replace: boolean) {
  return serializeWrite(async () => {
    const db = await openCache();
    await db.withExclusiveTransactionAsync(async transaction => {
      if (activeSession() !== sessionId) return;
      if (replace) await transaction.runAsync('DELETE FROM sync_record WHERE session_id = ?', sessionId);
      for (const item of page.items) {
        if (item.deleted) {
          await transaction.runAsync('DELETE FROM sync_record WHERE session_id = ? AND entity_type = ? AND entity_id = ?',
            sessionId, item.entityType, item.entityId);
        } else {
          await transaction.runAsync(`INSERT INTO sync_record VALUES (?, ?, ?, ?)
            ON CONFLICT(session_id, entity_type, entity_id) DO UPDATE SET payload = excluded.payload`,
          sessionId, item.entityType, item.entityId, JSON.stringify(item.payload));
        }
      }
      await transaction.runAsync(`INSERT INTO sync_cursor VALUES (?, ?)
        ON CONFLICT(session_id) DO UPDATE SET cursor = excluded.cursor`, sessionId, page.nextCursor);
    });
  });
}

export function clearOtherCaches(sessionId: string | undefined) {
  return serializeWrite(async () => {
    const db = await openCache();
    await db.withExclusiveTransactionAsync(async transaction => {
      if (activeSession() !== sessionId) return;
      await transaction.runAsync('DELETE FROM sync_cursor WHERE session_id != ?', sessionId ?? '');
      await transaction.runAsync('DELETE FROM sync_record WHERE session_id != ?', sessionId ?? '');
    });
  });
}

export function synchronize() {
  const sessionId = activeSession();
  if (!sessionId) return Promise.resolve();
  if (pending?.sessionId === sessionId) return pending.promise;
  const promise = (async () => {
    const db = await openCache();
    if (activeSession() !== sessionId) return;
    const saved = await db.getFirstAsync<{ cursor: number }>('SELECT cursor FROM sync_cursor WHERE session_id = ?', sessionId);
    let reset = !saved;
    let page: SyncPage;
    try {
      page = saved ? await sync.pull(saved.cursor) : await sync.bootstrap();
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'invalid_cursor' || activeSession() !== sessionId) throw error;
      reset = true;
      page = await sync.bootstrap();
    }

    while (activeSession() === sessionId) {
      await writePage(sessionId, page, reset);
      if (!page.hasMore || activeSession() !== sessionId) return;
      reset = false;
      page = await sync.pull(page.nextCursor);
    }
  })().finally(() => { if (pending?.promise === promise) pending = undefined; });
  pending = { sessionId, promise };
  return promise;
}

export async function fromCache<T, R>(type: EntityType, load: () => Promise<R>, project: (items: T[]) => R): Promise<R> {
  const sessionId = activeSession();
  try {
    return await load();
  } catch (error) {
    if (!sessionId || activeSession() !== sessionId || (error instanceof ApiError && error.status < 500)) throw error;
    const db = await openCache();
    const cursor = await db.getFirstAsync('SELECT cursor FROM sync_cursor WHERE session_id = ?', sessionId);
    if (!cursor) throw error;
    const items = await db.getAllAsync<{ payload: string }>(
      'SELECT payload FROM sync_record WHERE session_id = ? AND entity_type = ?', sessionId, type,
    );
    if (activeSession() !== sessionId) throw error;
    return project(items.map(row => JSON.parse(row.payload) as T));
  }
}
