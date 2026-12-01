import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { saveTimeEntry } from '../src/features/data/service.ts';
import type { TimeEntry } from '../src/services/api/contracts.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { deleteEntity, getStoredView, listEntities, restoreDeletedEntity } from '../src/services/database/entities.ts';
import { listSyncIssues, synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

let api: FakeApi;
let owner: string;
const entry = { startedAt: '2026-11-30T09:00:00.000Z', endedAt: '2026-11-30T10:00:00.000Z', activity: { description: 'Rapor' } };

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'kv']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await clearSession();
  api.install();
  const tokens = api.issueTokens();
  owner = ownerFromToken(tokens.accessToken)!;
  useSession.setState({ status: 'signedIn', tokens, ownerId: owner, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
});

test('undo before the delete is sent restores the same synced record, and the server keeps it', async () => {
  const id = await saveTimeEntry(entry);
  await synchronize({ force: true });
  const view = (await getStoredView(owner, 'TimeEntry', id))!;
  await deleteEntity(owner, 'TimeEntry', id);
  assert.equal((await listEntities(owner, 'TimeEntry')).length, 0);

  assert.equal(await restoreDeletedEntity(owner, 'TimeEntry', view), true);
  const [restored] = await listEntities(owner, 'TimeEntry') as TimeEntry[];
  assert.equal(restored.id, id);
  await synchronize({ force: true });
  assert.deepEqual(await listSyncIssues(owner), []);
  const pushed = (api.pushRequests.flat() as { entityId: string; operation: string }[]).filter(m => m.entityId === id).map(m => m.operation);
  assert.deepEqual(pushed, ['Create', 'Update']);
});

test('undo of a record that never left the device creates it again under the same id', async () => {
  const id = await saveTimeEntry(entry);
  const view = (await getStoredView(owner, 'TimeEntry', id))!;
  await deleteEntity(owner, 'TimeEntry', id);
  assert.equal(await restoreDeletedEntity(owner, 'TimeEntry', view), true);
  await synchronize({ force: true });
  const pushed = (api.pushRequests.flat() as { entityId: string; operation: string }[]).filter(m => m.entityId === id).map(m => m.operation);
  assert.deepEqual(pushed, ['Create']);
});

test('once the delete has synced, restoring reports false so the caller recreates a copy', async () => {
  const id = await saveTimeEntry(entry);
  await synchronize({ force: true });
  const view = (await getStoredView(owner, 'TimeEntry', id))!;
  await deleteEntity(owner, 'TimeEntry', id);
  await synchronize({ force: true });
  assert.equal(await restoreDeletedEntity(owner, 'TimeEntry', view), false);
});
