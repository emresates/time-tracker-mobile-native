import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breakdown, change, hourlyMatrix, overlapSeconds, totalIn } from '../src/features/analytics/metrics.ts';
import { csvCell, toCsv } from '../src/features/export/csv.ts';
import { clipToDay, placeBlocks, snapMinutes } from '../src/features/planner/layout.ts';
import { flattenTasks } from '../src/features/tasks/tree.ts';
import type { Task, TimeEntry } from '../src/services/api/contracts.ts';
import { ApiError, apiBaseUrl, request } from '../src/services/api/http.ts';

const entry = (startedAt: string, endedAt: string, durationSeconds: number, projectId: string | null = 'p'): TimeEntry => ({
  id: startedAt, version: 1, activity: { projectId }, source: 'Timer', durationSeconds, startedAt, endedAt,
  createdAt: endedAt, updatedAt: endedAt,
});

test('time spanning midnight is apportioned to each day without double counting', () => {
  const e = entry('2026-11-30T23:30:00Z', '2026-12-01T00:30:00Z', 1800);
  const midnight = new Date('2026-12-01T00:00:00Z');
  assert.equal(totalIn([e], new Date('2026-11-30T00:00:00Z'), midnight), 900);
  assert.equal(totalIn([e], midnight, new Date('2026-12-02T00:00:00Z')), 900);
});

test('paused time is excluded by spreading tracked seconds over the wall-clock interval', () => {
  // 2 h wall clock, 1 h tracked (1 h paused): each half of the interval carries 30 min.
  const e = entry('2026-12-01T10:00:00Z', '2026-12-01T12:00:00Z', 3600);
  assert.equal(overlapSeconds(e, Date.parse('2026-12-01T10:00:00Z'), Date.parse('2026-12-01T11:00:00Z')), 1800);
});

test('backend timestamps with 7 fractional digits and offsets parse correctly', () => {
  const e = entry('2026-12-01T10:00:00.1234567+00:00', '2026-12-01T11:00:00.1234567+00:00', 3600);
  assert.equal(Math.round(totalIn([e], new Date('2026-12-01T00:00:00Z'), new Date('2026-12-02T00:00:00Z'))), 3600);
});

test('breakdown groups and sorts, keeping unassigned time as null', () => {
  const day = [new Date('2026-12-01T00:00:00Z'), new Date('2026-12-02T00:00:00Z')] as const;
  const parts = breakdown([
    entry('2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z', 3600, 'a'),
    entry('2026-12-01T09:00:00Z', '2026-12-01T11:00:00Z', 7200, 'b'),
    entry('2026-12-01T12:00:00Z', '2026-12-01T12:30:00Z', 1800, null),
  ], day[0], day[1], item => item.activity.projectId ?? null);
  assert.deepEqual(parts.map(part => part.key), ['b', 'a', null]);
});

test('hourly matrix splits an entry across hour boundaries', () => {
  const start = new Date(2026, 11, 1, 9, 30);
  const end = new Date(2026, 11, 1, 10, 30);
  const matrix = hourlyMatrix([entry(start.toISOString(), end.toISOString(), 3600)], new Date(2026, 11, 1), new Date(2026, 11, 2));
  assert.equal(matrix[start.getDay()][9], 1800);
  assert.equal(matrix[start.getDay()][10], 1800);
});

test('period change has no baseline when the previous period is empty', () => {
  assert.equal(change(100, 0), null);
  assert.equal(change(150, 100), 0.5);
});

test('overlapping planner blocks get side-by-side columns; separate clusters reset', () => {
  const placed = placeBlocks([
    { id: 'a', start: 60, end: 120 }, { id: 'b', start: 90, end: 150 }, { id: 'c', start: 100, end: 110 }, { id: 'd', start: 200, end: 230 },
  ]);
  const byId = Object.fromEntries(placed.map(block => [block.id, block]));
  assert.equal(byId.a.columns, 3);
  assert.notEqual(byId.a.column, byId.b.column);
  assert.equal(byId.d.columns, 1);
  assert.equal(byId.d.column, 0);
});

test('blocks crossing midnight are clipped to each day', () => {
  const day = Date.parse('2026-12-01T00:00:00Z');
  const next = day + 86_400_000;
  const clip = clipToDay(next - 30 * 60_000, next + 60 * 60_000, day, next);
  assert.deepEqual(clip, { startMinute: 1410, endMinute: 1440, continuesBefore: false, continuesAfter: true });
  assert.equal(snapMinutes(52), 45);
  assert.equal(snapMinutes(53), 60);
});

test('nested tasks flatten depth-first in sort order, orphans at the root', () => {
  const task = (id: string, parentTaskId: string | null, sortOrder: number): Task => ({
    id, version: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', completedAt: null, data: { title: id, projectId: 'p', parentTaskId, sortOrder },
  });
  const nodes = flattenTasks([task('b', null, 1), task('a', null, 0), task('a2', 'a', 1), task('a1', 'a', 0), task('orphan', 'gone', 5)]);
  assert.deepEqual(nodes.map(node => `${node.task.id}:${node.depth}`), ['a:0', 'a1:1', 'a2:1', 'b:0', 'orphan:0']);
});

test('CSV escapes quotes, separators and spreadsheet formulas', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('  =1+1'), "'  =1+1");
  assert.equal(csvCell('＝HYPERLINK(1)'), "'＝HYPERLINK(1)");
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell(['x', 'y']), 'x; y');
  assert.equal(csvCell([{ date: '2026-12-09' }]), '"[{""date"":""2026-12-09""}]"');
  assert.equal(toCsv(['h'], [[null], [1]]), 'h\r\n\r\n1\r\n');
});

test('API base URL keeps the version prefix and restricts plain HTTP to development', () => {
  assert.equal(apiBaseUrl('https://api.example.com/'), 'https://api.example.com/api/v1');
  assert.equal(apiBaseUrl('https://api.example.com/gateway/api/v1/'), 'https://api.example.com/gateway/api/v1');
  assert.throws(() => apiBaseUrl('https://github.com/emresates/time-tracker-backend'));
  assert.throws(() => apiBaseUrl('http://localhost:8080'));
  assert.throws(() => apiBaseUrl('https://user:pass@example.com'));
  assert.equal(apiBaseUrl('http://10.0.2.2:8080', true), 'http://10.0.2.2:8080/api/v1');
});

test('HTTP client maps problem details, transport failures and retries only GET', async () => {
  let calls = 0;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    calls += 1;
    if (init?.method === 'POST') throw new TypeError('offline');
    if (calls === 1) throw new TypeError('offline');
    return new Response(JSON.stringify({ status: 409, detail: 'x', errorCode: 'version_conflict' }), { status: 409 });
  }) as typeof fetch;
  await assert.rejects(request('https://api.test/api/v1', '/x', { retries: 1 }),
    (error: unknown) => error instanceof ApiError && error.code === 'version_conflict' && error.status === 409 && !error.transient);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(request('https://api.test/api/v1', '/x', { method: 'POST', body: {} }),
    (error: unknown) => error instanceof ApiError && error.kind === 'network' && error.transient);
  assert.equal(calls, 1, 'mutations are never retried automatically');
});

test('development API URL: localhost is mapped for Android emulators and physical devices only', async () => {
  const { resolveDevelopmentUrl } = await import('../src/services/api/session.ts');
  const url = 'http://localhost:8080';
  assert.equal(resolveDevelopmentUrl(url, { isDevice: false, os: 'ios' }), url);
  assert.equal(resolveDevelopmentUrl(url, { isDevice: false, os: 'android' }), 'http://10.0.2.2:8080/');
  assert.equal(resolveDevelopmentUrl(url, { isDevice: true, os: 'ios', metroHost: '192.168.5.27' }), 'http://192.168.5.27:8080/');
  assert.equal(resolveDevelopmentUrl('https://api.example.com', { isDevice: true, os: 'ios', metroHost: '192.168.5.27' }), 'https://api.example.com');
});
