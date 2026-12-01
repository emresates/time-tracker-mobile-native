// End-to-end against a running LifeTracker.Api: the app's real session, SQLite queue, sync engine and timer engine.
// Run with: LIFETRACKER_SMOKE_URL=http://localhost:8080 npm test
// Uses a throwaway account and deletes it at the end. Point it at a development database only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

const target = process.env.LIFETRACKER_SMOKE_URL;

test('real API: offline queue, push/pull, conflict resolution, timer and account deletion', { skip: !target }, async () => {
  process.env.EXPO_PUBLIC_API_URL = target;
  const { auth, projectsApi, plannerSeriesApi, plannerOccurrencesApi } = await import('../src/services/api/index.ts');
  const planner = await import('../src/features/planner/repository.ts');
  const { occurrenceRecordId } = await import('../src/features/planner/recurrence.ts');
  const session = await import('../src/services/api/session.ts');
  const { getDatabase } = await import('../src/services/database/db.ts');
  const { getEntity, listEntities } = await import('../src/services/database/entities.ts');
  const service = await import('../src/features/data/service.ts');
  const sync = await import('../src/services/sync/engine.ts');
  const timer = await import('../src/features/timer/engine.ts');
  const account = await import('../src/features/auth/account.ts');

  const username = 'mobile-' + randomUUID().slice(0, 12);
  const email = username + '@example.com';
  const password = randomUUID();
  await auth.register({ email, password, username, displayName: 'Mobile E2E' });
  await session.signIn(email, password);
  const owner = session.useSession.getState().ownerId!;
  assert.ok(owner);

  let deleted = false;
  try {
    // Writes land locally first, then sync.
    const projectId = await service.saveProject({ name: 'E2E project', color: 'blue', icon: 'code' });
    const taskId = await service.saveTask({ title: 'E2E task', projectId, sortOrder: 0 });
    const end = Date.now() - 60_000;
    const entryId = await service.saveTimeEntry({
      startedAt: new Date(end - 30 * 60_000).toISOString(), endedAt: new Date(end).toISOString(),
      activity: { projectId, projectTaskId: taskId, description: 'Manual E2E', tags: ['e2e'] },
    });
    await sync.synchronize({ force: true });
    assert.equal(sync.useSync.getState().lastError, null);
    assert.equal(sync.useSync.getState().pending, 0);
    const serverProject = await projectsApi.get(projectId);
    assert.equal(serverProject.data.name, 'E2E project');
    assert.equal((await getEntity(owner, 'TimeEntry', entryId))?.durationSeconds, 1800);

    // Another device edits the project; this device edits the stale copy → conflict, never an overwrite.
    const local = (await getEntity(owner, 'Project', projectId))!;
    await projectsApi.update(projectId, serverProject.version, { ...serverProject.data, name: 'Renamed elsewhere' });
    await service.saveProject({ ...local.data, name: 'Renamed here' }, local);
    await sync.synchronize({ force: true });
    const issues = await sync.listSyncIssues(owner);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].errorCode, 'version_conflict');
    assert.equal((await projectsApi.get(projectId)).data.name, 'Renamed elsewhere');
    await sync.resolveWithLocal(owner, issues[0]);
    await sync.synchronize({ force: true });
    assert.equal((await projectsApi.get(projectId)).data.name, 'Renamed here');
    assert.equal((await sync.listSyncIssues(owner)).length, 0);

    // Timer: start, pause, resume, stop; the resulting entry arrives through pull.
    await timer.startTimer({ projectId, description: 'Timer E2E' });
    assert.equal(timer.useTimerStore.getState().snapshot?.kind, 'server');
    await timer.timerCommand('pause');
    await timer.timerCommand('resume');
    await new Promise(resolve => setTimeout(resolve, 1200));
    await timer.timerCommand('stop');
    await sync.synchronize({ force: true });
    const entries = await listEntities(owner, 'TimeEntry');
    assert.ok(entries.some(entry => entry.source === 'Timer' && entry.activity.description === 'Timer E2E'));

    // Backend rule mirrored locally: a project with tasks cannot be deleted.
    await assert.rejects(service.deleteProject((await getEntity(owner, 'Project', projectId))!), /has_children/);

    // Planner: a weekly series linked to the project, a per-date change and a "this and following" split.
    const monday = '2026-12-07';
    const seriesId = await planner.savePlannerItem({ title: 'Spor', notes: null, date: monday, startMinute: 1080, durationMinutes: 60, color: 'green', projectId, categoryId: null },
      { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] });
    let items = await planner.listPlannerItems(monday, '2026-12-20');
    await planner.setPlannerCompleted(items[1], true);
    await planner.savePlannerItem({ ...items[3], startMinute: 1140 }, items[3].rule, items[3], 'following');
    await sync.synchronize({ force: true });
    assert.equal(sync.useSync.getState().pending + sync.useSync.getState().failed + sync.useSync.getState().conflicts, 0, JSON.stringify(await sync.listSyncIssues(owner)));
    const head = await plannerSeriesApi.get(seriesId);
    assert.deepEqual(head.data.rule, { frequency: 'Weekly', interval: 1, byWeekday: [1, 3, 5], until: '2026-12-13', count: null });
    assert.equal(head.data.projectId, projectId);
    assert.equal((await plannerOccurrencesApi.get(occurrenceRecordId(seriesId, '2026-12-09'))).data.completed, true);
    items = await planner.listPlannerItems(monday, '2026-12-20');

    // A fresh bootstrap on a "new device" rebuilds the same data.
    const db = await getDatabase();
    await db.runAsync('DELETE FROM entities WHERE owner_id = ?', owner);
    await db.runAsync('UPDATE sync_state SET cursor = NULL WHERE owner_id = ?', owner);
    await sync.synchronize({ force: true });
    assert.equal((await listEntities(owner, 'Project')).length, 1);
    assert.equal((await listEntities(owner, 'ProjectTask')).length, 1);
    assert.equal((await listEntities(owner, 'TimeEntry')).length, 2);
    assert.deepEqual((await planner.listPlannerItems(monday, '2026-12-20')).map(item => [item.date, item.startMinute, item.completed]),
      items.map(item => [item.date, item.startMinute, item.completed]));

    await account.deleteAccount(password);
    deleted = true;
    assert.equal(session.useSession.getState().status, 'signedOut');
    assert.equal((await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM entities WHERE owner_id = ?', owner))?.total, 0);
  } finally {
    if (!deleted && session.useSession.getState().tokens) await account.deleteAccount(password).catch(() => undefined);
  }
});
