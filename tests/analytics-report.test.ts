import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketStart, buildReport, defaultBucket, type ReportEntry, type ReportQuery } from '../src/features/analytics/report.ts';
import { zonedTimeToInstant } from '../src/features/notifications/zone.ts';

const IST = 'Europe/Istanbul';
const at = (day: string, h: number, m = 0, zone = IST) => new Date(zonedTimeToInstant(day, h * 60 + m, zone)).toISOString();
let counter = 0;
const entry = (day: string, from: [number, number], to: [number, number], patch: Partial<ReportEntry['activity']> = {}, extra: Partial<ReportEntry> = {}): ReportEntry => {
  const startedAt = at(day, ...from);
  const endedAt = extra.endedAt ?? at(day, ...to);
  return {
    id: `e${++counter}`, startedAt, endedAt, durationSeconds: (Date.parse(endedAt) - Date.parse(startedAt)) / 1000,
    activity: { projectId: 'p1', categoryId: 'work', tags: [], ...patch }, ...extra,
  };
};
const query = (patch: Partial<ReportQuery> = {}): ReportQuery => ({ from: '2026-11-30', to: '2026-12-06', timeZone: IST, weekStartsOn: 1, ...patch });
// "Now": Friday 2026-12-04 20:00 Istanbul.
const NOW = zonedTimeToInstant('2026-12-04', 20 * 60, IST);

test('totals, previous period, trend and category comparison', () => {
  const entries = [
    entry('2026-11-30', [9, 0], [11, 0]), // Mon 2h work
    entry('2026-12-01', [14, 0], [15, 30], { categoryId: 'study' }), // Tue 1.5h study
    entry('2026-12-03', [23, 0], [23, 59], {}, { endedAt: at('2026-12-04', 1, 0) }), // Wed 23:00 → Thu 01:00, 2h
    entry('2026-11-24', [9, 0], [13, 0]), // previous week: 4h work
    entry('2026-11-25', [9, 0], [10, 0], { categoryId: 'sport' }), // previous week: 1h sport
  ];
  const report = buildReport(entries, [], query(), NOW);
  assert.equal(report.bucket, 'day');
  assert.equal(report.totals.seconds, 5.5 * 3600);
  assert.equal(report.totals.previousSeconds, 5 * 3600);
  assert.equal(report.totals.change, 0.1);
  assert.equal(report.totals.entries, 3);
  assert.equal(report.totals.activeDays, 4, 'the midnight-crossing entry makes Thursday active too');
  assert.equal(report.totals.averagePerDay, Math.round(5.5 * 3600 / 7));
  assert.deepEqual(report.trend.map(item => item.seconds), [7200, 5400, 0, 3600, 3600, 0, 0]);
  assert.deepEqual(report.trend.map(item => item.entries), [1, 1, 0, 1, 0, 0, 0]);
  assert.deepEqual(report.categories.map(item => [item.id, item.seconds, item.previousSeconds, item.change]), [
    ['work', 4 * 3600, 4 * 3600, 0], ['study', 5400, 0, null], ['sport', 0, 3600, -1],
  ]);
  assert.equal(report.categories[0].share, 0.7273);
  // Averages: first start / last end per active day; the midnight entry ends at 24:00 on Wed and starts at 00:00 on Thu.
  assert.equal(report.averages.averageStartMinute, Math.round((540 + 840 + 1380 + 0) / 4));
  assert.equal(report.averages.averageEndMinute, Math.round((660 + 930 + 1440 + 60) / 4));
  assert.equal(report.averages.perWeekday[1], 7200, 'one Monday in range');
  assert.equal(report.averages.averageEntrySeconds, Math.round((7200 + 5400 + 7200) / 3));
});

test('hourly matrix splits at local hours; parts of day and peaks', () => {
  const report = buildReport([entry('2026-12-01', [9, 30], [11, 15]), entry('2026-12-02', [22, 0], [23, 0])], [], query(), NOW);
  assert.equal(report.hourly.matrix[2][9], 1800);
  assert.equal(report.hourly.matrix[2][10], 3600);
  assert.equal(report.hourly.matrix[2][11], 900);
  assert.equal(report.hourly.matrix[3][22], 3600);
  assert.equal(report.hourly.peakHour, 10);
  assert.equal(report.hourly.peakWeekday, 2);
  assert.deepEqual(report.hourly.partsOfDay, { night: 0, morning: 6300, afternoon: 0, evening: 3600 });
});

test('paused entries spread their tracked time over the wall clock', () => {
  const paused = { ...entry('2026-12-01', [9, 0], [11, 0]), durationSeconds: 3600 };
  const report = buildReport([paused], [], query(), NOW);
  assert.equal(report.totals.seconds, 3600);
  assert.equal(report.hourly.matrix[2][9], 1800);
  assert.equal(report.hourly.matrix[2][10], 1800);
});

test('week and month buckets; default bucket by span', () => {
  assert.equal(bucketStart('2026-12-03', 'week', 1), '2026-11-30');
  assert.equal(bucketStart('2026-12-03', 'week', 0), '2026-11-29');
  assert.equal(bucketStart('2026-12-03', 'month', 1), '2026-12-01');
  assert.equal(defaultBucket(31), 'day');
  assert.equal(defaultBucket(32), 'week');
  assert.equal(defaultBucket(184), 'month');
  const report = buildReport([entry('2026-11-02', [9, 0], [10, 0]), entry('2026-11-29', [9, 0], [10, 0])], [], query({ from: '2026-11-01', to: '2026-11-30', bucket: 'week' }), NOW);
  assert.deepEqual(report.trend.map(item => item.start), ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  assert.deepEqual(report.trend.map(item => item.seconds), [0, 3600, 0, 0, 3600, 0]);
});

test('DST: a day in New York that is 23 hours long', () => {
  const NY = 'America/New_York';
  const sunday = { id: 'dst', startedAt: at('2027-03-14', 0, 0, NY), endedAt: at('2027-03-15', 0, 0, NY), durationSeconds: 23 * 3600, activity: {} };
  const report = buildReport([sunday], [], { from: '2027-03-14', to: '2027-03-14', timeZone: NY, weekStartsOn: 1 }, Date.parse('2027-03-20T12:00:00Z'));
  assert.equal(report.totals.seconds, 23 * 3600);
  assert.equal(report.hourly.byHour[2], 0, '02:00 does not exist that day');
  assert.equal(report.hourly.byHour[3], 3600);
  assert.equal(report.hourly.byHour.reduce((sum, value) => sum + value, 0), 23 * 3600);
});

test('records and streaks are all-time; current streak may end yesterday', () => {
  const entries = [
    entry('2026-11-01', [9, 0], [15, 0]), // best day 6h, a lonely day
    entry('2026-12-01', [9, 0], [10, 0]), entry('2026-12-02', [9, 0], [10, 0]), entry('2026-12-03', [9, 0], [10, 0]),
  ];
  const report = buildReport(entries, [], query(), NOW);
  assert.deepEqual(report.records.bestDay, { date: '2026-11-01', seconds: 6 * 3600 });
  assert.deepEqual(report.records.bestWeek, { start: '2026-10-26', seconds: 6 * 3600 });
  assert.deepEqual(report.records.bestMonth, { start: '2026-11-01', seconds: 6 * 3600 });
  assert.equal(report.records.longestStreakDays, 3);
  assert.equal(report.records.currentStreakDays, 3, 'Friday has nothing yet; the run ending Thursday still counts');
  assert.equal(report.records.longestEntry?.seconds, 6 * 3600);
  assert.equal(report.records.firstEntryDate, '2026-11-01');
  assert.equal(report.records.totalEntries, 4);
  assert.equal(buildReport(entries, [], query(), NOW + 2 * 86_400_000).records.currentStreakDays, 0);
});

test('pomodoro statistics from tagged entries and finished sessions', () => {
  const focus = (day: string, h: number) => entry(day, [h, 0], [h, 25], { tags: ['Pomodoro'] });
  const entries = [focus('2026-12-01', 9), focus('2026-12-01', 10), focus('2026-12-02', 9), entry('2026-12-02', [14, 0], [15, 0])];
  const sessions = [
    { startedAt: at('2026-12-01', 9, 0), focusSeconds: 3000, breakSeconds: 300, completedRounds: 2, interruptedRounds: 0, projectId: 'p1', categoryId: 'work' },
    { startedAt: at('2026-12-02', 9, 0), focusSeconds: 1500, breakSeconds: 0, completedRounds: 0, interruptedRounds: 1, projectId: 'p1', categoryId: 'work' },
    { startedAt: at('2026-11-20', 9, 0), focusSeconds: 1500, breakSeconds: 0, completedRounds: 1, interruptedRounds: 0, projectId: 'p1', categoryId: 'work' },
  ];
  const { pomodoro } = buildReport(entries, sessions, query(), NOW);
  assert.equal(pomodoro.sessions, 2);
  assert.equal(pomodoro.completedRounds, 2);
  assert.equal(pomodoro.interruptedRounds, 1);
  assert.equal(pomodoro.completionRate, 0.6667);
  assert.equal(pomodoro.focusSeconds, 3 * 1500);
  assert.equal(pomodoro.breakSeconds, 300);
  assert.equal(pomodoro.averageSessionFocusSeconds, 2250);
  assert.equal(pomodoro.averageRoundsPerSession, 1);
  assert.equal(pomodoro.activeDays, 2);
  assert.equal(pomodoro.longestStreakDays, 2);
  assert.deepEqual(pomodoro.bestDay, { date: '2026-12-01', seconds: 3000 });
  assert.equal(pomodoro.byHour[9], 3000);
  assert.equal(pomodoro.shareOfTotal, Number((4500 / (4500 + 3600)).toFixed(4)));
});

test('filters by project, category and tag (any, case-insensitive)', () => {
  const entries = [
    entry('2026-12-01', [9, 0], [10, 0], { projectId: 'a', categoryId: 'x', tags: ['Deep'] }),
    entry('2026-12-01', [10, 0], [11, 0], { projectId: 'b', categoryId: 'x' }),
    entry('2026-12-01', [11, 0], [12, 0], { projectId: 'a', categoryId: 'y' }),
  ];
  assert.equal(buildReport(entries, [], query({ projectIds: ['a'] }), NOW).totals.seconds, 7200);
  assert.equal(buildReport(entries, [], query({ projectIds: ['a'], categoryIds: ['x'] }), NOW).totals.seconds, 3600);
  assert.equal(buildReport(entries, [], query({ tags: ['deep'] }), NOW).totals.seconds, 3600);
  assert.equal(buildReport(entries, [], query({ tags: ['deep'] }), NOW).records.totalEntries, 1, 'records honour filters too');
});
