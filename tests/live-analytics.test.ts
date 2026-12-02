import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, type ReportQuery } from '../src/features/analytics/report.ts';

// Runs against a real backend: LIFETRACKER_SMOKE_URL=http://localhost:8080 npm test
const target = process.env.LIFETRACKER_SMOKE_URL;

test('real API: the server analytics report equals the one computed on the device', { skip: !target, timeout: 120_000 }, async () => {

const API = `${target}/api/v1`;
const stamp = Date.now();
const email = `parity-${stamp}@example.com`;
const password = 'Parity-check-123456';
let token = '';
async function call(path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(API + path, { method: init.method ?? 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

await call('/auth/register', { method: 'POST', body: { email, password, username: `parity_${stamp}`, displayName: 'Parity' } });
token = (await call('/auth/login', { method: 'POST', body: { email, password, deviceId: crypto.randomUUID(), deviceName: 'parity' } })).data.accessToken;
// The report is premium-only; the Development backend can grant premium without a store.
await call('/billing/dev/premium', { method: 'POST', body: { active: true } });
let ok = false;
try {
  const work = (await call('/categories', { method: 'POST', body: { data: { name: 'Work' } } })).data.id;
  const study = (await call('/categories', { method: 'POST', body: { data: { name: 'Study' } } })).data.id;
  // Deterministic pseudo-random entries over the last 70 days, some crossing midnight, some pomodoro, uneven seconds.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const now = Date.now();
  for (let i = 0; i < 60; i++) {
    const start = now - Math.floor(rnd() * 70 * 86_400_000) - 3_600_000;
    const length = Math.floor(rnd() * 5 * 3_600_000) + 61_000 + Math.floor(rnd() * 999);
    const end = Math.min(start + length, now - 1000);
    const tags = rnd() < 0.3 ? ['pomodoro'] : rnd() < 0.2 ? ['Deep'] : [];
    await call('/time-entries', { method: 'POST', body: { data: { startedAt: new Date(start).toISOString(), endedAt: new Date(end).toISOString(), activity: { categoryId: rnd() < 0.6 ? work : rnd() < 0.7 ? study : null, tags } } } });
  }
  for (let i = 0; i < 4; i++) {
    const start = now - (i * 9 + 1) * 86_400_000;
    await call('/pomodoro/sessions', { method: 'POST', body: { data: { startedAt: new Date(start).toISOString(), endedAt: new Date(start + 3_600_000).toISOString(), focusSeconds: 3000, breakSeconds: 300 + i, completedRounds: 2 - (i % 2), interruptedRounds: i % 2, focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, categoryId: work } } });
  }
  const entries = (await call('/time-entries?pageSize=100')).data.items;
  const sessions = (await call('/pomodoro/sessions?pageSize=100')).data.items.map((item: { data: unknown }) => item.data);
  assert.equal(entries.length, 60);
  const today = new Date().toISOString().slice(0, 10);
  const back = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const queries: ReportQuery[] = [
    { from: back(27), to: today, timeZone: 'Europe/Istanbul', weekStartsOn: 1 },
    { from: back(90), to: today, timeZone: 'America/New_York', weekStartsOn: 0 },
    { from: back(60), to: today, timeZone: 'Asia/Kolkata', weekStartsOn: 1, bucket: 'month' },
    { from: back(40), to: today, timeZone: 'Europe/Istanbul', weekStartsOn: 1, categoryIds: [work] },
    { from: back(40), to: today, timeZone: 'Europe/Istanbul', weekStartsOn: 1, tags: ['deep', 'POMODORO'] },
  ];
  for (const query of queries) {
    const params = new URLSearchParams({ from: query.from, to: query.to, timeZone: query.timeZone, weekStartsOn: String(query.weekStartsOn) });
    if (query.bucket) params.set('bucket', query.bucket);
    for (const id of query.categoryIds ?? []) params.append('categoryIds', id);
    for (const tag of query.tags ?? []) params.append('tags', tag);
    const server = (await call('/analytics/report?' + params)).data;
    const local = buildReport(entries, sessions, query, Date.now());
    assert.deepEqual(local, server, JSON.stringify(query));
    console.log('match', query.timeZone, query.from, '→', query.to, query.bucket ?? '', query.categoryIds ? 'category' : '', query.tags ? 'tags' : '',
      '| total', server.totals.seconds, 'entries', server.totals.entries, 'pomodoro', server.pomodoro.focusSeconds);
  }
  ok = true;
} finally {
  await call('/users/me', { method: 'DELETE', body: { password } }).then(() => console.log('test account deleted'), error => console.log('cleanup failed', error.message));
  assert.ok(ok);
}
});
