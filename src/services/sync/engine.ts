import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { resourceByType, syncApi } from '../api';
import { syncEntityTypes, type EntityByType, type Mutation, type MutationOperation, type MutationResult, type SyncEntityType, type SyncItem, type SyncPage } from '../api/contracts';
import { ApiError } from '../api/http';
import { deviceId, useSession } from '../api/session';
import { getDatabase, writeTransaction } from '../database/db';
import { notifyEntitiesChanged, onEntitiesChanged } from '../database/entities';
import { markServerReachable, markServerUnreachable, onReconnect, useNetwork } from '../network';
import { inputFromView } from './mapping';

const isSyncType = (value: string): value is SyncEntityType => (syncEntityTypes as string[]).includes(value);

export type SyncStore = {
  running: boolean;
  lastSyncedAt: string | null;
  /** Error code of the last failed run, null when the last run succeeded. */
  lastError: string | null;
  /** Technical detail of the last failure (HTTP status, server code and message, or the thrown error), for diagnosis. */
  lastErrorDetail: string | null;
  pending: number;
  conflicts: number;
  failed: number;
  failures: number;
  nextRetryAt: number;
};

export const useSync = create<SyncStore>(() => ({
  running: false, lastSyncedAt: null, lastError: null, lastErrorDetail: null, pending: 0, conflicts: 0, failed: 0, failures: 0, nextRetryAt: 0,
}));

/** Short, data-free description of a sync failure: status, code and message only (no payloads, no tokens). */
function describeFailure(error: unknown) {
  if (error instanceof ApiError) {
    const fields = Object.entries(error.fieldErrors).map(([field, messages]) => `${field}: ${messages.join(', ')}`).join('; ');
    return [error.kind, error.status || null, error.code, error.message, fields].filter(Boolean).join(' · ').slice(0, 400);
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 400);
  return String(error).slice(0, 400);
}

export type SyncIndicator = 'synced' | 'syncing' | 'offline' | 'pending' | 'conflict' | 'error';
export function syncIndicator(state: SyncStore, online: boolean | null): SyncIndicator {
  if (state.running) return 'syncing';
  if (state.conflicts + state.failed > 0) return 'conflict';
  if (online === false) return 'offline';
  if (state.lastError) return state.pending ? 'pending' : 'error';
  if (state.pending) return 'pending';
  return 'synced';
}

const timerListeners = new Set<(sessions: SyncItem[]) => void>();
/** Fired when a pull delivers TimerSession changes (e.g. a timer started or stopped on another device). */
export function onTimerChangedFromSync(listener: (sessions: SyncItem[]) => void) {
  timerListeners.add(listener);
  return () => { timerListeners.delete(listener); };
}

type MutationRow = {
  seq: number; mutation_id: string; entity_type: SyncEntityType; entity_id: string; operation: MutationOperation;
  base_version: number; payload: string | null; client_timestamp: string; state: string; sent: number;
};

const currentOwner = () => useSession.getState().ownerId;

export async function refreshSyncCounts(ownerId = currentOwner()) {
  if (!ownerId) return;
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ state: string; total: number }>(
    'SELECT state, COUNT(*) AS total FROM mutations WHERE owner_id = ? GROUP BY state', ownerId);
  const sync = await db.getFirstAsync<{ last_synced_at: string | null }>('SELECT last_synced_at FROM sync_state WHERE owner_id = ?', ownerId);
  const count = (state: string) => rows.find(row => row.state === state)?.total ?? 0;
  if (currentOwner() !== ownerId) return;
  useSync.setState({ pending: count('pending'), conflicts: count('conflict'), failed: count('failed'), lastSyncedAt: sync?.last_synced_at ?? null });
}

// ---------------------------------------------------------------------------------------------------------------
// Push

async function push(ownerId: string, device: string) {
  const db = await getDatabase();
  for (let round = 0; round < 40; round++) {
    if (currentOwner() !== ownerId) return;
    const rows = await db.getAllAsync<MutationRow>('SELECT * FROM mutations WHERE owner_id = ? ORDER BY seq', ownerId);
    // Only the oldest mutation of each entity may go out, so every follow-up is based on an acknowledged version.
    const heads = new Set<string>();
    const batch: MutationRow[] = [];
    for (const row of rows) {
      if (heads.has(row.entity_id)) continue;
      heads.add(row.entity_id);
      if (row.state !== 'pending') continue;
      batch.push(row);
      if (batch.length === 50) break;
    }
    if (!batch.length) return;

    // Freeze each body before sending: a retry must repeat exactly the same request for the backend receipt to match.
    await writeTransaction(async tx => {
      for (const row of batch) await tx.runAsync('UPDATE mutations SET sent = 1, attempts = attempts + 1 WHERE seq = ?', row.seq);
    });
    const mutations: Mutation[] = batch.map(row => ({
      mutationId: row.mutation_id,
      entityId: row.entity_id,
      entityType: row.entity_type,
      operation: row.operation,
      baseVersion: row.base_version,
      payload: row.payload ? JSON.parse(row.payload) : null,
      clientTimestamp: row.client_timestamp,
      deviceId: device,
    }));
    const results = await syncApi.push(mutations);
    if (currentOwner() !== ownerId) return;
    const changed = new Set<SyncEntityType>();
    await writeTransaction(async tx => {
      for (const result of results) {
        const row = batch.find(item => item.mutation_id === result.mutationId);
        if (!row) continue;
        await applyResult(tx, ownerId, row, result);
        changed.add(row.entity_type);
      }
    });
    notifyEntitiesChanged([...changed], 'sync');
  }
}

async function applyResult(tx: SQLiteDatabase, ownerId: string, row: MutationRow, result: MutationResult) {
  const where = [ownerId, row.entity_type, row.entity_id] as const;
  const removeMutation = () => tx.runAsync('DELETE FROM mutations WHERE seq = ?', row.seq);
  const alreadyGone = !result.applied && result.errorCode === 'not_found' && row.operation === 'Delete';

  if ((result.applied && row.operation === 'Delete') || alreadyGone) {
    await removeMutation();
    const others = await tx.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, row.entity_id);
    if (!others?.total) await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ...where);
    return;
  }

  if (result.applied) {
    const view = result.data as { version: number };
    await removeMutation();
    const others = await tx.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, row.entity_id);
    const json = JSON.stringify(view);
    if (others?.total) {
      // Later local edits are built on top of this change: keep them visible and rebase them on the new version.
      await tx.runAsync('UPDATE entities SET server_version = ?, server_payload = ? WHERE owner_id = ? AND entity_type = ? AND id = ?',
        view.version, json, ...where);
      await tx.runAsync('UPDATE mutations SET base_version = ? WHERE owner_id = ? AND entity_id = ? AND sent = 0 AND operation != ?',
        view.version, ownerId, row.entity_id, 'Create');
    } else {
      await tx.runAsync(
        `UPDATE entities SET server_version = ?, server_payload = ?, payload = ?, pending = 0, updated_at = ?
         WHERE owner_id = ? AND entity_type = ? AND id = ?`,
        view.version, json, json, new Date().toISOString(), ...where);
    }
    return;
  }

  if (row.entity_type === 'PlannerOccurrence' && result.errorCode === 'not_found') {
    // The series was deleted (on this or another device): its per-date changes have nothing left to apply to.
    await removeMutation();
    const others = await tx.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, row.entity_id);
    if (!others?.total) await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ...where);
    return;
  }

  // Not applied. A stale base version (or an update to something deleted elsewhere) needs the user's decision:
  // never silently overwrite either side.
  // Occurrence ids are derived from (series, date), so two devices changing the same date offline both create it:
  // that is the same record, resolved like any other conflict.
  const conflict = result.errorCode === 'version_conflict' || (result.errorCode === 'not_found' && row.operation === 'Update')
    || (row.entity_type === 'PlannerOccurrence' && result.errorCode === 'duplicate_resource');
  await tx.runAsync('UPDATE mutations SET state = ?, error_code = ?, error_detail = ? WHERE seq = ?',
    conflict ? 'conflict' : 'failed', result.errorCode ?? 'unknown', result.detail ?? null, row.seq);
}

// ---------------------------------------------------------------------------------------------------------------
// Pull

async function applyItem(tx: SQLiteDatabase, ownerId: string, item: SyncItem) {
  if (!isSyncType(item.entityType)) return false;
  const where = [ownerId, item.entityType, item.entityId] as const;
  const row = await tx.getFirstAsync<{ server_version: number; pending: number }>(
    'SELECT server_version, pending FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ...where);
  if (row && item.version < row.server_version) return false;
  const now = new Date().toISOString();
  if (item.deleted) {
    if (row?.pending) {
      await tx.runAsync('UPDATE entities SET server_version = ?, server_payload = NULL WHERE owner_id = ? AND entity_type = ? AND id = ?',
        item.version, ...where);
    } else {
      await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ...where);
    }
    return true;
  }
  const json = JSON.stringify(item.payload);
  if (row?.pending) {
    // Keep the local edit on screen. Its queued mutation carries the old base version and will surface a conflict.
    await tx.runAsync('UPDATE entities SET server_version = ?, server_payload = ? WHERE owner_id = ? AND entity_type = ? AND id = ?',
      item.version, json, ...where);
  } else {
    await tx.runAsync(
      `INSERT INTO entities (owner_id, entity_type, id, server_version, payload, server_payload, pending, deleted, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
       ON CONFLICT(owner_id, entity_type, id) DO UPDATE SET server_version = excluded.server_version,
         payload = excluded.payload, server_payload = excluded.server_payload, pending = 0, deleted = 0, updated_at = excluded.updated_at`,
      ...where, item.version, json, json, now);
  }
  return true;
}

async function pull(ownerId: string) {
  const db = await getDatabase();
  const state = await db.getFirstAsync<{ cursor: number | null }>('SELECT cursor FROM sync_state WHERE owner_id = ?', ownerId);
  let reset = state?.cursor === null || state?.cursor === undefined;
  let page: SyncPage;
  try {
    page = reset ? await syncApi.bootstrap() : await syncApi.pull(state!.cursor!);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'invalid_cursor') throw error;
    // The server no longer knows our cursor: rebuild from scratch while keeping unsynced local changes.
    reset = true;
    page = await syncApi.bootstrap();
  }

  const seen = reset ? new Set<string>() : null;
  const changed = new Set<SyncEntityType>();
  const timerSessions: SyncItem[] = [];
  for (;;) {
    if (currentOwner() !== ownerId) return;
    const current = page;
    await writeTransaction(async tx => {
      for (const item of current.items) {
        if (item.entityType === 'TimerSession') { timerSessions.push(item); continue; }
        seen?.add(item.entityType + ':' + item.entityId);
        if (await applyItem(tx, ownerId, item) && isSyncType(item.entityType)) changed.add(item.entityType);
      }
      // Data and cursor are committed together, so an interrupted pull resumes exactly where it stopped.
      await tx.runAsync(
        `INSERT INTO sync_state (owner_id, cursor, last_synced_at) VALUES (?, ?, ?)
         ON CONFLICT(owner_id) DO UPDATE SET cursor = excluded.cursor, last_synced_at = excluded.last_synced_at`,
        ownerId, current.nextCursor, new Date().toISOString());
    });
    if (!current.hasMore) break;
    page = await syncApi.pull(current.nextCursor);
  }

  if (seen) {
    // After a rebuild, synced rows the server no longer reports are stale. Rows with local changes stay.
    await writeTransaction(async tx => {
      const rows = await tx.getAllAsync<{ entity_type: SyncEntityType; id: string }>(
        'SELECT entity_type, id FROM entities WHERE owner_id = ? AND pending = 0', ownerId);
      for (const row of rows) {
        if (!seen.has(row.entity_type + ':' + row.id)) {
          await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ownerId, row.entity_type, row.id);
          changed.add(row.entity_type);
        }
      }
    });
  }
  notifyEntitiesChanged([...changed], 'sync');
  if (timerSessions.length) timerListeners.forEach(listener => listener(timerSessions));
}

// ---------------------------------------------------------------------------------------------------------------
// Orchestration

let inFlight: { ownerId: string; promise: Promise<void> } | undefined;

/** Single-flight synchronization: concurrent callers share the same run. */
export function synchronize(options: { force?: boolean } = {}): Promise<void> {
  const ownerId = currentOwner();
  if (!ownerId) return Promise.resolve();
  if (inFlight?.ownerId === ownerId) return inFlight.promise;
  const { nextRetryAt } = useSync.getState();
  if (!options.force && Date.now() < nextRetryAt) return Promise.resolve();

  const promise = (async () => {
    useSync.setState({ running: true });
    try {
      const device = await deviceId();
      await push(ownerId, device);
      await pull(ownerId);
      // Changes made while pulling go out in the same run.
      await push(ownerId, device);
      markServerReachable();
      useSync.setState({ lastError: null, lastErrorDetail: null, failures: 0, nextRetryAt: 0 });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'unknown';
      if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout') && useNetwork.getState().online) markServerUnreachable();
      const failures = useSync.getState().failures + 1;
      const transient = error instanceof ApiError && error.transient;
      // Exponential backoff for automatic retries: 2s, 4s, 8s … capped at 5 minutes.
      useSync.setState({ lastError: code, lastErrorDetail: describeFailure(error), failures, nextRetryAt: transient ? Date.now() + Math.min(300_000, 2000 * 2 ** (failures - 1)) : 0 });
    } finally {
      useSync.setState({ running: false });
      await refreshSyncCounts(ownerId).catch(() => undefined);
    }
  })().finally(() => { if (inFlight?.promise === promise) inFlight = undefined; });
  inFlight = { ownerId, promise };
  return promise;
}

let debounce: ReturnType<typeof setTimeout> | undefined;
/** Schedules a sync shortly after local edits, batching rapid changes into one push. */
export function scheduleSync(delayMs = 800) {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => { debounce = undefined; void synchronize(); }, delayMs);
}

let stopTriggers: (() => void) | undefined;
/** Wires automatic triggers: local writes, foreground, reconnect and a periodic heartbeat while active. */
export function startSyncTriggers() {
  stopTriggers?.();
  const unsubscribeWrites = onEntitiesChanged((_, source) => {
    void refreshSyncCounts();
    if (source === 'local') scheduleSync();
  });
  const unsubscribeReconnect = onReconnect(() => { void synchronize({ force: true }); });
  const appState = AppState.addEventListener('change', state => { if (state === 'active') void synchronize(); });
  const heartbeat = setInterval(() => { if (AppState.currentState === 'active') void synchronize(); }, 180_000);
  stopTriggers = () => {
    unsubscribeWrites();
    unsubscribeReconnect();
    appState.remove();
    clearInterval(heartbeat);
    stopTriggers = undefined;
  };
  return stopTriggers;
}

export function resetSyncState() {
  useSync.setState({ running: false, lastSyncedAt: null, lastError: null, lastErrorDetail: null, pending: 0, conflicts: 0, failed: 0, failures: 0, nextRetryAt: 0 });
}

// ---------------------------------------------------------------------------------------------------------------
// Conflict and failure resolution

export type SyncIssue = {
  seq: number;
  entityType: SyncEntityType;
  entityId: string;
  operation: MutationOperation;
  state: 'conflict' | 'failed';
  errorCode: string | null;
  detail: string | null;
  local: unknown;
  localDeleted: boolean;
};

export async function listSyncIssues(ownerId: string): Promise<SyncIssue[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    seq: number; entity_type: SyncEntityType; entity_id: string; operation: MutationOperation; state: 'conflict' | 'failed';
    error_code: string | null; error_detail: string | null; payload: string | null; deleted: number | null;
  }>(`SELECT m.seq, m.entity_type, m.entity_id, m.operation, m.state, m.error_code, m.error_detail, e.payload, e.deleted
      FROM mutations m LEFT JOIN entities e ON e.owner_id = m.owner_id AND e.entity_type = m.entity_type AND e.id = m.entity_id
      WHERE m.owner_id = ? AND m.state != 'pending' ORDER BY m.seq`, ownerId);
  return rows.map(row => ({
    seq: row.seq, entityType: row.entity_type, entityId: row.entity_id, operation: row.operation, state: row.state,
    errorCode: row.error_code, detail: row.error_detail, local: row.payload ? JSON.parse(row.payload) : null, localDeleted: row.deleted === 1,
  }));
}

/** Current server copy, or null when it no longer exists there. */
export async function fetchServerCopy(type: SyncEntityType, id: string) {
  try {
    return await resourceByType[type].get(id) as EntityByType[SyncEntityType];
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

async function finishResolution(ownerId: string, type: SyncEntityType) {
  notifyEntitiesChanged([type], 'sync');
  await refreshSyncCounts(ownerId);
  scheduleSync(200);
}

/** Discards every queued local change for the entity and adopts the server copy (or its deletion). */
export async function resolveWithServer(ownerId: string, issue: SyncIssue) {
  const server = await fetchServerCopy(issue.entityType, issue.entityId);
  await writeTransaction(async tx => {
    await tx.runAsync('DELETE FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, issue.entityId);
    const where = [ownerId, issue.entityType, issue.entityId] as const;
    if (!server) {
      await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ?', ...where);
      return;
    }
    const json = JSON.stringify(server);
    await tx.runAsync(
      `INSERT INTO entities (owner_id, entity_type, id, server_version, payload, server_payload, pending, deleted, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
       ON CONFLICT(owner_id, entity_type, id) DO UPDATE SET server_version = excluded.server_version, payload = excluded.payload,
         server_payload = excluded.server_payload, pending = 0, deleted = 0, updated_at = excluded.updated_at`,
      ...where, server.version, json, json, new Date().toISOString());
  });
  await finishResolution(ownerId, issue.entityType);
}

/**
 * Re-sends the local version on top of the latest server version with a new mutation id (as the backend requires).
 * Returns 'server_deleted' when there is nothing left on the server to update.
 */
export async function resolveWithLocal(ownerId: string, issue: SyncIssue): Promise<'queued' | 'server_deleted'> {
  if (issue.state === 'failed') {
    // Failed mutations have no server receipt, so they can be retried as a fresh request.
    await writeTransaction(tx => tx.runAsync(
      "UPDATE mutations SET state = 'pending', sent = 0, error_code = NULL, error_detail = NULL, mutation_id = ? WHERE seq = ?",
      randomUUID(), issue.seq));
    await finishResolution(ownerId, issue.entityType);
    return 'queued';
  }
  const server = await fetchServerCopy(issue.entityType, issue.entityId);
  if (!server) {
    if (issue.localDeleted) { await resolveWithServer(ownerId, issue); return 'queued'; }
    return 'server_deleted';
  }
  await writeTransaction(async tx => {
    await tx.runAsync('DELETE FROM mutations WHERE owner_id = ? AND entity_id = ?', ownerId, issue.entityId);
    const operation: MutationOperation = issue.localDeleted ? 'Delete' : 'Update';
    const payload = issue.localDeleted || !issue.local ? null
      : JSON.stringify(inputFromView(issue.entityType, issue.local as EntityByType[SyncEntityType]));
    await tx.runAsync(
      `INSERT INTO mutations (owner_id, mutation_id, entity_type, entity_id, operation, base_version, payload, client_timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ownerId, randomUUID(), issue.entityType, issue.entityId, operation, server.version, payload, new Date().toISOString());
    await tx.runAsync('UPDATE entities SET server_version = ?, server_payload = ? WHERE owner_id = ? AND entity_type = ? AND id = ?',
      server.version, JSON.stringify(server), ownerId, issue.entityType, issue.entityId);
  });
  await finishResolution(ownerId, issue.entityType);
  return 'queued';
}
