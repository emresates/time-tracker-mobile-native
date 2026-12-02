import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReportEntry } from '../src/features/analytics/report.ts';
import { computeEarnings, parseRate } from '../src/features/earnings/earnings.ts';
import { goalProgress, secondsByDay } from '../src/features/goals/progress.ts';
import { zonedTimeToInstant } from '../src/features/notifications/zone.ts';
import { canAdd, FREE_LIMITS, isEntitled, yearlySavings } from '../src/features/premium/plan.ts';
import type { GoalInput } from '../src/services/api/contracts.ts';

const IST = 'Europe/Istanbul';
const at = (day: string, h: number, m = 0) => new Date(zonedTimeToInstant(day, h * 60 + m, IST)).toISOString();
let counter = 0;
const entry = (day: string, from: [number, number], to: [number, number], activity: Partial<ReportEntry['activity']> = {}, durationSeconds?: number,
  endDay = day): ReportEntry => {
  const startedAt = at(day, ...from);
  const endedAt = at(endDay, ...to);
  return {
    id: `e${++counter}`, startedAt, endedAt, durationSeconds: durationSeconds ?? (Date.parse(endedAt) - Date.parse(startedAt)) / 1000,
    activity: { projectId: 'p1', categoryId: 'work', tags: [], ...activity },
  };
};

test('entitlement: active until it expires; free limits; yearly savings never overstated', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.equal(isEntitled(null, now), false);
  assert.equal(isEntitled({ active: true, expiresAt: '2026-12-03T00:00:00Z', productId: 'm', willRenew: true }, now), true);
  // Cached on the device: an expired entitlement no longer unlocks, even if the cache still says active.
  assert.equal(isEntitled({ active: true, expiresAt: '2026-12-01T00:00:00Z', productId: 'm', willRenew: true }, now), false);
  assert.equal(isEntitled({ active: false, expiresAt: '2027-01-01T00:00:00Z', productId: 'm', willRenew: false }, now), false);
  assert.equal(isEntitled({ active: true, expiresAt: null, productId: 'life', willRenew: false }, now), true);

  assert.equal(canAdd('projects', FREE_LIMITS.projects - 1, false), true);
  assert.equal(canAdd('projects', FREE_LIMITS.projects, false), false);
  assert.equal(canAdd('projects', 500, true), true);

  assert.equal(yearlySavings(79.99, 599.99), 37); // 37.49 % → 37
  assert.equal(yearlySavings(10, 120), 0);
  assert.equal(yearlySavings(0, 100), 0);
});

test('rates: typed in Turkish or English notation, at most 2 decimals', () => {
  assert.equal(parseRate(''), null);
  assert.equal(parseRate('500'), 500);
  assert.equal(parseRate('1.250,50'), 1250.5);
  assert.equal(parseRate('1,250.50'), 1250.5);
  assert.equal(parseRate('40,5'), 40.5);
  assert.equal(parseRate('1.000'), 1000); // 3 digits after the separator: grouping, not decimals
  assert.ok(Number.isNaN(parseRate('12.345,678')));
  assert.ok(Number.isNaN(parseRate('abc')));
  assert.ok(Number.isNaN(parseRate('2000000')));
});

test('earnings: tracked time × rate per project, clipped to the range, totals per currency', () => {
  const projects = [
    { id: 'p1', hourlyRate: 500, currency: 'TRY' },
    { id: 'p2', hourlyRate: 40, currency: 'USD' },
    { id: 'p3', hourlyRate: null, currency: null },
  ];
  const entries = [
    entry('2026-12-01', [9, 0], [11, 30]), // 2.5 h p1
    entry('2026-12-02', [9, 0], [10, 0], { projectId: 'p2' }), // 1 h p2
    entry('2026-12-02', [13, 0], [15, 0], { projectId: 'p1' }, 3600), // paused: 1 h tracked p1
    entry('2026-12-02', [16, 0], [17, 0], { projectId: 'p3' }), // no rate
    entry('2026-11-30', [23, 0], [1, 0], { projectId: 'p1' }, undefined, '2026-12-01'), // half inside the range
    entry('2026-12-05', [9, 0], [10, 0]), // outside the range
  ];
  const result = computeEarnings(entries, projects, { from: '2026-12-01', to: '2026-12-02', timeZone: IST });
  assert.deepEqual(result.rows.map(row => [row.projectId, row.seconds, row.amount]), [['p1', 4.5 * 3600, 2250], ['p2', 3600, 40]]);
  assert.deepEqual(result.totals.map(total => [total.currency, total.amount]), [['TRY', 2250], ['USD', 40]]);
  // Filters apply like in the report.
  const filtered = computeEarnings(entries, projects, { from: '2026-12-01', to: '2026-12-02', timeZone: IST }, { projectIds: ['p2'] });
  assert.deepEqual(filtered.rows.map(row => row.projectId), ['p2']);
});

test('goals: daily progress, streak survives an unfinished today, best run', () => {
  const goal: GoalInput = { title: 'Read', period: 'Daily', targetMinutes: 60, categoryId: 'reading', projectId: null, color: null, isArchived: false };
  const read = (day: string, minutes: number) => entry(day, [8, 0], [8, minutes], { categoryId: 'reading', projectId: null });
  const entries = [
    read('2026-11-20', 60), read('2026-11-21', 60), read('2026-11-22', 60), read('2026-11-23', 60), // best run: 4
    read('2026-11-28', 60), read('2026-11-29', 30), read('2026-11-29', 30), // two halves make a full day
    read('2026-11-30', 60), read('2026-12-01', 59), // 59 minutes is not enough
    read('2026-12-02', 20),
    entry('2026-12-02', [9, 0], [12, 0], { categoryId: 'work' }), // another category doesn't count
  ];
  const now = zonedTimeToInstant('2026-12-02', 18 * 60, IST);
  const progress = goalProgress(goal, entries, { now, timeZone: IST, weekStartsOn: 1 });
  assert.equal(progress.current.seconds, 20 * 60);
  assert.equal(progress.current.met, false);
  assert.equal(progress.ratio, 1 / 3);
  // Today isn't done yet and yesterday missed by a minute: no streak.
  assert.equal(progress.streak, 0);
  assert.equal(progress.best, 4);
  assert.deepEqual(progress.history.map(day => day.met), [false, false, true, true, true, false, false]);

  // Yesterday done, today not yet: the streak still counts up to yesterday; reaching today extends it.
  const withYesterday = [...entries, read('2026-12-01', 1)];
  assert.equal(goalProgress(goal, withYesterday, { now, timeZone: IST, weekStartsOn: 1 }).streak, 4);
  assert.equal(goalProgress(goal, [...withYesterday, read('2026-12-02', 40)], { now, timeZone: IST, weekStartsOn: 1 }).streak, 5);
});

test('goals: weekly periods follow the week start; time past midnight counts on the next day', () => {
  const goal: GoalInput = { title: 'Sport', period: 'Weekly', targetMinutes: 180, categoryId: null, projectId: 'gym', color: null, isArchived: false };
  const gym = (day: string, from: [number, number], to: [number, number], endDay = day) => entry(day, from, to, { projectId: 'gym' }, undefined, endDay);
  const entries = [
    gym('2026-11-24', [18, 0], [20, 0]), gym('2026-11-27', [18, 0], [19, 0]), // week of Mon 23 Nov: 3 h ✓
    gym('2026-11-30', [23, 0], [1, 0], '2026-12-01'), gym('2026-12-02', [7, 0], [8, 0]), // week of Mon 30 Nov: 3 h ✓
  ];
  const days = secondsByDay(entries, goal, IST);
  assert.equal(days.get('2026-11-30'), 3600);
  assert.equal(days.get('2026-12-01'), 3600);
  const now = zonedTimeToInstant('2026-12-02', 12 * 60, IST);
  const monday = goalProgress(goal, entries, { now, timeZone: IST, weekStartsOn: 1 });
  assert.equal(monday.current.key, '2026-11-30');
  assert.equal(monday.current.met, true);
  assert.equal(monday.streak, 2);
  // Weeks starting on Sunday split the same time differently: Sun 29 Nov – Sat 5 Dec holds 3 h, the week before 3 h too.
  const sunday = goalProgress(goal, entries, { now, timeZone: IST, weekStartsOn: 0 });
  assert.equal(sunday.current.key, '2026-11-29');
  assert.equal(sunday.streak, 2);
});
