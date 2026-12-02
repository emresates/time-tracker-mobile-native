import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { TimeEntry } from '../src/services/api/contracts.ts';
import { canMerge, mergeCandidates, planMerge, planSplit, splitBounds } from '../src/features/time-tracking/splitMerge.ts';
import { mergeTimeEntries, saveTimeEntry, splitTimeEntry } from '../src/features/data/service.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { listEntities } from '../src/services/database/entities.ts';
import { synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

const H = 3_600_000;
const T0 = Date.parse('2026-12-01T09:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const entry = (id: string, from: number, to: number, patch: Partial<TimeEntry> = {}): TimeEntry => ({
  id, version: 1, createdAt: iso(to), updatedAt: iso(to), startedAt: iso(from), endedAt: iso(to), durationSeconds: (to - from) / 1000,
  source: 'Timer', activity: { projectId: 'p', projectTaskId: null, categoryId: 'work', description: 'Yazılım', tags: ['a'] }, ...patch,
});

test('split: 3 h of “Yazılım” becomes 2 h Yazılım + 1 h Toplantı; a paused entry keeps its total', () => {
  const original = entry('e1', T0, T0 + 3 * H);
  const meeting = { categoryId: 'meetings', description: 'Toplantı' };
  const { first, second } = planSplit(original, T0 + 2 * H, meeting, 'e2', iso(T0 + 4 * H));
  assert.equal(first.view.id, 'e1');
  assert.equal(first.view.source, 'Timer', 'the first part stays the timer entry, only narrowed');
  assert.equal(first.input.endedAt, iso(T0 + 2 * H));
  assert.equal(first.input.durationSeconds, 2 * 3600);
  assert.equal(second.view.source, 'Manual');
  assert.equal(second.input.startedAt, iso(T0 + 2 * H));
  assert.equal(second.input.durationSeconds, 3600);
  assert.equal(second.view.activity.description, 'Toplantı');
  // 3 h wall clock with 1 h of pauses: 2 h tracked, shared 2:1 → 80 min + 40 min.
  const paused = planSplit({ ...original, durationSeconds: 2 * 3600 }, T0 + 2 * H, meeting, 'e3', iso(T0));
  assert.equal(paused.first.view.durationSeconds + paused.second.view.durationSeconds, 2 * 3600);
  assert.equal(paused.first.view.durationSeconds, 80 * 60);
  // Each part keeps at least a minute.
  assert.deepEqual(splitBounds(original), { min: T0 + 60_000, max: T0 + 3 * H - 60_000 });
  assert.throws(() => planSplit(original, T0 + 30_000, meeting, 'x', iso(T0)), /split_out_of_range/);
  assert.equal(splitBounds(entry('short', T0, T0 + 90_000)), null);
});

test('merge: same activity, no overlap, gaps up to 4 h; the gap does not count', () => {
  const a = entry('a', T0, T0 + H);
  const b = entry('b', T0 + 2 * H, T0 + 3 * H, { source: 'Manual', activity: { ...a.activity, tags: ['b'], description: ' yazılım ' } });
  const far = entry('far', T0 + 8 * H, T0 + 9 * H);
  const other = entry('other', T0 + H, T0 + 2 * H, { activity: { ...a.activity, categoryId: 'study' } });
  const overlapping = entry('over', T0 + 30 * 60_000, T0 + 90 * 60_000);
  assert.equal(canMerge([a, b]), true, 'description compared case- and space-insensitively');
  assert.equal(canMerge([a, far]), false, '7 h apart');
  assert.equal(canMerge([a, other]), false, 'another category');
  assert.equal(canMerge([a, overlapping]), false, 'overlapping entries would count twice');
  assert.deepEqual(mergeCandidates(a, [b, far, other, overlapping, a]).map(item => item.id), ['b']);
  const merged = planMerge([b, a], 'm', iso(T0 + 4 * H));
  assert.equal(merged.input.startedAt, iso(T0));
  assert.equal(merged.input.endedAt, iso(T0 + 3 * H));
  assert.equal(merged.input.durationSeconds, 2 * 3600, 'the 1 h gap is not tracked');
  assert.deepEqual(merged.view.activity.tags, ['a', 'b']);
  assert.equal(merged.view.activity.description, 'Yazılım');
  assert.deepEqual(merged.removed, ['a', 'b']);
});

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
});

test('split and merge sync with explicit durations, and later edits keep the merged duration', async () => {
  const activity = { projectId: null, projectTaskId: null, categoryId: null, description: 'Yazılım', tags: [] };
  const id = await saveTimeEntry({ startedAt: iso(T0), endedAt: iso(T0 + 3 * H), activity });
  await synchronize({ force: true });
  const [created] = await listEntities(owner, 'TimeEntry');
  const secondId = await splitTimeEntry(created, T0 + 2 * H, { ...activity, description: 'Toplantı' });
  await synchronize({ force: true });
  const byId = (key: string) => [...api.rows.values()].find(row => row.id === key)!.view as unknown as TimeEntry;
  assert.equal(byId(id).durationSeconds, 2 * 3600);
  assert.equal(byId(secondId).durationSeconds, 3600);
  assert.equal(useSync.getState().pending, 0);

  // Merge two "Yazılım" entries an hour apart.
  const laterId = await saveTimeEntry({ startedAt: iso(T0 + 4 * H), endedAt: iso(T0 + 5 * H), activity });
  await synchronize({ force: true });
  const entries = await listEntities(owner, 'TimeEntry');
  const mergedId = await mergeTimeEntries(entries.filter(item => item.id === id || item.id === laterId));
  await synchronize({ force: true });
  const live = [...api.rows.values()].filter(row => row.type === 'TimeEntry' && !row.deleted).map(row => row.id).sort();
  assert.deepEqual(live, [mergedId, secondId].sort());
  assert.equal(byId(mergedId).durationSeconds, 3 * 3600, '2 h + 1 h, the 2 h gap is not counted');

  // Editing only the description must not stretch the merged entry over its gaps.
  const merged = (await listEntities(owner, 'TimeEntry')).find(item => item.id === mergedId)!;
  await saveTimeEntry({ startedAt: merged.startedAt, endedAt: merged.endedAt, activity: { ...merged.activity, description: 'Backend' } }, merged);
  await synchronize({ force: true });
  assert.equal(byId(mergedId).durationSeconds, 3 * 3600);
  assert.equal(byId(mergedId).activity.description, 'Backend');
});
