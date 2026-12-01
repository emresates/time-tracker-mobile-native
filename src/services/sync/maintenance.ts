import { getDatabase, writeTransaction } from '../database/db';
import { syncEntityTypes } from '../api/contracts';
import { notifyEntitiesChanged } from '../database/entities';
import { refreshSyncCounts, synchronize } from './engine';

/**
 * Drops the synced copy and re-downloads it. Rows with unsynced changes and the mutation queue are kept,
 * so clearing the cache never loses work.
 */
export async function rebuildLocalCache(ownerId: string) {
  await writeTransaction(async tx => {
    await tx.runAsync('DELETE FROM entities WHERE owner_id = ? AND pending = 0', ownerId);
    await tx.runAsync('UPDATE sync_state SET cursor = NULL WHERE owner_id = ?', ownerId);
  });
  notifyEntitiesChanged(syncEntityTypes, 'sync');
  await refreshSyncCounts(ownerId);
  await synchronize({ force: true });
}

export async function storageInfo(ownerId: string) {
  const db = await getDatabase();
  const sizes = await db.getFirstAsync<{ page_count: number; page_size: number }>(
    'SELECT (SELECT page_count FROM pragma_page_count()) AS page_count, (SELECT page_size FROM pragma_page_size()) AS page_size');
  const planner = await db.getFirstAsync<{ total: number }>(
    "SELECT COUNT(*) AS total FROM entities WHERE owner_id = ? AND entity_type IN ('PlannerItem', 'PlannerSeries') AND deleted = 0", ownerId);
  return { bytes: (sizes?.page_count ?? 0) * (sizes?.page_size ?? 0), plannerItems: planner?.total ?? 0 };
}
