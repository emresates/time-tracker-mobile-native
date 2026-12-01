import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { backupDocument, collectExport } from '../src/features/export/backup.ts';
import { ImportFileError, importBackup, parseBackup, summarizeBackup } from '../src/features/export/importer.ts';
import { saveCategory, saveProject, saveTask, saveTimeEntry } from '../src/features/data/service.ts';
import { listDayTemplates, saveDayTemplate } from '../src/features/planner/dayTemplates.ts';
import { listPlannerItems, savePlannerItem, setPlannerCompleted } from '../src/features/planner/repository.ts';
import type { Category, Project, Task, TimeEntry } from '../src/services/api/contracts.ts';
import { clearSession, ownerFromToken, useSession } from '../src/services/api/session.ts';
import { getDatabase } from '../src/services/database/db.ts';
import { listEntities } from '../src/services/database/entities.ts';
import { listSyncIssues, synchronize, useSync } from '../src/services/sync/engine.ts';
import { FakeApi } from './support/fake-api.ts';

const monday = '2026-12-07';
let api: FakeApi;

async function signIn(server: FakeApi) {
  await clearSession();
  server.install();
  const tokens = server.issueTokens();
  useSession.setState({ status: 'signedIn', tokens, ownerId: ownerFromToken(tokens.accessToken)!, expired: false });
  useSync.setState({ failures: 0, nextRetryAt: 0, lastError: null });
}

beforeEach(async () => {
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state', 'kv', 'planner_items', 'planner_series', 'planner_exceptions']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await signIn(api);
});

/** An account with linked records of every kind, including archived ones; returns its JSON export. */
async function exportedAccount() {
  const work = await saveCategory({ name: 'İş' });
  const old = await saveCategory({ name: 'Eski', parentCategoryId: work, isArchived: true });
  const project = await saveProject({ name: 'Arşiv projesi', categoryId: old, status: 'Archived' });
  const task = await saveTask({ title: 'Ana görev', projectId: project, status: 'Completed' });
  await saveTask({ title: 'Alt görev', projectId: project, parentTaskId: task });
  await saveTimeEntry({ startedAt: '2026-11-30T09:00:00.000Z', endedAt: '2026-11-30T10:30:00.000Z', activity: { projectId: project, projectTaskId: task, categoryId: old, description: 'Rapor', tags: ['derin'] } });
  await savePlannerItem({ title: 'Kitap', notes: null, date: monday, startMinute: 1320, durationMinutes: 30, color: null, projectId: project, categoryId: null }, null);
  await savePlannerItem({ title: 'Spor', notes: null, date: monday, startMinute: 1080, durationMinutes: 60, color: 'green', projectId: null, categoryId: work }, { freq: 'weekly', interval: 1, byWeekday: [1, 3] });
  await setPlannerCompleted((await listPlannerItems('2026-12-09', '2026-12-09')).find(item => item.title === 'Spor')!, true);
  await saveDayTemplate('Hafta içi', [{ title: 'Odak', notes: null, startMinute: 540, durationMinutes: 90, color: null, projectId: project, categoryId: null }]);
  const owner = useSession.getState().ownerId!;
  return JSON.stringify(backupDocument(await collectExport(owner, { scope: 'all' })));
}

test('a JSON export restores into another account with new ids, every link rewritten and archived records archived last', async () => {
  const file = await exportedAccount();
  const backup = parseBackup(file);
  assert.deepEqual(summarizeBackup(backup), { categories: 2, projects: 1, tasks: 2, timeEntries: 1, planner: 1, plannerSeries: 1, dayTemplates: 1 });
  const originalProject = (backup.projects[0] as { id: string }).id;

  // Another account, on its own server.
  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await signIn(api);
  const owner = useSession.getState().ownerId!;
  const progress: number[] = [];
  const result = await importBackup(backup, { onProgress: value => progress.push(value) });
  assert.equal(result.cancelled, false);
  assert.deepEqual(result.added, { categories: 2, projects: 1, tasks: 2, timeEntries: 1, planner: 1, plannerSeries: 1, dayTemplates: 1 });
  assert.equal(progress.at(-1), 1);

  const categories = await listEntities(owner, 'Category') as Category[];
  const work = categories.find(c => c.data.name === 'İş')!;
  const old = categories.find(c => c.data.name === 'Eski')!;
  assert.equal(old.data.parentCategoryId, work.id);
  assert.equal(old.data.isArchived, true);
  const [project] = await listEntities(owner, 'Project') as Project[];
  assert.notEqual(project.id, originalProject);
  assert.equal(project.data.categoryId, old.id);
  assert.equal(project.isArchived, true);
  const tasks = await listEntities(owner, 'ProjectTask') as Task[];
  const parent = tasks.find(t => t.data.title === 'Ana görev')!;
  assert.equal(parent.data.status, 'Completed');
  assert.ok(parent.completedAt);
  assert.equal(tasks.find(t => t.data.title === 'Alt görev')!.data.parentTaskId, parent.id);
  const [entry] = await listEntities(owner, 'TimeEntry') as TimeEntry[];
  assert.deepEqual(entry.activity, { projectId: project.id, projectTaskId: parent.id, categoryId: old.id, description: 'Rapor', tags: ['derin'] });
  const planner = await listPlannerItems(monday, '2026-12-13');
  assert.equal(planner.find(i => i.title === 'Kitap')!.projectId, project.id);
  assert.deepEqual(planner.filter(i => i.title === 'Spor').map(i => [i.date, i.completed, i.categoryId]), [[monday, false, work.id], ['2026-12-09', true, work.id]]);
  assert.equal((await listDayTemplates())[0].blocks[0].projectId, project.id);

  // The server receives the project unarchived, everything linking to it, then the archive change.
  await synchronize({ force: true });
  assert.deepEqual(await listSyncIssues(owner), []);
  assert.equal(useSync.getState().pending, 0);
  const pushed = api.pushRequests.flat() as { entityType: string; entityId: string; operation: string; payload: Record<string, unknown> | null }[];
  const projectChanges = pushed.filter(m => m.entityId === project.id);
  assert.deepEqual(projectChanges.map(m => [m.operation, m.payload?.status]), [['Create', 'Active'], ['Update', 'Archived']]);
  const archivedAt = pushed.indexOf(projectChanges[1]);
  assert.ok(pushed.findIndex(m => m.entityType === 'ProjectTask') < archivedAt);
  assert.ok(pushed.findIndex(m => m.entityType === 'TimeEntry') < archivedAt);
  assert.ok(pushed.findIndex(m => m.entityType === 'DayTemplate') < archivedAt);
  assert.deepEqual(pushed.filter(m => m.entityId === old.id).map(m => [m.operation, m.payload?.isArchived]), [['Create', false], ['Update', true]]);

  // Importing the same file again adds nothing.
  const again = await importBackup(parseBackup(file));
  assert.deepEqual(again.added, { categories: 0, projects: 0, tasks: 0, timeEntries: 0, planner: 0, plannerSeries: 0, dayTemplates: 0 });
  assert.deepEqual(again.existing, { categories: 2, projects: 1, tasks: 2, timeEntries: 1, planner: 1, plannerSeries: 1, dayTemplates: 1 });
});

test('restoring into the same account keeps the records it still has', async () => {
  const file = await exportedAccount();
  await synchronize({ force: true });
  const before = api.pushRequests.flat().length;
  const result = await importBackup(parseBackup(file));
  assert.equal(Object.values(result.added).reduce((a, b) => a + b, 0), 0);
  await synchronize({ force: true });
  assert.equal(api.pushRequests.flat().length, before);
});

test('invalid records are counted and skipped; links to records that do not exist are dropped', async () => {
  const file = JSON.stringify({
    format: 'lifetracker-backup', version: 1, exportedAt: '2026-12-01T00:00:00Z',
    timeEntries: [
      { id: 'a', startedAt: '2026-11-30T10:00:00Z', endedAt: '2026-11-30T09:00:00Z', activity: {} },
      { id: 'b', startedAt: '2026-11-30T09:00:00Z', endedAt: '2026-11-30T09:30:00Z', activity: { projectId: 'missing', description: 'Okuma' } },
    ],
    tasks: [{ id: 't', data: { title: 'Projesiz', projectId: 'missing' } }],
    planner: [{ id: 'p', title: 'Geç', date: monday, startMinute: 1440, durationMinutes: 30 }],
  });
  const result = await importBackup(parseBackup(file));
  assert.equal(result.added.timeEntries, 1);
  assert.equal(result.invalid.timeEntries, 1);
  assert.equal(result.invalid.tasks, 1);
  assert.equal(result.invalid.planner, 1);
  const [entry] = await listEntities(useSession.getState().ownerId!, 'TimeEntry') as TimeEntry[];
  assert.equal(entry.activity.projectId, null);
});

test('files that are not exports are refused', () => {
  const code = (text: string) => { try { parseBackup(text); return 'ok'; } catch (error) { return (error as ImportFileError).code; } };
  assert.equal(code('not json'), 'invalid_file');
  assert.equal(code('[]'), 'invalid_file');
  assert.equal(code(JSON.stringify({ format: 'other', projects: [] })), 'invalid_file');
  assert.equal(code(JSON.stringify({ name: 'x' })), 'invalid_file');
  assert.equal(code(JSON.stringify({ format: 'lifetracker-backup', version: 99, projects: [{ id: 'x' }] })), 'newer_version');
  assert.equal(code(JSON.stringify({ format: 'lifetracker-backup', version: 1, projects: [] })), 'empty');
  // Exports from before the format marker still load.
  assert.equal(code(JSON.stringify({ exportedAt: '2026-12-01T00:00:00Z', projects: [{ id: 'x', data: { name: 'P' } }] })), 'ok');
});

test('CSV parsing: quotes, line breaks in cells, semicolons from spreadsheets, BOM and the formula guard', async () => {
  const { parseCsv, instantOf, dayOf, secondsOf, collectionOf } = await import('../src/features/export/csvImport.ts');
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n'), [['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  assert.deepEqual(parseCsv('\uFEFFname;status\nİş;Active\n'), [['name', 'status'], ['İş', 'Active']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.equal(instantOf('2026-11-30T09:00:00.000Z'), '2026-11-30T09:00:00.000Z');
  assert.equal(instantOf('30.11.2026 09:15'), new Date(2026, 10, 30, 9, 15).toISOString());
  assert.equal(instantOf('2026-11-30 09:15:30'), new Date(2026, 10, 30, 9, 15, 30).toISOString());
  assert.equal(instantOf('yesterday'), null);
  assert.equal(dayOf('07.12.2026'), '2026-12-07');
  assert.equal(secondsOf('1:30:00'), 5400);
  assert.equal(secondsOf('90:00'), 5400);
  assert.equal(collectionOf('lifetracker-plannerSeries-2026.csv', []), 'plannerSeries');
  assert.equal(collectionOf('hours.csv', ['Start', 'Duration', 'Description']), 'timeEntries');
  assert.equal(collectionOf('x.csv', ['name', 'parentCategoryId']), 'categories');
  assert.equal(collectionOf('x.csv', ['foo']), null);
  const { csvToBackup } = await import('../src/features/export/csvImport.ts');
  const guarded = csvToBackup([{ name: 'lifetracker-planner.csv', text: "title,date,startMinute,durationMinutes,notes\n'=Toplam,2026-12-07,600,30,'-not\n" }]);
  assert.deepEqual([guarded.backup.planner[0].title, guarded.backup.planner[0].notes], ['=Toplam', '-not']);
});

test('CSV export files import into another account with links, archived records and recurring series intact', async () => {
  const { csvFor, strip } = await import('../src/features/export/backup.ts');
  const { csvToBackup } = await import('../src/features/export/csvImport.ts');
  await exportedAccount();
  const owner = useSession.getState().ownerId!;
  const data = strip(await collectExport(owner, { scope: 'all' }));
  const files = Object.entries(data).filter(([key]) => key !== 'dayTemplates')
    .map(([key, rows]) => ({ name: `lifetracker-${key}-2026-12-02.csv`, text: csvFor(key, rows as Record<string, unknown>[]) }));
  // A file a spreadsheet saved with semicolons, and one that is not ours.
  files.push({ name: 'notes.csv', text: 'foo,bar\n1,2\n' });

  const db = await getDatabase();
  for (const table of ['entities', 'mutations', 'sync_state']) await db.runAsync(`DELETE FROM ${table}`);
  api = new FakeApi();
  await signIn(api);
  const other = useSession.getState().ownerId!;
  const { backup, ignored } = csvToBackup(files);
  assert.deepEqual(ignored, ['notes.csv']);
  const result = await importBackup(backup);
  assert.deepEqual(result.added, { categories: 2, projects: 1, tasks: 2, timeEntries: 1, planner: 1, plannerSeries: 1, dayTemplates: 0 });
  assert.deepEqual(result.invalid, { categories: 0, projects: 0, tasks: 0, timeEntries: 0, planner: 0, plannerSeries: 0, dayTemplates: 0 });

  const [project] = await listEntities(other, 'Project') as Project[];
  const old = (await listEntities(other, 'Category') as Category[]).find(c => c.data.name === 'Eski')!;
  assert.equal(project.isArchived, true);
  assert.equal(project.data.categoryId, old.id);
  assert.equal(old.data.isArchived, true);
  const [entry] = await listEntities(other, 'TimeEntry') as TimeEntry[];
  assert.equal(entry.activity.projectId, project.id);
  assert.deepEqual(entry.activity.tags, ['derin']);
  assert.equal(entry.durationSeconds, 5400);
  const spor = (await listPlannerItems(monday, '2026-12-13')).filter(i => i.title === 'Spor');
  assert.deepEqual(spor.map(i => [i.date, i.completed]), [[monday, false], ['2026-12-09', true]]);
  await synchronize({ force: true });
  assert.deepEqual(await listSyncIssues(other), []);

  // The same files again add nothing.
  assert.equal(Object.values((await importBackup(csvToBackup(files).backup)).added).reduce((a, b) => a + b, 0), 0);
});

test('a hand-made CSV with local dates, semicolons and start plus duration imports as time entries', async () => {
  const { csvToBackup } = await import('../src/features/export/csvImport.ts');
  const { backup } = csvToBackup([{ name: 'saatler.csv', text: 'Start;Duration;Description;Tags\n30.11.2026 09:00;1:30:00;Rapor yazımı;iş; derin\n' }]);
  // "iş; derin" splits across columns with a semicolon delimiter, so only the first tag survives: as a spreadsheet would show it.
  const result = await importBackup(backup);
  assert.equal(result.added.timeEntries, 1);
  const [entry] = await listEntities(useSession.getState().ownerId!, 'TimeEntry') as TimeEntry[];
  assert.equal(entry.startedAt, new Date(2026, 10, 30, 9, 0).toISOString());
  assert.equal(entry.durationSeconds, 5400);
  assert.equal(entry.activity.description, 'Rapor yazımı');
  assert.deepEqual(entry.activity.tags, ['iş']);
});

test('oversized and hostile files are refused or neutralised before anything is written', async () => {
  const many = { format: 'lifetracker-backup', version: 1, exportedAt: '2026-12-01T00:00:00Z', categories: Array.from({ length: 100_001 }, () => ({ name: 'x' })) };
  assert.throws(() => parseBackup(JSON.stringify(many)), (error: unknown) => error instanceof ImportFileError && error.code === 'too_many');

  // Ids that are Object.prototype keys are ordinary ids, not inherited functions.
  const hostile = parseBackup(JSON.stringify({
    format: 'lifetracker-backup', version: 1, exportedAt: '2026-12-01T00:00:00Z',
    categories: [{ id: 'constructor', name: 'Ana' }, { id: '__proto__', name: 'Alt', parentCategoryId: 'constructor' }, { id: 'x'.repeat(500), name: 'Uzun' }],
  }));
  const owner = useSession.getState().ownerId!;
  const result = await importBackup(hostile, {});
  assert.equal(result.added.categories, 3);
  const categories = await listEntities(owner, 'Category');
  const parent = categories.find(item => item.data.name === 'Ana')!;
  assert.equal(categories.find(item => item.data.name === 'Alt')?.data.parentCategoryId, parent.id);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});
