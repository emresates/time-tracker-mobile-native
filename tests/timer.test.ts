import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  elapsedSeconds, handleTimerSessions, hydrateTimer, refreshTimer, resetTimerStore, segmentEntryId, startTimer, switchActivity, TimerActiveError,
  timerCommand, timerStatus, useTimerStore, type TimerSnapshot,
} from '../src/features/timer/engine.ts';
import type { Timer } from '../src/services/api/contracts.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { getEntity, listEntities } from '../src/services/database/entities.ts';
import { FakeApi } from './support/fake-api.ts';

let api: FakeApi;
let owner: string;

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'timer_state']) await db.runAsync(`DELETE FROM ${table}`);
  await clearSession();
  resetTimerStore();
  api = new FakeApi();
  api.install();
  const tokens = api.issueTokens();
  owner = ownerFromToken(tokens.accessToken)!;
  useSession.setState({ status: 'signedIn', tokens, ownerId: owner, expired: false });
});

test('elapsed time comes from timestamps, so a backgrounded app shows the right value', () => {
  const timer: Timer = {
    id: 't', version: 1, activity: {}, status: 'Running', startedAt: '', endedAt: null, timeEntryId: null,
    elapsedSeconds: 100, runningSince: '', serverTime: '',
  };
  assert.equal(elapsedSeconds({ kind: 'server', timer, receivedAt: 1_000_000 }, 1_060_000), 160);
  assert.equal(elapsedSeconds({ kind: 'server', timer: { ...timer, status: 'Paused' }, receivedAt: 1_000_000 }, 9_000_000), 100);
  // A clock moved backwards never shows less than the confirmed value.
  assert.equal(elapsedSeconds({ kind: 'server', timer, receivedAt: 1_000_000 }, 900_000), 100);
});

test('online start, pause and resume go through the server; only one timer may be active', async () => {
  await startTimer({ description: 'Write' });
  assert.equal(useTimerStore.getState().snapshot?.kind, 'server');
  await assert.rejects(startTimer({ description: 'Other' }), TimerActiveError);
  await timerCommand('pause');
  assert.equal(api.timer?.status, 'Paused');
  await timerCommand('resume');
  assert.equal(api.timer?.status, 'Running');
  await timerCommand('stop');
  assert.equal(api.timer?.status, 'Stopped');
  assert.equal(useTimerStore.getState().snapshot, null);
});

test('an active timer survives an app restart (restored from SQLite)', async () => {
  await startTimer({ description: 'Persist' });
  const before = useTimerStore.getState().snapshot;
  await new Promise(resolve => setTimeout(resolve, 20)); // let the async persist land
  resetTimerStore();
  await hydrateTimer();
  assert.deepEqual(useTimerStore.getState().snapshot, before);
});

test('offline: a local timer tracks segments and stopping queues one manual entry per running stretch', async () => {
  api.offline = true;
  await startTimer({ description: 'Offline work' });
  const snapshot = useTimerStore.getState().snapshot;
  assert.equal(snapshot?.kind, 'local');
  // Simulate two running stretches separated by a pause.
  const now = Date.now();
  useTimerStore.setState({ snapshot: { ...(snapshot as Extract<typeof snapshot, { kind: 'local' }>)!, status: 'Running',
    segments: [{ start: now - 3_600_000, end: now - 2_400_000 }, { start: now - 600_000, end: null }] } });
  assert.equal(Math.round(elapsedSeconds(useTimerStore.getState().snapshot!, now)), 1800, 'paused time excluded');
  await timerCommand('stop');
  const entries = await listEntities(owner, 'TimeEntry');
  assert.equal(entries.length, 2);
  assert.ok(entries.every(item => item.localPending && item.source === 'Manual'));
  const db = await getDatabase();
  assert.equal((await db.getFirstAsync<{ total: number }>("SELECT COUNT(*) AS total FROM mutations WHERE entity_type = 'TimeEntry'"))?.total, 2);
});

test('a start whose response was lost is reconciled with the server copy', async () => {
  api.offline = true;
  await startTimer({ description: 'Lost response' });
  const local = useTimerStore.getState().snapshot;
  assert.equal(local?.kind, 'local');
  // The server did receive it.
  api.offline = false;
  const now = new Date().toISOString();
  api.timer = { id: local!.kind === 'local' ? local.id : '', activity: {}, status: 'Running', startedAt: now, endedAt: null, timeEntryId: null, version: 1, elapsedSeconds: 3, runningSince: now, serverTime: now };
  await refreshTimer();
  assert.equal(useTimerStore.getState().snapshot?.kind, 'server');
});

test('a timer running on another device is reported instead of silently replacing the local one', async () => {
  api.offline = true;
  await startTimer({ description: 'Here' });
  api.offline = false;
  const now = new Date().toISOString();
  api.timer = { id: 'other-device', activity: {}, status: 'Running', startedAt: now, endedAt: null, timeEntryId: null, version: 1, elapsedSeconds: 0, runningSince: now, serverTime: now };
  await refreshTimer();
  assert.equal(useTimerStore.getState().snapshot?.kind, 'local');
  assert.equal(useTimerStore.getState().foreign?.id, 'other-device');
});

test('an unreachable server mid-session: pause/resume/stop are recorded at their real times on the device', async () => {
  await startTimer({ description: 'Detached' });
  const serverId = (useTimerStore.getState().snapshot as Extract<TimerSnapshot, { kind: 'server' }>).timer.id;
  api.offline = true;
  await timerCommand('pause');
  let snapshot = useTimerStore.getState().snapshot!;
  assert.equal(snapshot.kind, 'local', 'continues on the device instead of queueing a mistimed command');
  assert.equal(timerStatus(snapshot), 'Paused');
  assert.deepEqual(snapshot.kind === 'local' ? snapshot.serverRef?.id : null, serverId);
  assert.equal(useTimerStore.getState().outbox.length, 0, 'nothing queued that could hit a version conflict');

  await timerCommand('resume');
  snapshot = useTimerStore.getState().snapshot!;
  assert.equal(timerStatus(snapshot), 'Running');
  await new Promise(resolve => setTimeout(resolve, 1100));
  await timerCommand('stop');

  // One transaction: entries + mutations + cleared timer + a cancel for the replaced server session.
  const entries = await listEntities(owner, 'TimeEntry');
  assert.ok(entries.length >= 1);
  assert.ok(entries.every(entry => entry.source === 'Manual'));
  assert.equal(useTimerStore.getState().snapshot, null);
  assert.equal(useTimerStore.getState().outbox[0]?.action, 'cancel');

  api.offline = false;
  await refreshTimer();
  assert.equal(useTimerStore.getState().outbox.length, 0);
  assert.equal(api.timer?.status, 'Cancelled', 'server session closed so time is not counted twice');
});

test('a command whose response was lost: the cancel adapts to the server version instead of failing', async () => {
  await startTimer({ description: 'Lost' });
  api.loseNextResponse = true; // pause reaches the server (version 2) but the app never hears back
  await timerCommand('pause');
  assert.equal(useTimerStore.getState().snapshot?.kind, 'local');
  await refreshTimer(); // learns the server version
  await timerCommand('stop');
  await refreshTimer();
  assert.equal(api.timer?.status, 'Cancelled');
  assert.equal(useTimerStore.getState().outbox.length, 0);
});

test('saving a stopped offline timer twice (crash + retry) never duplicates entries', async () => {
  const id = randomUUID();
  const now = Date.now();
  const local: TimerSnapshot = { kind: 'local', id, activity: { description: 'Retry' }, status: 'Paused', startedAt: now - 7_200_000,
    segments: [{ start: now - 7_200_000, end: now - 3_600_000 }, { start: now - 1_800_000, end: now - 600_000 }] };
  assert.equal(segmentEntryId(id, 0), segmentEntryId(id, 0), 'deterministic');
  assert.notEqual(segmentEntryId(id, 0), segmentEntryId(id, 1));
  assert.match(segmentEntryId(id, 1), /^[0-9a-f-]{36}$/);
  useTimerStore.setState({ snapshot: local });
  await timerCommand('stop');
  // Simulate the app dying before the state change became visible, then the user stopping again.
  useTimerStore.setState({ snapshot: local });
  await timerCommand('stop');
  assert.equal((await listEntities(owner, 'TimeEntry')).length, 2);
});

test('a superseded server session that was stopped after all has its duplicate entry removed', async () => {
  const sessionId = randomUUID();
  const entryId = randomUUID();
  const db = await getDatabase();
  const view = { id: entryId, version: 1, activity: {}, startedAt: new Date(Date.now() - 3_600_000).toISOString(), endedAt: new Date().toISOString(),
    durationSeconds: 3600, source: 'Timer', createdAt: '', updatedAt: '' };
  await db.runAsync("INSERT INTO entities (owner_id, entity_type, id, server_version, payload, pending, deleted, updated_at) VALUES (?, 'TimeEntry', ?, 1, ?, 0, 0, '')",
    owner, entryId, JSON.stringify(view));
  useTimerStore.setState({ superseded: [sessionId] });
  await handleTimerSessions([{ cursor: 1, entityId: sessionId, entityType: 'TimerSession', version: 3, deleted: false,
    payload: { id: sessionId, status: 'Stopped', timeEntryId: entryId } }]);
  assert.equal(await getEntity(owner, 'TimeEntry', entryId), null);
  assert.deepEqual(useTimerStore.getState().superseded, []);
});

test('switching activity: one server request online; the same instant on the device offline; stop + start on older servers', async () => {
  await startTimer({ description: 'Yazılım' });
  const first = (useTimerStore.getState().snapshot as Extract<TimerSnapshot, { kind: 'server' }>).timer.id;
  await switchActivity({ description: 'Toplantı' });
  const now = useTimerStore.getState().snapshot as Extract<TimerSnapshot, { kind: 'server' }>;
  assert.equal(api.switchRequests, 1);
  assert.equal(now.timer.activity.description, 'Toplantı');
  assert.notEqual(now.timer.id, first);
  assert.equal(api.stoppedTimers.length, 1, 'the previous session was stopped by the switch itself');

  // Offline: the running stretch is saved and the new local timer starts exactly where it ended.
  // (Pretend "Toplantı" has been running for 10 minutes; stretches under a second are not saved.)
  const tenMinutesAgo = new Date(Date.now() - 600_000).toISOString();
  useTimerStore.setState({ snapshot: { ...now, timer: { ...now.timer, startedAt: tenMinutesAgo, runningSince: tenMinutesAgo, serverTime: new Date().toISOString() }, receivedAt: Date.now() } });
  api.offline = true;
  await switchActivity({ description: 'E-posta' });
  const local = useTimerStore.getState().snapshot as Extract<TimerSnapshot, { kind: 'local' }>;
  assert.equal(local.kind, 'local');
  assert.equal(local.activity.description, 'E-posta');
  const saved = (await listEntities(owner, 'TimeEntry')).filter(entry => entry.activity.description === 'Toplantı');
  assert.equal(saved.length, 1);
  assert.equal(Date.parse(saved[0].endedAt), local.startedAt, 'no gap between the two');

  // A server without the endpoint: stop + start.
  api.offline = false;
  await timerCommand('stop');
  await startTimer({ description: 'A' });
  api.noTimerSwitch = true;
  await switchActivity({ description: 'B' });
  const after = useTimerStore.getState().snapshot as Extract<TimerSnapshot, { kind: 'server' }>;
  assert.equal(after.timer.activity.description, 'B');
  assert.equal(api.switchRequests, 1, 'fell back without the switch endpoint');
});
