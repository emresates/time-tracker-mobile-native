import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { occurrenceDates, presetOf, presetRule, splitRule, weekdayOfKey } from '../src/features/planner/recurrence.ts';
import { clearSession, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';

// 2026-12-07 is a Monday.
const monday = '2026-12-07';
const window = (start: string, end: string, rule: Parameters<typeof occurrenceDates>[1], from = start) => occurrenceDates(start, rule, from, end);

test('examples: Mon/Wed/Fri, weekdays, every day, every other day, every Monday', () => {
  assert.equal(weekdayOfKey(monday), 1);
  assert.deepEqual(window(monday, '2026-12-20', { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] }),
    ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18']);
  assert.deepEqual(window(monday, '2026-12-14', presetRule('weekdays', monday)),
    ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']);
  assert.equal(window(monday, '2026-12-13', presetRule('daily', monday)).length, 7);
  assert.deepEqual(window(monday, '2026-12-14', { freq: 'daily', interval: 2 }), ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-13']);
  assert.deepEqual(window(monday, '2026-12-28', presetRule('weekly', monday)), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
});

test('weekly rules never produce dates before the start, and intervals count whole weeks', () => {
  // Start on a Wednesday with Mon/Wed: the Monday of the first week is skipped.
  assert.deepEqual(window('2026-12-09', '2026-12-21', { freq: 'weekly', interval: 1, byWeekday: [1, 3] }), ['2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21']);
  assert.deepEqual(window(monday, '2027-01-05', { freq: 'weekly', interval: 2, byWeekday: [1] }), ['2026-12-07', '2026-12-21', '2027-01-04']);
});

test('end conditions: until is inclusive, count is counted from the start even for later windows', () => {
  assert.deepEqual(window(monday, '2027-01-31', { freq: 'daily', interval: 1, until: '2026-12-09' }), ['2026-12-07', '2026-12-08', '2026-12-09']);
  const counted = { freq: 'weekly' as const, interval: 1, byWeekday: [1, 3, 5], count: 4 };
  assert.deepEqual(window(monday, '2027-01-31', counted), ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14']);
  assert.deepEqual(occurrenceDates(monday, counted, '2026-12-12', '2027-01-31'), ['2026-12-14'], 'window after start still honours COUNT');
});

test('monthly skips months without the day; yearly 29 February only in leap years', () => {
  assert.deepEqual(window('2026-01-31', '2026-06-30', { freq: 'monthly', interval: 1 }), ['2026-01-31', '2026-03-31', '2026-05-31']);
  assert.deepEqual(window('2024-02-29', '2032-12-31', { freq: 'yearly', interval: 1 }), ['2024-02-29', '2028-02-29', '2032-02-29']);
});

test('crossing a DST change keeps calendar days intact (day keys, not hours)', () => {
  // Europe/US DST transitions happen in late March / late October; days must not be skipped or doubled.
  const days = window('2027-03-25', '2027-04-02', { freq: 'daily', interval: 1 });
  assert.equal(days.length, 9);
  assert.equal(new Set(days).size, 9);
});

test('presets round-trip and split keeps the total count', () => {
  for (const preset of ['daily', 'weekdays', 'weekends', 'weekly', 'monthly', 'yearly'] as const) {
    assert.equal(presetOf(presetRule(preset, monday)), preset);
  }
  const rule = { freq: 'daily' as const, interval: 1, count: 10 };
  const { head, tail } = splitRule(monday, rule, '2026-12-10');
  assert.equal(window(monday, '2027-12-31', head).length + window('2026-12-10', '2027-12-31', tail).length, 10);
  const open = splitRule(monday, { freq: 'daily', interval: 1 }, '2026-12-10');
  assert.equal(open.head.until, '2026-12-09');
});

// --- Repository: series, per-date exceptions and edit scopes -------------------------------------------------------

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['planner_items', 'planner_series', 'planner_exceptions', 'entities', 'mutations']) await db.runAsync(`DELETE FROM ${table}`);
  await clearSession();
  useSession.setState({ status: 'signedIn', ownerId: randomUUID(), tokens: null });
});

const base = { title: 'Spor', notes: null, date: monday, startMinute: 18 * 60, durationMinutes: 60, color: 'green', projectId: null, categoryId: null };

test('a series shows on future days; "only this" edits, completes and skips single dates', async () => {
  const { listPlannerItems, savePlannerItem, setPlannerCompleted, movePlannerItem, deletePlannerItem } = await import('../src/features/planner/repository.ts');
  await savePlannerItem(base, { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] });
  let items = await listPlannerItems('2026-12-07', '2026-12-13');
  assert.deepEqual(items.map(item => item.date), ['2026-12-07', '2026-12-09', '2026-12-11']);
  assert.ok(items.every(item => item.seriesId && item.startMinute === 1080));

  await setPlannerCompleted(items[0], true);
  await movePlannerItem(items[1], 19 * 60, 90);
  await savePlannerItem({ ...base, title: 'Spor (salon kapalı)' }, items[2].rule, items[2], 'this');
  items = await listPlannerItems('2026-12-07', '2026-12-13');
  assert.equal(items[0].completed, true);
  assert.equal(items[1].startMinute, 1140);
  assert.equal(items[1].durationMinutes, 90);
  assert.equal(items[2].title, 'Spor (salon kapalı)');
  assert.equal((await listPlannerItems('2026-12-14', '2026-12-14'))[0].startMinute, 1080, 'other dates unchanged');

  await deletePlannerItem(items[1], 'this');
  assert.deepEqual((await listPlannerItems('2026-12-07', '2026-12-13')).map(item => item.date), ['2026-12-07', '2026-12-11']);
});

test('"this and following" splits the series; "all" changes every date; removing the rule leaves one block', async () => {
  const { listPlannerItems, savePlannerItem, deletePlannerItem } = await import('../src/features/planner/repository.ts');
  await savePlannerItem({ ...base, title: 'İngilizce', startMinute: 20 * 60 }, { freq: 'daily', interval: 2 });
  let items = await listPlannerItems('2026-12-07', '2026-12-17');
  assert.equal(items.length, 6);

  await savePlannerItem({ ...base, title: 'İngilizce', startMinute: 21 * 60 }, items[3].rule, items[3], 'following');
  items = await listPlannerItems('2026-12-07', '2026-12-17');
  assert.deepEqual(items.map(item => item.startMinute), [1200, 1200, 1200, 1260, 1260, 1260]);
  assert.notEqual(items[0].seriesId, items[3].seriesId);

  await savePlannerItem({ ...base, title: 'English', startMinute: 20 * 60 }, items[0].rule, items[0], 'all');
  items = await listPlannerItems('2026-12-07', '2026-12-17');
  assert.deepEqual(items.map(item => item.title), ['English', 'English', 'English', 'İngilizce', 'İngilizce', 'İngilizce']);

  await deletePlannerItem(items[4], 'following');
  assert.equal((await listPlannerItems('2026-12-07', '2027-12-31')).length, 4);

  await savePlannerItem({ ...base, title: 'Once' }, null, items[0], 'all');
  const rest = await listPlannerItems('2026-12-07', '2027-12-31');
  assert.ok(rest.some(item => item.title === 'Once' && !item.seriesId));
  assert.ok(!rest.some(item => item.title === 'English'));
});

test('turning a single block into a series keeps its date as the start', async () => {
  const { getPlannerItem, listPlannerItems, savePlannerItem } = await import('../src/features/planner/repository.ts');
  const id = await savePlannerItem({ ...base, title: 'Toplantı', startMinute: 600 }, null);
  const single = (await getPlannerItem(id))!;
  await savePlannerItem({ ...base, title: 'Toplantı', startMinute: 600 }, { freq: 'weekly', interval: 1, byWeekday: [1] }, single);
  const items = await listPlannerItems('2026-12-07', '2026-12-28');
  assert.deepEqual(items.map(item => item.date), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  assert.equal(await getPlannerItem(id), null, 'the single row was replaced by the series');
});
