import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { saveCategory, saveProject, deleteProject } from '../src/features/data/service.ts';
import type { Category, Project } from '../src/services/api/contracts.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase, kvGet, kvSet, userKey, wipeOtherOwners } from '../src/services/database/db.ts';
import { getEntity, listEntities } from '../src/services/database/entities.ts';
import { listSyncIssues, resolveWithLocal, resolveWithServer, synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

let api: FakeApi;
let owner: string;

async function mutations() {
  const db = await getDatabase();
  return db.getAllAsync<{ mutation_id: string; operation: string; state: string; sent: number; base_version: number; payload: string | null }>(
    'SELECT mutation_id, operation, state, sent, base_version, payload FROM mutations WHERE owner_id = ? ORDER BY seq', owner);
}

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'timer_state', 'planner_items', 'kv']) await db.runAsync(`DELETE FROM ${table}`);
  await clearSession();
  api = new FakeApi();
  api.install();
  const tokens = api.issueTokens();
  owner = ownerFromToken(tokens.accessToken)!;
  useSession.setState({ status: 'signedIn', tokens, ownerId: owner, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
});

test('local create + edit before sync are coalesced into one create and applied once', async () => {
  const id = await saveProject({ name: 'Draft' });
  const draft = (await getEntity(owner, 'Project', id))!;
  await saveProject({ ...draft.data, name: 'Final' }, draft);
  const queued = await mutations();
  assert.equal(queued.length, 1);
  assert.equal(queued[0].operation, 'Create');
  assert.equal(JSON.parse(queued[0].payload!).name, 'Final');

  await synchronize({ force: true });
  assert.equal(api.rows.get(id)?.version, 1);
  assert.equal((await mutations()).length, 0);
  const local = await getEntity(owner, 'Project', id);
  assert.equal(local?.localPending, false);
  assert.equal(local?.data.name, 'Final');
});

test('offline writes stay queued, and a retry after a lost response does not duplicate', async () => {
  api.offline = true;
  const id = await saveCategory({ name: 'Offline' });
  await synchronize({ force: true });
  let queued = await mutations();
  assert.equal(queued.length, 1);
  assert.equal(queued[0].state, 'pending');
  assert.equal(queued[0].sent, 1, 'body is frozen once it may have left the device');
  assert.equal(useSync.getState().lastError, 'network');
  assert.ok(useSync.getState().nextRetryAt > Date.now(), 'automatic retries back off');

  // Back online, but the server's answer is lost after it applied the mutation.
  api.offline = false;
  api.loseNextResponse = true;
  await synchronize({ force: true });
  assert.equal((await mutations()).length, 1, 'still unacknowledged locally');
  const firstId = (await mutations())[0].mutation_id;

  await synchronize({ force: true });
  queued = await mutations();
  assert.equal(queued.length, 0);
  assert.equal([...api.rows.values()].filter(row => row.type === 'Category').length, 1, 'no duplicate on the server');
  assert.ok(api.pushRequests.slice(-2).every(batch => (batch as { mutationId: string }[])[0].mutationId === firstId), 'same mutation id resent');
  assert.equal((await getEntity(owner, 'Category', id))?.localPending, false);
});

test('a stale edit surfaces as a conflict instead of overwriting, and both resolutions work', async () => {
  const id = await saveProject({ name: 'Shared' });
  await synchronize({ force: true });
  const synced = (await getEntity(owner, 'Project', id))!;

  // Another device renames it; this device edits the old version.
  api.serverWrite('Project', id, { ...api.rows.get(id)!.view, data: { name: 'Theirs' } });
  await saveProject({ ...synced.data, name: 'Mine' }, synced);
  await synchronize({ force: true });

  let issues = await listSyncIssues(owner);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].state, 'conflict');
  assert.equal(api.rows.get(id)?.view.data && (api.rows.get(id)!.view.data as { name: string }).name, 'Theirs', 'server copy untouched');
  assert.equal((await getEntity(owner, 'Project', id))?.data.name, 'Mine', 'local edit still visible');

  await resolveWithLocal(owner, issues[0]);
  await synchronize({ force: true });
  assert.equal((api.rows.get(id)!.view.data as { name: string }).name, 'Mine');
  assert.equal((await listSyncIssues(owner)).length, 0);

  // Second conflict, resolved in favour of the server.
  const current = (await getEntity(owner, 'Project', id))!;
  api.serverWrite('Project', id, { ...api.rows.get(id)!.view, data: { name: 'Server wins' } });
  await saveProject({ ...current.data, name: 'Local loses' }, current);
  await synchronize({ force: true });
  issues = await listSyncIssues(owner);
  await resolveWithServer(owner, issues[0]);
  assert.equal((await getEntity(owner, 'Project', id))?.data.name, 'Server wins');
  assert.equal((await mutations()).length, 0);
});

test('follow-up edits queued while a create is in flight are rebased on the acknowledged version', async () => {
  const id = await saveCategory({ name: 'v1' });
  api.offline = true;
  await synchronize({ force: true }); // create is now "sent" but unacknowledged
  const created = (await getEntity(owner, 'Category', id))!;
  await saveCategory({ ...created.data, name: 'v2' }, created as Category);
  const queued = await mutations();
  assert.deepEqual(queued.map(row => row.operation), ['Create', 'Update']);
  api.offline = false;
  await synchronize({ force: true });
  assert.equal(api.rows.get(id)?.version, 2);
  assert.equal((api.rows.get(id)!.view.data as { name: string }).name, 'v2');
  assert.equal((await mutations()).length, 0);
});

test('deleting something that never synced leaves nothing behind', async () => {
  api.offline = true;
  const id = await saveProject({ name: 'Temp' });
  const project = (await getEntity(owner, 'Project', id))!;
  await deleteProject(project as Project);
  assert.equal((await mutations()).length, 0);
  assert.equal(await getEntity(owner, 'Project', id), null);
});

test('pull applies remote changes and deletions; an invalid cursor rebuilds while keeping pending edits', async () => {
  const remote = randomUUID();
  api.serverWrite('Category', remote, { data: { name: 'Remote' } });
  await synchronize({ force: true });
  assert.equal((await getEntity(owner, 'Category', remote))?.data.name, 'Remote');

  // A local, unsynced category must survive a rebuild.
  api.offline = true;
  const local = await saveCategory({ name: 'Unsynced' });
  api.offline = false;
  // The server forgets every cursor and the remote row is gone from the feed.
  api.changes = [];
  api.forgetCursorsBelow = api.lastCursor + 1;
  await synchronize({ force: true });
  const categories = await listEntities(owner, 'Category');
  assert.ok(categories.some(item => item.id === local), 'pending work kept and pushed');
  assert.ok(!categories.some(item => item.id === remote), 'stale synced row removed after rebuild');
});

test('switching accounts removes the previous account’s local data', async () => {
  await saveCategory({ name: 'Private' });
  await synchronize({ force: true });
  await kvSet(userKey(owner, 'profile'), '{}');
  await wipeOtherOwners(randomUUID());
  const db = await getDatabase();
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM entities'))?.total, 0);
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations'))?.total, 0);
  assert.equal((await db.getFirstAsync<{ total: number }>("SELECT COUNT(*) AS total FROM kv WHERE key LIKE 'user:%'"))?.total, 0);
});

test('switching accounts keeps an expired account’s unsent changes for when it signs in again', async () => {
  const id = await saveCategory({ name: 'Unsent' });
  await kvSet(userKey(owner, 'profile'), '{}');
  await wipeOtherOwners(randomUUID());
  assert.equal((await getEntity(owner, 'Category', id))?.data.name, 'Unsent');
  const db = await getDatabase();
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ?', owner))?.total, 1);
  assert.equal(await kvGet(userKey(owner, 'profile')), '{}');
});

test('signing out keeps device-only settings but removes synced data (planner included, it is on the server); deleting the account removes all', async () => {
  const { wipeOwner } = await import('../src/services/database/db.ts');
  const { savePlannerItem, listPlannerItems } = await import('../src/features/planner/repository.ts');
  await saveCategory({ name: 'Synced' });
  await savePlannerItem({ title: 'Plan', notes: null, date: '2026-12-01', startMinute: 600, durationMinutes: 60, color: null, projectId: null, categoryId: null });
  await kvSet(userKey(owner, 'todayLayout'), '[]');
  await kvSet(userKey(owner, 'profile'), '{"email":"x"}');
  await synchronize({ force: true });

  await wipeOwner(owner, 'synced');
  assert.equal((await listEntities(owner, 'Category')).length, 0);
  assert.equal((await mutations()).length, 0);
  assert.equal((await listPlannerItems('2026-12-01', '2026-12-01')).length, 0);
  const db = await getDatabase();
  assert.ok(await db.getFirstAsync('SELECT 1 AS found FROM kv WHERE key = ?', userKey(owner, 'todayLayout')));
  assert.equal(await db.getFirstAsync('SELECT 1 AS found FROM kv WHERE key = ?', userKey(owner, 'profile')), null, 'cached profile removed');

  // Signing back in downloads the planner again.
  await synchronize({ force: true });
  assert.equal((await listPlannerItems('2026-12-01', '2026-12-01'))[0]?.title, 'Plan');

  await wipeOwner(owner, 'everything');
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM entities WHERE owner_id = ?', owner))?.total, 0);
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM kv WHERE key LIKE ?', `user:${owner}:%`))?.total, 0);
});
