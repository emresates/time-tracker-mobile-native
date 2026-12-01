import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { occurrenceRecordId } from '../src/features/planner/recurrence.ts';
import {
  deletePlannerItem, listPlannerItems, listPlannerSeries, movePlannerItem, savePlannerItem, setPlannerCompleted,
} from '../src/features/planner/repository.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase, wipeOtherOwners } from '../src/services/database/db.ts';
import { listSyncIssues, resolveWithLocal, synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

let api: FakeApi;
let owner: string;
const monday = '2026-12-07';
const block = { title: 'Spor', notes: null, date: monday, startMinute: 18 * 60, durationMinutes: 60, color: 'green', projectId: null, categoryId: null };

async function signIn(server: FakeApi) {
  await clearSession();
  server.install();
  const tokens = server.issueTokens();
  owner = ownerFromToken(tokens.accessToken)!;
  useSession.setState({ status: 'signedIn', tokens, ownerId: owner, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
}

/** A second phone on the same account: its own local database rows, same server. */
async function asOtherDevice<T>(work: () => Promise<T>) {
  const db = await getDatabase();
  const backup = await db.getAllAsync<Record<string, unknown>>('SELECT owner_id, entity_type, id, server_version, payload, server_payload, pending, deleted, updated_at FROM entities');
  const cursor = await db.getFirstAsync<{ cursor: number | null }>('SELECT cursor FROM sync_state WHERE owner_id = ?', owner);
  for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
  try {
    await synchronize({ force: true });
    const result = await work();
    await synchronize({ force: true });
    return result;
  } finally {
    for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
    for (const row of backup) {
      await db.runAsync('INSERT INTO entities (owner_id, entity_type, id, server_version, payload, server_payload, pending, deleted, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ...(Object.values(row) as string[]));
    }
    if (cursor) await db.runAsync('INSERT INTO sync_state (owner_id, cursor, last_synced_at) VALUES (?, ?, ?)', owner, cursor.cursor, new Date().toISOString());
  }
}

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'kv', 'planner_items', 'planner_series', 'planner_exceptions']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await signIn(api);
});

test('occurrence record ids are deterministic per (series, date) and distinct across dates', () => {
  const series = randomUUID();
  const ids = new Set(Array.from({ length: 800 }, (_, day) => occurrenceRecordId(series, new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10))));
  assert.equal(ids.size, 800);
  assert.equal(occurrenceRecordId(series, monday), occurrenceRecordId(series, monday));
  assert.match(occurrenceRecordId(series, monday), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(occurrenceRecordId(series, monday), series);
});

test('series, per-date changes and singles are pushed in the backend contract and survive a reinstall', async () => {
  await savePlannerItem(block, { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] });
  await savePlannerItem({ ...block, title: 'Kitap', startMinute: 22 * 60, durationMinutes: 30 }, null);
  let items = await listPlannerItems(monday, '2026-12-13');
  await setPlannerCompleted(items.find(item => item.date === monday && item.seriesId)!, true);
  await movePlannerItem(items.find(item => item.date === '2026-12-09')!, 19 * 60, 90);
  await synchronize({ force: true });

  const pushed = api.pushRequests.flat() as { entityType: string; payload: Record<string, unknown> }[];
  const series = pushed.find(m => m.entityType === 'PlannerSeries')!.payload;
  assert.deepEqual(series.rule, { frequency: 'Weekly', interval: 1, byWeekday: [1, 3, 5], until: null, count: null });
  assert.equal(series.startDate, monday);
  assert.equal(pushed.filter(m => m.entityType === 'PlannerOccurrence').length, 2);
  assert.equal(pushed.find(m => m.entityType === 'PlannerItem')!.payload.completed, false);
  assert.equal(useSync.getState().pending, 0);

  // Reinstall: empty device, same account.
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
  await synchronize({ force: true });
  items = await listPlannerItems(monday, '2026-12-13');
  assert.deepEqual(items.map(item => [item.date, item.title, item.startMinute, item.completed]), [
    [monday, 'Spor', 1080, true], [monday, 'Kitap', 1320, false], ['2026-12-09', 'Spor', 1140, false], ['2026-12-11', 'Spor', 1080, false],
  ]);
});

test('changes from another device arrive through pull, and deleting a series removes its per-date changes there too', async () => {
  await savePlannerItem({ ...block, title: 'İngilizce', startMinute: 20 * 60 }, { freq: 'daily', interval: 2 });
  await synchronize({ force: true });
  const first = (await listPlannerItems(monday, monday))[0];
  await setPlannerCompleted(first, true);
  await synchronize({ force: true });

  await asOtherDevice(async () => {
    const seen = await listPlannerItems(monday, '2026-12-11');
    assert.deepEqual(seen.map(item => item.completed), [true, false, false]);
    await savePlannerItem({ ...block, title: 'English', startMinute: 20 * 60 }, seen[0].rule, seen[0], 'all');
  });
  await synchronize({ force: true });
  assert.ok((await listPlannerItems(monday, '2026-12-11')).every(item => item.title === 'English'));

  await deletePlannerItem((await listPlannerItems(monday, monday))[0], 'all');
  await synchronize({ force: true });
  assert.equal((await listPlannerItems(monday, '2027-12-31')).length, 0);
  assert.ok([...api.rows.values()].every(row => row.deleted), 'series and its occurrence record are deleted on the server');
});

test('"this and following" while offline splits on the server in order; a per-date change on a deleted series is dropped', async () => {
  await savePlannerItem({ ...block, title: 'Yazılım', startMinute: 9 * 60, durationMinutes: 480 }, { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] });
  await synchronize({ force: true });
  api.offline = true;
  let items = await listPlannerItems(monday, '2026-12-18');
  await setPlannerCompleted(items[7], true); // 2026-12-16
  await savePlannerItem({ ...block, title: 'Yazılım', startMinute: 10 * 60, durationMinutes: 420 }, items[5].rule, items[5], 'following'); // from 2026-12-14
  api.offline = false;
  await synchronize({ force: true });
  assert.equal(useSync.getState().failed + useSync.getState().conflicts, 0);
  const all = await listPlannerSeries();
  assert.equal(all.length, 2);
  assert.ok(all.some(series => series.rule.until === '2026-12-13'));
  const tail = all.find(series => series.startDate === '2026-12-14')!;
  assert.equal(tail.occurrences[0]?.date, '2026-12-16', 'the completed date moved to the new series');
  items = await listPlannerItems('2026-12-14', '2026-12-18');
  assert.ok(items.every(item => item.startMinute === 600 && item.seriesId === tail.id));
  assert.equal(items.find(item => item.date === '2026-12-16')?.completed, true);

  // Another device deletes the series while this one marks a date done offline: the change is discarded quietly.
  const target = items[0];
  await asOtherDevice(async () => { await deletePlannerItem((await listPlannerItems('2026-12-14', '2026-12-14'))[0], 'all'); });
  await setPlannerCompleted(target, true);
  await synchronize({ force: true });
  assert.equal(useSync.getState().failed + useSync.getState().conflicts + useSync.getState().pending, 0);
  assert.equal((await listPlannerItems('2026-12-14', '2026-12-18')).length, 0);
});

test('two devices changing the same date offline meet on one record; "keep mine" updates it', async () => {
  await savePlannerItem(block, { freq: 'daily', interval: 1 });
  await synchronize({ force: true });
  const item = (await listPlannerItems(monday, monday))[0];
  await asOtherDevice(async () => { await movePlannerItem((await listPlannerItems(monday, monday))[0], 17 * 60, 60); });
  await setPlannerCompleted(item, true);
  await synchronize({ force: true });
  const issues = await listSyncIssues(owner);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].entityType, 'PlannerOccurrence');
  assert.equal(issues[0].state, 'conflict');
  await resolveWithLocal(owner, issues[0]);
  await synchronize({ force: true });
  const record = api.rows.get(occurrenceRecordId(item.seriesId!, monday))!;
  assert.equal((record.view.data as { completed: boolean }).completed, true);
  assert.equal(record.version, 2);
});

test('blocks saved before the planner API are uploaded once for their own account only', async () => {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const other = randomUUID();
  const series = randomUUID();
  await db.runAsync(`INSERT INTO planner_items (owner_id, id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed, created_at, updated_at)
    VALUES (?, ?, 'Eski blok', NULL, ?, 615, 45, 'blue', ?, NULL, 1, ?, ?)`, owner, randomUUID(), monday, randomUUID(), now, now);
  await db.runAsync(`INSERT INTO planner_series (owner_id, id, title, notes, start_date, start_minute, duration_minutes, rule, color, project_id, category_id, created_at, updated_at)
    VALUES (?, ?, 'Toplantı', NULL, ?, 600, 60, ?, NULL, NULL, NULL, ?, ?)`, owner, series, monday, JSON.stringify({ freq: 'weekly', interval: 1, byWeekday: [1] }), now, now);
  await db.runAsync(`INSERT INTO planner_exceptions (owner_id, series_id, date, skipped, completed, start_minute, duration_minutes, title, updated_at)
    VALUES (?, ?, '2026-12-14', 1, 0, NULL, NULL, NULL, ?)`, owner, series, now);
  await db.runAsync(`INSERT INTO planner_items (owner_id, id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed, created_at, updated_at)
    VALUES (?, ?, 'Başka hesap', NULL, ?, 600, 45, NULL, NULL, NULL, 0, ?, ?)`, other, randomUUID(), monday, now, now);

  const items = await listPlannerItems(monday, '2026-12-21');
  assert.deepEqual(items.map(item => [item.date, item.title]), [[monday, 'Toplantı'], [monday, 'Eski blok'], ['2026-12-21', 'Toplantı']]);
  assert.equal(items.find(item => item.title === 'Eski blok')?.projectId, null, 'a link to a project that does not exist is dropped');
  await synchronize({ force: true });
  assert.equal([...api.rows.values()].filter(row => row.type.startsWith('Planner')).length, 3);
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM planner_items WHERE owner_id = ?', owner))?.total, 0);

  await wipeOtherOwners(owner);
  assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM planner_items WHERE owner_id = ?', other))?.total, 1,
    'another account’s old blocks wait for that account');
});
