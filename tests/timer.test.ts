import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  elapsedSeconds, hydrateTimer, refreshTimer, resetTimerStore, startTimer, TimerActiveError, timerCommand, useTimerStore,
} from '../src/features/timer/engine.ts';
import type { Timer } from '../src/services/api/contracts.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { listEntities } from '../src/services/database/entities.ts';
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

test('commands that cannot be delivered are kept and retried with the same mutation id', async () => {
  await startTimer({ description: 'Outbox' });
  api.offline = true;
  await timerCommand('pause');
  const { outbox } = useTimerStore.getState();
  assert.equal(outbox.length, 1);
  api.offline = false;
  await refreshTimer();
  assert.equal(useTimerStore.getState().outbox.length, 0);
  assert.equal(api.timer?.status, 'Paused');
  assert.ok(api.timerReceipts.has(outbox[0].body.mutationId));
});
