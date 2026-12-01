import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  advance, advancePomodoro, createSession, defaultPomodoroConfig, hydratePomodoro, partialRecords, pause, pausePomodoro, phaseEndsAt,
  phaseRemainingMs, POMODORO_TAG, resume, skip, startPomodoro, stopPomodoro, usePomodoro, type PomodoroConfig,
} from '../src/features/focus/pomodoro.ts';
import { schedulePomodoroAlarms } from '../src/features/focus/alarms.ts';
import { upcomingTransitions } from '../src/features/focus/schedule.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { listEntities } from '../src/services/database/entities.ts';
import { synchronize, useSync } from '../src/services/sync/engine.ts';
import { scheduled } from './support/stubs/expo-notifications.ts';
import { FakeApi } from './support/fake-api.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 9, 0);
const activity = { projectId: null, projectTaskId: null, categoryId: null, description: 'Yazılım', tags: ['deep'] };
const config: PomodoroConfig = { ...defaultPomodoroConfig, autoStartBreaks: true, autoStartFocus: true };

test('a running session chains focus → short break → … → long break at exact boundaries', () => {
  const session = createSession(activity, config, T0, '0b6c1d2e-3f40-4a51-8b62-73849a5b6c7d');
  // 4 × (25 + 5) − 5 = 115 min: the 4th focus ends and the long break starts.
  const result = advance(session, T0 + 115 * MIN);
  assert.deepEqual(result.completed, ['focus', 'shortBreak', 'focus', 'shortBreak', 'focus', 'shortBreak', 'focus']);
  assert.equal(result.session.phase, 'longBreak');
  assert.equal(result.session.completedFocus, 4);
  assert.equal(result.session.segments[0].start, T0 + 115 * MIN, 'long break starts exactly when the focus ended');
  assert.equal(result.records.length, 4);
  assert.deepEqual(result.records.map(record => (record.start - T0) / MIN), [0, 30, 60, 90]);
  assert.ok(result.records.every(record => record.end - record.start === 25 * MIN));
  assert.equal(new Set(result.records.map(record => record.id)).size, 4);
  // Same input, same output: the ids are deterministic, so re-running never duplicates.
  assert.deepEqual(advance(session, T0 + 115 * MIN).records, result.records);
});

test('without auto-start the next phase waits; pauses move the end and split the saved focus time', () => {
  const manual = { ...config, autoStartBreaks: false, autoStartFocus: false };
  let session = createSession(activity, manual, T0);
  session = pause(session, T0 + 10 * MIN);
  assert.equal(phaseEndsAt(session), null);
  assert.equal(phaseRemainingMs(session, T0 + 60 * MIN), 15 * MIN, 'paused time does not count');
  session = resume(session, T0 + 20 * MIN);
  assert.equal(phaseEndsAt(session), T0 + 35 * MIN);
  const result = advance(session, T0 + 3 * 60 * MIN);
  assert.equal(result.session.phase, 'shortBreak');
  assert.equal(result.session.status, 'ready', 'break waits for the user');
  assert.deepEqual(result.records.map(record => [(record.start - T0) / MIN, (record.end - T0) / MIN]), [[0, 10], [20, 35]]);
  assert.deepEqual(advance(result.session, T0 + 9 * 60 * MIN).completed, [], 'nothing advances while waiting');
});

test('skipping or stopping keeps focus time of at least a minute but does not count a pomodoro', () => {
  const session = createSession(activity, config, T0);
  assert.equal(partialRecords(session, T0 + 30_000).length, 0, 'under a minute is dropped');
  const skipped = skip(session, T0 + 12 * MIN);
  assert.equal(skipped.records.length, 1);
  assert.equal(skipped.session.phase, 'shortBreak');
  assert.equal(skipped.session.completedFocus, 0);
  assert.equal(skip(skipped.session, T0 + 13 * MIN).session.phase, 'focus');
});

test('alarms are scheduled for every upcoming boundary and cleared when paused', async () => {
  const session = createSession(activity, config, T0 + 0);
  const upcoming = upcomingTransitions(session, 8);
  assert.deepEqual(upcoming.slice(0, 3).map(item => [(item.at - T0) / MIN, item.ended, item.next]),
    [[25, 'focus', 'shortBreak'], [30, 'shortBreak', 'focus'], [55, 'focus', 'shortBreak']]);
  assert.equal(upcoming[7].next, 'focus', '8th boundary: the long break ends');
  assert.equal(upcoming[6].next, 'longBreak');
  assert.equal(upcomingTransitions(pause(session, T0 + MIN)).length, 0);

  const live = createSession(activity, config);
  await schedulePomodoroAlarms(live);
  assert.equal(scheduled.size, 8);
  assert.equal([...scheduled.values()][0].content.title, 'Focus round done');
  await schedulePomodoroAlarms(null);
  assert.equal(scheduled.size, 0);
});

// --- Store: persistence, entries and sync ------------------------------------------------------------------------

let api: FakeApi;
let owner: string;

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'kv']) await db.runAsync(`DELETE FROM ${table}`);
  await clearSession();
  api = new FakeApi();
  api.install();
  const tokens = api.issueTokens();
  owner = ownerFromToken(tokens.accessToken)!;
  useSession.setState({ status: 'signedIn', tokens, ownerId: owner, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
  usePomodoro.setState({ hydrated: true, session: null, config: defaultPomodoroConfig, busy: false });
});

test('phases that ended while the app was closed are saved once, tagged, and synced as time entries', async () => {
  const realNow = Date.now;
  const start = realNow() - 3 * 60 * MIN;
  try {
    Date.now = () => start;
    await startPomodoro(activity, config);
    Date.now = realNow;

    // "Restart": the store is rebuilt from SQLite, then advanced to now (3 h later: 5 focus rounds, the long break included, are done).
    usePomodoro.setState({ session: null, hydrated: false });
    await hydratePomodoro();
    await advancePomodoro();
    await hydratePomodoro();
    const session = usePomodoro.getState().session!;
    assert.equal(session.completedFocus, 5);
    let entries = await listEntities(owner, 'TimeEntry');
    assert.equal(entries.length, 5, 'no duplicates after repeated runs');
    assert.ok(entries.every(entry => entry.durationSeconds === 25 * 60 && entry.source === 'Manual'));
    assert.deepEqual(entries[0].activity.tags, ['deep', POMODORO_TAG]);

    await pausePomodoro();
    await stopPomodoro(true);
    assert.equal(usePomodoro.getState().session, null);
    entries = await listEntities(owner, 'TimeEntry');
    assert.equal(entries.length, 6, 'the interrupted round (10 min) is saved too');

    await synchronize({ force: true });
    const server = [...api.rows.values()].filter(row => row.type === 'TimeEntry');
    assert.equal(server.length, entries.length);
    assert.equal(useSync.getState().pending, 0);
  } finally {
    Date.now = realNow;
  }
});

test('only one clock at a time: a second pomodoro or a timer cannot start while a pomodoro runs, and vice versa', async () => {
  const { startTimer, useTimerStore } = await import('../src/features/timer/engine.ts');
  await startPomodoro(activity, config);
  await assert.rejects(startPomodoro(activity, config), /pomodoro_active/);
  await assert.rejects(startTimer(activity), /pomodoro_active/);
  assert.equal(useTimerStore.getState().snapshot, null);
  await stopPomodoro(false);
  assert.equal((await listEntities(owner, 'TimeEntry')).length, 0, 'a discarded round leaves nothing');

  // A running timer (here: offline, device-owned) blocks starting a pomodoro.
  api.offline = true;
  await startTimer(activity);
  await assert.rejects(startPomodoro(activity, config), /timer_active/);
  useTimerStore.setState({ snapshot: null });
});
