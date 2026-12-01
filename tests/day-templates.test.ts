import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { blocksOfDay, blocksToAdd, templateName, type DayBlock } from '../src/features/planner/dayTemplates.ts';
import {
  addPlannerBlocks, deletePlannerBlocks, listPlannerItems, savePlannerItem, setPlannerCompleted, type PlannerItem,
} from '../src/features/planner/repository.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

const monday = '2026-12-07';
const tuesday = '2026-12-08';
const block = { title: 'Spor', notes: null, date: monday, startMinute: 18 * 60, durationMinutes: 60, color: 'green', projectId: null, categoryId: null };

const item = (overrides: Partial<PlannerItem>): PlannerItem => ({
  id: overrides.title ?? 'x', title: 'x', notes: null, date: monday, startMinute: 0, durationMinutes: 30, color: null,
  projectId: null, categoryId: null, completed: false, seriesId: null, rule: null, ...overrides,
});
const plain = (overrides: Partial<DayBlock>): DayBlock => ({
  title: 'x', notes: null, startMinute: 0, durationMinutes: 30, color: null, projectId: null, categoryId: null, ...overrides,
});

let api: FakeApi;

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'kv', 'planner_items', 'planner_series', 'planner_exceptions']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await clearSession();
  api.install();
  const tokens = api.issueTokens();
  useSession.setState({ status: 'signedIn', tokens, ownerId: ownerFromToken(tokens.accessToken)!, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
});

test('copying a day keeps only blocks starting that day, in time order, without completion or recurrence', () => {
  const items = [
    item({ title: 'Late', date: '2026-12-06', startMinute: 23 * 60, durationMinutes: 120 }), // previous day, crosses midnight
    item({ title: 'Read', startMinute: 21 * 60, completed: true }),
    item({ title: 'Run', startMinute: 7 * 60, seriesId: 's1', rule: { freq: 'daily', interval: 1 } }),
  ];
  const blocks = blocksOfDay(items, monday);
  assert.deepEqual(blocks.map(b => b.title), ['Run', 'Read']);
  assert.ok(blocks.every(b => !('completed' in b) && !('seriesId' in b) && !('date' in b)));
});

test('pasting skips blocks already on the target day (case-insensitive title, same time and length) and repeats', () => {
  const source = [plain({ title: 'Run', startMinute: 420 }), plain({ title: 'Read', startMinute: 1260 }), plain({ title: 'Read', startMinute: 1260 })];
  const existing = [item({ title: ' run ', date: tuesday, startMinute: 420 }), item({ title: 'Read', date: monday, startMinute: 1260 })];
  assert.deepEqual(blocksToAdd(source, existing, tuesday).map(b => b.title), ['Read']);
  // A different length is a different block.
  assert.equal(blocksToAdd([plain({ title: 'Run', startMinute: 420, durationMinutes: 45 })], existing, tuesday).length, 1);
});

test('template names are trimmed and made unique', () => {
  assert.equal(templateName('  Work   day ', []), 'Work day');
  assert.equal(templateName('Work day', ['work day']), 'Work day (2)');
  assert.equal(templateName('Work day', ['Work day', 'Work day (2)']), 'Work day (3)');
  assert.ok(templateName('x'.repeat(80), ['x'.repeat(60)]).length <= 60);
});

test('pasting a day creates one-off blocks that sync, a repeated paste adds nothing, and undo removes them', async () => {
  await savePlannerItem(block, { freq: 'weekly', interval: 1, byWeekday: [1] });
  await savePlannerItem({ ...block, title: 'Kitap', startMinute: 22 * 60, durationMinutes: 30 }, null);
  const day = await listPlannerItems(monday, monday);
  await setPlannerCompleted(day.find(i => i.title === 'Kitap')!, true);

  const copied = blocksOfDay(await listPlannerItems(monday, monday), monday);
  const ids = await addPlannerBlocks(tuesday, blocksToAdd(copied, await listPlannerItems(tuesday, tuesday), tuesday));
  assert.equal(ids.length, 2);
  let target = await listPlannerItems(tuesday, tuesday);
  assert.deepEqual(target.map(i => [i.title, i.startMinute, i.completed, i.seriesId]), [['Spor', 1080, false, null], ['Kitap', 1320, false, null]]);
  assert.equal(blocksToAdd(copied, target, tuesday).length, 0);

  // On the next Monday the series already supplies "Spor", so only "Kitap" is added.
  const nextMonday = '2026-12-14';
  assert.deepEqual(blocksToAdd(copied, await listPlannerItems(nextMonday, nextMonday), nextMonday).map(b => b.title), ['Kitap']);

  await synchronize({ force: true });
  const pushed = (api.pushRequests.flat() as { entityType: string; payload: Record<string, unknown> }[])
    .filter(m => m.entityType === 'PlannerItem' && m.payload.date === tuesday);
  assert.equal(pushed.length, 2);

  await deletePlannerBlocks([...ids, 'missing-id']);
  target = await listPlannerItems(tuesday, tuesday);
  assert.equal(target.length, 0);
  assert.equal((await listPlannerItems(monday, monday)).length, 2);
});

test('templates sync through the queue, arrive on another device, drop missing links and are deleted everywhere', async () => {
  const { saveDayTemplate, listDayTemplates, deleteDayTemplate } = await import('../src/features/planner/dayTemplates.ts');
  const saved = await saveDayTemplate('  İş günü ', [
    plain({ title: 'Spor', startMinute: 420, durationMinutes: 60, projectId: 'gone-project' }),
    plain({ title: 'Kitap', startMinute: 1320 }),
  ]);
  assert.equal(saved.name, 'İş günü');
  assert.equal((await saveDayTemplate('İş günü', [plain({ title: 'x' })])).name, 'İş günü (2)');
  await synchronize({ force: true });

  const pushed = (api.pushRequests.flat() as { entityType: string; entityId: string; payload: { name: string; blocks: DayBlock[] } }[])
    .filter(m => m.entityType === 'DayTemplate');
  assert.equal(pushed.length, 2);
  const first = pushed.find(m => m.entityId === saved.id)!.payload;
  assert.deepEqual(first.blocks.map(b => [b.title, b.startMinute, b.projectId]), [['Spor', 420, null], ['Kitap', 1320, null]]);
  assert.equal(useSync.getState().pending, 0);

  // Another device (empty database, same account) receives both through pull.
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
  await synchronize({ force: true });
  assert.deepEqual((await listDayTemplates()).map(t => t.name).sort(), ['İş günü', 'İş günü (2)']);

  await deleteDayTemplate(saved.id);
  await synchronize({ force: true });
  assert.deepEqual((await listDayTemplates()).map(t => t.name), ['İş günü (2)']);
  assert.ok((api.pushRequests.flat() as { entityType: string; operation: string }[]).some(m => m.entityType === 'DayTemplate' && m.operation === 'Delete'));
});

test('templates saved on the device before the template API are uploaded once and removed from the old store', async () => {
  const { listDayTemplates } = await import('../src/features/planner/dayTemplates.ts');
  const { kvGet, kvSetJson, userKey } = await import('../src/services/database/db.ts');
  const owner = useSession.getState().ownerId!;
  await kvSetJson(userKey(owner, 'dayTemplates'), { version: 1, templates: [
    { name: 'Eski', blocks: [plain({ title: 'Yürüyüş', startMinute: 480 })], createdAt: '2026-12-01T10:00:00.000Z' },
  ] });
  assert.deepEqual((await listDayTemplates()).map(t => [t.name, t.blocks.length]), [['Eski', 1]]);
  assert.equal(await kvGet(userKey(owner, 'dayTemplates')), null);
  await synchronize({ force: true });
  assert.equal((api.pushRequests.flat() as { entityType: string }[]).filter(m => m.entityType === 'DayTemplate').length, 1);
  assert.equal((await listDayTemplates()).length, 1);
});
