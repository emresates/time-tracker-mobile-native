import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNotificationPlan, isQuiet, MAX_SCHEDULED, MISSED_START_MINUTES, type PlanInput } from '../src/features/notifications/plan.ts';
import { applyNotificationPlan, PLAN_PREFIX } from '../src/features/notifications/scheduler.ts';
import { defaultNotificationSettings, normalizeSettings, useNotificationSettings, type NotificationSettings } from '../src/features/notifications/settings.ts';
import { minuteOfDay, zonedParts, zonedTimeToInstant } from '../src/features/notifications/zone.ts';
import type { PlannerItem } from '../src/features/planner/repository.ts';
import { schedulePomodoroAlarms } from '../src/features/focus/alarms.ts';
import { createSession, defaultPomodoroConfig } from '../src/features/focus/pomodoro.ts';
import { scheduled } from './support/stubs/expo-notifications.ts';

const IST = 'Europe/Istanbul';
const NY = 'America/New_York';
const MIN = 60_000;

test('wall clock → instant across zones and DST gaps/overlaps', () => {
  assert.equal(new Date(zonedTimeToInstant('2026-12-07', 18 * 60, IST)).toISOString(), '2026-12-07T15:00:00.000Z');
  assert.equal(new Date(zonedTimeToInstant('2026-12-07', 18 * 60, NY)).toISOString(), '2026-12-07T23:00:00.000Z');
  // 2027-03-14 02:30 does not exist in New York: resolves to just after the jump.
  assert.equal(new Date(zonedTimeToInstant('2027-03-14', 150, NY)).toISOString(), '2027-03-14T07:30:00.000Z');
  // 2026-11-01 01:30 happens twice: the first one (EDT) wins.
  assert.equal(new Date(zonedTimeToInstant('2026-11-01', 90, NY)).toISOString(), '2026-11-01T05:30:00.000Z');
  // Summer and winter time on the same wall clock.
  assert.equal(minuteOfDay(zonedTimeToInstant('2027-07-01', 9 * 60, NY), NY), 540);
  assert.equal(zonedParts(Date.UTC(2026, 11, 6, 21, 30), IST).dayKey, '2026-12-07', 'Istanbul is already on the next day');
});

// Smart reminders are off unless a test turns them on, so the other tests count only their own kinds.
const settings = (patch: Partial<NotificationSettings> = {}) =>
  normalizeSettings({ ...defaultNotificationSettings, quietHours: false, missedStart: false, idleReminder: false, goalReminder: false, ...patch });

test('quiet hours wrap around midnight', () => {
  const quiet = settings({ quietHours: true, quietStart: 23 * 60, quietEnd: 7 * 60 });
  const at = (h: number, m = 0) => zonedTimeToInstant('2026-12-07', h * 60 + m, IST);
  assert.equal(isQuiet(at(23, 30), quiet, IST), true);
  assert.equal(isQuiet(at(6, 59), quiet, IST), true);
  assert.equal(isQuiet(at(7), quiet, IST), false);
  assert.equal(isQuiet(at(22, 59), quiet, IST), false);
});

const item = (patch: Partial<PlannerItem>): PlannerItem => ({
  id: 'a', title: 'Spor', notes: null, date: '2026-12-07', startMinute: 18 * 60, durationMinutes: 60, color: null,
  projectId: 'p1', categoryId: null, completed: false, seriesId: null, rule: null, ...patch,
});

// Monday 2026-12-07 09:00 in Istanbul.
const NOW = zonedTimeToInstant('2026-12-07', 9 * 60, IST);
const input = (patch: Partial<PlanInput> = {}): PlanInput => ({
  now: NOW, settings: settings(), timeZone: IST, planner: [], timer: null, trackedTodaySeconds: 0,
  week: { totalSeconds: 0, previousSeconds: 0, top: [] },
  t: (key, options) => `${key}${options ? JSON.stringify(options) : ''}`,
  formatDuration: seconds => `${Math.round(seconds / 60)}m`, formatMinute: minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
  ...patch,
});
const kinds = (plan: { kind: string }[]) => plan.map(entry => entry.kind);

test('activity reminder before and at the start, with the chosen lead time and a timer action', () => {
  const plan = buildNotificationPlan(input({ planner: [item({})], settings: settings({ reminderMinutes: 15, dailyPlan: false, dailySummary: false, weeklySummary: false }) }));
  assert.deepEqual(kinds(plan), ['activityReminder', 'activityStart']);
  assert.equal(new Date(plan[0].at).toISOString(), '2026-12-07T14:45:00.000Z');
  assert.equal(plan[1].at, zonedTimeToInstant('2026-12-07', 18 * 60, IST));
  assert.equal(plan[0].category, 'activity');
  assert.deepEqual((plan[1].data as { activity: { projectId: string } }).activity.projectId, 'p1');
  assert.equal(plan[0].url, 'lifetracker://planner/edit?id=a');
});

test('recurring switch, completed and past items, the 48 h horizon and the zero-minute duplicate', () => {
  const base = settings({ dailyPlan: false, dailySummary: false, weeklySummary: false });
  const items = [
    item({ id: 's@2026-12-07', seriesId: 's' }),
    item({ id: 'done', completed: true }),
    item({ id: 'past', startMinute: 8 * 60 }),
    item({ id: 'far', date: '2026-12-10' }),
  ];
  assert.deepEqual(buildNotificationPlan(input({ planner: items, settings: base })).map(entry => entry.id), ['lt-remind-s@2026-12-07', 'lt-start-s@2026-12-07']);
  assert.equal(buildNotificationPlan(input({ planner: items, settings: { ...base, recurring: false } })).length, 0);
  const zero = buildNotificationPlan(input({ planner: [item({})], settings: { ...base, reminderMinutes: 0 } }));
  assert.deepEqual(kinds(zero), ['activityStart'], 'no separate reminder at the same moment');
});

test('timer warnings at N, 2N, 3N hours of running time; none while paused', () => {
  const base = settings({ timerReminderHours: 2, dailyPlan: false, dailySummary: false, weeklySummary: false });
  const plan = buildNotificationPlan(input({ settings: base, timer: { id: 'timer-1', title: 'Yazılım', running: true, elapsedSeconds: 90 * 60 } }));
  assert.deepEqual(plan.map(entry => (entry.at - NOW) / MIN), [30, 150, 270]);
  assert.equal(plan[0].url, 'lifetracker://timer');
  // The Stop button checks this against the running session, so an old reminder cannot stop a newer timer.
  assert.ok(plan.every(entry => entry.data?.timerId === 'timer-1'));
  assert.equal(buildNotificationPlan(input({ settings: base, timer: { id: 'timer-1', title: 'x', running: false, elapsedSeconds: 3 * 3600 } })).length, 0);
});

test('morning plan for the next 7 days lists that day only; empty days are skipped', () => {
  const base = settings({ activityReminder: false, activityStart: false, dailySummary: false, weeklySummary: false, dailyPlanMinute: 8 * 60 });
  const planner = [item({ id: '1', date: '2026-12-08', startMinute: 9 * 60, title: 'Yazılım' }), item({ id: '2', date: '2026-12-08', title: 'Spor' }),
    item({ id: '3', date: '2026-12-09', title: 'Kitap' })];
  const plan = buildNotificationPlan(input({ settings: base, planner }));
  assert.deepEqual(plan.map(entry => entry.id), ['lt-plan-2026-12-08', 'lt-plan-2026-12-09'], 'today 08:00 already passed');
  assert.equal(plan[0].body, '09:00 Yazılım · 18:00 Spor');
  assert.equal(plan[0].at, zonedTimeToInstant('2026-12-08', 8 * 60, IST));
});

test('daily summary projects a running timer; tomorrow is generic; weekly compares with last week', () => {
  const base = settings({ activityReminder: false, activityStart: false, dailyPlan: false, dailySummaryMinute: 21 * 60, weeklySummaryDay: 1, weeklySummaryMinute: 20 * 60 });
  const plan = buildNotificationPlan(input({
    trackedTodaySeconds: 3600, timer: { id: 'timer-1', title: 'x', running: true, elapsedSeconds: 600 },
    week: { totalSeconds: 10 * 3600, previousSeconds: 8 * 3600, top: [{ name: 'Backend', seconds: 4 * 3600 }] },
    settings: { ...base, timerReminder: false },
  }));
  const daily = plan.filter(entry => entry.kind === 'dailySummary');
  assert.equal(daily.length, 2);
  // 1 h saved + 10 min elapsed + 12 h until 21:00 → 790 min.
  assert.match(daily[0].body, /"duration":"790m"/);
  assert.equal(daily[1].body, 'notifications.content.summaryGeneric');
  const weekly = plan.find(entry => entry.kind === 'weeklySummary')!;
  assert.equal(weekly.at, zonedTimeToInstant('2026-12-07', 20 * 60, IST), 'today is Monday, report tonight');
  // 10 h so far + 10 min running + 11 h until 20:00 = 21 h 10 min vs 8 h last week → +165 %.
  assert.match(weekly.body, /weeklyUp\{"percent":165\}/);
  assert.match(weekly.body, /"name":"Backend"/);
});

test('master switch, quiet hours (silent) and the OS limit', () => {
  assert.equal(buildNotificationPlan(input({ planner: [item({})], settings: settings({ enabled: false }) })).length, 0);
  const quiet = buildNotificationPlan(input({ planner: [item({ startMinute: 23 * 60 + 30 })], settings: settings({ quietHours: true, dailyPlan: false, dailySummary: false, weeklySummary: false }) }));
  assert.ok(quiet.every(entry => entry.silent));
  const many = Array.from({ length: 80 }, (_, index) => item({ id: `i${index}`, startMinute: 600 + index * 5 }));
  const capped = buildNotificationPlan(input({ planner: many }));
  assert.equal(capped.length, MAX_SCHEDULED);
  assert.ok(capped.every((entry, index) => index === 0 || entry.at >= capped[index - 1].at), 'nearest first');
});

test('the scheduler only touches what changed, and leaves pomodoro alarms alone', async () => {
  scheduled.clear();
  const plan = buildNotificationPlan(input({ now: Date.now(), planner: [item({ date: '2099-01-01' })] })).filter(entry => entry.kind.startsWith('activity'));
  const future = buildNotificationPlan(input({
    now: Date.now(), timeZone: IST,
    planner: [item({ date: zonedParts(Date.now() + 86_400_000, IST).dayKey, startMinute: 12 * 60 })],
    settings: settings({ dailyPlan: false, dailySummary: false, weeklySummary: false }),
  }));
  assert.equal(plan.length, 0, 'beyond the horizon');
  await applyNotificationPlan(future, true);
  const first = new Map([...scheduled.entries()].map(([id, request]) => [id, request]));
  assert.equal(first.size, 2);
  await applyNotificationPlan(future, true);
  assert.ok([...scheduled.entries()].every(([id, request]) => first.get(id) === request), 'identical plan: nothing rescheduled');

  useNotificationSettings.setState({ settings: settings({ quietHours: false }) });
  await schedulePomodoroAlarms(createSession({ projectId: null, projectTaskId: null, categoryId: null, description: null }, defaultPomodoroConfig));
  // Default rhythm: focus ends, the break auto-starts and ends; the next focus waits for the user → 2 alarms.
  assert.equal([...scheduled.keys()].filter(id => id.startsWith('pomodoro-')).length, 2);
  await applyNotificationPlan([], true);
  assert.equal([...scheduled.keys()].filter(id => id.startsWith(PLAN_PREFIX)).length, 0);
  assert.equal([...scheduled.keys()].filter(id => id.startsWith('pomodoro-')).length, 2, 'pomodoro alarms untouched');

  useNotificationSettings.setState({ settings: settings({ pomodoro: false }) });
  await schedulePomodoroAlarms(createSession({ projectId: null, projectTaskId: null, categoryId: null, description: null }, defaultPomodoroConfig));
  assert.equal(scheduled.size, 0, 'pomodoro switch off');
  await applyNotificationPlan(future, false);
  assert.equal(scheduled.size, 0, 'no permission: nothing pending');
});

const onlySmart = (patch: Partial<NotificationSettings>) => settings({
  activityReminder: false, activityStart: false, timerReminder: false, dailyPlan: false, dailySummary: false, weeklySummary: false, ...patch,
});

test('missed start: a nudge after the start unless a matching timer runs', () => {
  const base = onlySmart({ missedStart: true });
  const plan = buildNotificationPlan(input({ planner: [item({})], settings: base }));
  assert.deepEqual(kinds(plan), ['missedStart']);
  assert.equal(plan[0].at, zonedTimeToInstant('2026-12-07', 18 * 60 + MISSED_START_MINUTES, IST));
  assert.equal(plan[0].category, 'activity', 'carries the start-timer action');
  const timer = { id: 't', title: 'x', running: true, elapsedSeconds: 60 };
  assert.equal(buildNotificationPlan(input({ planner: [item({})], settings: base, timer: { ...timer, projectId: 'p1' } })).length, 0, 'same project runs');
  assert.equal(buildNotificationPlan(input({ planner: [item({})], settings: base, timer: { ...timer, projectId: 'p2' } })).length, 1, 'another project runs');
  assert.equal(buildNotificationPlan(input({ planner: [item({})], settings: base, timer: { ...timer, running: false, projectId: 'p1' } })).length, 1, 'same project paused');
  assert.equal(buildNotificationPlan(input({ planner: [item({ durationMinutes: 5 })], settings: base })).length, 0, 'already over by then');
});

test('nothing tracked: evening nudge on weekdays, skipped today once time is tracked or a timer runs', () => {
  const base = onlySmart({ idleReminder: true, idleReminderMinute: 18 * 60 });
  // Monday 09:00: Mon, Tue, Wed evenings.
  const plan = buildNotificationPlan(input({ settings: base }));
  assert.deepEqual(plan.map(entry => entry.id), ['lt-idle-2026-12-07', 'lt-idle-2026-12-08', 'lt-idle-2026-12-09']);
  assert.equal(plan[0].url, 'lifetracker://timer/start');
  assert.deepEqual(buildNotificationPlan(input({ settings: base, trackedTodaySeconds: 1800 })).map(entry => entry.id), ['lt-idle-2026-12-08', 'lt-idle-2026-12-09']);
  assert.equal(buildNotificationPlan(input({ settings: base, timer: { id: 't', title: 'x', running: false, elapsedSeconds: 60 } }))[0].id, 'lt-idle-2026-12-08');
  // Friday: Saturday and Sunday are skipped on the weekdays setting.
  const friday = zonedTimeToInstant('2026-12-11', 9 * 60, IST);
  assert.deepEqual(buildNotificationPlan(input({ now: friday, settings: base })).map(entry => entry.id), ['lt-idle-2026-12-11']);
  assert.equal(buildNotificationPlan(input({ now: friday, settings: { ...base, idleReminderDays: 'all' } })).length, 3);
});

test('goal reminder: open daily goals tonight, weekly ones only on the last day, a running timer projected', () => {
  const base = onlySmart({ goalReminder: true, goalReminderMinute: 20 * 60 });
  const goal = (patch: Partial<NonNullable<PlanInput['goals']>[number]>) => ({
    id: 'g', title: 'Kodlama', remainingSeconds: 3600, period: 'Daily' as const, lastDay: true, projectId: 'p1', categoryId: null, ...patch,
  });
  const one = buildNotificationPlan(input({ settings: base, goals: [goal({})] }));
  assert.equal(one.length, 1);
  assert.equal(one[0].at, zonedTimeToInstant('2026-12-07', 20 * 60, IST));
  assert.match(one[0].title, /goalTitle.*"time":"60m"/);
  assert.equal(buildNotificationPlan(input({ settings: base, goals: [goal({ period: 'Weekly', lastDay: false })] })).length, 0, 'week not over');
  const many = buildNotificationPlan(input({ settings: base, goals: [goal({}), goal({ id: 'h', title: 'Okuma', remainingSeconds: 1200, period: 'Weekly' })] }));
  assert.match(many[0].title, /goalsTitle.*"count":2/);
  assert.equal(many[0].body, 'Okuma 20m · Kodlama 60m', 'closest first');
  // A matching timer running for the 11 hours until 20:00 covers the goal.
  const timer = { id: 't', title: 'x', running: true, elapsedSeconds: 0, projectId: 'p1' };
  assert.equal(buildNotificationPlan(input({ settings: base, goals: [goal({})], timer })).length, 0);
  assert.equal(buildNotificationPlan(input({ settings: base, goals: [] })).length, 0, 'no goals (or no Premium)');
});

test('weekly report links to the recap and includes the goal score', () => {
  const base = onlySmart({ weeklySummary: true, weeklySummaryDay: 1, weeklySummaryMinute: 20 * 60 });
  const [weekly] = buildNotificationPlan(input({ settings: base, weekGoals: { met: 3, total: 4 }, week: { totalSeconds: 3600, previousSeconds: 0, top: [] } }));
  assert.equal(weekly.url, 'lifetracker://recap');
  assert.match(weekly.body, /weeklyGoals\{"met":3,"total":4\}/);
});
