import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ApiError, apiBaseUrl, request, type RequestOptions } from '../src/services/api/http.ts';
import type { Profile, Project, SyncPage, Task, TimeEntry, Timer, Tokens } from '../src/services/api/contracts.ts';

const target = process.env.LIFETRACKER_SMOKE_URL;
test('real API account, versioned resources, timer and sync round trip', { skip: !target }, async () => {
  const base = apiBaseUrl(target, true);
  const username = 'mobile-' + randomUUID().slice(0, 16);
  const email = username + '@example.com';
  const password = randomUUID();
  const deviceId = randomUUID();
  const post = <T>(path: string, body: unknown) => request<T>(base, path, { method: 'POST', body });
  await post('/auth/register', { email, password, username, displayName: 'Mobile Smoke' });
  let tokens = await post<Tokens>('/auth/login', { email, password, deviceId, deviceName: 'Mobile smoke' });
  const authorized = <T>(path: string, options: RequestOptions = {}) =>
    request<T>(base, path, { ...options, token: tokens.accessToken });
  try {
    tokens = await post<Tokens>('/auth/refresh', { token: tokens.refreshToken });
    assert.equal((await authorized<Profile>('/users/me')).email, email);
    const project = await authorized<Project>('/projects', { method: 'POST', body: { data: { name: 'Mobile Work' } } });
    const task = await authorized<Task>('/tasks', { method: 'POST', body: { data: { title: 'Smoke', projectId: project.id } } });
    const completed = await authorized<Task>('/tasks/' + task.id, {
      method: 'PUT', body: { version: task.version, data: { ...task.data, status: 'Completed' } },
    });
    assert.equal(completed.data.status, 'Completed');
    assert.equal(await authorized('/timer/active'), null);
    const id = randomUUID();
    const started = await authorized<Timer>('/timer/start', {
      method: 'POST', body: { id, mutationId: randomUUID(), activity: { projectId: project.id, projectTaskId: task.id } },
    });
    assert.equal(started.status, 'Running');
    const command = (action: string, version: number, mutationId = randomUUID()) =>
      authorized<Timer>('/timer/' + action, { method: 'POST', body: { id, version, mutationId } });
    const paused = await command('pause', started.version);
    assert.equal(paused.status, 'Paused');
    const resumed = await command('resume', paused.version);
    assert.equal(resumed.status, 'Running');
    const stopId = randomUUID();
    const stopped = await command('stop', resumed.version, stopId);
    assert.equal(stopped.status, 'Stopped');
    assert.equal((await command('stop', resumed.version, stopId)).timeEntryId, stopped.timeEntryId);
    const entry = await authorized<TimeEntry>('/time-entries/' + stopped.timeEntryId);
    assert.equal(entry.activity.projectTaskId, task.id);

    const initial = await authorized<SyncPage>('/sync/bootstrap?pageSize=1');
    assert.equal(initial.hasMore, true);
    const newer = await authorized<SyncPage>('/sync/pull?after=' + initial.nextCursor);
    assert.ok(newer.items.some(item => item.entityType === 'TimeEntry' && item.entityId === entry.id));
    const mutationId = randomUUID();
    const synced = await authorized<{ applied: boolean }[]>('/sync/push', { method: 'POST', body: { mutations: [{
      mutationId, deviceId, entityType: 'Category', entityId: randomUUID(),
      operation: 'Create', baseVersion: 0, payload: { name: 'Smoke category' }, clientTimestamp: new Date().toISOString(),
    }] } });
    assert.equal(synced[0].applied, true);
  } finally {
    await authorized('/users/me', { method: 'DELETE', body: { password } });
  }
  await assert.rejects(authorized('/users/me'), (error: unknown) => error instanceof ApiError && error.status === 401);
});
